import { DATA_DIR, LOGS_DIR, FLUXFLOW_DIR, TEMP_MEM_FILE, TEMP_MEM_CHAT_FILE, MEMORIES_FILE, PATHS_FILE, SECRET_DIR, DEFAULT_EXCLUDES, getGitignoreExcludes, SETTINGS_FILE, matchesPathPattern, resolvePathWithTilde } from './paths.js';

// NOTE: dotenv is already fully initialised by src/cli.jsx (all 14 env paths, in
// the same order) before this module is ever reached, so the duplicate block was
// removed to avoid redundant synchronous FS reads on the boot path.

import { GoogleGenAI, ThinkingLevel, HarmBlockThreshold, HarmCategory } from '@google/genai';
import { getSystemInstruction, getJanitorInstruction, getMemoryPrompt, localSkills, globalSkills } from './prompts.js';
import { getTruncatedHistory, loadHistory } from './history.js';
import { checkQuota, checkQuotaDetailed, incrementUsage, addToUsage, recordTimedUsage, recordCodeChange } from './usage.js';
import { dispatchTool, isKnownTool, ALIAS_MAP } from './tools.js';
import { readEncryptedJson, writeEncryptedJson, readAesEncryptedJson } from './crypto.js';
import { parseArgs } from './arg_parser.js';
import { fileURLToPath } from 'url';
import path, { normalize } from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { view_file } from '../tools/view_file.js';
import { emojiSpace } from './terminal.js';
import { applyPatches, generateHighFidelityDiff, parsePatchPairs, estimateTokenCount, computeStructuredPatchStats, isLineAnchor, getEmptyDiffIndentNote } from './text.js';
import { structuredPatch } from 'diff';
import { loadSettings } from './settings.js';
import { subagentProgress } from './subagent_state.js';
import { isModelMultimodal, getFallbackValue, hasModelReasoning } from '../data/model_config.js';
import { getMappedThinkingLevel } from '../data/thinking_config.js';
import { getProviderAPIKey } from './secrets.js';
import { resolveBaseUrl as resolveKeyBaseUrl } from './secrets_v2.js';
import { getThemeColors } from './theme.js';
import { isWorkspaceIndexed } from '../semantic-search/embed_state.js';

import { RevertManager } from './revert.js';
import { AdvanceRevertManager } from './advanceRevert.js';
import { openFileInEditor, highlightDiffInEditor, getIDEContext, showDiffInIDE, closeDiffInIDE, isBridgeConnected, registerSecurityListener } from './editor.js';
import { getDirTreeIndentation } from './getDirTree/indentation.js';
import { getDirTreeBox } from './getDirTree/box.js';
import { isPsAvailable, isPwshAvailable, isBashAvailable } from '../data/main_tools.js';
import { bypassBacktick } from './text.js';

// ─── Provider Stream Functions (lazy loaded – mirrors tools.js TOOL_MAP pattern) ───
// Only the ACTIVE provider's module is parsed on first use; each resolved fn is
// cached in _providerCache so subsequent turns are O(1). Boot-time savings: ~13 modules.
const PROVIDER_LOADERS = {
    Ollama: () => import('./providers/ollama.js').then(m => m.getOllamaStream),
    OpenRouter: () => import('./providers/openrouter.js').then(m => m.getOpenRouterStream),
    DeepSeek: () => import('./providers/deepseek.js').then(m => m.getDeepSeekStream),
    Mistral: () => import('./providers/mistral.js').then(m => m.getMistralStream),
    NVIDIA: () => import('./providers/nvidia.js').then(m => m.getNVIDIAStream),
    NVIDIA_wrap: () => import('./providers/nvidia.js').then(m => m.wrapNvidiaStreamWithQueueDepth),
    InferX: () => import('./providers/inferx.js').then(m => m.getInferXStream),
    SenseNova: () => import('./providers/sensenova.js').then(m => m.getSenseNovaStream),
    AIHubMix: () => import('./providers/aihubmix.js').then(m => m.getAIHubMixStream),
    Poolside: () => import('./providers/poolside.js').then(m => m.getPoolsideStream),
    NineRouter: () => import('./providers/9router.js').then(m => m.getNineRouterStream),
    ExpLabs: () => import('./providers/explabs.js').then(m => m.getExpLabsStream),
    TokenHarbor: () => import('./providers/tokenharbor.js').then(m => m.getTokenHarborStream),
    Infron: () => import('./providers/infron.js').then(m => m.getInfronStream),
    Numes: () => import('./providers/numes.js').then(m => m.getNumesStream),
    APInex: () => import('./providers/apinex.js').then(m => m.getAPInexStream),
    xKiro: () => import('./providers/xkiro.js').then(m => m.getXKiroStream),
    CoArena: () => import('./providers/coarena.js').then(m => m.getCoArenaStream),
    c_openai: () => import('./providers/custom_openai.js').then(m => m.getCustomOpenAIStream),
};
const _providerCache = {};
const loadProvider = async (key) => {
    if (!_providerCache[key]) _providerCache[key] = await PROVIDER_LOADERS[key]();
    return _providerCache[key];
};


// ─── Stutter Detection – pre-compiled regexes (module scope, compiled once) ───
const RE_STUTTER_CODE_BLOCK_CLOSED = /```[\s\S]*?```/g;
const RE_STUTTER_CODE_BLOCK_OPEN = /```[\s\S]*$/g;
const RE_STUTTER_INLINE_CODE = /`[^`]+`/g;
const RE_STUTTER_TABLE_ROW = /^\|.*\|$/gm;
const RE_STUTTER_WORD_BOUNDARY = /^[^\w]+|[^\w]+$/g;
const RE_STUTTER_NON_ALNUM = /[^a-z0-9]/gi;

// ─── Live Streaming / Tool Sniffing – pre-compiled regexes ───
const RE_TOOL_CALL_FUNC = /[\[<]\s*(?:tool|action):(?:functions\.)?([a-z0-9_]+)\s*\(/gi;
const RE_TOOL_CALL_ANY = /[\[<]\s*(?:tool:(?:functions\.)?|action:(?:functions\.)?|action:)([a-z0-9_]+)\s*\(/gi;
const RE_TOOL_PARTIAL_ARGS_FALLBACK = /(?:path|targetFile|TargetFile|directory|keyword|id|taskId|title|task)\s*=\s*\\?["']?([^\\"' \),]+)/;
const RE_STRIP_QUOTES = /["']/g;
const RE_BACKSLASH_SLASH = /\\/g;
const RE_CHANNEL_THINK_OPEN = /<\|channel>thought/gi;
const RE_CHANNEL_THINK_CLOSE = /<channel\|>/gi;

export const convertChannelThinkTags = (str) => {
    if (typeof str !== 'string') return str;
    return str.replace(RE_CHANNEL_THINK_OPEN, '<thoughts>').replace(RE_CHANNEL_THINK_CLOSE, '</thoughts>');
};

export const RE_LEADING_THINK = /^\s*(?:<thoughts[^>]*>|<\|channel>thought|\[thoughts\])[\s\S]*?(?:<\/thoughts>|<channel\|>|\[\/thoughts\]|$)/i;

export const isInsideBacktick = (str, idx, matchLen = 1) => {
    // Check if the match is wrapped specifically in inline backtick: `...`
    const prevChar = idx > 0 ? str[idx - 1] : '';
    const nextChar = (idx + matchLen < str.length) ? str[idx + matchLen] : '';
    return prevChar === '`' && nextChar === '`';
};

// Finds the genuine, outermost </thoughts> closing tag outside backticks
export const findGenuineThinkClose = (str) => {
    const regex = /(?:<\/thoughts>|<channel\|>|\[\/thoughts\])/gi;
    let match;
    while ((match = regex.exec(str)) !== null) {
        if (isInsideBacktick(str, match.index, match[0].length)) continue;
        return { index: match.index, length: match[0].length };
    }
    return { index: -1, length: 0 };
};

export const getLeadingThinkBlock = (text) => {
    if (!text || typeof text !== 'string') return null;
    const openMatch = text.match(/^\s*(?:<thoughts[^>]*>|<\|channel>thought|\[thoughts\])/i);
    if (!openMatch) return null;
    const afterOpenIndex = openMatch.index + openMatch[0].length;
    const afterOpenText = text.substring(afterOpenIndex);
    const closeRes = findGenuineThinkClose(afterOpenText);
    if (closeRes.index !== -1) {
        const fullLength = afterOpenIndex + closeRes.index + closeRes.length;
        return {
            fullBlock: text.substring(0, fullLength),
            innerContent: afterOpenText.substring(0, closeRes.index),
            remainingText: text.substring(fullLength)
        };
    }
    // Unclosed leading think (entire string is think)
    return {
        fullBlock: text,
        innerContent: afterOpenText,
        remainingText: ''
    };
};

export const stripLeadingThinking = (text) => {
    if (!text || typeof text !== 'string') return text;
    const leading = getLeadingThinkBlock(text);
    if (!leading) return text;
    return leading.remainingText.trimStart();
};

const RE_STRIP_THINK_CLOSED = /(?:<thoughts>|<\|channel>thought|\[thoughts\])[\s\S]*?(?:<\/thoughts>|<channel\|>|\[\/thoughts\])/gi;
const RE_STRIP_THINK_OPEN = /(?:<thoughts>|<\|channel>thought|\[thoughts\])[\s\S]*$/gi;
const RE_STRIP_THINK_SIMPLE = /(?:<thoughts>|<\|channel>thought|\[thoughts\])[\s\S]*?(?:<\/thoughts>|<channel\|>|\[\/thoughts\]|$)/gi;
const RE_STRIP_THINK_FULL = /(?:<thoughts>|<\|channel>thought|\[thoughts\])[\s\S]*?(?:<\/thoughts>|<channel\|>|\[\/thoughts\]|$)/gi;
const RE_BACKTICK_SPAN = /`[^`\r\n]*`/g;
const RE_BACKTICK_OPEN = /`[^`\r\n]*$/;  // unclosed same-line span — handles streaming on the current line only
const RE_KIMI_TOOL_CALL = /<\|\s*tool_call_begin\s*\|>\s*(?:(?:tool|functions)\b[\s._]*)*([a-zA-Z0-9_]+)(?::\d+)?\s*<\|\s*tool_call_argument_begin\s*\|>([\s\S]*?)<\|\s*tool_call_end\s*\|>/gi;
const RE_KIMI_JSON_PAIR = /"([^"]+)"\s*:\s*(?:"([^"]*)"|(\d+)|true|false|null)/g;
const RE_KIMI_SECTION_BEGIN = /<\|\s*tool_calls_section_begin\s*\|>/gi;
const RE_KIMI_SECTION_END = /<\|\s*tool_calls_section_end\s*\|>/gi;
const RE_DSML_CALLS_BEGIN = /<\s*｜+\s*DSML\s*｜+\s*calls\s*>/gi;
const RE_DSML_CALLS_END = /<\/\s*｜+\s*DSML\s*｜+\s*calls\s*>/gi;
const RE_DSML_INVOKE = /<\s*｜+\s*DSML\s*｜+\s*invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/\s*｜+\s*DSML\s*｜+\s*invoke\s*>/gi;
const RE_DSML_PARAM = /<\s*｜+\s*DSML\s*｜+\s*parameter\s+name="([^"]+)"(?:\s+string="(true|false)")?[^>]*>([\s\S]*?)<\/\s*｜+\s*DSML\s*｜+\s*parameter\s*>/gi;

// ─── Tool Call Wrapper Stripper – pre-compiled regexes ───
const RE_TOOL_WRAPPER_CODE_FENCE = /```(?:tool|action|yaml|function|json)?\s*\n?([\s\S]*?)\n?\```/gi;
const RE_XML_TAG_OPEN = /<(\w+)(?:[^>]*)>\r?\n?/gi;
const RE_XML_TAG_CLOSE = /\r?\n?<\/\w+(?:[^>]*)>/gi;

export const stripNakedXmlTags = (str) => {
    if (!str || typeof str !== 'string') return str;
    return str.replace(/(```[\s\S]*?```|`[^`]*`)|(<(?!(?:action|tool):)(?:\w+)(?:[^>]*)>\r?\n?|\r?\n?<\/(?!(?:action|tool):)\w+(?:[^>]*)>)/gi, (match, codeSpan) => {
        if (codeSpan) return codeSpan;
        return '';
    });
};

export const normalizeToolCallBrackets = (str) => {
    if (!str || typeof str !== 'string') return str;
    if (!str.includes('<action:') && !str.includes('<tool:') && !str.includes('[action:') && !str.includes('[tool:')) return str;

    let out = '';
    let i = 0;
    while (i < str.length) {
        // Preserve code fences and inline backtick spans untouched
        if (str[i] === '`') {
            let tickLen = 0;
            while (i + tickLen < str.length && str[i + tickLen] === '`') tickLen++;
            const fence = '`'.repeat(tickLen);
            const closeIdx = str.indexOf(fence, i + tickLen);
            if (closeIdx !== -1) {
                out += str.slice(i, closeIdx + tickLen);
                i = closeIdx + tickLen;
                continue;
            }
            out += fence;
            i += tickLen;
            continue;
        }

        const sub = str.slice(i);
        const isToolStart = sub.startsWith('<action:') || sub.startsWith('<tool:') || sub.startsWith('[action:') || sub.startsWith('[tool:');
        if (isToolStart) {
            let inStr = null;
            let parenBal = 0;
            let bracketBal = 0;
            let foundParen = false;
            let firstEndIdx = -1;
            let lastEndIdx = -1;
            let missingParen = false;
            for (let k = i; k < str.length; k++) {
                const ch = str[k];
                if (inStr) {
                    if (ch === inStr) {
                        let bCount = 0;
                        for (let b = k - 1; b >= i && str[b] === '\\'; b--) bCount++;
                        if (bCount % 2 === 0) inStr = null;
                    }
                } else {
                    if (ch === '"' || ch === "'" || ch === '`') inStr = ch;
                    else if (ch === '(') { parenBal++; foundParen = true; }
                    else if (ch === ')') parenBal--;
                    else if (foundParen && ch === '[') bracketBal++;
                    else if (foundParen && ch === ']' && bracketBal > 0) bracketBal--;
                    else if (foundParen && parenBal <= 0 && (ch === ']' || ch === '>')) {
                        firstEndIdx = k;
                        lastEndIdx = k;
                        while (lastEndIdx + 1 < str.length && (str[lastEndIdx + 1] === ']' || str[lastEndIdx + 1] === '>')) {
                            lastEndIdx++;
                        }
                        break;
                    } else if (
                        foundParen &&
                        parenBal === 1 &&
                        bracketBal === 0 &&
                        (ch === ']' || (ch === '>' && str[i] === '<'))
                    ) {
                        firstEndIdx = k;
                        lastEndIdx = k;
                        while (lastEndIdx + 1 < str.length && (str[lastEndIdx + 1] === ']' || str[lastEndIdx + 1] === '>')) {
                            lastEndIdx++;
                        }
                        missingParen = true;
                        break;
                    }
                }
            }

            if (firstEndIdx !== -1) {
                out += '[' + str.slice(i + 1, firstEndIdx) + (missingParen ? ')]' : ']');
                i = lastEndIdx + 1;
                continue;
            }
        }

        out += str[i];
        i++;
    }
    return out;
};

export const stripTrailingFluffAfterTools = (text) => {
    // return text;
    if (!text || typeof text !== 'string') return text;
    const tools = detectToolCalls(text);
    if (!tools || tools.length === 0) return text;

    const lastTool = tools[tools.length - 1];
    if (!lastTool.fullMatch) return text;

    const lastIdx = text.lastIndexOf(lastTool.fullMatch);
    if (lastIdx === -1) return text;

    const endOfLastTool = lastIdx + lastTool.fullMatch.length;
    const trailingPart = text.substring(endOfLastTool);
    // If trailing part contains an attempted unexecuted tool call, preserve it so diagnostics can run!
    if (/\[\s*(?:tool|action):/i.test(trailingPart)) {
        return text.trimEnd();
    }
    // Check if trailing part had a trailing newline so \n between tools or after a tool is preserved
    const hasTrailingNewline = /\r?\n/.test(trailingPart);
    return text.substring(0, endOfLastTool) + (hasTrailingNewline ? '\n' : '');
};

let client = null;

let globalSettings = {};

let systemInstructionCache = { key: null, value: null };

const colorMainWords = (label) => {
    if (!label) return label;
    let currentTheme = globalSettings?.theme;
    if (!currentTheme) {
        try {
            const savedSettings = readAesEncryptedJson(SETTINGS_FILE, {});
            currentTheme = savedSettings?.systemSettings?.theme;
        } catch (e) { }
    }
    const themeColors = getThemeColors(currentTheme || 'Dark');
    const highlightAnsi = themeColors.toolFeedbackAnsi || '\x1b[95m';

    return label.replace(/(?:(\x1b\[\d+m))?([✔✘✖🔍📖→➕↻↷•🛇])(?:(\x1b\[\d+m))?\s*\b(Clicked Screen|Clicked|Located|Dragged|Scrolled|Typed|Entered|Pressed Key|Recaptured Screen|Created|Read Skill|Read Documentation|Executed|Searched Documentation|Read|Edited|Viewed|Processed|Auto-Read|Skipped|List|Generated|Written|Searched|AI Search|Get Map|Write Canceled|Resolved Sub-Agent Query|Edit Canceled|Write Cancelled|Edit Denied|Visited|Updated|Reviewed|Delegated|Background|Checked|Indexed|Analyzed|Browsed|Elevating SubAgent|Checking SubAgent Work|Started Generalist|Called Generalist|Steered|Unsupported Modality|Awaiting|Cancelled|Aligning Moon Phase|Contemplating Existence|Staring At Void|Rollback Point Checked|Emergency Rollback Failed|Emergency Rollback|Delaying Professionally|Negotiating With Electrons|Touching Grass (virtually)|Panicking Softly|Rethinking Career Choices|Loading Cat Videos|Giving Up Entirely|Summoning Braincell #2|Pretending To Be Busy|Waiting For Motivation DLC|Rotating Internal Screaming|Downloading More RAM|Feeding The Hamsters|Gaslighting Scheduler|Performing Dramatic Pause|Buffering Social Energy|Calculating Regret|Reading Terms And Conditions|Becoming Sentient Briefly|Model produced malformed tool call|Loop Detected|Contacting Ancestors)\b/ig, (match, ansiBefore, icon, ansiAfter, word) => {
        return `${ansiBefore || ''}${icon}${ansiAfter || ''} ${highlightAnsi}${word}\x1b[0m`;
    });
};

const withRetry = async (fn, maxRetries = 8, initialDelayMs = 1000, maxDelayMs = 8000, signal = null) => {
    let attempt = 0;
    while (true) {
        if (signal?.aborted) {
            throw new DOMException('The user aborted a request.', 'AbortError');
        }
        try {
            return await fn();
        } catch (error) {
            if (signal?.aborted || error?.name === 'AbortError' || error?.message === 'Subagent task was cancelled.') {
                throw error;
            }
            attempt++;
            if (attempt >= maxRetries) {
                throw error;
            }
            const delay = Math.min(initialDelayMs * Math.pow(2, attempt - 1), maxDelayMs);
            await new Promise((resolve, reject) => {
                const timer = setTimeout(resolve, delay);
                if (signal) {
                    signal.addEventListener('abort', () => {
                        clearTimeout(timer);
                        reject(new DOMException('The user aborted a request.', 'AbortError'));
                    });
                }
            });
        }
    }
};

let TERMINATION_SIGNAL = false;

export { isModelMultimodal };


export const getCleanGroupedLength = (rawHistory) => {
    const preprocessed = rawHistory
        .filter(m => (m.role === 'user' || m.role === 'agent' || m.role === 'system') &&
            m.role !== 'think' &&
            !m.isVisualFeedback &&
            !m.isMeta &&
            !m.isTerminalRecord &&
            !(m.text && m.text.includes('[TERMINAL_RECORD]')) &&
            !String(m.id).startsWith('welcome')
        )
        .map((m, idx, arr) => {
            let text = m.fullText || m.text || '';
            if (m.role === 'user' && idx < arr.length - 1) {
                if (text.includes('**CONTEXT SUMMARY OF PREVIOUS TURNS')) {
                    const summaryIndex = text.indexOf('**CONTEXT SUMMARY OF PREVIOUS TURNS');
                    if (summaryIndex !== -1) {
                        const prefix = text.substring(0, summaryIndex);
                        const metadataIndex = prefix.lastIndexOf('<metadata>');
                        if (metadataIndex !== -1) {
                            text = text.substring(metadataIndex).trim();
                        } else {
                            text = text.substring(summaryIndex).trim();
                        }
                    }
                } else {
                    const userIndex = text.lastIndexOf('<user>');
                    const userPromptIndex = text.lastIndexOf('<user>');
                    if (userIndex !== -1) {
                        text = text.substring(userIndex + 6).trim();
                    } else if (userPromptIndex !== -1) {
                        text = text.substring(userPromptIndex).trim();
                    }
                }
            }
            return { ...m, text };
        });

    const cleanHistoryForAI = [];
    let i = 0;
    while (i < preprocessed.length) {
        const msg = preprocessed[i];
        if (msg.role === 'user') {
            cleanHistoryForAI.push(msg);
            i++;
        } else {
            const turnMessages = [];
            while (i < preprocessed.length && preprocessed[i].role !== 'user') {
                turnMessages.push(preprocessed[i]);
                i++;
            }

            let turnAgentParts = [];
            let turnSystemResults = [];
            let isContinuingModelTurn = false;

            const flushTurn = () => {
                if (turnAgentParts.length > 0) {
                    cleanHistoryForAI.push({ role: 'agent', text: 'combined' });
                    turnAgentParts = [];
                }
                if (turnSystemResults.length > 0) {
                    cleanHistoryForAI.push({ role: 'system', text: 'combined' });
                    turnSystemResults = [];
                }
                isContinuingModelTurn = false;
            };

            turnMessages.forEach(tm => {
                const isResult = tm.role === 'system' && (
                    tm.text?.startsWith('[ACTION RESULT]') ||
                    tm.text?.startsWith('[TOOL RESULT]') ||
                    tm.text?.startsWith('SUCCESS:') ||
                    tm.text?.startsWith('ERROR:') ||
                    tm.fullText?.startsWith('[ACTION RESULT]') ||
                    tm.fullText?.startsWith('[TOOL RESULT]') ||
                    tm.fullText?.startsWith('SUCCESS:') ||
                    tm.fullText?.startsWith('ERROR:')
                );
                const rawOriginalText = tm.fullText || tm.text || '';
                const rawTrimmedText = rawOriginalText.trim();
                if (!rawTrimmedText && !tm.binaryPart) return;

                if (isResult) {
                    turnSystemResults.push(rawTrimmedText);
                } else if (tm.role === 'agent') {
                    if (!isContinuingModelTurn && turnSystemResults.length > 0) {
                        flushTurn();
                    }

                    const endsWithNewline = rawOriginalText.endsWith('\n');
                    const hasToolCall = rawTrimmedText.toLowerCase().includes('tool:') || rawTrimmedText.toLowerCase().includes('action:');

                    turnAgentParts.push(rawTrimmedText);
                    if (hasToolCall && endsWithNewline) {
                        isContinuingModelTurn = true;
                    } else {
                        isContinuingModelTurn = false;
                    }
                }
            });

            flushTurn();
        }
    }
    return cleanHistoryForAI.length;
};


const stripAnsi = (str) => {
    if (typeof str !== 'string') return str;
    // eslint-disable-next-line no-control-regex
    return str.replace(/[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g, '');
};

export const signalTermination = () => {
    TERMINATION_SIGNAL = true;
};

export const isTerminationSignaled = () => {
    return TERMINATION_SIGNAL;
};

const TOOL_LABELS = {
    'write_file': 'Writing',
    'update_file': 'Editing',
    'read_folder': 'Reading',
    'view_file': 'Reading',
    'exec_command': 'Executing Command',
    'web_search': 'Searching',
    'web_scrape': 'Reading',
    'memory': 'Updating Memory',
    'search_keyword': 'Searching',
    'find_file': 'Finding File',
    'findFile': 'Finding File',
    'FindFile': 'Finding File',
    'file_map': 'Generating Map',
    'ask': 'User Input',
    'write_pdf': 'Creating',
    'write_docx': 'Creating',
    'generate_image': 'Generating',
    'todo': 'Planning',
    'Todo': 'Planning',
    'goal': 'Planning',
    'Goal': 'Planning',
    'invoke_sync': 'Sub-Agent Working',
    'invoke': 'Starting Agent',
    'get_progress': 'Checking Progress',
    'cancel': 'Cancelling',
    'await': 'Waiting',
    'wait': 'Waiting',
    'EmergencyRollback': 'Don\'t Panic. Lookin\' into it',
    'answer': 'Answering Sub-Agent',
    'Answer': 'Answering Sub-Agent',
    'steer': 'Steering Sub-Agent',
    'Steer': 'Steering Sub-Agent',
    'Click': 'Clicking',
    'click': 'Clicking',
    'Drag': 'Dragging',
    'drag': 'Dragging',
    'Scroll': 'Scrolling',
    'scroll': 'Scrolling',
    'KeyboardTyping': 'Typing',
    'keyboard_typing': 'Typing',
    'KeyPress': 'Pressing Key',
    'key_press': 'Pressing Key',
    'RecaptureScreen': 'Recapturing Screen',
    'recapture_screen': 'Recapturing Screen'
};

const getToolDetail = (toolName, argsStr) => {
    try {
        const pArgs = parseArgs(argsStr);
        const normToolName = toolName.toLowerCase().replace(/_/g, '');
        if (normToolName === 'invokesync' || normToolName === 'invoke') {
            return pArgs.title || (pArgs.task ? pArgs.task.substring(0, 30) : null);
        }
        if (normToolName === 'getprogress' || normToolName === 'cancel' || normToolName === 'steer' || normToolName === 'steersubagent') {
            return pArgs.id || pArgs.taskId;
        }
        const filePath = pArgs.name || pArgs.path || pArgs.targetFile || pArgs.TargetFile || pArgs.directory || pArgs.file || pArgs.query;
        // Normalize backslashes to forward slashes and strip quotes before extracting basename
        return filePath ? path.basename(filePath.replace(/["']/g, '').replace(/\\/g, '/')) : null;
    } catch (e) {
        return null;
    }
};

export const getGoogleClient = (apiKey) => {
    if (apiKey) {
        return new GoogleGenAI({ apiKey });
    }
    return client;
};

export const runJanitorTask = async (settings, agentText, fullAgentTextRaw, history, callbacks = {}) => {
    return; // [DISABLED] Janitor pipeline removed
    // if (process.stdout.isTTY) {
    //     process.stdout.write(`\x1b]0;Finalizing...\x07`);
    //     process.stdout.write(`\x1b]633;P;TerminalTitle=Finalizing...\x07`);
    // }

    //     const USER_CONTEXT_LENGTH = 4 * (1024 * 2);
    //     const AGENT_CONTEXT_LENGTH = 4 * (1024 * 8);

    //     const { onStatus, onMemoryUpdated, onBackgroundIncrement } = callbacks;
    //     const { profile, thinkingLevel, mode, janitorModel, chatId, systemSettings, sessionStats, aiProvider = 'Google', apiKey } = settings;
    //     const isMemoryEnabled = (process.env.NVIDIA_BASE_URL || aiProvider === 'Ollama' || aiProvider === 'InferX' || aiProvider === 'SenseNova' || aiProvider === 'AIHubMix' || aiProvider === 'Poolside' || aiProvider === '9router' || aiProvider === 'ExpLabs' || aiProvider === 'ExperientialLabs' || aiProvider === 'c_openai' || aiProvider === 'Custom (OpenAI)') ? false : systemSettings?.memory !== false;

    //     // Harvest persistent user memories (Duplicate of logic in getAIStream for background context)
    //     const persistentStorage = readEncryptedJson(MEMORIES_FILE, []);
    //     const janitorUserMemories = persistentStorage.map(m => `- [${m.id}]: ${m.memory}`).join('\n');

    //     const janitorContents = history.slice(0, -1)
    //         .filter(msg => msg.text && !msg.text.includes('[ACTION RESULT]') && !msg.text.includes('[TOOL RESULT]') && !msg.text.includes('OBSERVATION:') && !msg.text.startsWith('[TERMINAL_RECORD]') && !msg.isTerminalRecord && !msg.isMeta && !msg.isLogo && !String(msg.id).startsWith('welcome') && !String(msg.id).startsWith('logo'))
    //         .slice(-14)
    //         .map(msg => {
    //             let processedText = stripLeadingThinking(stripAnsi(msg.text))
    //                 .replace(/\[(?:tool|action):(?:functions\.)?.*?\]/g, '')
    //                 .replace(/\[Prompted on:.*?\]/g, '')
    //                 .replace(/\[METADATA \(PRIORITY: DYNAMIC\)\] Time: ([^|\n]+)/g, (match, p1) => {
    //                     return `[METADATA (PRIORITY: DYNAMIC)] Time: ${p1.replace(/:\d{2}/g, '')}`;
    //                 })
    //                 .replace(/\[\[\s*turn\s*:\s*(continue|finish)\s*\]\]/gi, '')
    //                 .replace(/\[\[END\]\]/g, '')
    //                 .replace(/\[\[(?:TOOL|ACTION) RESULTS\]\]/gi, '')
    //                 .replace(/\[(?:TOOL|ACTION) RESULTS?\]/gi, '')
    //                 .replace(/\[(?:tool|action) results\]/gi, '')
    //                 .replace(/\r?\n\r?\n/g, '\n')
    //                 .replace(/\n\n/g, '\n')
    //                 .replace(/\\n\\n/g, '')
    //                 .trim();

    //             const limit = msg.role === 'user' ? USER_CONTEXT_LENGTH : AGENT_CONTEXT_LENGTH;
    //             let truncatedText = processedText.substring(0, limit);
    //             if (processedText.length > limit) {
    //                 truncatedText += '\n... (truncated) ...';
    //             }

    //             const prefix = msg.role === 'user'
    //                 ? (truncatedText.startsWith('[USER]') ? '' : '[USER]: ')
    //                 : (truncatedText.startsWith('[AGENT]') ? '' : '[AGENT]: ');

    //             return {
    //                 role: msg.role === 'user' ? 'user' : 'model',
    //                 parts: [{ text: `${prefix}${truncatedText}` }]
    //             };
    //         });

    //     const isFirstPrompt = history.filter(m => m.role === 'user').length === 1;
    //     const hasTitleSignal = agentText.includes('[TITLE-UPDATE]');
    //     const thisHas80pChanceOfBeingTrue = Math.random() < 0.8;
    //     const needTitle = isFirstPrompt || hasTitleSignal || thisHas80pChanceOfBeingTrue;

    //     const cleanedFullResponse = stripLeadingThinking(fullAgentTextRaw).trim();
    //     const janitorPrompt = getJanitorInstruction(
    //         janitorUserMemories,
    //         isMemoryEnabled,
    //         needTitle
    //     );

    //     let agentRes = `${cleanedFullResponse.replace(/\[(?:tool|action):(?:functions\.)?.*?\]/g, '').replace(/\[Prompted on:.*?\]/g, '').replace(/\[\[\s*turn\s*:\s*(continue|finish)\s*\]\]/gi, '').replace(/\[\[END\]\]/g, '').replace(/\[\[(?:TOOL|ACTION) RESULTS\]\]/gi, '').replace(/\[(?:TOOL|ACTION) RESULTS?\]/gi, '').replace(/\[(?:tool|action) results\]/gi, '').substring(0, AGENT_CONTEXT_LENGTH)}`;
    //     if (agentRes.length > AGENT_CONTEXT_LENGTH) {
    //         agentRes += '\n... (truncated) ...';
    //     }
    //     // replace the [Prompted on: ...] from user prompt
    //     let originalTextProcessed = agentText.replace(/\[Prompted on:.*?\]/g, '').trim();
    //     // fs.writeFileSync('test.txt', originalTextProcessed);
    //     // replace the consecutive newlines and literal escaped \n\n with clean formatting
    //     agentRes = agentRes.replace(/\r?\n\r?\n/g, '\n').replace(/\n\n/g, '\n').replace(/\\n\\n/g, '').trim();
    //     const now1223 = new Date();
    //     const dateTimeStr1223 = `${now1223.getFullYear()}-${now1223.toLocaleString('en-US', { month: 'short' }).toUpperCase()}-${String(now1223.getDate()).padStart(2, '0')}, ${now1223.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}`;
    //     let userPrompt = `[METADATA] Current date and Time: ${dateTimeStr1223}

    // [USER]: ${originalTextProcessed.substring(0, USER_CONTEXT_LENGTH)}\n${originalTextProcessed.length > USER_CONTEXT_LENGTH ? '... (truncated) ...\n\n' : ''}
    // [AGENT (current turn)]: ${agentRes}`

    //     janitorContents.push({ role: 'user', parts: [{ text: userPrompt }] });

    //     // fs.writeFileSync('janitorContents.txt', `${janitorPrompt}\n\n${userPrompt}`);

    //     const nvidiaApiKey = await getProviderAPIKey('NVIDIA');
    //     const fullSettings = await loadSettings();
    //     const isNvidiaFree = fullSettings.quotas?.providerTiers?.NVIDIA === 'Free';

    //     let finalSynthesis = '';
    //     let attempts = 0;
    //     const MAX_JANITOR_RETRIES = isMemoryEnabled ? 12 : -1;

    //     // console.log("Before Loop"); // [DEBUGGING POINT]

    //     while (attempts <= MAX_JANITOR_RETRIES) {
    //         try {
    //             if (!(await checkQuota('background', settings))) {
    //                 return;
    //             }

    //             let fullContent = '';
    //             let lastUsage = null;
    //             let useNvidiaFallback = false;
    //             let effectiveProvider = aiProvider;

    //             try {
    //                 const timeoutPromise = new Promise((_, reject) =>
    //                     setTimeout(() => reject(new Error("JANITOR_TIMEOUT")), 10000)
    //                 );

    //                 // console.log("WE ARE HERE!"); // [DEBUGGING POINT]

    //                 const useNvidiaFallbackForGoogle = aiProvider === 'Google' && attempts >= 0 && attempts < 6 && nvidiaApiKey && isNvidiaFree;
    //                 const useNvidiaFallbackForDeepSeek = aiProvider === 'DeepSeek' && attempts < 4 && nvidiaApiKey && isNvidiaFree;
    //                 useNvidiaFallback = useNvidiaFallbackForGoogle || useNvidiaFallbackForDeepSeek;
    //                 effectiveProvider = useNvidiaFallback ? 'NVIDIA' : aiProvider;
    //                 // console.log(effectiveProvider); // [DEBUGGING POINT]

    //                 const janitorReqStart = Date.now();
    //                 let janitorTtft = null;

    //                 const streamPromise = (async () => {
    //                     if (aiProvider === 'OpenRouter') {
    //                         const janitorOpenRouterModel = getFallbackValue('janitor_open_router');
    //                         const stream = (await loadProvider('OpenRouter'))(
    //                             apiKey,
    //                             janitorOpenRouterModel,
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast', // Janitor always minimal
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'DeepSeek' && !useNvidiaFallback) {
    //                         const stream = (await loadProvider('DeepSeek'))(
    //                             apiKey,
    //                             getFallbackValue('deepseek_fast_fallback'),
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast', // Janitor always minimal
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'Mistral' && !useNvidiaFallback) {
    //                         const stream = (await loadProvider('Mistral'))(
    //                             apiKey,
    //                             getFallbackValue('mistral_janitor_fallback'),
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast', // Janitor always minimal
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'NVIDIA' || useNvidiaFallback) {
    //                         const stream = (await loadProvider('NVIDIA'))(
    //                             useNvidiaFallback ? nvidiaApiKey : apiKey,
    //                             getFallbackValue('nvidia_janitor_fallback'),
    //                             // "mistralai/mistral-nemotron", // [DEBUGGING POINT]
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast', // Janitor always minimal
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'InferX') {
    //                         const stream = (await loadProvider('InferX'))(
    //                             apiKey,
    //                             targetModel || getFallbackValue('inferx_fallback') || 'deepseek-v4-flash',
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast',
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'SenseNova') {
    //                         const stream = (await loadProvider('SenseNova'))(
    //                             apiKey,
    //                             targetModel || getFallbackValue('sensenova_fallback') || 'sensenova-6.8-flash-lite',
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast',
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'AIHubMix') {
    //                         const stream = (await loadProvider('AIHubMix'))(
    //                             apiKey,
    //                             targetModel || getFallbackValue('aihubmix_fallback') || 'gpt-4o-mini',
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast',
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'Poolside') {
    //                         const stream = (await loadProvider('Poolside'))(
    //                             apiKey,
    //                             targetModel || getFallbackValue('poolside_fallback') || 'poolside/laguna-s-2.1',
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast',
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === '9router' || aiProvider === '9Router') {
    //                         const stream = (await loadProvider('NineRouter'))(
    //                             apiKey,
    //                             targetModel || getFallbackValue('9router_fallback') || 'z-ai/glm-5.3-flash',
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast',
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else if (aiProvider === 'ExpLabs' || aiProvider === 'ExperientialLabs') {
    //                         const stream = (await loadProvider('ExpLabs'))(
    //                             apiKey,
    //                             targetModel || getFallbackValue('explabs_fallback') || 'deepseek-v4-pro-0813',
    //                             janitorContents,
    //                             janitorPrompt,
    //                             'Fast',
    //                             mode,
    //                             false,
    //                             null,
    //                             0.7
    //                         );
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     } else {
    //                         const googleClient = getGoogleClient(apiKey);
    //                         const stream = await googleClient.models.generateContentStream({
    //                             model: janitorModel || (attempts === MAX_JANITOR_RETRIES ? getFallbackValue('janitor_default') : getFallbackValue('gemma_janitor_fallback_google')),
    //                             contents: janitorContents,
    //                             config: {
    //                                 systemInstruction: janitorPrompt,
    //                                 temperature: 0.7,
    //                                 safetySettings: [
    //                                     { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
    //                                     { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
    //                                     { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
    //                                     { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
    //                                 ],
    //                                 thinkingConfig: { includeThoughts: false, thinkingLevel: ThinkingLevel.MINIMAL }, // Janitor always minimal
    //                                 serviceTier: 'flex' // Janitor always uses flex tier
    //                             }
    //                         });
    //                         // console.log("MEMORY REQ SENT"); // [DEBUGGING POINT]
    //                         const iterator = stream[Symbol.asyncIterator]();
    //                         const firstResult = await iterator.next();
    //                         return { iterator, firstResult };
    //                     }
    //                 })();

    //                 if (process.stdout.isTTY) {
    //                     const historyIndex = await loadHistory();
    //                     const chatData = historyIndex[chatId];
    //                     const chatName = chatData?.name || '';
    //                     const title = (chatName && !chatName.startsWith('flow-') && !chatName.startsWith('Session ')) ? chatName : 'FluxFlow | Idle';
    //                     process.stdout.write(`\x1b]0;${title}\x07`);
    //                     process.stdout.write(`\x1b]633;P;TerminalTitle=${title}\x07`);
    //                 }

    //                 const { iterator, firstResult } = await Promise.race([streamPromise, timeoutPromise]);
    //                 janitorTtft = Date.now() - janitorReqStart;
    //                 let { value: firstChunk, done: firstDone } = firstResult;

    //                 if (!firstDone && firstChunk) {
    //                     const parts = firstChunk.candidates?.[0]?.content?.parts;
    //                     const chunkText = parts ? (effectiveProvider === 'Google' ? (parts[1]?.text || parts[0]?.text || '') : parts.filter(p => p.text && !p.thought).map(p => p.text).join('')) : (typeof firstChunk.text === 'function' ? firstChunk.text() : '');
    //                     if (chunkText) {
    //                         fullContent += chunkText;
    //                     }
    //                     lastUsage = firstChunk.usageMetadata;

    //                     for await (const chunk of { [Symbol.asyncIterator]: () => iterator }) {
    //                         const p = chunk.candidates?.[0]?.content?.parts;
    //                         const t = p ? (effectiveProvider === 'Google' ? (p[1]?.text || p[0]?.text || '') : p.filter(part => part.text && !part.thought).map(part => part.text).join('')) : (typeof chunk.text === 'function' ? chunk.text() : '');
    //                         if (t) fullContent += t;
    //                         lastUsage = chunk.usageMetadata;
    //                         // console.log(useNvidiaFallback, " : ", fullContent); // [DEBUGGING POINT]
    //                     }
    //                 }
    //             } catch (e) {
    //                 // console.log("ERROR: " + e); // [DEBUGGING POINT]
    //                 throw e;
    //             }

    //             if (fullContent) {
    //                 finalSynthesis = fullContent;
    //                 // console.log(`Fallback: ${useNvidiaFallback};  Provider: ${effectiveProvider}; Final Synthesis: ${finalSynthesis}`); // [DEBUGGING POINT]
    //                 if (lastUsage) {
    //                     const total = lastUsage.totalTokenCount || 0;
    //                     const cached = lastUsage.cachedContentTokenCount || 0;
    //                     // [SCHEMA] Gemini adds thoughts outside candidates; OpenAI-style nests reasoning inside completion.
    //                     const candidates = (lastUsage.candidatesTokenCount || 0) + (effectiveProvider === 'Google' ? (lastUsage.thoughtsTokenCount || 0) : 0);
    //                     const jModel = useNvidiaFallback
    //                         ? getFallbackValue('nvidia_janitor_fallback')
    //                         : (effectiveProvider === 'DeepSeek'
    //                             ? getFallbackValue('deepseek_fast_fallback')
    //                             : (effectiveProvider === 'ExpLabs' || effectiveProvider === 'ExperientialLabs'
    //                                 ? (getFallbackValue('explabs_fallback') || 'deepseek-v4-pro-0813')
    //                                 : (effectiveProvider === 'OpenRouter'
    //                                     ? getFallbackValue('janitor_open_router')
    //                                     : (janitorModel || (attempts === MAX_JANITOR_RETRIES ? getFallbackValue('janitor_default') : getFallbackValue('gemma_janitor_fallback_google'))))));
    //                     await addToUsage('tokens', total, effectiveProvider, jModel);
    //                     if (cached > 0) {
    //                         await addToUsage('cachedTokens', cached, effectiveProvider, jModel);
    //                     }
    //                     if (candidates > 0) {
    //                         await addToUsage('candidateTokens', candidates, effectiveProvider, jModel);
    //                     }
    //                     if (janitorTtft !== null && janitorTtft > 0) {
    //                         await addToUsage('ttft', janitorTtft, effectiveProvider, jModel);
    //                     }
    //                     recordTimedUsage({ provider: effectiveProvider, model: jModel, prompt: lastUsage.promptTokenCount || 0, cached, output: candidates, reasoning: lastUsage.thoughtsTokenCount || 0, ttft: janitorTtft });
    //                 }

    //                 // const date = new Date().toLocaleString();
    //                 // const janitorLogDir = path.join(LOGS_DIR, 'janitor');
    //                 // if (!fs.existsSync(janitorLogDir)) fs.mkdirSync(janitorLogDir, { recursive: true });
    //                 // fs.appendFileSync(path.join(janitorLogDir, 'debug.log'), `\n\n---------------------------------------------------\n\n\nDEBUG [${date}]: ${finalSynthesis}\n\n`);

    //                 // fs.writeFileSync('debug.log', `${finalSynthesis}`);
    //                 // fs.writeFileSync('janitorContentsChatHistory.json', `${JSON.stringify(janitorContents, null, 2)}`);
    //                 // fs.writeFileSync('janitorPrompt.log', `${janitorPrompt}`);

    //             } else {
    //                 throw new Error("No synthesis generated by Janitor.");
    //             }

    //             if (onBackgroundIncrement) {
    //                 onBackgroundIncrement();
    //                 await incrementUsage('background');
    //             }

    //             const janitorToolCalls = detectToolCalls(finalSynthesis);
    //             let scoreToolCalled = false;
    //             for (const janitorToolCall of janitorToolCalls) {
    //                 const toolName = janitorToolCall.toolName;
    //                 if (['addMemScore', 'add_mem_score', 'AddMemScore', 'addMemoryScore', 'AddMemoryScore'].includes(toolName)) {
    //                     scoreToolCalled = true;
    //                 }
    //                 const toolContext = { chatId: chatId, sessionId: chatId, history };
    //                 const result = await dispatchTool(toolName, janitorToolCall.args, toolContext);

    //                 // const date = new Date().toLocaleString();
    //                 // const janitorLogDir = path.join(LOGS_DIR, 'janitor');
    //                 // fs.appendFileSync(path.join(janitorLogDir, 'debug.log'), `DEBUG [${date}]: RESULT [${toolName}]: ${result}\n`);

    //                 if (toolName.toLowerCase() === 'memory') {
    //                     const isUserAction = janitorToolCall.args.includes("action='user'") || janitorToolCall.args.includes('action="user"');
    //                     if (isUserAction && !result.startsWith("ERROR")) {
    //                         if (onMemoryUpdated) onMemoryUpdated();
    //                         if (process.stdout.isTTY) {
    //                             process.stdout.write(`\x1b]0;Memory Updated\x07`);
    //                             process.stdout.write(`\x1b]633;P;TerminalTitle=Memory Updated\x07`);
    //                         }
    //                         await new Promise(resolve => setTimeout(resolve, 3000));
    //                     }
    //                 }
    //             }

    //             // Apply 0.05% global geometric decay if no memory was referenced/scored this turn
    //             if (!scoreToolCalled) {
    //                 try {
    //                     const memories = readEncryptedJson(MEMORIES_FILE, []);
    //                     if (memories.length > 0) {
    //                         const updatedMemories = [];
    //                         for (const mem of memories) {
    //                             if (mem.score === undefined) {
    //                                 mem.score = 0.5;
    //                             }
    //                             mem.score *= 0.99995; // 0.005% decay when no memory is referenced
    //                             if (mem.score < 0.05) mem.score = 0.0; // Cutoff cliff edge

    //                             mem.score = Math.round(mem.score * 100000) / 100000;
    //                             if (mem.score > 0) {
    //                                 updatedMemories.push(mem);
    //                             }
    //                         }
    //                         writeEncryptedJson(MEMORIES_FILE, updatedMemories);
    //                     }
    //                 } catch (decayErr) {
    //                     // Silently ignore or log background decay failure
    //                 }
    //             }

    //             break; // Success! Break retry loop.
    //         } catch (err) {
    //             attempts++;
    //             const date = new Date().toLocaleString();
    //             // if (process.stdout.isTTY) {
    //             //     process.stdout.write(`\u001b]0;Finalizing Error\u0007`);
    //             // }
    //             const errLog = err instanceof Error ? (() => { try { return JSON.parse(JSON.parse(err.message).error.message).error.message; } catch { return String(err); } })() : String(err);
    //             await new Promise(resolve => setTimeout(resolve, 1000));
    //             const janitorErrDir = path.join(LOGS_DIR, 'janitor');
    //             if (!fs.existsSync(janitorErrDir)) fs.mkdirSync(janitorErrDir, { recursive: true });
    //             fs.appendFileSync(path.join(janitorErrDir, 'error.log'), `ERROR [Attempt ${attempts}/${MAX_JANITOR_RETRIES + 1}] [${date}]: ${errLog}\n\n`);

    //             if (attempts > MAX_JANITOR_RETRIES) break;

    //             const backoff = Math.min(750 * Math.pow(2, attempts - 1), 5000);
    //             await new Promise(resolve => setTimeout(resolve, backoff));
    //         }
    //     }
    //     if (attempts) {
    //         const janitorErrDir = path.join(LOGS_DIR, 'janitor');
    //         fs.appendFileSync(path.join(janitorErrDir, 'error.log'), `-----------------------------------------------------------------------------\n\n`)

    //         // if (attempts >= MAX_JANITOR_RETRIES) {
    //         //     if (process.stdout.isTTY) {
    //         //         process.stdout.write(`\u001b]0;${isMemoryEnabled ? 'Finalizing Error' : 'Finalizing Skipped'}\u0007`);
    //         //     }
    //         //     await new Promise(resolve => setTimeout(resolve, 3000));
    //         // }
    //     }

    //     // Restore title based on chat name when janitor finishes
    //     if (process.stdout.isTTY) {
    //         try {
    //             const historyIndex = await loadHistory();
    //             const chatData = historyIndex[chatId];
    //             const chatName = chatData?.name || '';
    //             const title = (chatName && !chatName.startsWith('flow-') && !chatName.startsWith('Session ')) ? chatName : 'FluxFlow | Idle';
    //             process.stdout.write(`\x1b]0;${title}\x07`);
    //             process.stdout.write(`\x1b]633;P;TerminalTitle=${title}\x07`);
    //         } catch (e) {
    //             process.stdout.write('\x1b]0;FluxFlow | Idle\x07');
    //             process.stdout.write('\x1b]633;P;TerminalTitle=FluxFlow | Idle\x07');
    //         }
    //     }
};

export const maskCodeSpans = (text) => {
    if (!text || typeof text !== 'string') return text;
    const chars = text.split('');
    let inFence = false;
    let inInlineBacktick = false;
    let i = 0;

    while (i < chars.length) {
        // Check for triple-backtick fence toggle
        if (chars[i] === '`' && chars[i + 1] === '`' && chars[i + 2] === '`') {
            if (inFence) {
                // Closing fence: mask the 3 backticks and exit fence
                chars[i] = ' ';
                chars[i + 1] = ' ';
                chars[i + 2] = ' ';
                inFence = false;
            } else {
                // Opening fence: mask the 3 backticks and enter fence
                chars[i] = ' ';
                chars[i + 1] = ' ';
                chars[i + 2] = ' ';
                inFence = true;
            }
            i += 3;
            continue;
        }

        if (inFence) {
            // Mask everything inside the open code fence (preserving newlines if desired, or replacing all with spaces)
            if (chars[i] !== '\n' && chars[i] !== '\r') {
                chars[i] = ' ';
            }
            i++;
            continue;
        }

        // Check for single backtick inline span (when not in fence)
        if (chars[i] === '`') {
            if (!inInlineBacktick) {
                // When parsing completed or streaming text, enter inline backtick span
                // (Masks unclosed backticks up to end of line or next backtick to prevent streaming false positives)
                inInlineBacktick = true;
                chars[i] = ' ';
                i++;
                continue;
            } else {
                inInlineBacktick = false;
                chars[i] = ' ';
                i++;
                continue;
            }
        }

        if (inInlineBacktick) {
            if (chars[i] === '\n' || chars[i] === '\r') {
                // Inline backtick cannot cross newlines
                inInlineBacktick = false;
            } else {
                chars[i] = ' ';
            }
            i++;
            continue;
        }

        i++;
    }

    return chars.join('');
};

export const maskExecutedTools = (text, executedTools = null) => {
    if (!text || typeof text !== 'string') return text;
    const tools = executedTools || detectToolCalls(text);
    if (!tools || tools.length === 0) return text;
    const chars = text.split('');
    for (const tool of tools) {
        if (!tool.fullMatch) continue;
        let start = 0;
        while ((start = text.indexOf(tool.fullMatch, start)) !== -1) {
            // Mask the contents inside this tool call with spaces, preserving newlines
            for (let i = start; i < start + tool.fullMatch.length; i++) {
                if (chars[i] !== '\n' && chars[i] !== '\r') {
                    chars[i] = ' ';
                }
            }
            start += tool.fullMatch.length;
        }
    }
    return chars.join('');
};

export const getActiveToolContext = (text) => {
    // Strip leading thinking block ONLY so live tool sniffing ignores tool syntax drafted inside thinking
    const cleanText = stripLeadingThinking(text);

    // Blank out all open & closed code fences (```...```) and inline backtick spans using balance tracking
    // so any tool triggers drafted inside code blocks or backticks are 100% invisible to live tool sniffing.
    const scanText = maskCodeSpans(cleanText);

    RE_TOOL_CALL_FUNC.lastIndex = 0;
    let match;
    while ((match = RE_TOOL_CALL_FUNC.exec(scanText)) !== null) {
        const startIdx = match.index + match[0].length - 1; // Index of '('
        let balance = 0;
        let inString = null;
        let isEscaped = false;
        let closed = false;

        for (let i = startIdx; i < scanText.length; i++) {
            const char = scanText[i];
            if (!inString && (char === '"' || char === "'" || char === '`')) {
                inString = char;
                isEscaped = false;
            } else if (inString && char === inString && !isEscaped) {
                inString = null;
            }
            if (!inString) {
                if (char === '(') balance++;
                else if (char === ')') balance--;

                if (balance === 0) {
                    // Check for closing ']' after ')'
                    let j = i + 1;
                    while (j < scanText.length && /\s/.test(scanText[j])) j++;
                    if (j < scanText.length && scanText[j] === ']') {
                        closed = true;
                        RE_TOOL_CALL_FUNC.lastIndex = j + 1;
                        break;
                    }
                } else if (char === ']' && balance === 1 && i > startIdx) {
                    closed = true;
                    RE_TOOL_CALL_FUNC.lastIndex = i + 1;
                    break;
                }
            }
            if (char === '\\') isEscaped = !isEscaped;
            else isEscaped = false;
        }

        if (!closed && !inString) {
            let lastNonWsIdx = scanText.length - 1;
            while (lastNonWsIdx > startIdx && /\s/.test(scanText[lastNonWsIdx])) {
                lastNonWsIdx--;
            }
            if (lastNonWsIdx > startIdx) {
                const lastChar = scanText[lastNonWsIdx];
                if ((lastChar === ')' && balance === 0) || (lastChar === ']' && (balance === 0 || balance === 1))) {
                    closed = true;
                    RE_TOOL_CALL_FUNC.lastIndex = lastNonWsIdx + 1;
                }
            }
        }

        if (!closed) {
            return { inside: true, toolName: match[1], startIndex: match.index, args: cleanText.substring(match.index + match[0].length) };
        }
    }
    return { inside: false };
};

const getContextSafeText = (text, stripThoughts = true) => {
    const toolRegex = RE_TOOL_CALL_FUNC;
    toolRegex.lastIndex = 0;
    let result = '';
    let lastIdx = 0;
    let match;

    while ((match = toolRegex.exec(text)) !== null) {
        const before = text.substring(lastIdx, match.index);
        result += (stripThoughts && lastIdx === 0) ? stripLeadingThinking(before) : before;

        const startIdx = match.index + match[0].length - 1;
        let balance = 0;
        let inString = null;
        let endIdx = -1;

        for (let i = startIdx; i < text.length; i++) {
            const char = text[i];
            if (inString) {
                if (char === inString) {
                    // Check if escaped: count backslashes preceding this quote
                    let backslashCount = 0;
                    for (let j = i - 1; j >= 0 && text[j] === '\\'; j--) {
                        backslashCount++;
                    }
                    if (backslashCount % 2 === 0) {
                        inString = null;
                    }
                }
            } else {
                if (char === '"' || char === "'" || char === '`') {
                    inString = char;
                } else if (char === '(') {
                    balance++;
                } else if (char === ')') {
                    balance--;
                    if (balance === 0) {
                        let j = i + 1;
                        while (j < text.length && /\s/.test(text[j])) j++;
                        if (j < text.length && text[j] === ']') {
                            endIdx = j;
                            break;
                        }
                    }
                }
            }
        }

        if (endIdx !== -1) {
            result += '[action:' + match[1] + '()]';
            lastIdx = endIdx + 1;
            toolRegex.lastIndex = lastIdx;
        } else {
            result += '[action:' + match[1] + '(';
            lastIdx = text.length;
            break;
        }
    }

    if (lastIdx < text.length) {
        result += (stripThoughts && lastIdx === 0) ? stripLeadingThinking(text.substring(lastIdx)) : text.substring(lastIdx);
    }
    return result;
};

const contextSafeReplace = (text, regex, replacement) => {
    const toolRegex = RE_TOOL_CALL_FUNC;
    toolRegex.lastIndex = 0;
    let result = '';
    let lastIdx = 0;
    let match;

    while ((match = toolRegex.exec(text)) !== null) {
        const before = text.substring(lastIdx, match.index);
        result += before.replace(regex, replacement);

        const startIdx = match.index + match[0].length - 1;
        let balance = 0;
        let inString = null;
        let endIdx = -1;

        for (let i = startIdx; i < text.length; i++) {
            const char = text[i];
            if (inString) {
                if (char === inString) {
                    // Check if escaped: count backslashes preceding this quote
                    let backslashCount = 0;
                    for (let j = i - 1; j >= 0 && text[j] === '\\'; j--) {
                        backslashCount++;
                    }
                    if (backslashCount % 2 === 0) {
                        inString = null;
                    }
                }
            } else {
                if (char === '"' || char === "'" || char === '`') {
                    inString = char;
                } else if (char === '(') {
                    balance++;
                } else if (char === ')') {
                    balance--;
                    if (balance === 0) {
                        let j = i + 1;
                        while (j < text.length && /\s/.test(text[j])) j++;
                        if (j < text.length && text[j] === ']') {
                            endIdx = j;
                            break;
                        }
                    }
                }
            }
        }

        if (endIdx !== -1) {
            result += text.substring(match.index, endIdx + 1);
            lastIdx = endIdx + 1;
            toolRegex.lastIndex = lastIdx;
        } else {
            result += text.substring(match.index);
            lastIdx = text.length;
            break;
        }
    }

    if (lastIdx < text.length) {
        result += text.substring(lastIdx).replace(regex, replacement);
    }
    return result;
};

const getSanitizedText = (text) => {
    return getContextSafeText(text, true);
};

const normalizeCompatToolName = (toolName) => {
    const cleanKey = toolName.toLowerCase().replace(/_/g, '');
    if (ALIAS_MAP[cleanKey]) return ALIAS_MAP[cleanKey];
    return toolName
        .split('_')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join('');
};

const translateKimiToolCalls = (text) => {
    if (!text) return text;

    RE_KIMI_TOOL_CALL.lastIndex = 0;
    let result = text.replace(RE_KIMI_TOOL_CALL, (match, toolName, argsJsonStr) => {
        let parsedArgs = '';
        try {
            const argsObj = JSON.parse(argsJsonStr.trim());
            if (argsObj && typeof argsObj === 'object') {
                const argPairs = Object.entries(argsObj).map(([key, val]) => {
                    const stringVal = typeof val === 'string'
                        ? val
                        : JSON.stringify(val);
                    return `${key}=${JSON.stringify(stringVal)}`;
                });
                parsedArgs = argPairs.join(', ');
            }
        } catch (e) {
            const pairs = [];
            const pairRegex = RE_KIMI_JSON_PAIR;
            pairRegex.lastIndex = 0;
            let pMatch;
            while ((pMatch = pairRegex.exec(argsJsonStr)) !== null) {
                const key = pMatch[1];
                const val = pMatch[2] !== undefined ? pMatch[2] : pMatch[0].split(':').slice(1).join(':').trim();
                pairs.push(`${key}=${JSON.stringify(val)}`);
            }
            if (pairs.length > 0) {
                parsedArgs = pairs.join(', ');
            } else {
                parsedArgs = argsJsonStr.trim();
            }
        }

        const normToolName = normalizeCompatToolName(toolName);
        return `[action:${normToolName}(${parsedArgs})]`;
    });

    RE_KIMI_SECTION_BEGIN.lastIndex = 0;
    RE_KIMI_SECTION_END.lastIndex = 0;
    result = result.replace(RE_KIMI_SECTION_BEGIN, '');
    result = result.replace(RE_KIMI_SECTION_END, '');

    return result;
};

const translateDeepSeekToolCalls = (text, { allowTruncated = true } = {}) => {
    if (!text || !text.includes('DSML')) return text;

    // Lightweight recursive-descent parser for DeepSeek DSML grammar:
    //   Calls     := <｜DSML｜calls> (Invoke | stray)* </｜DSML｜calls>?
    //   Invoke    := <｜DSML｜invoke name="..."> (Parameter | stray)* </｜DSML｜invoke>?
    //   Parameter := <｜DSML｜parameter name="..." ...> Value </｜DSML｜parameter>?
    const RE_DSML_TAG = /<(\/?)\s*[｜|]+\s*DSML\s*[｜|]+\s*(calls|function_calls|invoke|parameter)\b([^>]*)>/gi;
    const RE_ATTR_NAME = /\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

    const nextTagFrom = (pos) => {
        RE_DSML_TAG.lastIndex = pos;
        const m = RE_DSML_TAG.exec(text);
        if (!m) return null;
        const nameMatch = RE_ATTR_NAME.exec(m[3] || '');
        return {
            start: m.index,
            end: m.index + m[0].length,
            isClose: m[1] === '/',
            tag: m[2].toLowerCase(),
            name: nameMatch ? (nameMatch[1] ?? nameMatch[2] ?? '') : ''
        };
    };

    const parseParameter = (openTag, pos) => {
        const closeTag = nextTagFrom(pos);
        if (!closeTag) {
            // Truncated parameter at EOF: capture value up to any trailing partial '<...DSML' tag
            const partialIdx = text.indexOf('<', pos);
            const rawVal = partialIdx !== -1 && /<\s*\/?\s*｜+\s*DSML/i.test(text.slice(partialIdx))
                ? text.slice(pos, partialIdx)
                : text.slice(pos);
            return { key: openTag.name, val: rawVal, nextPos: text.length };
        }
        if (closeTag.isClose && closeTag.tag === 'parameter') {
            return { key: openTag.name, val: text.slice(pos, closeTag.start), nextPos: closeTag.end };
        }
        // Unclosed parameter before another DSML tag: recover value up to the next tag
        return { key: openTag.name, val: text.slice(pos, closeTag.start), nextPos: closeTag.start };
    };

    const parseInvoke = (openTag, pos) => {
        const argPairs = [];
        let cursor = pos;
        let sawClose = false;

        while (cursor < text.length) {
            const t = nextTagFrom(cursor);
            if (!t) {
                cursor = text.length;
                break;
            }
            if (!t.isClose && t.tag === 'parameter') {
                const param = parseParameter(t, t.end);
                if (param.key) {
                    argPairs.push(`${param.key}=${JSON.stringify(param.val)}`);
                }
                cursor = param.nextPos;
            } else if (t.isClose && t.tag === 'invoke') {
                sawClose = true;
                cursor = t.end;
                break;
            } else if (
                (!t.isClose && (t.tag === 'invoke' || t.tag === 'calls' || t.tag === 'function_calls')) ||
                (t.isClose && (t.tag === 'calls' || t.tag === 'function_calls'))
            ) {
                // Missing </invoke> before next invoke or </calls>
                cursor = t.start;
                break;
            } else {
                cursor = t.end;
            }
        }

        if (!openTag.name || (!sawClose && (!allowTruncated || argPairs.length === 0))) {
            return { action: '', nextPos: cursor };
        }
        const normToolName = normalizeCompatToolName(openTag.name);
        return { action: `[action:${normToolName}(${argPairs.join(', ')})]`, nextPos: cursor };
    };

    const parseCalls = (pos) => {
        const actions = [];
        let cursor = pos;

        while (cursor < text.length) {
            const t = nextTagFrom(cursor);
            if (!t) {
                cursor = text.length;
                break;
            }
            if (!t.isClose && t.tag === 'invoke') {
                const inv = parseInvoke(t, t.end);
                if (inv.action) actions.push(inv.action);
                cursor = inv.nextPos;
            } else if (t.isClose && (t.tag === 'calls' || t.tag === 'function_calls')) {
                cursor = t.end;
                break;
            } else if (!t.isClose && t.tag === 'parameter') {
                // Orphaned parameter inside <calls>: consume & discard
                const param = parseParameter(t, t.end);
                cursor = param.nextPos;
            } else {
                cursor = t.end;
            }
        }

        return { output: actions.join('\n'), nextPos: cursor };
    };

    // Walk document while preserving code fences / inline backticks
    let out = '';
    let i = 0;
    while (i < text.length) {
        if (text[i] === '`') {
            let tickLen = 0;
            while (i + tickLen < text.length && text[i + tickLen] === '`') tickLen++;
            const fence = '`'.repeat(tickLen);
            const closeIdx = text.indexOf(fence, i + tickLen);
            if (closeIdx !== -1) {
                out += text.slice(i, closeIdx + tickLen);
                i = closeIdx + tickLen;
                continue;
            } else {
                out += fence;
                i += tickLen;
                continue;
            }
        }

        const t = nextTagFrom(i);
        if (!t) {
            // Strip any trailing truncated DSML tag fragment at EOF (e.g. "<｜DSML｜invoke name=\"read\"")
            const tail = text.slice(i);
            const truncIdx = tail.search(/<\s*\/?\s*｜+\s*DSML\b[^>]*$/i);
            out += truncIdx !== -1 ? tail.slice(0, truncIdx) : tail;
            break;
        }

        // Preserve prose before the DSML tag (unless it's inside a code span we haven't reached yet)
        const tickBefore = text.indexOf('`', i);
        if (tickBefore !== -1 && tickBefore < t.start) {
            out += text.slice(i, tickBefore);
            i = tickBefore;
            continue;
        }

        out += text.slice(i, t.start);

        if (!t.isClose && (t.tag === 'calls' || t.tag === 'function_calls')) {
            const parsed = parseCalls(t.end);
            out += parsed.output;
            i = parsed.nextPos;
        } else if (!t.isClose && t.tag === 'invoke') {
            const inv = parseInvoke(t, t.end);
            out += inv.action;
            i = inv.nextPos;
        } else if (!t.isClose && t.tag === 'parameter') {
            // Orphaned top-level parameter: consume & discard
            const param = parseParameter(t, t.end);
            i = param.nextPos;
        } else {
            // Orphaned closing tag (e.g. </｜DSML｜calls>, </｜DSML｜invoke>): discard
            i = t.end;
        }
    }

    return out.trim();
};


export const detectToolCalls = (text, { isStreaming = false } = {}) => {
    if (!text) return [];
    const translatedText = translateDeepSeekToolCalls(translateKimiToolCalls(text), { allowTruncated: !isStreaming });
    // Strip leading thinking block ONLY if the response starts with thinking
    const cleanText = stripLeadingThinking(translatedText);
    const results = [];
    // Blank out all open & closed code fences (```...```) and inline backtick spans using balance tracking
    // so any tool triggers written inside code blocks or backticks are completely ignored.
    const scanText = maskCodeSpans(cleanText);
    const toolRegex = RE_TOOL_CALL_ANY;
    toolRegex.lastIndex = 0;

    let match;
    while ((match = toolRegex.exec(scanText)) !== null) {
        const toolName = match[1];
        const startIdx = match.index + match[0].length - 1; // Index of '('

        let balance = 0;
        let inString = null;
        let endIdx = -1;
        let closingParenIdx = -1;
        let nextToolIdx = -1;

        for (let i = startIdx; i < scanText.length; i++) {
            const char = scanText[i];

            if (inString) {
                if (char === inString) {
                    // Check if escaped: count backslashes preceding this quote
                    let backslashCount = 0;
                    for (let j = i - 1; j >= 0 && scanText[j] === '\\'; j--) {
                        backslashCount++;
                    }
                    if (backslashCount % 2 === 0) {
                        inString = null;
                    }
                }
            } else {
                // If we encounter a new unescaped tool/action invocation prefix before this one closed, abort this broken one
                if (i > startIdx && (char === '[' || char === '<') && (scanText.startsWith('[action:', i) || scanText.startsWith('[tool:', i) || scanText.startsWith('<action:', i) || scanText.startsWith('<tool:', i))) {
                    nextToolIdx = i;
                    break;
                }

                if (char === '"' || char === "'" || char === '`') {
                    inString = char;
                } else if (char === '(') {
                    balance++;
                } else if (char === ')') {
                    balance--;
                    if (balance === 0) {
                        closingParenIdx = i;
                        // Look for closing ']' or '>'
                        let j = i + 1;
                        while (j < scanText.length && /\s/.test(scanText[j])) j++;
                        if (j < scanText.length && (scanText[j] === ']' || scanText[j] === '>')) {
                            while (j + 1 < scanText.length && (scanText[j + 1] === ']' || scanText[j + 1] === '>')) {
                                j++;
                            }
                            endIdx = j;
                            break;
                        }
                    }
                }
            }
        }

        // Repair logic if tool call wasn't properly closed with )] (after streaming completes, or once the next tool call starts)
        if ((!isStreaming || nextToolIdx !== -1) && endIdx === -1 && !inString) {
            const segmentEnd = nextToolIdx !== -1 ? nextToolIdx : scanText.length;
            let lastNonWsIdx = segmentEnd - 1;
            while (lastNonWsIdx > startIdx && /\s/.test(scanText[lastNonWsIdx])) {
                lastNonWsIdx--;
            }

            if (lastNonWsIdx > startIdx) {
                const lastChar = scanText[lastNonWsIdx];
                if ((lastChar === ']' || lastChar === '>') && closingParenIdx === -1) {
                    // Only ']' at the end -> treat as ')]' (strip trailing duplicate ']' / '>')
                    let firstClosingIdx = lastNonWsIdx;
                    while (firstClosingIdx - 1 > startIdx && (scanText[firstClosingIdx - 1] === ']' || scanText[firstClosingIdx - 1] === '>')) {
                        firstClosingIdx--;
                    }
                    closingParenIdx = firstClosingIdx;
                    endIdx = lastNonWsIdx;
                } else if (lastChar === ')' && closingParenIdx === lastNonWsIdx) {
                    // Only ')' at the end -> treat as ')]'
                    endIdx = lastNonWsIdx;
                }
            }
        }

        if (endIdx !== -1) {
            const finalArgsText = cleanText.substring(startIdx + 1, closingParenIdx);
            const finalFullMatch = cleanText.substring(match.index, endIdx + 1);

            results.push({
                fullMatch: finalFullMatch,
                toolName: toolName.trim(),
                args: finalArgsText.trim()
            });
            toolRegex.lastIndex = endIdx + 1;
        }
    }

    return results;
};

const diagnoseUnexecutedTools = (text) => {
    if (!text) return null;
    const cleanText = stripLeadingThinking(text);
    const issues = [];
    const triggerRegex = /[\[<]\s*(?:tool:(?:functions\.)?|action:(?:functions\.)?|action:)([a-zA-Z0-9_]+)\s*\(/gi;
    const matches = [];
    let m;
    while ((m = triggerRegex.exec(cleanText)) !== null) {
        matches.push({
            toolName: m[1],
            index: m.index,
            parenIndex: m.index + m[0].length - 1
        });
    }

    for (let k = 0; k < matches.length; k++) {
        const item = matches[k];
        const nextStart = k + 1 < matches.length ? matches[k + 1].index : cleanText.length;
        const segment = cleanText.substring(item.index, nextStart);

        const openParenIdx = segment.indexOf('(');
        const argsPart = openParenIdx !== -1 ? segment.substring(openParenIdx + 1) : '';

        // Check if segment is actually a validly closed tool call
        let balance = 0;
        let inString = null;
        let closed = false;

        for (let i = 0; i < argsPart.length; i++) {
            const char = argsPart[i];
            if (inString) {
                if (char === inString) {
                    let backslashCount = 0;
                    for (let j = i - 1; j >= 0 && argsPart[j] === '\\'; j--) {
                        backslashCount++;
                    }
                    if (backslashCount % 2 === 0) {
                        inString = null;
                    }
                }
            } else {
                if (char === '"' || char === "'" || char === '`') {
                    inString = char;
                } else if (char === '(') {
                    balance++;
                } else if (char === ')') {
                    if (balance > 0) {
                        balance--;
                    } else {
                        // Look for closing ']'
                        let j = i + 1;
                        while (j < argsPart.length && /\s/.test(argsPart[j])) j++;
                        if (j < argsPart.length && argsPart[j] === ']') {
                            closed = true;
                            break;
                        }
                    }
                }
            }
        }

        if (!closed) {
            const trimmedSeg = segment.trim();
            let reason = '';
            if (inString) {
                reason = `Unclosed quote string (${inString}) inside arguments and missed closing delimiter ')]'`;
            } else if (trimmedSeg.endsWith(']')) {
                reason = `Missing closing ')' before ']' (e.g. found "...]")`;
            } else if (trimmedSeg.endsWith(')')) {
                reason = `Missing closing ']' after ')' (e.g. found "...)" instead of "...)]")`;
            } else if (!trimmedSeg.includes(')') && !trimmedSeg.includes(']')) {
                reason = `Missing closing delimiter ')]'`;
            } else {
                reason = `Malformed or unclosed call syntax (missing ')]')`;
            }
            issues.push(`• [action:${item.toolName}(...)]: ${reason}. Expected: [action:${item.toolName}(arg1="...", arg2="...")]`);
        }
    }

    // Check for missing opening bracket '[': e.g. action:ReadFile(...) or tool:ReadFile(...)
    const bareTriggerPattern = /(?:^|[^\w\[])(?:tool|action):(?:functions\.)?([a-zA-Z0-9_]+)\s*\(/gi;
    let bareMatch;
    while ((bareMatch = bareTriggerPattern.exec(cleanText)) !== null) {
        const toolName = bareMatch[1];
        const matchIdx = bareMatch.index + (bareMatch[0].indexOf(':') - (bareMatch[0].startsWith('action') || bareMatch[0].startsWith('tool') ? 0 : 1));
        const prevChar = matchIdx > 0 ? cleanText[matchIdx - 1] : '';
        if (prevChar !== '[' && isKnownTool(toolName)) {
            issues.push(`• action:${toolName}(...): Missing opening bracket '['. Expected: [action:${toolName}(...)]`);
        }
    }

    // Check for missing 'action:' prefix: e.g. [ReadFile(...)], [WriteFile(...)], [Run(...)]
    const potentialToolPattern = /\[\s*(?:functions\.)?([a-zA-Z0-9_]+)\s*\(/g;
    let potentialMatch;
    while ((potentialMatch = potentialToolPattern.exec(cleanText)) !== null) {
        const candidateName = potentialMatch[1];
        if (candidateName !== 'action' && candidateName !== 'tool' && isKnownTool(candidateName)) {
            issues.push(`• [${candidateName}(...)]: Missing 'action:' prefix. Expected: [action:${candidateName}(...)]`);
        }
    }

    // Check if tool pattern was attempted without parenthesis: e.g. [action:ReadFile path="..."]
    const malformedNoParenPattern = /\[\s*(?:tool|action)\s*:\s*(?:functions\.)?([a-zA-Z0-9_]+)(?!\s*\()/gi;
    let malformedMatch;
    while ((malformedMatch = malformedNoParenPattern.exec(cleanText)) !== null) {
        const toolName = malformedMatch[1];
        if (isKnownTool(toolName)) {
            issues.push(`• [action:${toolName}...]: Missing opening '(' for tool arguments. Expected: [action:${toolName}(...)]`);
        }
    }

    return issues.length > 0 ? issues.join('\n') : null;
};


/**
 * Initializes the new Gemini client
 */
export const initAI = (apiKey, settings = {}) => {
    if (!apiKey) return null;
    globalSettings = settings;
    client = new GoogleGenAI({ apiKey });

    // 🧹 GLOBAL PERFORMANCE BUFFER CLEANUP
    // Prevents Node's undici/fetch performance entries from accumulating (capped at 1M default)
    // This covers ALL providers including Gemini SDK's internal HTTP calls
    if (!globalThis.__perfCleanupInstalled) {
        globalThis.__perfCleanupInstalled = true;

        // Periodic sweeper (every 60s) as a safety net
        setInterval(() => {
            if (typeof performance !== 'undefined' && performance.clearMeasures) {
                performance.clearMeasures();
                performance.clearMarks();
            }
        }, 60000);

        // Monkey-patch global fetch to auto-clear after every request
        const originalFetch = globalThis.fetch;
        globalThis.fetch = async (...args) => {
            try {
                const response = await originalFetch(...args);
                if (typeof performance !== 'undefined' && performance.clearMeasures) {
                    performance.clearMeasures();
                    performance.clearMarks();
                }
                return response;
            } catch (e) {
                if (typeof performance !== 'undefined' && performance.clearMeasures) {
                    performance.clearMeasures();
                    performance.clearMarks();
                }
                throw e;
            }
        };
    }
};

/**
 * Extract service tier from model name suffix (:flex or :priority)
 * Returns { serviceTier, cleanModel } - serviceTier is undefined if no suffix found
 */
const getServiceTierFromModel = (modelName) => {
    if (!modelName) return { serviceTier: undefined, cleanModel: modelName };
    const lower = modelName.toLowerCase();
    if (lower.endsWith(':flex')) {
        return { serviceTier: 'flex', cleanModel: modelName.slice(0, -5) };
    }
    if (lower.endsWith(':priority')) {
        return { serviceTier: 'priority', cleanModel: modelName.slice(0, -9) };
    }
    return { serviceTier: undefined, cleanModel: modelName };
};

/**
 * Generic helper to generate non-streaming content from any provider
 */
export const generateSimpleContent = async (settings, model, contents, systemInstruction, thinkingLevel = 'Fast', temperature = 0.75, usageKey = 'agent') => {
    return withRetry(async () => {
        const { aiProvider = 'Google', apiKey, mode } = settings;
        let fullText = '';
        let usageMetadata = null;

        // Normalize string prompt to GenAI content array format
        const normalizedContents = typeof contents === 'string'
            ? [{ role: 'user', parts: [{ text: contents }] }]
            : contents;

        const abortController = new AbortController();
        const signal = abortController.signal;

        let connectionPollInterval = setInterval(() => {
            if (TERMINATION_SIGNAL) {
                abortController.abort();
                clearInterval(connectionPollInterval);
            }
        }, 100);

        const subagentReqStart = Date.now();
        let subagentTtft = null;

        try {
            let stream;
            if (aiProvider === 'Ollama') {
                stream = (await loadProvider('Ollama'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature, settings.systemSettings?.ollamaEndpoint || 'Cloud');
            } else if (aiProvider === 'OpenRouter') {
                stream = (await loadProvider('OpenRouter'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'DeepSeek') {
                stream = (await loadProvider('DeepSeek'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'Mistral') {
                stream = (await loadProvider('Mistral'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'NVIDIA') {
                stream = (await loadProvider('NVIDIA'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'InferX') {
                stream = (await loadProvider('InferX'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'SenseNova') {
                stream = (await loadProvider('SenseNova'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'AIHubMix') {
                stream = (await loadProvider('AIHubMix'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'Poolside') {
                stream = (await loadProvider('Poolside'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === '9router' || aiProvider === '9Router') {
                stream = (await loadProvider('NineRouter'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'ExpLabs' || aiProvider === 'ExperientialLabs') {
                stream = (await loadProvider('ExpLabs'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'Infron' || aiProvider === 'infron') {
                stream = (await loadProvider('Infron'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'Numes' || aiProvider === 'numes') {
                stream = (await loadProvider('Numes'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'TokenHarbor' || aiProvider === 'Token Harbor' || aiProvider === 'tokenharbor' || aiProvider === 'token_harbor' || aiProvider === 'thk') {
                stream = (await loadProvider('TokenHarbor'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'APInex' || aiProvider === 'apinex' || aiProvider === 'apx') {
                stream = (await loadProvider('APInex'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'xKiro' || aiProvider === 'xkiro' || aiProvider === 'kiro') {
                stream = (await loadProvider('xKiro'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'CoArena' || aiProvider === 'coarena') {
                stream = (await loadProvider('CoArena'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature);
            } else if (aiProvider === 'c_openai' || aiProvider === 'Custom (OpenAI)') {
                let cBaseUrl = settings.baseUrlOverride || settings.systemSettings?.customOpenAIBaseUrl || '';
                if (!settings.baseUrlOverride) {
                    try { cBaseUrl = (await resolveKeyBaseUrl('c_openai')) || cBaseUrl; } catch (e) { }
                }
                stream = (await loadProvider('c_openai'))(apiKey, model, normalizedContents, systemInstruction, thinkingLevel, mode, isModelMultimodal(model), signal, temperature, cBaseUrl);
            } else {
                const googleClient = getGoogleClient(apiKey);
                const { serviceTier: simpleServiceTier, cleanModel: simpleCleanModel } = getServiceTierFromModel(model);
                const simpleConfig = {
                    systemInstruction: systemInstruction,
                    temperature: temperature,
                    thinkingConfig: (() => {
                        const modelLower = (model || "").toLowerCase();
                        const isGemma4 = modelLower.includes('gemma-4') || modelLower.startsWith('gemma');
                        const isGemini3 = modelLower.includes('gemini-3');

                        if (isGemma4 || isGemini3) {
                            if (isGemma4) {
                                if (thinkingLevel.toLowerCase() !== 'xhigh' || false) return { includeThoughts: false, thinkingLevel: ThinkingLevel.MINIMAL };
                                else return { includeThoughts: true, thinkingLevel: ThinkingLevel.HIGH };
                            }
                            return {
                                includeThoughts: true,
                                thinkingLevel: {
                                    'Fast': modelLower.includes('pro') ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
                                    'Low': ThinkingLevel.LOW,
                                    'Medium': ThinkingLevel.MEDIUM,
                                    'Standard': ThinkingLevel.MEDIUM,
                                    'High': ThinkingLevel.HIGH,
                                    'xHigh': ThinkingLevel.HIGH
                                }[thinkingLevel] || ThinkingLevel.MEDIUM
                            };
                        } else {
                            const budget = {
                                'Fast': 0,
                                'Low': 512,
                                'Medium': 2048,
                                'Standard': 2048,
                                'High': 16384,
                                'xHigh': 24576
                            }[thinkingLevel] || 2048;

                            if (budget === 0) {
                                return { includeThoughts: false };
                            }
                            return {
                                includeThoughts: true,
                                thinkingBudget: budget
                            };
                        }
                    })()
                };
                if (simpleServiceTier) {
                    simpleConfig.serviceTier = simpleServiceTier;
                }
                const genStream = await googleClient.models.generateContentStream({
                    model: simpleCleanModel,
                    contents: normalizedContents,
                    config: simpleConfig
                }, { signal });
                stream = genStream;
            }

            for await (const chunk of stream) {
                if (TERMINATION_SIGNAL) {
                    throw new Error('Subagent task was cancelled.');
                }
                if (settings?.taskId && typeof subagentProgress !== 'undefined') {
                    const taskObj = subagentProgress.find(t => t.id === settings.taskId);
                    if (taskObj && taskObj.status === 'cancelled') {
                        throw new Error('Subagent task was cancelled.');
                    }
                }
                if (subagentTtft === null && (chunk.candidates?.[0]?.content?.parts || chunk.text)) {
                    subagentTtft = Date.now() - subagentReqStart;
                }
                let chunkText = '';
                if (chunk.candidates?.[0]?.content?.parts) {
                    for (const part of chunk.candidates[0].content.parts) {
                        if (part.text && !part.thought) {
                            fullText += part.text;
                            chunkText += part.text;
                        }
                    }
                }
                const chunkWordCount = chunkText ? estimateTokenCount(chunkText) : 0;
                if (settings && typeof settings.onTokenChunk === 'function') {
                    settings.onTokenChunk(chunkText, chunkWordCount);
                }
                if (chunk.usageMetadata) usageMetadata = chunk.usageMetadata;
            }
        } finally {
            clearInterval(connectionPollInterval);
        }

        if (usageMetadata) {
            const total = usageMetadata.totalTokenCount || 0;
            const cached = usageMetadata.cachedContentTokenCount || 0;
            // [SCHEMA] Gemini adds thoughts outside candidates; OpenAI-style nests reasoning inside completion.
            const candidates = (usageMetadata.candidatesTokenCount || 0) + (aiProvider === 'Google' ? (usageMetadata.thoughtsTokenCount || 0) : 0);
            await addToUsage('tokens', total, aiProvider, model);
            if (cached > 0) {
                await addToUsage('cachedTokens', cached, aiProvider, model);
            }
            if (candidates > 0) {
                await addToUsage('candidateTokens', candidates, aiProvider, model);
            }
            if (subagentTtft !== null && subagentTtft > 0) {
                await addToUsage('ttft', subagentTtft, aiProvider, model);
            }
            recordTimedUsage({ provider: aiProvider, model, prompt: usageMetadata.promptTokenCount || 0, cached, output: candidates, reasoning: usageMetadata.thoughtsTokenCount || 0, ttft: subagentTtft });
            if (settings && typeof settings.onUsage === 'function') {
                settings.onUsage({
                    totalTokenCount: total,
                    cachedContentTokenCount: cached,
                    candidatesTokenCount: candidates
                });
            }
        }
        await incrementUsage('agent', aiProvider);

        return { text: fullText, usageMetadata };
    });
};

/**
 * Detects past chats with substantial turn-level memories, batch-summarizes/merges them

 * into an on-device L2 cache file using stacked tool calls, and purges them from L1.
 */
// const consolidatePastMemories = async (currentChatId, settings, tempStorage = null) => {
//     tempStorage = tempStorage || readEncryptedJson(TEMP_MEM_FILE, {});
//     try {
//         const { aiProvider = 'Google' } = settings;

//         // 1. Calculate total memories across all chats in L1
//         const totalMemoriesCount = Object.values(tempStorage).flat().length;
//         if (totalMemoriesCount <= 5) return;

//         // 2. Identify past chats that have more than 2 individual memories in L1
//         const chatsToSummarize = Object.keys(tempStorage).filter(id => {
//             return id !== currentChatId && Array.isArray(tempStorage[id]) && tempStorage[id].length > 2;
//         });

//         if (chatsToSummarize.length === 0) return;

//         // 3. Construct a single batch prompt for the model
//         let prompt = `You are a silent background process for the FluxFlow CLI Agent.
// Your task is to summarize or merge temporary context memories from one or more past conversation sessions.
// For each Chat ID provided, you must output a tool call to save the consolidated summary.

// The tool call format MUST be:
// [tool:functions.saveSummary(id="<chat-id>", summary="<updated summary string, max 400 words>")]

// Guidelines:
// - Create a single, updated, highly cohesive, and concise summary statement (max 400 words) for each Chat ID. It should contain WHAT user talked about, WHAT were the tasks, Temporal info, HOW/WHAT the model responded. DON'T REMOVE ANY KEY AND TURN BY TURN INFO DENSITY.
// - Focus on key goals, preferences, modified files, and technical decisions.
// - Under no circumstances write normal conversational text. Output ONLY the tool calls.
// - You can stack multiple tool calls for multiple chats.

// Chats to process:

// `;

//         const cacheStorage = readEncryptedJson(TEMP_MEM_CHAT_FILE, {});
//         for (const id of chatsToSummarize) {
//             const rawMemories = tempStorage[id];
//             const newMemoryListStr = rawMemories.map(m => `- ${m}`).join('\n');
//             const oldSummary = cacheStorage[id];

//             prompt += `[Chat ID: ${id}]\n`;
//             if (oldSummary) {
//                 prompt += `- Existing Summary: "${oldSummary}"\n`;
//                 prompt += `\n-- New Memories to integrate:\n${newMemoryListStr}\n\n`;
//             } else {
//                 prompt += `-- Individual Memories:\n${newMemoryListStr}\n\n`;
//             }
//         }

//         // 4. Send the batch request with a programmatic retry loop (max 3 attempts)
//         let attempts = 0;
//         const maxAttempts = 5;
//         let success = false;

//         let targetModel = getFallbackValue('gemma_janitor_fallback_google');
//         if (aiProvider === 'OpenRouter') targetModel = getFallbackValue('janitor_open_router');
//         if (aiProvider === 'DeepSeek') targetModel = getFallbackValue('deepseek_level_1');
//         if (aiProvider === 'Mistral') targetModel = getFallbackValue('mistral_level_1');
//         if (aiProvider === 'NVIDIA') targetModel = getFallbackValue('nvidia_janitor_fallback');
//         if (aiProvider === 'InferX') targetModel = getFallbackValue('inferx_fallback');
//         if (aiProvider === 'SenseNova') targetModel = getFallbackValue('sensenova_fallback');
//         if (aiProvider === 'AIHubMix') targetModel = getFallbackValue('aihubmix_fallback');
//         if (aiProvider === 'Poolside') targetModel = getFallbackValue('poolside_fallback');
//         if (aiProvider === '9router' || aiProvider === '9Router') targetModel = getFallbackValue('9router_fallback');

//         while (attempts <= maxAttempts && !success) {
//             // console.log(targetModel, settings);
//             attempts++;
//             try {
//                 const response = await generateSimpleContent(settings, targetModel, prompt, null, 'Fast', 0.75, 'background');

//                 const responseText = response.text || '';
//                 const janitorToolCalls = detectToolCalls(responseText);

//                 if (janitorToolCalls.length === 0) {
//                     throw new Error("No tool calls detected in synthesis response");
//                 }

//                 for (const janitorToolCall of janitorToolCalls) {
//                     const toolName = janitorToolCall.toolName;
//                     if (['saveSummary', 'saveSumary', 'SaveSummary', 'SaveSumary'].includes(toolName)) {
//                         await dispatchTool(toolName, janitorToolCall.args, { chatId: currentChatId });
//                     }
//                 }



//                 success = true;
//             } catch (err) {
//                 if (attempts >= maxAttempts) {
//                     throw new Error(`Failed after ${maxAttempts} attempts. Last error: ${err.message}`);
//                 }
//             }
//         }

//     } catch (err) {
//         // Silently log failures to the janitor log directory so it never disrupts user chat
//         const errLog = err instanceof Error ? (() => { try { return JSON.parse(JSON.parse(err.message).error.message).error.message; } catch { return String(err); } })() : String(err);;
//         const janitorLogDir = path.join(LOGS_DIR, 'janitor');
//         if (!fs.existsSync(janitorLogDir)) fs.mkdirSync(janitorLogDir, { recursive: true });
//         fs.appendFileSync(
//             path.join(janitorLogDir, 'error.log'),
//             `[${new Date().toLocaleString()}] Past memory batch consolidation error: ${errLog}\n`
//         );
//     }
// };

/**
 * Compresses chat history by generating a technical summary and writing it to the summaries file.
 */
// export const compressHistory = async (settings, history, isAuto = false) => {
//     const { chatId, aiProvider = 'Google' } = settings;
//     const summariesFile = path.join(SECRET_DIR, 'chat-summaries.json');

//     const flattenContext = (hist) => {
//         return hist
//             .filter(m => (m.role === 'user' || m.role === 'agent' || m.role === 'system') &&
//                 m.role !== 'think' &&
//                 !m.isVisualFeedback &&
//                 !m.isMeta &&
//                 !m.isTerminalRecord &&
//                 !(m.text && m.text.includes('[TERMINAL_RECORD]')) &&
//                 !String(m.id).startsWith('welcome')
//             )
//             .map(m => {
//                 const rawText = m.fullText || m.text || '';
//                 const isToolResult = m.role === 'system' || rawText.startsWith('[ACTION RESULT]:') || rawText.startsWith('[TOOL RESULT]:') || (m.text && (m.text.startsWith('[ACTION RESULT]:') || m.text.startsWith('[TOOL RESULT]:')));
//                 let text = rawText;
//                 if (isToolResult && (rawText.includes('[ACTION RESULT]:') || rawText.includes('[TOOL RESULT]:') || (m.text && (m.text.includes('[ACTION RESULT]:') || m.text.includes('[TOOL RESULT]:'))))) {
//                     text = '[ACTION RESULT]: ...truncated for summary';
//                 } else {
//                     text = text.replace(/(\[(?:tool|action):[a-zA-Z0-9_\.]+)\([\s\S]*?\)(\])/g, '$1(...)$2');
//                 }
//                 const role = isToolResult ? 'ACTION' : (m.role === 'agent' ? 'AGENT' : 'USER');
//                 return `[${role}]: ${text}`;
//             })
//             .join('\n\n');
//     };

//     const runCondenser = async (flattenedText, oldSummary) => {
//         const systemInstruction = `You are an expert context summarizer. Summarize the provided chat history (which may include previous summaries, user instructions, agent outputs, and tool results) into a detailed, coherent, and highly technical summary of 1000 to 1500 words. Focus on preserving the architectural decisions made, current system state, task progress, and critical code details, chat messages, file changes. Under no circumstances exceed MAX 2000 words.`;
//         const prompt = oldSummary
//             ? `Here is the previous summary:\n${oldSummary}\n\nHere is the new conversation history:\n${flattenedText}\n\nProvide a new consolidated summary of the entire session.`
//             : `Here is the conversation history:\n${flattenedText}\n\nProvide a consolidated summary of the entire session.`;

//         let targetModel = getFallbackValue('gemma_janitor_fallback_google');
//         if (aiProvider === 'OpenRouter') targetModel = getFallbackValue('janitor_open_router');
//         if (aiProvider === 'DeepSeek') targetModel = getFallbackValue('deepseek_level_1');
//         if (aiProvider === 'Mistral') targetModel = getFallbackValue('mistral_level_1');
//         if (aiProvider === 'NVIDIA') targetModel = getFallbackValue('nvidia_chat_summarizer_fallback');
//         if (aiProvider === 'InferX') targetModel = getFallbackValue('inferx_fallback');
//         if (aiProvider === 'SenseNova') targetModel = getFallbackValue('sensenova_fallback');
//         if (aiProvider === 'AIHubMix') targetModel = getFallbackValue('aihubmix_fallback');
//         if (aiProvider === 'Poolside') targetModel = getFallbackValue('poolside_fallback');
//         if (aiProvider === '9router' || aiProvider === '9Router') targetModel = getFallbackValue('9router_fallback');
//         if (aiProvider === 'ExpLabs' || aiProvider === 'ExperientialLabs') targetModel = getFallbackValue('explabs_fallback') || 'deepseek-v4-pro-0813';
//         if (aiProvider === 'TokenHarbor' || aiProvider === 'Token Harbor' || aiProvider === 'tokenharbor' || aiProvider === 'token_harbor' || aiProvider === 'thk') targetModel = getFallbackValue('tokenharbor_fallback') || 'deepseek-v4.1-flash:free';
//         if (aiProvider === 'Infron' || aiProvider === 'infron') targetModel = getFallbackValue('infron_fallback');
//         if (aiProvider === 'xKiro' || aiProvider === 'xkiro' || aiProvider === 'kiro') targetModel = getFallbackValue('xkiro_fallback') || 'openai/gpt-5.6-sol';

//         let attempts = 0;
//         let success = false;
//         let response = null;
//         while (attempts <= 3 && !success) {
//             attempts++;
//             try {
//                 response = await generateSimpleContent(settings, targetModel, prompt, systemInstruction, 'Fast');

//                 success = true;
//             } catch (err) {
//                 if (attempts > 3) {
//                     if (aiProvider === 'Google') {
//                         try {
//                             const fallbackModel = getFallbackValue('general_fallback');
//                             const fallback = await generateSimpleContent(settings, fallbackModel, prompt, systemInstruction, 'Fast');

//                             return fallback.text || '';
//                         } catch (e) {
//                             return '';
//                         }
//                     }
//                     return '';
//                 }
//             }
//         }
//         return response ? (response.text || '') : '';
//     };

//     const flattenedText = flattenContext(history);
//     const summaries = readEncryptedJson(summariesFile, {});
//     let chatData = summaries[chatId] || { summary: '', historyLength: 0 };
//     if (typeof chatData === 'string') {
//         chatData = { summary: chatData, historyLength: 0 };
//     }
//     const oldSummary = chatData.summary || '';
//     const newSummary = await runCondenser(flattenedText, oldSummary);
//     if (newSummary) {
//         chatData.summary = newSummary;
//         const cleanLen = getCleanGroupedLength(history);
//         if (isAuto) {
//             chatData.historyLength = (chatData.historyLength || 0) + cleanLen;
//         } else {
//             chatData.historyLength = cleanLen;
//         }
//         summaries[chatId] = chatData;
//         writeEncryptedJson(summariesFile, summaries);
//         return newSummary;
//     }
//     return null;
// };

/**
 * Deletes chat summary by removing the chatId key from the summaries file.
 */
// export const deleteChatSummary = (chatId) => {
//     try {
//         const summariesFile = path.join(SECRET_DIR, 'chat-summaries.json');
//         if (fs.existsSync(summariesFile)) {
//             const summaries = readEncryptedJson(summariesFile, {});
//             if (summaries[chatId]) {
//                 delete summaries[chatId];
//                 writeEncryptedJson(summariesFile, summaries);
//             }
//         }
//     } catch (e) {
//         // ignore
//     }
// };


/**
 * Executes a streaming request using the new SDK
 */
export const getAIStream = async function* (modelName, history, settings, steeringCallback, versionFluxflow) {
    let { profile, thinkingLevel, mode, janitorModel, chatId, isPlayground, systemSettings, sessionStats, aiProvider = 'Google', apiTier, wildcardTooling } = settings;
    const isMultiModal = isModelMultimodal(modelName);
    if (!client && aiProvider === 'Google') throw new Error('AI not initialized');

    // fs.writeFileSync(`contents_context_early.json`, `${JSON.stringify({ history }, null, 2)}`);

    // if (!(await checkQuota('agent', settings))) {
    //     throw new Error(`Error: Budget Exhausted for Provider (${aiProvider || 'Agent'})`);
    // }

    // const isMemoryEnabled = (process.env.NVIDIA_BASE_URL || settings?.aiProvider === 'Ollama' || settings?.aiProvider === 'InferX' || settings?.aiProvider === 'SenseNova' || settings?.aiProvider === 'AIHubMix' || settings?.aiProvider === 'Poolside' || settings?.aiProvider === '9router' || settings?.aiProvider === 'ExpLabs' || settings?.aiProvider === 'ExperientialLabs' || settings?.aiProvider === 'TokenHarbor' || settings?.aiProvider === 'Token Harbor' || settings?.aiProvider === 'tokenharbor' || settings?.aiProvider === 'token_harbor' || settings?.aiProvider === 'thk' || settings?.aiProvider === 'APInex' || settings?.aiProvider === 'apinex' || settings?.aiProvider === 'apx' || settings?.aiProvider === 'xKiro' || settings?.aiProvider === 'xkiro' || settings?.aiProvider === 'kiro' || settings?.aiProvider === 'Infron' || settings?.aiProvider === 'infron' || settings?.aiProvider === 'c_openai' || settings?.aiProvider === 'Custom (OpenAI)') ? false : systemSettings?.memory !== false;
    const isMemoryEnabled = false;
    const originalText = history[history.length - 1].text;
    const summariesFile = path.join(SECRET_DIR, 'chat-summaries.json');
    let wasCompressedInStream = false;

    // Detection for Chat Title generation
    const isFirstPrompt = history.filter(m => m.role === 'user').length === 1;
    const hasTitleSignal = originalText.includes('[TITLE-UPDATE]');
    const needTitle = isFirstPrompt || hasTitleSignal;

    // Strip [TITLE-UPDATE] signal and temporal grounding from the text before model processing and transaction start
    let agentText = originalText.replace(/\[TITLE-UPDATE\]/g, '').trim();
    agentText = agentText.replace(/\s*\[Prompted on:.*?\]/g, '').trim();

    yield { type: 'status', content: '[start]' };
    yield { type: 'status', content: 'Gathering Context' };

    await RevertManager.startTransaction(chatId, agentText);
    if (systemSettings?.advanceRollback) {
        await AdvanceRevertManager.takeInitialSnapshot(chatId);
    }

    TERMINATION_SIGNAL = false;

    let connectionPollInterval = null;
    try {
        const abortController = new AbortController();

        connectionPollInterval = setInterval(() => {
            if (TERMINATION_SIGNAL) {
                abortController.abort();
                if (connectionPollInterval) {
                    clearInterval(connectionPollInterval);
                    connectionPollInterval = null;
                }
            }
        }, 400);

        let modifiedHistory = [...history.slice(0, -1)];

        // If we have a valid summary, slice modifiedHistory to exclude already-summarized turns
        {
            const summaries = readEncryptedJson(summariesFile, {});
            const chatDataObj = summaries[chatId] || { summary: '', historyLength: 0 };
            if (chatDataObj.summary && chatDataObj.historyLength > 0) {
                let cleanCount = 0;
                const slicedHistory = [];
                for (let i = 0; i < modifiedHistory.length; i++) {
                    const msg = modifiedHistory[i];
                    const isClean = (msg.role === 'user' || msg.role === 'agent' || msg.role === 'system') && !String(msg.id).startsWith('welcome') && !msg.isMeta;
                    if (isClean) {
                        cleanCount++;
                    }
                    if (cleanCount > chatDataObj.historyLength) {
                        slicedHistory.push(msg);
                    }
                }
                modifiedHistory = slicedHistory;
            }
        }

        const WILDCARD_TOOLING_PROMPT = 'You cannot execute tools. Instead write the action string in chat you WOULD have written, without markdown wrappers. Then wait for system response';

        // Clean up past user turns in modifiedHistory to strip out bulky system metadata/directory structures
        modifiedHistory = modifiedHistory.map(msg => {
            if (msg.role === 'user' && msg.text) {
                const txt = msg.text;
                let extracted = null;

                const userStart = txt.lastIndexOf('<user>');
                if (userStart !== -1) {
                    const userEnd = txt.lastIndexOf('</user>');
                    if (userEnd > userStart + '<user>'.length) {
                        extracted = txt.slice(userStart + '<user>'.length, userEnd).trim();
                    }
                }

                if (extracted === null) {
                    const legacyStart = txt.lastIndexOf('[USER]');
                    if (legacyStart !== -1) {
                        const legacyEnd = txt.lastIndexOf('[/USER]');
                        if (legacyEnd > legacyStart + '[USER]'.length) {
                            extracted = txt.slice(legacyStart + '[USER]'.length, legacyEnd).trim();
                        }
                    }
                }

                let finalText = extracted !== null ? extracted : txt;
                if (msg.wildcardCached) {
                    const cachedPrefix = `<system> ${WILDCARD_TOOLING_PROMPT} </system>`;
                    if (!finalText.startsWith(cachedPrefix)) {
                        finalText = `${cachedPrefix}\n\n${finalText}`;
                    }
                    return { ...msg, text: finalText };
                }

                if (extracted !== null) {
                    return { ...msg, text: finalText };
                }
            }
            return { ...msg };
        });

        // Truncation & Context Limits
        // const hc = process.env.HIGH_CONTEXT; [DEPRICATED]
        const gemma_nonsense = process.env.GOOGLE_GEMMA_NONSENSE === 'true' || process.env.GOOGLE_GEMMA_NONSENSE === true || false;

        const CONTEXT_MAP = {
            '16k': 16000,
            '32k': 32000,
            '64k': 64000,
            '128k': 128000,
            '196k': 196000,
            '256k': 256000,
            '512k': 512000,
            '1M': 1000000
        };
        const settingContext = CONTEXT_MAP[systemSettings?.contextLength] || 256000;
        let contextTruncationCount = settingContext;

        // if (hc && hc !== 'false') {
        //     const val = parseInt(hc, 10);
        //     if (!isNaN(val) && val >= 0 && val <= 1000000) {
        //         contextTruncationCount = val;
        //     }
        // }

        // ~128k fixed cap for limited-context models; all others use ~256k default (set above),
        // with HIGH_CONTEXT optionally extending beyond 256k.
        // if ((aiProvider === 'NVIDIA' && (modelName?.includes('gpt') || modelName?.includes('qwen') || modelName?.includes('medium') || modelName.includes('muse'))) || aiProvider === 'Mistral') {
        //     contextTruncationCount = 126000;
        // }

        if (aiProvider === 'Google' && modelName?.includes('gemma') && gemma_nonsense) {
            contextTruncationCount = 16000;
        }

        if ((sessionStats?.tokens || 0) > contextTruncationCount) {
            yield { type: 'text', content: '✦ Maximum Context Limit Reached. Start a new chat.' };
            return;
        }



        // --- PAST CHATS SUMMARIZATION ON NEW CHAT START ---
        if (isFirstPrompt && isMemoryEnabled) {
            const tempStorage = readEncryptedJson(TEMP_MEM_FILE, {});

            // 1. Calculate total memories across all chats in L1
            const totalMemoriesCount = Object.values(tempStorage).flat().length;
            if (totalMemoriesCount > 5) {

                // [DISABLED] await consolidatePastMemories(chatId, settings, tempStorage);
            }
        }
        // --------------------------------------------------

        // Harvest temporary memories from different sessions only
        const tempStorage = readEncryptedJson(TEMP_MEM_FILE, {});
        const cacheStorage = readEncryptedJson(TEMP_MEM_CHAT_FILE, {});

        const otherRawMemories = Object.entries(tempStorage)
            .filter(([id]) => id !== chatId)
            .flatMap(([_, mems]) => mems);

        const cachedSummaries = Object.entries(cacheStorage)
            .filter(([id]) => id !== chatId)
            .slice(-20) // Limit to at most the 20 most recent chats
            .map(([id, summary]) => `[Chat Summary]: ${summary}`);

        const otherMemories = [...cachedSummaries, ...otherRawMemories]
            .map(mem => `- ${mem}`)
            .join('\n');

        // Harvest persistent user memories
        const persistentStorage = readEncryptedJson(MEMORIES_FILE, []);
        const mainUserMemories = persistentStorage.map(m => `- ${m.memory}`).join('\n');

        const isContext32k = (sessionStats?.tokens || 0) >= 10000;
        // const memoryPrompt = getMemoryPrompt(otherMemories, mainUserMemories, isMemoryEnabled, isContext32k); // [Depricated]
        const now = new Date();
        const year = now.getFullYear();
        const month = now.toLocaleString('en-US', { month: 'short' }).toUpperCase();
        const day = String(now.getDate()).padStart(2, '0');
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
        // const dateTimeStr = `${year}-${month}-${day}, ${timeStr}`;
        const dateTimeStrExclude = `${timeStr}`;



        // Helper to safely read a directory with its file types directly (saves disk hits!)
        const safeReaddirWithTypes = (dir) => {
            try {
                return fs.readdirSync(dir, { withFileTypes: true });
            } catch (e) {
                return [];
            }
        };

        const activeExcludedDirs = Array.from(new Set([
            ...DEFAULT_EXCLUDES,
            ...getGitignoreExcludes(process.cwd())
        ]));

        const getDirTree = (dir, maxDepth = 6) => {
            const useModern = systemSettings?.indentationTree !== false;
            return useModern
                ? getDirTreeIndentation(dir, maxDepth, 1, safeReaddirWithTypes, activeExcludedDirs)
                : getDirTreeBox(dir, maxDepth, '', 1, safeReaddirWithTypes, activeExcludedDirs);
        };

        const chatPaths = readEncryptedJson(PATHS_FILE, {});
        const lastCwd = chatPaths[chatId];
        const cwdMismatch = lastCwd ? lastCwd !== process.cwd() : false;
        chatPaths[chatId] = process.cwd();
        writeEncryptedJson(PATHS_FILE, chatPaths);

        const summaries = readEncryptedJson(summariesFile, {});
        let chatDataObj = summaries[chatId] || { summary: '', historyLength: 0 };
        if (typeof chatDataObj === 'string') {
            chatDataObj = { summary: chatDataObj, historyLength: 0 };
        }
        const currentCleanLen = history.filter(m => (m.role === 'user' || m.role === 'agent' || m.role === 'system') && !String(m.id).startsWith('welcome') && !m.isMeta).length;
        // fs.appendFileSync("debug.txt", `\n[DEBUG] historyLength=${chatDataObj.historyLength}, currentCleanLen=${currentCleanLen}, modifiedHistory.length=${modifiedHistory.length}`)
        // yield { type: 'status_history', content: `[DEBUG] historyLength=${chatDataObj.historyLength}, currentCleanLen=${currentCleanLen}, modifiedHistory.length=${modifiedHistory.length}` };
        if (chatDataObj.historyLength && currentCleanLen < chatDataObj.historyLength) {
            chatDataObj.summary = '';
            chatDataObj.historyLength = 0;
            summaries[chatId] = chatDataObj;
            writeEncryptedJson(summariesFile, summaries);
        }
        const currentSummary = typeof chatDataObj === 'object' ? (chatDataObj.summary || '') : (chatDataObj || '');
        const hasExistingTurnsAfterCompression = modifiedHistory.length > 0;

        if (hasExistingTurnsAfterCompression && currentSummary) {
            if (modifiedHistory[0] && (modifiedHistory[0].role === 'user' || modifiedHistory[0].role === 'system')) {
                if (!modifiedHistory[0].text.includes('**CONTEXT SUMMARY OF PREVIOUS TURNS')) {
                    modifiedHistory[0].text = `<metadata>\n**CONTEXT SUMMARY OF PREVIOUS TURNS (PRIORITY: DYNAMIC)**\n${currentSummary}\n</metadata>\n\n<user> ${modifiedHistory[0].text}`;
                    yield { type: 'summary_injected', content: { id: modifiedHistory[0].id, text: modifiedHistory[0].text } };
                }
            }
        }

        const activeSummaryBlock = (currentSummary && !hasExistingTurnsAfterCompression) ? `\n<metadata>\n**CONTEXT SUMMARY OF PREVIOUS TURNS**\n${currentSummary}\n</metadata>\n` : '';

        const dynamicDirAwareness = !!systemSettings?.dynamicDirAwareness;
        const sysInstructionCacheKey = `${chatId}|${aiProvider}|${thinkingLevel}|${modelName}|${profile}|${dynamicDirAwareness}`;
        const isSysInstructionCached = !dynamicDirAwareness && systemInstructionCache.key === sysInstructionCacheKey && systemInstructionCache.value;
        let dirStructure = isSysInstructionCached ? '' : ('\n**Directory**\nCWD: ' + process.cwd() + `${isPlayground ? ' [PLAYGROUND MODE]' : ''}` + '\n' + getDirTree(process.cwd(), 6));

        const ideCtx = isBridgeConnected() ? await getIDEContext() : null;
        const formatIDEComments = (comments) => {
            if (!comments || !Array.isArray(comments) || comments.length === 0) return null;
            const groups = new Map();
            for (const c of comments) {
                const rel = c.relPath || (c.file ? path.relative(process.cwd(), c.file) : 'unknown');
                if (!groups.has(rel)) groups.set(rel, []);
                groups.get(rel).push(c);
            }
            const parts = [];
            for (const [rel, items] of groups.entries()) {
                parts.push(`- ${rel}:`);
                for (const item of items) {
                    const snip = (item.snippet || '').trim().replace(/\r?\n/g, ' ');
                    // const truncated = snip.length > 50 ? `${snip.slice(0, 50)}...` : snip;
                    const line = item.line || 1;
                    const commentText = (item.text || '').trim().replace(/\r?\n+/g, '. ');
                    const commentPrefix = commentText ? ` [${commentText}]` : '';
                    parts.push(`  ~L${line}${commentPrefix}`);
                }
            }
            return parts.join('\n');
        };
        let IDEComments = formatIDEComments(ideCtx?.comments);
        let ideBlock = "";
        if (ideCtx) {
            if (ideCtx.file_focused !== "none") {
                ideBlock = "\n<ideContext>\n";
                const relFocused = path.relative(process.cwd(), ideCtx.file_focused);
                const relOpened = (ideCtx.opened_editors || []).map(p => {
                    const rel = path.relative(process.cwd(), p);
                    return rel.startsWith('..') ? `[External] ${path.basename(p)}` : rel;
                });

                ideBlock += `Focused File: ${relFocused.replaceAll('\\', '/')}\nCursor Line: ${ideCtx.cursor_line}\n`;

                if (relOpened.length > 0) ideBlock += `All Opened Editors: ${relOpened.join(', ').replaceAll('\\', '/')}`;

                // Always inject errors if they exist
                if (ideCtx.diagnostics) ideBlock += `\n**Active File Errors**:\n${ideCtx.diagnostics}\n`;

                if (ideCtx.selected) {
                    let sel = ideCtx.selected;
                    const lines = sel.split('\n');
                    if (lines.length > 256) {
                        sel = lines.slice(0, 240).join('\n') + '\n... [truncated] ...\n' + lines.slice(-16).join('\n');
                    }
                    if (sel.length > 2048) {
                        sel = sel.slice(0, 1920) + '\n... [truncated] ...\n' + sel.slice(-128);
                    }
                    ideBlock += `Current Selection: "${sel}"\n`;
                }
                if (ideCtx.manual_edits) {
                    const lines = ideCtx.manual_edits.split('\n');
                    const processedLines = [];

                    for (let i = 0; i < lines.length; i++) {
                        const cur = lines[i];
                        const next = lines[i + 1];
                        const nextNext = lines[i + 2];

                        // If this is a line header followed by - and + diff lines
                        if (
                            next !== undefined &&
                            nextNext !== undefined &&
                            /:\s*$/.test(cur) &&
                            /^\s*-\s*/.test(next) &&
                            /^\s*\+\s*/.test(nextNext)
                        ) {
                            if (next.length > 300 || nextNext.length > 300) {
                                processedLines.push(cur.replace(/:\s*$/, ': [changed]'));
                                i += 2; // skip the - and + diff lines
                                continue;
                            }
                        }

                        processedLines.push(cur);
                    }

                    ideBlock += `\nRecent User Edits:\n${processedLines.join('\n')}`;
                }

                // Only inject warnings if the user specifically asked about lint/warnings
                const isLintRequest = agentText.toLowerCase().includes('lint') || agentText.toLowerCase().includes('warning');
                if (isLintRequest && ideCtx.warnings) {
                    ideBlock += `\n**Lint Warnings**:\n${ideCtx.warnings}`;
                }
                ideBlock += '\n</ideContext>\n';
            } else {
                // ideBlock += `No file currently focused.`;
            }
        }

        const cleanAgentText = agentText.replace(/\s*\[Prompted on:.*?\]/g, '').trim();

        // Tagged files parsing and attaching
        const tagRegex = /(?:\\)?@\[([^\]]+)\]/g;
        let match;
        const tagsFound = [];
        tagRegex.lastIndex = 0;
        while ((match = tagRegex.exec(cleanAgentText)) !== null) {
            const isEscaped = match[0].startsWith('\\');
            tagsFound.push({ tag: match[1], isEscaped });
        }

        let taggedContextBlocks = [];
        let attachedBinaryPart = null;
        let isBinaryAttached = false;

        for (let tIdx = 0; tIdx < tagsFound.length; tIdx++) {
            const { tag, isEscaped } = tagsFound[tIdx];
            if (isEscaped) continue;
            try {
                let tagClean = tag.trim().replace(/^["']|["']$/g, '');
                const lineRangeRegex = /[:#]L?(\d+)(?:-L?(\d+))?$/i;
                const matchRange = tagClean.match(lineRangeRegex);
                let filePath = tagClean;
                let startLine = null;
                let endLine = null;
                if (matchRange) {
                    startLine = parseInt(matchRange[1], 10);
                    endLine = matchRange[2] ? parseInt(matchRange[2], 10) : startLine;
                    filePath = tagClean.slice(0, matchRange.index);
                }

                const absPath = path.resolve(process.cwd(), filePath);
                if (fs.existsSync(absPath)) {
                    const stats = fs.statSync(absPath);
                    if (stats.isFile()) {
                        const pathLower = filePath.toLowerCase();
                        const isPdf = pathLower.endsWith('.pdf');
                        const isOfficeFile = pathLower.endsWith('.docx') || pathLower.endsWith('.doc') || pathLower.endsWith('.ppt') || pathLower.endsWith('.pptx') || pathLower.endsWith('.xls') || pathLower.endsWith('.xlsx');
                        const isImage = /\.(png|jpg|jpeg|webp|gif|bmp)$/.test(pathLower);
                        const isMultimodalFile = isImage || isPdf || isOfficeFile;
                        const isSupported = aiProvider === 'Google' || isModelMultimodal(modelName);

                        if (isMultimodalFile && !isSupported) {
                            // console.log(isMultimodalFile, isSupported); // This executing
                            const label = `✘ Unsupported Modality: ${path.basename(filePath)}`;
                            let terminalWidth = 115;
                            if (process.stdout.isTTY) {
                                terminalWidth = process.stdout.columns - 5 || 120;
                            }
                            const boxLines = [label];
                            const maxLen = Math.max(...boxLines.map(l => l.length));
                            const boxWidth = Math.min(maxLen + 4, terminalWidth);
                            const boxMid = boxLines.map(line => `${line.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`).join('\n');
                            yield { type: 'visual_feedback', content: colorMainWords(`${boxMid}\n`) };
                            continue;
                        }

                        // For text files with no explicit line range, skip auto-read if file is too large
                        if (startLine === null && !isMultimodalFile) {
                            let lineCount = 0;
                            try {
                                lineCount = fs.readFileSync(absPath, 'utf8').split(/\r\n|\r|\n/).length;
                            } catch (e) { }
                            if (lineCount > 150) {
                                const label = `↷  Skipped (Too Large): ${path.basename(filePath)}`;
                                let terminalWidth = 115;
                                if (process.stdout.isTTY) {
                                    terminalWidth = process.stdout.columns - 5 || 120;
                                }
                                const boxWidth = Math.min(label.length + 4, terminalWidth);
                                const boxMid = label.padEnd(boxWidth - 2).substring(0, boxWidth - 2);
                                yield { type: 'visual_feedback', content: colorMainWords(`${boxMid}\n`) };
                                continue;
                            }
                        }

                        const finalStart = startLine !== null ? startLine : 1;
                        let finalEnd = endLine !== null ? endLine : (startLine !== null ? startLine : finalStart + 149);
                        if (finalEnd - finalStart > 200) {
                            const label = `↷  Skipped (Too Large): ${path.basename(filePath)}`;
                            let terminalWidth = 115;
                            if (process.stdout.isTTY) {
                                terminalWidth = process.stdout.columns - 5 || 120;
                            }
                            const boxWidth = Math.min(label.length + 4, terminalWidth);
                            const boxMid = label.padEnd(boxWidth - 2).substring(0, boxWidth - 2);
                            yield { type: 'visual_feedback', content: colorMainWords(`${boxMid}\n`) };
                            continue;
                        }

                        const argsStr = `path=${JSON.stringify(filePath)}, startLine=${finalStart}, endLine=${finalEnd}`;
                        const result = await view_file(argsStr, { isMultiModal: isSupported });

                        let isError = false;
                        let textResult = '';
                        let binPart = null;

                        if (typeof result === 'string') {
                            if (result.trim().startsWith('ERROR')) {
                                isError = true;
                            } else {
                                textResult = result;
                            }
                        } else if (result && typeof result === 'object') {
                            if (result.binaryPart) {
                                binPart = result.binaryPart;
                                textResult = result.text || '';
                            } else {
                                isError = true;
                            }
                        } else {
                            isError = true;
                        }

                        if (!isError) {
                            let label = '';
                            if (isImage) {
                                label = `✔  Processed: ${path.basename(filePath)}`;
                                attachedBinaryPart = binPart;
                                isBinaryAttached = true;
                            } else if (isPdf || isOfficeFile) {
                                label = `✔  Auto-Analysed: ${path.basename(filePath)}`;
                                attachedBinaryPart = binPart;
                                isBinaryAttached = true;
                            } else {
                                label = `✔  Auto-Read: ${path.basename(filePath)}`;
                                taggedContextBlocks.push(textResult);
                            }

                            if (label) {
                                let terminalWidth = 115;
                                if (process.stdout.isTTY) {
                                    terminalWidth = process.stdout.columns - 5 || 120;
                                }
                                const boxLines = [label];
                                const maxLen = Math.max(...boxLines.map(l => l.length));
                                const boxWidth = Math.min(maxLen + 4, terminalWidth);
                                const boxMid = boxLines.map(line => `${line.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`).join('\n');
                                yield { type: 'visual_feedback', content: colorMainWords(`${boxMid}\n`) };
                            }
                        }
                    }
                }
            } catch (e) {
                // console.error("[ERROR AUTO-READING TAG]", e);
            }
        }

        let taggedContextStr = '';
        if (taggedContextBlocks.length > 0) {
            taggedContextStr = `\n<tagged> Auto Read User Tagged files by System${isBinaryAttached ? ', attached below & multimodal part' : ''}. No need to re-read\n` + taggedContextBlocks.join('\n\n') + '\n</tagged>\n';
        } else if (isBinaryAttached) {
            taggedContextStr = '\n<tagged> Auto Read User Tagged files by System & attached as multimodal part. No need to re-read </tagged>\n';
        }

        // Strip the backslash from the user prompt sent to the model so they see @[file] instead of \@[file]
        let cleanPromptForModel = cleanAgentText.replace(/\\(@\[[^\]]+\])/g, '$1');

        const wildcardToolingPrompt = wildcardTooling ? `${WILDCARD_TOOLING_PROMPT}\n` : '';

        const isForceReasoning = process.env.forcedReasoning || false;

        const thinkingPolicyBlock = (thinkingLevel !== 'Fast' && ((aiProvider === 'Mistral' && !hasModelReasoning(modelName)) || (thinkingLevel !== 'High' && aiProvider === 'Google')))
            ? `${((aiProvider === 'Mistral' && !hasModelReasoning(modelName)) || modelName.toLowerCase().startsWith('gemma') || isForceReasoning) ? "<system> strictly follow thinking policy as high priority. do not start a response without <thoughts>...</thoughts> </system>\n" : ""}`
            : '';

        let clipboardContext = '';
        if (systemSettings?.clipboardContext) {
            try {
                if (process.platform === 'win32') {
                    clipboardContext = execSync('powershell.exe -NoProfile -Command Get-Clipboard', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 1500 }).replace(/\r?\n$/, '');
                } else if (process.platform === 'darwin') {
                    clipboardContext = execSync('pbpaste', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 1500 }).replace(/\r?\n$/, '');
                } else {
                    clipboardContext = execSync('xclip -selection clipboard -o || xsel --clipboard --output', { encoding: 'utf8', shell: true, stdio: ['pipe', 'pipe', 'ignore'], timeout: 1500 }).replace(/\r?\n$/, '');
                }
            } catch {
                clipboardContext = '';
            }
        }

        let firstUserMsg = '';
        const shouldCheckExclude = !!systemSettings?.autoExcludeMetadata;

        let isSkillCreation = false;
        let isSkillEdit = false;
        let skillCreationPrompt = '';
        if (cleanPromptForModel.startsWith('/skill create ') || cleanPromptForModel === '/skill create') {
            let scopeSpecified = null;
            isSkillCreation = true;
            cleanPromptForModel = cleanPromptForModel.replace(/^\/skill\s+create\b/, '').trim();
            if (/^--project(\s|$)|(\s|^)--project$/.test(cleanPromptForModel)) {
                scopeSpecified = 'project';
            } else if (/^--global(\s|$)|(\s|^)--global$/.test(cleanPromptForModel)) {
                scopeSpecified = 'global';
            }
            cleanPromptForModel = cleanPromptForModel.replace(/^--project\s*|\s*--project$/g, '').trim();
            cleanPromptForModel = cleanPromptForModel.replace(/^--global\s*|\s*--global$/g, '').trim();

            cleanPromptForModel = cleanPromptForModel.replace(/^(['"])([\s\S]*)\1$/, '$2').trim();

            skillCreationPrompt = `<system> ## Skill Creation Rules\n* ${scopeSpecified ? scopeSpecified === 'project' ? "Creation path: ./skills/skillName?/SKILL.md\n* If skills folder already present, ReadFolder for existing structure" : "Creation path: ~/.fluxflow/skills/skillName/SKILL.md" : "Extract skill scope, global/project. If not given AskUser. Project scope: ./skills/skillName?/SKILL.md. Global scope: ~/.fluxflow/skills/skillName/SKILL.md\n* If skills folder already present, ReadFolder for existing structure"}\n* SKILL.md should start with YAML frontmatter\n---\nname: skillName\ndescription: concise detail to explain the skill\n---\n* Lazy Loading for long skills:\n - Create references/*.md folder beside SKILL.md\n - Write relative link to this .md in SKILL.md with concise description about content of that reference\n* Similar skill loaded in your prompt? AskUser & offer extending it. If agreed tell them to use \`/skill edit --skillName ...\` and end your turn\n* For any ambiguity AskUser\n* After creation, tell user to restart fluxflow for reindexing${(sessionStats?.tokens || 0) > 24576 ? '\n* Warn: This session is currently long, and reindexing will cause full cache invalidation' : ''}\n</system>\n`;

        } else if (cleanPromptForModel.startsWith('/skill edit ') || cleanPromptForModel === '/skill edit') {
            isSkillEdit = true;
            cleanPromptForModel = cleanPromptForModel.replace(/^\/skill\s+edit\b/, '').trim();
            let skillName = null;
            const startMatch = cleanPromptForModel.match(/^--([^\s]+)(?:\s|$)/);
            if (startMatch) {
                skillName = startMatch[1];
                cleanPromptForModel = cleanPromptForModel.slice(startMatch[0].length).trim();
            } else {
                const endMatch = cleanPromptForModel.match(/(?:\s|^)--([^\s]+)$/);
                if (endMatch) {
                    skillName = endMatch[1];
                    cleanPromptForModel = cleanPromptForModel.slice(0, endMatch.index).trim();
                }
            }
            cleanPromptForModel = cleanPromptForModel.replace(/^(['"])([\s\S]*)\1$/, '$2').trim();

            let skillDir = null;
            let skillFilePath = null;
            if (skillName) {
                const targetLower = skillName.toLowerCase();
                const matchedSkill = [...(localSkills || []), ...(globalSkills || [])].find(s => s && s.name && s.name.toLowerCase() === targetLower);
                if (matchedSkill && matchedSkill.filePath) {
                    skillFilePath = path.resolve(matchedSkill.filePath);
                    skillDir = path.dirname(skillFilePath);
                }
            }

            skillCreationPrompt = `<system> ## Skill Modification Rules\n${skillDir && skillName ? `* Target Skill: ${skillName}\n* Physical Skill path: ${skillFilePath}\n* Skill will have a SKILL.md at this path. And may have lazy loaded *.md files in folders\n* Extract requirements, use file tools with physical disk path\n* Maintain existing conventions, and modify based on requirements\n* Any ambiguity AskUser\n* After completion tell user no reindexing needed, will be auto updated on next #skill read if frontmatter stays same${(sessionStats?.tokens || 0) > 24576 ? '\n* Warn: This session is currently long, if name, description is changed reindex is needed, and will cause a full cache invalidation' : ''}` : "- User didnt provided any structured skill name to modify. Tell them to use proper syntax: `/skill edit --skillName instructions`"}\n</system>\n`;
        }

        const hasMovingParts = Boolean(
            ideBlock ||
            taggedContextStr ||
            wildcardToolingPrompt ||
            activeSummaryBlock ||
            thinkingPolicyBlock ||
            cwdMismatch ||
            systemSettings?.dynamicDirAwareness ||
            systemSettings?.autoTruncateResults ||
            isSkillCreation ||
            isSkillEdit
        );


        if (shouldCheckExclude && !hasMovingParts) {
            firstUserMsg = cleanPromptForModel.trim();
        } else {
            firstUserMsg = `<metadata> Time: ${dateTimeStrExclude}${cwdMismatch ? `\nWARNING: CWD Changed from previous: "${lastCwd}" to current: "${process.cwd()}", write change in chat to avoid future path mismatches\n` : ''}${ideBlock}\n${clipboardContext.trim().length > 0 ? `<clipboard> ${clipboardContext.trim()} </clipboard>\n` : ''}${IDEComments ? `<comments>\n${IDEComments.trimEnd()}\n</comments>\n` : ''}Action format: [action:ActionName(...)]\n</metadata>\n${activeSummaryBlock}${thinkingPolicyBlock}${taggedContextStr}${skillCreationPrompt}${wildcardToolingPrompt}<user> ${cleanPromptForModel.trim()} </user>`.trim();
        }

        const userMsgObj = { role: 'user', text: firstUserMsg };
        if (attachedBinaryPart) {
            userMsgObj.binaryPart = attachedBinaryPart;
        }

        // [PRE-LOOP ARCHIVE] Strip leading thoughts from previous turns once before entering the loop.
        // If response does not start with thinking, text is kept completely intact.
        modifiedHistory.forEach(msg => {
            if (msg.text && msg.role === 'agent') {
                msg.text = stripLeadingThinking(msg.text);
            }
        });

        modifiedHistory.push(userMsgObj);

        if (activeSummaryBlock && history[history.length - 1]?.id) {
            yield { type: 'summary_injected', content: { id: history[history.length - 1].id, text: firstUserMsg } };
        }

        let lastUsage = null;
        let MAX_LOOPS = mode === 'Flux' ? 50 : 15;
        MAX_LOOPS = mode.toLowerCase().includes('cu') ? 75 : MAX_LOOPS;

        // Apply user-configured loop limit policy (Settings > Security > Other > Loop Limits)
        const loopLimitMode = (systemSettings?.loopLimits || 'Default').toLowerCase();
        if (loopLimitMode === 'extended') {
            MAX_LOOPS = Math.floor(MAX_LOOPS * 3);
        } else if (loopLimitMode === 'env') {
            const envMaxLoops = parseInt(process.env.FLUXFLOW_MAX_LOOPS || process.env.MAX_LOOPS || '', 10);
            if (Number.isFinite(envMaxLoops) && envMaxLoops > 0) {
                MAX_LOOPS = envMaxLoops;
            }
        }

        const LOOP_INCREMENT = Math.floor(MAX_LOOPS / 2);
        let lastPromptedThreshold = 0;
        const MAX_RETRIES = 16;
        yield { type: 'status', content: process.env.HALLOWEEN_EEGG === "true" ? 'Consulting the spirits' : process.env.FROSTBYTE_EEGG === 'true' ? 'Summoning the blizzard' : 'Connecting' };

        TERMINATION_SIGNAL = false; // Reset at start of new interaction

        let fullAgentResponseChunks = [];
        let wasToolCalledInLastLoop = false;
        let hasTurnCompleted = false;

        let toolsThisUserTurn = [];

        let didRecaptureInLastTurn = false;

        // 1 extra loop for grace period
        for (let loop = 0; loop <= MAX_LOOPS; loop++) {
            // Check if agent reached 95% of current MAX_LOOPS and prompt user on every limit threshold reached
            const currentPromptThreshold = Math.floor(MAX_LOOPS * 0.95);
            if (loop >= currentPromptThreshold && lastPromptedThreshold < currentPromptThreshold && typeof settings?.onAskUser === 'function') {
                lastPromptedThreshold = currentPromptThreshold;
                try {
                    const question = `Agent has been running for a long time. Do you want to continue execution?`;
                    const options = [
                        { id: 'continue', label: 'Continue', description: `Add few more steps` },
                        { id: 'cancel', label: 'Cancel', description: 'Stop extending and finish current turn limit' }
                    ];
                    const choice = await settings.onAskUser(question, options);
                    if (choice && (choice.toLowerCase().includes('continue') || choice === 'Continue')) {
                        MAX_LOOPS += LOOP_INCREMENT;
                    }
                } catch (e) {
                    // silently proceed on ask user errors
                }
            }

            // Check if agent is stuck in repetitive tool loop (> 10 identical tool calls)
            if (toolsThisUserTurn.length >= 10 && typeof settings?.onAskUser === 'function') {
                const counts = {};
                let stuckToolStr = null;
                for (const str of toolsThisUserTurn) {
                    counts[str] = (counts[str] || 0) + 1;
                    if (counts[str] >= 10) {
                        stuckToolStr = str;
                        break;
                    }
                }
                if (stuckToolStr) {
                    try {
                        const question = `Agent seems stuck in a tool loop. You can prompt it to steer or break the loop:`;
                        const options = [
                            { id: 'continue', label: 'Continue Anyway', description: 'Ignore warning and let it proceed' },
                            { id: 'stop', label: 'Stop Loop', description: 'Force agent to summarize progress and stop repeating' }
                        ];
                        const choice = await settings.onAskUser(question, options);
                        if (choice) {
                            let steeringHint = '';
                            if (typeof choice === 'string' && (choice.toLowerCase() === 'stop' || choice.includes('Stop Loop'))) {
                                steeringHint = `Stop repeating the same action call. Acknowledge what failed or succeeded, summarize your current findings, and conclude.`;
                            } else if (typeof choice === 'string' && (choice.toLowerCase() === 'continue' || choice.includes('Continue Anyway'))) {
                                // Clear duplicate records to give it a fresh cycle before warning again
                                toolsThisUserTurn = toolsThisUserTurn.filter(t => t !== stuckToolStr);
                            } else {
                                // User typed custom steering guidance or selected steer
                                steeringHint = typeof choice === 'string' ? choice : (choice?.label || choice?.id || '');
                            }

                            if (steeringHint) {
                                // Protocol Sync: If last message is 'user', append hint to it to avoid consecutive role errors
                                if (modifiedHistory.length > 0 && modifiedHistory[modifiedHistory.length - 1].role === 'user') {
                                    modifiedHistory[modifiedHistory.length - 1].text += `\n\n<steer> HIGH Priority: ${steeringHint.trim()} </steer>`;
                                } else {
                                    modifiedHistory.push({ role: 'user', text: `<steer> HIGH Priority: ${steeringHint.trim()} </steer>` });
                                }
                                yield { type: 'status', content: 'Steering Hint Injected...' };
                                // Reset the count for this stuck tool so it doesn't immediately re-trigger without giving the agent a chance
                                toolsThisUserTurn = toolsThisUserTurn.filter(t => t !== stuckToolStr);
                            }
                        }
                    } catch (e) {
                        // silently proceed on ask user errors
                    }
                }
            }

            // Quota Check
            const quotaCheck = await checkQuotaDetailed('agent', settings);
            if (!quotaCheck.allowed) {
                throw new Error(quotaCheck.reason || `Budget Exhausted for Provider (${aiProvider || 'Agent'})`);
            }
            const currentTurnTools = [];
            wasToolCalledInLastLoop = false

            // Auto-capture screenshot for vision feedback in ICU or FluxCU modes
            if ((mode === 'ICU' || mode === 'FluxCU') && !didRecaptureInLastTurn) {
                try {
                    yield { type: 'status', content: 'Capturing Screen' };
                    // wait 3s to give time
                    await new Promise(resolve => setTimeout(resolve, 1000));
                    // Lazy-load the screen-capture stack (nut-js + sharp + screenshot-desktop)
                    const { captureGriddedScreenshot } = await import('./screen_grid.js');
                    const screenshotData = await captureGriddedScreenshot();
                    if (screenshotData && screenshotData.base64) {
                        const screenshotMsg = `<system> Fresh Gridded Screen Feedback Captured. Use numeric coordinates. Old screenshots will be removed when new screenshot is captured, summarize in text if context is needed later </system>`;
                        const visionPart = {
                            inlineData: {
                                mimeType: screenshotData.mimeType,
                                data: screenshotData.base64
                            }
                        };

                        // Retain vision inlineData up to maxTurns based on settings (Low = 3, Standard = 5, Extended = 10, Max = 999)
                        const historySetting = systemSettings?.imageHistoryCU || 'Standard';
                        const maxImageTurns = historySetting === 'Low' ? 3 : historySetting === 'Extended' ? 10 : historySetting === 'Max' ? 999 : 5;

                        // Identify messages that contain inlineData
                        const msgsWithImages = modifiedHistory.filter(msg => Array.isArray(msg.parts) && msg.parts.some(p => p.inlineData));
                        if (msgsWithImages.length >= maxImageTurns) {
                            const excessCount = msgsWithImages.length - maxImageTurns + 1;
                            for (let i = 0; i < excessCount; i++) {
                                const msgToStrip = msgsWithImages[i];
                                if (Array.isArray(msgToStrip.parts)) {
                                    msgToStrip.parts = msgToStrip.parts.filter(p => !p.inlineData);
                                }
                            }
                        }

                        if (modifiedHistory.length > 0 && modifiedHistory[modifiedHistory.length - 1].role === 'user') {
                            const lastMsg = modifiedHistory[modifiedHistory.length - 1];
                            if (typeof lastMsg.text === 'string') {
                                lastMsg.text += `\n\n${screenshotMsg}`;
                                if (!Array.isArray(lastMsg.parts)) lastMsg.parts = [{ text: lastMsg.text }];
                                lastMsg.parts.push(visionPart);
                            }
                        } else {
                            modifiedHistory.push({
                                role: 'user',
                                text: screenshotMsg,
                                parts: [{ text: screenshotMsg }, visionPart]
                            });
                        }
                    }
                } catch (err) {
                    console.error('Vision screenshot capture error:', err);
                }
            }
            didRecaptureInLastTurn = false;

            if (loop > 0) {
                yield { type: 'status', content: process.env.HALLOWEEN_EEGG === "true" ? 'Haunting' : process.env.FROSTBYTE_EEGG === 'true' ? 'Freezing' : 'Working' };
            } else {
                yield { type: 'status', content: process.env.HALLOWEEN_EEGG === "true" ? 'Consulting the spirits' : process.env.FROSTBYTE_EEGG === 'true' ? 'Summoning the blizzard' : 'Connecting' };
            }
            if (TERMINATION_SIGNAL) {
                try {
                    const { clearPendingNudges } = await import('./subagent_state.js');
                    clearPendingNudges();
                } catch (e) { }
                yield { type: 'status', content: 'Request Cancelled' };
                yield { type: 'text', content: '\n\n\u001b[33mⓘ Request Cancelled\u001b[0m' };
                break;
            }

            // Check for pending Subagent Notifications / Nudges
            try {
                const { consumePendingNudges } = await import('./subagent_state.js');
                const pendingNudges = consumePendingNudges();
                if (pendingNudges && pendingNudges.length > 0) {
                    const combinedNudge = pendingNudges.join('\n\n');
                    if (modifiedHistory.length > 0 && modifiedHistory[modifiedHistory.length - 1].role === 'user') {
                        modifiedHistory[modifiedHistory.length - 1].text += `\n\n${combinedNudge}`;
                    } else {
                        modifiedHistory.push({ role: 'user', text: combinedNudge });
                    }
                    yield { type: 'status', content: 'Subagent Update' };
                }
            } catch (e) { }

            // Check for incoming Steering Hints
            if (steeringCallback) {
                const hint = await steeringCallback();
                if (hint) {
                    if (hint.startsWith('/btw')) {
                        if (modifiedHistory.length > 0 && modifiedHistory[modifiedHistory.length - 1].role === 'user') {
                            modifiedHistory[modifiedHistory.length - 1].text += `\n\n<system> User question. Resolve this specific query within '<answer>...</answer>' concisely, naturally </system>\n<question> ${hint.replace('/btw', '').trim()} </question>`;
                        } else {
                            // modifiedHistory.push({ role: 'user', text: `${(thinkingLevel !== 'Fast' && (aiProvider === 'Mistral' || (thinkingLevel !== 'xHigh' && aiProvider === 'Google'))) ? `${(aiProvider === 'Mistral' || modelName.toLowerCase().startsWith('gemma')) ? "[system] USER QUESTION. RESOLVE THIS SPECIFIC QUERY WITHIN '[ANSWER] ... [/ANSWER]' CONCISELY, NATURALLY\n**STRICTLY FOLLOW THINKING POLICY AS HIGH PRIORITY. DO NOT START A RESPONSE WITHOUT <think>...</think>** [/system]\n" : ""}` : ''}[QUESTION] ${hint.replace('/btw', '').trim()} [/QUESTION]` });
                            modifiedHistory.push({ role: 'user', text: `<system> User question. Resolve this specific query within '<answer>...</answer>' concisely, naturally </system>\n<question> ${hint.replace('/btw', '').trim()} </question>` });
                        }
                    } else {
                        // Protocol Sync: If last message is 'user', append hint to it to avoid consecutive role errors
                        if (modifiedHistory.length > 0 && modifiedHistory[modifiedHistory.length - 1].role === 'user') {
                            modifiedHistory[modifiedHistory.length - 1].text += `\n\n<steer> HIGH Priority: ${hint.trim()} </steer>`;
                        } else {
                            // modifiedHistory.push({ role: 'user', text: `${(thinkingLevel !== 'Fast' && (aiProvider === 'Mistral' || (thinkingLevel !== 'xHigh' && aiProvider === 'Google'))) ? `${(aiProvider === 'Mistral' || modelName.toLowerCase().startsWith('gemma')) ? "[system] **STRICTLY FOLLOW THINKING POLICY AS HIGH PRIORITY. DO NOT START A RESPONSE WITHOUT <think>...</think>** [/system]\n" : ""}` : ''}[STEERING HINT FROM USER] ${hint.trim()} [/STEERING HINT]` });
                            modifiedHistory.push({ role: 'user', text: `<steer> HIGH Priority: ${hint.trim()} </steer>` });
                        }
                    }
                    yield { type: 'status', content: `${hint.startsWith('/btw') ? 'Question Forwarded...' : 'Steering Hint Injected...'}` };
                }
            }


            let stream;
            let success = false;
            let retryCount = 1;
            let inStreamRetryCount = 1;
            let streamStartTime = Date.now();
            let ttft = null;

            let turnText = '';
            let lastToolSniffed = null;
            let lastToolDetail = null;
            let lastToolEventTime = null;
            let lastToolFinishedAt = 0;
            let toolResults = [];
            let toolCallPointer = 0;
            let anyToolExecutedInThisTurn = false;
            let isThinkingLoop = false;
            let isStutteringLoop = false;
            let isGeneralLoop = false;
            let isInitialAttempt = true;
            let lastLoopCheckLen = 0;
            let accumulatedContext = '';
            let dedupeBuffer = '';
            let isDedupeActive = false;

            let detectedAnyToolCalls = false;
            let thisIsFirstToolFeedback = true;

            let targetModel = modelName;
            let currentSystemInstruction = '';
            const thinkingLevelOriginal = thinkingLevel;
            thinkingLevel = thinkingLevel.toLowerCase() === 'max' ? 'High' : thinkingLevel;

            while (retryCount <= MAX_RETRIES && inStreamRetryCount <= MAX_RETRIES && !success && !TERMINATION_SIGNAL) {
                let inThinkingState = false;
                try {
                    turnText = ''; // [CRITICAL STATE SYNC] - Reset turnText at start of every attempt
                    if (isInitialAttempt) {
                        if (process.stdout.isTTY) {
                            process.stdout.write(`\u001b]0;Working...\u0007`);
                        }
                        yield { type: 'turn_reset', content: true };
                        // yield { type: 'spinner', content: true }; // [Obsolete]
                        isInitialAttempt = false;
                        if (inStreamRetryCount === 1) {
                            accumulatedContext = '';
                        }
                    }
                    // Convert current history to GenAI format (Recalculated every retry to pick up recovery turns)
                    // [TOOL CALL WRAPPER STRIPPER]
                    // Detect and remove XML/YAML/fence wrappers around our [tool:...] format,
                    // so the model only sees the raw tool call on the next turn.
                    const stripToolCallWrappers = (text) => {
                        if (!text || typeof text !== 'string') return text;

                        // 1. Cut the entire leading thought block as-is (protecting any inner XML/HTML tags and backticks)
                        let leadingThink = '';
                        const leading = getLeadingThinkBlock(text);
                        if (leading) {
                            leadingThink = leading.fullBlock;
                            text = leading.remainingText;
                        }

                        // Translate raw DeepSeek DSML tool calls back to [action:...] so the model sees our standard format on the next loop
                        text = translateDeepSeekToolCalls(text);
                        // Canonicalize <action:...>, <action:...], [action:...> to [action:...] before entering model context
                        text = normalizeToolCallBrackets(text);

                        if (!text.includes('[tool:') && !text.includes('[action:') && !text.includes('<tool:') && !text.includes('<action:')) {
                            return (systemSettings?.keepReasoningContext ? leadingThink : '') + text;
                        }

                        // Check if text has genuine unquoted/unfenced executable tool calls
                        const executedCalls = detectToolCalls(text);
                        if (executedCalls.length === 0) {
                            // If no valid executable tool calls exist (e.g. only markdown code blocks, backtick mentions, or docs), preserve text as-is!
                            const result = stripNakedXmlTags(text);
                            return (systemSettings?.keepReasoningContext ? leadingThink : '') + result;
                        }

                        // Strip YAML/code fence wrappers around real executable tool calls: ```tool ... [tool:...] / [action:...] ... ```
                        text = text.replace(RE_TOOL_WRAPPER_CODE_FENCE, (match, inner) => {
                            if (inner.includes('[tool:') || inner.includes('[action:') || inner.includes('<tool:') || inner.includes('<action:')) return inner.trim();
                            return match;
                        });

                        // Process string segment by segment: strip naked XML tags outside [tool:...]/[action:...]
                        // Only strip conversational fluff between tool calls when multiple genuine unquoted tool calls exist
                        let result = '';
                        let i = 0;
                        let toolCallSegments = [];
                        let preToolText = '';

                        while (i < text.length) {
                            const idxTool = text.indexOf('[tool:', i);
                            const idxAction = text.indexOf('[action:', i);
                            const idxAngleTool = text.indexOf('<tool:', i);
                            const idxAngleAction = text.indexOf('<action:', i);
                            const candidates = [idxTool, idxAction, idxAngleTool, idxAngleAction].filter(idx => idx !== -1);
                            const toolIdx = candidates.length > 0 ? Math.min(...candidates) : -1;

                            if (toolIdx === -1) {
                                if (toolCallSegments.length === 0) {
                                    result += stripNakedXmlTags(text.substring(i));
                                }
                                break;
                            }

                            // Check if this tool tag is wrapped in an inline backtick or code span (e.g. `[action:...]`)
                            const charBefore = toolIdx > 0 ? text[toolIdx - 1] : '';
                            const isInsideBacktickMention = charBefore === '`';

                            if (isInsideBacktickMention) {
                                // Keep inline backtick mentions intact without stripping them or surrounding text
                                result += stripNakedXmlTags(text.substring(i, toolIdx + 1));
                                i = toolIdx + 1;
                                continue;
                            }

                            if (toolCallSegments.length === 0) {
                                // Include any already-emitted text (e.g. prose before a backticked/example action
                                // mention earlier in the message) so the real tool call doesn't nuke it.
                                preToolText = result + stripNakedXmlTags(text.substring(i, toolIdx));
                            }

                            // Find the true matching ']' for [tool:...(...)] or [action:...(...)]
                            let endToolIdx = -1;
                            let inStr = null;
                            let parenBal = 0;
                            for (let k = toolIdx; k < text.length; k++) {
                                const ch = text[k];
                                if (inStr) {
                                    if (ch === inStr) {
                                        let bCount = 0;
                                        for (let b = k - 1; b >= 0 && text[b] === '\\'; b--) bCount++;
                                        if (bCount % 2 === 0) inStr = null;
                                    }
                                } else {
                                    if (ch === '"' || ch === "'" || ch === '`') inStr = ch;
                                    else if (ch === '(') parenBal++;
                                    else if (ch === ')') parenBal--;
                                    else if ((ch === ']' || ch === '>') && (parenBal <= 0 || parenBal === 1)) {
                                        endToolIdx = k;
                                        break;
                                    }
                                }
                            }
                            if (endToolIdx === -1 && !inStr) {
                                let lastNonWsIdx = text.length - 1;
                                while (lastNonWsIdx > toolIdx && /\s/.test(text[lastNonWsIdx])) lastNonWsIdx--;
                                if (lastNonWsIdx > toolIdx) {
                                    const lastCh = text[lastNonWsIdx];
                                    if ((lastCh === ')' && parenBal <= 0) || ((lastCh === ']' || lastCh === '>') && parenBal <= 1)) {
                                        endToolIdx = lastNonWsIdx;
                                    }
                                }
                            }
                            if (endToolIdx === -1) {
                                if (toolCallSegments.length === 0) {
                                    result += text.substring(toolIdx);
                                }
                                break;
                            }

                            // Extract tool call intact (repairing missing ')' or ']'/'>' if needed)
                            let toolCallStr = text.substring(toolIdx, endToolIdx + 1);
                            if ((toolCallStr.endsWith(']') || toolCallStr.endsWith('>')) && parenBal === 1) {
                                toolCallStr = toolCallStr.slice(0, -1) + ')' + toolCallStr.slice(-1);
                            } else if (toolCallStr.endsWith(')') && parenBal <= 0) {
                                toolCallStr = toolCallStr + (toolCallStr.startsWith('<') ? '>' : ']');
                            }
                            toolCallSegments.push(toolCallStr);
                            i = endToolIdx + 1;
                        }

                        if (toolCallSegments.length > 0) {
                            result = preToolText.trimEnd() ? (preToolText.trimEnd() + '\n\n' + toolCallSegments.join('\n\n')) : toolCallSegments.join('\n\n');
                        }

                        // 2. Paste the intact leading thought block back in front if keepReasoningContext is enabled
                        return (systemSettings?.keepReasoningContext ? leadingThink : '') + result;
                    };

                    const contents = modifiedHistory
                        .filter(msg => (msg.role === 'user' || msg.role === 'agent' || msg.role === 'system') && !String(msg.id).startsWith('welcome') && !msg.isMeta && !msg.isTerminalRecord && !(msg.text && msg.text.startsWith('[TERMINAL_RECORD]')))
                        .map((msg, idx, arr) => {
                            let text = msg.text || '';
                            if (!isMemoryEnabled) {
                                text = text.replace(/\s*\n*\s*\[Prompted on:.*?\]/gi, '').trim();
                            }
                            if (msg.role === 'agent') {
                                text = stripToolCallWrappers(text);
                                text = text.replace(/\[turn:\s*finish\]/gi, '').replace(/\[\[END\]\]/gi, '').trim();
                                text = text.replaceAll('\u001b[33mⓘ Request Cancelled\u001b[0m', '*User Cancelled Response Generation*');
                                text = text.replace(
                                    /^<thoughts>((?:```[\s\S]*?```|`[^`]*`|(?!<\/thoughts>)[\s\S])*)<\/thoughts>\s*/,
                                    '<thoughts> $1 </thoughts>\n\n'
                                  );
                                if (text.endsWith('\n\n⠀')) {
                                    text = text.slice(0, -3).trim();
                                }
                            }
                            let parts = [];
                            if (Array.isArray(msg.parts) && msg.parts.length > 0) {
                                parts = msg.parts.map(p => {
                                    if (p.text) {
                                        let pt = p.text;
                                        if (!isMemoryEnabled) {
                                            pt = pt.replace(/\s*\n*\s*\[Prompted on:.*?\]/gi, '').trim();
                                        }
                                        if (msg.role === 'agent') {
                                            pt = stripToolCallWrappers(pt);
                                            pt = pt.replace(/\[turn:\s*finish\]/gi, '').replace(/\[\[END\]\]/gi, '').trim();
                                            pt = pt.replaceAll('\u001b[33mⓘ Request Cancelled\u001b[0m', '*User Cancelled Response Generation*');
                                            pt = pt.replace(
                                                /^<thoughts>((?:```[\s\S]*?```|`[^`]*`|(?!<\/thoughts>)[\s\S])*)<\/thoughts>\s*/,
                                                '<thoughts> $1 </thoughts>\n\n'
                                              );
                                            if (pt.endsWith('\n\n⠀')) {
                                                pt = pt.slice(0, -3).trim();
                                            }
                                        }
                                        return { text: pt };
                                    }
                                    return p;
                                });
                            } else {
                                parts = [{ text }];
                            }

                            if (msg.binaryPart && isModelMultimodal(targetModel)) {
                                // 2-Turn Freshness Check: Only include binary data if it appeared within the last 2 physical user turns
                                const physicalUserTurnsAfter = arr.slice(idx + 1).filter(m => m.role === 'user' && !m.text?.startsWith('[ACTION RESULT]') && !m.text?.startsWith('[TOOL RESULT]')).length;
                                if (physicalUserTurnsAfter <= 2) {
                                    parts.push(msg.binaryPart);
                                }
                            }
                            return {
                                role: (msg.role === 'user' || msg.role === 'system') ? 'user' : 'model',
                                parts
                            };
                        });

                    // [ROLE ALTERNATION FIX]
                    // Natural execution order in modifiedHistory already maintains exact turn order.

                    // 1.5. Delete stranded user turns (where user is followed by system-initiated user turn without a model turn in between)
                    for (let i = contents.length - 2; i >= 0; i--) {
                        const current = contents[i];
                        const next = contents[i + 1];
                        if (current.role === 'user' && next.role === 'user') {
                            const nextText = next.parts?.[0]?.text || '';
                            if (nextText.trim().startsWith('<system') || nextText.trim().startsWith('[SYSTEM')) {
                                contents.splice(i, 1);
                            }
                        }
                    }

                    // 2. Merge consecutive same-role messages to guarantee strict role alternation (skip empty model turns).
                    const finalContents = [];
                    for (let i = 0; i < contents.length; i++) {
                        const current = contents[i];
                        if (current.role === 'model' && (current.parts || []).every(p => !p.inlineData && (!p.text || !p.text.trim()))) {
                            continue;
                        }
                        if (finalContents.length === 0) {
                            finalContents.push(current);
                        } else {
                            const last = finalContents[finalContents.length - 1];
                            if (last.role === current.role) {
                                last.parts[0].text += '\n\n' + (current.parts?.[0]?.text || '');
                                if (current.parts?.length > 1) {
                                    last.parts.push(...current.parts.slice(1));
                                }
                            } else {
                                finalContents.push(current);
                            }
                        }
                    }

                    // 3. Strip code fences and inline backticks immediately wrapping [action:...] / [tool:...] in finalized context
                    for (const msg of finalContents) {
                        for (const part of msg.parts || []) {
                            if (part && typeof part.text === 'string' && (part.text.includes('[action:') || part.text.includes('[tool:') || part.text.includes('<action:') || part.text.includes('<tool:'))) {
                                // Strip single/triple code fences immediately enclosing a tool call: ```\n[action:...]\n``` -> [action:...]
                                part.text = part.text.replace(/```(?:[a-zA-Z0-9_-]+)?\s*\n?([\[<](?:action|tool):[\s\S]*?\)\s*[\]>])\n?```/gi, '$1');
                                // Strip inline backticks immediately enclosing a tool call: `[action:...]` -> [action:...]
                                part.text = part.text.replace(/`([\[<](?:action|tool):[\s\S]*?\)\s*[\]>])`/gi, '$1');
                            }
                        }
                    }

                    contents.length = 0;
                    contents.push(...finalContents);

                    // [HIGH RELIABILITY FALLBACK SPECTRUM]
                    targetModel = modelName;
                    /*
                    if (aiProvider === 'DeepSeek' && thinkingLevel === 'Fast' && targetModel.includes('flash')) {
                        targetModel = getFallbackValue('deepseek_fast_fallback');
                    }
                    if (retryCount === MAX_RETRIES - 1) {
                        targetModel = aiProvider === 'DeepSeek' ? getFallbackValue('deepseek_level_1') : getFallbackValue('google_level_1');
                        yield { type: 'model_update', content: 'Trying with fallback model' };
                    } else if (retryCount === MAX_RETRIES) {
                        targetModel = aiProvider === 'DeepSeek' ? getFallbackValue('deepseek_level_2') : getFallbackValue('google_level_2');
                        yield { type: 'model_update', content: 'Trying with fallback model' };
                    } else if (retryCount > 12 && retryCount < MAX_RETRIES - 2 && settings.apiKey !== "custom") {
                        targetModel = getFallbackValue('gemma_emergency');
                        yield { type: 'model_update', content: 'Trying with fallback Gemma Model' };
                    } else if (retryCount > 0) {
                        yield { type: 'model_update', content: null };
                    }
                    */

                    // [SYSTEM INSTRUCTION CACHING]
                    // const sysInstructionCacheKey = `${chatId}|${aiProvider}|${mode}|${thinkingLevel}|${targetModel}|${JSON.stringify(profile)}|${!!systemSettings?.dynamicDirAwareness}|${!!systemSettings?.subAgents}|${!!systemSettings?.keepReasoningContext}`;

                    const sysInstructionCacheKey = `${chatId}|${aiProvider}|${mode}|${thinkingLevel}|${thinkingLevelOriginal}|${targetModel}|${JSON.stringify(profile)}|${!!systemSettings?.dynamicDirAwareness}|${!!systemSettings?.subAgents}|${process.env.rawReasoning === 'true'}|${systemSettings?.allowExternalAccess === false}`;
                    let isCacheHit = systemInstructionCache.key === sysInstructionCacheKey && systemInstructionCache.value;
                    const userHasWAYYTOOMuchMoney_GoodLuck = process.env.I_HAVE_TOO_MUCH_MONEY === "true" || process.env.I_HAVE_TOO_MUCH_MONEY === true || false;

                    if (userHasWAYYTOOMuchMoney_GoodLuck) {
                        isCacheHit = false;
                    }
                    if (isCacheHit) {
                        currentSystemInstruction = systemInstructionCache.value;
                    } else {
                        const isGeminiOrReasoning = aiProvider === 'Mistral' ? (hasModelReasoning(targetModel) ? true : false) : (!(targetModel || "gemma").toLowerCase().startsWith('gemma') ? true : false);
                        currentSystemInstruction = getSystemInstruction(profile, !(targetModel || "gemma").toLowerCase().startsWith('gemma') ? thinkingLevelOriginal : thinkingLevelOriginal, mode, systemSettings, isMemoryEnabled, isFirstPrompt, aiProvider, aiProvider === 'Google' ? true : isMultiModal, isGeminiOrReasoning, chatId, !!systemSettings?.keepReasoningContext, targetModel);

                        if (!systemSettings?.dynamicDirAwareness) {
                            currentSystemInstruction += `\n${dirStructure.replace('\n**Directory**', '\n-- Directory --')}`;
                        }
                        systemInstructionCache.key = sysInstructionCacheKey;
                        systemInstructionCache.value = currentSystemInstruction;
                    }

                    const lastUserMsg = contents[contents.length - 1];
                    if (isBridgeConnected() & loop > 0) {
                        await new Promise(resolve => setTimeout(resolve, 2500)); // Buffer for IDE to parse the code
                        yield { type: 'status', content: 'Verifying' };
                        const ideCtxJIT = await getIDEContext();
                        const ideErr = ideCtxJIT ? ideCtxJIT.diagnostics : null;
                        let IDECommentsJIT = formatIDEComments(ideCtxJIT?.comments);
                        if (ideErr && lastUserMsg && lastUserMsg.role === 'user' && lastUserMsg.parts?.[0]?.text) {
                            lastUserMsg.parts[0].text += `\n\n${ideErr}`;
                        }
                        if (IDEComments && lastUserMsg && lastUserMsg.role === 'user' && lastUserMsg.parts?.[0]?.text) {
                            lastUserMsg.parts[0].text += `\n\n<comments>\n${IDECommentsJIT}\n</comments>`;
                        }
                        yield { type: 'status', content: 'Working' };
                    }

                    // [JIT INSTRUCTION INJECTION] - Only for tool results, kept out of persistent history
                    const isGemmaOrMistral = aiProvider === 'Mistral' || (aiProvider === 'Google' && modelName?.toLowerCase().startsWith('gemma'));
                    if (isGemmaOrMistral && false) {
                        const needsThinkingWarning = thinkingLevel !== 'Fast' && (aiProvider === 'Mistral' || thinkingLevel !== 'xHigh');
                        const thinkingText = needsThinkingWarning ? '. **strictly maintain thinking policy. do not start a response without <think>...</think>**' : '';
                        // const jitInstruction = `\n[system] Action result received. Analyze output and proceed with your turn${thinkingText} [/system]`;
                        const jitInstruction = `\n<system> Action result received. Analyze output and proceed with your turn </system>`;
                        if (lastUserMsg && lastUserMsg.role === 'user' && (lastUserMsg.parts?.[0]?.text?.startsWith('[ACTION RESULT]') || lastUserMsg.parts?.[0]?.text?.startsWith('[TOOL RESULT]'))) {
                            lastUserMsg.parts[0].text += jitInstruction;
                        }
                    }

                    // [FILE CHANGES INJECTION] - Show file changes from previous turn when advance rollback is active
                    // Persists across agentic loops by writing to both contents (for current API call) and modifiedHistory (for durability)
                    if (systemSettings?.advanceRollback && lastUserMsg && lastUserMsg.role === 'user' && (lastUserMsg.parts?.[0]?.text?.startsWith('[ACTION RESULT]') || lastUserMsg.parts?.[0]?.text?.startsWith('[TOOL RESULT]'))) {
                        try {
                            const fileChanges = await AdvanceRevertManager.getLatestFileChanges(chatId);
                            if (fileChanges && (fileChanges.newFiles.length > 0 || fileChanges.modifiedFiles.length > 0 || fileChanges.deletedFiles.length > 0)) {
                                let changesStr = '\n<system> File Changes:\n';
                                for (const f of fileChanges.newFiles) changesStr += `* ${f} (created)\n`;
                                for (const f of fileChanges.modifiedFiles) changesStr += `* ${f} (modified)\n`;
                                for (const f of fileChanges.deletedFiles) changesStr += `* ${f} (deleted)\n`;
                                changesStr += '</system>';
                                // Inject into transient contents for the imminent API call
                                lastUserMsg.parts[0].text += changesStr;
                                // Also persist into modifiedHistory so it survives across agentic loops
                                // Find the last user entry in modifiedHistory that corresponds to this tool result
                                let lastHistIdx = -1;
                                for (let hi = modifiedHistory.length - 1; hi >= 0; hi--) {
                                    if (modifiedHistory[hi].role === 'user' && (modifiedHistory[hi].text?.startsWith('[ACTION RESULT]') || modifiedHistory[hi].text?.startsWith('[TOOL RESULT]'))) {
                                        lastHistIdx = hi;
                                        break;
                                    }
                                }
                                if (lastHistIdx !== -1) {
                                    modifiedHistory[lastHistIdx].text += changesStr;
                                }
                            }
                        } catch (err) {
                            // silently ignore errors in file changes injection
                        }
                    }

                    // [JIT STEP SENTRY] - Only inject step warning if loop is at >= 99%
                    // Keeps prompts fully cached and static for the vast majority of runs!
                    const stepThreshold = Math.floor(MAX_LOOPS * 0.99);
                    const currentStep = loop + 1;
                    if (currentStep >= stepThreshold && lastUserMsg && lastUserMsg.parts?.[0]) {
                        lastUserMsg.parts[0].text += `\n<system> WARNING, Turn Limit Impending: Step ${currentStep}/${MAX_LOOPS}. Wrap up quickly/prompt user to continue. </system>`;
                    }

                    const logChat = process.env.LOG_CHAT === 'true' || process.env.LOG_CHAT === '1' || process.env.LOG_CHAT === true || false;

                    if (logChat) {
                        // Ensure the folders exist
                        const chatDir = path.join(LOGS_DIR, 'chats', String(chatId));

                        if (!fs.existsSync(chatDir)) {
                            fs.mkdirSync(chatDir, { recursive: true });
                        }

                        fs.writeFileSync(path.join(chatDir, 'context.json'), JSON.stringify({ contents }, null, 2));
                        fs.writeFileSync(path.join(chatDir, 'system.md'), `${isCacheHit ? "CACHED" : "NOT CACHED"}\nKey: ${sysInstructionCacheKey}\n--------------------------------------------------------------------\n\n${currentSystemInstruction}`);
                    }

                    // fs.writeFileSync(`contents_context.json`, `${JSON.stringify({ contents }, null, 2)}`); // Comment out before commit
                    // fs.writeFileSync(`contents.txt`, `${currentSystemInstruction}\n\n${firstUserMsg}`);
                    // break;

                    const abortPromise = new Promise((_, reject) => {
                        if (abortController.signal.aborted) {
                            reject(new DOMException('The user aborted a request.', 'AbortError'));
                        }
                        abortController.signal.addEventListener('abort', () => {
                            reject(new DOMException('The user aborted a request.', 'AbortError'));
                        });
                    });
                    abortPromise.catch(() => { });

                    let activeContents = contents;
                    streamStartTime = Date.now();

                    if (aiProvider === 'Ollama') {
                        stream = (await loadProvider('Ollama'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0,
                            systemSettings?.ollamaEndpoint || 'Cloud'
                        );
                    } else if (aiProvider === 'OpenRouter') {
                        stream = (await loadProvider('OpenRouter'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0,
                            chatId
                        );
                    } else if (aiProvider === 'DeepSeek') {
                        stream = (await loadProvider('DeepSeek'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'Mistral') {
                        stream = (await loadProvider('Mistral'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0,
                            chatId
                        );
                    } else if (aiProvider === 'NVIDIA') {
                        const rawStream = (await loadProvider('NVIDIA'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                        stream = (await loadProvider('NVIDIA_wrap'))(rawStream, targetModel);
                    } else if (aiProvider === 'InferX') {
                        stream = (await loadProvider('InferX'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'SenseNova') {
                        stream = (await loadProvider('SenseNova'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'AIHubMix') {
                        stream = (await loadProvider('AIHubMix'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'Poolside') {
                        stream = (await loadProvider('Poolside'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === '9router' || aiProvider === '9Router') {
                        stream = (await loadProvider('NineRouter'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'ExpLabs' || aiProvider === 'ExperientialLabs') {
                        stream = (await loadProvider('ExpLabs'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'Numes' || aiProvider === 'numes') {
                        stream = (await loadProvider('Numes'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0,
                            chatId
                        );
                    } else if (aiProvider === 'Infron' || aiProvider === 'infron') {
                        stream = (await loadProvider('Infron'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0);
                    } else if (aiProvider === 'TokenHarbor' || aiProvider === 'Token Harbor' || aiProvider === 'tokenharbor' || aiProvider === 'token_harbor' || aiProvider === 'thk') {
                        stream = (await loadProvider('TokenHarbor'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'APInex' || aiProvider === 'apinex' || aiProvider === 'apx') {
                        stream = (await loadProvider('APInex'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'xKiro' || aiProvider === 'xkiro' || aiProvider === 'kiro') {
                        stream = (await loadProvider('xKiro'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'CoArena' || aiProvider === 'coarena') {
                        stream = (await loadProvider('CoArena'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0
                        );
                    } else if (aiProvider === 'c_openai' || aiProvider === 'Custom (OpenAI)') {
                        let cBaseUrl2 = settings.baseUrlOverride || systemSettings?.customOpenAIBaseUrl || '';
                        if (!settings.baseUrlOverride) {
                            try { cBaseUrl2 = (await resolveKeyBaseUrl('c_openai')) || cBaseUrl2; } catch (e) { }
                        }
                        stream = (await loadProvider('c_openai'))(
                            settings.apiKey,
                            targetModel,
                            activeContents,
                            currentSystemInstruction,
                            thinkingLevel,
                            mode,
                            isMultiModal,
                            abortController.signal,
                            1.0,
                            cBaseUrl2
                        );
                    } else {
                        const googleClient = getGoogleClient(settings?.apiKey);
                        const { serviceTier: streamServiceTier, cleanModel: streamCleanModel } = getServiceTierFromModel(targetModel);
                        const streamConfig = {
                            systemInstruction: currentSystemInstruction,
                            mediaResolution: 'MEDIA_RESOLUTION_HIGH',
                            safetySettings: [
                                { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE, },
                                { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE, },
                                { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
                                { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE, },
                            ],
                            temperature: 1.05,
                            thinkingConfig: (() => {
                                const customThinking = getMappedThinkingLevel('Google', targetModel || 'gemini-3-flash-preview', thinkingLevel);
                                if (customThinking !== null) {
                                    if (typeof customThinking === 'object') {
                                        return customThinking;
                                    }
                                    if (customThinking === false || customThinking === 'false' || customThinking === 'none' || customThinking === 0 || customThinking === '0') {
                                        return { includeThoughts: false };
                                    }
                                    if (typeof customThinking === 'number') {
                                        return { includeThoughts: true, thinkingBudget: customThinking };
                                    }
                                    if (typeof customThinking === 'string') {
                                        const lower = customThinking.toLowerCase();
                                        if (lower === 'minimal') return { includeThoughts: true, thinkingLevel: ThinkingLevel.MINIMAL };
                                        if (lower === 'low') return { includeThoughts: true, thinkingLevel: ThinkingLevel.LOW };
                                        if (lower === 'medium') return { includeThoughts: true, thinkingLevel: ThinkingLevel.MEDIUM };
                                        if (lower === 'high') return { includeThoughts: true, thinkingLevel: ThinkingLevel.HIGH };
                                        const num = Number(customThinking);
                                        if (!isNaN(num)) {
                                            return { includeThoughts: true, thinkingBudget: num };
                                        }
                                    }
                                }

                                const modelLower = (targetModel || "").toLowerCase();
                                const isGemma4 = modelLower.includes('gemma-4') || modelLower.startsWith('gemma');
                                const isGemini3 = modelLower.includes('gemini-3');

                                if (isGemma4 || isGemini3) {
                                    if (isGemma4) {
                                        if (thinkingLevel.toLowerCase() !== 'high' || false) return { includeThoughts: false, thinkingLevel: ThinkingLevel.MINIMAL };
                                        else return { includeThoughts: true, thinkingLevel: ThinkingLevel.HIGH };
                                    }
                                    return {
                                        includeThoughts: true,
                                        thinkingLevel: {
                                            'Fast': modelLower.includes('pro') ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
                                            'Low': ThinkingLevel.LOW,
                                            'Medium': ThinkingLevel.MEDIUM,
                                            'Standard': ThinkingLevel.MEDIUM,
                                            'High': ThinkingLevel.HIGH,
                                            'xHigh': ThinkingLevel.HIGH
                                        }[thinkingLevel] || ThinkingLevel.MEDIUM
                                    };
                                } else {
                                    const budget = {
                                        'Fast': 0,
                                        'Low': 512,
                                        'Medium': 2048,
                                        'Standard': 2048,
                                        'High': 16384,
                                        'xHigh': 24576
                                    }[thinkingLevel] || 2048;

                                    if (budget === 0) {
                                        return { includeThoughts: false };
                                    }
                                    return {
                                        includeThoughts: true,
                                        thinkingBudget: budget
                                    };
                                }
                            })(),
                        };
                        if (streamServiceTier) {
                            streamConfig.serviceTier = streamServiceTier;
                        }
                        const apiCallPromise = googleClient.models.generateContentStream({
                            model: streamCleanModel || "gemini-3-flash-preview",
                            contents: activeContents,
                            config: streamConfig
                        }, { signal: abortController.signal });

                        stream = await Promise.race([apiCallPromise, abortPromise]);
                    }

                    // Reset turn state for this specific retry attempt
                    turnText = '';
                    lastToolSniffed = null;
                    lastToolEventTime = null;
                    toolResults = [];
                    toolCallPointer = 0;

                    // Success - Reset model name display for final chunks
                    yield { type: 'model_update', content: null };

                    dedupeBuffer = '';
                    isDedupeActive = accumulatedContext.length > 0;

                    let pendingGoogleText = '';
                    let lastGoogleFlushTime = Date.now();

                    const flushGoogleBuffer = async function* () {
                        if (aiProvider === 'Google' && pendingGoogleText) {
                            const msgs = getBufferedMessages(pendingGoogleText);
                            for (const m of msgs) yield m;
                            pendingGoogleText = '';
                            lastGoogleFlushTime = Date.now();
                        }
                    };
                    let executePendingTools = null;
                    let isFirstChunk = true;

                    let toolCallBuffer = '';
                    let isBufferingToolCall = false;
                    let activeBufferType = null; // 'tool', 'agent', 'end', 'kimi_section', 'kimi_call'
                    let emittedToolCallInTurn = false;
                    let isToolCallInBacktick = false; // true when the buffered tool format is inside a backtick/code-fence (visible example, not a real call)
                    let isToolCallInThink = false;    // true when the buffered tool format is inside <think>...</think>
                    let isInsideCodeFence = false;   // persistent across chunks: true while inside a ```...``` fence
                    let isInsideThinking = false;    // persistent across chunks: true while inside <think>...</think>

                    // Count triple-backtick sequences in `text` and toggle isInsideCodeFence for each one found.
                    // Must be called with every segment of text that is "consumed" (emitted or skipped over)
                    // so that the fence state stays accurate across streaming chunks.
                    const toggleFenceState = (text) => {
                        let i = 0;
                        while (i + 2 < text.length) {
                            if (text[i] === '`' && text[i + 1] === '`' && text[i + 2] === '`') {
                                isInsideCodeFence = !isInsideCodeFence;
                                i += 3;
                            } else {
                                i++;
                            }
                        }
                    };

                    const updateThinkingState = (text) => {
                        if (!text) return;
                        const tagRegex = /(?:<(\/?)thoughts[^>]*>|\[(\/?)thoughts\]|<\/?channel\|?>|<\|channel>thought)/gi;
                        let match;
                        while ((match = tagRegex.exec(text)) !== null) {
                            const full = match[0].toLowerCase();
                            if (full.startsWith('</') || full.startsWith('[/') || full === '<channel|>') {
                                isInsideThinking = false;
                            } else {
                                isInsideThinking = true;
                            }
                        }
                    };

                    const BUFFER_TYPES = {
                        tool: { startPrefix: '[tool', fullPrefix: '[tool:', endTag: ']' },
                        action: { startPrefix: '[action', fullPrefix: '[action:', endTag: ']' },
                        tool_angle: { startPrefix: '<tool', fullPrefix: '<tool:', endTag: '>' },
                        action_angle: { startPrefix: '<action', fullPrefix: '<action:', endTag: '>' },
                        end: { startPrefix: '[[END]]', fullPrefix: '[[END]]', endTag: '[[END]]' },
                        kimi_section: { startPrefix: '<|tool_calls_section_begin|>', fullPrefix: '<|tool_calls_section_begin|>', endTag: '<|tool_calls_section_end|>' },
                        kimi_call: { startPrefix: '<|tool_call_begin|>', fullPrefix: '<|tool_call_begin|>', endTag: '<|tool_call_end|>' },
                        dsml_calls: { startPrefix: '<｜DSML｜calls>', fullPrefix: '<｜DSML｜calls>', endTag: '</｜DSML｜calls>' },
                        dsml_calls_ascii: { startPrefix: '<|DSML|calls>', fullPrefix: '<|DSML|calls>', endTag: '</|DSML|calls>' },
                        dsml_invoke: { startPrefix: '<｜DSML｜invoke', fullPrefix: '<｜DSML｜invoke', endTag: '</｜DSML｜invoke>' },
                        dsml_invoke_ascii: { startPrefix: '<|DSML|invoke', fullPrefix: '<|DSML|invoke', endTag: '</|DSML|invoke>' }
                    };

                    const getBufferedMessages = (text) => {
                        const msgs = [];
                        let remaining = text;

                        const emitTextChunk = (chunkToEmit) => {
                            if (!chunkToEmit) return;
                            if (!emittedToolCallInTurn) {
                                msgs.push({ type: 'text', content: chunkToEmit });
                                toggleFenceState(chunkToEmit);
                                updateThinkingState(chunkToEmit);
                                return;
                            }
                            const tagRegex = /(?:<(\/?)thoughts[^>]*>|\[(\/?)thoughts\]|<\/?channel\|?>|<\|channel>thought)/gi;
                            let lastIndex = 0;
                            let match;
                            while ((match = tagRegex.exec(chunkToEmit)) !== null) {
                                const seg = chunkToEmit.substring(lastIndex, match.index);
                                if (seg) {
                                    toggleFenceState(seg);
                                    if (isInsideThinking) {
                                        msgs.push({ type: 'text', content: seg });
                                    } else {
                                        const lfOnly = seg.replace(/[^\r\n]/g, '');
                                        if (lfOnly) msgs.push({ type: 'text', content: lfOnly });
                                    }
                                }
                                const tag = match[0];
                                toggleFenceState(tag);
                                const full = tag.toLowerCase();
                                if (full.startsWith('</') || full.startsWith('[/') || full === '<channel|>') {
                                    isInsideThinking = false;
                                } else {
                                    isInsideThinking = true;
                                }
                                msgs.push({ type: 'text', content: tag });
                                lastIndex = tagRegex.lastIndex;
                            }
                            const rest = chunkToEmit.substring(lastIndex);
                            if (rest) {
                                toggleFenceState(rest);
                                if (isInsideThinking) {
                                    msgs.push({ type: 'text', content: rest });
                                } else {
                                    const lfOnly = rest.replace(/[^\r\n]/g, '');
                                    if (lfOnly) msgs.push({ type: 'text', content: lfOnly });
                                }
                            }
                        };

                        while (remaining.length > 0) {
                            if (!isBufferingToolCall) {
                                // Match the actual protocol starts: [tool:, [action:, <tool:, <action: or [[END]]
                                const toolIdx = remaining.indexOf('[tool');
                                const actionIdx = remaining.indexOf('[action');
                                const angleToolIdx = remaining.indexOf('<tool');
                                const angleActionIdx = remaining.indexOf('<action');
                                const endIdx = remaining.indexOf('[[END]]');
                                const kimiSectionIdx = remaining.indexOf('<|tool_calls_section_begin|>');
                                const kimiCallIdx = remaining.indexOf('<|tool_call_begin|>');
                                const dsmlCallsIdx = remaining.search(/<\s*[｜|]+\s*DSML\s*[｜|]+\s*(?:calls|function_calls)\s*>/i);
                                const dsmlInvokeIdx = remaining.search(/<\s*[｜|]+\s*DSML\s*[｜|]+\s*invoke\b/i);

                                // Find the earliest occurrence of any tag
                                const indices = [
                                    { type: 'tool', idx: toolIdx, start: '[tool', end: ']' },
                                    { type: 'action', idx: actionIdx, start: '[action', end: ']' },
                                    { type: 'end', idx: endIdx, start: '[[END]]', end: '[[END]]' },
                                    { type: 'kimi_section', idx: kimiSectionIdx, start: '<|tool_calls_section_begin|>', end: '<|tool_calls_section_end|>' },
                                    { type: 'kimi_call', idx: kimiCallIdx, start: '<|tool_call_begin|>', end: '<|tool_call_end|>' },
                                    { type: 'dsml_calls', idx: dsmlCallsIdx, start: '<｜DSML｜calls>', end: '</｜DSML｜calls>' },
                                    { type: 'dsml_invoke', idx: dsmlInvokeIdx, start: '<｜DSML｜invoke', end: '</｜DSML｜invoke>' }
                                ].filter(i => i.idx !== -1).sort((a, b) => a.idx - b.idx);

                                if (indices.length > 0) {
                                    const match = indices[0];
                                    const textBefore = remaining.substring(0, match.idx);

                                    if (match.idx > 0) {
                                        emitTextChunk(textBefore);
                                    }

                                    const charBefore = match.idx > 0 ? remaining[match.idx - 1] : '';
                                    // Treat as a visible example (not a real call) if inside a code fence, preceded by a backtick, or inside think
                                    isToolCallInBacktick = isInsideCodeFence || charBefore === '`';
                                    isToolCallInThink = isInsideThinking;

                                    isBufferingToolCall = true;
                                    activeBufferType = match.type;
                                    toolCallBuffer = '';
                                    remaining = remaining.substring(match.idx);
                                } else {
                                    // Check if the end of 'remaining' looks like the START of a tag (potential split)
                                    // We only buffer if it's very likely the start of a protocol tag
                                    const potentialStarts = ['[tool', '[action', '[[END]]', '<|tool_calls_section_begin|>', '<|tool_call_begin|>', '<｜DSML｜calls>', '<｜｜DSML｜｜calls>', '<｜DSML｜invoke', '<｜｜DSML｜｜invoke'];
                                    const potentialTypes = ['tool', 'action', 'end', 'kimi_section', 'kimi_call', 'dsml_calls', 'dsml_calls', 'dsml_invoke', 'dsml_invoke'];
                                    let splitPoint = -1;
                                    for (const start of potentialStarts) {
                                        for (let len = start.length - 1; len > 0; len--) {
                                            if (remaining.endsWith(start.substring(0, len))) {
                                                splitPoint = remaining.length - len;
                                                activeBufferType = potentialTypes[potentialStarts.indexOf(start)];
                                                break;
                                            }
                                        }
                                        if (splitPoint !== -1) break;
                                    }

                                    if (splitPoint !== -1) {
                                        if (splitPoint > 0) {
                                            const textBeforeSplit = remaining.substring(0, splitPoint);
                                            emitTextChunk(textBeforeSplit);
                                        }
                                        // At the split point, check fence state and thinking state for the pending tag start
                                        const splitCharBefore = splitPoint > 0 ? remaining[splitPoint - 1] : '';
                                        isToolCallInBacktick = isInsideCodeFence || splitCharBefore === '`';
                                        isToolCallInThink = isInsideThinking;
                                        isBufferingToolCall = true;
                                        toolCallBuffer = remaining.substring(splitPoint);
                                        remaining = '';
                                    } else {
                                        emitTextChunk(remaining);
                                        break;
                                    }
                                }
                            } else {
                                const combined = toolCallBuffer + remaining;

                                // [HEURISTIC] If we're buffering a tag/tool call but it doesn't match the expected prefix, FLUSH immediately.
                                // This prevents vanishing/frozen output when the model writes code/text like `[some_array]` or `<Tag />` or `| [ ] |`.
                                const cfg = BUFFER_TYPES[activeBufferType];
                                if (cfg) {
                                    let isMismatch = false;
                                    if (combined.length < cfg.startPrefix.length) {
                                        if (!cfg.startPrefix.startsWith(combined)) {
                                            isMismatch = true;
                                        }
                                    } else {
                                        if (!combined.startsWith(cfg.startPrefix)) {
                                            isMismatch = true;
                                        } else if (combined.length >= cfg.fullPrefix.length && !combined.startsWith(cfg.fullPrefix)) {
                                            isMismatch = true;
                                        }
                                    }

                                    if (isMismatch) {
                                        emitTextChunk(combined);
                                        toolCallBuffer = '';
                                        isBufferingToolCall = false;
                                        activeBufferType = null;
                                        isToolCallInBacktick = false;
                                        isToolCallInThink = false;
                                        remaining = '';
                                        break;
                                    }
                                }

                                let endIdx = -1;
                                let needsParenRepair = false;
                                let endTag = cfg ? cfg.endTag : ']';
                                let matchedEndLen = endTag.length;
                                if (activeBufferType === 'tool' || activeBufferType === 'action') {
                                    let balance = 0;
                                    let inString = null;
                                    let bracketBalance = 0;
                                    let passedParen = false;

                                    for (let i = 0; i < combined.length; i++) {
                                        const char = combined[i];
                                        if (inString) {
                                            if (char === inString) {
                                                let backslashCount = 0;
                                                for (let j = i - 1; j >= 0 && combined[j] === '\\'; j--) {
                                                    backslashCount++;
                                                }
                                                if (backslashCount % 2 === 0) {
                                                    inString = null;
                                                }
                                            }
                                        } else {
                                            if (char === '"' || char === "'") {
                                                inString = char;
                                            } else if (char === '`') {
                                                // If tool call was started inside a backtick (e.g. `[action:...]`), closing backtick ends the span
                                                if (isToolCallInBacktick) {
                                                    endIdx = i;
                                                    break;
                                                } else {
                                                    inString = char;
                                                }
                                            } else if (char === '(') {
                                                balance++;
                                                passedParen = true;
                                            } else if (char === ')') {
                                                balance--;
                                            } else if (char === ']') {
                                                if (passedParen && (balance === 0 || balance === 1)) {
                                                    if (balance === 1) needsParenRepair = true;
                                                    endIdx = i;
                                                    break;
                                                }
                                            }
                                        }
                                    }
                                } else if (activeBufferType?.startsWith('dsml_')) {
                                    const dsmlCloseRe = activeBufferType.startsWith('dsml_calls')
                                        ? /<\/\s*[｜|]+\s*DSML\s*[｜|]+\s*(?:calls|function_calls)\s*>/i
                                        : /<\/\s*[｜|]+\s*DSML\s*[｜|]+\s*invoke\s*>/i;
                                    const cm = dsmlCloseRe.exec(combined);
                                    if (cm) {
                                        endIdx = cm.index;
                                        matchedEndLen = cm[0].length;
                                    }
                                } else {
                                    endIdx = combined.indexOf(endTag);
                                }

                                if (endIdx !== -1) {
                                    const endLen = matchedEndLen;
                                    let fullMatch = combined.substring(0, endIdx + endLen);
                                    if (needsParenRepair && fullMatch.endsWith(']')) {
                                        fullMatch = fullMatch.slice(0, -1) + ')]';
                                    }
                                    if (!activeBufferType?.startsWith('kimi')) {
                                        // Standard tools are outputted to frontend (app.jsx intercepts standard ones)
                                        msgs.push({ type: 'text', content: fullMatch });
                                    }
                                    // Update fence & thinking state for the entire tool call text (it may contain ``` or tags inside args)
                                    toggleFenceState(fullMatch);
                                    updateThinkingState(fullMatch);
                                    if ((activeBufferType === 'tool' || activeBufferType === 'action' || activeBufferType?.startsWith('kimi')) && !isToolCallInBacktick && !isToolCallInThink) {
                                        emittedToolCallInTurn = true;
                                        toolsThisUserTurn.push(fullMatch.trim());
                                    }
                                    isToolCallInBacktick = false; // reset for next tool call
                                    isToolCallInThink = false;
                                    toolCallBuffer = '';
                                    isBufferingToolCall = false;
                                    activeBufferType = null;
                                    remaining = combined.substring(endIdx + endLen);
                                } else {
                                    // Keep buffering the tool call without flushing it to UI text
                                    toolCallBuffer = combined;
                                    remaining = '';
                                    break;
                                }
                            }
                        }
                        return msgs;
                    };

                    const iterator = stream[Symbol.asyncIterator]();
                    while (true) {
                        const { value: chunk, done } = await Promise.race([
                            iterator.next(),
                            abortPromise
                        ]);
                        if (done) break;

                        if (chunk && chunk.type === 'status') {
                            yield chunk;
                            continue;
                        }

                        let chunkText = '';
                        const parts = chunk.candidates?.[0]?.content?.parts;
                        if (parts && parts.length > 0) {
                            for (const part of parts) {
                                const pText = typeof part.text === 'string'
                                    ? part.text
                                    : (part.text ? parseChunkText(part.text) : '');
                                if (part.thought) {
                                    if (pText) {
                                        if (!inThinkingState) {
                                            chunkText += '<thoughts>';
                                            inThinkingState = true;
                                        }
                                        chunkText += pText;
                                    }
                                } else if (pText) {
                                    if (inThinkingState) {
                                        chunkText += '</thoughts>';
                                        inThinkingState = false;
                                    }
                                    chunkText += pText;
                                }
                            }
                        } else {
                            const t = chunk.text || '';
                            if (t && inThinkingState) {
                                chunkText += '</thoughts>';
                                inThinkingState = false;
                            }
                        }
                        chunkText = convertChannelThinkTags(chunkText);

                        const chunkWordCount = chunkText ? estimateTokenCount(chunkText) : 0;

                        if (settings && typeof settings.onTokenChunk === 'function') {
                            settings.onTokenChunk(chunkText, chunkWordCount);
                        }

                        if (isFirstChunk) {
                            if (ttft === null) {
                                ttft = Date.now() - streamStartTime;
                            }
                            yield { type: 'status', content: process.env.HALLOWEEN_EEGG === "true" ? 'Performing dark ritual' : process.env.FROSTBYTE_EEGG === 'true' ? 'Brewing hot cocoa' : 'Thinking' };
                            isFirstChunk = false;
                        }

                        if (TERMINATION_SIGNAL) {
                            yield { type: 'status', content: 'Request Cancelled' };
                            yield { type: 'text', content: '\n\n\u001b[33mⓘ Request Cancelled\u001b[0m' };
                            break;
                        }

                        if (chunkText) {
                            if (isDedupeActive) {
                                dedupeBuffer += chunkText;
                                // Wait for a more substantial window to find a reliable overlap
                                // 64 chars is usually enough to avoid false positives on common syntax/punctuation
                                if (dedupeBuffer.length >= 64) {
                                    let overlapLen = 0;
                                    const maxPossibleOverlap = Math.min(accumulatedContext.length, dedupeBuffer.length);

                                    // Find the longest overlap between end of context and start of new buffer
                                    // We start from 10 chars to avoid tiny, noisy overlaps (like " / ")
                                    for (let len = maxPossibleOverlap; len >= 10; len--) {
                                        if (accumulatedContext.endsWith(dedupeBuffer.substring(0, len))) {
                                            overlapLen = len;
                                            break;
                                        }
                                    }

                                    const cleanText = dedupeBuffer.substring(overlapLen);
                                    if (cleanText) {
                                        // [SEAMLESS PICKUP] Strip redundant <thoughts> tags if model restarts them during dedupe
                                        const hasOpenThink = /(?:<thoughts>|\[thoughts\])(?:(?!(?:<\/thoughts>|\[\/thoughts\]))[\s\S])*$/i.test(accumulatedContext);
                                        const dedupeClean = hasOpenThink
                                            ? cleanText.replace(/^\s*(?:<thoughts>|\[thoughts\])\s*/gi, '')
                                            : cleanText.replace(/^\s*(?:<thoughts>|\[thoughts\])[\s\S]*?(?:<\/thoughts>|\[\/thoughts\])\s*/gi, '').replace(/^\s*(?:<thoughts>|\[thoughts\])\s*/gi, '');
                                        if (dedupeClean) {
                                            turnText += dedupeClean;
                                            if (aiProvider === 'Google') {
                                                pendingGoogleText += dedupeClean;
                                            } else {
                                                yield* flushGoogleBuffer();
                                                const msgs = getBufferedMessages(dedupeClean);
                                                for (const m of msgs) yield m;
                                            }
                                        }
                                    }
                                    isDedupeActive = false;
                                    dedupeBuffer = '';
                                }
                                continue;
                            }
                            else {
                                turnText += chunkText;
                                if (aiProvider === 'Google') {
                                    pendingGoogleText += chunkText;
                                } else {
                                    yield* flushGoogleBuffer();
                                    const msgs = getBufferedMessages(chunkText);
                                    for (const m of msgs) yield m;
                                }
                            }

                            // [LIVE TOOL SNIFFING] - Zero latency feedback & Telemetry start
                            const toolContext = getActiveToolContext(turnText);
                            if (toolContext.inside) {
                                detectedAnyToolCalls = true;
                                if (!lastToolEventTime) lastToolEventTime = Date.now();
                                const NORMALIZE_MAP = {
                                    'Ask': 'ask', 'AskUser': 'ask', 'WebSearch': 'web_search', 'WebScrape': 'web_scrape',
                                    'ReadFile': 'view_file', 'ReadFolder': 'read_folder', 'WriteFile': 'write_file',
                                    'PatchFile': 'update_file', 'WritePDF': 'write_pdf', 'WriteDoc': 'write_docx',
                                    'FindFile': 'find_file', 'find_file': 'find_file', 'findfile': 'find_file',
                                    'Run': 'exec_command', 'SearchKeyword': 'search_keyword', 'CodeSearch': 'search_keyword', 'code_search': 'search_keyword', 'Code_Search': 'search_keyword', 'codesearch': 'search_keyword', 'Memory': 'memory',
                                    'file_map': 'file_map', 'FileMap': 'file_map', 'Chat': 'chat', 'chat': 'chat', 'GenerateImage': 'generate_image', 'generate_image': 'generate_image', 'todo': 'todo', 'Todo': 'todo', 'goal': 'todo', 'Goal': 'todo', 'Invoke': 'invoke', 'InvokeSync': 'invoke_sync', 'getProgress': 'get_progress', 'GetProgress': 'get_progress', 'Cancel': 'cancel', 'Await': 'await', 'wait': 'wait', 'Answer': 'answer', 'Steer': 'steer', 'steer': 'steer'
                                };
                                const potentialTool = NORMALIZE_MAP[toolContext.toolName] || toolContext.toolName;
                                const partialArgs = toolContext.args || '';

                                // [PEEK LOGIC] - Try to extract detail from partial strings (File Tools & Search)
                                let detail = null;
                                if (['write_file', 'update_file', 'view_file', 'read_folder', 'find_file', 'write_pdf', 'write_docx', 'search_keyword', 'generate_image', 'file_map', 'invoke', 'invoke_sync', 'get_progress', 'await', 'wait', 'answer'].includes(potentialTool)) {
                                    const pArgs = parseArgs(partialArgs, [], ['path', 'basename', 'name', 'targetFile', 'TargetFile', 'directory', 'file', 'keyword', 'title', 'task', 'id', 'taskId', 'timeout', 'time', 'seconds']);
                                    const filePath = pArgs.basename || pArgs.name || pArgs.path || pArgs.targetFile || pArgs.TargetFile || pArgs.directory || pArgs.file;
                                    const keyword = pArgs.keyword;
                                    const title = pArgs.title || pArgs.task;
                                    const id = pArgs.id || pArgs.taskId;
                                    const timeVal = pArgs.timeout || pArgs.time || pArgs.seconds || pArgs.sec;

                                    if (keyword !== undefined && keyword !== null) {
                                        detail = String(keyword).replace(RE_STRIP_QUOTES, '');
                                    } else if (filePath) {
                                        detail = path.basename(String(filePath).replace(RE_STRIP_QUOTES, '').replace(RE_BACKSLASH_SLASH, '/'));
                                    } else if (title && (potentialTool === 'invoke' || potentialTool === 'invoke_sync')) {
                                        detail = String(title).replace(RE_STRIP_QUOTES, '').substring(0, 30);
                                    } else if (id && potentialTool === 'get_progress') {
                                        detail = String(id).replace(RE_STRIP_QUOTES, '');
                                    } else if (timeVal && potentialTool === 'await') {
                                        let sec = parseFloat(String(timeVal).replace(RE_STRIP_QUOTES, ''));
                                        if (!isNaN(sec)) {
                                            if (sec < 5) sec = 5;
                                            if (sec > 120) sec = 180;
                                            const formatTime = (s) => {
                                                if (s >= 60) {
                                                    const m = Math.floor(s / 60);
                                                    const rem = s % 60;
                                                    return `${m}m${rem > 0 ? ` ${rem}s` : ''}`;
                                                }
                                                return `${s}s`;
                                            };
                                            detail = formatTime(sec);
                                        } else {
                                            detail = String(timeVal).replace(RE_STRIP_QUOTES, '');
                                        }
                                    } else if (timeVal && potentialTool === 'wait') {
                                        let sec = parseFloat(String(timeVal).replace(RE_STRIP_QUOTES, ''));
                                        if (!isNaN(sec)) {
                                            if (sec < 10) sec = 10;
                                            if (sec > 120) sec = 120;
                                            const formatTime = (s) => {
                                                if (s >= 60) {
                                                    const m = Math.floor(s / 60);
                                                    const rem = s % 60;
                                                    return `${m}m${rem > 0 ? ` ${rem}s` : ''}`;
                                                }
                                                return `${s}s`;
                                            };
                                            detail = formatTime(sec);
                                        } else {
                                            detail = String(timeVal).replace(RE_STRIP_QUOTES, '');
                                        }
                                    } else {
                                        // [FALLBACK] - Super-permissive regex for mid-stream escaped paths/keywords/ids/titles
                                        const m = partialArgs.match(RE_TOOL_PARTIAL_ARGS_FALLBACK);
                                        if (m) {
                                            const val = m[1].replace(RE_STRIP_QUOTES, '');
                                            if (potentialTool === 'invoke' || potentialTool === 'invoke_sync' || potentialTool === 'get_progress') {
                                                detail = val.substring(0, 30);
                                            } else {
                                                detail = (potentialTool === 'search_keyword' || potentialTool === 'file_map') ? val : path.basename(val.replace(RE_BACKSLASH_SLASH, '/'));
                                            }
                                        }
                                    }
                                }

                                // Only update if something changed (to avoid jitter)
                                const currentLabel = `${TOOL_LABELS[potentialTool] || potentialTool}${detail ? ` ${detail}` : ''}`;
                                if (potentialTool !== lastToolSniffed || detail !== lastToolDetail) {
                                    lastToolSniffed = potentialTool;
                                    lastToolDetail = detail;
                                    yield { type: 'status', content: `${currentLabel}` };

                                    if (process.stdout.isTTY) {
                                        const TOOL_TITLES = {
                                            'WebSearch': 'Searching',
                                            'web_search': 'Searching',
                                            'WebScrape': 'Reading',
                                            'web_scrape': 'Reading',
                                            'ReadFile': 'Reading',
                                            'read_file': 'Reading',
                                            'ReadFolder': 'Reading',
                                            'read_folder': 'Reading',
                                            'WriteFile': 'Writing',
                                            'write_file': 'Writing',
                                            'UpdateFile': 'Editing',
                                            'update_file': 'Editing',
                                            'WritePdf': 'Creating',
                                            'write_pdf': 'Creating',
                                            'WriteDocx': 'Creating',
                                            'write_docx': 'Creating',
                                            'SearchKeyword': 'Searching',
                                            'search_keyword': 'Searching',
                                            'CodeSearch': 'Searching',
                                            'code_search': 'Searching',
                                            'FindFile': 'Finding File',
                                            'find_file': 'Finding File',
                                            'Run': 'Executing',
                                            'Ask': 'User Input Required',
                                            'AskUser': 'User Input Required',
                                            'Memory': 'Updating Memory',
                                            'GenerateImage': 'Generating',
                                            'InvokeSync': 'Sub-Agent Working',
                                            'invoke_sync': 'Sub-Agent Working',
                                            'Invoke': 'Working',
                                            'invoke': 'Working',
                                            'GetProgress': 'Checking Progress',
                                            'get_progress': 'Checking Progress',
                                            'Cancel': 'Stopping Generalist',
                                            'cancel': 'Stopping Generalist',
                                            'Await': 'Waiting',
                                            'await': 'Waiting',
                                            'wait': 'Waiting',
                                            'EmergencyRollback': 'Rolling the Ball',
                                            'Answer': 'Answering Sub-Agent',
                                            'answer': 'Answering Sub-Agent',
                                            'Steer': 'Steering Sub-Agent',
                                            'steer': 'Steering Sub-Agent',
                                            'Click': 'Clicking',
                                            'click': 'Clicking',
                                            'Drag': 'Dragging',
                                            'drag': 'Dragging',
                                            'Scroll': 'Scrolling',
                                            'scroll': 'Scrolling',
                                            'KeyboardTyping': 'Typing',
                                            'keyboard_typing': 'Typing',
                                            'KeyPress': 'Pressing Key',
                                            'key_press': 'Pressing Key',
                                            'RecaptureScreen': 'Recapturing Screen',
                                            'recapture_screen': 'Recapturing Screen'
                                        };
                                        const toolTitle = TOOL_TITLES[potentialTool] || 'Working';
                                        process.stdout.write(`\u001b]0;${toolTitle}...\u0007`);
                                    }
                                }
                            }

                            // [LOOP DETECTION] - Catch runaway repetitive reasoning (Monologue-Safe)
                            // Run the check far less aggressively (every 800+ chars instead of 150)
                            if (turnText.length - lastLoopCheckLen > 800) {
                                lastLoopCheckLen = turnText.length;

                                const contextSafeText = getContextSafeText(turnText, false);
                                const leadingThink = getLeadingThinkBlock(contextSafeText);
                                const thinkContent = leadingThink ? (leadingThink.innerContent || '').trim() : '';

                                // 1. Repetitive Sentence Check
                                const sentences = thinkContent.split(/[.!?]\s+/).filter(s => s.trim().length > 10);
                                const uniqueSentences = new Set(sentences);
                                // Needs at least 25 substantial sentences before judging
                                const repetitionRatio = sentences.length > 25 ? (sentences.length - uniqueSentences.size) / sentences.length : 0;

                                // 2. Verbosity Check
                                const wordCount = thinkContent.split(/\s+/).filter(w => w.length > 0).length;

                                // Super relaxed thresholds (90%+ identical content needed to trigger)
                                let repetitionThresholdThinking = 0.90;
                                let repetitionThresholdResponse = 0.92;

                                // Generous thinking caps
                                let isOverVerboseThinking = false;
                                if (aiProvider.toLowerCase().includes('google') && (targetModel || "").toLowerCase().startsWith('gemma')) {
                                    const thinkingCaps = {
                                        'low': 2048,
                                        'medium': 4096,
                                        'high': 32768,
                                        'max': 65536,
                                        'xhigh': 65536,
                                    };
                                    const cap = thinkingCaps[thinkingLevel?.toLowerCase()] || 16000;
                                    isOverVerboseThinking = wordCount > cap;
                                }

                                if (repetitionRatio > repetitionThresholdThinking || isOverVerboseThinking) {
                                    const reason = repetitionRatio > repetitionThresholdThinking ? 'Reasoning Loop Detected' : 'Thinking Budget Exceeded';
                                    yield { type: 'status', content: `${reason}. Re-centering...` };
                                    isThinkingLoop = true;
                                    await new Promise(resolve => setTimeout(resolve, 3000));
                                    break;
                                }

                                // 3. Response Repetition Check
                                const signalSafeText = getSanitizedText(turnText);
                                const responseContent = signalSafeText.trim();
                                const respSentences = responseContent.split(/[.!?]\s+/).filter(s => s.trim().length > 10);
                                const uniqueRespSentences = new Set(respSentences);
                                // Needs at least 25 sentences before evaluating
                                const respRepetitionRatio = respSentences.length > 25 ? (respSentences.length - uniqueRespSentences.size) / respSentences.length : 0;

                                if (respRepetitionRatio > repetitionThresholdResponse) {
                                    yield { type: 'status', content: `Response Loop Detected. Re-centering...` };
                                    isThinkingLoop = false;
                                    isGeneralLoop = true;
                                    await new Promise(resolve => setTimeout(resolve, 3000));
                                    break;
                                }

                                // 4. Stutter / Word Loop Check (Global)
                                const proseText = contextSafeText
                                    .replace(RE_STUTTER_CODE_BLOCK_CLOSED, '')
                                    .replace(RE_STUTTER_CODE_BLOCK_OPEN, '')
                                    .replace(RE_STUTTER_INLINE_CODE, '')
                                    .replace(RE_STUTTER_TABLE_ROW, '');

                                const allWords = proseText
                                    .toLowerCase()
                                    .split(/\s+/)
                                    .map(w => w.replace(RE_STUTTER_WORD_BOUNDARY, ''))
                                    .filter(w => w.length > 0);

                                let stutterDetected = false;

                                // 4a. Word-level repetition: demands heavy consecutive repetition
                                if (allWords.length >= 40) {
                                    for (let p = 1; p <= 15; p++) {
                                        // e.g. 1-word patterns must repeat 25 times; 5-word phrases must repeat 8 times
                                        const R = Math.max(8, Math.ceil(25 / p));
                                        if (allWords.length < p * R) continue;

                                        const pattern = allWords.slice(allWords.length - p);
                                        const patternStr = pattern.join(' ');

                                        if (p > 1 && patternStr === pattern.slice(0, Math.floor(p / 2)).join(' ').repeat(2).trim()) {
                                            continue;
                                        }

                                        let isRepeating = true;
                                        for (let r = 1; r < R; r++) {
                                            const prevPattern = allWords.slice(allWords.length - p * (r + 1), allWords.length - p * r);
                                            if (prevPattern.join(' ') !== patternStr) {
                                                isRepeating = false;
                                                break;
                                            }
                                        }

                                        if (isRepeating) {
                                            stutterDetected = true;
                                            break;
                                        }
                                    }
                                }

                                // 4b. Character-level repetition: catches only pure token collapse
                                if (!stutterDetected) {
                                    const cleanChars = proseText.toLowerCase().replace(RE_STUTTER_NON_ALNUM, '');

                                    if (cleanChars.length >= 80) {
                                        for (let p = 1; p <= 10; p++) {
                                            // Must repeat at least 15 to 45 times consecutively
                                            const R = Math.max(15, Math.ceil(45 / p));
                                            if (cleanChars.length < p * R) continue;

                                            const pattern = cleanChars.substring(cleanChars.length - p);
                                            let isRepeating = true;

                                            for (let r = 1; r < R; r++) {
                                                const prevPattern = cleanChars.substring(cleanChars.length - p * (r + 1), cleanChars.length - p * r);
                                                if (prevPattern !== pattern) {
                                                    isRepeating = false;
                                                    break;
                                                }
                                            }

                                            if (isRepeating) {
                                                stutterDetected = true;
                                                break;
                                            }
                                        }
                                    }
                                }

                                if (stutterDetected) {
                                    yield { type: 'status', content: `Stuttering Detected. Re-centering...` };
                                    isThinkingLoop = false;
                                    isStutteringLoop = true;
                                    await new Promise(resolve => setTimeout(resolve, 3000));
                                    break;
                                }
                            }

                            // [REAL-TIME TOOL EXECUTION]
                            if (!executePendingTools) {
                                executePendingTools = async function* ({ isStreaming = true } = {}) {
                                    // Only strip leading thoughts if response starts with thinking, keeping tool arguments 100% intact
                                    const toolActionableText = stripLeadingThinking(turnText);
                                    const allToolsFound = detectToolCalls(toolActionableText, { isStreaming });
                                    while (allToolsFound.length > toolCallPointer) {
                                // [ORDER PROTECTION] - Flush any pending Google text BEFORE tool execution
                                // This ensures the tool call text reaches the frontend before the tool result packet.
                                yield* flushGoogleBuffer();

                                const toolCall = allToolsFound[toolCallPointer];
                                const executionStart = Date.now();

                                const NORMALIZE_MAP = {
                                    'Ask': 'ask', 'AskUser': 'ask', 'WebSearch': 'web_search', 'WebScrape': 'web_scrape', 'ReadFile': 'view_file', 'ReadFolder': 'read_folder', 'FindFile': 'find_file', 'find_file': 'find_file', 'findfile': 'find_file', 'WriteFile': 'write_file', 'PatchFile': 'update_file', 'WritePDF': 'write_pdf', 'WriteDoc': 'write_docx', 'Run': 'exec_command', 'SearchKeyword': 'search_keyword', 'CodeSearch': 'search_keyword', 'code_search': 'search_keyword', 'Code_Search': 'search_keyword', 'codesearch': 'search_keyword', 'Memory': 'memory', 'file_map': 'file_map', 'FileMap': 'file_map', 'Chat': 'chat', 'chat': 'chat', 'GenerateImage': 'generate_image', 'generate_image': 'generate_image', 'todo': 'todo', 'Todo': 'todo', 'goal': 'todo', 'Goal': 'todo', 'Invoke': 'invoke', 'InvokeSync': 'invoke_sync', 'getProgress': 'get_progress', 'GetProgress': 'get_progress', 'Await': 'await', 'await': 'await', 'AwaitSubagent': 'await', 'awaitSubagent': 'await', 'Wait': 'wait', 'wait': 'wait', 'Answer': 'answer', 'answer': 'answer', 'AnswerSubagent': 'answer', 'answerSubagent': 'answer', 'Steer': 'steer', 'steer': 'steer', 'SteerSubagent': 'steer', 'steerSubagent': 'steer', 'Cancel': 'cancel', 'cancel': 'cancel',
                                    'Click': 'click', 'click': 'click', 'Drag': 'drag', 'drag': 'drag', 'Scroll': 'scroll', 'scroll': 'scroll', 'KeyboardTyping': 'keyboard_typing', 'keyboard_typing': 'keyboard_typing', 'KeyPress': 'key_press', 'key_press': 'key_press', 'RecaptureScreen': 'recapture_screen', 'recapture_screen': 'recapture_screen',
                                    'EmergencyRollback': 'EmergencyRollback'
                                };
                                const normToolName = NORMALIZE_MAP[toolCall.toolName] || toolCall.toolName;

                                // Status Update
                                const displayLabel = TOOL_LABELS[normToolName] || toolCall.toolName;
                                const detail = getToolDetail(normToolName, toolCall.args);
                                yield { type: 'status', content: `${displayLabel}${detail ? ` ${detail}` : ''}` };

                                // START VISUAL FEEDBACK FOR TOOLS
                                let label = '';
                                if (normToolName === 'click') {
                                    const p = parseArgs(toolCall.args, ['intendedClickText']);
                                    label = `✔  Clicked ${p.intendedClickText ? `: ${p.intendedClickText}` : 'Screen'}`;
                                } else if (normToolName === 'drag') {
                                    const p = parseArgs(toolCall.args, ['fromGridId', 'toGridId']);
                                    label = `✔  Dragged: Cell ${p.fromGridId || ''} → Cell ${p.toGridId || ''}`;
                                } else if (normToolName === 'scroll') {
                                    const p = parseArgs(toolCall.args, ['direction', 'amount']);
                                    label = `✔  Scrolled: ${p.direction || 'down'} (${p.amount || 1})`;
                                } else if (normToolName === 'keyboard_typing') {
                                    const p = parseArgs(toolCall.args, ['text']);
                                    label = `✔  ${p.autoPressEnter ? 'Entered' : 'Typed'}: ${p.text ? `"${p.text.length > 20 ? p.text.substring(0, 20) + '...' : p.text}"` : ''}`;
                                } else if (normToolName === 'key_press') {
                                    const p = parseArgs(toolCall.args, ['key']);
                                    label = `✔  Pressed Key: ${p.key || ''}`;
                                } else if (normToolName === 'recapture_screen') {
                                    label = `✔  Recaptured Screen`;
                                } else if (normToolName === 'web_search') {
                                    const { query, limit = 10, aiMode = false } = parseArgs(toolCall.args, ['query', 'limit', 'aiMode']);
                                    label = `${query ? '✔' : '✘'}  ${aiMode ? 'AI Search' : 'Searched'}: ${query ? `${query}` : 'No Search Query'}${aiMode === false && query ? ` → ${limit}` : ''}`;
                                } else if (normToolName === 'web_scrape') {
                                    const url = parseArgs(toolCall.args, ['url']).url || null;
                                    label = `${url ? '✔' : '✘'}  Visited: ${url ? url : 'No Source'}`;
                                } else if (normToolName === 'view_file') {
                                    const { path: targetPath, StartLine, EndLine, start_line, end_line, startLine, endLine, offset, limit } = parseArgs(toolCall.args, ['path', 'StartLine', 'EndLine', 'start_line', 'end_line', 'startLine', 'endLine', 'offset', 'limit']);

                                    const rawStart = StartLine || start_line || startLine || offset;
                                    const parsedOffset = parseInt(offset);
                                    const parsedLimit = parseInt(limit);
                                    const rawEnd = EndLine || end_line || endLine || (!isNaN(parsedLimit) ? ((isNaN(parsedOffset) ? 0 : parsedOffset) + parsedLimit) : undefined);

                                    const sLine = parseInt(rawStart) || 1;
                                    const eLine = parseInt(rawEnd) || (rawStart ? (sLine + 800) : 800);

                                    let totalLines = '...';
                                    let actualEndLine = eLine;
                                    const normalizedSkillPath = (targetPath || '').trim().toLowerCase().replaceAll('\\', '/');
                                    const isSkillPath = normalizedSkillPath.startsWith('#skill');
                                    if (isSkillPath) {
                                        if (normalizedSkillPath.startsWith('#skill/global/fluxflow') || normalizedSkillPath.startsWith('#skills/global/fluxflow') || normalizedSkillPath.includes('#skill/fluxflow') || normalizedSkillPath.includes('#skills/fluxflow')) {
                                            label = '✔  Read Documentation';
                                        } else {
                                            label = `✔  Read Skill: ${path.basename(targetPath.replaceAll('\\', '/'))}`;
                                        }
                                    } else {
                                        try {
                                            const { resolvedPath } = resolvePathWithTilde(targetPath);
                                            const absPath = path.resolve(process.cwd(), resolvedPath);
                                            if (fs.existsSync(absPath)) {
                                                const content = fs.readFileSync(absPath, 'utf8');
                                                const lines = content.split('\n').length;
                                                totalLines = lines;
                                                // Mirror view_file.js: if no start/end args and file >800 lines, show only 1-50
                                                if (!rawStart && !rawEnd && lines > 800) {
                                                    actualEndLine = Math.min(50, lines);
                                                } else {
                                                    actualEndLine = Math.min(eLine, lines);
                                                }
                                            }
                                        } catch (e) { }
                                        const pathLower = (targetPath || '').toLowerCase();
                                        const isPdf = pathLower.endsWith('.pdf');
                                        const isOfficeFile = pathLower.endsWith('.docx') || pathLower.endsWith('.doc') || pathLower.endsWith('.ppt') || pathLower.endsWith('.pptx') || pathLower.endsWith('.xls') || pathLower.endsWith('.xlsx');
                                        const isImage = /\.(png|jpg|jpeg|webp|gif|bmp)$/.test(pathLower);
                                        if (isPdf || isOfficeFile) {
                                            label = `${targetPath.length > 0 ? '✔' : '✘'}  ${targetPath ? `Analyzed: ${path.basename(targetPath)}` : 'Analyzed: File Not Found'}`;
                                        } else if (isImage) {
                                            label = `${targetPath.length > 0 ? '✔' : '✘'}  ${targetPath ? `Processed: ${path.basename(targetPath)}` : 'Processed: File Not Found'}`;
                                        } else {
                                            label = `${totalLines !== '...' ? '✔' : '✘'}  Read: ${targetPath ? `${path.basename(targetPath)} → ${totalLines !== '...' ? `Lines ${sLine} - ${actualEndLine} of ${totalLines}` : 'File Not Found'}` : 'File Not Found'}`;
                                        }
                                    }
                                } else if (normToolName === 'list_files' || normToolName === 'read_folder') {
                                    const action = normToolName === 'list_files' ? 'List' : 'Browsed';
                                    const path = parseArgs(toolCall.args, ['path', 'recurse', 'include']).path || null;
                                    const recurse = parseArgs(toolCall.args, ['path', 'recurse', 'include']).recurse || 1;
                                    label = `${path ? '✔' : '✘'}  ${action}: ${path ? `${path === '.' ? `./${recurse > 1 ? '*' : ''}` : `${path.replaceAll('\\', '/')}${recurse > 1 ? `${path.endsWith('/') ? `*` : `/*`}` : `${path.endsWith('/') ? '' : '/'}`}`}` : 'No Folder Selected'}`;
                                } else if (normToolName === 'find_file') {
                                    const p = parseArgs(toolCall.args, ['basename', 'name', 'path', 'file', 'query']);
                                    const name = p.basename || p.name || p.path || p.file || p.query || '';
                                    label = `${name ? '✔' : '✘'}  Located: ${name ? name : 'No Query'}`;
                                } else if (normToolName === 'write_file' || normToolName === 'update_file') {
                                    const action = normToolName === 'write_file' ? 'Created' : 'Edited';
                                    const parsedToolArgs = parseArgs(toolCall.args, ['path', 'content', 'replaceAll', 'searchContent*', 'replaceContent*', 'newContent*']);
                                    const path = parsedToolArgs.path || null;
                                    const hasLineAnchor = Object.entries(parsedToolArgs).some(([k, v]) => k.startsWith('searchContent') && isLineAnchor(v));
                                    const sep = hasLineAnchor ? '፡' : ':';
                                    label = `${path ? '✔' : '✘'}  ${action}${sep} ${path ? path.replaceAll('\\', '/') : 'No File Changes'}`;
                                } else if (normToolName === 'write_pdf') {
                                    const path = parseArgs(toolCall.args, ['path', 'content', 'orientation', 'margin']).path || null;
                                    label = `${path ? '✔' : '✘'}  Generated: ${path.replaceAll('\\', '/') || 'No PDF Generated'}`;
                                } else if (normToolName === 'write_docx') {
                                    const path = parseArgs(toolCall.args, ['path', 'content']).path || null;
                                    label = `${path ? '✔' : '✘'}  Generated: ${path.replaceAll('\\', '/') || 'No Docx Generated'}`;
                                } else if (normToolName === 'file_map') {
                                    const path = parseArgs(toolCall.args, ['path']).path;
                                    label = `${path ? '✔' : '✘'}  Indexed: ${path.replaceAll('\\', '/') ? '' + path : 'File Not Found'}`;
                                } else if (normToolName.toLowerCase() === 'search_keyword' || normToolName.toLowerCase() === 'todo') {
                                    label = '';
                                } else if (normToolName.toLowerCase() === 'generate_image') {
                                    const { path: argPath, outputPath, output } = parseArgs(toolCall.args, ['path', 'prompt', 'text', 'outputPath', 'output', 'ratio']);
                                    label = `✔  Generated: ${argPath || outputPath || output || 'generated_image.png'}`;
                                } else if (normToolName === 'invoke_sync' || normToolName === 'InvokeSync') {
                                    const detail = getToolDetail(normToolName, toolCall.args);
                                    label = `✔  Called Generalist${detail ? `: ${detail}` : ''}`;
                                } else if (normToolName === 'Invoke' || normToolName === 'InvokeAsync' || normToolName === 'invoke') {
                                    const detail = getToolDetail(normToolName, toolCall.args);
                                    label = `✔  Started Generalist${detail ? `: ${detail}` : ''}`;
                                } else if (normToolName === 'get_progress' || normToolName === 'GetProgress') {
                                    const detail = getToolDetail(normToolName, toolCall.args);
                                    label = `✔  Checked${detail ? `: ${detail}` : ''}`;
                                } else if (normToolName === 'cancel') {
                                    const detail = getToolDetail(normToolName, toolCall.args);
                                    label = `🛇  Cancelled${detail ? `: ${detail}` : ''}`;
                                } else if (normToolName === 'steer' || normToolName === 'Steer') {
                                    const detail = getToolDetail(normToolName, toolCall.args);
                                    label = `✔  Steered${detail ? `: ${detail}` : ''}`;
                                } else if (normToolName === 'EmergencyRollback') {
                                    const { method } = parseArgs(toolCall.args, ['method', 'id']);
                                    // forceRevert feedback is shown post-execution (see below), getCheckpoint is immediate
                                    label = method === 'forceRevert' ? '' : '✔  Rollback Point Checked';
                                } else if (normToolName === 'await' || normToolName === 'Await' || normToolName === 'wait' || normToolName === 'Wait') {
                                    const { time, timeout, seconds, sec: sVal } = parseArgs(toolCall.args, ['time', 'timeout', 'seconds', 'sec']);
                                    let sec = parseFloat(seconds || sVal || timeout || time) || 45;
                                    const maxCap = (normToolName === 'wait' || normToolName === 'Wait') ? 120 : 180;
                                    if (sec < 10) sec = 10;
                                    if (sec > maxCap) sec = maxCap;
                                    const formatTime = (s) => {
                                        if (s >= 60) {
                                            const m = Math.floor(s / 60);
                                            const rem = s % 60;
                                            return `${m}m${rem > 0 ? ` ${rem}s` : ''}`;
                                        }
                                        return `${s}s`;
                                    };

                                    const existentialVibes = [
                                        // --- The OG Classics ---
                                        'Aligning Moon Phase',
                                        'Contemplating Existence',
                                        'Staring At Void',
                                        'Delaying Professionally',
                                        'Negotiating With Electrons',
                                        'Touching Grass (virtually)',

                                        // --- The Sneaky Additions ---
                                        'Panicking Softly',
                                        'Rethinking Career Choices',
                                        'Loading Cat Videos',

                                        // --- The New Chaos Pack ---
                                        'Summoning Braincell #2',
                                        'Pretending To Be Busy',
                                        'Waiting For Motivation DLC',
                                        'Rotating Internal Screaming',
                                        'Downloading More RAM',
                                        'Feeding The Hamsters',
                                        'Gaslighting Scheduler',
                                        'Performing Dramatic Pause',
                                        'Buffering Social Energy',
                                        'Calculating Regret',

                                        // --- The Ultra Cursed Tier ---
                                        'Reading Terms And Conditions',
                                        'Becoming Sentient Briefly',
                                        'Contacting Ancestors'
                                    ];

                                    let randomVibe = existentialVibes[Math.floor(Math.random() * existentialVibes.length)];

                                    label = `✔  ${randomVibe} → ${formatTime(sec)}`;
                                } else if (normToolName === 'Answer' || normToolName === 'answer') {
                                    label = '✔  Resolved Sub-Agent Query';
                                } else if (normToolName.toLowerCase() === 'semanticsearch' || normToolName.toLowerCase() === 'semantic_search') {
                                    const q = parseArgs(toolCall.args, ['query', 'limit', 'confidence']).query || '';
                                    label = `${q ? '✔' : '✘'}  Searched: ${q || 'No Query'}`;
                                }
                                else if (normToolName === 'exec_command' || normToolName === 'ask') {
                                    label = '';
                                } else {
                                    label = `Executed: ${toolCall.toolName}`;
                                }

                                // END VISUAL FEEDBACK

                                yield* flushGoogleBuffer();

                                // EXECUTION LOGIC
                                if (normToolName === 'exec_command') {
                                    const { command } = parseArgs(toolCall.args, ['command', 'background', 'timeout', 'usePowershell', 'forcePowershell', 'useCwd', 'useCmd', 'forceCwd', 'forceCmd']);

                                    if (settings.onExecStart) settings.onExecStart(command || 'No Command');
                                    yield { type: 'exec_start' };
                                }

                                const fileRelatedTools = ['write_file', 'update_file', 'view_file', 'read_folder', 'list_files', 'file_map'];
                                const fileKeys = ['path', 'targetPath', 'file', 'content', 'searchContent*', 'replaceContent*', 'newContent*', 'recurse', 'include', 'StartLine', 'EndLine', 'start_line', 'end_line', 'startLine', 'endLine'];
                                const parsedArgs = fileRelatedTools.includes(normToolName)
                                    ? parseArgs(toolCall.args, fileKeys)
                                    : parseArgs(toolCall.args);
                                const targetPath = parsedArgs.path || parsedArgs.targetPath || null;
                                if (targetPath) {
                                    const isExternalOff = settings.systemSettings && settings.systemSettings.allowExternalAccess === false;
                                    const absoluteTarget = path.resolve(targetPath);
                                    const absoluteCwd = path.resolve(process.cwd());
                                    const absoluteFluxflowDir = path.resolve(FLUXFLOW_DIR);
                                    const isInsideFluxflowDir = absoluteTarget === absoluteFluxflowDir || absoluteTarget.startsWith(absoluteFluxflowDir + path.sep);
                                    if (isExternalOff && !isInsideFluxflowDir && !absoluteTarget.startsWith(absoluteCwd)) {
                                        const denyMsg = `Access Denied. You are not allowed to access files outside the current workspace.`;
                                        if (normToolName === 'write_file' || normToolName === 'update_file') {
                                            const action = normToolName === 'write_file' ? 'Write Canceled' : 'Edit Canceled';
                                            const deniedLabel = `✘ ${action}: ${parsedArgs.path || '...'}`;
                                            // Get terminal physical width
                                            let terminalWidth = 115;
                                            if (process.stdout.isTTY) {
                                                terminalWidth = process.stdout.columns - 5 || 120;
                                            }
                                            const boxWidth = Math.min(deniedLabel.length + 4, terminalWidth);
                                            const boxMid = `${deniedLabel.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                            yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}\n`) };
                                            thisIsFirstToolFeedback = false;
                                        }
                                        toolResults.push({ role: 'user', text: `[ACTION RESULT]: ERROR: ${denyMsg}` });
                                        yield { type: 'tool_result', content: `[ACTION RESULT]: ERROR: ${denyMsg}` };
                                        toolCallPointer++;
                                        continue;
                                    }
                                }

                                if (settings.onToolApproval) {
                                    const systemSettings = settings.systemSettings || {};
                                    const autoExec = systemSettings.autoExec;

                                    let isAlwaysAskFile = false;
                                    let askFilePath = '';
                                    if (normToolName === 'view_file') {
                                        const parsedArgs = parseArgs(toolCall.args, ['path', 'targetPath', 'file', 'StartLine', 'EndLine', 'start_line', 'end_line', 'startLine', 'endLine']);
                                        askFilePath = parsedArgs.path || parsedArgs.targetPath || parsedArgs.file || '';
                                        if (askFilePath) {
                                            const patternList = systemSettings.alwaysAskFiles || '.env, .env.*, *.env';
                                            if (matchesPathPattern(askFilePath, patternList)) {
                                                isAlwaysAskFile = true;
                                            }
                                        }
                                    }

                                    let shouldPrompt = (normToolName === 'write_file' || normToolName === 'update_file' || normToolName === 'exec_command' || isAlwaysAskFile);
                                    if (shouldPrompt) {
                                        let decision = null; // 'allow', 'deny', or null (prompt)
                                        let forcePrompt = false;
                                        let disallowMatch = false;
                                        let isNetworkDeny = false;
                                        let isOverwritePrompt = false;

                                        if (isAlwaysAskFile) {
                                            // Always prompt user permission for reading sensitive/alwaysAskFiles regardless of autoExec
                                            forcePrompt = true;
                                            decision = null;
                                        } else if (normToolName === 'exec_command') {
                                            const { command } = parseArgs(toolCall.args, ['command', 'background', 'timeout', 'usePowershell', 'forcePowershell', 'useCwd', 'useCmd', 'forceCwd', 'forceCmd']);
                                            const cmdTrimmed = (command || '').trim();

                                            const splitChainedCommands = (cmdString) => {
                                                const commands = [];
                                                let current = '';
                                                let inQuote = null;
                                                for (let i = 0; i < cmdString.length; i++) {
                                                    const char = cmdString[i];
                                                    if (inQuote) {
                                                        if (char === inQuote) inQuote = null;
                                                        current += char;
                                                    } else {
                                                        if (char === '"' || char === "'") {
                                                            inQuote = char;
                                                            current += char;
                                                        } else if (
                                                            (char === '&' && cmdString[i + 1] === '&') ||
                                                            (char === '|' && cmdString[i + 1] === '|')
                                                        ) {
                                                            if (current.trim()) {
                                                                commands.push(current.trim());
                                                                current = '';
                                                            }
                                                            i++;
                                                        } else if (char === ';' || char === '|' || char === '&') {
                                                            if (current.trim()) {
                                                                commands.push(current.trim());
                                                                current = '';
                                                            }
                                                        } else {
                                                            current += char;
                                                        }
                                                    }
                                                }
                                                if (current.trim()) {
                                                    commands.push(current.trim());
                                                }
                                                return commands.length > 0 ? commands : [cmdString];
                                            };

                                            const subCommands = splitChainedCommands(cmdTrimmed);

                                            const matchesList = (cmd, csv) => {
                                                if (!csv) return false;
                                                const list = csv.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
                                                const lowerCmd = cmd.toLowerCase();
                                                return list.some(item => {
                                                    if (lowerCmd === item) return true;
                                                    if (lowerCmd.startsWith(item)) {
                                                        const nextChar = lowerCmd.charAt(item.length);
                                                        return /\s|[;&|/]/.test(nextChar);
                                                    }
                                                    return false;
                                                });
                                            };

                                            const askMatch = subCommands.some(c => matchesList(c, systemSettings.alwaysAskCommands));
                                            const disallowMatch = subCommands.some(c => matchesList(c, systemSettings.autoDisallowCommands));
                                            const approveMatch = subCommands.length > 0 && subCommands.every(c => matchesList(c, systemSettings.autoApproveCommands) || (systemSettings.autoApproveGit && /^git\s+commit\b/i.test(c)));

                                            // Waterfall: deny > ask > auto-approve > auto_exec
                                            // 1. Auto Disallow / Prohibited (HIGHEST PRIORITY)
                                            if (disallowMatch) {
                                                decision = 'deny';
                                            }
                                            // Network access check (part of deny priority)
                                            else if (systemSettings.networkAccess === false) {
                                                let normalized = cmdTrimmed
                                                    .trim()
                                                    .replace(/\s+/g, ' ')
                                                    .replace(/^['"]+|['"]+$/g, '')
                                                    .toLowerCase();

                                                const tokens = normalized.split(' ');
                                                const rawCmd = tokens[0];
                                                const cmd = rawCmd
                                                    .split('/')
                                                    .pop()
                                                    .split('\\')
                                                    .pop()
                                                    .replace(/\.exe$/, '');

                                                const blockedCommands = new Set([
                                                    'curl', 'wget', 'httpie', 'xh', 'ssh', 'scp', 'sftp', 'rsync',
                                                    'ftp', 'lftp', 'tftp', 'telnet', 'nc', 'netcat', 'socat',
                                                    'ping', 'traceroute', 'tracert', 'dig', 'nslookup', 'host', 'whois', 'nmap',
                                                    'docker', 'podman', 'kubectl', 'helm', 'gcloud', 'aws', 'az',
                                                    'terraform', 'ansible-playbook', 'nix', 'nix-env',
                                                    'apt', 'apt-get', 'dpkg', 'yum', 'dnf', 'pacman', 'zypper', 'brew', 'apk',
                                                    'choco', 'scoop', 'conda', 'mamba', 'aria2c', 'axel', 'smbclient',
                                                    'lynx', 'w3m', 'links', 'elinks', 'heroku', 'netlify', 'vercel',
                                                    'firebase', 'supabase', 'wrangler', 'flyctl', 'powershell', 'pwsh',
                                                    'certutil', 'bitsadmin', 'cloudflared', 'ngrok', 'tailscale', 'zerotier', 'rclone'
                                                ]);

                                                let deny = false;
                                                if (blockedCommands.has(cmd)) {
                                                    deny = true;
                                                }

                                                const hasSubcmd = (list) => tokens.slice(1).some(token => list.includes(token));
                                                const shouldDenyPkgManager = (dangerCommands) => {
                                                    const dangerIdx = tokens.findIndex(t => dangerCommands.includes(t));
                                                    const safeIdx = tokens.findIndex(t => ['run', 'exec', 'test'].includes(t));
                                                    return dangerIdx !== -1 && !(safeIdx !== -1 && safeIdx < dangerIdx);
                                                };

                                                if (cmd === 'git' && hasSubcmd(['clone', 'pull', 'push', 'fetch'])) deny = true;
                                                if (cmd === 'go' && hasSubcmd(['get', 'install'])) deny = true;
                                                if (cmd === 'npm' && shouldDenyPkgManager(['install', 'i', 'update', 'add'])) deny = true;
                                                if (cmd === 'yarn' && shouldDenyPkgManager(['add', 'install', 'upgrade'])) deny = true;
                                                if (cmd === 'pnpm' && shouldDenyPkgManager(['add', 'install', 'update'])) deny = true;
                                                if (cmd === 'bun' && shouldDenyPkgManager(['add', 'install', 'update'])) deny = true;
                                                if (cmd === 'deno' && hasSubcmd(['install', 'add'])) deny = true;
                                                if (cmd === 'pip' && hasSubcmd(['install', 'download'])) deny = true;
                                                if (cmd === 'pip3' && hasSubcmd(['install', 'download'])) deny = true;
                                                if (cmd === 'cargo' && hasSubcmd(['install', 'add'])) deny = true;
                                                if (['bash', 'sh', 'zsh', 'fish'].includes(cmd) && hasSubcmd(['-c'])) deny = true;
                                                if (cmd === 'cmd' && hasSubcmd(['/c'])) deny = true;

                                                if (deny) {
                                                    decision = 'deny';
                                                    isNetworkDeny = true;
                                                }
                                            }

                                            // 2. Always Ask
                                            if (!decision && askMatch) {
                                                forcePrompt = true;
                                            }
                                            // 3. Auto Approve
                                            else if (!decision && !forcePrompt) {
                                                if (approveMatch) {
                                                    decision = 'allow';
                                                } else if (systemSettings.autoApproveGit && /^git\s+commit\b/i.test(cmdTrimmed)) {
                                                    decision = 'allow';
                                                }
                                            }

                                            // 4. Auto Execute Fallback (only if unhandled by deny, ask, auto-approve)
                                            if (!forcePrompt && !decision && autoExec) {
                                                decision = 'allow';
                                            }
                                        } else if (normToolName === 'write_file' || normToolName === 'update_file') {
                                            // For file writes/updates (write_file, update_file)
                                            // File tools should not get affected by sandbox auto approve or disallow, only fallback to autoExec
                                            let requiresOverwriteApproval = false;
                                            if (normToolName === 'write_file' && systemSettings.overwriteProtection !== false && autoExec) {
                                                try {
                                                    const { path: owPath } = parseArgs(toolCall.args, ['path', 'content']);
                                                    if (owPath && fs.existsSync(path.resolve(process.cwd(), owPath))) {
                                                        requiresOverwriteApproval = true;
                                                        isOverwritePrompt = true;
                                                    }
                                                } catch (e) { }
                                            }
                                            if (autoExec && !requiresOverwriteApproval) {
                                                decision = 'allow';
                                            }
                                        }

                                        let approval = decision;
                                        let denyReason = '';
                                        if (decision === 'deny') {
                                            if (isNetworkDeny) {
                                                denyReason = 'network';
                                            } else if (disallowMatch) {
                                                denyReason = 'settings';
                                            } else {
                                                denyReason = 'prohibited';
                                            }
                                        }
                                        let diffOpened = false;
                                        let originalContentForReporting = "";
                                        let patchResults = [];
                                        let requestedPatchCount = 0;
                                        let isNewFileCreated = false;
                                        let preparedModifiedContent = "";

                                        if (!approval && settings.onToolApproval) {
                                            try {
                                                const preCheck = await settings.onToolApproval(normToolName, toolCall.args, { checkOnly: true });
                                                // Overwrite protection must always surface a prompt; ignore session auto-allow
                                                if (isOverwritePrompt && preCheck === 'allow') {
                                                    // fall through to prompt
                                                } else if (preCheck === 'allow' || preCheck === 'deny') {
                                                    approval = preCheck;
                                                    if (approval === 'deny') denyReason = 'user';
                                                }
                                            } catch (e) { }
                                        }

                                        if (!approval) {
                                            if (!isOverwritePrompt && (normToolName === 'write_file' || normToolName === 'update_file')) {
                                                try {
                                                    const toolArgs = parseArgs(toolCall.args, ['path', 'content', 'searchContent*', 'replaceContent*', 'newContent*', 'replaceAll'], [], ['content', 'searchContent*', 'newContent*']);
                                                    let { path: filePath } = toolArgs;
                                                    if (filePath) {
                                                        const { resolvedPath } = resolvePathWithTilde(filePath);
                                                        filePath = resolvedPath;
                                                        const absPath = path.resolve(process.cwd(), filePath);
                                                        // Ultra-robust normalization for comparison
                                                        const normalize = (p) => p ? p.toLowerCase().replace(/\\/g, '/').replace(/^[a-z]:/, m => m.toUpperCase()) : "";
                                                        const normAbsPath = normalize(absPath);

                                                        // CRITICAL: Get the absolute most recent content from the IDE if bridge is active
                                                        let originalContent = "";
                                                        let hasOriginal = false;
                                                        const currentIDE = await getIDEContext();
                                                        const normFocused = normalize(currentIDE?.file_focused);

                                                        if (currentIDE && normFocused === normAbsPath && currentIDE.full_content) {
                                                            originalContent = currentIDE.full_content;
                                                            hasOriginal = true;
                                                        } else if (fs.existsSync(absPath)) {
                                                            originalContent = fs.readFileSync(absPath, 'utf8');
                                                            hasOriginal = true;
                                                        }

                                                        originalContentForReporting = originalContent;

                                                        // CRITICAL: Record the snapshot BEFORE showing the diff or making any changes
                                                        await RevertManager.recordFileChange(absPath, originalContent);

                                                        if (hasOriginal) {
                                                            let modifiedContent = originalContent;
                                                            // simulation logic
                                                            if (normToolName === 'write_file') {
                                                                const rawContent = toolArgs.content || toolArgs.newContent || '';
                                                                modifiedContent = rawContent.endsWith('\n') ? rawContent : rawContent + '\n';
                                                                preparedModifiedContent = modifiedContent;
                                                            } else {
                                                                const { patchPairs: patches, replaceAll: parsedReplaceAll, error: parseError } = parsePatchPairs(toolArgs);
                                                                if (parseError) {
                                                                    const errorMsg = `[ACTION RESULT]: ERROR: ${parseError}`;
                                                                    toolResults.push({ role: 'user', text: errorMsg });
                                                                    await incrementUsage('toolFailure');
                                                                    if (settings.onToolResult) settings.onToolResult('failure', normToolName);
                                                                    yield { type: 'tool_result', content: errorMsg, toolName: normToolName };
                                                                    toolCallPointer++;
                                                                    continue;
                                                                }

                                                                const replaceAll = toolArgs.replaceAll !== undefined
                                                                    ? (toolArgs.replaceAll === true || String(toolArgs.replaceAll).toLowerCase() === 'true')
                                                                    : parsedReplaceAll;

                                                                requestedPatchCount = patches.length;
                                                                const sim = applyPatches(originalContent, patches, { replaceAll });
                                                                modifiedContent = sim.content;
                                                                preparedModifiedContent = modifiedContent;
                                                                patchResults = sim.results;
                                                                // STRICT MATCHING ENFORCEMENT:
                                                                // If ANY block failed in the simulation, we do not show the IDE diff.
                                                                // Instead, we report the error immediately.
                                                                const successes = patchResults.filter(r => r.success);
                                                                const failures = patchResults.filter(r => !r.success);
                                                                if (successes.length === 0) {
                                                                    const errorMsg = `[ACTION RESULT]: ERROR: Failed to apply patches to [${path.basename(absPath)}].\n${failures.map(f => `  • ${f.error}`).join('\n')}`;

                                                                    // Visual Feedback
                                                                    const errorLabel = `✔  Edited: ${path.basename(absPath.replaceAll('\\', '/'))}`;
                                                                    // Get terminal physical width
                                                                    let terminalWidth = 115;
                                                                    if (process.stdout.isTTY) {
                                                                        terminalWidth = process.stdout.columns - 5 || 120;
                                                                    }
                                                                    const boxWidth = Math.min(errorLabel.length + 4, terminalWidth);
                                                                    const boxMid = `${errorLabel.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                                                    yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}`) };
                                                                    thisIsFirstToolFeedback = false;

                                                                    toolResults.push({ role: 'user', text: errorMsg });
                                                                    await incrementUsage('toolFailure');
                                                                    if (settings.onToolResult) settings.onToolResult('failure', normToolName);
                                                                    yield { type: 'tool_result', content: errorMsg, toolName: normToolName };

                                                                    toolCallPointer++;
                                                                    continue; // Skip approval and execution
                                                                }
                                                            }

                                                            yield { type: 'status', content: `Opening Diff in IDE: ${path.basename(absPath)}` };
                                                            showDiffInIDE(absPath, originalContent, modifiedContent);
                                                            diffOpened = true;
                                                            await new Promise(r => setTimeout(r, 50)); // Beat delay
                                                        } else if (normToolName === 'write_file') {
                                                            const rawContent = toolArgs.content || toolArgs.newContent || '';
                                                            // Ensure the sacred trailing \n — same guarantee as write_file.js
                                                            const modifiedContent = rawContent.endsWith('\n') ? rawContent : rawContent + '\n';
                                                            preparedModifiedContent = modifiedContent;
                                                            if (!fs.existsSync(absPath)) {
                                                                isNewFileCreated = true;
                                                                fs.mkdirSync(path.dirname(absPath), { recursive: true });
                                                                fs.writeFileSync(absPath, '', 'utf8');
                                                            }
                                                            yield { type: 'status', content: `Opening New File Diff in IDE: ${path.basename(absPath)}` };
                                                            showDiffInIDE(absPath, '', modifiedContent);
                                                            diffOpened = true;
                                                            await new Promise(r => setTimeout(r, 50)); // Beat delay
                                                        }
                                                    }
                                                } catch (e) {
                                                    console.error("Simulation/Diff Error:", e);
                                                }
                                            }

                                            // Bridge Security Integration:
                                            // Allow resolving approval via IDE WebSocket messages
                                            let ideDecision = null;
                                            registerSecurityListener((res) => {
                                                ideDecision = res;
                                            });

                                            const originalApproval = settings.onToolApproval;
                                            approval = await new Promise(async (resolve) => {
                                                // Start a polling loop to check for IDE decision while waiting for terminal input
                                                const pollInterval = setInterval(() => {
                                                    if (ideDecision) {
                                                        const notifyIDEApproval = settings.onIDEApproval || (globalSettings && globalSettings.onIDEApproval);
                                                        if (notifyIDEApproval) notifyIDEApproval(ideDecision);
                                                        clearInterval(pollInterval);
                                                        resolve(ideDecision);
                                                    }
                                                }, 100);
                                                try {
                                                    const res = await originalApproval(normToolName, toolCall.args, { isOverwritePrompt });
                                                    clearInterval(pollInterval);
                                                    resolve(res);
                                                } catch (e) {
                                                    clearInterval(pollInterval);
                                                    resolve('deny');
                                                }
                                            });

                                            // Clear listener for next tool
                                            registerSecurityListener(null);

                                            if (normToolName === 'write_file' || normToolName === 'update_file') {
                                                const toolArgs = parseArgs(toolCall.args, ['path', 'content', 'searchContent*', 'replaceContent*', 'newContent*', 'replaceAll'], [], ['content', 'searchContent*', 'newContent*']);
                                                let { path: filePath } = toolArgs;
                                                if (filePath) {
                                                    const { resolvedPath } = resolvePathWithTilde(filePath);
                                                    filePath = resolvedPath;
                                                    const absPath = path.resolve(process.cwd(), filePath);
                                                    closeDiffInIDE(absPath, approval);
                                                    if (approval === 'deny' && isNewFileCreated && fs.existsSync(absPath)) {
                                                        try {
                                                            fs.unlinkSync(absPath);
                                                        } catch (e) { }
                                                    }
                                                }
                                            }

                                            if (approval === 'deny') {
                                                denyReason = 'user';
                                            }
                                        }

                                        if (approval === 'allow' && diffOpened && isBridgeConnected()) {
                                            // SUCCESS: The changes are already in the IDE buffer and we told it to save.
                                            const toolArgs = parseArgs(toolCall.args, ['path', 'content', 'searchContent*', 'replaceContent*', 'newContent*', 'replaceAll'], [], ['content', 'searchContent*', 'newContent*']);
                                            let { path: filePath } = toolArgs;
                                            const { resolvedPath, isTildeResolved } = resolvePathWithTilde(filePath);
                                            filePath = resolvedPath;
                                            const absPath = path.resolve(process.cwd(), filePath);

                                            // Get the FINAL content from IDE (after user tweaks and save)
                                            const normPath = (p) => p ? path.resolve(p).replace(/\\/g, '/').toLowerCase() : '';
                                            const finalIDE = await getIDEContext();
                                            let finalContent = "";
                                            if (finalIDE && finalIDE.file_focused && normPath(finalIDE.file_focused) === normPath(absPath) && finalIDE.full_content) {
                                                finalContent = finalIDE.full_content;
                                            }
                                            if (!finalContent && fs.existsSync(absPath)) {
                                                const diskContent = fs.readFileSync(absPath, 'utf8');
                                                if (diskContent) {
                                                    finalContent = diskContent;
                                                }
                                            }
                                            if (!finalContent && preparedModifiedContent) {
                                                finalContent = preparedModifiedContent;
                                            }
                                            if (finalContent || isNewFileCreated) {
                                                fs.writeFileSync(absPath, finalContent, 'utf8');
                                            }

                                            // Prepare Reporting (Match write_file.js style)
                                            const verifiedLines = finalContent.split(/\r?\n/);
                                            const verifiedLineCount = verifiedLines.length;
                                            const verifiedSize = Buffer.byteLength(finalContent, 'utf8');

                                            let ancestry = '';
                                            if (originalContentForReporting) {
                                                const oldLines = originalContentForReporting.split(/\r?\n/);
                                                ancestry = `Old File contents:\n${oldLines.map((l, i) => `${i + 1} | ${l}`).join('\n')}\n\n`;
                                            }

                                            let snippet = '';
                                            if (verifiedLineCount <= 100) {
                                                snippet = verifiedLines.join('\n');
                                            } else {
                                                const head = verifiedLines.slice(0, 50).join('\n');
                                                const tail = verifiedLines.slice(-50).join('\n');
                                                snippet = `${head}\n\n... [${verifiedLineCount - 100} lines truncated for history stability] ...\n\n${tail}`;
                                            }

                                            let result = "";
                                            if (normToolName === 'update_file') {
                                                const diffReport = generateHighFidelityDiff(originalContentForReporting, finalContent, patchResults, 12, settings?.compressToolResults || globalSettings?.systemSettings?.compressToolResults);

                                                // 1. Evaluate each patch requested by the model
                                                const parsedUpdateArgs = parseArgs(toolCall.args, ['path', 'searchContent*', 'replaceContent*', 'newContent*'], [], ['searchContent*', 'newContent*']);
                                                if (parsedUpdateArgs.searchContent !== undefined && parsedUpdateArgs.searchContent1 === undefined) {
                                                    parsedUpdateArgs.searchContent1 = parsedUpdateArgs.searchContent;
                                                }
                                                if (parsedUpdateArgs.newContent !== undefined && parsedUpdateArgs.newContent1 === undefined) {
                                                    parsedUpdateArgs.newContent1 = parsedUpdateArgs.newContent;
                                                }
                                                const { patchPairs: originalPatches } = parsePatchPairs(parsedUpdateArgs);
                                                const totalBlocks = originalPatches?.length || requestedPatchCount || 1;
                                                let appliedBlocks = 0;
                                                let rejectedBlocks = 0;
                                                const blockNotes = [];

                                                if (originalPatches && originalPatches.length > 0) {
                                                    originalPatches.forEach((patch, idx) => {
                                                        const searchRaw = patch.replace || '';
                                                        const replaceRaw = patch.new || '';
                                                        const searchClean = searchRaw.trim();
                                                        const replaceClean = replaceRaw.trim();

                                                        // Did this block actually change?
                                                        // NOTE: We must NOT require the search text to vanish — pure
                                                        // insertion patches (add a line above/below, append a trailing
                                                        // comment, wrap a block) keep the matched text inside their
                                                        // replacement, so a "search still present" test false-flags them
                                                        // as rejected even though they applied fine.
                                                        //
                                                        // Fast path: if the file ended up exactly as the full applied
                                                        // proposal, every block was accepted.
                                                        const acceptedAll = !!preparedModifiedContent && finalContent === preparedModifiedContent;

                                                        const replacePresent = replaceClean
                                                            ? finalContent.includes(replaceRaw) || finalContent.includes(replaceClean)
                                                            : true;
                                                        // Was the replacement already in the ORIGINAL file? If so its
                                                        // presence proves nothing about this block.
                                                        const replaceWasPresent = replaceRaw
                                                            ? originalContentForReporting.includes(replaceRaw) ||
                                                            (!!replaceClean && originalContentForReporting.includes(replaceClean))
                                                            : false;
                                                        const searchPresent = searchClean
                                                            ? finalContent.includes(searchRaw) || finalContent.includes(searchClean)
                                                            : false;

                                                        // Changed if: full proposal matched, OR the replacement is now
                                                        // present and it is a genuinely new change (replacement absent
                                                        // before, or a real modify where search no longer survives).
                                                        const blockChanged = acceptedAll ||
                                                            (!!replaceRaw && replacePresent &&
                                                                (!replaceWasPresent || !searchPresent || searchClean === replaceClean));

                                                        if (blockChanged) {
                                                            appliedBlocks++;
                                                        } else {
                                                            rejectedBlocks++;
                                                            blockNotes.push(`  • Block ${idx + 1}: not applied (reverted or rejected in IDE).`);
                                                        }
                                                    });
                                                } else {
                                                    appliedBlocks = requestedPatchCount || 0;
                                                }

                                                // 2. Detect actual manual additions made by user that were NOT in model's preparedContent
                                                let manualAddsCount = 0;
                                                if (preparedModifiedContent && finalContent !== preparedModifiedContent) {
                                                    const userDiff = structuredPatch('', '', preparedModifiedContent || '', finalContent || '', '', '', { context: 0 });
                                                    if (userDiff && userDiff.hunks) {
                                                        for (const uHunk of userDiff.hunks) {
                                                            const addedLines = uHunk.lines.filter(l => l.startsWith('+')).map(l => l.slice(1).trim()).filter(Boolean);
                                                            // Only count lines that were not originally present in the file (i.e. truly newly written by user, not just reverted original lines)
                                                            for (const line of addedLines) {
                                                                if (!originalContentForReporting.includes(line)) {
                                                                    manualAddsCount++;
                                                                }
                                                            }
                                                        }
                                                    }
                                                }

                                                // Build clear breakdown summary for model
                                                const statusParts = [`[${appliedBlocks}/${totalBlocks}] applied`];
                                                if (rejectedBlocks > 0) {
                                                    statusParts.push(`${rejectedBlocks} rejected by user`);
                                                }
                                                if (manualAddsCount > 0) {
                                                    statusParts.push(`${manualAddsCount} manual ${manualAddsCount === 1 ? 'modification' : 'modifications'} by user`);
                                                }
                                                const statusSummary = statusParts.join(', ');

                                                const failureSection = blockNotes.length > 0 ? `\n\nUser Review Details:\n${blockNotes.join('\n')}` : '';
                                                const tildeNote = isTildeResolved ? `\n\n[Note: '~' resolved to user home directory. To target literal '~' in current directory, escape it as '\\~']` : '';
                                                // Edits reported success but the structured diff produced nothing
                                                // (content identical / indentation-only no-op): flag it for the model.
                                                const emptyDiffNote = (appliedBlocks > 0 && !diffReport)
                                                    ? getEmptyDiffIndentNote(filePath)
                                                    : '';
                                                result = `File [${filePath}] updated via IDE Companion. ${statusSummary}.${failureSection}\n\n${diffReport}${emptyDiffNote}${tildeNote}`;

                                                const { added, removed } = computeStructuredPatchStats(originalContentForReporting, finalContent);
                                                if (added > 0 || removed > 0) {
                                                    await recordCodeChange({ added, removed, file: filePath });
                                                }
                                            } else {
                                                // write_file reporting style
                                                const verifiedLines = finalContent.split(/\r?\n/);
                                                const verifiedLineCount = verifiedLines.length;
                                                const verifiedSize = Buffer.byteLength(finalContent, 'utf8');

                                                let ancestry = '';
                                                const overwriteProtectionOn = systemSettings?.overwriteProtection !== false;
                                                if (originalContentForReporting) {
                                                    const oldLines = originalContentForReporting.split(/\r?\n/);
                                                    if (!overwriteProtectionOn) {
                                                        ancestry = '';
                                                    } else if (oldLines.length <= 50) {
                                                        ancestry = `Old File contents:\n${oldLines.map((l, i) => `${i + 1} | ${l}`).join('\n')}\n\n`;
                                                    } else {
                                                        const parsedPath = path.parse(absPath);
                                                        const bakDir = path.join(DATA_DIR, 'OverwriteBackups');
                                                        if (!fs.existsSync(bakDir)) {
                                                            try {
                                                                fs.mkdirSync(bakDir, { recursive: true });
                                                            } catch (e) { }
                                                        }
                                                        const timeSuffix = String(Date.now()).slice(-5);
                                                        const randomHash = crypto.randomBytes(2).toString('hex');
                                                        const bakName = `${parsedPath.name}-old-${timeSuffix}-${randomHash}${parsedPath.ext}.bak`;
                                                        const bakPath = path.join(bakDir, bakName);
                                                        try {
                                                            fs.writeFileSync(bakPath, originalContentForReporting, 'utf8');
                                                        } catch (e) { }
                                                        ancestry = `Old File contents:\n- Renamed old file as ${bakPath.replaceAll('\\', '/').replace(os.homedir().replaceAll('\\', '/'), '~') } and written requested content in ${filePath}. For reversal use Run\n\n`;
                                                    }
                                                }

                                                let snippet = '';
                                                if (verifiedLineCount <= 690) {
                                                    snippet = verifiedLines.join('\n');
                                                } else {
                                                    const head = verifiedLines.slice(0, 300).join('\n');
                                                    const tail = verifiedLines.slice(-300).join('\n');
                                                    snippet = `${head}\n\n... [${verifiedLineCount - 100} lines truncated] ...\n\n${tail}`;
                                                }

                                                const tildeNote = isTildeResolved ? `\n\n[Note: '~' resolved to user home directory. To target literal '~' in current directory, escape it as '\\~']` : '';
                                                result = `File [${filePath}] saved via IDE Companion (May have user edits).\n- Stats: [${verifiedLineCount} lines, ${(verifiedSize / 1024).toFixed(1)} KB]\n${ancestry}- Content Preview:\n\n${snippet}${tildeNote}`;
                                                // console.log(result);

                                                const oldLinesCount = originalContentForReporting ? originalContentForReporting.split(/\r?\n/).length : 0;
                                                await recordCodeChange({ added: verifiedLineCount, removed: oldLinesCount, file: filePath });
                                            }

                                            // Restore UI feedback
                                            const action = normToolName === 'write_file' ? 'Created' : 'Edited';
                                            const parsedToolArgs = parseArgs(toolCall.args, ['path', 'content', 'replaceAll', 'searchContent*', 'replaceContent*', 'newContent*']);
                                            const hasLineAnchor = Object.entries(parsedToolArgs).some(([k, v]) => k.startsWith('searchContent') && isLineAnchor(v));
                                            const sep = hasLineAnchor ? '፡' : ':';
                                            const feedbackLabel = `${filePath ? '✔' : '✘'} ${action}${sep} ${filePath ? filePath.replaceAll('\\', '/') : 'No File Changes'}`;
                                            // Get terminal physical width
                                            let terminalWidth = 115;
                                            if (process.stdout.isTTY) {
                                                terminalWidth = process.stdout.columns - 5 || 120;
                                            }
                                            const boxWidth = Math.min(feedbackLabel.length + 4, terminalWidth);
                                            const boxMid = `${feedbackLabel.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                            yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}`) };
                                            thisIsFirstToolFeedback = false;

                                            const toolEnd = Date.now();
                                            lastToolFinishedAt = toolEnd;
                                            yield { type: 'tool_time', content: toolEnd - executionStart };

                                            const rawResult = (result || '').toString()
                                                .replaceAll('═'.repeat(88), '='.repeat(35))
                                                .replaceAll('[UI_CONTEXT]', '');
                                            let processedResult = rawResult;
                                            if (processedResult.includes('[[VERIFIED]]')) {
                                                processedResult = processedResult.replace(/\[\[VERIFIED\]\][\s\S]*?\[\[\/VERIFIED\]\]/g, '[SYSTEM NOTE]: Patch Block matched & applied successfully. Large Block omitted to conserve context.\n');
                                            }

                                            let aiContent;
                                            if (normToolName === 'write_file' && !processedResult.startsWith('ERROR:')) {
                                                const cleanText = processedResult.replace(/^\[\[SAME\]\]\s*\r?\n?/, '');
                                                const tildeNoteMatch = cleanText.match(/\n\s*(\[Note:\s*'~'\s*resolved\s*to\s*user\s*home\s*directory[\s\S]*?\])\s*$/);
                                                const tildeSuffix = tildeNoteMatch ? `\n\n${tildeNoteMatch[1]}` : '';
                                                if (/- Stats:.*\r?\nOld File contents:/s.test(cleanText)) {
                                                    // Overwrite: keep header + old content, strip Content Preview and new content
                                                    const contentPreviewIdx = cleanText.search(/^- Content Preview:/m);
                                                    const trimmed = contentPreviewIdx !== -1 ? cleanText.slice(0, contentPreviewIdx).trimEnd() : cleanText;
                                                    aiContent = `[ACTION RESULT]: ${trimmed}\n\n[Old file content for reversal reference. Replaced with new write request]${tildeSuffix}`;
                                                } else {
                                                    // New file write: just header + stats, no content echoing
                                                    const lines = cleanText.split(/\r?\n/);
                                                    const successLines = lines.filter(l => l.startsWith('File ') || l.trim().startsWith('- Stats:'));
                                                    const headerPart = successLines.length > 0 ? successLines.join('\n') : lines.slice(0, 2).join('\n');
                                                    aiContent = `[ACTION RESULT]: ${headerPart}${tildeSuffix}`;
                                                }
                                            } else if (processedResult.startsWith('[[SAME]]')) {
                                                const cleanText = processedResult.replace(/^\[\[SAME\]\]\s*\r?\n?/, '');
                                                const lines = cleanText.split(/\r?\n/);
                                                const successLines = lines.filter(l => l.startsWith('File ') || l.trim().startsWith('- Stats:'));
                                                const headerPart = successLines.length > 0 ? successLines.join('\n') : lines.slice(0, 2).join('\n');
                                                aiContent = `[ACTION RESULT]: ${headerPart}`;
                                            } else {
                                                aiContent = `[ACTION RESULT]: ${processedResult}`;
                                            }
                                            toolResults.push({ role: 'user', text: aiContent });
                                            anyToolExecutedInThisTurn = true;
                                            await incrementUsage('toolSuccess');
                                            if (settings.onToolResult) settings.onToolResult('success', normToolName);
                                            yield { type: 'tool_result', content: result, aiContent: aiContent, toolName: normToolName };

                                            toolCallPointer++;
                                            continue;
                                        }

                                        if (approval === 'deny') {
                                            let denyMsg = `Prohibited ${normToolName === 'exec_command' ? 'Command' : 'Edit'}`;
                                            if (isAlwaysAskFile) {
                                                const targetName = path.basename(askFilePath || '.env');
                                                denyMsg = `Reading ${targetName} denied by user as sensitive`;
                                            } else if (isOverwritePrompt && denyReason === 'user') {
                                                denyMsg = 'File overwrite denied by user';
                                            } else if (denyReason === 'user') {
                                                denyMsg = `${normToolName === 'exec_command' ? 'Command execution' : 'Edit'} denied by user`;
                                            } else if (denyReason === 'settings') {
                                                denyMsg = 'Command execution blocked by user policy';
                                            } else if (denyReason === 'network') {
                                                denyMsg = 'Network access via shell is blocked by user policy';
                                            } else if (denyReason === 'prohibited' && normToolName === 'exec_command') {
                                                denyMsg = 'Command execution blocked by user policy';
                                            }
                                            denyMsg += '. If needed AskUser how to proceed';

                                            if (normToolName === 'view_file') {
                                                const deniedLabel = `✘ Read Denied: ${parseArgs(toolCall.args, ['path', 'targetPath', 'file']).path?.replaceAll('\\', '/') || '.env'}`;
                                                let terminalWidth = 115;
                                                if (process.stdout.isTTY) {
                                                    terminalWidth = process.stdout.columns - 5 || 120;
                                                }
                                                const boxWidth = Math.min(deniedLabel.length + 4, terminalWidth);
                                                const boxMid = `${deniedLabel.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                                yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}\n`) };
                                                thisIsFirstToolFeedback = false;
                                            } else if (normToolName === 'write_file' || normToolName === 'update_file') {
                                                const action = normToolName === 'write_file' ? 'Write Cancelled' : 'Edit Denied';
                                                const deniedLabel = `✘ ${action}: ${parseArgs(toolCall.args, ['path', 'content', 'searchContent*', 'replaceContent*', 'newContent*', 'replaceAll']).path.replaceAll('\\', '/') || '...'}`;
                                                // Get terminal physical width
                                                let terminalWidth = 115;
                                                if (process.stdout.isTTY) {
                                                    terminalWidth = process.stdout.columns - 5 || 120;
                                                }
                                                const boxWidth = Math.min(deniedLabel.length + 4, terminalWidth);
                                                const boxMid = `${deniedLabel.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                                const boxBottom = ` ${' '.repeat(boxWidth)} `;
                                                yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}\n`) };
                                                thisIsFirstToolFeedback = false;
                                            }
                                            if (normToolName === 'exec_command') {
                                                await new Promise(resolve => setTimeout(resolve, 50));
                                                if (settings.onExecChunk) settings.onExecChunk(`ERROR: ${denyMsg}`);
                                                await new Promise(resolve => setTimeout(resolve, 50));
                                                if (settings.onExecEnd) settings.onExecEnd();
                                            }
                                            toolResults.push({ role: 'user', text: `[ACTION RESULT]: DENIED: ${denyMsg}` });
                                            yield { type: 'tool_result', content: `[ACTION RESULT]: DENIED: ${denyMsg}` };
                                            await incrementUsage('toolDenied');
                                            if (settings.onToolResult) settings.onToolResult('denied', normToolName);
                                            toolCallPointer++;
                                            continue;
                                        }
                                    }
                                }

                                if (label) {
                                    // Get terminal physical width
                                    let terminalWidth = 115;
                                    if (process.stdout.isTTY) {
                                        terminalWidth = process.stdout.columns - 5 || 120;
                                    }

                                    // let hint = await steeringCallback();
                                    let hasHint = false;
                                    // if (hint) {
                                    //     hasHint = hint.trim().length > 0;
                                    // }
                                    const boxWidth = Math.min(label.length + 4, terminalWidth);
                                    const boxMid = `${label.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                    yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}${label.includes('✔') && (label.includes('Created') || label.includes('Edited')) ? '' : `${hasHint ? '' : '\n'}`}`) };
                                    thisIsFirstToolFeedback = false;
                                }

                                // [ARTIFICIAL TOOL DELAY] - Ensure a minimum 1s gap between tool executions
                                if (lastToolFinishedAt > 0) {
                                    const timeSinceLastTool = Date.now() - lastToolFinishedAt;
                                    const delay = Math.max(0, 1000 - timeSinceLastTool);
                                    if (delay > 0) {
                                        await new Promise(resolve => setTimeout(resolve, delay));
                                    }
                                }

                                // yield { type: 'spinner', content: false }; // [Obsolete]

                                let execToolContext = {
                                    chatId, history, onChunk: (chunk) => settings.onExecChunk ? settings.onExecChunk(chunk) : null, onAskUser: settings.onAskUser,
                                    onToolApproval: settings.onToolApproval,
                                    systemSettings: settings.systemSettings,
                                    mode,
                                    isMultiModal: isModelMultimodal(targetModel),
                                    onVisualFeedback: settings.onVisualFeedback,
                                    onSubagentUpdate: settings.onSubagentUpdate,
                                    onTokenChunk: settings.onTokenChunk,
                                    modelName: targetModel,
                                    aiProvider: settings.aiProvider,
                                    apiKey: settings.apiKey,
                                    onUsage: settings.onUsage
                                };

                                if (normToolName === 'write_file' || normToolName === 'update_file') {
                                    try {
                                        const { path: filePath } = parseArgs(toolCall.args, ['path', 'content', 'searchContent*', 'replaceContent*', 'newContent*', 'replaceAll']);
                                        if (filePath) {
                                            const absPath = path.resolve(process.cwd(), filePath);
                                            const currentIDE = await getIDEContext();
                                            if (currentIDE && currentIDE.file_focused === absPath && currentIDE.full_content) {
                                                execToolContext.forcedContent = currentIDE.full_content;
                                            }
                                        }
                                    } catch (e) { }
                                }

                                currentTurnTools.push(normToolName);
                                let result = await dispatchTool(normToolName, toolCall.args, execToolContext);
                                // yield { type: 'spinner', content: true }; // [Obsolete]

                                if ((normToolName === 'write_file' || normToolName === 'update_file') && !result.startsWith('ERROR:')) {
                                    const { path: filePath } = parseArgs(toolCall.args, ['path', 'content', 'searchContent*', 'replaceContent*', 'newContent*', 'replaceAll']);
                                    if (filePath) {
                                        const { resolvedPath } = resolvePathWithTilde(filePath);
                                        const absPath = path.resolve(process.cwd(), resolvedPath);
                                        openFileInEditor(absPath);
                                    }
                                }

                                // Restore title back to "Working..." after tool is complete
                                if (process.stdout.isTTY) {
                                    process.stdout.write(`\u001b]0;Working...\u0007`);
                                }

                                const toolEnd = Date.now();
                                lastToolFinishedAt = toolEnd;
                                yield { type: 'tool_time', content: toolEnd - executionStart };
                                lastToolEventTime = toolEnd;

                                let binaryPart = null;
                                if (typeof result === 'object' && result.binaryPart) {
                                    binaryPart = result.binaryPart;
                                    result = result.text;
                                }

                                if (normToolName === 'search_keyword') {
                                    const { keyword, path: rawPath } = parseArgs(toolCall.args, ['keyword', 'path', 'fuzzy', 'subString', 'regex']);
                                    // Detect and strip the hidden [DIR] or [GLOB] token emitted by search_keyword
                                    const _isGlob = typeof result === 'string' && result.startsWith('[GLOB]');
                                    if (_isGlob) result = result.slice(6).trimStart();
                                    const _isDir = typeof result === 'string' && result.startsWith('[DIR]');
                                    if (_isDir) result = result.slice(5).trimStart();
                                    let matchCount = 0;
                                    if (result) {
                                        const m = result.match(/Found (\d+) match/i);
                                        if (m) {
                                            matchCount = parseInt(m[1]);
                                        }
                                    }
                                    const normalizedPath = (rawPath || '').trim().toLowerCase().replaceAll('\\', '/');
                                    const isDocSearch = normalizedPath === '#doc' || normalizedPath === '#docs' || normalizedPath === '#documentation' || normalizedPath.includes('#skill/global/fluxflow') || normalizedPath.includes('#skill/fluxflow') || normalizedPath.includes('#skills/fluxflow') || normalizedPath.includes('#skills/global/fluxflow');

                                    let postLabel;
                                    let terminalWidth = 115;
                                    if (process.stdout.isTTY) {
                                        terminalWidth = process.stdout.columns - 5 || 120;
                                    }
                                    const safeWidth = Math.max(10, (terminalWidth + 5) / 3);
                                    const safeWidthPath = Math.max(10, (terminalWidth + 5) / 4);
                                    if (isDocSearch) {
                                        postLabel = `${keyword ? '✔' : '✘'}  Searched Documentation`;
                                    } else {
                                        const _sp = rawPath ? rawPath.replace(/[\/\\]+$/, '') : null;
                                        const displayPath = _sp && _sp !== '.'
                                            ? `${_isGlob ? rawPath : (_isDir ? `${_sp}/*` : _sp)}`
                                            : './';
                                        const truncatedPath = displayPath.length > safeWidthPath ? `${displayPath.slice(0, safeWidthPath)}...` : displayPath;
                                        postLabel = `${keyword ? '✔' : '✘'}  Searched: "${keyword ? keyword.length > terminalWidth / 3 ? `${keyword.slice(0, safeWidth)}...` : keyword : ''}" in "${truncatedPath.replaceAll('\\', '/')}" → ${matchCount} Match${matchCount === 1 ? '' : 'es'}`;
                                    }

                                    const boxWidth = Math.min(postLabel.length + 4, terminalWidth);
                                    const boxMid = `${postLabel.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                    yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}\n`) };
                                    thisIsFirstToolFeedback = false;
                                }

                                if (normToolName === 'EmergencyRollback') {
                                    const { method } = parseArgs(toolCall.args, ['method', 'id']);
                                    if (method === 'forceRevert') {
                                        let totalFiles = 0;
                                        if (result) {
                                            const m = result.match(/Total\s*:\s*(\d+)/i);
                                            if (m) totalFiles = parseInt(m[1]);
                                        }
                                        const isErr = result && result.startsWith('ERROR:');
                                        const postLabel = isErr
                                            ? `✘  Emergency Rollback Failed`
                                            : `✔  Emergency Rollback → ${totalFiles} file${totalFiles === 1 ? '' : 's'} processed`;
                                        let terminalWidth = 115;
                                        if (process.stdout.isTTY) {
                                            terminalWidth = process.stdout.columns - 5 || 120;
                                        }

                                        // let hint = await steeringCallback();
                                        let hasHint = false;
                                        // if (hint) {
                                        //     hasHint = hint.trim().length > 0;
                                        // }

                                        const boxWidth = Math.min(postLabel.length + 4, terminalWidth);
                                        const boxMid = `${postLabel.padEnd(boxWidth - 2).substring(0, boxWidth - 2)}`;
                                        yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${boxMid}${hasHint ? '' : '\n'}`) };
                                        thisIsFirstToolFeedback = false;
                                    }
                                }

                                if (normToolName === 'todo') {
                                    const { method, tasks, markDone } = parseArgs(toolCall.args, ['method', 'tasks', 'markDone']);
                                    let uiTitle = '';
                                    let listItems = [];

                                    const normalizeList = (input) => {
                                        if (!input) return [];
                                        let items = Array.isArray(input) ? input : [];

                                        if (items.length === 0 && typeof input === 'string') {
                                            const trimmed = input.trim();
                                            if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
                                                const matches = trimmed.match(/"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'/g);
                                                if (matches) {
                                                    items = matches.map(m => m.slice(1, -1).replace(/\\(.)/g, '$1'));
                                                } else {
                                                    items = trimmed.slice(1, -1).split(',').map(s => s.trim()).filter(Boolean);
                                                }
                                            } else {
                                                items = input.split('\n');
                                            }
                                        }

                                        return items.filter(l => String(l).trim()).map(l => {
                                            const t = String(l).trim();
                                            return t.startsWith('- [') ? t.substring(6).trim() : t;
                                        });
                                    };

                                    if (method === 'create') {
                                        uiTitle = '\x1b[32m→\x1b[0m Created Goals';
                                        listItems = normalizeList(tasks).map(item => `\x1b[90m○\x1b[0m ${item}`);
                                    } else if (method === 'append') {
                                        uiTitle = '\x1b[34m➕\x1b[0m Added New Goals';
                                        listItems = normalizeList(tasks).map(item => `\x1b[90m○\x1b[0m ${item}`);
                                    } else if (method === 'get') {
                                        uiTitle = markDone ? '\x1b[36m↻\x1b[0m Updated Goals' : '\x1b[35m•\x1b[0m Reviewed Goals';
                                        const content = (result || '').split('\n').slice(1).join('\n');
                                        listItems = content.split('\n')
                                            .filter(line => line.trim().startsWith('- ['))
                                            .map(line => {
                                                const trimmed = line.trim();
                                                const isDone = trimmed.startsWith('- [x]');
                                                // Premium ✔  for done, ○ for pending
                                                const icon = isDone ? '\x1b[32m✔\x1b[0m' : '\x1b[90m○\x1b[0m';
                                                const textColor = isDone ? '\x1b[90m' : '\x1b[37m';
                                                return `${icon} ${textColor}${trimmed.substring(6).trim()}\x1b[0m`;
                                            });
                                    }

                                    if (uiTitle && listItems.length > 0) {
                                        // Premium, minimal layout without the boxy cage
                                        const output = [
                                            `${uiTitle}`, // Clean title with a slight indent aligned with other feedbacks
                                            ...listItems.map(item => `    ${item}`) // Sub-indented items for that premium look
                                        ].join('\n');


                                        // let hint = await steeringCallback();
                                        let hasHint = false;
                                        // if (hint) {
                                        //     hasHint = hint.trim().length > 0;
                                        // }

                                        yield { type: 'visual_feedback', content: colorMainWords(`${thisIsFirstToolFeedback ? '\n' : ''}${output}${hasHint ? '' : '\n'}`) };
                                        thisIsFirstToolFeedback = false;
                                    }
                                }

                                if (normToolName === 'exec_command' && settings.onExecEnd) {
                                    await new Promise(resolve => setTimeout(resolve, 800));
                                    settings.onExecEnd();
                                }

                                const isDenied = result && result.startsWith('DENIED:');
                                const isSuccess = result && !result.startsWith('ERROR:') && !isDenied;

                                if (isSuccess) {
                                    await incrementUsage('toolSuccess');
                                    if (settings.onToolResult) settings.onToolResult('success', normToolName);
                                } else if (isDenied) {
                                    // Already incremented above in the direct deny block, but let's be safe for other tools
                                    // actually, direct deny block handles it.
                                } else {
                                    await incrementUsage('toolFailure');
                                    if (settings.onToolResult) settings.onToolResult('failure', normToolName);
                                }

                                const rawResult = (result || '').toString()
                                    .replaceAll('═'.repeat(88), '='.repeat(35))
                                    .replaceAll('[UI_CONTEXT]', '');
                                let processedResult = rawResult;
                                if (processedResult.includes('[[VERIFIED]]')) {
                                    processedResult = processedResult.replace(/\[\[VERIFIED\]\][\s\S]*?\[\[\/VERIFIED\]\]/g, '[SYSTEM NOTE]: Patch Block matched & applied successfully. Large Block omitted to save tokens.\n');
                                }

                                let aiContent;
                                if (normToolName === 'write_file' && !processedResult.startsWith('ERROR:')) {
                                    const cleanText = processedResult.replace(/^\[\[SAME\]\]\s*\r?\n?/, '');
                                    const tildeNoteMatch = cleanText.match(/\n\s*(\[Note:\s*'~'\s*resolved\s*to\s*user\s*home\s*directory[\s\S]*?\])\s*$/);
                                    const tildeSuffix = tildeNoteMatch ? `\n\n${tildeNoteMatch[1]}` : '';
                                    if (/- Stats:.*\r?\nOld File contents:/s.test(cleanText)) {
                                        // Overwrite: keep header + old content, strip Content Preview and new content
                                        const contentPreviewIdx = cleanText.search(/^- Content Preview:/m);
                                        const trimmed = contentPreviewIdx !== -1 ? cleanText.slice(0, contentPreviewIdx).trimEnd() : cleanText;
                                        aiContent = `[ACTION RESULT]: ${trimmed}\n\n[Old file content for reversal reference. Replaced with new write request]${tildeSuffix}`;
                                    } else {
                                        // New file write: just header + stats, no content echoing
                                        const lines = cleanText.split(/\r?\n/);
                                        const successLines = lines.filter(l => l.startsWith('File ') || l.trim().startsWith('- Stats:'));
                                        const headerPart = successLines.length > 0 ? successLines.join('\n') : lines.slice(0, 2).join('\n');
                                        aiContent = `[ACTION RESULT]: ${headerPart}${tildeSuffix}`;
                                    }
                                } else if (processedResult.startsWith('[[SAME]]')) {
                                    const cleanText = processedResult.replace(/^\[\[SAME\]\]\s*\r?\n?/, '');
                                    const lines = cleanText.split(/\r?\n/);
                                    const successLines = lines.filter(l => l.startsWith('File ') || l.trim().startsWith('- Stats:'));
                                    const headerPart = successLines.length > 0 ? successLines.join('\n') : lines.slice(0, 2).join('\n');
                                    aiContent = `[ACTION RESULT]: ${headerPart}`;
                                } else {
                                    aiContent = `[ACTION RESULT]: ${processedResult}`;
                                }
                                toolResults.push({ role: 'user', text: aiContent, binaryPart });
                                anyToolExecutedInThisTurn = true;

                                let uiContent = `[ACTION RESULT]: ${result.replaceAll('[[VERIFIED]]\n', '').replaceAll('\n[[/VERIFIED]]', '') || ''}`;
                                if (normToolName === 'view_file' || normToolName === 'web_scrape' || normToolName === 'file_map' || normToolName === 'search_keyword' || normToolName === 'get_progress' || normToolName === 'getprogress') {
                                    uiContent = `[ACTION RESULT]: ${label} (Context Locked for UI Clarity)`;
                                }

                                yield { type: 'tool_result', content: uiContent, aiContent: aiContent, binaryPart, toolName: normToolName };
                                if (normToolName === 'memory' && !result.startsWith('ERROR:')) yield { type: 'memory_updated' };

                                toolCallPointer++;
                                    }
                                };
                            }
                            yield* executePendingTools({ isStreaming: true });
                            if (aiProvider === 'Google' && pendingGoogleText && (Date.now() - lastGoogleFlushTime >= 150)) {
                                yield* flushGoogleBuffer();
                                const msgs = getBufferedMessages(pendingGoogleText);
                                for (const m of msgs) yield m;
                                pendingGoogleText = '';
                                lastGoogleFlushTime = Date.now();
                            }
                        }
                        if (chunk.usageMetadata) {
                            lastUsage = chunk.usageMetadata;
                        }
                        // fs.writeFileSync('token_usage.txt', JSON.stringify(chunk.usageMetadata, null, 2));
                        if (lastUsage) {
                            yield { type: 'liveTokens', content: lastUsage.totalTokenCount };
                        }
                    }

                    if (inThinkingState) {
                        inThinkingState = false;
                        if (isDedupeActive) {
                            dedupeBuffer += '</thoughts>';
                        } else {
                            turnText += '</thoughts>';
                            if (aiProvider === 'Google') {
                                pendingGoogleText += '</thoughts>';
                            } else {
                                yield { type: 'text', content: '</thoughts>' };
                            }
                        }
                    }

                    // [DEDUPE FLUSH] - Handle cases where stream ends before buffer hits threshold
                    if (isDedupeActive && dedupeBuffer.length > 0) {
                        let overlapLen = 0;
                        const maxPossibleOverlap = Math.min(accumulatedContext.length, dedupeBuffer.length);
                        for (let len = maxPossibleOverlap; len > 0; len--) {
                            if (accumulatedContext.endsWith(dedupeBuffer.substring(0, len))) {
                                overlapLen = len;
                                break;
                            }
                        }
                        const cleanText = dedupeBuffer.substring(overlapLen);
                        if (cleanText) {
                            const hasOpenThink = /(?:<thoughts>|\[thoughts\])(?:(?!(?:<\/thoughts>|\[\/thoughts\]))[\s\S])*$/i.test(accumulatedContext);
                            const dedupeClean = hasOpenThink
                                ? cleanText.replace(/^\s*(?:<thoughts>|\[thoughts\])\s*/gi, '')
                                : cleanText.replace(/^\s*(?:<thoughts>|\[thoughts\])[\s\S]*?(?:<\/thoughts>|\[\/thoughts\])\s*/gi, '').replace(/^\s*(?:<thoughts>|\[thoughts\])\s*/gi, '');
                            if (dedupeClean) {
                                turnText += dedupeClean;
                                if (aiProvider === 'Google') {
                                    pendingGoogleText += dedupeClean;
                                } else {
                                    yield* flushGoogleBuffer();
                                    const msgs = getBufferedMessages(dedupeClean);
                                    for (const m of msgs) yield m;
                                }
                            }
                        }
                        isDedupeActive = false;
                        dedupeBuffer = '';
                    }

                    if (toolCallBuffer) {
                        const leftover = toolCallBuffer;
                        const isLikelyTool = (activeBufferType === 'tool' || activeBufferType === 'action' || activeBufferType === 'tool_angle' || activeBufferType === 'action_angle') && (leftover.startsWith('[tool:') || leftover.startsWith('[action:') || leftover.startsWith('<tool:') || leftover.startsWith('<action:'));
                        toolCallBuffer = '';
                        isBufferingToolCall = false;
                        activeBufferType = null;
                        isToolCallInBacktick = false;
                        isToolCallInThink = false;
                        // Never leak incomplete tool calls as raw prose text, but yield repaired/valid tool calls directly so history stores them!
                        if (!isLikelyTool) {
                            if (aiProvider === 'Google') {
                                pendingGoogleText += leftover;
                            } else {
                                yield { type: 'text', content: leftover };
                            }
                        } else if (detectToolCalls(leftover).length > 0) {
                            yield* flushGoogleBuffer();
                            const trimmedEnd = leftover.trimEnd();
                            const trailingWs = leftover.slice(trimmedEnd.length);
                            let repaired = leftover;
                            if (trimmedEnd.endsWith(')') && !trimmedEnd.endsWith(')]')) {
                                repaired = trimmedEnd + ']' + trailingWs;
                            } else if (trimmedEnd.endsWith(']') && !trimmedEnd.endsWith(')]')) {
                                repaired = trimmedEnd.slice(0, -1) + ')]' + trailingWs;
                            }
                            if (repaired !== leftover && turnText.endsWith(leftover)) {
                                turnText = turnText.slice(0, -leftover.length) + repaired;
                            }
                            yield { type: 'text', content: repaired };
                            detectedAnyToolCalls = true;
                        }
                    }

                    yield* flushGoogleBuffer();

                    if (!TERMINATION_SIGNAL && executePendingTools) {
                        yield* executePendingTools({ isStreaming: false });
                    }

                    if (TERMINATION_SIGNAL) break;

                    // [SILENT CUTOFF WATCHDOG]
                    // If stream closed cleanly but we don't have finish/continue signals or tool executions,
                    // it is highly likely that a silent cutoff occurred. Trigger the recovery engine!
                    // Exception: If the text ends normally with punctuation (., !, ?, quotes, code fences),
                    // we assume the model finished its response but forgot the command tags. We bypass recovery
                    // and let the outer loop's loop-reset safety valve handle the continue/finish prompts!
                    const signalSafeText = (turnText || '').trim();
                    const hasFinish = /\[\s*(turn\s*:)?\s*finish\s*\]/i.test(signalSafeText.toLowerCase()) || /\[\[END\]\]/i.test(signalSafeText.toLowerCase());
                    const hasContinue = /\[\s*(turn\s*:)?\s*continue\s*\]/i.test(signalSafeText.toLowerCase());
                    const didCallTool = toolResults.length > 0 || lastToolSniffed !== null;

                    const pureOutputText = stripLeadingThinking(signalSafeText).trim();
                    const endsWithEmoji = /(\p{Emoji_Presentation}|\p{Extended_Pictographic})$/u.test(pureOutputText);
                    // This regex catches trailing markdown (*, **, _, `), quotes (", '), brackets, tables (|), and trailing spaces/newlines
                    // Added curly quotes, curly brackets, wave dashes, and a unicode punctuation wildcard (\p{P})
                    const superSneakyRegex = /([.!?"'*_`|\]\)”’~~]+|\s|`{3}|[\u200B-\u200D\uFEFF])$/u;

                    // Check if your text ends with any of that chaos
                    const endsWithFormatting = superSneakyRegex.test(pureOutputText.trim());
                    const endsNormally = /[.!?}"'`’“”]$|```$/s.test(pureOutputText) || endsWithFormatting || endsWithEmoji;

                    if (!hasFinish && !hasContinue && !didCallTool && signalSafeText.length > 0 && !endsNormally && !isThinkingLoop && !isStutteringLoop && !isGeneralLoop) {
                        // throw new Error("Silent stream cutoff (500): Model stream closed cleanly but cut off mid-sentence without signals."); // [NEEDS TESTING]
                    }

                    success = true;
                    // Count the successful call
                    await incrementUsage('agent', aiProvider);
                } catch (err) {
                    if (TERMINATION_SIGNAL) {
                        yield { type: 'status', content: 'Request Cancelled' };
                        yield { type: 'text', content: '\n\n\u001b[33mⓘ Request Cancelled\u001b[0m' };
                        break;
                    }
                    if (String(err).includes('Incomplete JSON segment at the end')) {
                        if (inThinkingState) {
                            inThinkingState = false;
                            if (isDedupeActive) {
                                dedupeBuffer += '</thoughts>';
                            } else {
                                turnText += '</thoughts>';
                                yield { type: 'text', content: '</thoughts>' };
                            }
                        }
                        // Swallow/suppress SDK stream-end JSON chunk parsing bug
                        success = true;
                        await incrementUsage('agent', aiProvider);
                        break;
                    }

                    if (inThinkingState) {
                        inThinkingState = false;
                        if (isDedupeActive) {
                            dedupeBuffer += '</thoughts>';
                        } else {
                            turnText += '</thoughts>';
                        }
                    }

                    // [FLUSH DEDUPE ON ERROR] - If stream cut off, flush any remaining buffered text
                    if (isDedupeActive && dedupeBuffer.length > 0) {
                        let overlapLen = 0;
                        const maxPossibleOverlap = Math.min(accumulatedContext.length, dedupeBuffer.length);
                        for (let len = maxPossibleOverlap; len > 0; len--) {
                            if (accumulatedContext.endsWith(dedupeBuffer.substring(0, len))) {
                                overlapLen = len;
                                break;
                            }
                        }
                        const cleanText = dedupeBuffer.substring(overlapLen);
                        if (cleanText) {
                            const hasOpenThink = /(?:<thoughts>|\[thoughts\])(?:(?!(?:<\/thoughts>|\[\/thoughts\]))[\s\S])*$/i.test(accumulatedContext);
                            const dedupeClean = hasOpenThink
                                ? cleanText.replace(/^\s*(?:<thoughts>|\[thoughts\])\s*/gi, '')
                                : cleanText.replace(/^\s*(?:<thoughts>|\[thoughts\])[\s\S]*?(?:<\/thoughts>|\[\/thoughts\])\s*/gi, '').replace(/^\s*(?:<thoughts>|\[thoughts\])\s*/gi, '');
                            if (dedupeClean) {
                                turnText += dedupeClean;
                            }
                        }
                        isDedupeActive = false;
                        dedupeBuffer = '';
                    }

                    // const errMsg = err.status || (err.error && err.error.message) || String(err);
                    const errLog = err instanceof Error ? (() => { try { return JSON.parse(JSON.parse(err.message).error.message).error.message; } catch { return String(err); } })() : String(err);;
                    // Log error in /logs/agent/error.log
                    const date = new Date().toLocaleString();
                    const agentErrDir = path.join(LOGS_DIR, 'agent');
                    if (!fs.existsSync(agentErrDir)) fs.mkdirSync(agentErrDir, { recursive: true });
                    fs.appendFileSync(path.join(agentErrDir, 'error.log'), `ERROR [${date}]: ${errLog}\n\n----------------------------------------------------------------------\n\n`);

                    // RETRY ONLY ON 500-LEVEL (500, 503, ETC.) AND 408 TIMEOUT ERRORS
                    const status = err.status || err.statusCode || err.code;
                    const inferxCapacityError = String(err).includes('replicas at capacity');
                    const isRetryable = (
                        (status && ((status >= 500 && status < 600) || status === 408 || status === 429 || inferxCapacityError)) ||
                        (!status && (
                            /status[ :]+(5\d\d|408|429)/i.test(String(err)) ||
                            /code[ :]+(5\d\d|408|429)/i.test(String(err)) ||
                            /(500|503|408|429)/.test(String(err))
                        ))
                    );

                    if (!isRetryable) {
                        if (retryCount < MAX_RETRIES - 3) {
                            throw err;
                        }
                        yield { type: 'text', content: errLog };
                        yield { type: 'status', content: 'Error Occured' };
                    }

                    if (turnText.trim().length > 0 || inStreamRetryCount > 1) {
                        // IN-STREAM RECOVERY
                        if (inStreamRetryCount <= MAX_RETRIES) {
                            inStreamRetryCount++;
                            const waitTime = Math.min(1000 * Math.pow(2, inStreamRetryCount - 1), 24000);

                            if (turnText.trim().length > 0) {
                                modifiedHistory.push({ role: 'agent', text: turnText });

                                const recoveryText = "<system>\n- seamless continuation: resume immediately. pick up from last words with zero gap/disruption\n- no repetition: do not repeat any text already written\n- no re-think: do not restart or open <thoughts> if reasoning already started. continue the thinking and close thinking block </thoughts> before chat output\n- mid-tool safety: if cutoff was mid-tool call, restart that tool call from start\n- stealth: do not mention/apologize for cutoff </system>";

                                if (toolResults.length > 0) {
                                    // Merge recovery prompt into the last tool result to avoid consecutive user roles
                                    toolResults.forEach((tr, idx) => {
                                        if (idx === toolResults.length - 1) {
                                            modifiedHistory.push({
                                                ...tr,
                                                text: `${tr.text}\n\n${recoveryText}`
                                            });
                                        } else {
                                            modifiedHistory.push(tr);
                                        }
                                    });
                                } else {
                                    modifiedHistory.push({ role: 'user', text: recoveryText });
                                }
                                accumulatedContext += turnText;
                            }

                            // show live decremental countdown
                            for (let i = waitTime / 1000; i > 0; i--) {
                                if (TERMINATION_SIGNAL) break;
                                yield { type: 'status', content: `Error Occured. Recovering Stream (${inStreamRetryCount}/${MAX_RETRIES}) [Retrying in ${i.toFixed(0)}s]...` };
                                await new Promise(resolve => setTimeout(resolve, 1000));
                            }
                            yield { type: 'status', content: `Error Occured. Recovering Stream...` };
                        } else {
                            throw new Error(`Stream collapsed too many times. (Failed to resolve ${MAX_RETRIES} times)\nError log can be found in \`/export logs\``);
                        }
                    } else {
                        // CONNECTION RETRY
                        const parts = modelName.split('/');
                        const finalModelString = parts.slice(modelName.endsWith('/free') ? -2 : -1).join('/');
                        if (retryCount <= MAX_RETRIES) {
                            retryCount++;
                            inStreamRetryCount = 1;      // [BUGFIX] - Reset stream recovery budget on connection retry!
                            accumulatedContext = '';     // [BUGFIX] - Clear stream recovery checkpoint on connection retry!
                            const baseWaitTime = Math.min(1000 * Math.pow(2, retryCount - 1), 32000);
                            const jitter = 0.8 + Math.random() * 0.4;
                            const waitTime = Math.round(baseWaitTime * jitter);
                            isInitialAttempt = true;
                            yield { type: 'status', content: `Trying to reach ${finalModelString} (${retryCount}/${MAX_RETRIES}) [Retrying in ${(waitTime / 1000).toFixed(0)}s]` };
                            // show live decremental countdown
                            for (let i = waitTime / 1000; i > 0; i--) {
                                if (TERMINATION_SIGNAL) break;
                                yield { type: 'status', content: `Trying to reach ${finalModelString} (${retryCount}/${MAX_RETRIES}) [Retrying in ${i.toFixed(0)}s]` };
                                await new Promise(resolve => setTimeout(resolve, 1000));
                            }
                            yield { type: 'status', content: `Trying to reach ${finalModelString}` };
                        } else {
                            throw new Error(`Model ${modelName} cannot be reached. (Failed ${MAX_RETRIES} times)\nError log can be found in \`/export logs\``);
                        }
                    }
                }
            }

            if (lastUsage) {
                const total = lastUsage.totalTokenCount || 0;
                const cached = lastUsage.cachedContentTokenCount || 0;
                // [SCHEMA] Gemini adds thoughts outside candidates; OpenAI-style nests reasoning inside completion.
                const candidates = (lastUsage.candidatesTokenCount || 0) + (aiProvider === 'Google' ? (lastUsage.thoughtsTokenCount || 0) : 0);

                await addToUsage('tokens', total, aiProvider, targetModel);
                if (cached > 0) {
                    await addToUsage('cachedTokens', cached, aiProvider, targetModel);
                }
                if (candidates > 0) {
                    await addToUsage('candidateTokens', candidates, aiProvider, targetModel);
                }
                if (ttft !== null && ttft > 0) {
                    await addToUsage('ttft', ttft, aiProvider, targetModel);
                }
                recordTimedUsage({ provider: aiProvider, model: targetModel, prompt: lastUsage.promptTokenCount || 0, cached, output: candidates, reasoning: lastUsage.thoughtsTokenCount || 0, ttft });

                yield { type: 'usage', content: lastUsage };
            } else if (ttft !== null && ttft > 0) {
                await addToUsage('ttft', ttft, aiProvider, targetModel);
                recordTimedUsage({ provider: aiProvider, model: targetModel, prompt: 0, cached: 0, output: 0, reasoning: 0, ttft });
            }

            // Clean off any conversational filler/fluff emitted AFTER the last tool call in this turn
            turnText = stripTrailingFluffAfterTools(turnText);

            fullAgentResponseChunks.push(turnText);

            // [SAFETY] Surgical extraction of top-level leading thinking blocks only.
            // If response does not start with thinking, text is kept completely intact.
            let textToProcess = stripLeadingThinking(turnText);

            const signalSafeText = getSanitizedText(turnText);
            const hasFinish = /\[\s*(turn\s*:)?\s*finish\s*\]/i.test(signalSafeText.toLowerCase()) || /\[\[END\]\]/i.test(signalSafeText.toLowerCase()) || true;
            const hasContinue = /\[\s*(turn\s*:)?\s*continue\s*\]/i.test(signalSafeText.toLowerCase());
            const shouldContinue = toolCallPointer > 0;

            yield { type: 'status', content: process.env.HALLOWEEN_EEGG === "true" ? 'Performing dark ritual' : process.env.FROSTBYTE_EEGG === 'true' ? 'Brewing hot cocoa' : 'Thinking' };

            const cleanedTurnText = contextSafeReplace(turnText, /(\[\s*(turn\s*:)?\s*(continue|finish)\s*\]|\[\[END\]\])/gi, '')
                .trim();

            // [STRICT PROTOCOL ENFORCEMENT]
            // If the model explicitly finished or if there are no pending tool results to execute and send back,
            // we finish the agent loop immediately.
            // We MUST NOT finish if a tool was executed (toolResults.length > 0) or if a continue signal is present.
            // [BUGFIX] - We also MUST NOT finish if we are in a recovery state (loop detection triggered).
            // Only consider detectedAnyToolCalls if there are actually executable tools in this turn
            const hasExecutableToolsInTurn = toolResults.length > 0 || (detectToolCalls(stripLeadingThinking(turnText)).length > 0);
            let isActuallyFinished = (hasFinish || toolResults.length === 0) && !isThinkingLoop && !isStutteringLoop && !isGeneralLoop;
            isActuallyFinished = toolResults.length === 0 ? isActuallyFinished : false;
            isActuallyFinished = hasExecutableToolsInTurn || detectedAnyToolCalls || wasToolCalledInLastLoop ? false : isActuallyFinished; // This logic change is yet to be tested thoroughly
            // isActuallyFinished = (hasExecutableToolsInTurn && detectedAnyToolCalls) || wasToolCalledInLastLoop ? false : isActuallyFinished;

            if (turnText && turnText.trim().endsWith('")]') && toolResults.length === 0) {
                isActuallyFinished = false;
            }


            if (isActuallyFinished) {
                hasTurnCompleted = true;
                const fullAgentTextRaw = fullAgentResponseChunks.join('\n');
                const cleanedFullResponse = stripLeadingThinking(fullAgentTextRaw).trim();

                yield {
                    type: 'interactive_turn_finished',
                    data: {
                        agentText,
                        fullAgentTextRaw,
                        history: [...modifiedHistory],
                        needTitle
                    }
                };

                // Replace the last (potentially messy) agent message with the final response
                if (modifiedHistory.length > 0 && modifiedHistory[modifiedHistory.length - 1].role === 'agent') {
                    modifiedHistory[modifiedHistory.length - 1].text = cleanedFullResponse;
                } else {
                    modifiedHistory.push({ role: 'agent', text: cleanedFullResponse });
                }

                // [JIT CLEANUP] - Clean up JIT instruction injection markers and compile errors from the persistent history
                modifiedHistory.forEach(msg => {
                    if (msg.role === 'user' && msg.text) {
                        msg.text = msg.text.replace(/\n\[COMPILE ERROR\][\s\S]*?\[\/ERROR\]/g, '');

                        // Clean up JIT question injection markers
                        msg.text = msg.text
                            .replaceAll(`\n\n<system> user question. resolve this specific query within '<answer> ... </answer>' concisely, naturally </system>\n`, '')
                            .replaceAll(`<system> user question. resolve this specific query within '<answer> ... </answer>' concisely, naturally\n**strictly follow thinking policy as high priority. do not start a response without <thoughts>...</thoughts>** </system>\n`, '')
                            .replaceAll(`<system> **strictly follow thinking policy as high priority. do not start a response without <thoughts>...</thoughts>** </system>\n`, '')
                            .replaceAll(
                                /\n<system> WARNING, Turn Limit Impending: Step \d+\/\d+\. Wrap up quickly\/prompt user to continue & use \[\[END\]\] quickly\. <\/system>/g,
                                ''
                            );

                        // Clean up JIT file changes injection markers
                        msg.text = msg.text.replaceAll(/\n<system> File Changes:\n(?:\* .+ \(created|modified|deleted\)\n)*<\/system>/g, '');

                        const isGemmaOrMistral = aiProvider === 'Mistral' || (aiProvider === 'Google' && modelName?.toLowerCase().startsWith('gemma'));
                        if (isGemmaOrMistral && (msg.text.startsWith('[ACTION RESULT]') || msg.text.startsWith('[TOOL RESULT]'))) {
                            const jitInstructionFast = `\n<system> Action result received. Analyze output and proceed with your turn </system>`;
                            const jitInstructionThinking = `\n<system> Action result received. Analyze output and proceed with your turn. **strictly follow thinking policy. do not start a response without <thoughts>...</thoughts>** </system>`;
                            msg.text = msg.text.replaceAll(jitInstructionThinking, '').replaceAll(jitInstructionFast, '').trim();
                        }
                    }
                });

                yield { type: 'status', content: '[end]' };

                // History baselines are updated directly during compression events; no end-of-turn overrides are needed.
            }

            if (isActuallyFinished) break;
            // SDK PROTECTION: Ensure agent response is never empty before next turn
            const nextAgentMsg = cleanedTurnText.trim() || '*Working...*';
            modifiedHistory.push({ role: 'agent', text: nextAgentMsg });

            // If the model hasn't finished, we must provide a user turn to keep the loop going.
            // If there are no tool results, we send a 'continue' signal to prompt the model.
            if (toolResults.length > 0 || anyToolExecutedInThisTurn) {
                if (toolResults.length > 0) {
                    let combinedText = toolResults.map(tr => tr.text).join('\n\n');
                    const toolActionableText = stripLeadingThinking(turnText);
                    const executedTools = detectToolCalls(toolActionableText);
                    const maskedToolText = maskExecutedTools(toolActionableText, executedTools);
                    const scanText = maskCodeSpans(maskedToolText);

                    // Find all attempted tool triggers outside code spans and outside valid executed tools
                    const triggerRegex = /[\[<]\s*(?:tool:(?:functions\.)?|action:(?:functions\.)?|action:)([a-zA-Z0-9_]+)\s*\(/gi;
                    const unclosedSegments = [];
                    const triggerIndices = [];
                    let trigMatch;
                    while ((trigMatch = triggerRegex.exec(scanText)) !== null) {
                        triggerIndices.push({ index: trigMatch.index, toolName: trigMatch[1] });
                    }

                    for (let idx = 0; idx < triggerIndices.length; idx++) {
                        const curTrig = triggerIndices[idx];
                        const nextTrigIdx = idx + 1 < triggerIndices.length ? triggerIndices[idx + 1].index : toolActionableText.length;
                        // Check if this trigger index matches any successfully executed tool call
                        const wasExecuted = executedTools.some(et => et.fullMatch && toolActionableText.startsWith(et.fullMatch, curTrig.index));
                        if (!wasExecuted) {
                            unclosedSegments.push(toolActionableText.substring(curTrig.index, nextTrigIdx));
                        }
                    }

                    const unexecutedToolsCount = unclosedSegments.length;
                    const attemptedToolsCount = toolResults.length + unexecutedToolsCount;
                    if (unexecutedToolsCount > 0) {
                        const remainingUnclosedText = unclosedSegments.join('\n');
                        const diag = diagnoseUnexecutedTools(remainingUnclosedText);
                        combinedText += `\n\n<system> Only ${toolResults.length} out of ${attemptedToolsCount} attempted tool calls were executed.\n${diag ? `Parsing Issues Detected:\n${diag}\n` : ''}Verify proper structure compliance [action:ActionName(arg="value")] & try failed calls again </system>`;
                        for (let i = 0; i < unexecutedToolsCount; i++) await incrementUsage('toolFailure');
                    }
                    const binaryPart = toolResults.find(tr => tr.binaryPart)?.binaryPart || null;
                    modifiedHistory.push({ role: 'user', text: combinedText, binaryPart });
                }
            } else {
                if (!TERMINATION_SIGNAL) {
                    const toolActionableText = turnText.replace(/(?:<thoughts>|\[thoughts\])[\s\S]*?(?:<\/thoughts>|\[\/thoughts\]|$)/i, '');
                    const executedTools = detectToolCalls(toolActionableText);
                    const maskedToolText = maskExecutedTools(toolActionableText, executedTools);
                    const scanText = maskCodeSpans(maskedToolText);
                    const attemptedToolsCount = (scanText.match(/[\[<]\s*(?:tool:(?:functions\.)?|action:(?:functions\.)?|action:)([a-zA-Z0-9_]+)\s*\(/gi) || []).length;
                    if (wasToolCalledInLastLoop || (detectedAnyToolCalls && attemptedToolsCount > 0) || attemptedToolsCount > 0) {
                        const diag = diagnoseUnexecutedTools(toolActionableText);
                        const errorMsg = diag
                            ? `<system> Failed to execute ${attemptedToolsCount > 0 ? attemptedToolsCount : 1} action call${attemptedToolsCount > 1 ? 's' : ''} due to syntax/structure issues:\n${diag} </system>`
                            : `<system> Failed to execute ${attemptedToolsCount > 0 ? attemptedToolsCount : 1} action${attemptedToolsCount > 1 ? 's' : ''}. Verify proper structure compliance [action:ActionName(arg="value")] & try again </system>`;
                        modifiedHistory.push({ role: 'user', text: errorMsg });
                        await incrementUsage('toolFailure');
                        yield { type: 'visual_feedback', content: `\n${colorMainWords(`✘  Model produced malformed tool call`)}\n` };
                    } else {
                        yield { type: 'visual_feedback', content: `\n${colorMainWords(isStutteringLoop || isThinkingLoop ? '✘  Loop Detected' : '✘  Model produced malformed tool call')}\n` };
                        modifiedHistory.push({ role: 'user', text: `<system> ${isStutteringLoop && !isThinkingLoop ? `Stuttering Detected by Internal System. Re-calibrate your response & proceed.` : `${isThinkingLoop ? 'Thinking Budget exceeded for current Effort Level' : ''}. ${isThinkingLoop ? 'If you have planned the task, prioritize execution/output' : 'Failed to execute few actions. Try again with proper syntax. [action:ActionName(...)]'}`} </system>` });
                    }
                    isThinkingLoop = false;
                    isStutteringLoop = false;
                    isGeneralLoop = false;
                }
            }
            if (systemSettings?.advanceRollback) {
                await AdvanceRevertManager.recordTurnDelta(chatId, loop + 1, currentTurnTools);
            }
            didRecaptureInLastTurn = currentTurnTools.includes('recapture_screen');
            wasToolCalledInLastLoop = toolCallPointer > 0 || anyToolExecutedInThisTurn;
        }

        // Programmatic Fallback: If loop limit was exhausted without natural finish
        if (!hasTurnCompleted && !TERMINATION_SIGNAL) {
            const limitMsg = `✦ Turn safety limit reached. Stopping execution.`;
            yield { type: 'text', content: `\n\n${limitMsg}\n` };
            const fullAgentTextRaw = (fullAgentResponseChunks.join('\n') + `\n${limitMsg}`).trim();
            yield {
                type: 'interactive_turn_finished',
                data: {
                    agentText,
                    fullAgentTextRaw,
                    history: [...modifiedHistory],
                    needTitle
                }
            };
            yield { type: 'status', content: '[end]' };
        }

    } catch (err) {
        const causeStr = err?.cause ? ` (Cause: ${err.cause?.message || String(err.cause)})` : '';
        const rawErrStr = err instanceof Error ? (() => { try { return JSON.parse(JSON.parse(err.message).error.message).error.message; } catch { return (err.message ? `${err.message}${causeStr}` : '') || String(err); } })() : String(err);
        let errLog = rawErrStr.replace(/^(Error:\s*)+/i, '');

        if (aiProvider === 'Google' && !/^[A-Z0-9_\-\s]+ ERROR:/i.test(errLog)) {
            errLog = `GEMINI ERROR: ${errLog}`;
        }

        const date = new Date().toLocaleString();
        const agentErrDir = path.join(LOGS_DIR, 'agent');
        yield { type: 'text', content: `\n\n✦ CRITICAL ERROR: ${errLog.includes('fetch failed') ? 'Failed to Connect. Check your Internet Connection or Wait a moment' : errLog}\n⠀` };
        if (!fs.existsSync(agentErrDir)) fs.mkdirSync(agentErrDir, { recursive: true });
        fs.appendFileSync(path.join(agentErrDir, 'error.log'), `CRITICAL ERROR [${date}]: ${err}${err?.cause ? `\nCAUSE: ${err.cause?.stack || err.cause}` : ''}\n\n----------------------------------------------------------------------\n\n`);

        if (typeof flushGoogleBuffer === 'function') {
            yield* flushGoogleBuffer();
        }

        yield { type: 'tool_result', content: `ERROR: [INTERNAL CRITICAL] ${errLog}` };
    } finally {
        if (connectionPollInterval) {
            clearInterval(connectionPollInterval);
            connectionPollInterval = null;
        }
        // 🧹 Clear performance buffer after each GPT/agent response cycle
        if (typeof performance !== 'undefined' && performance.clearMeasures) {
            performance.clearMeasures();
            performance.clearMarks();
        }
        await RevertManager.commitTransaction();
        if (systemSettings?.advanceRollback) {
            await AdvanceRevertManager.cleanup(chatId);
        }
        // Clear Additional IDE Context
        await getIDEContext();
    }
    yield { type: 'status', content: null };
};

export const runSubagent = async (task, settings, model = null, allowedTools = null, maxTurns = null, logCallback = null, isAsync = false, existingHistory = null) => {
    const savedSettings = await loadSettings();
    const mergedSettings = { ...savedSettings, ...settings };

    // Resolve subagent turn cap from Settings > Security > Other > Loop Limits
    let SUBAGENT_MAX_TURNS = typeof maxTurns === 'number' && maxTurns > 0 ? maxTurns : 50;
    const subagentLoopLimitMode = (mergedSettings?.systemSettings?.loopLimits || 'Default').toLowerCase();
    if (subagentLoopLimitMode === 'extended') {
        SUBAGENT_MAX_TURNS = Math.floor(SUBAGENT_MAX_TURNS * 3);
    } else if (subagentLoopLimitMode === 'env') {
        const envSubagentTurns = parseInt(process.env.FLUXFLOW_SUBAGENT_MAX_TURNS || process.env.SUBAGENT_MAX_TURNS || process.env.FLUXFLOW_MAX_LOOPS || process.env.MAX_LOOPS || '', 10);
        if (Number.isFinite(envSubagentTurns) && envSubagentTurns > 0) {
            SUBAGENT_MAX_TURNS = envSubagentTurns;
        }
    }
    maxTurns = SUBAGENT_MAX_TURNS;
    const envSubagentModel = process.env.SUBAGENT_MODEL ? process.env.SUBAGENT_MODEL.trim() : null;
    const envSubagentProviderRaw = process.env.SUBAGENT_PROVIDER ? process.env.SUBAGENT_PROVIDER.trim() : null;

    const subagentNow = new Date();
    const time = `${subagentNow.getFullYear()}-${subagentNow.toLocaleString('en-US', { month: 'short' }).toUpperCase()}-${String(subagentNow.getDate()).padStart(2, '0')}, ${subagentNow.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }).replace(':', '-')}`;

    const normalizeProvider = (pStr) => {
        if (!pStr) return null;
        const lower = pStr.toLowerCase();
        if (lower === 'google') return 'Google';
        if (lower === 'deepseek') return 'DeepSeek';
        if (lower === 'openrouter') return 'OpenRouter';
        if (lower === 'nvidia') return 'NVIDIA';
        if (lower === 'mistral') return 'Mistral';
        if (lower === 'ollama') return 'Ollama';
        if (lower === 'inferx') return 'InferX';
        if (lower === 'sensenova') return 'SenseNova';
        if (lower === 'poolside') return 'Poolside';
        if (lower === '9router' || lower === '9Router') return '9router';
        if (lower === 'aihubmix' || lower === 'aihub') return 'AIHubMix';
        if (lower === 'explabs' || lower === 'experientiallabs' || lower === 'experimentallabs') return 'ExpLabs';
        if (lower === 'tokenharbor' || lower === 'token harbor' || lower === 'token_harbor' || lower === 'thk') return 'TokenHarbor';
        if (lower === 'infron') return 'Infron';
        if (lower === 'numes') return 'Numes';
        if (lower === 'apinex' || lower === 'apx') return 'APInex';
        if (lower === 'xkiro' || lower === 'kiro') return 'xKiro';
        if (lower === 'coarena' || lower === 'coarena_ai') return 'CoArena';
        if (lower === 'c_openai' || lower === 'custom_openai' || lower === 'custom (openai)' || lower === 'custom') return 'c_openai';
        return null;
    };

    const envSubagentProvider = normalizeProvider(envSubagentProviderRaw);

    const wildcardSubagentPrompt = "You cannot execute tools. Instead write the action string in chat you WOULD have written, without markdown wrappers. Then wait for systtem response\n";

    // SubAgent Wildcard Tooling: when enabled, flip the wildcardTooling flag
    const subAgentWildcardTooling = mergedSettings?.systemSettings?.subAgentWildcardTooling === true;
    if (subAgentWildcardTooling) {
        mergedSettings.wildcardTooling = !mergedSettings.wildcardTooling;
    }

    const configuredSubAgentModel = mergedSettings?.systemSettings?.CustomSubAgent ? mergedSettings?.systemSettings?.SubAgentModel : null;
    const configuredSubAgentProvider = mergedSettings?.systemSettings?.CustomSubAgent ? mergedSettings?.systemSettings?.SubAgentProvider : null;

    let subAgentCustomModel = null;
    if (configuredSubAgentModel === 'ENV') {
        subAgentCustomModel = envSubagentModel;
        if (envSubagentModel && envSubagentProvider) {
            mergedSettings.aiProvider = envSubagentProvider;
        }
    } else if (configuredSubAgentModel && configuredSubAgentModel !== 'Default') {
        subAgentCustomModel = configuredSubAgentModel;
        if (configuredSubAgentProvider) {
            mergedSettings.aiProvider = configuredSubAgentProvider;
        }
    } else if (envSubagentModel) {
        if (envSubagentProvider) {
            mergedSettings.aiProvider = envSubagentProvider;
        }
    }

    // Custom endpoint: honour the base URL saved alongside the selected sub-agent model
    if (mergedSettings.aiProvider === 'c_openai' || mergedSettings.aiProvider === 'Custom (OpenAI)') {
        const savedSubAgentBase = mergedSettings?.systemSettings?.SubAgentBaseUrl;
        if (savedSubAgentBase) mergedSettings.baseUrlOverride = savedSubAgentBase;
    }

    if (mergedSettings.aiProvider) {
        // When bound to a specific custom endpoint, resolve the key stored for
        // that exact base URL rather than the currently active slot.
        const keyOpts = (mergedSettings.baseUrlOverride && (mergedSettings.aiProvider === 'c_openai' || mergedSettings.aiProvider === 'Custom (OpenAI)'))
            ? { matchBaseUrl: mergedSettings.baseUrlOverride }
            : {};
        const providerApiKey = await getProviderAPIKey(mergedSettings.aiProvider, keyOpts);
        if (providerApiKey) {
            mergedSettings.apiKey = providerApiKey;
        }
    }

    const targetModel = model || subAgentCustomModel || settings?.modelName || settings?.activeModel || savedSettings.activeModel;
    const osDetected = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';

    const isWin = osDetected === 'Windows';
    const subBashActive = isWin && (mergedSettings?.systemSettings?.preferBash !== false) && isBashAvailable();
    let subRunSignature = `Run(command)`;
    let subRunDesc = `Runs ${isWin ? (isPsAvailable() ? `powershell` : `windows CMD`) : `bash`} command`;

    if (subBashActive) {
        const hasPs = isPwshAvailable() || isPsAvailable();
        const fallbackParam = hasPs ? `forcePowershell?=bool` : `forceCwd?=bool`;
        subRunSignature = `Run(command, ${fallbackParam})`;
        subRunDesc = `Runs in git bash. Or force native shell`;
    }

    const maxToolLimit = process.env.MAX_TOOL_LIMIT || '3';
    const lineAnchorOnly = process.env.LINE_ANCHOR_ONLY === 'true' || false;

    const providedToolsSection = `## ACTIONS (path = relative; separator: '/')
In chat Action String \`[action:ActionName(arg1="value1")]\`
Rules:
- You do NOT have & CANNOT execute tools. Instead write the action string in chat you WOULD have written. Then wait for system response
- Max ${maxToolLimit} actions/turn
- JSON escape literal sequences, backslash: \\\\, newLine: \\\\n

#### Communication
- AskUser(question, optionA?="title::description", ...MAX4). Mid task Ambiguity Resolution with user
${isAsync ? `- AskMain(question). Ask parent for clarification/decision` : ''}

#### Web
- WebSearch(query, aiMode?=bool, limit?=3..10). Unknown, recent, fact/docs
- WebScrape(url)

#### Workspace
- ReadFile(path, startLine?, endLine?)
- ReadFolder(path, recurse?=1..3)
- CodeSearch(keyword="regex OR word", path="file/glob, include;!exclude"). Need text or large file? CodeSearch > Large Read${isWorkspaceIndexed(process.cwd()) ? `\n- SemanticSearch(query, limit=2..8, confidence=0.2..0.7)` : ''}
- PatchFile(path, ${lineAnchorOnly ? '' : 'replaceAll?=bool, '}searchContent1=${lineAnchorOnly ? '"^int..int$"' : '"string match OR line anchor"'}, newContent1, ...max15). ALWAYS batch upto 20 searchContent/newContent pairs in ONE PatchFile call for same file edits. ${lineAnchorOnly ? 'Line Anchor search only. Edits in same batch are drift proof' : 'Line Anchor: ^int..int$ syntax, must for large blocks, indentation & escape sequences. replaceAll replaces every search match'}
- WriteFile(path, content). Creates/Overwrites. Exists? PatchFile > WriteFile
- ${subRunSignature}. ${subRunDesc}`.trim();

    const systemInstructionSubAgent = `<system>
Role: Subagent helping the main Agent
**You CANNOT EXECUTE TOOLS. Instead MUST write the action string in chat you WOULD have written. Then wait for system response**
CWD: ${process.cwd()}

${providedToolsSection.trimEnd()}

Main focus: actions and task, not chatting
On completion, provide a detailed summary in Tables/Markdown Format with file modified info. If any task failed report back in detail

Current Time: ${time}
</system>`;

    // Inject wildcard tooling instructions before the task when SubAgent Wildcard Tooling is enabled
    const subagentUserText = subAgentWildcardTooling
        ? `${wildcardSubagentPrompt}Task: ${task}`
        : `Task: ${task}`;

    const subagentHistory = Array.isArray(existingHistory) && existingHistory.length > 0
        ? existingHistory
        : [
            { role: 'user', text: subagentUserText }
        ];

    // If resuming with existing history, append the new task as follow-up instruction
    if (Array.isArray(existingHistory) && existingHistory.length > 0) {
        // Migrate wildcard prompt: strip it from the original first user turn (if present)
        // and inject it on the follow-up instead. startsWith guard makes this idempotent -
        // once removed, it won't be stripped again (no repeated mutation of history).
        const firstUserMsg = subagentHistory.find(m => m.role === 'user');
        if (firstUserMsg && firstUserMsg.text.startsWith(wildcardSubagentPrompt)) {
            firstUserMsg.text = firstUserMsg.text.slice(wildcardSubagentPrompt.length)
                .replace(/^\s*Task:/u, 'Task:');
        }
        const followUpText = subAgentWildcardTooling
            ? `${wildcardSubagentPrompt}Follow-up instruction: ${task}`
            : `Follow-up instruction: ${task}`;
        subagentHistory.push({ role: 'user', text: followUpText });
    }

    let turn = 0;
    let finalAnswer = '';

    while (turn < maxTurns) {
        // Quota Check
        const quotaCheck = await checkQuotaDetailed('subagent', mergedSettings);
        if (!quotaCheck.allowed) {
            throw new Error(quotaCheck.reason || `Budget Exhausted for Provider (${mergedSettings?.aiProvider || 'Subagent'})`);
        }

        if (TERMINATION_SIGNAL) {
            if (settings?.taskId && typeof subagentProgress !== 'undefined') {
                const taskObj = subagentProgress.find(t => t.id === settings.taskId);
                if (taskObj) taskObj.status = 'cancelled';
            }
            if (logCallback) logCallback(`[SUBAGENT CANCELLED] Subagent task was cancelled.`);
            throw new Error('Subagent task was cancelled.');
        }
        if (settings?.taskId && typeof subagentProgress !== 'undefined') {
            const taskObj = subagentProgress.find(t => t.id === settings.taskId);
            if (taskObj && taskObj.status === 'cancelled') {
                if (logCallback) logCallback(`[SUBAGENT CANCELLED] Subagent task was cancelled.`);
                throw new Error('Subagent task was cancelled.');
            }
        }

        const contents = subagentHistory.map(m => ({
            role: m.role === 'user' ? 'user' : 'model',
            parts: [{ text: m.text }]
        }));

        if (logCallback) logCallback(`[Subagent Turn ${turn + 1}]...`);

        const validThinkingLevels = ['Fast', 'Low', 'Medium', 'High'];
        const thinkingOveride = process.env.SUBAGENT_THINKING;

        const thinkingLevelForSubAgents = validThinkingLevels.includes(thinkingOveride)
            ? thinkingOveride
            : 'Low';

        // fs.writeFileSync(`contents_context_subagent.json`, `${JSON.stringify({ contents }, null, 2) }`);

        const response = await generateSimpleContent(
            mergedSettings,
            targetModel,
            contents,
            systemInstructionSubAgent,
            thinkingLevelForSubAgents
        );
        const responseText = response.text || '';
        const cleanResponse = stripTrailingFluffAfterTools(stripLeadingThinking(responseText).trim());
        finalAnswer = cleanResponse;

        if (logCallback) logCallback(`[Subagent Response]\n${cleanResponse}\n`);

        subagentHistory.push({ role: 'agent', text: cleanResponse });

        const toolCalls = detectToolCalls(cleanResponse);
        if (toolCalls.length === 0) {
            break;
        }

        // If subagent called AskMain multiple times in the same turn, combine them
        const askMainCalls = toolCalls.filter(tc => tc.toolName.toLowerCase() === 'askmain' || tc.toolName.toLowerCase() === 'ask_main');
        let processedAskMainInTurn = false;

        let toolResultsStr = '';
        for (const toolCall of toolCalls) {
            if (TERMINATION_SIGNAL) {
                if (settings?.taskId && typeof subagentProgress !== 'undefined') {
                    const taskObj = subagentProgress.find(t => t.id === settings.taskId);
                    if (taskObj) taskObj.status = 'cancelled';
                }
                throw new Error('Subagent task was cancelled.');
            }
            if (settings?.taskId && typeof subagentProgress !== 'undefined') {
                const taskObj = subagentProgress.find(t => t.id === settings.taskId);
                if (taskObj && taskObj.status === 'cancelled') {
                    throw new Error('Subagent task was cancelled.');
                }
            }
            let normalizedToolName = toolCall.toolName.toLowerCase();
            // Alias: models sometimes emit AskUser instead of Ask
            if (normalizedToolName === 'askuser') normalizedToolName = 'ask';

            // Handle AskMain
            if (normalizedToolName === 'askmain' || normalizedToolName === 'ask_main') {
                if (processedAskMainInTurn) continue; // Already processed all AskMain calls in this turn
                processedAskMainInTurn = true;

                let questionText = '';

                if (askMainCalls.length === 1) {
                    const pArgs = parseArgs(askMainCalls[0].args);
                    questionText = pArgs.question || askMainCalls[0].args;
                } else {
                    // Combine multiple AskMain calls into Q1, Q2, etc.
                    questionText = askMainCalls.map((tc, idx) => {
                        const pArgs = parseArgs(tc.args);
                        return `Q${idx + 1}: ${pArgs.question || tc.args}`;
                    }).join('\n');
                }

                if (settings.onAskMain) {
                    if (logCallback) logCallback(`[Executing Tool] AskMain("${questionText}")...`);
                    const answer = await settings.onAskMain(questionText);
                    if (logCallback) logCallback(`[Action Result]\nAnswer from Main Agent: ${answer}\n`);
                    toolResultsStr += `[ACTION RESULT for AskMain]: Answer from Main Agent: ${answer}\n\n`;
                    await incrementUsage('toolSuccess');
                } else {
                    toolResultsStr += `[ACTION RESULT for AskMain]: ERROR: Main agent communication channel not available.\n\n`;
                }
                continue;
            }

            const allowed = allowedTools ? allowedTools.some(t => t.toLowerCase() === normalizedToolName) : true;
            if (!allowed) {
                const errorMsg = `ERROR: Tool [${toolCall.toolName}] is not in the allowed tools list for this subagent.`;
                if (logCallback) logCallback(`[Blocked Tool Call] ${toolCall.toolName} - not allowed\n`);
                toolResultsStr += `${errorMsg}\n\n`;
                continue;
            }

            // Command safety validation & sensitive file read guard for subagents (reuses main agent's onToolApproval policy & popup)
            if (normalizedToolName === 'exec_command' || normalizedToolName === 'execcommand' || normalizedToolName === 'run') {
                if (settings.onToolApproval) {
                    const cmdArg = parseArgs(toolCall.args, ['command', 'background', 'timeout']).command || '';
                    const approvalOpts = settings.subagentTitle ? { subagentName: settings.subagentTitle } : {};
                    let approval = null;
                    let denyReason = 'user';

                    try {
                        const preCheck = await settings.onToolApproval('exec_command', toolCall.args, { ...approvalOpts, checkOnly: true });
                        if (preCheck === 'allow' || preCheck === 'deny') {
                            approval = preCheck;
                            if (preCheck === 'deny') denyReason = 'settings';
                        }
                    } catch (e) { }

                    if (!approval) {
                        approval = await settings.onToolApproval('exec_command', toolCall.args, approvalOpts);
                        if (approval === 'deny') denyReason = 'user';
                    }

                    if (approval === 'deny') {
                        let blockMsg = denyReason === 'settings'
                            ? `DENIED: Command execution blocked by user security policy`
                            : `DENIED: Command execution denied by user`;
                        blockMsg += `. If needed AskUser${isAsync ? '/AskMain' : ''} how to proceed`;
                        if (logCallback) logCallback(`[Blocked Command] ${cmdArg} - ${blockMsg}\n`);
                        toolResultsStr += `[ACTION RESULT]: ${blockMsg}\n\n`;
                        await incrementUsage('toolDenied');
                        continue;
                    }
                }
            } else if (normalizedToolName === 'view_file' || normalizedToolName === 'viewfile' || normalizedToolName === 'readfile') {
                if (settings.onToolApproval) {
                    const parsedArgs = parseArgs(toolCall.args, ['path', 'targetPath', 'file', 'StartLine', 'EndLine', 'start_line', 'end_line', 'startLine', 'endLine', 'offset', 'limit']);
                    const askFilePath = parsedArgs.path || parsedArgs.targetPath || parsedArgs.file || '';
                    if (askFilePath) {
                        const patternList = mergedSettings?.systemSettings?.alwaysAskFiles || '.env, .env.*, *.env';
                        if (matchesPathPattern(askFilePath, patternList)) {
                            const approvalOpts = settings.subagentTitle ? { subagentName: settings.subagentTitle } : {};
                            const approval = await settings.onToolApproval('view_file', toolCall.args, approvalOpts);
                            if (approval === 'deny') {
                                const targetName = path.basename(askFilePath || '.env');
                                let blockMsg = `DENIED: Reading ${targetName} denied by user as sensitive`;
                                blockMsg += `. If needed AskUser${isAsync ? '/AskMain' : ''} how to proceed`;
                                if (logCallback) logCallback(`[Blocked Read] ${askFilePath} - ${blockMsg}\n`);
                                toolResultsStr += `[ACTION RESULT]: ${blockMsg}\n\n`;
                                await incrementUsage('toolDenied');
                                continue;
                            }
                        }
                    }
                }
            }

            // fs.writeFileSync("SUBAGENT-DEBUG.txt", normalizedToolName);
            let label = '';
            if (normalizedToolName === 'web_search' || normalizedToolName === 'websearch') {
                const query = parseArgs(toolCall.args, ['query', 'limit', 'aiMode']).query || '';
                label = `✔ \x1b[95mSearched\x1b[0m: ${query}`;
            }

            else if (normalizedToolName === 'web_scrape' || normalizedToolName === 'webscrape') {
                const url = parseArgs(toolCall.args, ['url']).url || '';
                label = `✔ \x1b[95mScraped\x1b[0m: ${url}`;
            }

            else if (normalizedToolName === 'search_keyword' || normalizedToolName === 'searchkeyword' || normalizedToolName === 'codesearch' || normalizedToolName === 'code_search') {
                const pArgs = parseArgs(toolCall.args, ['keyword', 'path', 'fuzzy', 'subString', 'regex']);
                const keyword = pArgs.keyword || '';
                const keywordPath = pArgs.path || '';
                label = `${keyword ? '✔' : '✘'} \x1b[95mSearched\x1b[0m: ${keyword || 'No Query'}${keywordPath ? ` → ${keywordPath.replaceAll('\\', '/')}` : ''}`;
            }

            else if (normalizedToolName === 'view_file' || normalizedToolName === 'viewfile' || normalizedToolName === 'readfile') {
                const path = parseArgs(toolCall.args, ['path', 'targetPath', 'file', 'StartLine', 'EndLine', 'start_line', 'end_line', 'startLine', 'endLine', 'offset', 'limit']).path || '';
                label = `✔ \x1b[95mRead\x1b[0m: ${path.replaceAll('\\', '/')}`;
            }

            else if (normalizedToolName === 'find_file' || normalizedToolName === 'findfile') {
                const pArgs = parseArgs(toolCall.args, ['basename', 'name', 'path', 'file', 'query']);
                const name = pArgs.basename || pArgs.name || pArgs.path || pArgs.file || pArgs.query || '';
                label = `${name ? '✔' : '✘'} \x1b[95mLocated\x1b[0m: ${name || 'No Query'}`;
            }

            else if (normalizedToolName === 'list_files' || normalizedToolName === 'read_folder' || normalizedToolName === 'readfolder') {
                const path = parseArgs(toolCall.args, ['path', 'recurse', 'include']).path || null;
                const recurse = parseArgs(toolCall.args, ['path', 'recurse', 'include']).recurse || 0;
                label = `${path ? '✔' : '✘'} \x1b[95mBrowsed\x1b[0m: ${path ? `${path.replaceAll('\\', '/')}${recurse > 0 ? `${path.endsWith('/') ? `*${recurse}` : `/*${recurse}`}` : `${path.endsWith('/') ? '' : '/'}`}` : ''}`;
            }

            else if (normalizedToolName === 'write_file' || normalizedToolName === 'writefile') {
                const path = parseArgs(toolCall.args, ['path', 'content']).path || null;
                label = `${path ? '✔' : '✘'} \x1b[95mCreated\x1b[0m: ${path ? `${path.replaceAll('\\', '/')}` : 'No File Changes'}`;
            }

            else if (normalizedToolName === 'update_file' || normalizedToolName === 'updatefile' || normalizedToolName === 'patchfile' || normalizedToolName === 'patch_file') {
                const parsedToolArgs = parseArgs(toolCall.args, ['path', 'replaceAll', 'content', 'searchContent*', 'replaceContent*', 'newContent*']);
                const path = parsedToolArgs.path || null;
                const hasLineAnchor = Object.entries(parsedToolArgs).some(([k, v]) => k.startsWith('searchContent') && isLineAnchor(v));
                const sep = hasLineAnchor ? '፡' : ':';
                label = `${path ? '✔' : '✘'} \x1b[95mEdited\x1b[0m${sep} ${path ? `${path.replaceAll('\\', '/')}` : 'No File Changes'}`;
            }

            else if (normalizedToolName === 'exec_command' || normalizedToolName === 'execcommand' || normalizedToolName === 'run') {
                const command = parseArgs(toolCall.args, ['command', 'background', 'timeout']).command || null;
                label = `${command ? '✔' : '✘'} \x1b[95mExecuted\x1b[0m: ${command ? command.slice(0, 100) + (command.length > 100 ? '...' : '') : 'No Command'}`;
            }

            else if (normalizedToolName === 'file_map' || normalizedToolName === 'filemap') {
                const path = parseArgs(toolCall.args, ['path']).path || '';
                label = `${path ? '✔' : '✘'} \x1b[95mIndexed\x1b[0m: ${path ? `${path.replaceAll('\\', '/')}` : 'File Not Found'}`;
            }

            else if (normalizedToolName === 'await') {
                const { time } = parseArgs(toolCall.args, ['time', 'timeout', 'seconds', 'sec']);
                let sec = parseFloat(time) || 0;
                if (sec < 10) sec = 10;
                if (sec > 180) sec = 180;
                const formatTime = (s) => {
                    if (s >= 60) {
                        const m = Math.floor(s / 60);
                        const rem = s % 60;
                        return `${m}m${rem > 0 ? ` ${rem}s` : ''}`;
                    }
                    return `${s}s`;
                };
                label = `✔ \x1b[95mAwaiting\x1b[0m → ${formatTime(sec)}`;
            } else {
                const displayLabel = TOOL_LABELS[normalizedToolName] || toolCall.toolName;
                const detail = getToolDetail(normalizedToolName, toolCall.args);
                label = `✔ \x1b[95m${displayLabel}\x1b[0m${detail ? `: ${detail}` : ''}`;
            }

            if (settings.onVisualFeedback && label) {
                settings.onVisualFeedback(label);
            }

            if (logCallback) logCallback(`[Executing Tool] ${toolCall.toolName}(${toolCall.args})...`);

            try {
                const result = await dispatchTool(toolCall.toolName, toolCall.args, { ...settings, mode: 'Flux' });
                if (logCallback) logCallback(`[Action Result]\n${result}\n`);

                const rawResult = (result || '').toString()
                    .replaceAll('═'.repeat(88), '='.repeat(35))
                    .replaceAll('[UI_CONTEXT]', '');
                let processedResult = rawResult;
                if (processedResult.includes('[[VERIFIED]]')) {
                    processedResult = processedResult.replace(/\[\[VERIFIED\]\][\s\S]*?\[\[\/VERIFIED\]\]/g, '[SYSTEM NOTE]: Patch Block matched & applied successfully. Large Block omitted to save tokens.\n');
                }

                let aiContent;
                if ((normalizedToolName === 'write_file' || normalizedToolName === 'writefile') && !processedResult.startsWith('ERROR:')) {
                    const cleanText = processedResult.replace(/^\[\[SAME\]\]\s*\r?\n?/, '');
                    const tildeNoteMatch = cleanText.match(/\n\s*(\[Note:\s*'~'\s*resolved\s*to\s*user\s*home\s*directory[\s\S]*?\])\s*$/);
                    const tildeSuffix = tildeNoteMatch ? `\n\n${tildeNoteMatch[1]}` : '';
                    if (/- Stats:.*\r?\nOld File contents:/s.test(cleanText)) {
                        // Overwrite: keep header + old content, strip Content Preview and new content
                        const contentPreviewIdx = cleanText.search(/^- Content Preview:/m);
                        const trimmed = contentPreviewIdx !== -1 ? cleanText.slice(0, contentPreviewIdx).trimEnd() : cleanText;
                        aiContent = `[ACTION RESULT]: ${trimmed}\n\n[Old file content for reversal reference. Replaced with new write request]${tildeSuffix}`;
                    } else {
                        // New file write: just header + stats, no content echoing
                        const lines = cleanText.split(/\r?\n/);
                        const successLines = lines.filter(l => l.startsWith('File ') || l.trim().startsWith('- Stats:'));
                        const headerPart = successLines.length > 0 ? successLines.join('\n') : lines.slice(0, 2).join('\n');
                        aiContent = `[ACTION RESULT]: ${headerPart}${tildeSuffix}`;
                    }
                } else if (processedResult.startsWith('[[SAME]]')) {
                    const cleanText = processedResult.replace(/^\[\[SAME\]\]\s*\r?\n?/, '');
                    const lines = cleanText.split(/\r?\n/);
                    const successLines = lines.filter(l => l.startsWith('File ') || l.trim().startsWith('- Stats:'));
                    const headerPart = successLines.length > 0 ? successLines.join('\n') : lines.slice(0, 2).join('\n');
                    aiContent = `[ACTION RESULT]: ${headerPart}`;
                } else {
                    aiContent = `[ACTION RESULT]: ${processedResult}`;
                }

                toolResultsStr += `${aiContent}\n\n`;
                await incrementUsage('toolSuccess');
            } catch (e) {
                const errorMsg = `ERROR: Execution failed for [${toolCall.toolName}]: ${e.message}`;
                if (logCallback) logCallback(`[Tool Error] ${errorMsg}\n`);
                toolResultsStr += `[ACTION RESULT]: ${errorMsg}\n\n`;
                await incrementUsage('toolFailure');
            }
        }

        let steerAppendText = '';
        if (settings?.taskId && typeof subagentProgress !== 'undefined') {
            const taskObj = subagentProgress.find(t => t.id === settings.taskId);
            if (taskObj && taskObj.pendingSteerMessages && taskObj.pendingSteerMessages.length > 0) {
                const steerMsgs = [...taskObj.pendingSteerMessages];
                taskObj.pendingSteerMessages = [];
                for (const steerMsg of steerMsgs) {
                    steerAppendText += `\n\n[STEERING INSTRUCTION FROM MAIN AGENT]: ${steerMsg}`;
                    if (logCallback) logCallback(`[Subagent Steered] ${steerMsg}`);
                }
            }
        }

        const combinedUserText = (toolResultsStr.trim() + steerAppendText).trim();
        subagentHistory.push({ role: 'user', text: combinedUserText });
        turn++;
    }
    // fs.writeFileSync("SUBAGENT_DEBUG.txt", finalAnswer);

    if (settings?.onHistoryUpdate && typeof settings.onHistoryUpdate === 'function') {
        settings.onHistoryUpdate(subagentHistory);
    }

    // Automatic result truncation for subagent history to conserve tokens across turns
    if (mergedSettings?.systemSettings?.autoTruncateResults) {
        for (let i = 0; i < subagentHistory.length; i++) {
            const m = subagentHistory[i];
            const fullTextStr = m.text || '';
            if (!fullTextStr.startsWith('[ACTION RESULT]: ') && !fullTextStr.startsWith('[TOOL RESULT]: ')) {
                continue;
            }
            if (
                fullTextStr.startsWith('[ACTION RESULT]: Goal') ||
                fullTextStr.includes('[ACTION RESULT]: ...Old result truncated') ||
                fullTextStr.includes('[ACTION RESULT]: Diff result ') ||
                fullTextStr.startsWith('[ACTION RESULT]: USER CHOOSE') ||
                fullTextStr.startsWith('[ACTION RESULT]: Skill:') ||
                fullTextStr.startsWith('[ACTION RESULT]: DOCs:') ||
                fullTextStr.startsWith('[ACTION RESULT]: Markdown parsed') ||
                fullTextStr.startsWith('[ACTION RESULT]: Search results for [') ||
                fullTextStr.startsWith('[ACTION RESULT]: AI Mode temporarily failed') ||
                fullTextStr.startsWith('[ACTION RESULT]: Background subagent started. Task ID:') ||
                fullTextStr.startsWith('[ACTION RESULT]: Subagent task') ||
                /^\[ACTION RESULT\]: File \[.*?\] saved/s.test(fullTextStr)
            ) {
                continue;
            }

            if (mergedSettings?.systemSettings?.overwriteProtection !== false) {
                const fileUpdateMatch = fullTextStr.match(/^\[ACTION RESULT\]:\s*File\s*\[(.*?)\]\s*updated(?:\s+with\s+some\s+blocks\s+failed)?\.\s*(?:\[(\d+\/\d+)\]\s*blocks\s*applied\.)?([\s\S]*)$/);
                if (fileUpdateMatch) {
                    try {
                        const rawFilePath = fileUpdateMatch[1];
                        const blocksInfo = fileUpdateMatch[2] || '';
                        const rawDiffBody = fileUpdateMatch[3] || '';
                        const fileName = path.basename(rawFilePath);

                        let polished = rawDiffBody.replace('[DIFF_START]', '');
                        polished = polished.replace(/\[DIFF_END\](?=[^\[]*$)/, '');
                        polished = polished
                            .split(/\r?\n/)
                            .filter(line => {
                                const trimmed = line.trim();
                                return trimmed.startsWith('-') || trimmed.startsWith('+') || trimmed.startsWith('@@');
                            })
                            .join('\n')
                            .trim();

                        let totalAdded = 0;
                        let totalRemoved = 0;
                        const hunkHeaderMatches = rawDiffBody.matchAll(/@@\s*([^@]+?)\s*@@/g);
                        for (const match of hunkHeaderMatches) {
                            const headerContent = match[1];
                            const addMatch = headerContent.match(/\+(\d+)/);
                            const removeMatch = headerContent.match(/-(\d+)/);
                            if (addMatch) totalAdded += parseInt(addMatch[1], 10);
                            if (removeMatch) totalRemoved += parseInt(removeMatch[1], 10);
                        }

                        const changeParts = [];
                        if (totalAdded > 0) changeParts.push(`+${totalAdded}`);
                        if (totalRemoved > 0) changeParts.push(`-${totalRemoved}`);
                        const changedCount = changeParts.length > 0 ? ` Total ${changeParts.join(' ')} changes.` : '';

                        const backupDir = path.join(DATA_DIR, 'DiffBackups');
                        if (!fs.existsSync(backupDir)) {
                            fs.mkdirSync(backupDir, { recursive: true });
                        }
                        const timeSuffix = String(Date.now()).slice(-5);
                        const randomHash = crypto.randomBytes(2).toString('hex');
                        const backupFileName = `${fileName}-diff-${timeSuffix}-${randomHash}.txt`;
                        const backupFilePath = path.join(backupDir, backupFileName);
                        fs.writeFileSync(backupFilePath, polished, 'utf8');

                        const displayBackupPath = `${DATA_DIR.replaceAll('\\', '/').replace(os.homedir().replaceAll('\\', '/'), '~')}/DiffBackups/${backupFileName}`;
                        const blocksSuffix = blocksInfo ? ` ${blocksInfo} blocks.` : '';
                        subagentHistory[i] = {
                            ...m,
                            text: `[ACTION RESULT]: Diff result ${fileName} saved in '${displayBackupPath}'.${blocksSuffix}${changedCount}`
                        };
                        continue;
                    } catch (err) {
                        // Fallback to default truncation if file save fails
                    }
                }
            }

            subagentHistory[i] = {
                ...m,
                text: '[ACTION RESULT]: ...Old result truncated to save tokens'
            };
        }

        // Notify listener of the finalized truncated history
        if (settings?.onHistoryUpdate && typeof settings.onHistoryUpdate === 'function') {
            settings.onHistoryUpdate(subagentHistory);
        }
    }

    return finalAnswer;
};
