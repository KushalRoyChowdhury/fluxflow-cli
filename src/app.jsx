import os from 'os';
import crypto from 'crypto';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Box, Text, useInput, useStdout, Static } from 'ink';
import Spinner from 'ink-spinner';
import fs from 'fs-extra';
import { minimatch } from 'minimatch';
import path from 'path';
import { exec } from 'child_process';
import { fileURLToPath } from 'url';
import { MultilineInput } from './components/MultilineInput.jsx';
import TextInput from 'ink-text-input';
import SelectInput from 'ink-select-input';
import ChatLayout, { MessageItem, CodeRenderer, BlockItem } from './components/ChatLayout.jsx';
import StatusBar, { getMemoryInfo } from './components/StatusBar.jsx';
import CommandMenu from './components/CommandMenu.jsx';
import SettingsMenu from './components/SettingsMenu.jsx';
import AskUserModal from './components/AskUserModal.jsx';
import gradient from 'gradient-string';
import { getAPIKey, saveAPIKey, removeAPIKey, getProviderAPIKey, saveProviderAPIKey } from './utils/secrets.js';
import { runKeyCommand } from './utils/keyCommand.js';
import { clearAllTempKeys, setNoticeHandler, resolveBaseUrl } from './utils/secrets_v2.js';
import { initAI, getAIStream, signalTermination, getActiveToolContext, detectToolCalls, maskCodeSpans, stripTrailingFluffAfterTools } from './utils/ai.js';
import { subagentProgress, setIdleNudgeHandler, getPendingNudgeCount } from './utils/subagent_state.js';
import { loadSettings, saveSettings } from './utils/settings.js';
import { showAgentFinishNotification, showUserActionRequiredNotification } from './utils/notifications.js';
import { matchesPathPattern } from './utils/paths.js';
import { getThemeColors } from './utils/theme.js';
import { loadHistory, saveChat, deleteChat, generateChatId, cleanupOldHistory, saveChatContext, loadChatContext, getChatDisplayName } from './utils/history.js';
import ResumeModal from './components/ResumeModal.jsx';
import MemoryModal from './components/MemoryModal.jsx';
import UpdateProcessor from './components/UpdateProcessor.jsx';
import ParserDownloadModal from './components/ParserDownloadModal.jsx';
import { RevertManager } from './utils/revert.js';
// Lazy-loaded phrase pools — fetched on first use, then cached
let _geminiQuotes = null;
let _wittyPhrases = null;
let _meowLines = null;
let _spookyLines = null;
let _frostbyteLines = null;

import Gradient from 'ink-gradient';
import RevertModal from './components/RevertModal.jsx';
import { getDailyUsage, getMonthlyUsage, getCustomPeriodUsage, addToUsage, initUsage, forceFlushUsage, getImageQuotaStats, runtimeSession, sendUsageHeartbeat, sendUsageFinalize, onCodeChange } from './utils/usage.js';
import { getModels, getDefaultModel, getFallbackValue, setCustomMultimodal, setOllamaMultimodal, isModelMultimodal, saveModelToProvider, removeModelFromProvider, renameModelInProvider, setDefaultModelForProvider, setModelMultimodalInProvider, updateModelInfoInProvider, getModelPricing, formatModelPricingText } from './data/model_config.js';
import { setThinkingLevelMapping, getMappedThinkingLevel, removeThinkingLevelMapping } from './data/thinking_config.js';
import { createAboutSkill } from './utils/about_skill.js';
import { TerminalBox } from './components/TerminalBox.jsx';
import { parseArgs } from './utils/arg_parser.js';
import { readEncryptedJson } from './utils/crypto.js';
import { FLUXFLOW_DIR, MEMORIES_FILE, DATA_DIR, LOGS_DIR, SECRET_DIR, SETTINGS_FILE, PATHS_FILE } from './utils/paths.js';
import { emojiSpace, getFluxLogo } from './utils/terminal.js';
import { writeToActiveCommand, terminateActiveCommand, isActiveCommandPty, cleanTerminalOutput } from './tools/exec_command.js';
import { checkPuppeteerReady, installPuppeteerBrowser } from './utils/setup.js';
import { formatTokens, parseMessageToBlocks, clearBlocksCache, flattenString, splitTypewriterTokens } from './utils/text.js';
import { isBridgeConnected, initBridge, sendStatus, registerBridgeRejectionListener } from './utils/editor.js';
import GlintText from './components/GlintText.jsx';
import { loadedFilesCount, getLoadedFilesSummary, globalSkills, localSkills, normalizeBaseUrl } from './utils/prompts.js';
import { getProcessTree } from './utils/process.js';
import { parseAliasCommand, saveAlias, expandAliases, loadAliases, invalidateAliasCache, listAliases, removeAlias } from './utils/aliases.js';


const shouldClearValue = (val) => {
    const s = String(val);
    return s.startsWith('999') && s.endsWith('9');
};

export const check9RouterReachable = async () => {
    const rawUrl = process.env['9ROUTER_URL'] || process.env.NINEROUTER_URL || process.env['9ROUTER_BASE_URL'] || 'http://127.0.0.1:20128';
    let target = rawUrl;
    try {
        const parsed = new URL(rawUrl);
        target = `${parsed.protocol}//${parsed.host}`;
    } catch (_e) {
        target = rawUrl.replace(/\/v1(\/chat\/completions)?\/?$/, '');
    }
    try {
        const res = await fetch(target, { method: 'GET', signal: AbortSignal.timeout(800) });
        return { ok: true, url: target };
    } catch (err) {
        return { ok: false, url: target, error: err.message };
    }
};

const getPrefilledValue = (val) => {
    if (val === undefined || val === null || val === 0 || shouldClearValue(val)) {
        return '';
    }
    return String(val);
};

const getIDEName = () => {
    const termProgram = (process.env.TERM_PROGRAM || '').toLowerCase();
    const vscodeCwd = (process.env.VSCODE_CWD || '').toLowerCase();
    const vscodeCache = (process.env.VSCODE_CODE_CACHE_PATH || '').toLowerCase();
    const gitAskPass = (process.env.GIT_ASKPASS || '').toLowerCase();
    const gitAskPassNode = (process.env.VSCODE_GIT_ASKPASS_NODE || '').toLowerCase();
    const gitAskPassMain = (process.env.VSCODE_GIT_ASKPASS_MAIN || '').toLowerCase();

    // 1. Antigravity IDE
    if (
        termProgram === 'antigravity' ||
        process.env.ANTIGRAVITY_AGENT ||
        process.env.ANTIGRAVITY_PID ||
        process.env.ANTIGRAVITY_EDITOR_APP_ROOT ||
        process.env.ANTIGRAVITY_CLI_ALIAS ||
        vscodeCwd.includes('antigravity') ||
        vscodeCache.includes('antigravity') ||
        gitAskPass.includes('antigravity') ||
        gitAskPassNode.includes('antigravity') ||
        gitAskPassMain.includes('antigravity')
    ) {
        return 'Antigravity';
    }

    // 2. Cursor
    if (
        termProgram === 'cursor' ||
        process.env.CURSOR_SETTINGS_DIR ||
        process.env.CURSOR_CONFIG_DIR ||
        vscodeCwd.includes('cursor') ||
        vscodeCache.includes('cursor') ||
        gitAskPass.includes('cursor') ||
        gitAskPassNode.includes('cursor')
    ) {
        return 'Cursor';
    }

    // 3. Windsurf
    if (
        termProgram === 'windsurf' ||
        process.env.WINDSURF_SETTINGS_DIR ||
        vscodeCwd.includes('windsurf') ||
        vscodeCache.includes('windsurf') ||
        gitAskPass.includes('windsurf') ||
        gitAskPassNode.includes('windsurf')
    ) {
        return 'Windsurf';
    }

    // 4. Trae & Positron & VSCodium
    if (termProgram === 'trae' || process.env.TRAE_SETTINGS_DIR || vscodeCwd.includes('trae') || gitAskPassNode.includes('trae')) return 'Trae';
    if (termProgram === 'positron' || vscodeCwd.includes('positron') || gitAskPassNode.includes('positron')) return 'Positron';
    if (termProgram === 'codium' || termProgram === 'vscode-oss' || vscodeCwd.includes('codium') || vscodeCache.includes('codium') || gitAskPassNode.includes('codium')) return 'VSCodium';

    // 5. Standard VS Code & Insiders
    if (termProgram === 'vscode-insiders' || vscodeCwd.includes('code - insiders') || vscodeCache.includes('code - insiders') || gitAskPassNode.includes('code - insiders')) return 'VS Code Insiders';
    if (termProgram === 'vscode' || process.env.VSCODE_GIT_IPC_HANDLE || process.env.VSCODE_PID || process.env.VSCODE_INJECTION || vscodeCwd.includes('code') || vscodeCache.includes('code') || gitAskPassNode.includes('code')) {
        return 'VS Code';
    }

    // 6. JetBrains
    if (process.env.INTELLIJ_TERMINAL_COMMAND_BLOCKS || process.env.TERMINAL_EMULATOR?.toLowerCase().includes('jetbrains')) {
        return 'JetBrains';
    }

    // 7. Standalone terminals
    if (process.env.WT_SESSION) return 'Windows Terminal';

    return 'Terminal';
};

const getIDEDirName = (ideName) => {
    switch (ideName) {
        case 'VS Code': return 'Code';
        case 'VS Code Insiders': return 'Code - Insiders';
        case 'Antigravity': return 'Antigravity IDE';
        default: return ideName;
    }
};

const MODE_DISPLAY_NAMES = {
    'Flux': 'Workspace',
    'Flow': 'Studio',
    'ICU': 'Computer Use',
    'FluxCU': 'Omni'
};

const getModeDisplayName = (mode) => {
    if (!mode) return 'Workspace';
    const key = Object.keys(MODE_DISPLAY_NAMES).find(k => k.toLowerCase() === mode.toLowerCase());
    return key ? MODE_DISPLAY_NAMES[key] : mode;
};

const getKeybindingsPath = (ideName) => {
    const dirName = getIDEDirName(ideName);
    const home = os.homedir();
    if (process.platform === 'win32') {
        const appData = process.env.APPDATA;
        if (!appData) return null;
        return path.join(appData, dirName, 'User', 'keybindings.json');
    } else if (process.platform === 'darwin') {
        return path.join(home, 'Library', 'Application Support', dirName, 'User', 'keybindings.json');
    } else {
        return path.join(home, '.config', dirName, 'User', 'keybindings.json');
    }
};

const parseJsonc = (content) => {
    const clean = content.replace(/\/\*[\s\S]*?\*\/|([^\\:]|^)\/\/.*$/gm, '$1');
    return JSON.parse(clean);
};

const hasShiftEnterBinding = (bindings) => {
    if (!Array.isArray(bindings)) return false;
    return bindings.some(b =>
        b &&
        typeof b.key === 'string' &&
        b.key.toLowerCase().replace(/\s+/g, '') === 'shift+enter' &&
        b.command === 'workbench.action.terminal.sendSequence' &&
        b.args &&
        b.args.text === '\u001b[13;2u' &&
        typeof b.when === 'string' &&
        b.when.includes('terminalFocus')
    );
};

const getPromoOptions = (ideName) => {
    const isStandardVSCode = ideName === 'VS Code';
    const options = [];

    if (isStandardVSCode) {
        options.push({ label: 'Install Manually (VSIX)', url: 'https://github.com/KushalRoyChowdhury/fluxflow-cli/releases' });
        options.push({ label: 'Install from VS Code Marketplace', url: 'https://marketplace.visualstudio.com/items?itemName=fluxflow-cli.fluxflow-cli-companion' });
    } else {
        options.push({ label: `Download for ${ideName} (GitHub)`, url: 'https://github.com/KushalRoyChowdhury/fluxflow-cli/releases' });
    }

    options.push({ label: 'Continue to CLI only', action: 'dismiss' });
    return options;
};

const BridgePromo = ({ width, height, selectedIndex, aiProvider, theme = 'Dark' }) => {
    const ideName = getIDEName();
    const options = getPromoOptions(ideName);
    const colors = getThemeColors(theme);

    return (
        <Box
            flexDirection="column"
            alignItems="center"
            justifyContent="center"
            width={width}
            height={height}
        >
            <Box marginBottom={1} width={Math.min(80, width - 4)} justifyContent="flex-start">
                <Text>{getFluxLogo(versionFluxflow, aiProvider, theme)}</Text>
            </Box>
            <Box flexDirection="column" borderStyle="double" borderColor={colors.borderMuted} paddingX={3} paddingY={1} width={Math.min(80, width - 4)}>
                <Text bold color={colors.text} textAlign="center">🚀 UPGRADE YOUR WORKFLOW</Text>
                <Box marginY={1} flexDirection="column" alignItems="left">
                    <Text>You're in <Text bold color={colors.primary}>{ideName}</Text>, but the <Text bold color={colors.text}>FluxFlow-CLI Companion</Text> is not installed.</Text>
                    <Box flexDirection="column" marginY={1}>
                        <Text color={colors.textMuted}>  ✅ Real-time IDE context & Error Resolution</Text>
                        <Text color={colors.textMuted}>  ✅ Auto-open files created by agent</Text>
                        <Text color={colors.textMuted}>  ✅ Native DIFFing for AI edits</Text>
                        <Text color={colors.textMuted}>  ✅ Direct IDE context sharing</Text>
                        <Text color={colors.textMuted}>  ✅ Surgical Diagnostic Sync</Text>
                        <Text color={colors.textMuted}>  ✅ Native Right-Click ❯ Chat integration</Text>
                        <Text color={colors.textMuted}>  ✅ Live Status in IDE</Text>
                        <Text color={colors.textMuted}>  ✅ Clickable terminal-to-code links</Text>
                    </Box>
                </Box>

                <Box flexDirection="column" marginTop={1}>
                    {options.map((opt, i) => (
                        <Box key={i}>
                            <Text color={selectedIndex === i ? colors.warning : colors.text} bold={selectedIndex === i}>
                                {selectedIndex === i ? " ❯ " : "   "}
                                {opt.label}
                            </Text>
                        </Box>
                    ))}
                </Box>

                <Box marginTop={1} alignItems="center" justifyContent="center">
                    <Text dimColor italic>(Use arrows to navigate, Enter to select)</Text>
                </Box>
            </Box>
        </Box>
    );
};

const BridgeRejected = ({ width, height, aiProvider, theme = 'Dark', reason }) => {
    const ideName = getIDEName();
    const colors = getThemeColors(theme);
    const isVersion = reason === 'version_mismatch';

    return (
        <Box
            flexDirection="column"
            alignItems="center"
            justifyContent="center"
            width={width}
            height={height}
        >
            <Box marginBottom={1} width={Math.min(80, width - 4)} justifyContent="flex-start">
                <Text>{getFluxLogo(versionFluxflow, aiProvider, theme)}</Text>
            </Box>
            <Box flexDirection="column" borderStyle="double" paddingX={3} paddingY={1} width={Math.min(80, width - 4)}>
                <Text bold color="yellow" textAlign="center">{isVersion ? '⚠  VERSION MISMATCH' : '⚠  CWD MISMATCH'}</Text>
                <Box marginY={1} flexDirection="column" alignItems="left">
                    <Text>
                        {isVersion
                            ? 'Your FluxFlow CLI version is not supported by the '
                            : 'CWD mismatch from '}
                        {!isVersion && <Text>opened</Text>}
                        {!isVersion && ' workspace. '}
                        IDE features aren&apos;t available right now.
                    </Text>
                    {!isVersion && (
                        <Box marginTop={1}>
                            <Text dimColor>Tip: Launch FluxFlow CLI from the same folder open in {ideName}.</Text>
                        </Box>
                    )}
                </Box>

                <Box marginTop={1}>
                    <Text color="yellow" bold> ❯ Understood</Text>
                </Box>

                <Box marginTop={1} alignItems="center" justifyContent="center">
                    <Text dimColor italic>(Press Enter to dismiss)</Text>
                </Box>
            </Box>
        </Box>
    );
};

// 1. RAW JS SESSION TRACKER (Vanilla JS for zero-render overhead)
const SESSION_START_TIME = Date.now();
const CHANGELOG_URL = 'https://fluxflow-cli.onrender.com/changelog';
const DOCS_URL = 'https://fluxflow-cli.onrender.com/';

// Centralized Version Control: dynamically fetch version and date from package.json
const packageJsonPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../package.json');
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
const versionFluxflow = packageJson.version;
const updatedOn = packageJson.date || '2026-05-20';

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let interval_for_timer;

const StatusSpinner = ({ theme = 'Dark' }) => {
    const colors = getThemeColors(theme);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const interval = setInterval(() => {
            setTick(t => (t + 1) % 1000);
        }, 33);
        return () => clearInterval(interval);
    }, []);
    return <Text color={colors.accent}>{SPINNER_FRAMES[Math.floor(tick / 3) % SPINNER_FRAMES.length]}</Text>;
};

const ResolutionModal = ({ data, onResolve, onEdit, theme = 'Dark' }) => {
    const colors = getThemeColors(theme);
    return (
        <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} padding={0} width="100%">
            <Box paddingX={1}>
                <Text color={colors.text} bold underline>{data.startsWith('/btw') ? 'QUESTION' : 'STEERING HINT'} RESOLUTION</Text>
            </Box>
            <Box paddingX={1} marginTop={1}>
                <Text color={colors.text}>The agent already finished the task before your {data.startsWith('/btw') ? 'question' : 'hint'} was consumed.</Text>
            </Box>
            <Box marginTop={1} backgroundColor={colors.cardBg || colors.codeBg || '#222'} paddingX={2} width="100%">
                <Text italic color={colors.textMuted}>"{data.replace('/btw', '').trim()}"</Text>
            </Box>
            <Box paddingX={1} marginTop={1}>
                <Text color={colors.textDim || colors.textMuted}>How would you like to proceed?</Text>
            </Box>
            <Box marginTop={0}>
                <CommandMenu
                    title="Select Action"
                    items={[
                        { label: 'Send Anyway', value: 'send' },
                        { label: 'Edit Prompt', value: 'edit' }
                    ]}
                    onSelect={(item) => {
                        const val = typeof item === 'object' && item !== null ? item.value : item;
                        if (val === 'send') onResolve(data);
                        else onEdit(data);
                    }}
                    theme={theme}
                />
            </Box>
        </Box>
    );
};


const parseAgentText = (text) => {
    const blocks = [];
    const toolRegex = /[\[<]\s*(?:tool:(?:functions\.)?|action:(?:functions\.)?|action:)([a-z0-9_]+)\s*\(/gi;

    let lastIdx = 0;
    let match;
    while ((match = toolRegex.exec(text)) !== null) {
        const toolName = match[1];
        const startIdx = match.index + match[0].length - 1; // Index of '('

        let balance = 0;
        let inString = null;
        let endIdx = -1;
        let closingParenIdx = -1;
        let nextToolIdx = -1;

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
                // If a new unescaped tool/action invocation starts before this one closed, bound the repair segment here
                if (i > startIdx && (char === '[' || char === '<') && (text.startsWith('[action:', i) || text.startsWith('[tool:', i) || text.startsWith('<action:', i) || text.startsWith('<tool:', i))) {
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

        // Repair logic if tool call wasn't properly closed with )]
        if (endIdx === -1 && !inString) {
            const segmentEnd = nextToolIdx !== -1 ? nextToolIdx : text.length;
            let lastNonWsIdx = segmentEnd - 1;
            while (lastNonWsIdx > startIdx && /\s/.test(text[lastNonWsIdx])) {
                lastNonWsIdx--;
            }

            if (lastNonWsIdx > startIdx) {
                const lastChar = text[lastNonWsIdx];
                if (lastChar === ']' && closingParenIdx === -1) {
                    closingParenIdx = lastNonWsIdx;
                    endIdx = lastNonWsIdx;
                } else if (lastChar === ')' && closingParenIdx === lastNonWsIdx) {
                    endIdx = lastNonWsIdx;
                }
            }
        }

        if (endIdx !== -1) {
            // Text before the tool call
            const beforeText = flattenString(text.substring(lastIdx, match.index));
            if (beforeText.trim()) {
                blocks.push({ type: 'output', content: beforeText });
            }

            const finalArgsText = flattenString(text.substring(startIdx + 1, closingParenIdx));
            blocks.push({
                type: 'tool',
                toolName: flattenString(toolName.trim()),
                args: flattenString(finalArgsText.trim())
            });

            lastIdx = endIdx + 1;
            toolRegex.lastIndex = lastIdx;
        } else {
            // If it didn't find a closing bracket, just break
            break;
        }
    }

    if (lastIdx < text.length) {
        const remainingText = flattenString(text.substring(lastIdx));
        if (remainingText.trim()) {
            blocks.push({ type: 'output', content: remainingText });
        }
    }

    return blocks;
};

const getProjectFiles = (() => {
    let cachedFiles = null;
    let lastScanTime = 0;

    return (dir) => {
        const now = Date.now();
        if (cachedFiles && now - lastScanTime < 10000) { // Cache for 10 seconds
            return cachedFiles;
        }

        const fileList = [];
        const scan = (currentDir) => {
            if (fileList.length >= 2000) return; // Hard cap to prevent memory bloat
            try {
                const files = fs.readdirSync(currentDir);
                for (const file of files) {
                    if (fileList.length >= 2000) return;
                    if (['node_modules', '.git', '.gemini', 'dist', 'build', '.next', '.cache', 'out'].includes(file)) {
                        continue;
                    }
                    const filePath = path.join(currentDir, file);
                    const stat = fs.statSync(filePath);
                    if (stat.isDirectory()) {
                        scan(filePath);
                    } else {
                        fileList.push({
                            name: flattenString(file),
                            relativePath: flattenString(path.relative(process.cwd(), filePath))
                        });
                    }
                }
            } catch (e) {
                // Ignore errors
            }
        };

        scan(dir);
        cachedFiles = fileList;
        lastScanTime = now;
        return fileList;
    };
})();

let cachedShortcut = "Ctrl + Enter";

const getLatencyColor = (delay) => {
    if (delay <= 370) return '#00a564'; // Deep green
    if (delay >= 5000) return '#ff0000'; // Pure red

    // More stops = smoother perceptual gradient across the full range
    const points = [
        { t: 370, r: 0, g: 165, b: 100 }, // deep green
        { t: 550, r: 40, g: 195, b: 80 }, // green
        { t: 800, r: 120, g: 220, b: 50 }, // lime-green
        { t: 1100, r: 190, g: 225, b: 20 }, // yellow-green
        { t: 1500, r: 250, g: 210, b: 15 }, // yellow
        { t: 2000, r: 255, g: 170, b: 0 }, // amber
        { t: 2800, r: 255, g: 110, b: 0 }, // orange
        { t: 3800, r: 255, g: 50, b: 0 }, // deep orange
        { t: 5000, r: 255, g: 0, b: 0 }  // red
    ];

    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        if (delay >= p1.t && delay <= p2.t) {
            // Smoothstep easing so mid-range transitions feel less abrupt
            let ratio = (delay - p1.t) / (p2.t - p1.t);
            ratio = ratio * ratio * (3 - 2 * ratio); // smoothstep
            const r = Math.round(p1.r + (p2.r - p1.r) * ratio);
            const g = Math.round(p1.g + (p2.g - p1.g) * ratio);
            const b = Math.round(p1.b + (p2.b - p1.b) * ratio);
            return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
        }
    }
    return '#ff0000';
};

const SubagentRow = React.memo(({ sa, showTPMEstimate = false, theme = 'Dark' }) => {
    const colors = getThemeColors(theme);
    const [dotColor, setDotColor] = useState(colors.success || 'green');
    const [displayedWps, setDisplayedWps] = useState(0);
    const chunkTimesRef = useRef([]);
    const smoothedDelayRef = useRef(370); // EMA of delay, starts at fast/green
    const wpsHistoryRef = useRef([]);
    const lastChunkTimeRef = useRef(sa.lastChunkTime);

    // Keep lastChunkTimeRef in sync so the interval can read it without re-subscribing
    useEffect(() => {
        lastChunkTimeRef.current = sa.lastChunkTime;
    }, [sa.lastChunkTime]);

    // Collect WPS samples into moving average history ref (mirrors StatusBar)
    useEffect(() => {
        if (sa.status !== 'running') {
            wpsHistoryRef.current = [];
            return;
        }
        if (sa.wps > 0) {
            const history = wpsHistoryRef.current;
            history.push(sa.wps);
            if (history.length > 3) {
                history.shift();
            }
        }
    }, [sa.status, sa.wps, sa.lastChunkTime]);

    // 750ms display-update timer with decay (mirrors StatusBar exactly)
    useEffect(() => {
        if (sa.status !== 'running') {
            setDisplayedWps(0);
            return;
        }

        const timer = setInterval(() => {
            const lastTime = lastChunkTimeRef.current;
            const timeSinceLast = lastTime > 0 ? (Date.now() - lastTime) : 0;

            if (lastTime > 0 && timeSinceLast >= 1000) {
                wpsHistoryRef.current = [];
                setDisplayedWps(0);
            } else if (lastTime > 0 && timeSinceLast > 500) {
                // Chunks paused >500ms — decay the history
                if (wpsHistoryRef.current.length > 0) {
                    wpsHistoryRef.current.shift();
                }
                const history = wpsHistoryRef.current;
                if (history.length > 0) {
                    const sum = history.reduce((acc, val) => acc + val, 0);
                    setDisplayedWps(Math.round(sum / history.length));
                } else {
                    setDisplayedWps(0);
                }
            } else {
                const history = wpsHistoryRef.current;
                if (history.length > 0) {
                    const sum = history.reduce((acc, val) => acc + val, 0);
                    setDisplayedWps(Math.round(sum / history.length));
                } else if (sa.wps > 0) {
                    setDisplayedWps(Math.round(sa.wps));
                }
            }
        }, 750);

        return () => clearInterval(timer);
    }, [sa.status]);

    useEffect(() => {
        if (sa.status !== 'running') {
            chunkTimesRef.current = [];
            return;
        }

        const lastChunkTime = sa.lastChunkTime;
        if (lastChunkTime > 0) {
            const times = chunkTimesRef.current;
            if (times.length === 0 || times[times.length - 1] !== lastChunkTime) {
                times.push(lastChunkTime);
                if (times.length > 10) {
                    times.shift();
                }
            }
        }

        const checkLatency = () => {
            if (!lastChunkTime) {
                setDotColor('#00a564');
                return;
            }
            const times = chunkTimesRef.current;
            let averageInterval = 0;
            if (times.length > 1) {
                let sum = 0;
                for (let i = 1; i < times.length; i++) {
                    sum += (times[i] - times[i - 1]);
                }
                averageInterval = sum / (times.length - 1);
            }
            const timeSinceLast = Date.now() - lastChunkTime;

            // Two-zone logic:
            // • Brief pause  (<2.5s): cap at 3× avg so tool calls / context pauses
            //   don't catastrophize the color.
            // • Genuine stall (≥2.5s): bypass cap entirely so the dot turns red,
            //   signalling the model is dead — not just thinking.
            const STALL_THRESHOLD = 2500;
            const isStalled = timeSinceLast >= STALL_THRESHOLD;
            const cappedTimeSinceLast = (!isStalled && averageInterval > 0)
                ? Math.min(timeSinceLast, averageInterval * 3)
                : timeSinceLast;
            const rawDelay = Math.max(averageInterval, cappedTimeSinceLast);

            // EMA: react faster (α=0.4) during a stall so red arrives in ~3 ticks,
            // stay slow (α=0.2) during normal streaming to absorb spikes.
            const alpha = isStalled ? 0.4 : 0.2;
            smoothedDelayRef.current = smoothedDelayRef.current * (1 - alpha) + rawDelay * alpha;
            setDotColor(getLatencyColor(smoothedDelayRef.current));
        };

        checkLatency();
        const timer = setInterval(checkLatency, 100);
        return () => clearInterval(timer);
    }, [sa.status, sa.lastChunkTime]);

    return (
        <Box justifyContent="space-between" width="100%">
            <Text color={colors.text}> • {sa.title} <Text color={colors.textMuted} dimColor>({sa.id})</Text></Text>
            <Text color={colors.text}><Text color={colors.textMuted} dimColor bold>{sa.currentTool || 'Active'}</Text>{!showTPMEstimate && <Text color={dotColor}> ●</Text>}{showTPMEstimate && <Text color={colors.textMuted} dimColor bold> ~{displayedWps} tok/s</Text>}</Text>
        </Box>
    );
});

/**
 * Returns the workspace path a chat session was last used in, or null if unknown.
 * Backed by path.json ({ [chatId]: cwd }) written by ai.js on every turn.
 */
const getChatWorkspacePath = (chatId) => {
    try {
        const chatPaths = readEncryptedJson(PATHS_FILE, {});
        return chatPaths?.[chatId] || null;
    } catch (e) {
        return null;
    }
};

/** Normalized comparison so Windows casing / separators don't false-positive. */
const isSameWorkspace = (a, b) => {
    if (!a || !b) return true;
    try {
        return path.normalize(a).replace(/[\\/]+$/, '').toLowerCase() ===
            path.normalize(b).replace(/[\\/]+$/, '').toLowerCase();
    } catch (e) {
        return a === b;
    }
};

/**
 * Unix-style short-flag clustering.
 *   -sv       => -s -v
 *   -bfr      => -b -f -r
 *   -bm high  => -b -m high   (value-taking flags allowed only as last char)
 *   -vvs      => -v -s        (duplicates collapse)
 *
 * Safety rails:
 *  - semanticTokens (-rm/-rn/-mv/-df) are atomic actions, NEVER expanded. A
 *    token that merely STARTS with one (e.g. -rmmv) is rejected as ambiguous
 *    instead of being silently misparsed as -r -m -m -v.
 *  - valueFlags may only appear as the final character of a cluster.
 * Returns { ok, tokens } or { ok: false, error }.
 */
const expandShortFlagClusters = (tokens, { clusterable = [], semanticTokens = [], valueFlags = [] } = {}) => {
    const semantic = new Set(semanticTokens);
    const value = new Set(valueFlags);
    const out = [];
    for (const t of tokens) {
        if (!t.startsWith('-') || t.startsWith('--') || t.length < 3) { out.push(t); continue; }
        if (semantic.has(t)) { out.push(t); continue; }
        const chars = t.slice(1);
        if (!/^[a-zA-Z]+$/.test(chars)) { out.push(t); continue; }
        const shadow = semanticTokens.find(s => t.startsWith(s) && t.length > s.length);
        if (shadow) {
            return { ok: false, error: `\`${t}\` is ambiguous: \`${shadow}\` is a standalone action flag and cannot be clustered. Use separate tokens, e.g. \`${shadow} -v\`.` };
        }
        if (![...chars].every(c => clusterable.includes(c))) { out.push(t); continue; }
        const uniq = [...new Set(chars)];
        for (let i = 0; i < uniq.length - 1; i++) {
            if (value.has(uniq[i])) {
                return { ok: false, error: `\`${t}\` is ambiguous: \`-${uniq[i]}\` takes a value, so it must be the last letter (e.g. \`-b${uniq[i]} <value>\`).` };
            }
        }
        out.push(...uniq.map(c => `-${c}`));
    }
    return { ok: true, tokens: out };
};

export default function App({ args = [] }) {
    const lastGCTimeRef = useRef(1);
    const [confirmExit, setConfirmExit] = useState(false);
    const [exitCountdown, setExitCountdown] = useState(10);
    const { stdout } = useStdout();

    const [input, setInput] = useState('');
    const [inputKey, setInputKey] = useState(0);
    // Non-null => resumed chat belongs to a different workspace: input is locked.
    const [resumePathLock, setResumePathLock] = useState(null);
    // In-memory prompt history (prompts + commands). -1 = not browsing.
    const promptHistoryRef = useRef([]);
    const [historyCursor, setHistoryCursor] = useState(-1);
    const historyDraftRef = useRef('');
    // The exact value a history hop wrote into the input. Any onChange that
    // echoes this value back is a programmatic echo (remount), not a user edit.
    const historyAppliedValueRef = useRef(null);
    const [isExpanded, setIsExpanded] = useState(false);
    const [mode, setMode] = useState('Flux');
    const [activeDisplay, setActiveDisplay] = useState(0);
    const [terminalSize, setTerminalSize] = useState({
        columns: stdout?.columns || 80,
        rows: stdout?.rows || 24
    });

    const [selectedIndex, setSelectedIndex] = useState(0);
    const [isFilePickerDismissed, setIsFilePickerDismissed] = useState(false);
    const [showBridgePromo, setShowBridgePromo] = useState(false);
    const [showBridgeRejection, setShowBridgeRejection] = useState(null);
    const [promoSelectedIndex, setPromoSelectedIndex] = useState(0);
    // Persist rejection for the session so we never re-show the install promo
    const bridgeRejectRef = useRef(null);
    const rejectionDismissedRef = useRef(false);
    const suggestionOffsetRef = useRef(0);
    const maxScrollRef = useRef(0);
    const persistedModelRef = useRef(null);
    const activeStreamingMsgRef = useRef(null);
    const tabDebounceRef = useRef(0);
    const [renderTick, setRenderTick] = useState(0);
    const forceRender = () => setRenderTick(t => t + 1);

    // Typewriter effect refs
    const typewriterQueueRef = useRef([]);
    const typewriterTickRef = useRef(null);

    const flushTypewriterNow = () => {
        const queue = typewriterQueueRef.current;
        if (queue.length > 0 && activeStreamingMsgRef.current) {
            const remaining = queue.join('');
            queue.length = 0;
            activeStreamingMsgRef.current.text = flattenString(activeStreamingMsgRef.current.text + remaining);
            forceRender();
        }
    };

    const commitActiveStreamingMessage = () => {
        flushTypewriterNow();
        if (activeStreamingMsgRef.current) {
            let curText = flattenString(activeStreamingMsgRef.current.text || '');
            let unclosedToolPrefix = '';

            // Protect active tool call syntax and premature hallucinatory conversational fluff from leaking into frozen UI bubbles across tool execution
            if (activeStreamingMsgRef.current.role === 'agent' && curText) {
                const hadTrailingNewline = /\r?\n$/.test(curText);
                const toolCtx = getActiveToolContext(curText);
                if (toolCtx.inside && typeof toolCtx.startIndex === 'number' && toolCtx.startIndex >= 0) {
                    unclosedToolPrefix = curText.substring(toolCtx.startIndex);
                    curText = curText.substring(0, toolCtx.startIndex);
                } else {
                    curText = stripTrailingFluffAfterTools(curText);
                }
                if (hadTrailingNewline && !curText.endsWith('\n')) {
                    curText += '\n';
                }
            }

            let msgText = curText;
            if (activeStreamingMsgRef.current.role === 'think') {
                msgText = msgText.replace(/^\r?\n+/, '').replace(/\r?\n+$/, '');
            }

            if (msgText.trim().length > 0 || activeStreamingMsgRef.current.role !== 'agent') {
                const msg = {
                    ...activeStreamingMsgRef.current,
                    text: msgText,
                    isStreaming: false
                };
                setMessages(prev => [...prev, msg]);
                // Advance completedIndex OUTSIDE the setMessages updater. React may
                // invoke updater functions more than once (concurrent rendering /
                // StrictMode), so a setState side-effect inside them can be dropped,
                // leaving completedIndex behind and the finished message unfrozen.
                setCompletedIndex(prev => prev + 1);
            }

            if (unclosedToolPrefix) {
                activeStreamingMsgRef.current = {
                    id: 'agent-' + Date.now(),
                    role: 'agent',
                    text: unclosedToolPrefix,
                    isStreaming: true,
                    turnId: activeStreamingMsgRef.current.turnId
                };
            } else {
                activeStreamingMsgRef.current = null;
            }
        }
        chunkWordCountRef.current = 0;
        streamingWordStatsRef.current = { totalWords: 0, startTime: 0, wps: 0, chunks: [] };
    };

    // ── Typewriter Effect ─────────────────────────────────────────────
    // When progressiveRendering is ON, text chunks are queued and rendered gradually
    // via a tick interval instead of appearing instantly.

    const startTypewriter = () => {
        if (typewriterTickRef.current) {
            clearInterval(typewriterTickRef.current);
        }
        typewriterQueueRef.current = [];
        typewriterTickRef.current = setInterval(() => {
            try {
                const queue = typewriterQueueRef.current;
                if (queue.length > 0 && activeStreamingMsgRef.current) {
                    // Adaptive batch size: catch up faster when queue grows deep
                    let batchSize = 1;
                    if (queue.length > 85) batchSize = 30;
                    else if (queue.length > 80) batchSize = 25;
                    else if (queue.length > 75) batchSize = 20;
                    else if (queue.length > 65) batchSize = 16;
                    else if (queue.length > 50) batchSize = 12;
                    else if (queue.length > 35) batchSize = 8;
                    else if (queue.length > 15) batchSize = 6;
                    else if (queue.length > 5) batchSize = 4;
                    else if (queue.length > 3) batchSize = 2;

                    let batchedText = '';
                    for (let i = 0; i < batchSize && queue.length > 0; i++) {
                        batchedText += queue.shift();
                    }
                    activeStreamingMsgRef.current.text = flattenString(activeStreamingMsgRef.current.text + batchedText);
                    forceRender();
                }
            } catch (e) { }
        }, 80); // [ANIMATION TICK]
    };

    const awaitTypewriter = async () => {
        while (systemSettings.progressiveRendering && typewriterQueueRef.current.length > 0) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
    };

    // Queue text for typewriter or append directly when OFF
    const appendStreamText = (chunkText) => {
        if (systemSettings.progressiveRendering && typewriterTickRef.current) {
            const trimmed = chunkText.trim();
            const isToolBlock = (trimmed.startsWith('[action:') || trimmed.startsWith('[tool:') || trimmed.startsWith('<action:') || trimmed.startsWith('<tool:')) && (trimmed.endsWith(']') || trimmed.endsWith('>'));
            if (isToolBlock) {
                // Pass tool call blocks atomically as 1 single piece so typewriter never splits arguments
                typewriterQueueRef.current.push(chunkText);
                return;
            }

            // Split into fine-grained tokens (CJK characters, words, symbols, whitespace) for smooth progressive appearance
            const tokens = splitTypewriterTokens(chunkText);
            for (const tok of tokens) {
                typewriterQueueRef.current.push(tok);
            }
        } else {
            // Direct append (instant render)
            if (!activeStreamingMsgRef.current) {
                activeStreamingMsgRef.current = { id: 'agent-' + Date.now(), role: 'agent', text: flattenString(chunkText), isStreaming: true };
            } else {
                activeStreamingMsgRef.current.text = flattenString(activeStreamingMsgRef.current.text + chunkText);
            }
            forceRender();
        }
    };
    // ──────────────────────────────────────────────────────────────────

    useEffect(() => {
        const ideName = getIDEName();
        const isIDE = !['Terminal', 'Windows Terminal'].includes(ideName) || !!process.env.VSC_TERMINAL_URL;

        // Wait 500ms before showing promo to allow WebSocket to connect
        const graceTimer = setTimeout(() => {
            // Never nag with the install promo if the IDE explicitly rejected us
            if (isIDE && !isBridgeConnected() && !bridgeRejectRef.current) {
                setShowBridgePromo(true);
            }
        }, 500);

        // Keep checking connection
        const interval = setInterval(() => {
            if (isBridgeConnected()) {
                setShowBridgePromo(false);
                setShowBridgeRejection(null);
                bridgeRejectRef.current = null;
                rejectionDismissedRef.current = false;
            }
        }, 1000);

        // If there is no GC in last 30s invoke a GC
        lastGCTimeRef.current = Date.now();
        const memInterval = setInterval(() => {
            // console.log("[GC] Memory check");
            if (lastGCTimeRef.current) {
                const diff = Date.now() - lastGCTimeRef.current || 0;
                if (diff > 30000) {
                    if (global.gc) {
                        const gCAsync = async () => {
                            for (let i = 0; i < 1; i++) {
                                global.gc();
                                // Wait for the next tick of the event loop
                                await new Promise(resolve => setImmediate(resolve));
                            }
                            lastGCTimeRef.current = Date.now();
                        }
                        gCAsync();
                    }
                }
                // else console.log(lastGCTimeRef.current, diff);
            }
        }, 3000);
        // console.log(lastGCTimeRef.current, memInterval);

        return () => {
            clearTimeout(graceTimer);
            clearInterval(interval);
            clearInterval(memInterval);
        };
    }, []);

    // [SUB-AGENT MODEL STARTUP CHECK] Validate configured sub-agent model against current provider / saved keys / ENV
    useEffect(() => {
        const checkSubAgentModelOnStartup = async () => {
            try {
                const settings = await loadSettings();
                const sysSettings = settings?.systemSettings || {};
                const customSubAgent = sysSettings.CustomSubAgent;
                const configuredModel = sysSettings.SubAgentModel;

                if (!customSubAgent || !configuredModel || configuredModel === 'Default') {
                    return;
                }

                const envModel = process.env.SUBAGENT_MODEL ? process.env.SUBAGENT_MODEL.trim() : null;
                const envProviderRaw = process.env.SUBAGENT_PROVIDER ? process.env.SUBAGENT_PROVIDER.trim() : null;

                const ALL_PROVIDERS = ['Google', 'DeepSeek', 'OpenRouter', 'NVIDIA', 'Mistral', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside', '9router', 'ExpLabs', 'TokenHarbor', 'Infron', 'Numes', 'APInex', 'xKiro', 'CoArena', 'c_openai'];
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
                    if (lower === '9router') return '9router';
                    if (lower === 'aihubmix' || lower === 'aihub') return 'AIHubMix';
                    if (lower === 'explabs' || lower === 'experientiallabs' || lower === 'experimentallabs' || lower === 'experiential labs' || lower === 'experimental labs' || lower === 'experiential' || lower === 'experimental') return 'ExpLabs';
                    if (lower === 'tokenharbor' || lower === 'token harbor' || lower === 'token_harbor' || lower === 'thk') return 'TokenHarbor';
                    if (lower === 'apinex' || lower === 'apx') return 'APInex';
                    if (lower === 'xkiro' || lower === 'kiro') return 'xKiro';
                    if (lower === 'coarena' || lower === 'coarena_ai') return 'CoArena';
                    if (lower === 'infron') return 'Infron';
                    if (lower === 'numes') return 'Numes';
                    if (lower === 'c_openai' || lower === 'custom_openai' || lower === 'custom (openai)' || lower === 'custom') return 'c_openai';
                    return null;
                };

                const envProvider = normalizeProvider(envProviderRaw);

                if (envModel && !envProvider) {
                    const currentActiveProv = settings.aiProvider || aiProvider || 'Google';
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, {
                            id: 'subagent-env-noprov-' + Date.now(),
                            role: 'system',
                            text: `[SUBAGENT CONFIG] SUBAGENT_MODEL found in ENV but SUBAGENT_PROVIDER is missing/invalid. Active provider (${currentActiveProv}) will be used.`,
                            isMeta: true
                        }];
                    });
                }

                if (configuredModel === 'ENV') {
                    if (!envModel) {
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, {
                                id: 'subagent-model-noenv-' + Date.now(),
                                role: 'system',
                                text: 'No SubAgent model is found in ENV, Using Deafult until changed',
                                isMeta: true
                            }];
                        });
                    }
                    return;
                }

                const currentProvider = settings.aiProvider || aiProvider || 'Google';
                const currentTier = settings.apiTier || apiTier || 'Free';
                const quotasObj = settings.quotas || quotas || {};

                // The saved sub-agent model belongs to ITS OWN provider - never validate it
                // against whatever provider happens to be active right now. For c_openai the
                // same model id can exist under several endpoints, so the saved base URL is
                // part of the identity.
                const configuredProvider = normalizeProvider(sysSettings.SubAgentProvider) || null;
                const configuredBaseUrl = String(sysSettings.SubAgentBaseUrl || '').trim().replace(/\/+$/, '');
                const subAgentProviderLabel = configuredProvider === 'c_openai'
                    ? 'Custom (OpenAI)'
                    : (configuredProvider || currentProvider);

                const modelNamesFor = (prov, tier, baseUrl) => {
                    const list = getModels(prov, tier, prov === 'c_openai' ? (baseUrl || null) : null) || [];
                    return list
                        .map(m => (typeof m === 'string' ? m : (m.cmd || m.name || m.id || String(m))))
                        .filter(Boolean);
                };

                const availableModelNamesSet = new Set();

                if (configuredProvider) {
                    // Explicit provider saved alongside the model: trust only that provider.
                    // Check BOTH saved tiers - the model may live in Free or Paid regardless of
                    // which tier the provider quota currently points at.
                    ['Free', 'Paid'].forEach(t =>
                        modelNamesFor(configuredProvider, t, configuredBaseUrl).forEach(n => availableModelNamesSet.add(n))
                    );
                } else {
                    // Legacy config with no saved provider: sub-agent follows the active provider.
                    modelNamesFor(currentProvider, currentTier, configuredBaseUrl).forEach(n => availableModelNamesSet.add(n));
                }

                // Fallback: the model may live under another provider that has a saved key.
                if (!availableModelNamesSet.has(configuredModel)) {
                    for (const p of ALL_PROVIDERS) {
                        try {
                            const key = await getProviderAPIKey(p, { silent: true });
                            if (!key) continue;
                            const tier = quotasObj?.providerTiers?.[p] || 'Free';
                            modelNamesFor(p, tier, p === 'c_openai' ? configuredBaseUrl : null)
                                .forEach(n => availableModelNamesSet.add(n));
                        } catch (e) { }
                    }
                }

                const isModelAvailable = availableModelNamesSet.has(configuredModel);

                if (!isModelAvailable) {
                    const envNote = envModel
                        ? ' (SUBAGENT_MODEL is only used when Sub-Agent Model is set to ENV)'
                        : '';
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, {
                            id: 'subagent-model-err-' + Date.now(),
                            role: 'system',
                            text: `[SUBAGENT CONFIG] Selected Sub-Agent model "${configuredModel}" was not found in ${subAgentProviderLabel}. Using Default until changed.${envNote}`,
                            isMeta: true
                        }];
                    });
                }
            } catch (err) {
                // Silently ignore load errors
            }
        };

        checkSubAgentModelOnStartup();
    }, []);
    // Parse CLI startup arguments
    const parsedArgs = useMemo(() => {
        const parsed = {};
        // Pass 1: Parse --key first to determine default keys and potentially providers from suffixes
        for (let i = 0; i < args.length; i++) {
            const arg = args[i];
            if (arg === '--key' && args[i + 1]) {
                const val = args[i + 1];
                parsed.key = val;
                if (val.includes('@')) {
                    const parts = val.split('@');
                    const keyPart = parts[0];
                    const provPart = parts[1].toLowerCase();
                    if (['google', 'deepseek', 'openrouter', 'nvidia', 'mistral', 'ollama', 'inferx', 'sensenova', 'aihubmix', 'aihub', 'poolside', 'pool', '9router', '9r', 'explabs', 'tokenharbor', 'token_harbor', 'thk', 'infron', 'numes', 'apinex', 'apx', 'xkiro', 'kiro', 'coarena', 'coarena_ai'].includes(provPart)) {
                        let mapped = 'Google';
                        if (provPart === 'google') mapped = 'Google';
                        else if (provPart === 'deepseek') mapped = 'DeepSeek';
                        else if (provPart === 'openrouter') mapped = 'OpenRouter';
                        else if (provPart === 'nvidia') mapped = 'NVIDIA';
                        else if (provPart === 'mistral') mapped = 'Mistral';
                        else if (provPart === 'ollama') mapped = 'Ollama';
                        else if (provPart === 'inferx') mapped = 'InferX';
                        else if (provPart === 'sensenova') mapped = 'SenseNova';
                        else if (provPart === 'poolside' || provPart === 'pool') mapped = 'Poolside';
                        else if (provPart === '9router' || provPart === '9r') mapped = '9router';
                        else if (provPart === 'aihubmix' || provPart === 'aihub') mapped = 'AIHubMix';
                        else if (provPart === 'explabs') mapped = 'ExpLabs';
                        else if (provPart === 'tokenharbor' || provPart === 'token_harbor' || provPart === 'thk') mapped = 'TokenHarbor';
                        else if (provPart === 'infron') mapped = 'Infron';
                        else if (provPart === 'numes') mapped = 'Numes';
                        else if (provPart === 'apinex' || provPart === 'apx') mapped = 'APInex';
                        else if (provPart === 'xkiro' || provPart === 'kiro') mapped = 'xKiro';
                        else if (provPart === 'coarena' || provPart === 'coarena_ai') mapped = 'CoArena';
                        parsed.key = keyPart;
                        parsed.provider = mapped;
                    }
                }
            }
        }
        // Pass 2: Parse other arguments (and skip --key since it was already parsed)
        for (let i = 0; i < args.length; i++) {
            const arg = args[i];
            if (arg === '--key') {
                i++; // Skip key value
                continue;
            }
            if (arg === '--model' && args[i + 1]) {
                parsed.model = args[i + 1];
                i++;
            } else if (arg === '--resume' && args[i + 1]) {
                parsed.resume = args[i + 1];
                i++;
            } else if (arg === '--package' && args[i + 1]) {
                const pkg = args[i + 1].toLowerCase();
                if (['npm', 'pnpm', 'yarn', 'bun'].includes(pkg)) {
                    parsed.package = pkg;
                }
                i++;
            } else if (arg === '--auto-del' && args[i + 1]) {
                const del = args[i + 1].toLowerCase();
                if (['1d', '7d', '30d'].includes(del)) {
                    parsed.autoDel = del;
                }
                i++;
            } else if (arg === '--index' || arg === '-i') {
                parsed.index = true;
            } else if (arg === '--auto-exec' && args[i + 1]) {
                parsed.autoExec = args[i + 1].toLowerCase();
                i++;
            } else if (arg === '--yolo' && args[i + 1]) {
                parsed.autoExec = args[i + 1].toLowerCase();
                i++;
            } else if (arg === '--external-access' && args[i + 1]) {
                parsed.externalAccess = args[i + 1].toLowerCase();
                i++;
            } else if (arg === '--mode' && args[i + 1]) {
                const val = args[i + 1];
                const lower = val.toLowerCase();
                if (['flux', 'flow', 'icu', 'computer', 'fluxcu'].includes(lower)) {
                    let mapped = 'Flux';
                    if (lower === 'flux') mapped = 'Flux';
                    else if (lower === 'flow') mapped = 'Flow';
                    else if (lower === 'icu' || lower === 'computer') mapped = 'ICU';
                    else if (lower === 'fluxcu') mapped = 'FluxCU';
                    parsed.mode = mapped;
                }
                i++;
            } else if (arg === '--thinking' && args[i + 1]) {
                const val = args[i + 1];
                const lower = val.toLowerCase();
                if (['fast', 'low', 'medium', 'high', 'xhigh', 'standard'].includes(lower)) {
                    let mapped = 'Medium';
                    if (lower === 'fast') mapped = 'Fast';
                    else if (lower === 'low') mapped = 'Low';
                    else if (lower === 'standard') mapped = 'Standard';
                    else if (lower === 'medium') mapped = 'Medium';
                    else if (lower === 'high') mapped = 'High';
                    else if (lower === 'xhigh') mapped = 'xHigh';
                    parsed.thinking = mapped;
                }
                i++;
            } else if (arg === '--provider' && args[i + 1]) {
                const val = args[i + 1].toLowerCase();
                if (['google', 'deepseek', 'openrouter', 'nvidia', 'mistral', 'ollama', 'inferx', 'sensenova', 'aihubmix', 'aihub', 'poolside', 'pool', '9router', '9r', 'explabs', 'tokenharbor', 'token_harbor', 'thk', 'infron', 'numes', 'apinex', 'apx', 'xkiro', 'kiro', 'coarena', 'coarena_ai'].includes(val)) {
                    let mapped = 'Google';
                    if (val === 'google') mapped = 'Google';
                    else if (val === 'deepseek') mapped = 'DeepSeek';
                    else if (val === 'openrouter') mapped = 'OpenRouter';
                    else if (val === 'nvidia') mapped = 'NVIDIA';
                    else if (val === 'mistral') mapped = 'Mistral';
                    else if (val === 'ollama') mapped = 'Ollama';
                    else if (val === 'inferx') mapped = 'InferX';
                    else if (val === 'sensenova') mapped = 'SenseNova';
                    else if (val === 'poolside' || val === 'pool') mapped = 'Poolside';
                    else if (val === '9router' || val === '9r') mapped = '9router';
                    else if (val === 'aihubmix' || val === 'aihub') mapped = 'AIHubMix';
                    else if (val === 'explabs') mapped = 'ExpLabs';
                    else if (val === 'tokenharbor' || val === 'token_harbor' || val === 'thk') mapped = 'TokenHarbor';
                    else if (val === 'infron') mapped = 'Infron';
                    else if (val === 'numes') mapped = 'Numes';
                    else if (val === 'apinex' || val === 'apx') mapped = 'APInex';
                    else if (val === 'xkiro' || val === 'kiro') mapped = 'xKiro';
                    else if (val === 'coarena' || val === 'coarena_ai') mapped = 'CoArena';
                    parsed.provider = mapped;
                }
                i++;
            } else if ((arg === '--resume' || arg === '-r') && args[i + 1]) {
                parsed.resume = args[i + 1];
                i++;
            } else if (arg === '--playground') {
                parsed.playground = true;
            } else if ((arg === '--original-cwd' || arg === '--orginal-cwd') && args[i + 1]) {
                parsed.originalCwd = args[i + 1];
                i++;
            }
        }
        return parsed;
    }, [args]);

    const performVersionCheck = async (manual = false, settingsOverride = null) => {
        const settingsToUse = settingsOverride || systemSettings;
        if (manual) {
            setMessages(prev => {
                setCompletedIndex(prev.length + 1);
                return [...prev, { id: 'check-' + Date.now(), role: 'system', text: '✦ Checking for updates...', isMeta: true }];
            });
        }
        try {
            const response = await fetch('https://registry.npmjs.org/fluxflow-cli', { cache: 'no-store' });
            const data = await response.json();
            const latestVersion = data['dist-tags']?.latest;
            const stableVersion = data['dist-tags']?.stable;
            if (latestVersion) setLatestVer(latestVersion);

            if (latestVersion && latestVersion !== versionFluxflow) {
                const versionDisplay = latestVersion === stableVersion ? `v${latestVersion}` : `v${latestVersion}`;

                if (!manual && settingsToUse.autoUpdate) {
                    setActiveView('update');
                } else {
                    setMessages(prev => {
                        const newMsgs = [...prev];
                        // Splice after logo (0), welcome (1), and home warning (2 if exists)
                        const spliceIdx = manual ? newMsgs.length : Math.min(newMsgs.length, 3);
                        newMsgs.splice(spliceIdx, 0, {
                            id: 'update-' + Date.now(),
                            role: 'system',
                            text: `A new version (${versionDisplay}) is here.\n\n` +
                                `  • Type \`/update latest\` to apply the update.\n` +
                                `  • Type \`/changelog\` to view the release notes.`,
                            isUpdateNotification: true,
                            isMeta: true
                        });
                        return newMsgs;
                    });
                }
            } else if (manual) {
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    const displayVer = latestVersion && latestVersion === stableVersion ? `${versionFluxflow}` : versionFluxflow;
                    return [...prev, { id: 'uptodate-' + Date.now(), role: 'system', text: `⠀⠀\x1b[2m└─\x1b[22m Already up to date (${displayVer}).\n⠀`, isMeta: true }];
                });
            }
        } catch (err) {
            if (manual) {
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    return [...prev, { id: 'check-err-' + Date.now(), role: 'system', text: `⠀⠀\x1b[2m└─\x1b[22m Failed to check for updates: ${err.message}.\n⠀`, isMeta: true }];
                });
            }
        }
    };

    useEffect(() => {
        let lastCols = stdout?.columns || 80;

        const handleResize = () => {
            const currentCols = stdout?.columns || 80;
            const currentRows = stdout?.rows || 24;

            // Only perform a full screen clear if columns (width) changed,
            // because width changes text wrapping. Height changes do not alter line wraps.
            if (currentCols !== lastCols) {
                lastCols = currentCols;
                stdout.write('\x1b[2J\x1b[3J\x1b[H');
            }

            setTerminalSize({
                columns: currentCols,
                rows: currentRows
            });
        };

        stdout.on('resize', handleResize);
        return () => {
            stdout.off('resize', handleResize);
        };
    }, [stdout]);

    // ... (rest of the component logic)
    const [thinkingLevel, setThinkingLevel] = useState('Medium');
    const [aiProvider, setAiProvider] = useState('Google');
    const [setupStep, setSetupStep] = useState(0);
    const [latestVer, setLatestVer] = useState(null);
    const [showFullThinking, setShowFullThinking] = useState(false);
    const [activeModel, setActiveModel] = useState(getDefaultModel('Google', 'Free') || 'gemma-4-31b-it');
    const [wildcardTooling, setWildcardTooling] = useState(false);
    const [wildcardToolingCached, setWildcardToolingCached] = useState(false);
    const [janitorModel, setJanitorModel] = useState(getFallbackValue('gemma_janitor_fallback_google') || 'gemma-4-26b-a4b-it');
    const [isInitializing, setIsInitializing] = useState(true);
    const [installingDepsStatus, setInstallingDepsStatus] = useState(null);
    const [isAppFocused, setIsAppFocused] = useState(true);
    const lastFocusEventTime = useRef(0);
    const [apiKey, setApiKey] = useState(null);
    const [tempKey, setTempKey] = useState('');

    const addShiftEnterBinding = async (ideName) => {
        const kbPath = getKeybindingsPath(ideName);
        if (!kbPath) return;
        try {
            await fs.ensureDir(path.dirname(kbPath));
            let bindings = [];
            if (fs.existsSync(kbPath)) {
                const content = fs.readFileSync(kbPath, 'utf8').trim();
                if (content) {
                    try {
                        bindings = parseJsonc(content);
                    } catch (e) {
                        bindings = [];
                    }
                }
            }
            if (!Array.isArray(bindings)) {
                bindings = [];
            }
            // Add the binding
            bindings.push({
                "key": "shift+enter",
                "command": "workbench.action.terminal.sendSequence",
                "args": {
                    "text": "\u001b[13;2u"
                },
                "when": "terminalFocus"
            });
            fs.writeFileSync(kbPath, JSON.stringify(bindings, null, 4), 'utf8');
            cachedShortcut = 'Shift + Enter';
            setMessages(prev => {
                setCompletedIndex(prev.length + 1);
                return [...prev, {
                    id: 'kb-success-' + Date.now(),
                    role: 'system',
                    text: `✦ Successfully configured Shift+Enter in your ${ideName} keybindings!\n`,
                    isMeta: true
                }];
            });
        } catch (err) {
            setMessages(prev => {
                setCompletedIndex(prev.length + 1);
                return [...prev, {
                    id: 'kb-error-' + Date.now(),
                    role: 'system',
                    text: `✦ Failed to update keybindings: ${err.message}.\n⠀`,
                    isMeta: true
                }];
            });
        }
    };

    const [activeView, setActiveView] = useState('chat'); // chat, mode, thinking, model, settings, profile
    const [processList, setProcessList] = useState([]);

    const isKillCommand = input.startsWith('/k');

    useEffect(() => {
        if (!isKillCommand) return;

        let isMounted = true;

        const fetchTree = async () => {
            try {
                const list = await getProcessTree(process.pid);
                // Check AFTER the async work resolves!
                if (isMounted) {
                    setProcessList(list || []);
                }
            } catch (e) { }
        };

        fetchTree();
        const interval = setInterval(fetchTree, 5000);

        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, [isKillCommand]);
    const [apiTier, setApiTier] = useState('Free');
    const [quotas, setQuotas] = useState({ limitMode: 'Daily', agentLimit: 99999999, tokenLimit: 99999999999999, backgroundLimit: 999999, searchLimit: 100, customModelId: '', customLimit: 0, providerBudgets: {} });
    const [inputConfig, setInputConfig] = useState(null); // { label, key, subKey, value, next }
    const [budgetReturnView, setBudgetReturnView] = useState('chat');
    const [providerReturnView, setProviderReturnView] = useState('settings');
    const [providerBudgetQueue, setProviderBudgetQueue] = useState([]); // ordered list of providers to configure
    const [providerBudgetCursor, setProviderBudgetCursor] = useState(0); // which provider in the queue we're on
    const [pbsCursor, setPbsCursor] = useState(0); // providerBudgetSelect list cursor
    const [pbsSelected, setPbsSelected] = useState({}); // providerBudgetSelect checkbox state
    const [pbfFormState, setPbfFormState] = useState({}); // providerBudgetFlow form values
    const [pbfFieldIndex, setPbfFieldIndex] = useState(0); // providerBudgetFlow active field cursor
    const [systemSettings, setSystemSettings] = useState({ memory: true, theme: 'Dark', autoExec: false, autoDeleteHistory: '7d', autoUpdate: false, updateManager: 'npm', customUpdateCommand: '', clipboardContext: false });
    const colors = useMemo(() => getThemeColors(systemSettings.theme), [systemSettings.theme]);
    const [profileData, setProfileData] = useState({ preset: 'Default', name: null, nickname: null, instructions: null });
    const [imageSettings, setImageSettings] = useState({ keyType: 'Default', quality: 'Low-High', apiKey: '' });
    const [autoCompletion, setAutoCompletion] = useState({ enabled: false, model: 'Default', provider: '', baseUrl: '' });
    const [sessionStats, setSessionStats] = useState({ tokens: 0 });
    const [lastChunkTime, setLastChunkTime] = useState(0);
    const chunkWordCountRef = useRef(0);
    const streamingWordStatsRef = useRef({ totalWords: 0, startTime: 0, wps: 0, chunks: [] });
    const [sessionAgentCalls, setSessionAgentCalls] = useState(0);
    const [sessionBackgroundCalls, setSessionBackgroundCalls] = useState(0);
    const [sessionTotalTokens, setSessionTotalTokens] = useState(0);
    const [chatTokens, setChatTokens] = useState(0);
    const chatTokenStartRef = useRef(0);
    const [chatCachedTokens, setChatCachedTokens] = useState(0);
    const [chatCacheTokenLatest, setChatCacheTokenLatest] = useState(0);
    const recentTurnsCacheRef = useRef([]);
    const chatCachedTokenStartRef = useRef(0);
    const [chatPromptTokens, setChatPromptTokens] = useState(0);
    const chatSessionPromptStartRef = useRef(0);
    const [sessionTotalPromptTokens, setSessionTotalPromptTokens] = useState(0);

    const [sessionLinesAdded, setSessionLinesAdded] = useState(0);
    const [sessionLinesRemoved, setSessionLinesRemoved] = useState(0);

    // Sync React state directly with structured tool events
    useEffect(() => {
        const unsubscribe = onCodeChange(({ added, removed }) => {
            if (added > 0) setSessionLinesAdded(prev => prev + added);
            if (removed > 0) setSessionLinesRemoved(prev => prev + removed);
        });
        return unsubscribe;
    }, []);

    const [sessionTotalCachedTokens, setSessionTotalCachedTokens] = useState(0);
    const [sessionTotalCandidateTokens, setSessionTotalCandidateTokens] = useState(0);
    const [sessionToolSuccess, setSessionToolSuccess] = useState(0);
    const [sessionToolFailure, setSessionToolFailure] = useState(0);
    const [sessionToolDenied, setSessionToolDenied] = useState(0);
    const [sessionApiTime, setSessionApiTime] = useState(0);
    const [sessionToolTime, setSessionToolTime] = useState(0);
    const [sessionImageCount, setSessionImageCount] = useState(0);
    const [sessionImageCredits, setSessionImageCredits] = useState(0);
    const [dailyUsage, setDailyUsage] = useState(null);
    const [monthlyUsage, setMonthlyUsage] = useState(null);
    const [customPeriodUsage, setCustomPeriodUsage] = useState(null);
    const [statsMode, setStatsMode] = useState('daily');
    const [statsScrollOffset, setStatsScrollOffset] = useState(0);
    const [modelBreakdownSearch, setModelBreakdownSearch] = useState('');
    const PLAYGROUND_CHAT_ID = 'flow-playground';
    const [chatId, setChatId] = useState(args.includes('--playground') ? PLAYGROUND_CHAT_ID : generateChatId());

    useEffect(() => {
        if (chatLoadingRef.current) return;
        const nextTokens = sessionTotalTokens - chatTokenStartRef.current;
        const nextCachedTokens = sessionTotalCachedTokens - chatCachedTokenStartRef.current;
        const sessionPrompt = sessionTotalPromptTokens - chatSessionPromptStartRef.current;
        setChatTokens(nextTokens);
        setChatCachedTokens(nextCachedTokens);
        setChatPromptTokens(Math.max(0, sessionPrompt));
        if (chatId) {
            saveChatContext(chatId, nextTokens, sessionStats.tokens).catch(() => { });
        }
    }, [sessionTotalTokens, sessionTotalCachedTokens, sessionTotalPromptTokens, chatId, sessionStats.tokens]);

    useEffect(() => {
        if (activeView === 'apiTier') {
            const load = async () => {
                const d = await getDailyUsage();
                setDailyUsage(d);
                const m = await getMonthlyUsage();
                setMonthlyUsage(m);
                const c = await getCustomPeriodUsage(quotas.resetDay || 1);
                setCustomPeriodUsage(c);
            };
            load();
        }
    }, [activeView, quotas.resetDay]);

    useEffect(() => {
        if (!args.includes('--continue') && !args.includes('-C')) return;
        let cancelled = false;
        (async () => {
            try {
                const { getPromptSessionHistory, clearPromptSessionHistory } = await import('./utils/sessionDaemon.js');
                const sessionHistory = await getPromptSessionHistory();
                if (cancelled || !Array.isArray(sessionHistory) || sessionHistory.length === 0) return;

                const injected = sessionHistory
                    .filter(item => item && item.text)
                    .map((item, idx) => ({
                        id: `continue-${Date.now()}-${idx}`,
                        role: item.role === 'model' ? 'agent' : 'user',
                        text: item.role === 'model' ? `${item.text}\n\n⠀` : item.text
                    }));

                if (injected.length > 0) {
                    setMessages(prev => [...prev, ...injected]);
                    setCompletedIndex(c => c + injected.length);
                }
                if (!cancelled) {
                    await clearPromptSessionHistory();
                }
            } catch (e) { /* ignore */ }
        })();
        return () => { cancelled = true; };
    }, []);
    const [activeCommand, setActiveCommand] = useState(null);
    const [execOutput, setExecOutput] = useState('');
    const [isTerminalFocused, setIsTerminalFocused] = useState(false);
    const [activeSubagents, setActiveSubagents] = useState([]);

    const [tick, setTick] = useState(0); // Only used for SPINNER_FRAMES reference if needed elsewhere, but mainly tick is gone now
    const isFirstRender = useRef(true);
    const isFirstThinkingRender = useRef(true);
    const prevProviderRef = useRef(aiProvider);
    const originalAllowExternalAccessRef = useRef(false);
    const originalMemoryRef = useRef(true);

    useEffect(() => {
        if (wildcardTooling || wildcardToolingCached) {
            setMessages(m => { setCompletedIndex(m.length + 1); return [...m, { id: Date.now(), role: 'system', text: `✦ Wildcard Tooling:\n⠀⠀\x1b[2m└─\x1b[22m Status: Disabled.\n⠀`, isMeta: true }]; });
            setWildcardTooling(false);
            setWildcardToolingCached(false);
        }
        if (process.env.forcedReasoning === 'true') {
            setMessages(m => { setCompletedIndex(m.length + 1); return [...m, { id: `${Date.now()}-forced`, role: 'system', text: `✦ Forced Reasoning:\n⠀⠀\x1b[2m└─\x1b[22m Status: Disabled.\n⠀`, isMeta: true }]; });
            delete process.env.forcedReasoning;
        }
        if (process.env.rawReasoning === 'true') {
            setMessages(m => { setCompletedIndex(m.length + 1); return [...m, { id: `${Date.now()}-raw`, role: 'system', text: `✦ Raw Reasoning:\n⠀⠀\x1b[2m└─\x1b[22m Status: Disabled.\n⠀`, isMeta: true }]; });
            delete process.env.rawReasoning;
        }
        if (thinkingLevel === 'xHigh' && !isFirstRender.current) {
            setThinkingLevel('Medium');
        }
        if (activeModel) {
            createAboutSkill(activeModel);
        }
    }, [activeModel]);

    // [THINKING DEPTH AWARENESS] Auto-switch reasoning depth based on model and provider capabilities
    let timeoutThinkingOne;

    useEffect(() => {
        if (isFirstThinkingRender.current) {
            timeoutThinkingOne = setTimeout(() => {
                isFirstThinkingRender.current = false;
                prevProviderRef.current = aiProvider;
            }, 1000);
            return;
        }

        if (prevProviderRef.current !== aiProvider) {
            prevProviderRef.current = aiProvider;
            setThinkingLevel('Low');
        }
        // else {
        //     if (aiProvider === 'Google' && thinkingLevel === 'xHigh') {
        //         if (activeModel && activeModel.toLowerCase().startsWith('gemini-3')) {
        //             setThinkingLevel('High');
        //         }
        //     }
        // }

        return () => {
            clearTimeout(timeoutThinkingOne);
        };
    }, [aiProvider, activeModel]);

    // [TIER AWARENESS] Auto-switch models if moving between Free and Paid tiers
    let timeoutTierOne;

    useEffect(() => {
        if (!apiKey) return;

        if (isFirstRender.current) {
            timeoutTierOne = setTimeout(() => {
                isFirstRender.current = false;
            }, 1500);
            return;
        }

        const defaultModel = getDefaultModel(aiProvider, apiTier);
        let modelDisplayName = defaultModel;
        if (defaultModel.includes('gemma')) {
            modelDisplayName = 'Gemma';
        } else if (defaultModel.includes('deepseek')) {
            modelDisplayName = 'DeepSeek Flash';
        } else if (defaultModel.includes('devstral')) {
            modelDisplayName = 'Devstral';
        } else if (defaultModel.includes('mistral')) {
            modelDisplayName = 'Mistral';
        } else if (defaultModel.includes('gemini')) {
            modelDisplayName = 'Gemini Flash';
        }

        setActiveModel(defaultModel);
        saveSettings({ apiTier, activeModel: defaultModel });
        if (modelDisplayName && false) {
            setMessages(prev => {
                setCompletedIndex(prev.length + 1);
                return [...prev, {
                    id: 'tier-switch-' + Date.now(),
                    role: 'system',
                    text: `**Switched to ${modelDisplayName}.`,
                    isMeta: true
                }];
            });
        }

        return () => {
            clearTimeout(timeoutTierOne);
        };
    }, [apiTier, aiProvider, apiKey]); // Synchronize with both apiTier, aiProvider, and apiKey

    // [ENVIRONMENT AWARENESS] Detect if we are in VS Code, JetBrains, etc.
    const terminalEnv = useMemo(() => {
        const ideName = getIDEName();
        const isIDE = !['Terminal', 'Windows Terminal'].includes(ideName) || !!process.env.VSC_TERMINAL_URL || !!process.env.INTELLIJ_TERMINAL_COMMAND_BLOCKS;
        return {
            isIDE,
            get shortcut() {
                return cachedShortcut;
            }
        };
    }, []);

    const activeCommandRef = useRef(null);
    const execOutputRef = useRef('');

    useEffect(() => { activeCommandRef.current = activeCommand; }, [activeCommand]);
    useEffect(() => { execOutputRef.current = execOutput; }, [execOutput]);

    const [autoAcceptWrites, setAutoAcceptWrites] = useState(false);
    const approvedExtensionsRef = useRef(new Set());
    const approvedFilesRef = useRef(new Set());
    const approvedCommandsRef = useRef(new Set());
    const [pendingApproval, setPendingApproval] = useState(null);
    // FCFS queue for concurrent tool approval calls (e.g. multiple parallel subagents + main agent).
    // pendingApproval always mirrors approvalQueueRef.current[0]; the rest wait their turn.
    const approvalQueueRef = useRef([]);
    const [pendingAsk, setPendingAsk] = useState(null);
    // FCFS queue for concurrent AskUser calls (e.g. multiple parallel subagents).
    // pendingAsk always mirrors askQueueRef.current[0]; the rest wait their turn.
    const askQueueRef = useRef([]);

    const advanceApprovalQueue = () => {
        const next = approvalQueueRef.current[0] || null;
        if (next) {
            setPendingApproval(next);
            setActiveView(next.viewType || 'approval');
        } else {
            setPendingApproval(null);
            setActiveView('chat');
        }
    };

    const enqueueApproval = ({ tool, args, viewType, isOverwrite = false, subagentName = null }) => {
        showUserActionRequiredNotification();
        return new Promise((resolve) => {
            let resolvedFlag = false;
            const approvalId = 'appr-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
            const entry = {
                id: approvalId,
                tool,
                args,
                viewType,
                isOverwrite,
                subagentName,
                resolve: (decision) => {
                    if (resolvedFlag) return;
                    resolvedFlag = true;
                    const wasHead = approvalQueueRef.current[0]?.id === approvalId;
                    approvalQueueRef.current = approvalQueueRef.current.filter(e => e.id !== approvalId);
                    if (wasHead) advanceApprovalQueue();
                    resolve(decision);
                }
            };
            approvalQueueRef.current = [...approvalQueueRef.current, entry];
            if (approvalQueueRef.current.length === 1) {
                setPendingApproval(entry);
                setActiveView(viewType);
            }
        });
    };

    const advanceAskQueue = () => {
        const next = askQueueRef.current[0] || null;
        if (next) {
            setPendingAsk(next);
            setActiveView('ask');
        } else {
            setPendingAsk(null);
            setActiveView('chat');
        }
    };

    const resetPendingApproval = (decision) => {
        const head = approvalQueueRef.current[0];
        if (head) {
            head.resolve(decision || 'deny');
        } else {
            setPendingApproval(null);
            setActiveView('chat');
        }
    };

    const formatDuration = (totalSecs) => {
        const h = Math.floor(totalSecs / 3600);
        const m = Math.floor((totalSecs % 3600) / 60);
        const s = totalSecs % 60;

        let parts = [];
        if (h > 0) parts.push(`${h}h`);
        if (m > 0 || h > 0) parts.push(`${m}m`);
        parts.push(`${s}s`);

        return parts.join(' ');
    };

    const formatMsDuration = (ms) => {
        if (ms < 1000) return `${ms}ms`;
        return formatDuration(Math.floor(ms / 1000));
    };
    const [statusText, setStatusText] = useState(null);
    const [wittyPhrase, setWittyPhrase] = useState('');
    const [hasPasteBlock, setHasPasteBlock] = useState(false);
    const [activeTime, setActiveTime] = useState(0);
    let interval_for_timer;

    useEffect(() => {
        let interval;

        if (statusText && systemSettings.loadingPhrases !== false) {
            const applyPhrase = (phrases) => {
                setWittyPhrase(phrases[Math.floor(Math.random() * phrases.length)]);
            };
            const updatePhrase = () => {
                if (_wittyPhrases) {
                    applyPhrase(_wittyPhrases);
                } else {
                    const isHalloween = process.env.HALLOWEEN_EEGG === 'true' || process.env.HALLOWEEN_EEGG === true;
                    const isFrostbyte = process.env.FROSTBYTE_EEGG === 'true' || process.env.FROSTBYTE_EEGG === true;
                    if (isHalloween) {
                        import('./data/halloween_witty_phrases.js').then(({ HALLOWEEN_WITTY_PHRASES }) => {
                            _wittyPhrases = HALLOWEEN_WITTY_PHRASES;
                            applyPhrase(_wittyPhrases);
                        });
                    } else if (isFrostbyte) {
                        import('./data/frostbyte_witty_phrases.js').then(({ FROSTBYTE_WITTY_PHRASES }) => {
                            _wittyPhrases = FROSTBYTE_WITTY_PHRASES;
                            applyPhrase(_wittyPhrases);
                        });
                    } else {
                        import('./data/witty_phrases.js').then(({ WITTY_LOADING_PHRASES }) => {
                            _wittyPhrases = WITTY_LOADING_PHRASES;
                            applyPhrase(_wittyPhrases);
                        });
                    }
                }
            };
            if (!wittyPhrase) updatePhrase(); // Initial pick
            interval = setInterval(updatePhrase, 10000);
        } else {
            setWittyPhrase('');
        }

        return () => {
            clearInterval(interval);
        }
    }, [statusText, systemSettings]);

    const [isSpinnerActive, setIsSpinnerActive] = useState(true);
    const [isProcessing, setIsProcessing] = useState(false);
    const [isIndexing, setIsIndexing] = useState(false);
    const [indexingStatus, setIndexingStatus] = useState('');
    const [indexEpoch, setIndexEpoch] = useState(0);
    const isIndexingRef = useRef(false);
    useEffect(() => {
        isIndexingRef.current = isIndexing;
    }, [isIndexing]);

    // Verify LanceDB, run background semantic sync, and watch for file changes (60s debounce)
    useEffect(() => {
        if (isInitializing) return;
        let cancelled = false;
        let watcher = null;
        let debounceTimer = null;

        const IGNORED_WATCH_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.semantic-index', 'coverage']);
        const CODE_EXT_RE = /\.(js|jsx|mjs|cjs|ts|tsx|py)$/i;

        (async () => {
            try {
                const { isWorkspaceIndexed, setWorkspaceIndexed } = await import('./semantic-search/embed_state.js');
                const { verifyDb, syncRepo, indexRepoStream, createGitignoreMatcher } = await import('./semantic-search/index.js');

                if (!isWorkspaceIndexed(process.cwd())) {
                    if (parsedArgs.index && !cancelled) {
                        // CLI --index / -i: index quietly in background without locking input
                        for await (const _ev of indexRepoStream(process.cwd())) {
                            if (cancelled) break;
                        }
                        if (!cancelled) setIndexEpoch(e => e + 1);
                    }
                    return;
                }

                const check = await verifyDb(process.cwd());
                if (cancelled) return;

                if (!check.ok) {
                    setWorkspaceIndexed(process.cwd(), false);
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, {
                            id: 'semantic-db-err-' + Date.now(),
                            role: 'system',
                            text: `✦ SEMANTIC INDEX ERROR\n⠀⠀\x1b[2m└─\x1b[22m Local semantic DB failed verification (${check.error}). SemanticSearch disabled — run /index to rebuild.\n⠀`,
                            isMeta: true,
                        }];
                    });
                    return;
                }

                await syncRepo(process.cwd());
                if (cancelled) return;

                const isGitignored = await createGitignoreMatcher(process.cwd());
                if (cancelled) return;

                // Debounced 60s file-change watcher for automatic background sync
                try {
                    watcher = fs.watch(process.cwd(), { recursive: true }, (_eventType, filename) => {
                        if (cancelled || !filename) return;
                        const norm = String(filename).replace(/\\/g, '/');
                        const parts = norm.split('/');
                        if (parts.some(p => IGNORED_WATCH_DIRS.has(p))) return;
                        if (!CODE_EXT_RE.test(norm)) return;
                        if (isGitignored(norm)) return;

                        if (debounceTimer) clearTimeout(debounceTimer);
                        debounceTimer = setTimeout(() => {
                            if (!cancelled && !isIndexingRef.current) {
                                syncRepo(process.cwd()).catch(() => {});
                            }
                        }, 60_000);
                    });
                } catch {
                    // Recursive fs.watch not supported on this platform/path
                }
            } catch {
                // Quiet background sync — never interrupt user session
            }
        })();

        return () => {
            cancelled = true;
            if (debounceTimer) clearTimeout(debounceTimer);
            if (watcher) {
                try { watcher.close(); } catch { /* ignore */ }
            }
        };
    }, [isInitializing, indexEpoch]);

    // [IDLE SUBAGENT WAKE SYSTEM] — When the main agent is idle (no active turn, no queued
    // prompt) and a background subagent finishes or asks a question, the nudge added via
    // addPendingNudge fires the handler registered below. It re-kicks the main agent loop
    // programmatically; the queued nudge itself is injected into history by ai.js
    // (consumePendingNudges), so this only supplies the wake trigger.
    const isProcessingRef = useRef(false);
    const apiKeyReadyRef = useRef(false); // false until first render proves API key ready — never wake during mount
    const wakeGuardRef = useRef(false);
    const handleSubmitRef = useRef(null);
    const triggerIdleWake = async (reason = '') => {
        if (wakeGuardRef.current) return;           // a wake is already in flight
        if (isProcessingRef.current) return;        // main loop busy — its own iterations consume nudges
        if (queuedPromptRef.current) return;        // a queued steering hint/resolution is pending
        if (!apiKeyReadyRef.current) return;        // still in setup mode
        wakeGuardRef.current = true;
        try {
            await handleSubmitRef.current(`[SYSTEM] SubAgent event pending${reason ? ' — ' + reason : ''}`, true);
        } catch (e) { } finally {
            wakeGuardRef.current = false;
        }
    };

    // Mirror state into refs (no deps array = every render, always fresh)
    useEffect(() => {
        isProcessingRef.current = isProcessing;
        apiKeyReadyRef.current = !!(apiKey && (aiProvider !== 'c_openai' || systemSettings.customOpenAIBaseUrl));
    });

    // Keep handleSubmit + (re)register the idle wake handler every render
    useEffect(() => {
        handleSubmitRef.current = handleSubmit;
        setIdleNudgeHandler(() => triggerIdleWake());
    });
    const [isCompressing, setIsCompressing] = useState(false);
    const [escPressed, setEscPressed] = useState(false);
    const [escTimer, setEscTimer] = useState(null);
    const [escPressCount, setEscPressCount] = useState(0);
    const [recentPrompts, setRecentPrompts] = useState([]);
    const escDoubleTimerRef = useRef(null);
    const chatLoadingRef = useRef(false);

    useEffect(() => {
        return () => {
            if (escDoubleTimerRef.current) {
                clearTimeout(escDoubleTimerRef.current);
            }
        };
    }, []);

    const didSignalTerminationRef = useRef(false);
    const [queuedPrompt, setQueuedPrompt] = useState(null);
    const [resolutionData, setResolutionData] = useState(null);
    const [tempModelOverride, setTempModelOverride] = useState(null);

    useEffect(() => setEscPressCount(0), [input]);

    const [messages, rawSetMessages] = useState(() => {
        const logoMsg = { id: 'logo-' + Date.now(), role: 'system', isLogo: true, isMeta: true };
        const isHomeDir = process.cwd() === os.homedir();
        const isSystemDir = (() => {
            const cwd = process.cwd().toLowerCase();
            if (process.platform === 'win32') {
                const winDir = process.env.SystemRoot?.toLowerCase() || 'c:\\windows';
                const progFiles = process.env.ProgramFiles?.toLowerCase() || 'c:\\program files';
                const progFilesX86 = process.env['ProgramFiles(x86)']?.toLowerCase() || 'c:\\program files (x86)';
                return cwd.startsWith(winDir) || cwd.startsWith(progFiles) || cwd.startsWith(progFilesX86);
            } else {
                const sysPaths = ['/bin', '/sbin', '/etc', '/usr', '/var', '/root'];
                return cwd === '/' || sysPaths.some(p => cwd.startsWith(p));
            }
        })();

        const msgs = [logoMsg];
        if (isSystemDir) {
            msgs.push({
                id: 'system-warning',
                role: 'system',
                text: `[CRITICAL SECURITY ALERT] SYSTEM DIRECTORY DETECTED`,
                subText: `You are currently in a PROTECTED SYSTEM DIRECTORY (${process.cwd()}). Operating here is EXTREMELY dangerous as the agent could accidentally corrupt your OS or installed applications. Open FluxFlow in project folder to work safely.`,
                isHomeWarning: true
            });
        } else if (isHomeDir) {
            msgs.push({
                id: 'home-warning',
                role: 'system',
                text: `[SECURITY ALERT] HOME DIRECTORY DETECTED`,
                subText: `You are currently in ${os.homedir()}. Working here is high-risk as the agent may modify system-sensitive configurations. Please open FluxFlow in project folder.`,
                isHomeWarning: true
            });
        }
        return msgs;
    });

    const setMessages = (value) => {
        rawSetMessages(prev => {
            const next = typeof value === 'function' ? value(prev) : value;

            // FAST PATH: Optimized O(1) deduplication without looping
            if (next.length > 1) {
                const last = next[next.length - 1];
                const secondLast = next[next.length - 2];
                if (last?.text?.includes('Request Cancelled') &&
                    secondLast?.text?.includes('Request Cancelled')) {
                    return next.slice(0, -1);
                }
            }
            return next;
        });
    };

    const queuedPromptRef = useRef(null);
    const [btwResponse, setBtwResponse] = useState('');
    const [showBtwBox, setShowBtwBox] = useState(false);
    const btwResponseRef = useRef('');
    const btwClosedRef = useRef(null);

    useEffect(() => {
        if (messages.length === 0) return;
        const lastMsg = messages[messages.length - 1];
        if (lastMsg && (lastMsg.role === 'agent' || lastMsg.role === 'assistant')) {
            const text = lastMsg.text || '';
            const match = text.match(/<answer>([\s\S]*?)(?:<\/answer>|$)/i);
            if (match) {
                const content = match[1].trim();
                if (content && content !== btwResponseRef.current) {
                    setBtwResponse(content);
                    btwResponseRef.current = content;
                    if (btwClosedRef.current !== lastMsg.id) {
                        setShowBtwBox(true);
                    }
                }
            }
        }
    }, [messages]);

    const [completedIndex, setCompletedIndex] = useState(messages.length);
    const [clearKey, setClearKey] = useState(0);

    const lastCompletedBlocksRef = useRef([]);

    // Put this near your hooks
    const cachedHistoryRef = useRef({
        completedIndex: 0,
        columns: 0,
        historicalBlocks: [],
        seenSelections: new Set(),
        chatId: '',
        clearKey: 0,
        theme: ''
    });

    const parsedBlocks = useMemo(() => {
        const columns = terminalSize.columns || 80;
        const SELECTION_REGEX = /Selection: (.*)/;

        let historicalBlocks = [];
        let seenAskSelections = new Set();

        // Check if terminal resized, chat was cleared, session switched, theme changed, or cleared manually
        const isResize = cachedHistoryRef.current.columns !== columns;
        const isClear = completedIndex < cachedHistoryRef.current.completedIndex;
        const isChatChanged = cachedHistoryRef.current.chatId !== chatId;
        const isClearKeyChanged = cachedHistoryRef.current.clearKey !== clearKey;
        const isThemeChanged = cachedHistoryRef.current.theme !== systemSettings.theme;

        if (isResize || isClear || isChatChanged || isClearKeyChanged || isThemeChanged) {
            // SLOW PATH: User resized terminal, cleared chat, reverted, switched sessions or theme. Re-parse history once.
            const completedMsgs = messages.slice(0, completedIndex);
            for (let i = 0; i < completedMsgs.length; i++) {
                const msg = completedMsgs[i];
                if (msg.isAskRecord && msg.text) {
                    const match = msg.text.match(SELECTION_REGEX);
                    if (match && match[1].trim()) {
                        const selection = match[1].trim();
                        if (seenAskSelections.has(selection)) continue;
                        seenAskSelections.add(selection);
                    }
                }
                const parsed = parseMessageToBlocks(msg, columns);
                for (let j = 0; j < parsed.completed.length; j++) historicalBlocks.push(parsed.completed[j]);
                for (let j = 0; j < parsed.active.length; j++) historicalBlocks.push(parsed.active[j]);
            }

            // Save to cache
            cachedHistoryRef.current = {
                completedIndex,
                columns,
                historicalBlocks,
                seenSelections: new Set(seenAskSelections),
                chatId,
                clearKey,
                theme: systemSettings.theme
            };
        } else {
            // FAST PATH: We are chatting or streaming.
            // Grab the EXACT reference from cache (no memory copying!)
            historicalBlocks = cachedHistoryRef.current.historicalBlocks;
            seenAskSelections = cachedHistoryRef.current.seenSelections;

            // If a message just finished streaming, append it to our historical cache
            if (completedIndex > cachedHistoryRef.current.completedIndex) {
                // Clone the array ONLY when a message finishes (rare), not during streaming
                historicalBlocks = [...historicalBlocks];
                seenAskSelections = new Set(seenAskSelections);

                const newMsgs = messages.slice(cachedHistoryRef.current.completedIndex, completedIndex);
                for (let i = 0; i < newMsgs.length; i++) {
                    const msg = newMsgs[i];
                    if (msg.isAskRecord && msg.text) {
                        const match = msg.text.match(SELECTION_REGEX);
                        if (match && match[1].trim()) {
                            const selection = match[1].trim();
                            if (seenAskSelections.has(selection)) continue;
                            seenAskSelections.add(selection);
                        }
                    }
                    const parsed = parseMessageToBlocks(msg, columns);
                    for (let j = 0; j < parsed.completed.length; j++) historicalBlocks.push(parsed.completed[j]);
                    for (let j = 0; j < parsed.active.length; j++) historicalBlocks.push(parsed.active[j]);
                }

                // Update cache
                cachedHistoryRef.current = {
                    completedIndex,
                    columns,
                    historicalBlocks,
                    seenSelections: seenAskSelections,
                    chatId,
                    clearKey
                };
            }
        }

        const activeMsgs = messages.slice(completedIndex);
        const streamingCompletedBlocks = [];
        const activeBlocks = [];

        for (let i = 0; i < activeMsgs.length; i++) {
            const msg = activeMsgs[i];
            if (msg.isAskRecord && msg.text) {
                const match = msg.text.match(SELECTION_REGEX);
                if (match && match[1].trim()) {
                    const selection = match[1].trim();
                    if (seenAskSelections.has(selection)) continue;
                    // Note: We don't add to the Set here, because active blocks might be re-parsed
                }
            }
            const parsed = parseMessageToBlocks(msg, columns);
            for (let j = 0; j < parsed.completed.length; j++) streamingCompletedBlocks.push(parsed.completed[j]);
            for (let j = 0; j < parsed.active.length; j++) activeBlocks.push(parsed.active[j]);
        }

        // Integrate our ref-based active streaming message so lines can commit to Static scrollback immediately
        if (activeStreamingMsgRef.current) {
            const parsed = parseMessageToBlocks(activeStreamingMsgRef.current, columns);
            for (let j = 0; j < parsed.completed.length; j++) streamingCompletedBlocks.push(parsed.completed[j]);
            for (let j = 0; j < parsed.active.length; j++) activeBlocks.push(parsed.active[j]);
        }

        // Combine history cache + newly completed lines from the active stream
        // OPT: Reuse cached reference when nothing new committed (avoids 50k+ item spread on every streaming tick)
        let finalCompleted = streamingCompletedBlocks.length === 0
            ? historicalBlocks
            : historicalBlocks.concat(streamingCompletedBlocks);

        // Give warning so the user can manually clear, preventing real OOM
        if (finalCompleted.length >= 75000) {
            // Clone before mutating — finalCompleted may be the cached historicalBlocks reference
            finalCompleted = [...finalCompleted];
            finalCompleted.push({
                key: `memory-warning-block-${finalCompleted.length}`,
                msg: {
                    role: 'system',
                    text: `⚠️ MEMORY WARNING: CHAT IS GETTING VERY LONG`,
                    subText: `This session has reached ${finalCompleted.length} blocks. To maintain optimal performance and prevent high memory usage, it is highly recommended to save and start a clean chat with /new.`,
                    isHomeWarning: true
                },
                type: 'full-message'
            });
        }

        return {
            completed: finalCompleted,
            active: activeBlocks
        };

    }, [messages, completedIndex, terminalSize.columns, clearKey, chatId, renderTick]);

    // useEffect(() => {
    //     fs.writeFileSync('DEBUG.json', JSON.stringify(parsedBlocks.completed, null, 4));
    // }, [parsedBlocks])


    // Heuristic to detect if terminal is likely waiting for input (ends with ? or :)
    const isTerminalWaitingForInput = useMemo(() => {
        if (!activeCommand || !execOutput) return false;
        const lastChunk = execOutput.trim();
        return lastChunk.endsWith('?') || lastChunk.endsWith(':') || /\[[yYnN/]+\]\s*$/.test(lastChunk) || /\([yYnN]\)\s*$/.test(lastChunk);
    }, [activeCommand, execOutput]);

    // Global Key Listener (ONE listener to rule them all)
    useInput((inputText, key) => {
        // Aggressively swallow focus reporting artifacts
        if (inputText === '\x1b[I' || inputText === '\x1b[O' || inputText === '[I' || inputText === '[O') {
            return;
        }

        // ctrl+r triggers memory info refresh
        if (key.ctrl && (inputText.toLowerCase() === 'r' || inputText === '\x12' || inputText === '\u0012')) {
            getMemoryInfo();
            return;
        }

        if (activeView === 'stats') {
            const isModelBreakdown = statsMode === 'dailyModelBreakdown' || statsMode === 'modelBreakdown';

            if (isModelBreakdown) {
                if (key.tab && !key.shift) {
                    setStatsMode(prev => prev === 'dailyModelBreakdown' ? 'modelBreakdown' : 'dailyModelBreakdown');
                    setStatsScrollOffset(0);
                    return;
                }
                if (key.space || inputText === ' ') {
                    setStatsMode(prev => prev === 'dailyModelBreakdown' ? 'daily' : 'monthly');
                    setStatsScrollOffset(0);
                    setModelBreakdownSearch('');
                    return;
                }
                if (key.escape) {
                    if (modelBreakdownSearch) {
                        setModelBreakdownSearch('');
                        setStatsScrollOffset(0);
                        return;
                    }
                    setActiveView('chat');
                    return;
                }
                if (key.upArrow) {
                    setStatsScrollOffset(prev => Math.max(0, prev - 1));
                    return;
                }
                if (key.downArrow) {
                    setStatsScrollOffset(prev => Math.min(maxScrollRef.current, prev + 1));
                    return;
                }
                if (key.backspace || key.delete) {
                    setModelBreakdownSearch(prev => prev.slice(0, -1));
                    setStatsScrollOffset(0);
                    return;
                }
                if (inputText && inputText !== ' ' && !key.space && !key.ctrl && !key.meta && inputText.length === 1 && inputText.charCodeAt(0) >= 32) {
                    setModelBreakdownSearch(prev => prev + inputText);
                    setStatsScrollOffset(0);
                    return;
                }
                return;
            }

            if (key.tab && !key.shift) {
                setStatsMode(prev => prev === 'daily' ? 'monthly' : 'daily');
                setStatsScrollOffset(0);
                return;
            }
            if (key.space || inputText === ' ') {
                setStatsMode(prev => prev === 'daily' ? 'dailyModelBreakdown' : 'modelBreakdown');
                setStatsScrollOffset(0);
                setModelBreakdownSearch('');
                return;
            }
            if (key.upArrow) {
                setStatsScrollOffset(prev => Math.max(0, prev - 1));
                return;
            }
            if (key.downArrow) {
                setStatsScrollOffset(prev => Math.min(maxScrollRef.current, prev + 1));
                return;
            }
        }

        if (showBridgeRejection) {
            if (key.return || key.escape) {
                rejectionDismissedRef.current = true;
                setShowBridgeRejection(null);
            }
            return;
        }

        if (showBridgePromo) {
            const ideName = getIDEName();
            const options = getPromoOptions(ideName);

            if (key.upArrow) {
                setPromoSelectedIndex(prev => (prev > 0 ? prev - 1 : options.length - 1));
            } else if (key.downArrow) {
                setPromoSelectedIndex(prev => (prev < options.length - 1 ? prev + 1 : 0));
            } else if (key.return) {
                const opt = options[promoSelectedIndex];
                if (opt.action === 'dismiss') {
                    setShowBridgePromo(false);
                } else if (opt.url) {
                    const openCmd = process.platform === 'win32' ? `start ${opt.url}` : process.platform === 'darwin' ? `open ${opt.url}` : `xdg-open ${opt.url}`;
                    exec(openCmd);
                    setShowBridgePromo(false);
                }
            }
            return;
        }

        // [LIVE TERMINAL FOCUS TOGGLE]
        if (key.tab && activeCommand) {
            setIsTerminalFocused(prev => !prev);
            return;
        }

        // [LIVE TERMINAL INPUT FORWARDING]
        if (isTerminalFocused && activeCommand) {
            // Let PageUp, PageDown, and Ctrl+O pass to TerminalBox scroll handlers
            const isPgUp = key.pageUp || inputText === '\x1b[5~' || inputText === '[5~';
            const isPgDn = key.pageDown || inputText === '\x1b[6~' || inputText === '[6~';
            const isCtrlO = key.ctrl && (inputText === 'o' || inputText === '\x0f');

            if (isPgUp || isPgDn || isCtrlO) {
                return;
            }

            if (key.return) {
                if (isActiveCommandPty) {
                    // PTY processes (conpty/winpty on Windows, pty on Linux/Mac) expect bare \r for Enter
                    writeToActiveCommand('\r');
                } else {
                    // Non-PTY stdin: \r\n on Windows, \n on Unix
                    const isWin = process.platform === 'win32';
                    writeToActiveCommand(isWin ? '\r\n' : '\n');
                    setExecOutput(prev => prev + '\n');
                }
            } else if (key.backspace || key.delete) {
                if (isActiveCommandPty) {
                    writeToActiveCommand('\x7f'); // ASCII DEL for backspace in many TTYs
                } else {
                    writeToActiveCommand('\b \b');
                    setExecOutput(prev => prev.slice(0, -1)); // Rudimentary backspace mirroring
                }
            } else if (key.upArrow) {
                writeToActiveCommand(key.shift ? '\x1B[1;2A' : '\x1B[A');
            } else if (key.downArrow) {
                writeToActiveCommand(key.shift ? '\x1B[1;2B' : '\x1B[B');
            } else if (key.rightArrow) {
                writeToActiveCommand(key.shift ? '\x1B[1;2C' : '\x1B[C');
            } else if (key.leftArrow) {
                writeToActiveCommand(key.shift ? '\x1B[1;2D' : '\x1B[D');
            } else if (key.escape) {
                writeToActiveCommand('\x1B');
            } else if (key.ctrl && inputText) {
                const charCode = inputText.toLowerCase().charCodeAt(0);
                if (charCode >= 97 && charCode <= 122) { // a-z
                    writeToActiveCommand(String.fromCharCode(charCode - 96));
                } else {
                    writeToActiveCommand(inputText);
                }
            } else if (inputText) {
                writeToActiveCommand(inputText);
                if (!isActiveCommandPty) setExecOutput(prev => prev + inputText);
            }
            return;
        }

        // Provider Budget Select keyboard handling
        if (activeView === 'providerBudgetSelect') {
            const PBS_PROVIDERS = ['Google', 'DeepSeek', 'Mistral', 'NVIDIA', 'OpenRouter', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside', 'ExpLabs', 'TokenHarbor', 'Infron', 'Numes', 'APInex', 'xKiro', 'CoArena'];
            if (key.upArrow) {
                setPbsCursor(c => (c - 1 + PBS_PROVIDERS.length) % PBS_PROVIDERS.length);
                return;
            } else if (key.downArrow) {
                setPbsCursor(c => (c + 1) % PBS_PROVIDERS.length);
                return;
            } else if (inputText === ' ') {
                const prov = PBS_PROVIDERS[pbsCursor];
                setPbsSelected(s => ({ ...s, [prov]: !s[prov] }));
                return;
            } else if (key.return) {
                const chosenProviders = PBS_PROVIDERS.filter(p => pbsSelected[p]);
                if (chosenProviders.length === 0) return;
                const updatedQuotas = { ...quotas, providerBudgets: { ...(quotas.providerBudgets || {}), __useProvider: true } };
                setQuotas(updatedQuotas);
                setProviderBudgetQueue(chosenProviders);
                setProviderBudgetCursor(0);
                setPbsCursor(0);
                setActiveView('providerBudgetFlow');
                return;
            } else if (key.escape) {
                setActiveView('budgetTypeSelect');
                return;
            }
            return;
        }

        // Provider Budget Form keyboard handling
        if (activeView === 'providerBudgetFlow') {
            const totalRows = providerBudgetQueue.length;
            const totalFields = totalRows * 4 + 1;
            if (key.upArrow) {
                setPbfFieldIndex(i => {
                    if (i === totalFields - 1) {
                        return Math.max(0, (totalRows - 1) * 4);
                    }
                    if (i >= 4) return i - 4;
                    return i;
                });
                return;
            } else if (key.downArrow) {
                setPbfFieldIndex(i => {
                    if (i === totalFields - 1) return i;
                    if (i + 4 < totalFields - 1) return i + 4;
                    return totalFields - 1;
                });
                return;
            } else if (key.leftArrow) {
                setPbfFieldIndex(i => {
                    if (i === totalFields - 1) return i;
                    if (i % 4 > 0) return i - 1;
                    return i;
                });
                return;
            } else if (key.rightArrow || key.tab) {
                setPbfFieldIndex(i => {
                    if (i === totalFields - 1) return i;
                    if (i + 1 < totalFields) return i + 1;
                    return i;
                });
                return;
            } else if (key.return) {
                if (pbfFieldIndex === totalFields - 1) {
                    const rawPB = quotas.providerBudgets || {};
                    const cleaned = { __useProvider: true };
                    for (const prov of providerBudgetQueue) {
                        const formProv = pbfFormState[prov] || {};
                        cleaned[prov] = {
                            agentLimit: 9999999999,
                            tokenLimit: parseInt(formProv.tokenLimit, 10) || 0,
                            monthlyTokenLimit: parseInt(formProv.monthlyTokenLimit, 10) || 0,
                            dailyCostLimit: parseFloat(formProv.dailyCostLimit) || 0,
                            monthlyCostLimit: parseFloat(formProv.monthlyCostLimit) || 0
                        };
                    }
                    const finalCleanedQuotas = { ...quotas, providerBudgets: cleaned };
                    setQuotas(finalCleanedQuotas);
                    saveSettings({ apiTier, quotas: finalCleanedQuotas });
                    const returnMode = budgetReturnView === 'settings' ? 'resetMode' : 'budgetResetMode';
                    setActiveView(returnMode);
                } else {
                    setPbfFieldIndex(i => Math.min(totalFields - 1, i + 1));
                }
                return;
            } else if (key.escape) {
                setActiveView('providerBudgetSelect');
                return;
            }
            return;
        }

        // 1. ESC Logic
        if (key.escape) {
            if (showBtwBox) {
                setShowBtwBox(false);
                if (messages.length > 0) {
                    const lastMsg = messages[messages.length - 1];
                    if (lastMsg) {
                        btwClosedRef.current = lastMsg.id;
                    }
                }
                return;
            }
            if (suggestions.length > 0 && activeView === 'chat') {
                setIsFilePickerDismissed(true);
                return;
            }
            if (confirmExit) {
                setConfirmExit(false);
                return;
            }
            if (isProcessing || activeCommand || pendingApproval || pendingAsk) {
                didSignalTerminationRef.current = true;
                signalTermination();
                terminateActiveCommand();
                if (pendingApproval || approvalQueueRef.current.length > 0) {
                    // Drain every queued approval so no subagent is left waiting on an unresolved promise.
                    const pendingApprovals = [...approvalQueueRef.current];
                    approvalQueueRef.current = [];
                    setPendingApproval(null);
                    pendingApprovals.forEach(entry => {
                        try { entry.resolve('deny'); } catch { /* ignore */ }
                    });
                }
                if (pendingAsk || askQueueRef.current.length > 0) {
                    // Drain every queued AskUser so no subagent is left waiting on an unresolved promise.
                    const pendingAsks = [...askQueueRef.current];
                    askQueueRef.current = [];
                    setPendingAsk(null);
                    pendingAsks.forEach(entry => {
                        try { entry.resolve(null); } catch { /* ignore */ }
                    });
                }
                setEscPressed(false);
                if (escTimer) clearTimeout(escTimer);
            } else {
                if (activeView === 'revert') {
                    setActiveView('chat');
                    setEscPressCount(0);
                } else if (activeView !== 'chat' && activeView !== 'settings') {
                    setActiveView('chat');
                } else {
                    if (!apiKey && setupStep === 1) {
                        setSetupStep(0);
                        setTempKey('');
                        return;
                    }
                    setEscPressCount(prev => {
                        const nextCount = prev + 1;
                        if (nextCount === 1) {
                            if (escDoubleTimerRef.current) clearTimeout(escDoubleTimerRef.current);
                            escDoubleTimerRef.current = setTimeout(() => setEscPressCount(0), 2000);
                        } else if (nextCount === 2) {
                            if (escDoubleTimerRef.current) clearTimeout(escDoubleTimerRef.current);
                            setEscPressCount(0);

                            if (input.length > 0) {
                                setInput('');
                            } else {
                                RevertManager.getChatHistory(chatId).then(prompts => {
                                    if (prompts.length > 0) {
                                        setRecentPrompts(prompts.reverse()); // latest first
                                        setActiveView('revert');
                                    } else {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: 'revert-empty-' + Date.now(), role: 'system', text: '✦ Nothing to revert to.\n⠀', isMeta: true }];
                                        });
                                    }
                                });
                            }
                        }
                        return nextCount;
                    });
                }
            }
        }

        // 2. Suggestion Interaction (Arrows & Enter)
        // When the user is cycling prompt history, arrows belong to history —
        // don't let the suggestion selector swallow them.
        if (suggestions.length > 0 && activeView === 'chat' && historyCursor === -1) {
            if (key.upArrow) {
                setSelectedIndex(prev => {
                    let nextIdx = prev > 0 ? prev - 1 : suggestions.length - 1;
                    let loops = 0;
                    while (nextIdx !== prev && loops < suggestions.length) {
                        const sug = suggestions[nextIdx];
                        const cmdName = sug?.cmd || sug || '';
                        if (typeof cmdName === 'string' && cmdName.trimStart().startsWith('---')) {
                            nextIdx = nextIdx > 0 ? nextIdx - 1 : suggestions.length - 1;
                            loops++;
                        } else {
                            break;
                        }
                    }
                    return nextIdx;
                });
                return;
            }
            if (key.downArrow) {
                setSelectedIndex(prev => {
                    let nextIdx = prev < suggestions.length - 1 ? prev + 1 : 0;
                    let loops = 0;
                    while (nextIdx !== prev && loops < suggestions.length) {
                        const sug = suggestions[nextIdx];
                        const cmdName = sug?.cmd || sug || '';
                        if (typeof cmdName === 'string' && cmdName.trimStart().startsWith('---')) {
                            nextIdx = nextIdx < suggestions.length - 1 ? nextIdx + 1 : 0;
                            loops++;
                        } else {
                            break;
                        }
                    }
                    return nextIdx;
                });
                return;
            }
            if (key.return) {
                // Return handling is now coordinated with TextInput onSubmit for stability
                return;
            }
        }

        // 3. Tab Completion — Accept suggestion like Enter does
        if (key.tab && activeView === 'chat') {
            if (suggestions.length > 0) {
                const nextMatch = suggestions[selectedIndex] || suggestions[0];
                const parts = input.split(' ');
                if (parts.length === 1) {
                    setInput(nextMatch.cmd + ' ');
                } else {
                    // Replace the last part (the query) with the selected command
                    const parentParts = parts.slice(0, -1);
                    setInput(parentParts.join(' ') + ' ' + nextMatch.cmd + ' ');
                }
                setSelectedIndex(0);
                setInputKey(prev => prev + 1);
                return;
            } else if (input.trim() === '') {
                // Switch modes when input is empty and TAB is pressed (with 1s debounce)
                const now = Date.now();
                if (now - tabDebounceRef.current < 500) {
                    return;
                }
                tabDebounceRef.current = now;
                const modes = ['Flux', 'Flow', 'ICU', 'FluxCU'];
                const nextIdx = (modes.indexOf(mode) + 1) % modes.length;
                const newMode = modes[nextIdx >= 0 ? nextIdx : 0];
                setMode(newMode);

                setMessages(prev => [...prev, { id: Date.now(), role: 'system', text: `✦ Mode switched to ${getModeDisplayName(newMode)}\n⠀`, isMeta: true }]);
                return;
            }
        }

        // 3. CTRL+C Protocol (Clear input OR Exit)
        if (key.ctrl && inputText === 'c' && activeView !== 'exit') {
            if (input.length > 0) {
                // If there's text, act as a "clear line" cancel
                setInput('');
                return;
            }

            if (key.shift) {
                // Instant bypass for power users
                setActiveView('exit');
                setConfirmExit(false);
                return;
            }
            if (!confirmExit) {
                setConfirmExit(true);
            } else {
                setActiveView('exit');
                setConfirmExit(false);
            }
        }

        // 4. Modifier + Enter (Newline Protocol - Supports Shift/Ctrl/Alt/Meta)
        if (key.return && (key.shift || key.ctrl || key.meta || key.leftAlt || key.rightAlt)) {
            setInput(prev => prev.replace(/\\\r?$/, '').replace(/\r?$/, '') + '\n');
        }
    });

    useEffect(() => {
        // Enable Focus Reporting (DEC mode 1004)
        process.stdout.write('\x1b[?1004h');

        const onData = (data) => {
            const str = data.toString();
            if (str.includes('\x1b[I')) {
                setIsAppFocused(true);
                lastFocusEventTime.current = Date.now();
            } else if (str.includes('\x1b[O')) {
                setIsAppFocused(false);
                lastFocusEventTime.current = Date.now();
            }
        };

        process.stdin.on('data', onData);

        return () => {
            // Disable Focus Reporting on exit
            process.stdout.write('\x1b[?1004l');
            process.stdin.off('data', onData);
        };
    }, []);

    const prevThemeRef = useRef(systemSettings.theme);
    useEffect(() => {
        if (prevThemeRef.current && prevThemeRef.current !== systemSettings.theme) {
            prevThemeRef.current = systemSettings.theme;
            if (stdout) {
                stdout.write('\x1b[2J\x1b[3J\x1b[H');
                if (stdout.isTTY) {
                    stdout.write('\x1b[?2004h');
                }
            }
            setClearKey(prev => prev + 1);
            clearBlocksCache();
        } else {
            prevThemeRef.current = systemSettings.theme;
        }
    }, [systemSettings.theme, stdout]);

    useEffect(() => {
        async function init() {
            // Register the rejection handler before connecting so we never miss a handshake
            registerBridgeRejectionListener((info) => {
                const reason = info?.reason || 'cwd_mismatch';
                bridgeRejectRef.current = reason;
                setShowBridgePromo(false);
                // Don't re-nag if the user already acknowledged it this session
                if (!rejectionDismissedRef.current) {
                    setShowBridgeRejection(reason);
                }
            });

            // 0. Initialize IDE Bridge with dynamic version
            try {
                const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
                initBridge(versionFluxflow || pkg.version || '2.0.0');
            } catch (e) {
                initBridge('2.0.0');
            }

            // Set custom terminal tab title (Standard + VS Code specific)
            if (process.stdout.isTTY) {
                process.stdout.write('\x1b]0;FluxFlow\x07');
                process.stdout.write('\x1b]633;P;TerminalTitle=FluxFlow\x07');
            }

            // 0. System Integrity Check (Build-in Chromium)
            if (!(await checkPuppeteerReady())) {
                setInstallingDepsStatus('✦ Installing Required dependencies... (One-time setup)');
                await installPuppeteerBrowser((status) => {
                    setInstallingDepsStatus(status);
                });
                setInstallingDepsStatus(null);
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    return [...prev, { id: 'setup-done-' + Date.now(), role: 'system', text: '✦ Dependencies Verified:\n⠀⠀\x1b[2m└─\x1b[22m Chromium browser installed successfully.\n⠀', isMeta: true }];
                });
            }

            // 1. Load persisted settings
            const saved = await loadSettings();
            originalAllowExternalAccessRef.current = saved.systemSettings?.allowExternalAccess ?? false;
            originalMemoryRef.current = saved.systemSettings?.memory ?? true;
            if (parsedArgs.mode) {
                setMode(parsedArgs.mode);
            } else {
                setMode(saved.mode);
            }
            setActiveDisplay(saved.display ?? 0);
            if (parsedArgs.thinking) {
                setThinkingLevel(parsedArgs.thinking);
            } else {
                setThinkingLevel(saved.thinkingLevel);
            }

            const startupProvider = parsedArgs.provider || saved.aiProvider || 'Google';
            setAiProvider(startupProvider);

            const providerTiers = saved.quotas?.providerTiers || {};
            const currentTier = providerTiers[startupProvider] || saved.apiTier || 'Free';

            persistedModelRef.current = saved.activeModel;
            if (parsedArgs.model) {
                setActiveModel(parsedArgs.model);
            } else if (parsedArgs.provider) {
                const defaultModel = getDefaultModel(startupProvider, currentTier);
                setActiveModel(defaultModel);
            } else {
                setActiveModel(saved.activeModel);
            }

            setShowFullThinking(saved.showFullThinking);
            setApiTier(currentTier);
            setQuotas(saved.quotas || { limitMode: 'Daily', agentLimit: 99999999, tokenLimit: 99999999999999, backgroundLimit: 999999, searchLimit: 100, customModelId: '', customLimit: 0, providerBudgets: {} });
            const freshSettings = {
                memory: true,
                autoExec: false,
                autoDeleteHistory: '7d',
                autoUpdate: false,
                updateManager: 'npm',
                customUpdateCommand: '',
                ...(saved.systemSettings || {})
            };

            if (parsedArgs.memory === 'on') {
                freshSettings.memory = true;
            } else if (parsedArgs.memory === 'off') {
                freshSettings.memory = false;
            }

            if (startupProvider === 'NVIDIA' && process.env.NVIDIA_BASE_URL) {
                freshSettings.memory = false;
                setMessages(prev => [
                    ...prev,
                    {
                        role: 'system',
                        text: '✦ MEMORY\n⠀⠀\x1b[2m└─\x1b[22m Currently not available.\n⠀',
                        isMeta: true
                    }
                ]);
            }

            if (parsedArgs.package) {
                freshSettings.updateManager = parsedArgs.package;
            }

            if (parsedArgs.autoDel) {
                freshSettings.autoDeleteHistory = parsedArgs.autoDel;
            }

            if (parsedArgs.autoExec === 'on') {
                freshSettings.autoExec = true;
            } else if (parsedArgs.autoExec === 'off') {
                freshSettings.autoExec = false;
            }

            if (parsedArgs.externalAccess === 'on') {
                freshSettings.allowExternalAccess = true;
            } else if (parsedArgs.externalAccess === 'off') {
                freshSettings.allowExternalAccess = false;
            }

            if (parsedArgs.playground) {
                freshSettings.allowExternalAccess = false;
                freshSettings.memory = false;
            }

            setSystemSettings(freshSettings);
            setProfileData(saved.profileData);
            setImageSettings(saved.imageSettings || { keyType: 'Default', quality: 'Low-High', apiKey: '' });
            setAutoCompletion({ enabled: false, model: 'Default', provider: '', baseUrl: '', ...(saved.autoCompletion || {}) });

            // 2. Load API key
            let key = parsedArgs.key;
            if (!key) {
                key = await getProviderAPIKey(startupProvider);
            }
            if (startupProvider === 'c_openai') {
                const effectiveKey = key || '';
                setApiKey(effectiveKey);
                initAI(effectiveKey, { aiProvider: startupProvider, onIDEApproval: resetPendingApproval });
            } else if (key) {
                setApiKey(key);
                initAI(key, { aiProvider: startupProvider, onIDEApproval: resetPendingApproval }); // Initialize SDK
            }

            // 3. Clean up old history and logs (older than 7 days)
            if (saved.systemSettings?.autoDeleteHistory) {
                cleanupOldHistory(saved.systemSettings.autoDeleteHistory);
            }
            // cleanupOldLogs(LOGS_DIR);

            // Purge playground session + folder when starting in normal mode
            if (!parsedArgs.playground) {
                deleteChat(PLAYGROUND_CHAT_ID).catch(() => { });
                fs.remove(path.join(DATA_DIR, 'playground')).catch(() => { });
            }

            // 4. Check for updates
            performVersionCheck(false, freshSettings);

            // 5. Prime usage cache and handle resume flag concurrently
            await Promise.all([
                initUsage(),
                RevertManager.recoverCrashedTransaction()
            ]);

            if (parsedArgs.resume) {
                const h = await loadHistory();
                const id = parsedArgs.resume;
                if (h[id]) {
                    const prevWorkspace = getChatWorkspacePath(id);
                    const workspaceMismatch = prevWorkspace && !isSameWorkspace(prevWorkspace, process.cwd()) ? prevWorkspace : null;
                    setResumePathLock(workspaceMismatch);
                    chatLoadingRef.current = true;
                    setChatId(id);
                    const savedData = await loadChatContext(id);
                    chatTokenStartRef.current = sessionTotalTokens - savedData.total;
                    chatCachedTokenStartRef.current = sessionTotalCachedTokens;
                    chatSessionPromptStartRef.current = sessionTotalPromptTokens;
                    recentTurnsCacheRef.current = [];
                    setChatTokens(savedData.total);
                    setChatCachedTokens(0);
                    setChatCacheTokenLatest(0);
                    setChatPromptTokens(0);
                    setSessionStats({ tokens: savedData.context });
                    chatLoadingRef.current = false;

                    const resumedMsgs = [...h[id].messages];
                    const hasLogo = resumedMsgs[0]?.text?.includes('░░░███');
                    if (!hasLogo) {
                        resumedMsgs.unshift({ id: 'logo-' + Date.now(), role: 'system', isLogo: true, isMeta: true });
                    }
                    setMessages(resumedMsgs);
                    setActiveView('chat');
                    setMessages(prev => {
                        const newMsgs = [...prev, { id: 'sys-' + Date.now(), role: 'system', text: `✦ SESSION RESUMED\n⠀⠀\x1b[2m└─\x1b[22m '${id}'.\n⠀`, isMeta: true }];
                        setCompletedIndex(newMsgs.length);
                        return newMsgs;
                    });
                } else {
                    setMessages(prev => [...prev, { id: 'sys-err-' + Date.now(), role: 'system', text: `✦ Chat session [${id}] not found. Started new session.\n⠀`, isMeta: true }]);
                }
            }

            if (parsedArgs.playground) {
                // Lock CWD to DATA_DIR/playground for the entire playground session
                const playgroundDir = path.join(DATA_DIR, 'playground');
                try { fs.ensureDirSync(playgroundDir); process.chdir(playgroundDir); } catch (e) { /* ignore */ }

                // Auto-restore playground session history if it exists
                const playgroundHistory = await loadHistory();
                if (playgroundHistory[PLAYGROUND_CHAT_ID]) {
                    chatLoadingRef.current = true;
                    const savedData = await loadChatContext(PLAYGROUND_CHAT_ID);
                    chatTokenStartRef.current = sessionTotalTokens - savedData.total;
                    chatCachedTokenStartRef.current = sessionTotalCachedTokens;
                    chatSessionPromptStartRef.current = sessionTotalPromptTokens;
                    recentTurnsCacheRef.current = [];
                    setChatTokens(savedData.total);
                    setChatCachedTokens(0);
                    setChatCacheTokenLatest(0);
                    setChatPromptTokens(0);
                    setSessionStats({ tokens: savedData.context });
                    chatLoadingRef.current = false;

                    const resumedMsgs = [...playgroundHistory[PLAYGROUND_CHAT_ID].messages];
                    if (!resumedMsgs[0]?.isLogo) {
                        resumedMsgs.unshift({ id: 'logo-' + Date.now(), role: 'system', isLogo: true, isMeta: true });
                    }
                    setMessages(resumedMsgs);
                    setMessages(prev => {
                        const newMsgs = [...prev, {
                            id: 'playground-' + Date.now(), role: 'system',
                            text: `✦ PLAYGROUND Session restored\n⠀⠀\x1b[2m└─\x1b[22m CWD locked to: '${playgroundDir}'.\n⠀`,
                            isMeta: true
                        }];
                        setCompletedIndex(newMsgs.length);
                        return newMsgs;
                    });
                } else {
                    // First-ever playground launch
                    setMessages(prev => {
                        const newMsgs = [...prev, {
                            id: 'playground-' + Date.now(), role: 'system',
                            text: `✦ PLAYGROUND Mode active\n⠀⠀\x1b[2m└─\x1b[22m CWD locked to: 'FluxFlow/playground'.\n⠀`,
                            isMeta: true
                        }];
                        setCompletedIndex(newMsgs.length);
                        return newMsgs;
                    });
                }
            }

            // Check keybindings configuration
            const detectedIde = getIDEName();
            const isIDE = !['Terminal', 'Windows Terminal'].includes(detectedIde);
            if (isIDE) {
                const kbPath = getKeybindingsPath(detectedIde);
                if (kbPath) {
                    try {
                        let bindings = [];
                        if (fs.existsSync(kbPath)) {
                            const content = fs.readFileSync(kbPath, 'utf8').trim();
                            if (content) {
                                bindings = parseJsonc(content);
                            }
                        }
                        if (!hasShiftEnterBinding(bindings)) {
                            setActiveView('keybindingsPrompt');
                        } else {
                            cachedShortcut = 'Shift + Enter';
                        }
                    } catch (e) {
                        // Ignore parse errors or check failures
                    }
                }
            }

            if (isInitializing) {
                // Eagerly load the browser pool so persistent mode can arm its 3s auto-start.
                // Otherwise the module is only reached lazily via tools.js on first web_search/web_scrape/write_pdf.
                import('./utils/browser_pool.js').catch(() => { /* pool init is best-effort */ });
            }

            setIsInitializing(false);
        }
        init();
    }, []);

    // [SAFE-EXIT TIMER]
    useEffect(() => {
        let timer;
        if (confirmExit) {
            setExitCountdown(10);
            timer = setInterval(() => {
                setExitCountdown(prev => {
                    if (prev <= 1) {
                        setConfirmExit(false);
                        return 0;
                    }
                    return prev - 1;
                });
            }, 1000);
        }
        return () => {
            if (timer) clearInterval(timer);
        };
    }, [confirmExit]);

    // Auto-save watcher
    useEffect(() => {
        if (!isInitializing) {
            const modelToSave = (parsedArgs.model && activeModel === parsedArgs.model) ? persistedModelRef.current : activeModel;
            let settingsToSave = systemSettings;
            if (parsedArgs.playground) {
                settingsToSave = {
                    ...systemSettings,
                    allowExternalAccess: originalAllowExternalAccessRef.current,
                    memory: originalMemoryRef.current
                };
            }
            saveSettings({
                mode,
                thinkingLevel,
                aiProvider,
                activeModel: modelToSave || activeModel,
                showFullThinking,
                systemSettings: settingsToSave,
                profileData,
                imageSettings,
                autoCompletion,
                apiTier
            });
        }
    }, [mode, thinkingLevel, aiProvider, activeModel, showFullThinking, systemSettings, profileData, imageSettings, autoCompletion, isInitializing, parsedArgs, apiTier]);

    const handleSetup = async (val) => {
        const key = val.trim();

        const validators = {
            Google: {
                prefix: '',
                minLength: 0,
            },
            OpenRouter: {
                prefix: '',
                minLength: 0,
            },
            DeepSeek: {
                prefix: '',
                minLength: 0,
            },
            Mistral: {
                prefix: '',
                minLength: 0,
            },
            NVIDIA: {
                prefix: '',
                minLength: 0,
            },
            Ollama: {
                prefix: '',
                minLength: 0,
            },
            InferX: {
                prefix: '',
                minLength: 0,
            },
            SenseNova: {
                prefix: '',
                minLength: 0,
            },
            AIHubMix: {
                prefix: '',
                minLength: 0,
            },
            Poolside: {
                prefix: '',
                minLength: 0,
            },
            '9router': {
                prefix: '',
                minLength: 0,
            },
            ExpLabs: {
                prefix: '',
                minLength: 0,
            },
            TokenHarbor: {
                prefix: '',
                minLength: 0,
            },
            Infron: {
                prefix: '',
                minLength: 0,
            },
            Numes: {
                prefix: '',
                minLength: 0,
            },
            APInex: {
                prefix: '',
                minLength: 0,
            },
            xKiro: {
                prefix: '',
                minLength: 0,
            },
            CoArena: {
                prefix: '',
                minLength: 0,
            },
        };

        const { prefix, minLength } = validators[aiProvider] ?? {
            prefix: '',
            minLength: 0,
        };

        const isOllamaLocalEscape = (aiProvider === 'Ollama' || aiProvider === '9router') && (key.trim() === 'LOCAL' || key.trim() === '');
        const isCustomOpenAI = aiProvider === 'c_openai';
        const effectiveKey = isOllamaLocalEscape ? 'LOCAL' : key;

        if (isCustomOpenAI) {
            const cleanUrl = key.trim().replace(/\/+$/, '');
            const newSys = { ...systemSettings, customOpenAIBaseUrl: cleanUrl, memory: false };
            setSystemSettings(newSys);

            const savedKey = await getProviderAPIKey('c_openai');
            const effKey = savedKey || '';
            setApiKey(effKey);
            initAI(effKey, { aiProvider: 'c_openai', onIDEApproval: resetPendingApproval });

            const defaultModel = getDefaultModel('c_openai', apiTier) || '';
            setActiveModel(defaultModel);

            await saveSettings({
                mode,
                thinkingLevel,
                aiProvider: 'c_openai',
                activeModel: defaultModel,
                showFullThinking,
                systemSettings: newSys,
                profileData,
                imageSettings,
                autoCompletion,
                apiTier
            });

            setMessages(prev => [
                ...prev,
                {
                    role: 'system',
                    text: `✦ Custom (OpenAI) Base URL saved!\n⠀⠀\x1b[2m└─\x1b[22m Endpoint: ${cleanUrl}${defaultModel ? `\n⠀⠀\x1b[2m└─\x1b[22m Model: ${defaultModel}` : ''}\n⠀⠀\x1b[2m└─\x1b[22m Memory is not available with Custom (OpenAI).\n⠀`,
                    isMeta: true
                }
            ]);
            setTempKey('');
            return;
        }

        if (isOllamaLocalEscape || (key.startsWith(prefix) && key.length >= minLength)) {
            await saveProviderAPIKey(aiProvider, effectiveKey);
            setApiKey(effectiveKey);
            initAI(effectiveKey, { aiProvider, onIDEApproval: resetPendingApproval }); // Initialize SDK

            let defaultModel = 'gemma-4-31b-it';
            if (aiProvider === 'OpenRouter') {
                defaultModel = 'google/gemma-4-31b-it:free';
            } else if (aiProvider === 'DeepSeek') {
                defaultModel = 'deepseek-v4-flash';
            } else if (aiProvider === 'NVIDIA') {
                defaultModel = 'deepseek-ai/deepseek-v4-flash';
            } else if (aiProvider === 'Ollama' || aiProvider === '9router') {
                defaultModel = activeModel || '';
            } else if (aiProvider === 'InferX' || aiProvider === 'SenseNova' || aiProvider === 'AIHubMix' || aiProvider === 'Poolside' || aiProvider === 'ExpLabs' || aiProvider === 'TokenHarbor' || aiProvider === 'Infron' || aiProvider === 'Numes' || aiProvider === 'APInex' || aiProvider === 'xKiro' || aiProvider === 'CoArena') {
                defaultModel = getDefaultModel(aiProvider, apiTier) || '';
            }
            setActiveModel(defaultModel);

            let newSys = { ...systemSettings };
            if (isOllamaLocalEscape && aiProvider === 'Ollama') {
                newSys = { ...newSys, ollamaEndpoint: 'Local' };
                setSystemSettings(newSys);
            }
            if (aiProvider === 'Ollama' || aiProvider === 'InferX' || aiProvider === 'SenseNova' || aiProvider === 'AIHubMix' || aiProvider === 'Poolside' || aiProvider === '9router' || aiProvider === 'ExpLabs' || aiProvider === 'TokenHarbor' || aiProvider === 'Infron' || aiProvider === 'Numes' || aiProvider === 'APInex' || aiProvider === 'xKiro' || aiProvider === 'CoArena') {
                newSys = { ...newSys, memory: false };
                setSystemSettings(newSys);
            }
            let warningMsg = '';
            if (aiProvider === '9router') {
                const check = await check9RouterReachable();
                if (!check.ok) {
                    warningMsg = `\n\n\x1b[33m✦ WARNING: 9router does not appear to be running on ${check.url}.\x1b[39m\n⠀⠀\x1b[2m└─\x1b[22m To start 9router: \x1b[36mnpx 9router\x1b[39m or \x1b[36mnpm i -g 9router && 9router\x1b[39m`;
                }
            }

            setMessages(prev => [...prev, { role: 'system', text: `✦ ${aiProvider} API Key saved successfully! ${defaultModel ? `\n⠀⠀\x1b[2m└─\x1b[22m Model set to ${defaultModel}.` : ''}${isOllamaLocalEscape && aiProvider === 'Ollama' ? '\n✦ Ollama Endpoint switched to Local.\n  └─⠀' : '\n\n✦⠀'}${aiProvider === 'Ollama' || aiProvider === 'InferX' || aiProvider === 'SenseNova' || aiProvider === 'AIHubMix' || aiProvider === 'Poolside' || aiProvider === '9router' || aiProvider === 'ExpLabs' || aiProvider === 'TokenHarbor' || aiProvider === 'Infron' || aiProvider === 'Numes' || aiProvider === 'APInex' || aiProvider === 'xKiro' || aiProvider === 'CoArena' ? `Memory is not available with ${aiProvider}.\n  └─⠀` : ''}Initialization complete.${warningMsg}\n⠀`, isMeta: true }]);
        } else {
            setMessages(prev => [
                ...prev,
                {
                    role: 'system',
                    text: `✦ INVALID KEY\n⠀⠀\x1b[2m└─\x1b[22m ${aiProvider} API key must start with "${prefix}" and be at least ${minLength} characters long.`,
                    isMeta: true
                }
            ]);
            setTempKey('');
        }
    };

    const lastSavedTimeRef = useRef(SESSION_START_TIME);

    // Auto-Exit Trigger
    useEffect(() => {
        if (activeView === 'exit') {
            // Final Telemetry Flush
            const flush = async () => {
                const now = Date.now();
                const deltaSecs = Math.floor((now - lastSavedTimeRef.current) / 1000);
                if (deltaSecs >= 1) {
                    await addToUsage('duration', deltaSecs);
                    lastSavedTimeRef.current += deltaSecs * 1000;
                }
                // Send /finalize to usage daemon to write to disk, lock writes, and cleanly self-terminate
                await sendUsageFinalize();

                // Optional: Force save chat state to history
                // saveChat(chatId, null, messages);
            };
            flush();

            const timer = setTimeout(() => {
                process.exit(0);
            }, 50); // Give user 0.2s to see the final stats dashboard [SAMLL ENOUGH]
            return () => clearTimeout(timer);
        }
    }, [activeView]);

    // Surface auto-pick / key-store notices as inline meta messages.
    useEffect(() => {
        try {
            setNoticeHandler((msg) => {
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    return [...prev, { id: 'keynotice-' + Date.now(), role: 'system', text: `✦ ${msg}\n⠀`, isMeta: true }];
                });
            });
        } catch (e) { }
        return () => { try { setNoticeHandler(null); } catch (e) { } };
    }, []);

    // Duration Watcher (Telemetry & Daemon Heartbeat)
    useEffect(() => {
        const interval = setInterval(async () => {
            if (!isInitializing) {
                const now = Date.now();
                const deltaSecs = Math.floor((now - lastSavedTimeRef.current) / 1000);
                if (deltaSecs >= 1) {
                    await addToUsage('duration', deltaSecs);
                    lastSavedTimeRef.current += deltaSecs * 1000;
                }
                sendUsageHeartbeat();
            }
        }, 5000); // 5s interval
        return () => clearInterval(interval);
    }, [isInitializing]);

    const COMMANDS = [
        { cmd: '/new', desc: 'Start a new chat (alias: /clear)', keyword: 'clean wipe reset fresh empty' },
        { cmd: '/quit', desc: 'Exit and shutdown', keyword: 'close stop off end terminate leave bye' },
        { cmd: '/thinking', desc: 'Set AI reasoning depth', keyword: 'effort level budget cot chain', subs: [{ cmd: 'Low', display: getMappedThinkingLevel(aiProvider, activeModel, 'Low') !== null ? `Low (${getMappedThinkingLevel(aiProvider, activeModel, 'Low')})` : 'Low', desc: 'Quick Reasoning' }, { cmd: 'Medium', display: getMappedThinkingLevel(aiProvider, activeModel, 'Medium') !== null ? `Medium (${getMappedThinkingLevel(aiProvider, activeModel, 'Medium')})` : 'Medium', desc: 'Balanced Reasoning' }, { cmd: 'High', display: getMappedThinkingLevel(aiProvider, activeModel, 'High') !== null ? `High (${getMappedThinkingLevel(aiProvider, activeModel, 'High')})` : 'High', desc: 'Deep Reasoning' }, { cmd: 'custom', display: getMappedThinkingLevel(aiProvider, activeModel, 'xHigh') !== null ? `Custom (${getMappedThinkingLevel(aiProvider, activeModel, 'xHigh')})` : 'Custom', desc: 'Custom Reasoning Value' }] },
        { cmd: '/model', desc: 'Select Agent Model', keyword: 'llm brain engine provider switch change choose', subs: (mode === 'ICU' || mode.toLowerCase() === 'fluxcu' ? getModels(aiProvider, apiTier, systemSettings?.customOpenAIBaseUrl).filter(m => isModelMultimodal(m.cmd || m)) : getModels(aiProvider, apiTier, systemSettings?.customOpenAIBaseUrl)) },
        { cmd: '/key', desc: 'Manage API keys', keyword: 'token secret auth credential provider endpoint slot', subs: [{ cmd: 'list', desc: 'List saved keys' }, { cmd: 'add', desc: 'Add a key' }, { cmd: 'remove', desc: 'Remove a key' }, { cmd: 'use', desc: 'Select active key' }, { cmd: 'clean', desc: 'Remove gaps between slots' }] },
        { cmd: '/budget', desc: 'Set or View budget limits', keyword: 'cost spend token quota cap daily monthly reset alert', subs: [{ cmd: 'view', desc: 'View current usage budget bars' }, { cmd: 'web', desc: 'Open graphical usage and budget dashboard in browser' }, { cmd: 'set', desc: 'Configure budgets (Daily/Monthly limits)' }, { cmd: 'reset', desc: 'Reset budgets to default limits' }] },
        { cmd: '/provider', desc: 'Select AI Provider', keyword: 'endpoint backend host api service switch change choose gemini deepseek nvidia ollama mistral inferx sensenovaai token harbor apinex coarena numes infron xkiro 9router experimental labs aihubmix openrouter' },
        { cmd: '/stats', desc: 'Show session usage', keyword: 'cost spend metrics summary analytics count input output cache rate daily monthly' },
        { cmd: '/usage', desc: 'Open graphical token usage & analytics dashboard in browser', keyword: 'gui web ui chart graph history log ttft latency cost spend breakdown' },
        { cmd: '/resume', desc: 'Load previous session', keyword: 'restore continue history chat open switch list old saved' },
        { cmd: '/truncate', desc: 'Truncate tool results in chat history', keyword: 'prune trim shrink compact compress context token memory output clear clean' },
        { cmd: '/settings', desc: 'Configure system preferences', keyword: 'config option setup toggle parameter env default customize' },
        { cmd: '/skill', desc: 'Generate new skills with natural language', keyword: 'create edit build workflow prompt automation capability global project', subs: [{ cmd: 'create', desc: '/skill --(project|global) "describe"' }, { cmd: 'edit', desc: '/skill --skill-name "describe"' }] },
        { cmd: '/alias', desc: 'Manage command aliases', keyword: 'alias shortcut rename shorthand variable substitution', subs: [{ cmd: 'list' }, { cmd: 'add' }, { cmd: 'remove' }] },
        { cmd: '/revert', desc: 'Revert codebase back to a checkpoint', keyword: 'undo rollback restore snapshot recovery git reset discard' },
        { cmd: '/theme', desc: 'Customize UI color theme', keyword: 'dark light palette appearance github transparent style skin' },
        { cmd: '/chats', desc: 'List all chat sessions', keyword: 'history saved past browse' },
        { cmd: '/export', desc: 'Export current chat or error logs', keyword: 'save dump download markdown json transcript debug crash file', subs: [{ cmd: 'chat', desc: 'Export current active chat' }, { cmd: 'logs', desc: 'Export error logs' }] },
        { cmd: '/save', desc: 'Force save current chat', keyword: 'persist flush write store checkpoint backup disk sync session' },
        { cmd: '/btw', desc: 'Ask a question without intefering with ongoing tasks', keyword: 'aside side quick ephemeral parallel background query interrupt' },
        { cmd: '/files', desc: 'List loaded instruction and skill files', keyword: 'context prompt markdown md fluxflow rules docs active' },
        { cmd: '/index', desc: 'Index workspace for local semantic search', keyword: 'semantic search embed lancedb vector index' },
        { cmd: '/target', desc: 'Show current provider and model', keyword: 'active status info endpoint llm config check inspect' },
        { cmd: '/kill', desc: 'Kill a process by PID', keyword: 'stop terminate end abort background task tree id', subs: (() => { let seenChrome = false; return processList.filter(p => { if ((p.name || '').toLowerCase() === 'chrome.exe') { if (seenChrome) return false; seenChrome = true; } return true; }).map(p => { const pName = (p.name || '').toLowerCase(); let rightSide; if (p.isRoot) { rightSide = 'FluxFlow'; } else if ((p.url && (p.url.includes(':52991') || p.url.includes(':52145') || p.url.includes(':52140') || p.url.includes(':52150'))) || (p.cmd && p.cmd.includes('usage-daemon-worker')) || pName.includes('snoretoast') || pName === 'chrome.exe') { rightSide = 'Internal'; } else { rightSide = p.url || p.name; } return { cmd: String(p.pid), display: `PID: ${p.pid}`, rightDesc: rightSide, desc: rightSide }; }); })() },
        { cmd: '/display', desc: 'Select Active Display (Computer Use)', keyword: 'monitor screen primary secondary multi gui resolution switch', subs: [{ cmd: 'primary', desc: 'Primary Display (Display 1)' }, { cmd: 'secondary', desc: 'Secondary Display (Display 2)' }] },
        { cmd: '/update', desc: 'Check/Install updates', keyword: 'upgrade version latest npm release cli patch changelog', subs: [{ cmd: 'latest', desc: 'Install latest release' }, { cmd: 'check', desc: 'Check for new version' }] },
        { cmd: '/changelog', desc: 'View latest updates', keyword: 'release notes history version patch feature fix new whats' },
        { cmd: '/docs', desc: 'View Documentation', keyword: 'guide manual help reference website online browser tutorial faq' },
        { cmd: '/fluxflow', desc: 'View AppData folders', keyword: 'directory path config storage local cache logs explorer open', subs: [{ cmd: 'global', desc: 'Opens the Global FluxFlow Directory in File Explorer' }, { cmd: 'saves', desc: 'Opens FluxFlow AppData Directory in File Explorer' }] },
        { cmd: '/wildcard-tooling', desc: 'Use if the model lacks Tooling Capability', keyword: 'fallback function call dsl parser xml legacy unsupported mode' },
        { cmd: '/about', desc: 'Project info & credits', keyword: 'version author license github repo developer kushal cli details' },
        { cmd: '/mode', desc: 'Switch execution mode', keyword: 'flux flow cu fluxcu agent computer use automation toggle', subs: [{ cmd: 'flux', display: 'workspace', desc: 'Workspace, files & terminal tools' }, { cmd: 'flow', display: 'studio', desc: 'Creative studio, documents, PDF & conversation' }, { cmd: 'icu', display: 'computer use', desc: 'Interactive desktop & OS automation' }, { cmd: 'fluxcu', display: 'omni', desc: 'Autonomous tools & desktop execution' }] },
        { cmd: '/gemini', desc: 'Get a happy message from Gemini CLI' },
        { cmd: '/meow', desc: 'Cat nonsense, delivered straight to the terminal' },
        ...(parsedArgs.playground ? [{ cmd: '/move', desc: 'Move playground directory to original CWD/playground-export' }] : []),
        ...(process.env.HALLOWEEN_EEGG === 'true' || process.env.HALLOWEEN_EEGG === true ? [{ cmd: '/trick-or-treat', desc: 'Halloween surprise: Trick or Treat!' }] : []),
        ...(process.env.FROSTBYTE_EEGG === 'true' || process.env.FROSTBYTE_EEGG === true ? [{ cmd: '/snowball', desc: 'Frostbyte surprise: Throw a snowball!' }] : []),
        { cmd: '/memory', desc: 'Manage agent memory', keyword: 'recall remember context facts notes persistent save clear migrate', subs: [{ cmd: 'view', desc: 'View and manage agent persistent memory' }, { cmd: 'migrate', desc: 'Migrate persistent memories to AGENTS.md' }] },
        { cmd: '/reset', desc: 'Wipe all fluxflow data', keyword: 'clear purge delete erase factory clean appdata uninstall fresh' },
        { cmd: '/help', desc: 'Show all available commands', keyword: 'list guide usage slash menu reference info options manual' },
    ];

    const handleSubmit = async (value, isProgrammatic = false) => {
        // [INTELLIGENT AUTOCOMPLETE] If suggestions are active, Enter fills the command instead of submitting.
        // EXCEPT when the typed text already equals the completed command — then Enter
        // submits, otherwise fully-typed commands can never be run.
        if (!isProgrammatic && suggestions.length > 0) {
            const nextMatch = suggestions[selectedIndex] || suggestions[0];
            const parts = value.split(' ');
            const completed = parts.length === 1
                ? nextMatch.cmd
                : parts.slice(0, -1).join(' ') + ' ' + nextMatch.cmd;

            if (completed.trim() !== value.trim()) {
                setInput(completed + ' ');
                setSelectedIndex(0);
                setInputKey(prev => prev + 1);
                return;
            }
            // Exact match — fall through and submit normally.
        }

        didSignalTerminationRef.current = false;

        // 1. HARD NORMALIZATION: Vaporize Windows \r\n artifacts immediately
        const normalizedValue = value
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .trimEnd(); // Remove the trailing newline that triggered the submit

        // 2. Standard EOL Escape: If line ends with \, treat as Newline
        if (normalizedValue.endsWith('\\')) {
            setInput(normalizedValue.slice(0, -1) + '\n');
            return;
        }

        // 3. Final Scrub: Strip terminal ghosts and manual breaks
        let absoluteClean = normalizedValue
            .replace(/\\\s*\n/g, '\n')
            .split(/\r?\n/)
            .map(l => l.replace(/\\$/, ''))
            .join('\n');

        // Prevent sending empty or whitespace-only prompts
        if (!absoluteClean.trim()) return;

        // Record prompt history (in-memory) — moved up so early-return commands (/alias etc.) get recorded too
        if (!isProgrammatic) {
            try {
                const h = promptHistoryRef.current;
                if (h[h.length - 1] !== absoluteClean) h.push(absoluteClean);
                if (h.length > 200) h.shift();
                setHistoryCursor(-1);
                historyDraftRef.current = '';
            } catch (e) { }
        }

        // [ALIAS ENGINE] Save syntax: alias $name = "text" (flexible spacing/quotes)
        const aliasCmd = parseAliasCommand(absoluteClean);
        if (aliasCmd) {
            setInput('');
            if (!aliasCmd.name || aliasCmd.value === undefined || aliasCmd.value === '') {
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    return [...prev, { id: 'alias-err-' + Date.now(), role: 'system', text: `\u2726 ERROR\u000A⠀⠀\u001b[2m└─\u001b[22m Invalid alias. Usage: alias $name = "text"\u000A⠀`, isMeta: true }];
                });
                return;
            }
            invalidateAliasCache();
            const ok = saveAlias(aliasCmd.name, aliasCmd.value);
            setMessages(prev => {
                setCompletedIndex(prev.length + 1);
                return [...prev, { id: 'alias-' + Date.now(), role: 'system', text: ok ? `\u2726 ALIAS SAVED\u000A⠀⠀\u001b[2m└─\u001b[22m $${aliasCmd.name} \u2192 "${aliasCmd.value}"\u000A⠀` : `\u2726 ERROR\u000A⠀⠀\u001b[2m└─\u001b[22m Failed writing to ~/.fluxflow/.aliasrc\u000A⠀`, isMeta: true }];
            });
            return;
        }

        // [ALIAS EXPANSION] Replace $knownAlias tokens mid-text; unknown $words stay untouched
        if (absoluteClean.includes('$') && loadAliases().size > 0) {
            absoluteClean = expandAliases(absoluteClean);
            if (!absoluteClean.trim()) return;
        }


        // [/alias COMMAND] list | add | remove — manages ~/.fluxflow/.aliasrc
        if (/^\/alias(\s|$)/.test(absoluteClean.trim())) {
            setInput('');
            const sys = (t) => {
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    return [...prev, { id: 'alias-' + Date.now(), role: 'system', text: t, isMeta: true }];
                });
            };
            invalidateAliasCache();
            const aliasArgs = absoluteClean.trim().slice(6).trim(); // everything after '/alias'
            let mAlias, msgAlias;

            if (/^list(\s|$)/.test(aliasArgs) || aliasArgs === '') {
                const all = listAliases();
                const rows = all.map(([n, v]) => `⠀⠀\x1b[2m└─\x1b[22m \x1b[33m$${n}\x1b[39m = "\x1b[36m${v}\x1b[39m"`);
                sys(`✦ ALIASES (${all.length})\u000A${rows.join('\u000A') || '⠀⠀\x1b[2m└─\x1b[22m No aliases saved yet. Try: /alias add "name" "text"'}\u000A⠀`);
                return;
            }

            if ((mAlias = aliasArgs.match(/^add[ ]+\"?[$]\"?([A-Za-z_][A-Za-z0-9_-]*)\"?[ ]+\"([^\"]*)\"$/))) {
                const okAliasAdd = saveAlias(mAlias[1], mAlias[2]);
                sys(okAliasAdd ? `\u2726 ALIAS SAVED\u000A⠀⠀\x1b[2m└─\x1b[22m \x1b[33m$${mAlias[1]}\x1b[39m \u2192 "${mAlias[2]}"\u000A⠀` : `\u2726 ERROR\u000A⠀⠀\x1b[2m└─\x1b[22m Failed writing to ~/.fluxflow/.aliasrc\u000A⠀`);
                return;
            }

            if ((mAlias = aliasArgs.match(/^remove[ ]+\"?[$]?\"?([A-Za-z_][A-Za-z0-9_-]*)\"?$/))) {
                const okAliasRm = removeAlias(mAlias[1]);
                sys(okAliasRm ? `\u2726 ALIAS REMOVED\u000A⠀⠀\x1b[2m└─\x1b[22m \x1b[33m$${mAlias[1]}\x1b[39m\u000A⠀` : `\u2726 ERROR\u000A⠀⠀\x1b[2m└─\x1b[22m No alias named \x1b[33m$${mAlias[1]}\x1b[39m found\u000A⠀`);
                return;
            }

            msgAlias = `\u2726 USAGE\u000A⠀⠀\x1b[2m└─\x1b[22m /alias list\u000A⠀⠀\x1b[2m└─\x1b[22m /alias add "$name" "text"\u000A⠀⠀\x1b[2m└─\x1b[22m /alias remove "$name"\u000A⠀`;
            sys(msgAlias);
            return;
        }

        // [RESUME WORKSPACE LOCK] Chat belongs to a different workspace. Only '/
        // commands (e.g. /new to start fresh) may be sent; prompts are rejected
        // BEFORE they reach the messages array or the model.
        if (resumePathLock && !absoluteClean.trim().startsWith('/')) {
            setInput('');
            setMessages(prev => {
                setCompletedIndex(prev.length + 1);
                return [...prev, {
                    id: 'resume-lock-' + Date.now(),
                    role: 'system',
                    text: `✦ RESTRICTED\n⠀⠀\x1b[2m└─\x1b[22m This chat was in \x1b[33m${resumePathLock.replaceAll('\\', '/').replace(`${os.homedir().replaceAll('\\', '/')}/`, '~/')}\x1b[39m.\n⠀⠀\x1b[2m└─\x1b[22m Start a new chat for this workspace (\x1b[36m/new\x1b[39m) to send prompts.\n⠀`,
                    isMeta: true
                }];
            });
            return;
        }



        if (isIndexing) {
            return;
        }

        if (isProcessing) {
            // STEERING HINT ENGINE
            const hintText = absoluteClean.trim();

            // Clear queued steering hint: -c / --clear (exact match only)
            if (hintText === '-c' || hintText === '--clear') {
                if (queuedPromptRef.current) {
                    setQueuedPrompt(null);
                    queuedPromptRef.current = null;
                }
                setInput('');
                return;
            }

            if (hintText.startsWith('/btw')) {
                const question = hintText.replace(/^\/btw\s*/, '').trim();
                if (question.length <= 3) {
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, { id: 'hint-err-' + Date.now(), role: 'system', text: '✦ RESTRICTED\n⠀⠀\x1b[2m└─\x1b[22m Inquiry question must be more than 3 characters.\n⠀', isMeta: true }];
                    });
                    setInput('');
                    return;
                }
            } else if (hintText === '/stats' || hintText.startsWith('/stats ')) {
                setInput('');
                const run = async () => {
                    const usage = await getDailyUsage();
                    const mUsage = await getMonthlyUsage();
                    setDailyUsage(usage);
                    setMonthlyUsage(mUsage);
                    setStatsMode('daily');
                    setActiveView('stats');
                };
                run();
                return;
            } else if (hintText.startsWith('/')) {
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    return [...prev, { id: 'hint-err-' + Date.now(), role: 'system', text: '✦ RESTRICTED\n⠀⠀\x1b[2m└─\x1b[22m Steering Hints cannot start with \'/\'.\n⠀', isMeta: true }];
                });
                setInput('');
                return;
            }

            setQueuedPrompt(hintText);
            queuedPromptRef.current = hintText;
            setInput('');
            return;
        }

        // Check if we are in setup mode (missing API key or missing custom URL for c_openai)
        if (!apiKey && !(aiProvider === 'c_openai' && systemSettings.customOpenAIBaseUrl)) {
            handleSetup(absoluteClean);
            setTempKey('');
            return;
        }

        if (absoluteClean.startsWith('/skill')) {
            const skillParts = absoluteClean.trim().split(/\s+/);
            const subCmd = skillParts[1]?.toLowerCase();
            if (subCmd !== 'create' && subCmd !== 'edit') {
                setInput('');
                setMessages(prev => {
                    setCompletedIndex(prev.length + 1);
                    return [...prev, {
                        id: Date.now(),
                        role: 'system',
                        text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m Invalid /skill subcommand. Usage: /skill <create|edit> ...\n⠀`,
                        isMeta: true
                    }];
                });
                return;
            }

            if (subCmd === 'edit') {
                const restOfCmd = absoluteClean.trim().replace(/^\/skill\s+edit\b/i, '').trim();
                let matchedFlagName = null;
                const startMatch = restOfCmd.match(/^--([^\s]+)(?:\s|$)/);
                if (startMatch) {
                    matchedFlagName = startMatch[1];
                } else {
                    const endMatch = restOfCmd.match(/(?:\s|^)--([^\s]+)$/);
                    if (endMatch) {
                        matchedFlagName = endMatch[1];
                    }
                }

                const allSkills = [...(localSkills || []), ...(globalSkills || [])];
                const isValid = matchedFlagName && allSkills.some(s => {
                    const normPath = (s?.filePath || '').replace(/\\/g, '/').toLowerCase();
                    const isSystemDocs = normPath.includes('/skills/fluxflow/skill.md') || normPath.includes('/skills/about-fluxflow/skill.md') || s?.name?.toLowerCase() === 'fluxflow';
                    return s && s.name && !isSystemDocs && s.name.toLowerCase() === matchedFlagName.toLowerCase();
                });

                if (!isValid) {
                    setInput('');
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, {
                            id: Date.now(),
                            role: 'system',
                            text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m ${matchedFlagName ? `Skill '--${matchedFlagName}' not found.` : `Missing skill flag.`} Usage: /skill edit --<skill-name> "instruction"\n⠀`,
                            isMeta: true
                        }];
                    });
                    return;
                }
            }
        }

        if (absoluteClean.startsWith('/') && !absoluteClean.startsWith('/skill')) {
            setInput('');
            const parts = absoluteClean.split(' ');
            const cmd = parts[0]?.toLowerCase();

            switch (cmd) {
                case '/quit': {
                    setActiveView('exit');
                    break;
                }

                case '/resume': {
                    if (parts[1]) {
                        // Direct resume logic
                        const targetId = parts[1];
                        const resumeSession = async () => {
                            const h = await loadHistory();
                            const target = h[targetId] || Object.values(h).find(h => h.name.toLowerCase() === targetId.toLowerCase());

                            if (target) {
                                const prevWorkspace = getChatWorkspacePath(targetId);
                                const workspaceMismatch = prevWorkspace && !isSameWorkspace(prevWorkspace, process.cwd()) ? prevWorkspace : null;
                                setResumePathLock(workspaceMismatch);
                                stdout.write('\x1b[2J\x1b[3J\x1b[H'); // Thorough clear for fresh context
                                if (process.stdout.isTTY) {
                                    const chatName = target?.name || '';
                                    const title = (chatName && !chatName.startsWith('flow-') && !chatName.startsWith('Session ')) ? chatName : 'FluxFlow | Resumed';
                                    process.stdout.write(`\x1b]0;${title}\x07`);
                                    process.stdout.write(`\x1b]633;P;TerminalTitle=${title}\x07`);
                                }
                                clearBlocksCache();
                                chatLoadingRef.current = true;
                                setChatId(targetId);

                                const savedData = await loadChatContext(targetId);
                                chatTokenStartRef.current = sessionTotalTokens - savedData.total;
                                chatCachedTokenStartRef.current = sessionTotalCachedTokens;
                                chatSessionPromptStartRef.current = sessionTotalPromptTokens;
                                recentTurnsCacheRef.current = [];
                                setChatTokens(savedData.total);
                                setChatCachedTokens(0);
                                setChatCacheTokenLatest(0);
                                setChatPromptTokens(0);
                                setSessionStats({ tokens: savedData.context });
                                chatLoadingRef.current = false;

                                // Ensure logo is present at the start of resumed history
                                const resumedMsgs = [...target.messages];
                                const hasLogo = resumedMsgs[0]?.text?.includes('░░░███');
                                if (!hasLogo) {
                                    resumedMsgs.unshift({ id: 'logo-' + Date.now(), role: 'system', isLogo: true, isMeta: true });
                                }

                                setMessages(resumedMsgs);
                                setMessages(prev => [...prev, { id: 'sys-' + Date.now(), role: 'system', text: `✦ SESSION RESUMED\n⠀⠀\x1b[2m└─\x1b[22m ${targetId}.\n⠀`, isMeta: true }]);
                                setCompletedIndex(0);
                            } else {
                                setMessages(prev => [...prev, { id: 'err-' + Date.now(), role: 'system', text: `✦ ERROR: Session [${targetId}] not found.\n⠀`, isMeta: true }]);
                            }
                        };
                        resumeSession();
                    } else {
                        setActiveView('resume');
                    }
                    break;
                }

                case '/move': {
                    if (!parsedArgs.playground) {
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `✦ RESTRICTED\n⠀⠀\x1b[2m└─\x1b[22m '/move' is only available in playground mode.\n⠀`, isMeta: true }];
                        });
                        break;
                    }
                    if (!parsedArgs.originalCwd) {
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `✦ RESTRICTED\n⠀⠀\x1b[2m└─\x1b[22m Original CWD not found.\n⠀`, isMeta: true }];
                        });
                        break;
                    }

                    const src = path.join(DATA_DIR, 'playground');
                    const dest = path.join(parsedArgs.originalCwd, 'playground-export');

                    const moveFiles = async () => {
                        try {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ EXPORTING PLAYGROUND CONTENT\n⠀⠀\x1b[2m└─\x1b[22m ${dest}\n`, isMeta: true }];
                            });
                            await fs.ensureDir(dest);
                            const excludeDirs = ['node_modules', '.git', '.venv', 'venv', 'env', '.next', 'dist', 'build', '.cache'];
                            await fs.copy(src, dest, {
                                overwrite: true,
                                filter: (srcPath) => {
                                    const relative = path.relative(src, srcPath);
                                    if (!relative) return true;
                                    const parts = relative.split(path.sep);
                                    return !parts.some(part => excludeDirs.includes(part));
                                }
                            });

                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ SUCCESS\n⠀⠀\x1b[2m└─\x1b[22m playground content copied to ${dest}\n`, isMeta: true }];
                            });
                        } catch (err) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ FAILED TO MOVE CONTENT\n⠀⠀\x1b[2m└─\x1b[22m ${err.message}\n`, isMeta: true }];
                            });
                        }
                    };

                    moveFiles();
                    break;
                }

                case '/index': {
                    if (isIndexing) break;
                    const isForce = /(?:^|\s)(?:--force|-f)(?:\s|$)/.test(absoluteClean);
                    setIsIndexing(true);
                    setIndexingStatus(isForce ? 'Clearing old index & scanning workspace...' : 'Initializing EmbeddingGemma 2 & scanning workspace...');

                    const appendFinalIndexMsg = (detail) => {
                        setMessages(prev => {
                            const updated = [...prev, {
                                id: 'semantic-index-' + Date.now(),
                                role: 'system',
                                text: `✦ SEMANTIC INDEXING\n⠀⠀\x1b[2m└─\x1b[22m ${detail}\n⠀`,
                                isMeta: true,
                            }];
                            setCompletedIndex(updated.length);
                            return updated;
                        });
                    };

                    (async () => {
                        try {
                            const { indexRepoStream } = await import('./semantic-search/index.js');
                            let lastPct = '';
                            for await (const event of indexRepoStream(process.cwd(), { force: isForce })) {
                                if (event.type === 'model_download') {
                                    if (event.progress !== lastPct) {
                                        lastPct = event.progress;
                                        setIndexingStatus(`Downloading ${event.file}: ${event.progress}%`);
                                    }
                                } else if (event.type === 'start') {
                                    setIndexingStatus(`Found ${event.totalChunks} chunks across ${event.pendingFiles} pending files...`);
                                } else if (event.type === 'chunk') {
                                    const sec = event.etaSeconds;
                                    const eta = (sec !== null && sec !== undefined && Number.isFinite(sec))
                                        ? (sec <= 0 ? ' ~0 sec left' : sec < 60 ? ` ~${Math.max(1, Math.round(sec))} sec left` : sec < 3600 ? ` ~${Math.round(sec / 60)} min left` : ` ~${Math.floor(sec / 3600)} hr ${Math.round((sec % 3600) / 60)} min left`)
                                        : '';
                                    setIndexingStatus(`Embedding ${event.processedChunks}/${event.totalChunks} (${event.filePath}:${event.startLine}-${event.endLine})${eta}`);
                                } else if (event.type === 'complete') {
                                    setIndexEpoch(e => e + 1);
                                    const d = event.durationSeconds;
                                    const took = d
                                        ? (d < 60 ? ` in ${d} sec` : d < 3600 ? ` in ${Math.floor(d / 60)} min${d % 60 > 0 ? ` ${d % 60} sec` : ''}` : ` in ${Math.floor(d / 3600)} hr ${Math.round((d % 3600) / 60)} min`)
                                        : '';
                                    appendFinalIndexMsg(
                                        `Complete! Indexed ${event.addedChunks} new chunks (${event.totalFiles} files)${took}. SemanticSearch is now active for this workspace.`
                                    );
                                }
                            }
                        } catch (err) {
                            appendFinalIndexMsg(`Failed: ${err?.message || String(err)}`);
                        } finally {
                            setIndexingStatus('');
                            setIsIndexing(false);
                        }
                    })();
                    break;
                }

                case '/new':
                case '/clear': {
                    if (stdout) {
                        stdout.write('\x1b[2J\x1b[3J\x1b[H');
                        if (stdout.isTTY) {
                            stdout.write('\x1b[?2004h');
                            process.stdout.write(`\x1b]0;FluxFlow\x07`);
                            process.stdout.write(`\x1b]633;P;TerminalTitle=FluxFlow\x07`);
                        }
                    }
                    // Soft clear by resetting message state (Ink handles the visual refresh)
                    setMessages([
                        { id: 'logo-' + Date.now(), role: 'system', isLogo: true, isMeta: true }
                    ]);
                    setCompletedIndex(1);
                    setClearKey(prev => prev + 1);
                    clearBlocksCache();
                    cachedHistoryRef.current = {
                        completedIndex: 0,
                        columns: terminalSize.columns,
                        historicalBlocks: [],
                        seenSelections: new Set(),
                        chatId: chatId,
                        clearKey: clearKey + 1
                    };
                    // /new (alias /clear) always exits playground mode by resetting to a fresh session
                    if (parsedArgs.playground) {
                        parsedArgs.playground = false;
                        deleteChat(PLAYGROUND_CHAT_ID).catch(() => { });
                        if (parsedArgs.originalCwd) {
                            try {
                                process.chdir(parsedArgs.originalCwd);
                                setMessages(prev => {
                                    const newMsgs = [...prev, {
                                        id: 'playground-' + Date.now(), role: 'system',
                                        text: `✦ PLAYGROUND\n⠀⠀\x1b[2m└─\x1b[22m Restored Working Directory to ${parsedArgs.originalCwd}\n⠀`,
                                        isMeta: true
                                    }];
                                    setCompletedIndex(newMsgs.length);
                                    return newMsgs;
                                });
                            } catch (e) {
                                // ignore
                            }
                        }
                        setTimeout(() => {
                            fs.emptyDir(path.join(DATA_DIR, 'playground')).catch((err) => {
                                setMessages(prev => {
                                    const newMsgs = [...prev, {
                                        id: 'playground-' + Date.now(), role: 'system',
                                        text: `✦ PLAYGROUND\n⠀⠀\x1b[2m└─\x1b[22m Failed to clear session: ${DATA_DIR + '/playground'}`,
                                        isMeta: true
                                    }];
                                    setCompletedIndex(newMsgs.length);
                                    return newMsgs;
                                });
                            });
                        }, 500);
                        setSystemSettings(s => ({
                            ...s,
                            allowExternalAccess: originalAllowExternalAccessRef.current,
                            memory: originalMemoryRef.current
                        }));
                    }
                    setChatId(generateChatId());
                    setResumePathLock(null);
                    setSessionStats({ tokens: 0 });
                    setIsExpanded(false);
                    setChatTokens(0);
                    setChatCachedTokens(0);
                    setChatCacheTokenLatest(0);
                    setChatPromptTokens(0);
                    recentTurnsCacheRef.current = [];
                    chatTokenStartRef.current = sessionTotalTokens;
                    chatCachedTokenStartRef.current = sessionTotalCachedTokens;
                    chatSessionPromptStartRef.current = sessionTotalPromptTokens;
                    setTimeout(() => {
                        if (global.gc) {
                            const gCAsync = async () => {
                                for (let i = 0; i < 3; i++) {
                                    global.gc();
                                    await new Promise(resolve => setImmediate(resolve));
                                }
                                lastGCTimeRef.current = Date.now();
                            }
                            gCAsync();
                        }
                    }, 500);
                    break;
                }
                case '/revert': {
                    RevertManager.getChatHistory(chatId).then(prompts => {
                        if (prompts.length > 0) {
                            setRecentPrompts(prompts.reverse()); // latest first
                            setActiveView('revert');
                        } else {
                            const s = emojiSpace(2);
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: 'revert-empty-' + Date.now(), role: 'system', text: `✦ Nothing to revert to.\n⠀`, isMeta: true }];
                            });
                        }
                    });
                    setTimeout(() => {
                        if (global.gc) {
                            const gCAsync = async () => {
                                for (let i = 0; i < 3; i++) {
                                    global.gc();
                                    await new Promise(resolve => setImmediate(resolve));
                                }
                                lastGCTimeRef.current = Date.now();
                            }
                            gCAsync();
                        }
                    }, 500);
                    break;
                }
                case '/mode': {
                    if (parts[1]) {
                        const targetParam = parts[1].toLowerCase();
                        let newMode = 'Flux';
                        if (targetParam === 'flow') newMode = 'Flow';
                        else if (targetParam === 'icu') newMode = 'ICU';
                        else if (targetParam === 'fluxcu') newMode = 'FluxCU';
                        else if (targetParam === 'flux') newMode = 'Flux';

                        setMode(newMode);

                        const s = emojiSpace(2);
                        setMessages(prev => { setCompletedIndex(prev.length + 1); return [...prev, { id: Date.now(), role: 'system', text: `✦ Mode switched to ${getModeDisplayName(newMode)}.\n⠀`, isMeta: true }]; });
                    } else {
                        setActiveView('mode');
                    }
                    break;
                }
                case '/display': {
                    if (parts[1]) {
                        const targetParam = parts[1].toLowerCase();
                        let newDisplay = 0;
                        if (targetParam === 'secondary' || targetParam === '1' || targetParam === '2') {
                            newDisplay = 1;
                        } else {
                            newDisplay = 0;
                        }

                        setActiveDisplay(newDisplay);
                        saveSettings({ display: newDisplay }).catch(() => { });
                        const displayName = newDisplay === 0 ? 'Primary (Display 1)' : 'Secondary (Display 2)';
                        setMessages(prev => { setCompletedIndex(prev.length + 1); return [...prev, { id: Date.now(), role: 'system', text: `✦ Active Computer Use display set to: ${displayName}.\n⠀`, isMeta: true }]; });
                    } else {
                        setActiveView('display');
                    }
                    break;
                }
                case '/image_deprecated': {
                    if (parts[1]?.toLowerCase() === 'stats') {
                        const s = emojiSpace(2);
                        if (imageSettings.keyType === 'Custom') {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: `[SYSTEM] Key strategy is Custom. Redirecting to Pollinations dashboard (https://enter.pollinations.ai/#pollen)...`,
                                    isMeta: true
                                }];
                            });
                            exec('start https://enter.pollinations.ai/#pollen');
                        } else {
                            try {
                                const stats = await getImageQuotaStats();
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, {
                                        id: Date.now(),
                                        role: 'system',
                                        isImageStats: true,
                                        text: `• Hourly Limit: ${Number((stats.limit * 1000).toFixed(0))} credits\n` +
                                            `• Spent (Last 1hr): ${Number((stats.totalSpent * 1000).toFixed(0))} credits\n` +
                                            `• Remaining: ${Number((stats.remaining * 1000).toFixed(0))} credits\n` +
                                            `• Requests (Last 1hr): ${stats.activeCallsCount} requests\n` +
                                            (stats.nextResetMin > 0 ? `• Refreshes in: ${stats.nextResetMin}m` : ''),
                                        isMeta: true
                                    }];
                                });
                            } catch (e) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, {
                                        id: Date.now(),
                                        role: 'system',
                                        text: `[SYSTEM] Failed to load image quota stats.`,
                                        isMeta: true
                                    }];
                                });
                            }
                        }
                    } else if (parts[1]?.toLowerCase() === 'setup') {
                        if (parts[2]?.toLowerCase() === 'key') {
                            if (parts[3]) {
                                const matchedKey = ['default', 'custom'].find(k => k === parts[3].toLowerCase());
                                if (matchedKey) {
                                    const strategy = matchedKey === 'default' ? 'Default' : 'Custom';
                                    setImageSettings(prev => ({ ...prev, keyType: strategy }));
                                    const s = emojiSpace(2);
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Image key strategy set to ${strategy}`, isMeta: true }];
                                    });

                                    if (strategy === 'Custom') {
                                        setInputConfig({
                                            label: "Enter Pollinations API key (starting with sk_):",
                                            note: "Get a key from https://enter.pollinations.ai",
                                            key: 'imageSettings',
                                            subKey: 'apiKey',
                                            value: imageSettings.apiKey || '',
                                            returnView: 'chat'
                                        });
                                        setActiveView('input');
                                    }
                                } else {
                                    const s = emojiSpace(2);
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Invalid key option. Choose: Default or Custom.`, isMeta: true }];
                                    });
                                }
                            } else {
                                const s = emojiSpace(2);
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Usage: /image setup Key <Default|Custom>`, isMeta: true }];
                                });
                            }
                        } else if (parts[2]?.toLowerCase() === 'quality') {
                            if (parts[3]) {
                                // Match exactly Low, Low-High, Medium, Medium-High, High, Ultra, Premium (case-insensitive check)
                                const matched = ['low', 'low-high', 'medium', 'medium-high', 'high', 'ultra', 'premium'].find(q => q === parts[3].toLowerCase());
                                if (matched) {
                                    // Map to the correct capitalized quality name
                                    const qualityMap = {
                                        'low': 'Low',
                                        'low-high': 'Low-High',
                                        'medium': 'Medium',
                                        'medium-high': 'Medium-High',
                                        'high': 'High',
                                        'ultra': 'Ultra',
                                        'premium': 'Premium'
                                    };
                                    const chosenQuality = qualityMap[matched];
                                    setImageSettings(prev => ({ ...prev, quality: chosenQuality }));
                                    const s = emojiSpace(2);
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Image quality set to ${chosenQuality}`, isMeta: true }];
                                    });
                                } else {
                                    const s = emojiSpace(2);
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Invalid quality level. Choose from: Low, Low-High, Medium, Medium-High, High, Ultra, Premium.`, isMeta: true }];
                                    });
                                }
                            } else {
                                const s = emojiSpace(2);
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Usage: /image setup Quality <Low|Low-High|Medium|Medium-High|High|Ultra>`, isMeta: true }];
                                });
                            }
                        } else {
                            const s = emojiSpace(2);
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Usage: /image setup <Key|Quality> ...`, isMeta: true }];
                            });
                        }
                    } else {
                        const s = emojiSpace(2);
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `[SYSTEM] Usage: /image setup <Key|Quality> ...`, isMeta: true }];
                        });
                    }
                    break;
                }
                case '/thinking': {
                    let formattedLevel;
                    if (parts[1]) {
                        // `/thinking -h` / `--help` — inline flag reference.
                        // Checked before clustering: 'h' is not a clusterable char, so
                        // without this guard `-h` would be rejected as an invalid flag.
                        if (/(?:^|\s)(?:-h|--help)(?=\s|$)/.test(parts.slice(1).join(' '))) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: 'thinking-help-' + Date.now(),
                                    role: 'system',
                                    isMeta: true,
                                    text: `✦ /thinking — Flags\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-b\x1b[0m, \x1b[36m--bypass\x1b[0m   allow xHigh in Flow mode (else restricted)\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-f\x1b[0m, \x1b[36m--force\x1b[0m    CoT system prompt on non-reasoning models\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-r\x1b[0m, \x1b[36m--raw\x1b[0m      strip harness reasoning guidance\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-m\x1b[0m, \x1b[36m--map\x1b[0m \x1b[2m<target>\x1b[22m  remap this level (current provider+model only)\n` +
                                        `⠀\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36mLevels:\x1b[0m fast low medium standard high xhigh custom max\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2mClusters: -bf = -b -f, -bfr = -b -f -r. Order-independent.\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m-m takes a value: must be LAST char (-bfm high ok, -mb high invalid).\x1b[22m\n` +
                                        `⠀\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m/thinking high -bf        bypass + force\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m/thinking Custom -m high  remap Custom -> high\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m/thinking Custom -m rm    unmap Custom\x1b[22m\n` +
                                        `⠀`
                                }];
                            });
                            break;
                        }
                        // Unix-style clustering: -bf => -b -f, -bfr => -b -f -r.
                        // `-m` (--map) takes a value, so it is only valid as the LAST letter.
                        const clustered = expandShortFlagClusters(parts.slice(1), {
                            clusterable: ['b', 'f', 'r', 'm'],
                            valueFlags: ['m']
                        });
                        if (!clustered.ok) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: 'flag-' + Date.now(), role: 'system', text: `✦ \x1b[31mINVALID FLAGS\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m ${clustered.error}\n⠀`, isMeta: true }];
                            });
                            break;
                        }
                        const rawArgs = clustered.tokens;
                        const isBypass = rawArgs.includes('--bypass') || rawArgs.includes('-b'); // New Alias
                        const isForce = rawArgs.includes('--force') || rawArgs.includes('-f'); // New Alias
                        const isRaw = rawArgs.includes('--raw') || rawArgs.includes('-r'); // New Alias

                        // Check for --map flag (e.g. /thinking Standard --map high or /thinking Standard --map 8192)
                        const mapIdx = rawArgs.findIndex(a => a === '--map' || a === '-m');
                        if (mapIdx !== -1) {
                            const levelArg = rawArgs.slice(0, mapIdx).join(' ').trim();
                            const targetArg = rawArgs.slice(mapIdx + 1).join(' ').trim();

                            const validLevels = ['fast', 'low', 'medium', 'standard', 'high', 'xhigh', 'custom', 'max'];
                            if (!levelArg || !targetArg) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `✦ \x1b[31mINVALID USAGE\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Usage: \x1b[36m/thinking <level> --map <target_value>\x1b[0m (e.g. \x1b[33m/thinking Custom --map high\x1b[0m)\n⠀`, isMeta: true }];
                                });
                            } else if (!validLevels.includes(levelArg.toLowerCase())) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, {
                                        id: Date.now(),
                                        role: 'system',
                                        text: `✦ \x1b[31mUNKNOWN LEVEL\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Unknown level "\x1b[33m${levelArg}\x1b[0m" to map. Available: \x1b[36mLow, Medium, High, Custom\x1b[0m.\n⠀`,
                                        isMeta: true
                                    }];
                                });
                            } else if (targetArg.toLowerCase() === 'rm' || targetArg.toLowerCase() === '--remove' || targetArg.toLowerCase() === '-rm') {
                                const targetLevel = levelArg.toLowerCase() === 'custom' ? 'xHigh' : levelArg;
                                const res = removeThinkingLevelMapping(aiProvider, activeModel, targetLevel);
                                if (res.success) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `✦ Thinking Level Mapping Removed:\n⠀⠀\x1b[2m└─\x1b[22m Target: \x1b[36m${aiProvider}::${activeModel}\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Removed mapping for: \x1b[33m${levelArg}\x1b[0m\n⠀`, isMeta: true }];
                                    });
                                } else {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `✦ \x1b[31mFAILED TO REMOVE MAPPING\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m ${res.reason}\n⠀`, isMeta: true }];
                                    });
                                }
                            } else {
                                const targetLevel = levelArg.toLowerCase() === 'custom' ? 'xHigh' : levelArg;
                                const targetVal = isNaN(Number(targetArg)) ? targetArg : Number(targetArg);
                                const res = setThinkingLevelMapping(aiProvider, activeModel, targetLevel, targetVal);
                                if (res.success) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `✦ Thinking Level Mapped:\n⠀⠀\x1b[2m└─\x1b[22m Target: \x1b[36m${aiProvider}::${activeModel}\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Mapping: \x1b[33m${levelArg}\x1b[0m ➔ \x1b[32m${targetArg}\x1b[0m\n⠀`, isMeta: true }];
                                    });
                                } else {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `✦ \x1b[31mFAILED TO SAVE MAPPING\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m ${res.reason}\n⠀`, isMeta: true }];
                                    });
                                }
                            }
                            break;
                        }

                        let val = rawArgs[0].toLowerCase();
                        const validThinkingLevels = ['fast', 'low', 'medium', 'standard', 'high', 'xhigh', 'custom', 'max'];
                        if (!validThinkingLevels.includes(val)) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: `✦ \x1b[31mUNKNOWN THINKING LEVEL\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Level "\x1b[33m${rawArgs[0]}\x1b[0m" is not supported. Available levels: \x1b[36mLow, Medium, High, Custom\x1b[0m.\n⠀`,
                                    isMeta: true
                                }];
                            });
                            break;
                        }
                        if (val === 'standard') val = 'medium';
                        if (val === 'custom') val = 'xhigh';
                        formattedLevel = val.charAt(0).toUpperCase() + val.slice(1);
                        if (val === 'xhigh') {
                            formattedLevel = 'xHigh';
                        }

                        // Check if Custom / xHigh level is mapped
                        if (formattedLevel === 'xHigh') {
                            const isMapped = getMappedThinkingLevel(aiProvider, activeModel, 'xHigh') !== null;
                            if (!isMapped) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, {
                                        id: Date.now(),
                                        role: 'system',
                                        text: `✦ \x1b[31mCUSTOM LEVEL NOT MAPPED\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Custom Effort level is not mapped. Use \x1b[36m/thinking custom --map <target_value>\x1b[0m first.\n⠀`,
                                        isMeta: true
                                    }];
                                });
                                break;
                            }
                        }

                        let forceMsg = '';
                        if (isForce) {
                            if (process.env.NVIDIA_BASE_URL || true) {
                                forceMsg = '⠀⠀\x1b[2m└─\x1b[22m Enabled Forced Reasoning.\n⠀';
                            } else {
                                forceMsg = '⠀⠀\x1b[2m└─\x1b[22m --force is not supported in this context.\n⠀';
                            }
                            process.env.forcedReasoning = 'true';
                            process.env.rawReasoning = 'false';
                        } else if (isRaw) {
                            if (process.env.rawReasoning !== 'true') {
                                forceMsg = '⠀⠀\x1b[2m└─\x1b[22m Enabled Raw Reasoning.\n⠀';
                                process.env.rawReasoning = 'true';
                                process.env.forcedReasoning = 'false';
                            } else {
                                forceMsg = '⠀⠀\x1b[2m└─\x1b[22m Disabled Raw Reasoning.\n⠀';
                                process.env.rawReasoning = 'false';
                            }
                        }

                        const providerDisplay = aiProvider === 'c_openai'
                            ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                            : aiProvider.replace('c_openai', 'Custom Endpoint');

                        // Strict Mode Validation
                        if (!isBypass && mode === 'Flow' && formattedLevel === 'xHigh') {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ RESTRICTED\n⠀⠀\x1b[2m└─\x1b[22m"${formattedLevel}" is restricted in Flow mode. Switch to Flux to enable Higher Thinking Levels.\n⠀${forceMsg}.`, isMeta: true }];
                            });
                        } else {
                            setThinkingLevel(formattedLevel);
                            const s = emojiSpace(1);
                            const displayLevel = formattedLevel === 'xHigh'
                                ? (getMappedThinkingLevel(aiProvider, activeModel, 'xHigh') !== null ? `Custom (${getMappedThinkingLevel(aiProvider, activeModel, 'xHigh')})` : 'Custom')
                                : formattedLevel;
                            setMessages(prev => { setCompletedIndex(prev.length + 1); return [...prev, { id: Date.now(), role: 'system', text: `✦ ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m ${activeModel}.\n⠀⠀\x1b[2m└─\x1b[22m Thinking Level: ${displayLevel}.\n${forceMsg} ⠀`, isMeta: true }]; }); // isBypass ? `⠀⠀⠀⠀\x1b[2m└─\x1b[22m bypassed.\n⠀` : ''
                        }
                    } else {
                        setActiveView('thinking');
                    }
                    break;
                }
                case '/model': {
                    if (parts[1]) {
                        const rawCmdStr = parts.slice(1).join(' ');

                        // `/model -h` / `/model --help` — inline flag reference.
                        // Checked before any parsing so it works regardless of other tokens.
                        if (/(?:^|\s)(?:-h|--help)(?=\s|$)/.test(rawCmdStr)) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: 'model-help-' + Date.now(),
                                    role: 'system',
                                    isMeta: true,
                                    text: `✦ /model — Flags\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-s\x1b[0m, \x1b[36m--save\x1b[0m        persist a custom model ID (also --add)\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-v\x1b[0m, \x1b[36m--vision\x1b[0m      mark model image-capable (also -m, --multimodal)\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-df\x1b[0m, \x1b[36m--default\x1b[0m   set provider startup model\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-rm\x1b[0m, \x1b[36m--remove\x1b[0m    drop a model from the provider list\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-rn\x1b[0m, \x1b[36m-mv\x1b[0m, \x1b[36m--rename\x1b[0m  rename a model ID (needs old + new)\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-p\x1b[0m, \x1b[36m--price\x1b[0m     read/set pricing; \x1b[2m0/reset\x1b[22m clears (\x1b[2m-i\x1b[22m alias)\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m-r\x1b[0m, \x1b[36m--raw\x1b[0m       bare one-liner output, pairs with --price\n` +
                                        `⠀\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2mClusters: -sv = -s -v, -vs = -v -s, -svr = -s -v -r.\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2mAtomic (never split): -rm -rn -mv -df.\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m-p takes a value: never group it. Use -sv -p "..." (not -svp).\x1b[22m\n` +
                                        `⠀\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m/model <id> -sv            save + mark vision\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m/model <id> -p "IN 0.15, OUT 0.6"\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m/model <id> -p reset       clear pricing\x1b[22m\n` +
                                        `⠀⠀\x1b[2m└─\x1b[22m \x1b[2m/model old new -rn          rename\x1b[22m\n` +
                                        `⠀`
                                }];
                            });
                            break;
                        }

                        // Extract price flag content if present: --price "..." or -p '...' or -p {...} or bare string up to next flag
                        let parsedPricing = null;
                        let isResetInfo = false;
                        let infoArgsStr = null;
                        let cleanedCmdStr = rawCmdStr;

                        // `-p`/`--price` takes a VALUE and is parsed by infoRegex below, so it
                        // can never be part of a short-flag group. Reject rather than rewrite:
                        // `-svp` used to silently swallow the price string into the model ID.
                        const badPriceGroup = rawCmdStr.split(/\s+/).find(t =>
                            /^-[a-z]{2,}$/.test(t) && t.includes('p') &&
                            !['-rm', '-rn', '-mv', '-df'].includes(t)
                        );
                        if (badPriceGroup) {
                            const flags = badPriceGroup.slice(1).replace('p', '');
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: 'price-group-' + Date.now(),
                                    role: 'system',
                                    isMeta: true,
                                    text: `✦ \x1b[31mINVALID FLAGS\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m \`${badPriceGroup}\`: \x1b[36m-p\x1b[0m is not supported inside a flag group.\n⠀⠀\x1b[2m└─\x1b[22m Use \x1b[36m${flags ? `-${flags}` : ''} -p "..."\x1b[0m instead.\n⠀`
                                }];
                            });
                            break;
                        }

                        const infoRegex = /(?:^|\s)(?:--price|-p)\b(?:\s+(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|((?:(?!--[a-z]|-[a-z]\b).)+)))?(?=\s+--|\s+-[a-z]\b|$)/i;
                        const infoMatch = cleanedCmdStr.match(infoRegex);

                        if (infoMatch) {
                            infoArgsStr = (infoMatch[1] ?? infoMatch[2] ?? infoMatch[3] ?? infoMatch[4] ?? '').trim();
                            cleanedCmdStr = (cleanedCmdStr.slice(0, infoMatch.index) + ' ' + cleanedCmdStr.slice(infoMatch.index + infoMatch[0].length)).trim();

                            const normalizedInfoArg = infoArgsStr.toLowerCase();
                            if (normalizedInfoArg === '0' || normalizedInfoArg === 'reset') {
                                isResetInfo = true;
                                parsedPricing = null;
                            } else {
                                parsedPricing = {};
                                if (infoArgsStr) {
                                    const segments = infoArgsStr.split(',');
                                    for (const seg of segments) {
                                        const trimmed = seg.trim();
                                        const m = trimmed.match(/^(IN|OUT|CR|CW)\s+([0-9]*\.?[0-9]+)$/i);
                                        if (m) {
                                            parsedPricing[m[1].toUpperCase()] = parseFloat(m[2]);
                                        }
                                    }
                                }
                            }
                        }

                        // Pure-Unix short-flag clusters: `-sv` == `-s -v`, `-vs` == `-v -s`.
                        // -rm/-rn/-mv/-df are atomic ACTIONS (remove/rename/move/default) and
                        // are never clustered; `-rmmv` is rejected instead of silently
                        // becoming -r -m -m -v. `-p` (--price) is excluded because its value
                        // is parsed separately by the price regex above.
                        const clusterRes = expandShortFlagClusters(cleanedCmdStr.split(/\s+/).filter(Boolean), {
                            clusterable: ['s', 'v', 'm', 'r'],
                            semanticTokens: ['-rm', '-rn', '-mv', '-df']
                        });
                        if (!clusterRes.ok) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: 'flag-' + Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m ${clusterRes.error}`, isMeta: true }];
                            });
                            break;
                        }
                        const cleanedTokens = clusterRes.tokens;

                        // Check for multimodal flag (--vision / -v)
                        const isMultimodalFlag = cleanedTokens.some(a => a === '--multimodal' || a === '-m' || a === '--vision' || a === '-v');

                        // Check for save / remove / rename / default flags (--save / -s)
                        const isSave = cleanedTokens.some(a => a === '--save' || a === '-s' || a === '--add');
                        const isRemove = cleanedTokens.some(a => a === '--remove' || a === '-rm');
                        const isRename = cleanedTokens.some(a => a === '--rename' || a === '-rn' || a === '-mv');
                        const isDefault = cleanedTokens.some(a => a === '--default' || a === '-df');
                        const isPrice = cleanedTokens.some(a => a === '--price' || a === '-p');
                        const isRaw = cleanedTokens.some(a => a === '--raw' || a === '-r');

                        const nonFlagArgs = cleanedTokens.filter(a => !a.startsWith('-'));

                        const formatPricingText = (effectivePricing = parsedPricing) => {
                            if (isResetInfo) return `\n⠀⠀\x1b[2m└─\x1b[22m Pricing: \x1b[33mReset (info removed)\x1b[0m`;
                            if (!effectivePricing) return '';
                            if (Object.keys(effectivePricing).length > 0) {
                                return `\n⠀⠀\x1b[2m└─\x1b[22m Pricing:\n` +
                                    Object.entries(effectivePricing)
                                        .map(([k, v]) => `       \x1b[2m•\x1b[22m \x1b[36m${k}\x1b[0m: $${v}`)
                                        .join('\n');
                            } else if (infoArgsStr) {
                                return `\n⠀⠀\x1b[2m└─\x1b[22m Pricing: \x1b[33mNo valid IN, OUT, CR, CW tokens parsed from: "${infoArgsStr}"\x1b[0m`;
                            }
                            return '';
                        };

                        if (isSave || isRemove || isRename || isDefault) {
                            if (isDefault) {
                                const modelToDefault = nonFlagArgs.join(' ').trim();
                                if (!modelToDefault) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Please provide a model ID to set as default. Example: /model my-model --default`, isMeta: true }];
                                    });
                                } else {
                                    const defaultCustomUrl = aiProvider === 'c_openai' ? systemSettings.customOpenAIBaseUrl : null;
                                    const res = setDefaultModelForProvider(aiProvider, modelToDefault, isMultimodalFlag, parsedPricing, defaultCustomUrl);
                                    if (res.success) {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            const providerDisplay = aiProvider === 'c_openai'
                                                ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                                                : aiProvider.replace('c_openai', 'Custom Endpoint');
                                            return [...prev, { id: Date.now(), role: 'system', text: `✦ Default Model Set:\n⠀⠀\x1b[2m└─\x1b[22m Provider: ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m Default Model: \x1b[32m${modelToDefault}\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Multimodal: ${isMultimodalFlag ? 'ON' : 'OFF'}${formatPricingText()}\n⠀`, isMeta: true }];
                                        });
                                    } else {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Failed to set default model: ${res.reason}`, isMeta: true }];
                                        });
                                    }
                                }
                            } else if (isSave) {
                                const modelToSave = nonFlagArgs.join(' ').trim();
                                if (!modelToSave) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Please provide a model ID to save. Example: /model my-custom-model --save`, isMeta: true }];
                                    });
                                } else {
                                    const customUrl = aiProvider === 'c_openai' ? systemSettings.customOpenAIBaseUrl : null;
                                    const providerDisplay = aiProvider === 'c_openai'
                                        ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                                        : aiProvider.replace('c_openai', 'Custom Endpoint');
                                    const res = saveModelToProvider(aiProvider, modelToSave, isMultimodalFlag, parsedPricing, customUrl);
                                    if (res.success) {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `✦ Model Saved:\n⠀⠀\x1b[2m└─\x1b[22m Provider: ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m Model: \x1b[32m${modelToSave}\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Multimodal: ${isMultimodalFlag ? 'ON' : 'OFF'}${formatPricingText()}\n⠀`, isMeta: true }];
                                        });
                                    } else {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Failed to save model: ${res.reason}`, isMeta: true }];
                                        });
                                    }
                                }
                            } else if (isRemove) {
                                const modelToRemove = nonFlagArgs.join(' ').trim();
                                if (!modelToRemove) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Please provide a model ID to remove. Example: /model my-custom-model --remove`, isMeta: true }];
                                    });
                                } else {
                                    const providerDisplay = aiProvider === 'c_openai'
                                        ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                                        : aiProvider.replace('c_openai', 'Custom Endpoint');
                                    const res = removeModelFromProvider(aiProvider, modelToRemove);
                                    if (res.success) {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `✦ Model Removed:\n⠀⠀\x1b[2m└─\x1b[22m Provider: ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m Model: \x1b[31m${modelToRemove}\x1b[0m\n⠀`, isMeta: true }];
                                        });
                                    } else {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Failed to remove model: ${res.reason}`, isMeta: true }];
                                        });
                                    }
                                }
                            } else if (isRename) {
                                if (nonFlagArgs.length < 2) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Please provide both old and new model IDs. Example: /model old-model-id new-model-id --rename`, isMeta: true }];
                                    });
                                } else {
                                    const oldModelId = nonFlagArgs[0].trim();
                                    const newModelId = nonFlagArgs.slice(1).join(' ').trim();
                                    const providerDisplay = aiProvider === 'c_openai'
                                        ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                                        : aiProvider.replace('c_openai', 'Custom Endpoint');
                                    const res = renameModelInProvider(aiProvider, oldModelId, newModelId);
                                    if (res.success) {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `✦ Model Renamed:\n⠀⠀\x1b[2m└─\x1b[22m Provider: ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m Old Model: \x1b[31m${oldModelId}\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m New Model: \x1b[32m${newModelId}\x1b[0m\n⠀`, isMeta: true }];
                                        });
                                    } else {
                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Failed to rename model: ${res.reason}`, isMeta: true }];
                                        });
                                    }
                                }
                            }
                            break;
                        }

                        if (isPrice) {
                            const priceModel = nonFlagArgs.join(' ').trim() || activeModel;
                            const pricing = getModelPricing(aiProvider, priceModel);
                            const providerDisplay = aiProvider === 'c_openai'
                                ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                                : aiProvider.replace('c_openai', 'Custom Endpoint');
                            const hasPrice = pricing && Object.keys(pricing).length > 0;

                            // #3: raw copy-friendly one-liner
                            if (isRaw) {
                                const rawText = hasPrice
                                    ? Object.entries(pricing).map(([k, v]) => `${k}=${v}`).join(' ')
                                    : `Price not set for ${priceModel}`;
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: rawText, isMeta: true }];
                                });
                                break;
                            }

                            const priceLines = hasPrice
                                ? '\n' + Object.entries(pricing)
                                    .map(([k, v]) => `⠀⠀\x1b[2m└─\x1b[22m \x1b[36m${k}\x1b[0m: $${v}`)
                                    .join('\n')
                                : `\n⠀⠀\x1b[2m└─\x1b[22m \x1b[33mPrice not set\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m \x1b[2mHint: /model ${priceModel} -i 'IN 0.15, OUT 0.6, CR 0.05, CW 0.1'\n⠀⠀\x1b[2m└─\x1b[22m \x1b[2mNote: CR = Cache Read, CW = Cache Write\x1b[0m`;
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: `✦ Model Price:\n⠀⠀\x1b[2m└─\x1b[22m Provider: ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m Model ID: \x1b[32m${priceModel}\x1b[0m${priceLines}\n⠀`,
                                    isMeta: true
                                }];
                            });
                            break;
                        }

                        // If user ran info command e.g. /model <id> -i "..." or -i 0
                        if (parsedPricing !== null || isResetInfo) {
                            const mod = nonFlagArgs.join(' ').trim();
                            if (!mod) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `\x1b[31m[Error]\x1b[0m Please provide a model ID. Example: /model <id> -i "IN 0.15, OUT 0.6, CR 0.05, CW 0.1"`, isMeta: true }];
                                });
                            } else {
                                if (isResetInfo) {
                                    updateModelInfoInProvider(aiProvider, mod, null);
                                } else if (Object.keys(parsedPricing).length > 0) {
                                    updateModelInfoInProvider(aiProvider, mod, parsedPricing);
                                }
                                const updatedPricing = isResetInfo ? null : getModelPricing(aiProvider, mod);
                                const providerDisplay = aiProvider === 'c_openai'
                                    ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                                    : aiProvider.replace('c_openai', 'Custom Endpoint');
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, {
                                        id: Date.now(),
                                        role: 'system',
                                        text: `✦ Model Info ${isResetInfo ? 'Reset' : 'Saved'}:\n⠀⠀\x1b[2m└─\x1b[22m Provider: ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m Model ID: \x1b[32m${mod}\x1b[0m${formatPricingText(updatedPricing || parsedPricing)}\n⠀`,
                                        isMeta: true
                                    }];
                                });
                            }
                            break;
                        }

                        const mod = nonFlagArgs.join(' ').trim();

                        setCustomMultimodal(isMultimodalFlag);

                        if (mod) {
                            if (isMultimodalFlag) {
                                setModelMultimodalInProvider(aiProvider, mod, true);
                            }
                            const freeDefault = getDefaultModel('Google', 'Free');
                            const paidDefault = getDefaultModel('Google', 'Paid');
                            if (mod === freeDefault && apiTier !== 'Free' && aiProvider === 'Google' && false) {
                                // setMessages(prev => {
                                //     setCompletedIndex(prev.length + 1);
                                //     return [...prev, {
                                //         id: Date.now(),
                                //         role: 'system',
                                //         text: `**[ACCESS DENIED]** ${freeDefault} is restricted to the Free API tier. Automatically switching you to **${paidDefault}** for optimal performance.`,
                                //         isMeta: true
                                //     }];
                                // });
                                // setActiveModel(paidDefault);
                            } else {
                                setActiveModel(mod);
                                const isMmActive = isMultimodalFlag || isModelMultimodal(mod);
                                const modelDisplayThinking = thinkingLevel === 'xHigh'
                                    ? (getMappedThinkingLevel(aiProvider, mod, 'xHigh') !== null ? `Custom (${getMappedThinkingLevel(aiProvider, mod, 'xHigh')})` : 'Custom')
                                    : thinkingLevel;
                                const providerDisplay = aiProvider === 'c_openai'
                                    ? (systemSettings?.customOpenAIBaseUrl || 'Custom Endpoint')
                                    : aiProvider.replace('c_openai', 'Custom Endpoint');
                                setMessages(prev => { setCompletedIndex(prev.length + 1); return [...prev, { id: Date.now(), role: 'system', text: `✦ ${providerDisplay}\n⠀⠀\x1b[2m└─\x1b[22m ${mod}\n⠀⠀\x1b[2m└─\x1b[22m Thinking Level: ${modelDisplayThinking}\n⠀⠀\x1b[2m└─\x1b[22m Multimodal: ${isMmActive ? 'ON' : 'OFF'}${formatModelPricingText(aiProvider, mod)}\n⠀`, isMeta: true }]; });
                            }
                        }
                    } else {
                        setActiveView('model');
                    }
                    break;
                }
                case '/wildcard-tooling': {
                    const subArgs = parts.slice(1).map(p => p.trim().toLowerCase()).filter(Boolean);
                    const isCachedFlag = subArgs.includes('--cached') || subArgs.includes('-c');
                    if (isCachedFlag) {
                        setWildcardToolingCached(prev => {
                            const next = !prev;
                            if (next) {
                                setWildcardTooling(false);
                            }
                            setMessages(m => { setCompletedIndex(m.length + 1); return [...m, { id: Date.now(), role: 'system', text: `✦ Wildcard Tooling:\n⠀⠀\x1b[2m└─\x1b[22m Status: ${next ? 'Enabled (Cached)' : 'Disabled'}\n⠀`, isMeta: true }]; });
                            return next;
                        });
                    } else {
                        setWildcardTooling(prev => {
                            const next = !prev;
                            if (next) {
                                setWildcardToolingCached(false);
                            }
                            setMessages(m => { setCompletedIndex(m.length + 1); return [...m, { id: Date.now(), role: 'system', text: `✦ Wildcard Tooling:\n⠀⠀\x1b[2m└─\x1b[22m Status: ${next ? 'Enabled' : 'Disabled'}\n⠀`, isMeta: true }]; });
                            return next;
                        });
                    }
                    break;
                }
                case '/settings': {
                    setActiveView('settings');
                    break;
                }
                case '/provider':
                case '/providers': {
                    setProviderReturnView('chat');
                    setActiveView('selectProvider');
                    break;
                }
                case '/theme': {
                    setActiveView('theme');
                    break;
                }
                case '/key': {
                    const runKey = async () => {
                        try {
                            const remainder = parts.slice(1).join(' ');
                            const res = await runKeyCommand(remainder, { currentProvider: aiProvider });
                            const text = (res.lines || []).join('\n');
                            if (text) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text, isMeta: true }];
                                });
                            }
                            if (res.switchedBaseUrl) {
                                setSystemSettings(s => ({ ...s, customOpenAIBaseUrl: res.switchedBaseUrl, memory: false }));
                            }
                            if (res.switchedKey !== undefined) {
                                setApiKey(res.switchedKey);
                                initAI(res.switchedKey, { aiProvider, onIDEApproval: resetPendingApproval });
                            }
                            if (res.promptNewKey) {
                                setApiKey(null);
                                setActiveView('chat');
                            }
                        } catch (err) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ Key command error: ${err.message}`, isMeta: true }];
                            });
                        }
                    };
                    runKey();
                    break;
                }
                case '/stats': {
                    const run = async () => {
                        const usage = await getDailyUsage();
                        const mUsage = await getMonthlyUsage();
                        setDailyUsage(usage);
                        setMonthlyUsage(mUsage);
                        setStatsMode('daily');
                        setActiveView('stats');
                    };
                    run();
                    break;
                }
                case '/usage': {
                    const run = async () => {
                        try {
                            const { openUsageDashboard } = await import('./utils/usageServer.js');
                            const { url } = await openUsageDashboard();
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: `✦ Launching Token Analytics Dashboard\n⠀⠀\x1b[2m└─\x1b[22m Serving at ${url}\n⠀⠀\x1b[2m└─\x1b[22m Opening in your default browser...\n⠀`,
                                    isMeta: true
                                }];
                            });
                        } catch (err) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m Failed to launch dashboard: ${err.message}\n⠀`,
                                    isMeta: true
                                }];
                            });
                        }
                    };
                    run();
                    break;
                }
                case '/save': {
                    // Use first user prompt as default title instead of time-based session name
                    let promptDefault = undefined;
                    const firstUserMsg = messages.find(m => m.role === 'user');
                    if (firstUserMsg && firstUserMsg.text) {
                        const text = firstUserMsg.text.replace(/\s*\n+\s*\[Prompted on:.*?\]/g, '').trim();
                        const words = text.split(/\s+/);
                        let truncatedPrompt = undefined;
                        if (words.length > 7) {
                            truncatedPrompt = words.slice(0, 7).join(' ') + '...';
                        } else if (text.length > 45) {
                            truncatedPrompt = text.substring(0, 45).trimEnd() + '...';
                        } else {
                            truncatedPrompt = text;
                        }
                        promptDefault = truncatedPrompt;
                    }
                    const name = parts.slice(1).join(' ') || promptDefault || `Session ${new Date().toLocaleTimeString()}`;
                    saveChat(chatId, name, messages);
                    setMessages(prev => { setCompletedIndex(prev.length + 1); return [...prev, { id: Date.now(), role: 'system', text: `✦ Saved\n⠀⠀\x1b[2m└─\x1b[22m "${name}" (ID: ${chatId})\n⠀`, isMeta: true }]; });
                    break;
                }
                case '/export': {
                    const runExport = async () => {
                        try {
                            const { handleExport } = await import('./utils/export.js');
                            const result = await handleExport(parts, { chatId, messages });
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: result.message,
                                    isMeta: true
                                }];
                            });
                        } catch (err) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: `[EXPORT ERROR] Failed to export: ${err.message}`,
                                    isMeta: true
                                }];
                            });
                        }
                    };
                    runExport();
                    break;
                }
                case '/chats': {
                    const run = async () => {
                        const history = await loadHistory();
                        const list = Object.entries(history)
                            .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
                            .map(([id, info]) => `⠀⠀\x1b[2m└─\x1b[22m ${id}: ${getChatDisplayName(info, id)}${id === chatId ? ' (current)' : ''}`)
                            .join('\n');
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `✦ Saved Chats:\n${list || '⠀⠀\x1b[2m└─\x1b[22m No saved chats found.'}\n⠀`, isMeta: true }];
                        });
                    };
                    run();
                    break;
                }
                case '/memory': {
                    const sub = (parts[1] || 'view').toLowerCase();
                    if (sub === 'migrate') {
                        try {
                            const memories = readEncryptedJson(MEMORIES_FILE, []);
                            if (!memories || memories.length === 0) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `✦ Memory Migration\n⠀⠀\x1b[2m└─\x1b[22m No persistent memories found in memories.json to migrate.\n⠀`, isMeta: true }];
                                });
                                break;
                            }

                            const formattedMemories = memories.map(m => {
                                const clean = (m.memory || '').replace(/\[Saved on: .*?\]/g, '').replace(/\\+'/g, "'").trim();
                                return `- ${clean}`;
                            }).filter(m => m !== '- ').join('\n');

                            if (!formattedMemories) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `✦ Memory Migration\n⠀⠀\x1b[2m└─\x1b[22m No valid memory entries found to migrate.\n⠀`, isMeta: true }];
                                });
                                break;
                            }

                            if (!fs.existsSync(FLUXFLOW_DIR)) {
                                fs.mkdirSync(FLUXFLOW_DIR, { recursive: true });
                            }

                            const agentsMdPath = path.join(FLUXFLOW_DIR, 'AGENTS.md');
                            let currentContent = '';
                            if (fs.existsSync(agentsMdPath)) {
                                currentContent = fs.readFileSync(agentsMdPath, 'utf8');
                            }

                            const trimmed = currentContent.trimEnd();
                            const separator = trimmed.length > 0 ? '\n\n' : '';
                            const appendBlock = `${separator}User Memories:\n${formattedMemories}\n`;
                            const newContent = `${trimmed}${appendBlock}`;

                            fs.writeFileSync(agentsMdPath, newContent, 'utf8');

                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ Memory Migration\n⠀⠀\x1b[2m└─\x1b[22m Successfully migrated ${memories.length} memories to ${agentsMdPath.replaceAll('\\\\', '/').replaceAll('\\', '/')}\n⠀`, isMeta: true }];
                            });
                        } catch (err) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ Memory Migration Failed\n⠀⠀\x1b[2m└─\x1b[22m Error: ${err.message}\n⠀`, isMeta: true }];
                            });
                        }
                    } else {
                        setActiveView('memory');
                    }
                    break;
                }
                case '/files': {
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, { id: 'files-' + Date.now(), role: 'system', text: getLoadedFilesSummary(), isMeta: true }];
                    });
                    break;
                }
                case '/target': {
                    (async () => {
                        const resolvedBase = aiProvider === 'c_openai' ? normalizeBaseUrl(await resolveBaseUrl(aiProvider)) : '';
                        const targetId = resolvedBase
                            ? `${resolvedBase}@${activeModel}`
                            : `${aiProvider}@${activeModel}`;
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: 'target-' + Date.now(), role: 'system', text: `✦ Unique Model Id for FluxFlow\n⠀⠀\x1b[2m└─\x1b[22m Provider: ${resolvedBase || aiProvider}\n⠀⠀\x1b[2m└─\x1b[22m Model: ${activeModel}\n⠀⠀\x1b[2m└─\x1b[22m ${targetId}\n⠀`, isMeta: true }];
                        });
                    })();
                    break;
                }
                case '/reset': {
                    const runReset = async () => {
                        try {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: '✦ Initiating reset...\n⠀⠀\x1b[2m└─\x1b[22m Clearing logs, secrets, and settings.\n⠀', isMeta: true }];
                            });

                            if (fs.existsSync(LOGS_DIR)) fs.removeSync(LOGS_DIR);
                            if (fs.existsSync(SECRET_DIR)) fs.removeSync(SECRET_DIR);
                            if (fs.existsSync(SETTINGS_FILE)) fs.removeSync(SETTINGS_FILE);

                            // Optional: Wipe the entire ~/.fluxflow root if empty
                            try {
                                const items = fs.readdirSync(FLUXFLOW_DIR);
                                if (items.length === 0) fs.removeSync(FLUXFLOW_DIR);
                            } catch (e) { }

                            setTimeout(() => {
                                setActiveView('exit');
                                setTimeout(() => process.exit(0), 500);
                            }, 500);
                        } catch (err) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m Failed to clear data: ${err.message}.\n⠀` }];
                            });
                        }
                    };
                    runReset();
                    break;
                }
                case '/about': {
                    const s = emojiSpace(2);
                    const aboutText = `• FluxFlow Version: v${versionFluxflow}\n` +
                        `• Status: ${latestVer && latestVer !== versionFluxflow ? `Update Available [v${latestVer}]` : 'Up to date'}\n` +
                        `• Released on: ${updatedOn}`;
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, { id: 'about-' + Date.now(), role: 'system', text: aboutText, isAboutRecord: true, isMeta: true }];
                    });
                    break;
                }
                case '/changelog': {
                    const platform = process.platform;
                    const command = platform === 'win32' ? 'start' : platform === 'darwin' ? 'open' : 'xdg-open';
                    exec(`${command} ${CHANGELOG_URL}`);
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, { id: Date.now(), role: 'system', text: `✦ Opening Changelog\n⠀⠀\x1b[2m└─\x1b[22m ${CHANGELOG_URL}.`, isMeta: true }];
                    });
                    break;
                }
                case '/docs': {
                    if (!DOCS_URL) {
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m Documentation URL is not configured.`, isMeta: true }];
                        });
                        break;
                    }
                    const platform = process.platform;
                    const command = platform === 'win32' ? 'start' : platform === 'darwin' ? 'open' : 'xdg-open';
                    exec(`${command} ${DOCS_URL}`);
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, { id: Date.now(), role: 'system', text: `✦ Opening Documentation\n⠀⠀\x1b[2m└─\x1b[22m ${DOCS_URL}.\n⠀`, isMeta: true }];
                    });
                    break;
                }
                case '/budget': {
                    const sub = parts[1]?.toLowerCase();
                    if (sub === 'web' || sub === 'gui' || sub === 'dashboard') {
                        const run = async () => {
                            try {
                                const { openUsageDashboard } = await import('./utils/usageServer.js');
                                const { url } = await openUsageDashboard();
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `✦ Token Usage & Budget Dashboard\n⠀⠀└─ Opened at ${url}\n⠀`, isMeta: true }];
                                });
                            } catch (err) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `✦ ERROR: Failed to launch dashboard: ${err.message}\n⠀`, isMeta: true }];
                                });
                            }
                        };
                        run();
                    } else if (sub === 'set') {
                        setBudgetReturnView('chat');
                        setActiveView('budgetTypeSelect');
                    } else if (sub === 'view') {
                        const run = async () => {
                            const usage = await getDailyUsage();
                            const mUsage = await getMonthlyUsage();
                            const cUsage = await getCustomPeriodUsage(quotas.resetDay || 1);
                            setDailyUsage(usage);
                            setMonthlyUsage(mUsage);
                            setCustomPeriodUsage(cUsage);
                            setActiveView('budgetView');
                        };
                        run();
                    } else if (sub === 'reset') {
                        const defaultQuotas = {
                            limitMode: 'Daily',
                            agentLimit: 99999999,
                            tokenLimit: 99999999999999,
                            backgroundLimit: 999999,
                            searchLimit: 100,
                            customModelId: '',
                            customLimit: 0,
                            providerBudgets: {},
                            providerTiers: {
                                Google: 'Free',
                                DeepSeek: 'Free',
                                NVIDIA: 'Free',
                                OpenRouter: 'Free',
                                InferX: 'Free',
                                SenseNova: 'Free',
                                AIHubMix: 'Free',
                                Poolside: 'Free',
                                ExpLabs: 'Free',
                                TokenHarbor: 'Free',
                                Infron: 'Free',
                                Numes: 'Free',
                                APInex: 'Free',
                                xKiro: 'Free',
                                CoArena: 'Free'
                            }
                        };
                        setQuotas(defaultQuotas);
                        setApiTier('Free');
                        saveSettings({ apiTier: 'Free', quotas: defaultQuotas });
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `✦ Budgets reset successfully.\n⠀`, isMeta: true }];
                        });
                    } else {
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m Usage: /budget <View|Web|Set|Reset>.\n⠀`, isMeta: true }];
                        });
                    }
                    break;
                }
                case '/fluxflow': {
                    const args = parts.slice(1);
                    const subCmd = args[0]?.toLowerCase()?.trim();
                    if (subCmd === 'global') {
                        // Open FLUXFLOW_DIR
                        const targetDir = path.normalize(FLUXFLOW_DIR);
                        try {
                            fs.ensureDirSync(targetDir);
                        } catch (e) { }
                        const platform = process.platform;
                        if (platform === 'win32') {
                            exec(`explorer "${targetDir}"`);
                        } else if (platform === 'darwin') {
                            exec(`open "${targetDir}"`);
                        } else {
                            exec(`xdg-open "${targetDir}"`);
                        }
                    } else if (subCmd === 'saves') {
                        // Open DATA_DIR
                        let targetDir = path.normalize(DATA_DIR);
                        try {
                            fs.ensureDirSync(targetDir);
                        } catch (e) {
                            targetDir = path.normalize(FLUXFLOW_DIR);
                            try {
                                fs.ensureDirSync(targetDir);
                            } catch (err) { }
                        }
                        const platform = process.platform;
                        if (platform === 'win32') {
                            exec(`explorer "${targetDir}"`);
                        } else if (platform === 'darwin') {
                            exec(`open "${targetDir}"`);
                        } else {
                            exec(`xdg-open "${targetDir}"`);
                        }
                    } else {
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: 'ff-err-' + Date.now(), role: 'system', text: 'Usage: /fluxflow global/saves', isMeta: true }];
                        });
                    }
                    break;
                }
                case '/update': {
                    const arg = parts[1]?.toLowerCase();
                    if (arg === 'check') {
                        performVersionCheck(true);
                        break;
                    }
                    const isForce = parts.includes('--latest');
                    setActiveView('update');
                    break;
                }
                case '/gemini': {
                    const showGeminiQuote = (quotes) => {
                        const randomQuote = quotes[Math.floor(Math.random() * quotes.length)];
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `✨ GEMINI CLI\n⠀⠀ \x1b[2m└─\x1b[22m ${randomQuote}\n⠀` }];
                        });
                    };
                    if (_geminiQuotes) {
                        showGeminiQuote(_geminiQuotes);
                    } else {
                        import('./data/gemini_quotes.js').then(({ GEMINI_QUOTES }) => {
                            _geminiQuotes = GEMINI_QUOTES;
                            showGeminiQuote(_geminiQuotes);
                        });
                    }
                    setInput('');
                    break;
                }
                case '/meow': {
                    const showMeow = (lines) => {
                        const randomMeow = lines[Math.floor(Math.random() * lines.length)];
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `🐱 MEOW\n⠀⠀ \x1b[2m└─\x1b[22m ${randomMeow}\n⠀` }];
                        });
                    };
                    if (_meowLines) {
                        showMeow(_meowLines);
                    } else {
                        import('./data/meow.js').then(({ MEOW_LINES }) => {
                            _meowLines = MEOW_LINES;
                            showMeow(_meowLines);
                        });
                    }
                    setInput('');
                    break;
                }
                case '/snowball': {
                    const showFrostbyte = (lines) => {
                        const randomFrost = lines[Math.floor(Math.random() * lines.length)];
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `❄️ SNOWBALL\n⠀⠀ \x1b[2m└─\x1b[22m ${randomFrost}\n⠀` }];
                        });
                    };
                    if (_frostbyteLines) {
                        showFrostbyte(_frostbyteLines);
                    } else {
                        import('./data/frostbyte_lines.js').then(({ FROSTBYTE_LINES }) => {
                            _frostbyteLines = FROSTBYTE_LINES;
                            showFrostbyte(_frostbyteLines);
                        });
                    }
                    setInput('');
                    break;
                }
                case '/halloween':
                case '/trick-or-treat': {
                    const showSpooky = (lines) => {
                        const randomSpooky = lines[Math.floor(Math.random() * lines.length)];
                        setMessages(prev => {
                            setCompletedIndex(prev.length + 1);
                            return [...prev, { id: Date.now(), role: 'system', text: `🎃 TRICK OR TREAT\n⠀⠀ \x1b[2m└─\x1b[22m ${randomSpooky}\n⠀` }];
                        });
                    };
                    if (_spookyLines) {
                        showSpooky(_spookyLines);
                    } else {
                        import('./data/halloween.js').then(({ SPOOKY_LINES }) => {
                            _spookyLines = SPOOKY_LINES;
                            showSpooky(_spookyLines);
                        });
                    }
                    setInput('');
                    break;
                }

                case '/truncate': {
                    setInput('');
                    let truncatedCount = 0;
                    setMessages(prev => {
                        const updatedMessages = prev.map(m => {
                            const fullTextStr = m.fullText || m.text || '';
                            if (!fullTextStr.startsWith('[ACTION RESULT]: ') && !fullTextStr.startsWith('[TOOL RESULT]: ')) {
                                return m;
                            }
                            if (
                                fullTextStr.startsWith('[ACTION RESULT]: Goal') ||
                                fullTextStr.startsWith('[ACTION RESULT]: USER CHOOSE') ||
                                fullTextStr.startsWith('[ACTION RESULT]: Background subagent started. Task ID:') ||
                                fullTextStr.startsWith('[ACTION RESULT]: Subagent task') ||
                                fullTextStr.startsWith('[ACTION RESULT]: Background subagent') ||
                                fullTextStr.includes('[ACTION RESULT]: ...Old result truncated to save tokens')) {
                                return m;
                            }
                            truncatedCount++;
                            return {
                                ...m,
                                fullText: '[ACTION RESULT]: ...Old result truncated to save tokens'
                            };
                        });

                        const finalMsgs = [...updatedMessages, {
                            id: Date.now(),
                            role: 'system',
                            text: `✦ Tool Truncation...\n⠀⠀\x1b[2m└─\x1b[22m Truncated ${truncatedCount} tool result(s).\n⠀`,
                            isMeta: true
                        }];
                        saveChat(chatId, null, finalMsgs);
                        setCompletedIndex(finalMsgs.length);
                        return finalMsgs;
                    });
                    break;
                }
                case '/kill': {
                    const runKill = async () => {
                        const targetPid = parts[1] ? parseInt(parts[1], 10) : null;
                        const { getProcessTree, killProcess } = await import('./utils/process.js');

                        if (!targetPid || isNaN(targetPid)) {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: Date.now(),
                                    role: 'system',
                                    text: `✦ Usage: \x1b[36m/kill <pid>\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m Select an active process PID from the autocomplete list.\n⠀`,
                                    isMeta: true
                                }];
                            });
                        } else {
                            // Check if target PID is protected (main process, internal daemons, snoretoast, or chrome)
                            const isMainProcess = targetPid === process.pid;
                            const isInternalDaemon = processList.some(p => p.pid === targetPid && (
                                p.isRoot ||
                                (p.url && (p.url.includes(':52991') || p.url.includes(':52145') || p.url.includes(':52140') || p.url.includes(':52150'))) ||
                                (p.cmd && p.cmd.includes('usage-daemon-worker')) ||
                                (p.name || '').toLowerCase().includes('snoretoast')
                            ));
                            const isChromeProcess = processList.some(p => p.pid === targetPid && (p.name || '').toLowerCase() === 'chrome.exe');

                            if (isMainProcess || isInternalDaemon || isChromeProcess) {
                                const procLabel = isMainProcess ? 'FluxFlow (Main Process)' : 'Internal Process';
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, {
                                        id: Date.now(),
                                        role: 'system',
                                        text: `✦ \x1b[31mPROTECTED PROCESS\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m PID: \x1b[33m${targetPid}\x1b[0m (${procLabel})\n⠀⠀\x1b[2m└─\x1b[22m Unable to kill protected core process. Use \x1b[36m/quit\x1b[0m to safely shutdown FluxFlow.\n⠀`,
                                        isMeta: true
                                    }];
                                });
                                return;
                            }

                            // Terminate process with targetPid
                            try {
                                const res = await killProcess(targetPid);
                                if (res.success) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `✦ Process Terminated:\n⠀⠀\x1b[2m└─\x1b[22m PID: \x1b[31m${targetPid}\x1b[0m (${res.message})\n⠀`, isMeta: true }];
                                    });
                                } else {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        return [...prev, { id: Date.now(), role: 'system', text: `✦ \x1b[31mFAILED TO KILL PROCESS\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m PID: ${targetPid}\n⠀⠀\x1b[2m└─\x1b[22m Reason: ${res.message}\n⠀`, isMeta: true }];
                                    });
                                }
                            } catch (err) {
                                setMessages(prev => {
                                    setCompletedIndex(prev.length + 1);
                                    return [...prev, { id: Date.now(), role: 'system', text: `✦ \x1b[31mERROR\x1b[0m\n⠀⠀\x1b[2m└─\x1b[22m ${err.message}\n⠀`, isMeta: true }];
                                });
                            }
                        }
                    };
                    runKill();
                    break;
                }
                case '/help': {
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, { id: Date.now(), role: 'system', isHelpRecord: true, isMeta: true }];
                    });
                    break;
                }
                case '/btw': {
                    setMessages(prev => { setCompletedIndex(prev.length + 1); return [...prev, { id: Date.now(), role: 'system', text: `✦ RESTRICTED\n⠀⠀\x1b[2m└─\x1b[22m '/btw' only available when agent is working\n⠀`, isMeta: true }]; });
                    break;
                }
                default:
                    setMessages(prev => { setCompletedIndex(prev.length + 1); return [...prev, { id: Date.now(), role: 'system', text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m Unknown command: '${cmd}'\n⠀`, isMeta: true }]; });
            }
        } else {
            // Normal chat message with temporal grounding
            const isWildcardForTurn = wildcardTooling || wildcardToolingCached;
            const isWildcardCachedTurn = wildcardToolingCached;
            if (wildcardToolingCached) {
                setWildcardToolingCached(false);
            }
            const timestamp = `[Prompted on: ${new Date().toLocaleString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}]`;
            const userMessage = {
                id: 'user-' + Date.now(),
                role: 'user',
                text: `${absoluteClean}\n\n${timestamp}`,
                ...(isWildcardCachedTurn ? { wildcardCached: true } : {})
            };
            setMessages(prev => {
                const next = [...prev, userMessage];
                setCompletedIndex(next.length); // Flush the user message immediately
                saveChat(chatId, null, next); // Immediately persist latest user prompt into history index!
                return next;
            });

            const streamChat = async () => {
                let didAppendCancel = false;
                const appendCancelMessage = () => {
                    if (didAppendCancel) return;
                    didAppendCancel = true;
                    setMessages(prev => {
                        const lastMsg = prev[prev.length - 1];
                        if (lastMsg && lastMsg.text && lastMsg.text.includes('Request Cancelled')) {
                            return prev;
                        }
                        const updatedPrev = prev.map(m => m.isStreaming ? { ...m, isStreaming: false } : m);
                        const newMsgs = [...updatedPrev, {
                            id: 'cancel-' + Date.now(),
                            role: 'agent',
                            text: '\n\n\u001b[33mⓘ Request Cancelled\u001b[0m',
                            isMeta: false
                        }];
                        setCompletedIndex(newMsgs.length);
                        return newMsgs;
                    });
                };

                let hasFiredJanitor = false;
                setIsProcessing(true);
                setLastChunkTime(Date.now());
                setIsExpanded(false);
                let apiStart = Date.now();
                let isFirstPacket = true;
                try {
                    const rawHistory = [...messages, userMessage]
                        .filter(m =>
                            m.role !== 'think' &&
                            !m.isVisualFeedback &&
                            !m.isMeta &&
                            !m.isTerminalRecord &&
                            !(m.text && m.text.includes('[TERMINAL_RECORD]')) &&
                            !String(m.id).startsWith('welcome')
                        );

                    const cleanHistoryForAI = [];
                    const preprocessed = rawHistory.map((m, idx) => {
                        let text = m.fullText || m.text || '';
                        if (m.role === 'user' && idx < rawHistory.length - 1) {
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

                    const getMsgTimestamp = (m) => {
                        const match = String(m?.id || '').match(/(?:agent|tool)-(\d+)/);
                        return match ? Number(match[1]) : 0;
                    };

                    const sanitizeAgentToolText = (rawTrimmedText) => {
                        // Omit malformed/unclosed tool call strings entirely using detectToolCalls so they don't pollute context
                        let sanitizedAgentText = rawTrimmedText;
                        // Mask code fences (```...```) and inline backticks (`...`) so code examples are 100% ignored
                        const maskedScanText = maskCodeSpans(sanitizedAgentText);
                        const toolTriggerRegex = /[\[<]\s*(?:tool:(?:functions\.)?|action:(?:functions\.)?|action:)([a-zA-Z0-9_]+)\s*\(/gi;
                        const triggerStarts = [];
                        let m;
                        while ((m = toolTriggerRegex.exec(maskedScanText)) !== null) {
                            triggerStarts.push(m.index);
                        }

                        if (triggerStarts.length > 0) {
                            const validTools = detectToolCalls(sanitizedAgentText);
                            const malformedRanges = [];

                            for (let k = 0; k < triggerStarts.length; k++) {
                                const startIdx = triggerStarts[k];
                                const nextTriggerIdx = k + 1 < triggerStarts.length ? triggerStarts[k + 1] : sanitizedAgentText.length;
                                // Check if any valid tool call begins exactly at this trigger index
                                const matchingValid = validTools.find(vt => vt.fullMatch && sanitizedAgentText.startsWith(vt.fullMatch, startIdx));

                                if (!matchingValid) {
                                    // Strictly stop eating at the next tool boundary!
                                    malformedRanges.push({ start: startIdx, end: nextTriggerIdx });
                                }
                            }

                            if (malformedRanges.length > 0) {
                                let cleaned = '';
                                let lastPos = 0;
                                for (const range of malformedRanges) {
                                    cleaned += sanitizedAgentText.substring(lastPos, range.start);
                                    lastPos = range.end;
                                }
                                cleaned += sanitizedAgentText.substring(lastPos);
                                sanitizedAgentText = cleaned.trim();
                            }
                        }
                        return sanitizedAgentText;
                    };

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

                            const isResultMsg = (tm) => tm.role === 'system' && (
                                tm.text?.startsWith('[ACTION RESULT]') ||
                                tm.text?.startsWith('[TOOL RESULT]') ||
                                tm.text?.startsWith('SUCCESS:') ||
                                tm.text?.startsWith('ERROR:') ||
                                tm.fullText?.startsWith('[ACTION RESULT]') ||
                                tm.fullText?.startsWith('[TOOL RESULT]') ||
                                tm.fullText?.startsWith('SUCCESS:') ||
                                tm.fullText?.startsWith('ERROR:')
                            );

                            const hasTurnIds = turnMessages.some(m => Boolean(m.turnId));
                            if (hasTurnIds) {
                                // Deterministic turnId pass: group by turnId, sort agents/results by timestamp (tie-break by file order)
                                const groups = new Map();
                                let anonSeq = 0;
                                turnMessages.forEach((tm, origIdx) => {
                                    const rawOriginalText = tm.fullText || tm.text || '';
                                    const rawTrimmedText = rawOriginalText.trim();
                                    if (!rawTrimmedText && !tm.binaryPart) return;

                                    const key = tm.turnId || `__no_turn_${anonSeq++}`;
                                    if (!groups.has(key)) {
                                        groups.set(key, { agents: [], results: [] });
                                    }
                                    const bucket = groups.get(key);
                                    const entry = { tm, origIdx, ts: getMsgTimestamp(tm), rawTrimmedText };
                                    if (isResultMsg(tm)) {
                                        bucket.results.push(entry);
                                    } else if (tm.role === 'agent') {
                                        bucket.agents.push(entry);
                                    }
                                });

                                const byTsThenOrder = (a, b) => (a.ts - b.ts) || (a.origIdx - b.origIdx);

                                for (const bucket of groups.values()) {
                                    if (bucket.agents.length > 0) {
                                        bucket.agents.sort(byTsThenOrder);
                                        const joinedAgent = bucket.agents.map(a => a.rawTrimmedText).join('\n').trim();
                                        const sanitized = sanitizeAgentToolText(joinedAgent);
                                        if (sanitized) {
                                            cleanHistoryForAI.push({ role: 'agent', text: sanitized });
                                        }
                                    }
                                    if (bucket.results.length > 0) {
                                        bucket.results.sort(byTsThenOrder);
                                        let turnBinaryPart = null;
                                        const resultTexts = bucket.results.map(r => {
                                            if (r.tm.binaryPart) turnBinaryPart = r.tm.binaryPart;
                                            return (!r.rawTrimmedText.startsWith('[ACTION RESULT]') && !r.rawTrimmedText.startsWith('[TOOL RESULT]'))
                                                ? `[ACTION RESULT]: ${r.rawTrimmedText}`
                                                : r.rawTrimmedText;
                                        });
                                        cleanHistoryForAI.push({
                                            role: 'system',
                                            text: resultTexts.join('\n\n'),
                                            ...(turnBinaryPart ? { binaryPart: turnBinaryPart } : {})
                                        });
                                    }
                                }
                                continue;
                            }

                            let turnAgentParts = [];
                            let turnSystemResults = [];
                            let turnBinaryPart = null;
                            let isContinuingModelTurn = false;

                            const flushTurn = () => {
                                if (turnAgentParts.length > 0) {
                                    cleanHistoryForAI.push({
                                        role: 'agent',
                                        text: turnAgentParts.join('\n').trim()
                                    });
                                    turnAgentParts = [];
                                }
                                if (turnSystemResults.length > 0) {
                                    cleanHistoryForAI.push({
                                        role: 'system',
                                        text: turnSystemResults.join('\n\n'),
                                        ...(turnBinaryPart ? { binaryPart: turnBinaryPart } : {})
                                    });
                                    turnSystemResults = [];
                                    turnBinaryPart = null;
                                }
                                isContinuingModelTurn = false;
                            };

                            for (let tmIdx = 0; tmIdx < turnMessages.length; tmIdx++) {
                                const tm = turnMessages[tmIdx];
                                const isResult = isResultMsg(tm);
                                const rawOriginalText = tm.fullText || tm.text || '';
                                const rawTrimmedText = rawOriginalText.trim();
                                if (!rawTrimmedText && !tm.binaryPart) continue;

                                if (isResult) {
                                    const emitText = (!rawTrimmedText.startsWith('[ACTION RESULT]') && !rawTrimmedText.startsWith('[TOOL RESULT]')) ? `[ACTION RESULT]: ${rawTrimmedText}` : rawTrimmedText;
                                    turnSystemResults.push(emitText);
                                    if (tm.binaryPart) {
                                        turnBinaryPart = tm.binaryPart;
                                    }
                                } else if (tm.role === 'agent') {
                                    if (!isContinuingModelTurn && turnSystemResults.length > 0) {
                                        flushTurn();
                                    }

                                    const sanitizedAgentText = sanitizeAgentToolText(rawTrimmedText);
                                    if (!sanitizedAgentText) continue;

                                    const endsWithNewline = rawOriginalText.endsWith('\n');
                                    const hasDsml = /｜+\s*DSML\s*｜+/i.test(sanitizedAgentText);
                                    const hasToolCall = sanitizedAgentText.toLowerCase().includes('tool:') || sanitizedAgentText.toLowerCase().includes('action:') || hasDsml;

                                    // Find next agent message text to verify if it starts with '[' or a split DSML continuation
                                    let nextAgentStartsWithBracket = false;
                                    let nextAgentContinuesDsml = false;
                                    for (let nextIdx = tmIdx + 1; nextIdx < turnMessages.length; nextIdx++) {
                                        const nextMsg = turnMessages[nextIdx];
                                        if (nextMsg.role === 'agent') {
                                            const nextText = (nextMsg.fullText || nextMsg.text || '').trim();
                                            if (nextText) {
                                                nextAgentStartsWithBracket = nextText.startsWith('[');
                                                nextAgentContinuesDsml = /^<\/?\s*｜+\s*DSML\s*｜+|^>\s*<\/\s*｜+\s*DSML/i.test(nextText);
                                                break;
                                            }
                                        }
                                    }

                                    const endsWithDsmlCallsClose = /<\/\s*｜+\s*DSML\s*｜+\s*calls\s*>$/i.test(sanitizedAgentText);
                                    turnAgentParts.push(sanitizedAgentText);
                                    if (hasToolCall && ((endsWithNewline && nextAgentStartsWithBracket) || (hasDsml && nextAgentContinuesDsml && (endsWithNewline || !endsWithDsmlCallsClose)))) {
                                        isContinuingModelTurn = true;
                                    } else {
                                        isContinuingModelTurn = false;
                                    }
                                }
                            }

                            flushTurn();
                        }
                    }

                    // Ensure tool-call agent messages always precede their corresponding [ACTION RESULT]/[TOOL RESULT]
                    // when syntax-error recovery / steering hints caused them to be saved out of order in history.
                    for (let cIdx = 0; cIdx < cleanHistoryForAI.length; cIdx++) {
                        const cur = cleanHistoryForAI[cIdx];
                        const isSysResult = cur.role === 'system' && (cur.text?.startsWith('[ACTION RESULT]') || cur.text?.startsWith('[TOOL RESULT]'));
                        if (!isSysResult) continue;

                        // Walk back past any steering hints to check if this result already has a preceding tool call
                        let prevIdx = cIdx - 1;
                        while (prevIdx >= 0 && cleanHistoryForAI[prevIdx].role === 'user' && cleanHistoryForAI[prevIdx].isSteeringHint) {
                            prevIdx--;
                        }
                        const prev = prevIdx >= 0 ? cleanHistoryForAI[prevIdx] : null;
                        const prevHasTool = prev && prev.role === 'agent' && detectToolCalls(prev.text || '').length > 0;
                        if (prevHasTool) continue;

                        // Look ahead across consecutive system results / steering hints for the orphaned agent tool call
                        let foundAgentIdx = -1;
                        for (let lookIdx = cIdx + 1; lookIdx < cleanHistoryForAI.length; lookIdx++) {
                            const cand = cleanHistoryForAI[lookIdx];
                            if (cand.role === 'user' && !cand.isSteeringHint) break;
                            if (cand.role === 'agent') {
                                const afterCand = cleanHistoryForAI[lookIdx + 1];
                                const candHasOwnResultAfter = afterCand && afterCand.role === 'system';
                                if (!candHasOwnResultAfter && detectToolCalls(cand.text || '').length > 0) {
                                    foundAgentIdx = lookIdx;
                                }
                                break;
                            }
                        }

                        if (foundAgentIdx !== -1) {
                            const agentToolMsg = cleanHistoryForAI[foundAgentIdx];
                            const agentText = agentToolMsg.text || '';
                            const foundTools = detectToolCalls(agentText);
                            const lastTool = foundTools[foundTools.length - 1];
                            const lastToolIdx = lastTool?.fullMatch ? agentText.lastIndexOf(lastTool.fullMatch) : -1;

                            if (lastToolIdx !== -1) {
                                const splitAt = lastToolIdx + lastTool.fullMatch.length;
                                const toolPart = agentText.substring(0, splitAt).trim();
                                const afterPart = agentText.substring(splitAt).trim();

                                if (afterPart) {
                                    // Keep trailing response text AFTER the system result / steering hint
                                    agentToolMsg.text = afterPart;
                                } else {
                                    cleanHistoryForAI.splice(foundAgentIdx, 1);
                                }

                                if (prev && prev.role === 'agent') {
                                    prev.text = (prev.text.trimEnd() + '\n\n' + toolPart).trim();
                                } else {
                                    cleanHistoryForAI.splice(cIdx, 0, { role: 'agent', text: toolPart });
                                }
                            }
                        }
                    }

                    const stream = getAIStream(
                        activeModel,
                        cleanHistoryForAI,
                        {
                            profile: profileData,
                            thinkingLevel,
                            mode,
                            systemSettings,
                            janitorModel,
                            sessionStats,
                            chatId,
                            isPlayground: !!parsedArgs.playground,
                            aiProvider,
                            apiKey,
                            apiTier,
                            wildcardTooling: isWildcardForTurn,
                            cols: terminalSize.columns - 6,
                            rows: 30,
                            onTokenChunk: (chunkText, wordCount) => {
                                const now = Date.now();
                                setLastChunkTime(now);
                                if (typeof wordCount === 'number') {
                                    chunkWordCountRef.current = wordCount;
                                    const stats = streamingWordStatsRef.current;
                                    if (!stats.startTime) {
                                        stats.startTime = now;
                                        stats.totalWords = 0;
                                        stats.chunks = [];
                                    }
                                    stats.totalWords += wordCount;
                                    if (!stats.chunks) stats.chunks = [];
                                    stats.chunks.push({ time: now, words: wordCount });

                                    // Retain only chunks from the last ~400ms (matches 350ms API flush window)
                                    const windowMs = 400;
                                    const cutoff = now - windowMs;
                                    stats.chunks = stats.chunks.filter(c => c.time >= cutoff);

                                    if (stats.chunks.length > 0) {
                                        const windowWords = stats.chunks.reduce((acc, c) => acc + c.words, 0);
                                        const oldestTime = stats.chunks[0].time;
                                        const timeSpanSec = Math.max(0.4, (now - oldestTime) / 1000);
                                        stats.wps = Math.round((windowWords / timeSpanSec) * 10) / 10;
                                    }
                                }
                            },
                            onVisualFeedback: (content) => {
                                setMessages(prev => {
                                    const updatedPrev = prev.map(m => m.isStreaming ? { ...m, isStreaming: false } : m);
                                    return [...updatedPrev, { id: 'visual-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9), role: 'system', text: content, isVisualFeedback: true }];
                                });
                            },
                            onSubagentUpdate: () => {
                                setActiveSubagents(subagentProgress.map(sa => ({ ...sa })));
                            },
                            onExecStart: (cmd) => {
                                flushTypewriterNow();
                                commitActiveStreamingMessage();
                                setActiveCommand(cmd);
                                setExecOutput('');
                            },
                            onExecChunk: (chunk) => {
                                setExecOutput(prev => prev + chunk);
                            },
                            onExecEnd: () => {
                                // Capture ref values as LOCALS before setMessages. The updater
                                // runs during React's render phase (deferred/batched), so reading
                                // activeCommandRef inside it and nulling the ref below in the same
                                // sync block is a race: the ref can already be null when the
                                // updater executes, dropping the terminal record and losing the
                                // FINISHED state from the UI. Locals make it render-mode agnostic.
                                const finishedCmd = activeCommandRef.current;
                                const rawOutput = execOutputRef.current || '';
                                // Null refs immediately so a second exec_end can't double-append.
                                activeCommandRef.current = null;
                                execOutputRef.current = '';

                                setMessages(prev => {
                                    if (!finishedCmd) return prev;
                                    // Normalize output for history/agent (resolve carriage returns and terminal movements to simulate terminal overwrite)
                                    const normalizedOutput = cleanTerminalOutput(rawOutput);
                                    const finalStatus = `[TERMINAL_RECORD]
                                    COMMAND: ${finishedCmd}
                                    PTY: ${isActiveCommandPty}
                                    OUTPUT: ${normalizedOutput.replace(/\n{3,}/g, '\n\n')}`;
                                    const updatedPrev = prev.map(m => m.isStreaming ? { ...m, isStreaming: false } : m);
                                    const newMsgs = [...updatedPrev, { id: 'term-' + Date.now(), role: 'system', text: finalStatus, isTerminalRecord: true }];
                                    setCompletedIndex(newMsgs.length);
                                    return newMsgs;
                                });
                                setActiveCommand(null);
                                setIsTerminalFocused(false);
                                setExecOutput('');
                            },
                            onToolResult: (status, toolName) => {
                                if (status === 'success') {
                                    setSessionToolSuccess(prev => prev + 1);
                                    if (toolName === 'generate_image') {
                                        setSessionImageCount(prev => prev + 1);
                                        const costs = {
                                            'Low': 0.001,
                                            'Low-High': 0.002,
                                            'Medium': 0.008,
                                            'Medium-High': 0.01,
                                            'High': 0.045,
                                            'Ultra': 0.0488,
                                            'Premium': 0.1
                                        };
                                        const cost = costs[imageSettings.quality] || 0.002;
                                        setSessionImageCredits(prev => prev + cost);
                                    }
                                } else if (status === 'denied') {
                                    setSessionToolDenied(prev => prev + 1);
                                } else {
                                    setSessionToolFailure(prev => prev + 1);
                                }
                            },
                            onIDEApproval: resetPendingApproval,
                            onToolApproval: async (tool, args, options = {}) => {
                                const parsed = parseArgs(args || '{}');
                                const filePath = parsed.path || parsed.targetPath || parsed.file || '';
                                const patternList = systemSettings?.alwaysAskFiles || '.env, .env.*, *.env';
                                const isSensitiveFile = (tool === 'view_file' || tool === 'write_file' || tool === 'update_file') && matchesPathPattern(filePath, patternList);

                                const normalizedFilePath = filePath ? path.resolve(filePath).toLowerCase() : '';
                                const fileExt = filePath ? path.extname(filePath).toLowerCase() : '';

                                const isOverwriteTarget = tool === 'write_file' && systemSettings.overwriteProtection !== false && filePath && fs.existsSync(path.resolve(process.cwd(), filePath));
                                const shouldForceOverwritePrompt = isOverwriteTarget && (systemSettings.autoExec || autoAcceptWrites || (fileExt && approvedExtensionsRef.current.has(fileExt)));

                                const isAuto = !isSensitiveFile && !shouldForceOverwritePrompt && (
                                    systemSettings.autoExec ||
                                    autoAcceptWrites ||
                                    (tool === 'write_file' && fileExt && approvedExtensionsRef.current.has(fileExt)) ||
                                    (tool === 'update_file' && normalizedFilePath && approvedFilesRef.current.has(normalizedFilePath))
                                );

                                if (tool === 'exec_command') {
                                    const { command } = parsed;
                                    const rawCmd = (command || '').trim();
                                    const safeRegex = /^(echo|ls|dir|pwd|cd|git status|git log|git diff|type|cat|help)\b/i;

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

                                    const subCommands = splitChainedCommands(rawCmd);

                                    const matchesCmdList = (cmd, csv) => {
                                        if (!csv) return false;
                                        const lower = cmd.toLowerCase();
                                        const hasGlob = /[*?]/.test(csv);
                                        const list = csv.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
                                        if (hasGlob) {
                                            // Glob patterns: test full command and binary/args tokens
                                            return list.some(item => {
                                                if (!/[*?]/.test(item)) {
                                                    // literal entry inside glob list -> fall back to prefix rule
                                                    if (lower === item) return true;
                                                    if (lower.startsWith(item)) {
                                                        return /\s|[;&|/]/.test(lower.charAt(item.length));
                                                    }
                                                    return false;
                                                }
                                                try {
                                                    if (minimatch(lower, item, { dot: true, nocase: true })) return true;
                                                    // token-glob: match binary + first args, e.g. 'echo *rm*' against 'echo "rm" x'
                                                    const tokens = lower.match(/"[^"]*"|'[^']*'|\S+/g) || [];
                                                    const tokenJoins = [
                                                        tokens.join(' '),
                                                        tokens.slice(0, 3).join(' '),
                                                        tokens.slice(1).join(' ') // skip binary, match arguments
                                                    ];
                                                    return tokenJoins.some(j => j && minimatch(j, item, { dot: true, nocase: true }));
                                                } catch (e) {
                                                    return false;
                                                }
                                                return false;
                                            });
                                        }
                                        return list.some(item => {
                                            if (lower === item) return true;
                                            if (lower.startsWith(item)) {
                                                return /\s|[;&|/]/.test(lower.charAt(item.length));
                                            }
                                            return false;
                                        });
                                    };

                                    const isDisallowed = subCommands.some(c => matchesCmdList(c, systemSettings?.autoDisallowCommands));
                                    const isAlwaysAsk = subCommands.some(c => matchesCmdList(c, systemSettings?.alwaysAskCommands));
                                    const isAutoApproved = subCommands.length > 0 && subCommands.every(c => matchesCmdList(c, systemSettings?.autoApproveCommands) || (systemSettings?.autoApproveGit && /^git\s+commit\b/i.test(c)));

                                    // Waterfall: deny > ask > auto-approve > auto_exec
                                    if (isDisallowed) {
                                        return 'deny';
                                    }
                                    if (isAlwaysAsk) {
                                        if (options.checkOnly) return null;
                                        return enqueueApproval({
                                            tool,
                                            args,
                                            viewType: 'terminalApproval',
                                            subagentName: options.subagentName || null
                                        });
                                    }
                                    if (isAutoApproved || (systemSettings?.autoApproveGit && /^git\s+commit\b/i.test(rawCmd))) {
                                        return 'allow';
                                    }

                                    if (systemSettings.autoExec || autoAcceptWrites || approvedCommandsRef.current.has(rawCmd) || (rawCmd && safeRegex.test(rawCmd))) return 'allow';

                                    if (options.checkOnly) return null;

                                    return enqueueApproval({
                                        tool,
                                        args,
                                        viewType: 'terminalApproval',
                                        subagentName: options.subagentName || null
                                    });
                                }

                                if (isAuto) return 'allow';

                                if (options.checkOnly) return null;

                                return enqueueApproval({
                                    tool,
                                    args,
                                    viewType: 'approval',
                                    isOverwrite: Boolean(options.isOverwritePrompt || shouldForceOverwritePrompt),
                                    subagentName: options.subagentName || null
                                });
                            },
                            onAskUser: async (question, options) => {
                                flushTypewriterNow();
                                commitActiveStreamingMessage();
                                showUserActionRequiredNotification();
                                return new Promise((resolve) => {
                                    let resolvedFlag = false;
                                    const askId = 'ask-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
                                    const entry = {
                                        id: askId,
                                        question,
                                        options,
                                        resolve: (val) => {
                                            if (resolvedFlag) return;
                                            resolvedFlag = true;
                                            // Drop this entry from the FCFS queue. Only if it was the head
                                            // do we hand the UI over to the next waiting subagent.
                                            const wasHead = askQueueRef.current[0]?.id === askId;
                                            askQueueRef.current = askQueueRef.current.filter(e => e.id !== askId);
                                            if (wasHead) advanceAskQueue();
                                            setMessages(prev => {
                                                const hasAskRecord = prev.some(m => m.isAskRecord && m.askId === askId);
                                                if (hasAskRecord) return prev;
                                                const newMsgs = [
                                                    ...prev,
                                                    {
                                                        id: askId,
                                                        role: 'system',
                                                        text: `💬 **Ask User**\nQuestion: ${question}\nSelection: ${val}`,
                                                        isAskRecord: true,
                                                        askId
                                                    }
                                                ];
                                                setCompletedIndex(newMsgs.length);
                                                return newMsgs;
                                            });
                                            resolve(val);
                                        }
                                    };
                                    // Enqueue in FCFS order. Only the head is shown; others stay parked.
                                    askQueueRef.current = [...askQueueRef.current, entry];
                                    if (askQueueRef.current.length === 1) {
                                        setPendingAsk(entry);
                                        setActiveView('ask');
                                    }
                                });
                            },
                            onUsage: (usage) => {
                                const total = usage.totalTokenCount || 0;
                                const cached = usage.cachedContentTokenCount || 0;
                                const candidates = usage.candidatesTokenCount || 0;
                                // Input tokens derived by subtraction (providers send total + candidates reliably)
                                const input = Math.max(0, total - candidates);
                                setSessionStats({ tokens: total });
                                setSessionTotalTokens(prev => prev + total);
                                if (input > 0) {
                                    setSessionTotalPromptTokens(prev => prev + input);
                                }
                                if (cached > 0) {
                                    setSessionTotalCachedTokens(prev => prev + cached);
                                }
                                if (candidates > 0) {
                                    setSessionTotalCandidateTokens(prev => prev + candidates);
                                }
                                if (input > 0 || cached > 0) {
                                    recentTurnsCacheRef.current.push({ input, cached });
                                    if (recentTurnsCacheRef.current.length > 3) {
                                        recentTurnsCacheRef.current.shift();
                                    }
                                    const sumInput = recentTurnsCacheRef.current.reduce((acc, curr) => acc + curr.input, 0);
                                    const sumCached = recentTurnsCacheRef.current.reduce((acc, curr) => acc + curr.cached, 0);
                                    const latestPct = sumInput > 0 ? (sumCached / sumInput) * 100 : 0;
                                    setChatCacheTokenLatest(latestPct);
                                }
                                setSessionAgentCalls(prev => prev + 1);
                            }
                        },
                        async () => {
                            // Use the Ref directly to avoid stale closure issues with current state
                            if (queuedPromptRef.current) {
                                return queuedPromptRef.current;
                            }
                            return null;
                        },
                        versionFluxflow
                    );

                    let inThinkMode = false;
                    let currentThinkId = null;
                    let currentAgentId = null;
                    let inCodeBlock = false;
                    let inToolCall = false;
                    let thinkConsumedInTurn = false;
                    let toolCallEncounteredInTurn = false;
                    let toolCallBalance = 0;
                    let inToolCallString = null;
                    const mintTurnId = () => 'turn-' + Math.floor(Math.random() * 0xFFFFFFFF).toString(16).padStart(8, '0') + Math.floor(Math.random() * 0xFFFFFFFF).toString(16).padStart(8, '0');
                    let currentTurnId = mintTurnId();
                    const signalRegex = /\[?\s*turn\s*:\s*.*?\s*\]?/gi;
                    // const signalRegex = /\[?_DISABLED_SIGNAL_REGEX_\]?/gi;

                    // fs.writeFileSync("DEBUG.txt", '');
                    for await (const packet of stream) {
                        // fs.appendFileSync("DEBUG.txt", `${JSON.stringify(packet)}\n\n`);
                        // await new Promise(resolve => setTimeout(resolve, 3));

                        if (packet.type === 'text') {
                            setLastChunkTime(Date.now());
                        }

                        if (isFirstPacket && packet.type === 'text') {
                            apiStart = Date.now();
                            isFirstPacket = false;
                            if (systemSettings.progressiveRendering) {
                                startTypewriter();
                            }
                        }
                        if (packet.type === 'status') {
                            if (packet.content && (packet.content.includes('Steering Hint Injected') || packet.content.includes('Question Forwarded'))) {
                                const hintText = queuedPromptRef.current;
                                if (hintText) {
                                    setMessages(prev => {
                                        setCompletedIndex(prev.length + 1);
                                        const isBtw = hintText.startsWith('/btw');
                                        const cleanText = isBtw ? hintText.replace(/^\/btw\s*/, '') : hintText;
                                        const prefix = isBtw ? '<question>' : '<steer>';
                                        const suffix = isBtw ? '</question>' : '</steer>';
                                        return [...prev, {
                                            id: 'hint-' + Date.now(),
                                            role: 'user',
                                            text: `${prefix} ${cleanText} ${suffix}`,
                                            color: systemSettings.theme ? getThemeColors(systemSettings.theme).primary : colors.primary,
                                            isSteeringHint: true,
                                            hintType: isBtw ? 'QUESTION' : 'STEERING HINT',
                                            hintContent: cleanText
                                        }];
                                    });
                                    setQueuedPrompt(null);
                                    queuedPromptRef.current = null;
                                }
                            }

                            if (!packet.content?.includes('[start]')) {
                                setStatusText(packet.content);
                            }

                            if (packet.content?.includes('[start]')) {
                                clearInterval(interval_for_timer);
                                setActiveTime(0);
                                interval_for_timer = setInterval(() => {
                                    setActiveTime(prev => prev + 1);
                                }, 1000);
                            } else if (packet.content?.includes('[end]')) {
                                setActiveTime(0);
                                clearInterval(interval_for_timer);
                            }

                            if (isBridgeConnected()) {
                                sendStatus(packet.content);
                            }
                            if (packet.content === 'Request Cancelled') {
                                // Drain queued tokens into the current message so partial response is preserved
                                flushTypewriterNow();
                                commitActiveStreamingMessage();
                                appendCancelMessage();
                            }
                            continue;
                        }
                        if (packet.type === 'status_history') {
                            setStatusText(packet.content);
                            if (isBridgeConnected()) {
                                sendStatus(packet.content);
                            }
                            setMessages(prev => [...prev, { id: 'condense-' + Date.now(), role: 'system', text: `✦ ${packet.content}\n⠀`, isMeta: true }]);
                            continue;
                        }
                        if (packet.type === 'summary_injected') {
                            setMessages(prev => prev.map(m =>
                                m.id === packet.content.id
                                    ? { ...m, fullText: packet.content.text }
                                    : m
                            ));
                            continue;
                        }
                        if (packet.type === 'spinner') {
                            setIsSpinnerActive(packet.content);
                            continue;
                        }
                        if (packet.type === 'model_update') {
                            setTempModelOverride(packet.content);
                            continue;
                        }
                        if (packet.type === 'turn_reset') {
                            // Flush any queued typewriter text before resetting
                            flushTypewriterNow();
                            commitActiveStreamingMessage();
                            // Mint a fresh turn-id for the upcoming turn
                            currentTurnId = mintTurnId();
                            // Keep the tick alive — it will resume automatically when a new message ref is set

                            currentThinkId = null;
                            currentAgentId = null;
                            inThinkMode = false;
                            inCodeBlock = false;
                            inToolCall = false;
                            toolCallEncounteredInTurn = false;
                            thinkConsumedInTurn = false;
                            setMessages(prev => {
                                const newMsgs = prev.map(m => {
                                    if (m.isStreaming) {
                                        // V8 ConsString memory flush: Sever fragmented string trees immediately mid-stream
                                        const flatText = m.text ? flattenString(m.text) : m.text;
                                        const flatFullText = m.fullText ? flattenString(m.fullText) : m.fullText;
                                        return { ...m, isStreaming: false, text: flatText, fullText: flatFullText };
                                    }
                                    return m;
                                });
                                setCompletedIndex(newMsgs.length);
                                return newMsgs;
                            });

                            clearBlocksCache();

                            if (global.gc) {
                                for (let i = 0; i < 2; i++) {
                                    global.gc();
                                    // Wait for the next tick of the event loop
                                    await new Promise(resolve => setImmediate(resolve));
                                }
                                lastGCTimeRef.current = Date.now();
                            }

                            continue;
                        }
                        if (packet.type === 'interactive_turn_finished') {
                            setIsProcessing(false);
                            setActiveTime(0);
                            clearInterval(interval_for_timer);
                            if (isBridgeConnected()) {
                                sendStatus(null);
                            }
                            hasFiredJanitor = true;

                            if (systemSettings?.agentFinishSound) {
                                (async () => {
                                    try {
                                        const h = await loadHistory();
                                        const chat = h[chatId];
                                        const chatName = getChatDisplayName(chat, String(chatId));
                                        showAgentFinishNotification(chatName);
                                    } catch {
                                        showAgentFinishNotification(String(chatId));
                                    }
                                })();
                            }

                            clearBlocksCache();

                            if (systemSettings?.autoTruncateResults) {
                                setMessages(prev => {
                                    const updatedMessages = prev.map(m => {
                                        const fullTextStr = m.fullText || m.text || '';
                                        if (!fullTextStr.startsWith('[ACTION RESULT]: ') && !fullTextStr.startsWith('[TOOL RESULT]: ')) {
                                            return m;
                                        }
                                        if (
                                            fullTextStr.startsWith('[ACTION RESULT]: Goal') ||
                                            fullTextStr.includes('[ACTION RESULT]: ...Old result truncated') ||
                                            fullTextStr.includes('[ACTION RESULT]: Background subagent') ||
                                            fullTextStr.includes('[ACTION RESULT]: Diff result ') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: USER CHOOSE') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: Skill:') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: DOCs:') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: Markdown parsed') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: Search results for [') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: AI Search results for [') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: AI Mode temporarily failed') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: Background subagent started. Task ID:') ||
                                            fullTextStr.startsWith('[ACTION RESULT]: Subagent task') ||
                                            /^\[ACTION RESULT\]: File \[.*?\] saved/s.test(fullTextStr)) {
                                            return m;
                                        }

                                        if (systemSettings?.overwriteProtection !== false) {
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
                                                    fs.ensureDirSync(backupDir);
                                                    const timeSuffix = String(Date.now()).slice(-5);
                                                    const randomHash = crypto.randomBytes(2).toString('hex');
                                                    const backupFileName = `${fileName}-diff-${timeSuffix}-${randomHash}.txt`;
                                                    const backupFilePath = path.join(backupDir, backupFileName);
                                                    fs.writeFileSync(backupFilePath, polished, 'utf8');

                                                    const displayBackupPath = `${DATA_DIR.replaceAll('\\', '/').replace(os.homedir().replaceAll('\\', '/'), '~')}/DiffBackups/${backupFileName}`;
                                                    const blocksSuffix = blocksInfo ? ` ${blocksInfo} blocks.` : '';
                                                    return {
                                                        ...m,
                                                        fullText: `[ACTION RESULT]: Diff result ${fileName} saved in '${displayBackupPath}'.${blocksSuffix}${changedCount}`
                                                    };
                                                } catch (err) {
                                                    // Fallback to default truncation if file save fails
                                                }
                                            }
                                        }

                                        return {
                                            ...m,
                                            fullText: '[ACTION RESULT]: ...Old result truncated to save tokens'
                                        };
                                    });
                                    saveChat(chatId, null, updatedMessages);
                                    setCompletedIndex(updatedMessages.length);
                                    return updatedMessages;
                                });
                            }

                            if (process.stdout.isTTY) {
                                (async () => {
                                    try {
                                        process.stdout.write('\x1b]0;FluxFlow | Idle\x07');
                                        process.stdout.write('\x1b]633;P;TerminalTitle=FluxFlow | Idle\x07');
                                        // const historyIndex = await loadHistory();
                                        // const chatData = historyIndex[chatId];
                                        // const promptTitle = (chatData?.prompt || '').replace(/\[\/?(?:STEERING HINT|QUESTION)(?::\s*\w+)?\]/gi, '').trim();
                                        // const title = promptTitle || 'FluxFlow | Idle';
                                        // process.stdout.write(`\x1b]0;${title}\x07`);
                                        // process.stdout.write(`\x1b]633;P;TerminalTitle=${title}\x07`);
                                    } catch (e) {
                                        process.stdout.write('\x1b]0;FluxFlow | Idle\x07');
                                        process.stdout.write('\x1b]633;P;TerminalTitle=FluxFlow | Idle\x07');
                                    }
                                })();
                            }
                            //     { profile: profileData, thinkingLevel, mode, janitorModel, chatId, systemSettings, sessionStats, aiProvider, apiKey },
                            //     packet.data.agentText,
                            //     packet.data.fullAgentTextRaw,
                            //     packet.data.history,
                            //     {
                            //         onMemoryUpdated: () => setMessages(prev => {
                            //             const newMsgs = [...prev];
                            //             if (newMsgs.length > 0) newMsgs[newMsgs.length - 1].memoryUpdated = true;
                            //             return newMsgs;
                            //         }),
                            //         onBackgroundIncrement: () => setSessionBackgroundCalls(prev => prev + 1)
                            //     }
                            // );

                            // if (global.gc) {
                            //     try {
                            //         for (let i = 0; i < 5; i++) {
                            //             global.gc();
                            //             // Wait for the next tick of the event loop
                            //             await new Promise(resolve => setImmediate(resolve));
                            //         }
                            //         lastGCTime = Date.now();
                            //     } catch (e) { }
                            // }

                            continue;
                        }
                        if (packet.type === 'visual_feedback') {
                            // Flush typewriter queue so queued text appears before the feedback
                            flushTypewriterNow();
                            commitActiveStreamingMessage();
                            setMessages(prev => {
                                const newMsgs = [...prev, {
                                    id: 'feedback-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9),
                                    role: 'system',
                                    text: flattenString(packet.content),
                                    isVisualFeedback: true
                                }];
                                setCompletedIndex(newMsgs.length);
                                return newMsgs;
                            });
                            continue;
                        }
                        if (packet.type === 'exec_start') {
                            flushTypewriterNow();
                            commitActiveStreamingMessage();
                            continue; // Yield consumed just to trigger React render loop
                        }
                        if (packet.type === 'liveTokens') {
                            setSessionStats({ tokens: packet.content });
                            continue;
                        }
                        if (packet.type === 'usage') {
                            const total = packet.content.totalTokenCount || 0;
                            const cached = packet.content.cachedContentTokenCount || 0;
                            const candidates = packet.content.candidatesTokenCount || 0;
                            // Input tokens derived by subtraction (providers send total + candidates reliably)
                            const input = Math.max(0, total - candidates);
                            setSessionStats({ tokens: total });
                            setSessionTotalTokens(prev => prev + total);
                            if (input > 0) {
                                setSessionTotalPromptTokens(prev => prev + input);
                            }
                            if (cached > 0) {
                                setSessionTotalCachedTokens(prev => prev + cached);
                            }
                            if (candidates > 0) {
                                setSessionTotalCandidateTokens(prev => prev + candidates);
                            }
                            if (input > 0 || cached > 0) {
                                recentTurnsCacheRef.current.push({ input, cached });
                                if (recentTurnsCacheRef.current.length > 3) {
                                    recentTurnsCacheRef.current.shift();
                                }
                                const sumInput = recentTurnsCacheRef.current.reduce((acc, curr) => acc + curr.input, 0);
                                const sumCached = recentTurnsCacheRef.current.reduce((acc, curr) => acc + curr.cached, 0);
                                const latestPct = sumInput > 0 ? (sumCached / sumInput) * 100 : 0;
                                setChatCacheTokenLatest(latestPct);
                            }
                            setSessionAgentCalls(prev => prev + 1);
                            continue;
                        }
                        if (packet.type === 'tool_time') {
                            setSessionToolTime(prev => prev + packet.content);
                            continue;
                        }
                        if (packet.type === 'tool_result') {
                            commitActiveStreamingMessage();
                            currentThinkId = null;
                            currentAgentId = null;
                            inThinkMode = false;
                            inCodeBlock = false;
                            inToolCall = false;
                            toolCallEncounteredInTurn = false;
                            thinkConsumedInTurn = false;
                            toolCallBalance = 0;
                            inToolCallString = null;
                            setMessages(prev => {
                                const newMsgs = [...prev, {
                                    id: 'tool-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
                                    role: 'system',
                                    text: flattenString(packet.content),
                                    fullText: flattenString(packet.aiContent), // Preserve raw data for next turn
                                    binaryPart: packet.binaryPart, // v1.5.0 Multimodal Support
                                    toolName: packet.toolName,
                                    turnId: currentTurnId
                                }];
                                setCompletedIndex(newMsgs.length);
                                return newMsgs;
                            });

                            if (activeStreamingMsgRef.current) {
                                currentAgentId = activeStreamingMsgRef.current.id;
                                inToolCall = true;
                            }

                            continue;
                        }

                        let chunkText = packet.content;
                        if (packet.type === 'text' && chunkText.includes('Request Cancelled')) {
                            if (global.gc) {
                                for (let i = 0; i < 3; i++) {
                                    global.gc();
                                    // Wait for the next tick of the event loop
                                    await new Promise(resolve => setImmediate(resolve));
                                }
                                lastGCTimeRef.current = Date.now();
                            }
                            continue;
                        }
                        const chunkLower = chunkText.toLowerCase();

                        // [CONTEXT TRACKING] Update state based on chunk content
                        if (chunkText.includes('```')) inCodeBlock = !inCodeBlock;

                        if (chunkLower.includes('tool:') || chunkLower.includes('action:')) {
                            inToolCall = true;
                            // [HARDENING] Reset balance and look for outer bracket in context
                            toolCallBalance = 0;
                            inToolCallString = null;
                            if (chunkText.includes('[tool:') || chunkText.includes('[action:') || chunkText.includes('<tool:') || chunkText.includes('<action:')) toolCallBalance = 0; // The '[' or '<' will be counted in the loop
                        }

                        if (inToolCall) {
                            for (let j = 0; j < chunkText.length; j++) {
                                const char = chunkText[j];
                                if (!inToolCallString && (char === "'" || char === '"' || char === '`')) {
                                    inToolCallString = char;
                                } else if (inToolCallString && char === inToolCallString && chunkText[j - 1] !== '\\') {
                                    inToolCallString = null;
                                }

                                if (!inToolCallString) {
                                    if (char === '(' || char === '[' || char === '<') toolCallBalance++;
                                    else if (char === ')' || char === ']' || char === '>') toolCallBalance--;
                                }
                            }
                            if (toolCallBalance <= 0 && !inToolCallString) {
                                inToolCall = false;
                            }
                        }

                        // 1. Detect transition to THINK mode (Strictly at the START of response for this turn)
                        const RE_STREAM_THINK_OPEN = /^\s*(?:<thoughts[^>]*>|<\|channel>thought|\[thoughts\])/i;

                        const isInsideBacktick = (str, idx, matchLen = 1) => {
                            const prevChar = idx > 0 ? str[idx - 1] : '';
                            const nextChar = (idx + matchLen < str.length) ? str[idx + matchLen] : '';
                            return prevChar === '`' && nextChar === '`';
                        };

                        const findGenuineThinkClose = (str) => {
                            const regex = /(?:<\/thoughts>|<channel\|>|\[\/thoughts\])/gi;
                            let match;
                            while ((match = regex.exec(str)) !== null) {
                                if (isInsideBacktick(str, match.index, match[0].length)) continue;
                                return { index: match.index, length: match[0].length };
                            }
                            return { index: -1, length: 0 };
                        };

                        const curAgentText = (activeStreamingMsgRef.current?.role === 'agent') ? (activeStreamingMsgRef.current.text || '') : '';
                        const isStartOfTurn = !thinkConsumedInTurn && curAgentText.trim().length === 0;

                        if (!inThinkMode && isStartOfTurn && (RE_STREAM_THINK_OPEN.test(chunkText) || RE_STREAM_THINK_OPEN.test(curAgentText + chunkText))) {
                            const textToMatch = RE_STREAM_THINK_OPEN.test(chunkText) ? chunkText : (curAgentText + chunkText);
                            const match = textToMatch.match(RE_STREAM_THINK_OPEN);
                            const tagIndex = match.index;
                            const tagLen = match[0].length;
                            const afterText = textToMatch.substring(tagIndex + tagLen);

                            flushTypewriterNow();
                            activeStreamingMsgRef.current = null;

                            inThinkMode = true;
                            thinkConsumedInTurn = true;
                            currentThinkId = 'think-' + Date.now();
                            activeStreamingMsgRef.current = { id: currentThinkId, role: 'think', text: '', isStreaming: true, startTime: Date.now() };

                            // Check if this chunk also contains the genuine closing tag
                            const closeRes = findGenuineThinkClose(afterText);
                            if (closeRes.index !== -1) {
                                const rawThinkContent = afterText.substring(0, closeRes.index);
                                const thinkContent = rawThinkContent.replace(/^\r?\n+/, '').replace(/\r?\n+$/, '');
                                const agentContent = afterText.substring(closeRes.index + closeRes.length);

                                activeStreamingMsgRef.current.text = flattenString(thinkContent);
                                const startTime = activeStreamingMsgRef.current.startTime || Date.now();
                                activeStreamingMsgRef.current.duration = Date.now() - startTime;
                                commitActiveStreamingMessage();

                                inThinkMode = false;
                                currentAgentId = 'agent-' + Date.now();
                                activeStreamingMsgRef.current = { id: currentAgentId, role: 'agent', text: '', isStreaming: true, turnId: currentTurnId };
                                if (agentContent) {
                                    appendStreamText(agentContent);
                                }
                            } else {
                                let thinkStartText = afterText.replace(/^\r?\n+/, '');
                                if (thinkStartText) {
                                    appendStreamText(thinkStartText);
                                }
                            }
                            continue;
                        }

                        // If response did not start with think tags and we have non-whitespace content, think mode is permanently disabled for this turn
                        if (!inThinkMode && !thinkConsumedInTurn && chunkText.trim().length > 0) {
                            thinkConsumedInTurn = true;
                        }

                        // 2. Append to target role with Genuine Closing and Leak Protection
                        if (inThinkMode && activeStreamingMsgRef.current?.role === 'think') {
                            flushTypewriterNow();
                            const currentThinkText = activeStreamingMsgRef.current.text || '';
                            const newText = currentThinkText + chunkText;
                            const closeRes = findGenuineThinkClose(newText);
                            if (closeRes.index !== -1) {
                                const thinkPart = newText.substring(0, closeRes.index);
                                const agentPart = newText.substring(closeRes.index + closeRes.length);

                                activeStreamingMsgRef.current.text = flattenString(thinkPart);
                                const startTime = activeStreamingMsgRef.current.startTime || Date.now();
                                activeStreamingMsgRef.current.duration = Date.now() - startTime;

                                commitActiveStreamingMessage();

                                inThinkMode = false;
                                currentAgentId = 'agent-' + Date.now();
                                activeStreamingMsgRef.current = { id: currentAgentId, role: 'agent', text: '', isStreaming: true, turnId: currentTurnId };
                                if (agentPart) {
                                    appendStreamText(agentPart);
                                }
                            } else {
                                appendStreamText(chunkText);
                            }
                            continue;
                        } else if (!inThinkMode) {
                            // [SIGNAL MONITOR] Mark turn state if tool call encountered
                            const chunkLower = chunkText.toLowerCase();
                            if (!toolCallEncounteredInTurn && (chunkLower.includes('tool:') || chunkLower.includes('action:'))) {
                                toolCallEncounteredInTurn = true;
                            }

                            if (!activeStreamingMsgRef.current || activeStreamingMsgRef.current.role !== 'agent') {
                                currentAgentId = 'agent-' + Date.now();
                                // Set initial text directly (first chunk should always appear instantly)
                                activeStreamingMsgRef.current = { id: currentAgentId, role: 'agent', text: flattenString(chunkText), isStreaming: true, turnId: currentTurnId };
                                forceRender();
                            } else {
                                // Queue subsequent chunks (instant when OFF, progressive when ON)
                                appendStreamText(chunkText);
                            }
                        }
                    }
                    const apiEnd = Date.now();
                    setSessionApiTime(prev => prev + (apiEnd - apiStart));
                } catch (err) {
                    setMessages(prev => {
                        setCompletedIndex(prev.length + 1);
                        return [...prev, { id: 'error-' + Date.now(), role: 'system', text: `❌ ERROR: ${err.message}` }];
                    });
                } finally {
                    // Inject workedDuration BEFORE commit so it's parsed from the very first render
                    const totalDuration = Date.now() - apiStart;
                    if (activeStreamingMsgRef.current) {
                        activeStreamingMsgRef.current.workedDuration = totalDuration;
                    }

                    // Let typewriter finish naturally — no rush, nothing else needs to render
                    if (typewriterTickRef.current) {
                        await awaitTypewriter();
                        clearInterval(typewriterTickRef.current);
                        typewriterTickRef.current = null;
                    }

                    setIsProcessing(false);
                    // [IDLE SUBAGENT WAKE] If a subagent finished during the final stretch of
                    // this turn (after the last consumePendingNudges pass), wake the agent.
                    // setTimeout lets React settle isProcessing=false first so the wake prompt
                    // is not misrouted into the steering-hint queue by a stale closure.
                    if (getPendingNudgeCount() > 0) {
                        setTimeout(() => { triggerIdleWake('turn finished'); }, 100);
                    }
                    setStatusText(null);
                    setActiveTime(0);
                    clearInterval(interval_for_timer);

                    commitActiveStreamingMessage();

                    if (didSignalTerminationRef.current) {
                        appendCancelMessage();
                    }

                    clearBlocksCache();

                    // Add this aggressive double-GC cleanup specifically for end-of-stream
                    if (global.gc) {
                        try {
                            for (let i = 0; i < 3; i++) {
                                global.gc();
                                // Wait for the next tick of the event loop
                                await new Promise(resolve => setImmediate(resolve));
                            }
                            lastGCTimeRef.current = Date.now();
                        } catch (e) { }
                    }

                    if (!hasFiredJanitor) {
                        if (process.stdout.isTTY) {
                            process.stdout.write('\x1b]0;FluxFlow | Idle\x07');
                            process.stdout.write('\x1b]633;P;TerminalTitle=FluxFlow | Idle\x07');
                        }
                    }

                    // If a prompt was queued but the agent finished, show resolution modal
                    if (queuedPromptRef.current) {
                        setResolutionData(queuedPromptRef.current);
                        setQueuedPrompt(null);
                        const hintToResolve = queuedPromptRef.current;
                        queuedPromptRef.current = null;

                        // [SYNC] Mark as "BUFFERED" (waiting for resolution)
                        setMessages(prev => {
                            const newMsgs = [...prev];
                            const hintMsg = newMsgs.reverse().find(m => m.text?.includes('[STEERING HINT: QUEUED]') || m.text?.includes('[QUESTION: QUEUED]'));
                            if (hintMsg) {
                                if (hintMsg.text.includes('[STEERING HINT: QUEUED]')) {
                                    hintMsg.text = hintMsg.text.replace('[STEERING HINT: QUEUED]', '[STEERING HINT: FINISHED_TURN]');
                                } else if (hintMsg.text.includes('[QUESTION: QUEUED]')) {
                                    hintMsg.text = hintMsg.text.replace('[QUESTION: QUEUED]', '[QUESTION: FINISHED_TURN]');
                                }
                            }
                            return newMsgs.reverse();
                        });

                        setActiveView('resolution');
                    }

                    setMessages(prev => {
                        const totalDuration = Date.now() - apiStart;
                        let foundLastAgent = false;

                        const newMsgs = [...prev].reverse().map(m => {
                            let updated = m.isStreaming ? { ...m, isStreaming: false } : m;

                            // Flatten final strings to free V8 ConsString memory permanently
                            if (updated.text) {
                                updated.text = (' ' + updated.text).slice(1);
                            }

                            if (!foundLastAgent && updated.role === 'agent') {
                                foundLastAgent = true;
                                updated = { ...updated, workedDuration: totalDuration };
                            }
                            return updated;
                        }).reverse();

                        // Fallback safety: If no agent message was created during turn but a think message has content,
                        // ensure an agent message exists with the response content so saveChat preserves it across turns.
                        const hasAgentMsg = newMsgs.some(m => m.role === 'agent' && m.text?.trim().length > 0);
                        if (!hasAgentMsg) {
                            const lastThinkMsg = [...newMsgs].reverse().find(m => m.role === 'think' && m.text?.trim().length > 0);
                            if (lastThinkMsg) {
                                newMsgs.push({
                                    id: 'agent-fallback-' + Date.now(),
                                    role: 'agent',
                                    text: lastThinkMsg.text,
                                    isStreaming: false,
                                    workedDuration: totalDuration
                                });
                            }
                        }

                        const historyToSave = newMsgs.filter(m => !String(m.id).startsWith('welcome') && (!m.isMeta || (m.text && m.text.includes('Request Cancelled'))));
                        // Pass null as name to preserve whatever the Janitor has set in the background
                        saveChat(chatId, null, historyToSave);
                        setCompletedIndex(newMsgs.length);
                        return newMsgs;
                    });
                }
            };

            streamChat();
        }

        setInput('');
        setIsExpanded(false);
    };

    const suggestions = useMemo(() => {
        // Skill flag autocomplete when preceded by '/skill edit '
        if (input.startsWith('/skill edit ') && !isFilePickerDismissed) {
            const parts = input.split(' ');
            const lastPart = parts[parts.length - 1];
            if (lastPart && lastPart.startsWith('--')) {
                const query = lastPart.slice(2).toLowerCase();
                const allSkills = [...(localSkills || []), ...(globalSkills || [])];
                const seen = new Set();
                const uniqueSkills = [];
                for (const s of allSkills) {
                    const normPath = (s?.filePath || '').replace(/\\/g, '/').toLowerCase();
                    const isSystemDocs = normPath.includes('/skills/fluxflow/skill.md') || normPath.includes('/skills/about-fluxflow/skill.md') || s?.name?.toLowerCase() === 'fluxflow';
                    if (s && s.name && !isSystemDocs && !seen.has(s.name.toLowerCase())) {
                        seen.add(s.name.toLowerCase());
                        uniqueSkills.push(s);
                    }
                }
                const matches = uniqueSkills.filter(s => s.name.toLowerCase().includes(query));
                return matches.map(s => ({
                    cmd: `--${s.name}`,
                    desc: s.description || 'Skill'
                }));
            }
        }

        if (input.startsWith('/') && !isFilePickerDismissed) {
            const parts = input.split(' ');
            const query = parts[parts.length - 1].toLowerCase();

            const getSuggestionMatchScore = (item, searchQuery) => {
                const q = String(searchQuery || '').toLowerCase();
                if (!q) return 0;

                const cleanValue = (value) => {
                    const cleaned = String(value || '').toLowerCase();
                    return cleaned.startsWith('/') ? cleaned.slice(1) : cleaned;
                };

                const cmd = cleanValue(item?.cmd);
                const display = cleanValue(item?.display);
                const desc = cleanValue(item?.desc);
                const keyword = cleanValue(item?.keyword);

                if (cmd.startsWith(q)) return 0;
                if (cmd.includes(q)) return 1;
                if (display.startsWith(q)) return 2;
                if (display.includes(q)) return 3;
                if (desc.startsWith(q)) return 4;
                if (keyword.split(/\s+/).filter(Boolean).some(word => cleanValue(word).startsWith(q))) return 5;
                if (desc.includes(q)) return 6;
                return null;
            };

            const sortByMatchPriority = (items, searchQuery) => items
                .map((item, index) => ({ item, index, score: getSuggestionMatchScore(item, searchQuery) }))
                .filter(entry => entry.score !== null)
                .sort((a, b) => a.score - b.score || a.index - b.index)
                .map(entry => entry.item);

            // Level 1: Main Commands
            if (parts.length === 1) {
                const cleanQuery = query.startsWith('/') ? query.slice(1) : query;
                return sortByMatchPriority(COMMANDS, cleanQuery);
            }

            // Deep Nested Commands Autocomplete Engine
            let currentList = COMMANDS;
            for (let i = 0; i < parts.length - 1; i++) {
                const part = parts[i].toLowerCase();
                const found = currentList.find(c => c.cmd.toLowerCase() === part);
                if (found && found.subs) {
                    currentList = found.subs;
                } else {
                    return [];
                }
            }

            return sortByMatchPriority(currentList, query);
        }
        // File Autocomplete Support
        const parts = input.split(' ');
        const lastPart = parts[parts.length - 1];

        // Alias ($word) Autocomplete — mirrors '/' and '@' behavior
        // Suppressed while defining an alias: previous token is 'alias' or '/alias' (add)
        const prevPart = parts[parts.length - 2]?.toLowerCase() || '';
        const isAliasDef = /^(alias|\/alias(\s+add)?)$/.test(prevPart);
        if (lastPart && lastPart.startsWith('$') && !lastPart.startsWith('\\$') && !isAliasDef && !isFilePickerDismissed) {
            const query = lastPart.slice(1).toLowerCase();
            const matches = listAliases().filter(([n, v]) => n.toLowerCase().includes(query));
            return matches.map(([n, v]) => ({
                cmd: '$' + n,
                desc: v
            }));
        }

        // Also trigger on escaped @ (\@) while keeping the escape character preserved
        const isEscapedAt = lastPart && lastPart.startsWith('\\@');
        const isPlainAt = lastPart && lastPart.startsWith('@');
        if ((isPlainAt || isEscapedAt) && !isFilePickerDismissed) {
            const hashIndex = lastPart.indexOf('#');
            const hasHash = hashIndex !== -1;
            // Determine prefix length: 2 for escaped (\@), 1 for plain (@)
            const prefixLen = isEscapedAt ? 2 : 1;
            const query = hasHash ? lastPart.substring(prefixLen, hashIndex).toLowerCase() : lastPart.slice(prefixLen).toLowerCase();
            const suffix = hasHash ? lastPart.substring(hashIndex) : '';
            const projectFiles = getProjectFiles(process.cwd());

            const matches = projectFiles.filter(f => f.name.toLowerCase().includes(query));
            return matches.map(f => {
                const relPath = f.relativePath.replace(/\\/g, '/');
                const formattedPath = relPath.startsWith('.') ? relPath : './' + relPath;
                return {
                    cmd: (isEscapedAt ? '\\@' : '@') + '[' + formattedPath + suffix + ']',
                    desc: f.relativePath
                };
            });
        }

        return [];
    }, [input, isFilePickerDismissed]);

    // Reset selected index when input changes to avoid OOB, skipping dividers
    useEffect(() => {
        let startIdx = 0;
        while (startIdx < suggestions.length) {
            const sug = suggestions[startIdx];
            const cmdName = sug?.cmd || sug || '';
            if (typeof cmdName === 'string' && cmdName.trimStart().startsWith('---')) {
                startIdx++;
            } else {
                break;
            }
        }
        setSelectedIndex(startIdx < suggestions.length ? startIdx : 0);
    }, [suggestions]);

    // Slide-down animation for suggestion box 🎞️
    const [suggestionVisibleCount, setSuggestionVisibleCount] = useState(0);
    const prevSuggestionsLenRef = useRef(0);
    useEffect(() => {
        const wasOpen = prevSuggestionsLenRef.current > 0;
        const isOpen = suggestions.length > 0;
        prevSuggestionsLenRef.current = suggestions.length;

        if (!isOpen) {
            setSuggestionVisibleCount(0);
            return;
        }

        // On fresh open (was closed), animate from 1 row down
        if (!wasOpen) {
            setSuggestionVisibleCount(1);
            return;
        }

        // Already open — jump straight to full count
        setSuggestionVisibleCount(suggestions.length);
    }, [suggestions]);

    useEffect(() => {
        if (suggestionVisibleCount > 0 && suggestionVisibleCount < suggestions.length) {
            const t = setTimeout(() => {
                setSuggestionVisibleCount(prev => Math.min(prev + 1, suggestions.length));
            }, 1);
            return () => clearTimeout(t);
        }
    }, [suggestionVisibleCount, suggestions.length]);

    // Effect: initialize pbsSelected when entering providerBudgetSelect, pre-checking already-configured providers
    useEffect(() => {
        if (activeView !== 'providerBudgetSelect') return;
        const PBS_PROVIDERS = ['Google', 'DeepSeek', 'Mistral', 'NVIDIA', 'OpenRouter', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside', 'ExpLabs', 'TokenHarbor', 'Infron', 'Numes', 'APInex', 'xKiro', 'CoArena'];
        const existingBudgets = quotas.providerBudgets || {};
        const initialSelected = PBS_PROVIDERS.reduce((acc, p) => {
            acc[p] = !!(existingBudgets[p] && (existingBudgets[p].agentLimit || existingBudgets[p].tokenLimit || existingBudgets[p].monthlyTokenLimit || existingBudgets[p].dailyCostLimit || existingBudgets[p].monthlyCostLimit));
            return acc;
        }, {});
        setPbsSelected(initialSelected);
        setPbsCursor(0);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeView]);

    // Effect: initialize pbfFormState when entering providerBudgetFlow
    useEffect(() => {
        if (activeView !== 'providerBudgetFlow') return;

        const initialForm = {};
        const existingPBs = quotas.providerBudgets || {};
        for (const prov of providerBudgetQueue) {
            const pb = existingPBs[prov] || {};
            initialForm[prov] = {
                agentLimit: getPrefilledValue(pb.agentLimit),
                tokenLimit: getPrefilledValue(pb.tokenLimit),
                monthlyTokenLimit: getPrefilledValue(pb.monthlyTokenLimit),
                dailyCostLimit: getPrefilledValue(pb.dailyCostLimit),
                monthlyCostLimit: getPrefilledValue(pb.monthlyCostLimit)
            };
        }
        setPbfFormState(initialForm);
        setPbfFieldIndex(0);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeView, providerBudgetQueue]);

    const CustomMenuItem = ({ label, isSelected }) => {
        const isCancel = label === 'Cancel' || label === 'Back' || label.toLowerCase().includes('exit') || label.toLowerCase().includes('back');
        return (
            <Box
                marginTop={isCancel ? 1 : 0}
                backgroundColor={isSelected ? "#2a2a2a" : undefined}
                paddingX={1}
                width="100%"
            >
                <Text color={isSelected ? colors.text : colors.textMuted} bold={isSelected}>
                    {isSelected ? '❯ ' : '  '}{label}
                </Text>
            </Box>
        );
    };

    const renderProgressBar = (label, current, limit, barWidth = 10, paddingLeft = 2, labelWidth = 9) => {
        const isInfinite = shouldClearValue(limit);
        const actualPercent = (!isInfinite && limit > 0) ? Math.min(100, (current / limit) * 100) : 0;
        const percent = Math.round(actualPercent);
        const filledCount = Math.round((percent / 100) * barWidth);
        const barStr = '█'.repeat(filledCount) + '░'.repeat(Math.max(0, barWidth - filledCount));

        let barColor = colors.success || 'green';
        if (percent >= 40 && percent <= 80) {
            barColor = colors.warning || 'yellow';
        } else if (percent > 80) {
            barColor = colors.danger || 'red';
        }

        const isCost = label.toLowerCase().includes('cost') || label.toLowerCase().includes('spend');
        const isTokens = !isCost && (label.toLowerCase().includes('token') || label.toLowerCase().includes('daily') || label.toLowerCase().includes('monthly'));
        const displayLimit = isInfinite ? '∞' : (isCost ? `$${Number(limit).toFixed(2)}` : (isTokens ? formatTokens(limit) : limit));
        const curNum = Number(current) || 0;
        const displayCurrent = isCost ? `$${curNum.toFixed(curNum < 0.01 && curNum > 0 ? 4 : 2)}` : (isTokens ? formatTokens(current) : current);

        let displayPercent;
        if (isInfinite || actualPercent === 0) {
            displayPercent = '0%';
        } else if (actualPercent > 0 && actualPercent < 1) {
            displayPercent = '<1%';
        } else {
            displayPercent = `${percent}%`;
        }

        return (
            <Box flexDirection="row" paddingLeft={paddingLeft} key={label}>
                <Box width={labelWidth}>
                    <Text color={colors.textMuted}>{label}: </Text>
                </Box>
                <Text color={barColor}>{barStr}</Text>
                <Text color={colors.textMuted}> {displayPercent} ({displayCurrent}/{displayLimit})</Text>
            </Box>
        );
    };

    const renderActiveView = () => {
        switch (activeView) {
            case 'settings':
                return (
                    <SettingsMenu
                        systemSettings={systemSettings}
                        setSystemSettings={setSystemSettings}
                        apiTier={apiTier}
                        setActiveView={setActiveView}
                        setInputConfig={setInputConfig}
                        saveSettings={saveSettings}
                        quotas={quotas}
                        setMessages={setMessages}
                        aiProvider={aiProvider}
                        autoCompletion={autoCompletion}
                        setAutoCompletion={setAutoCompletion}
                        profileData={profileData}
                        setProfileData={setProfileData}
                        setProviderReturnView={setProviderReturnView}
                        setApiKey={setApiKey}
                        initAI={initAI}
                    />
                );

            case 'theme':
                return (
                    <SettingsMenu
                        systemSettings={systemSettings}
                        setSystemSettings={setSystemSettings}
                        apiTier={apiTier}
                        setActiveView={setActiveView}
                        setInputConfig={setInputConfig}
                        saveSettings={saveSettings}
                        quotas={quotas}
                        setMessages={setMessages}
                        aiProvider={aiProvider}
                        autoCompletion={autoCompletion}
                        setAutoCompletion={setAutoCompletion}
                        profileData={profileData}
                        setProfileData={setProfileData}
                        initialSelectingTheme={true}
                        onCloseTheme={() => setActiveView('chat')}
                        setProviderReturnView={setProviderReturnView}
                        setApiKey={setApiKey}
                        initAI={initAI}
                    />
                );

            case 'selectProvider':
                return (
                    <CommandMenu
                        title="SELECT AI PROVIDER"
                        searchable={true}
                        items={[
                            { label: 'Google', value: 'Google' },
                            { label: 'Nvidia', value: 'NVIDIA' },
                            { label: 'DeepSeek', value: 'DeepSeek' },
                            // { label: 'InferX', value: 'InferX' }, Gone
                            { label: 'SenseNova', value: 'SenseNova' },
                            // { label: 'Poolside', value: 'Poolside' },  Gone
                            { label: 'Experiential Labs', value: 'ExpLabs' },
                            { label: 'Token Harbor', value: 'TokenHarbor' },
                            { label: 'Infron', value: 'Infron' },
                            { label: 'Numes', value: 'Numes' },
                            { label: 'APInex', value: 'APInex' },
                            { label: 'xKiro', value: 'xKiro' },
                            { label: 'CoArena', value: 'CoArena' },
                            { label: 'Ollama', value: 'Ollama' },
                            ...(process.env.ENABLE_9ROUTER === 'true' || process.env.ENABLE_9ROUTER === true ? [{ label: '9router        [Local Proxy]', value: '9router' }] : []),
                            { label: 'AIHubMix       [Experimental]', value: 'AIHubMix' },
                            { label: 'Mistral        [Experimental]', value: 'Mistral' },
                            { label: 'OpenRouter     [Experimental]', value: 'OpenRouter' },
                            { label: 'Custom         [OpenAI Chat Completion]', value: 'c_openai' },
                            { label: 'Back', value: providerReturnView }
                        ]}
                        theme={systemSettings.theme}
                        onSelect={async (item) => {
                            if (item.value === providerReturnView || item.value === 'settings' || item.value === 'Back') {
                                setActiveView(providerReturnView);
                                return;
                            }

                            const selectedProvider = item.value;
                            const key = await getProviderAPIKey(selectedProvider);

                            let warningMsg = '';
                            if (selectedProvider === '9router') {
                                const check = await check9RouterReachable();
                                if (!check.ok) {
                                    warningMsg = `\n\n\x1b[33m✦ WARNING: 9router does not appear to be running on ${check.url}.\x1b[39m\n⠀⠀\x1b[2m└─\x1b[22m To start 9router: \x1b[36mnpx 9router\x1b[39m or \x1b[36mnpm i -g 9router && 9router\x1b[39m\n⠀`;
                                }
                            }

                            if (selectedProvider === 'c_openai') {
                                if (!systemSettings.customOpenAIBaseUrl) {
                                    setInputConfig({
                                        label: "Enter Custom OpenAI Base URL (.../v1):",
                                        key: 'customOpenAIBaseUrl',
                                        value: '',
                                        returnView: providerReturnView
                                    });
                                    setActiveView('input');
                                    return;
                                }

                                const effectiveKey = key || '';
                                try { clearAllTempKeys(); } catch (e) { }
                                setAiProvider(selectedProvider);
                                setApiKey(effectiveKey);
                                initAI(effectiveKey, { aiProvider: selectedProvider, onIDEApproval: resetPendingApproval });
                                const targetTier = (quotas.providerTiers || {})[selectedProvider] || 'Free';
                                const defaultModel = getDefaultModel(selectedProvider, targetTier) || '';
                                setActiveModel(defaultModel);
                                setApiTier(targetTier);
                                setSystemSettings(s => ({ ...s, memory: false }));
                                saveSettings({ aiProvider: selectedProvider, activeModel: defaultModel, apiTier: targetTier, quotas, systemSettings: { ...systemSettings, memory: false } });
                                setMessages(prev => [
                                    ...prev,
                                    {
                                        role: 'system',
                                        text: `✦ Switched to Custom (OpenAI)!${defaultModel ? `\n⠀⠀\x1b[2m└─\x1b[22m Model: ${defaultModel}.` : ''}${formatModelPricingText(selectedProvider, defaultModel)}\n⠀⠀\x1b[2m└─\x1b[22m Endpoint: ${systemSettings.customOpenAIBaseUrl}${systemSettings.memory ? `\n⠀⠀\x1b[2m└─\x1b[22m Memory is not available with Custom (OpenAI).` : ''}\n⠀`,
                                        isMeta: true
                                    }
                                ]);
                                setActiveView(providerReturnView);
                                return;
                            }

                            if (key) {
                                try { clearAllTempKeys(); } catch (e) { }
                                setAiProvider(selectedProvider);
                                setApiKey(key);
                                initAI(key, { aiProvider: selectedProvider, onIDEApproval: resetPendingApproval });
                                const targetTier = (quotas.providerTiers || {})[selectedProvider] || 'Free';
                                const defaultModel = getDefaultModel(selectedProvider, targetTier);
                                setActiveModel(defaultModel);
                                setApiTier(targetTier);
                                if ((selectedProvider === 'NVIDIA' && process.env.NVIDIA_BASE_URL) || selectedProvider === 'Ollama' || selectedProvider === 'InferX' || selectedProvider === 'SenseNova' || selectedProvider === 'Poolside' || selectedProvider === '9router' || selectedProvider === 'ExpLabs' || selectedProvider === 'TokenHarbor' || selectedProvider === 'Infron' || selectedProvider === 'Numes' || selectedProvider === 'APInex' || selectedProvider === 'xKiro' || selectedProvider === 'CoArena' || selectedProvider === 'c_openai') {
                                    setSystemSettings(s => ({ ...s, memory: false }));
                                    saveSettings({ aiProvider: selectedProvider, activeModel: defaultModel, apiTier: targetTier, quotas, systemSettings: { ...systemSettings, memory: false } });
                                } else {
                                    saveSettings({ aiProvider: selectedProvider, activeModel: defaultModel, apiTier: targetTier, quotas });
                                }
                                const displayProvName = selectedProvider === 'c_openai' ? 'Custom (OpenAI)' : selectedProvider;
                                setMessages(prev => [
                                    ...prev,
                                    {
                                        role: 'system',
                                        text: `✦ Switched to ${displayProvName} (cached)!${defaultModel ? `\n⠀⠀\x1b[2m└─\x1b[22m Model: ${defaultModel}.` : ''}${formatModelPricingText(selectedProvider, defaultModel)}${(selectedProvider === 'Ollama' || selectedProvider === 'InferX' || selectedProvider === 'SenseNova' || selectedProvider === 'AIHubMix' || selectedProvider === 'Poolside' || selectedProvider === '9router' || selectedProvider === 'ExpLabs' || selectedProvider === 'TokenHarbor' || selectedProvider === 'Infron' || selectedProvider === 'Numes' || selectedProvider === 'APInex' || selectedProvider === 'xKiro' || selectedProvider === 'CoArena' || selectedProvider === 'c_openai') && systemSettings.memory ? `\n⠀⠀\x1b[2m└─\x1b[22m Memory is not available with ${displayProvName}.` : ''}${selectedProvider === 'NVIDIA' && process.env.NVIDIA_BASE_URL && systemSettings.memory ? '\n⠀⠀\x1b[2m└─\x1b[22m Memory is not available with Custom Endpoints.' : ''}${warningMsg}\n⠀`,
                                        isMeta: true
                                    }
                                ]);
                                setActiveView(providerReturnView);
                            } else {
                                setInputConfig({
                                    label: `Enter ${selectedProvider === 'c_openai' ? 'Custom (OpenAI)' : selectedProvider} API Key:`,
                                    key: 'providerKey',
                                    provider: selectedProvider,
                                    value: '',
                                    returnView: providerReturnView
                                });
                                setActiveView('input');
                            }
                        }}
                        onClose={() => setActiveView(providerReturnView)}
                    />
                );

            case 'apiTier': {
                return (
                    <CommandMenu
                        title={`Show Paid models from ${aiProvider.toUpperCase()}?`}
                        subtitle="Curated model list. Can use anything if typed manually."
                        items={[
                            { label: 'No  (For Free APIs)    [Shows Free model list]', value: 'Free' },
                            { label: `Yes (For Billing APIs) [Shows Paid model list] ${apiTier === 'Paid' ? '●' : ''}`, value: 'Paid' },
                            { label: 'Back', value: 'settings' }
                        ]}
                        theme={systemSettings.theme}
                        onSelect={(item) => {
                            if (item.value === 'settings' || item.value === 'Back') {
                                setActiveView('settings');
                                return;
                            }

                            const newTier = item.value;
                            setApiTier(newTier);

                            const updatedProviderTiers = {
                                ...(quotas.providerTiers || {}),
                                [aiProvider]: newTier
                            };
                            const newQuotas = {
                                ...quotas,
                                providerTiers: updatedProviderTiers
                            };
                            setQuotas(newQuotas);
                            saveSettings({ apiTier: newTier, quotas: newQuotas });
                            setActiveView('settings');
                        }}
                    />
                );
            }

            case 'resetMode':
                return (
                    <CommandMenu
                        title="SELECT MONTHLY RESET MODE"
                        items={[
                            { label: 'Default (Rolling 30-Day Window)', value: 'Rolling' },
                            { label: 'Custom (Set reset day of month)', value: 'Custom' },
                            { label: 'Back', value: 'apiTier' }
                        ]}
                        theme={systemSettings.theme}
                        onSelect={(item) => {
                            if (item.value === 'apiTier' || item.value === 'Back') {
                                setActiveView('apiTier');
                                return;
                            }

                            const selectedMode = item.value;
                            const updatedQuotas = { ...quotas, resetMode: selectedMode };
                            setQuotas(updatedQuotas);

                            if (selectedMode === 'Custom') {
                                setInputConfig({
                                    label: "Enter monthly reset day (1-30):",
                                    key: 'quotas',
                                    subKey: 'resetDay',
                                    value: String(quotas.resetDay || 1),
                                    returnView: 'settings'
                                });
                                setActiveView('input');
                            } else {
                                saveSettings({ apiTier, quotas: updatedQuotas });
                                setActiveView('settings');
                            }
                        }}
                        onClose={() => setActiveView('apiTier')}
                    />
                );

            case 'budgetTypeSelect':
                return (
                    <CommandMenu
                        title="SELECT BUDGET TYPE"
                        items={[
                            { label: `Global Budget  (single limit for all providers) ${apiTier === 'Paid' && !quotas.providerBudgets?.['__useProvider'] ? '●' : ''}`, value: 'global' },
                            { label: `Provider Budgets  (set limits per provider individually) ${quotas.providerBudgets?.['__useProvider'] ? '●' : ''}`, value: 'provider' },
                            { label: 'Back', value: budgetReturnView }
                        ]}
                        theme={systemSettings.theme}
                        onSelect={(item) => {
                            if (item.value === budgetReturnView || item.value === 'Back') {
                                setActiveView(budgetReturnView);
                                return;
                            }

                            if (item.value === 'global') {
                                // Clear providerBudgets and reset to default global budget values before set
                                const updatedQuotas = {
                                    ...quotas,
                                    agentLimit: 99999999,
                                    tokenLimit: 99999999999999,
                                    monthlyTokenLimit: 99999999999999,
                                    providerBudgets: { __useProvider: false }
                                };
                                setQuotas(updatedQuotas);
                                const returnMode = budgetReturnView === 'settings' ? 'resetMode' : 'budgetResetMode';
                                setInputConfig({
                                    label: "Enter Agent daily budget (tokens used):",
                                    key: 'quotas',
                                    subKey: 'tokenLimit',
                                    value: getPrefilledValue(updatedQuotas.tokenLimit),
                                    returnView: budgetReturnView,
                                    next: (newQuotas) => ({
                                        label: "Enter Agent monthly budget (tokens used):",
                                        key: 'quotas',
                                        subKey: 'monthlyTokenLimit',
                                        value: getPrefilledValue(newQuotas.monthlyTokenLimit),
                                        returnView: budgetReturnView,
                                        next: (newQuotas2) => ({
                                            label: "Enter Daily Cost Limit ($ or 0 for unlimited):",
                                            key: 'quotas',
                                            subKey: 'dailyCostLimit',
                                            value: getPrefilledValue(newQuotas2.dailyCostLimit),
                                            returnView: budgetReturnView,
                                            next: (newQuotas3) => ({
                                                label: "Enter Monthly Cost Limit ($ or 0 for unlimited):",
                                                key: 'quotas',
                                                subKey: 'monthlyCostLimit',
                                                value: getPrefilledValue(newQuotas3.monthlyCostLimit),
                                                returnView: returnMode
                                            })
                                        })
                                    })
                                });
                                setActiveView('input');
                            } else if (item.value === 'provider') {
                                const updatedQuotas = {
                                    ...quotas,
                                    agentLimit: 99999999,
                                    tokenLimit: 99999999999999,
                                    monthlyTokenLimit: 99999999999999,
                                    providerBudgets: {
                                        ...(quotas.providerBudgets || {}),
                                        __useProvider: true
                                    }
                                };
                                setQuotas(updatedQuotas);
                                setActiveView('providerBudgetSelect');
                            }
                        }}
                        onClose={() => setActiveView(budgetReturnView)}
                    />
                );

            case 'providerBudgetSelect': {
                const PROVIDERS_LIST = ['Google', 'DeepSeek', 'Mistral', 'NVIDIA', 'OpenRouter', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside', 'ExpLabs', 'TokenHarbor', 'Infron', 'Numes', 'APInex', 'xKiro', 'CoArena'];
                const anySelected = PROVIDERS_LIST.some(p => pbsSelected[p]);
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} padding={0} width="100%">
                        <Box paddingX={1} marginBottom={1}>
                            <Text color={colors.text} bold>SELECT PROVIDERS TO SET LIMITS FOR</Text>
                        </Box>
                        {PROVIDERS_LIST.map((prov, i) => {
                            const isActive = i === pbsCursor;
                            const isChecked = !!pbsSelected[prov];
                            return (
                                <Box key={prov} backgroundColor={isActive ? (colors.highlightBg || "#2a2a2a") : undefined} paddingX={1} width="100%" flexDirection="row">
                                    <Text color={isActive ? colors.text : colors.textMuted} bold={isActive}>
                                        {isActive ? '❯ ' : '  '}
                                    </Text>
                                    <Text color={isChecked ? (colors.success || 'green') : colors.textMuted}>
                                        {isChecked ? '☑' : '☐'}
                                    </Text>
                                    <Text color={isActive ? colors.text : colors.textMuted} bold={isActive}>
                                        {'  '}{prov}
                                    </Text>
                                    {isChecked && (quotas.providerBudgets?.[prov]?.agentLimit || quotas.providerBudgets?.[prov]?.tokenLimit || quotas.providerBudgets?.[prov]?.monthlyTokenLimit || quotas.providerBudgets?.[prov]?.dailyCostLimit || quotas.providerBudgets?.[prov]?.monthlyCostLimit) ? (
                                        <Text color={colors.primary || "cyan"}> (budget set)</Text>
                                    ) : null}
                                </Box>
                            );
                        })}
                        <Box paddingX={1} marginTop={1} flexDirection="column">
                            <Text color={colors.textMuted} italic>↑↓ Navigate  •  Space to toggle  •  Enter to confirm  •  ESC to go back</Text>
                            {!anySelected && <Text color={colors.warning || "yellow"} italic>  Select at least one provider to continue</Text>}
                        </Box>
                    </Box>
                );
            }

            case 'providerBudgetFlow': {
                const totalRows = providerBudgetQueue.length;
                const saveButtonIndex = totalRows * 4;

                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} padding={0} width="100%">
                        <Box paddingX={1} marginBottom={0} justifyContent="space-between" flexDirection="row">
                            <Text color={colors.text} bold>PROVIDER BUDGET CONFIGURATION</Text>
                            <Text color={colors.textMuted} italic>(0 or blank = unlimited)</Text>
                        </Box>

                        <Box paddingX={1} marginTop={1} flexDirection="row">
                            <Box width={13}>
                                <Text color={colors.textMuted} bold>PROVIDER</Text>
                            </Box>
                            <Box width={20} paddingLeft={1}>
                                <Text color={colors.textMuted} bold>DAILY TOKENS</Text>
                            </Box>
                            <Box width={22} paddingLeft={1}>
                                <Text color={colors.textMuted} bold>MONTHLY TOKENS</Text>
                            </Box>
                            <Box width={18} paddingLeft={1}>
                                <Text color={colors.textMuted} bold>DAILY COST ($)</Text>
                            </Box>
                            <Box width={20} paddingLeft={1}>
                                <Text color={colors.textMuted} bold>MONTHLY COST ($)</Text>
                            </Box>
                        </Box>

                        <Box paddingX={1}>
                            <Text color={colors.borderMuted}>{'─'.repeat(93)}</Text>
                        </Box>

                        {providerBudgetQueue.map((prov, rowIndex) => {
                            const dailyTokensIdx = rowIndex * 4;
                            const monthlyTokensIdx = rowIndex * 4 + 1;
                            const dailyCostIdx = rowIndex * 4 + 2;
                            const monthlyCostIdx = rowIndex * 4 + 3;

                            const isDailyTokensFocused = pbfFieldIndex === dailyTokensIdx;
                            const isMonthlyTokensFocused = pbfFieldIndex === monthlyTokensIdx;
                            const isDailyCostFocused = pbfFieldIndex === dailyCostIdx;
                            const isMonthlyCostFocused = pbfFieldIndex === monthlyCostIdx;
                            const isRowActive = isDailyTokensFocused || isMonthlyTokensFocused || isDailyCostFocused || isMonthlyCostFocused;

                            const dailyVal = pbfFormState[prov]?.tokenLimit ?? '';
                            const monthlyVal = pbfFormState[prov]?.monthlyTokenLimit ?? '';
                            const dailyCostVal = pbfFormState[prov]?.dailyCostLimit ?? '';
                            const monthlyCostVal = pbfFormState[prov]?.monthlyCostLimit ?? '';

                            return (
                                <Box key={prov} flexDirection="row" paddingX={1} marginY={0} backgroundColor={isRowActive ? (colors.highlightBg || "#2a2a2a") : undefined}>
                                    <Box width={13} flexDirection="row">
                                        <Text color={isRowActive ? (colors.primary || "cyan") : colors.text} bold={isRowActive}>
                                            {isRowActive ? '❯ ' : '  '}{prov}
                                        </Text>
                                    </Box>

                                    {/* Daily Tokens */}
                                    <Box width={20} paddingLeft={1} flexDirection="row">
                                        {isDailyTokensFocused ? (
                                            <Box flexDirection="row">
                                                <Text color={colors.primary || "cyan"} bold>[ </Text>
                                                <TextInput
                                                    value={dailyVal}
                                                    onChange={(val) => {
                                                        setPbfFormState(prev => ({
                                                            ...prev,
                                                            [prov]: { ...(prev[prov] || {}), tokenLimit: val }
                                                        }));
                                                    }}
                                                    onSubmit={() => setPbfFieldIndex(monthlyTokensIdx)}
                                                />
                                                <Text color={colors.primary || "cyan"} bold> ]</Text>
                                            </Box>
                                        ) : (
                                            <Text color={dailyVal ? colors.text : colors.textMuted}>
                                                [ {dailyVal ? dailyVal : '0 (∞)'} ]
                                            </Text>
                                        )}
                                    </Box>

                                    {/* Monthly Tokens */}
                                    <Box width={22} paddingLeft={1} flexDirection="row">
                                        {isMonthlyTokensFocused ? (
                                            <Box flexDirection="row">
                                                <Text color={colors.primary || "cyan"} bold>[ </Text>
                                                <TextInput
                                                    value={monthlyVal}
                                                    onChange={(val) => {
                                                        setPbfFormState(prev => ({
                                                            ...prev,
                                                            [prov]: { ...(prev[prov] || {}), monthlyTokenLimit: val }
                                                        }));
                                                    }}
                                                    onSubmit={() => setPbfFieldIndex(dailyCostIdx)}
                                                />
                                                <Text color={colors.primary || "cyan"} bold> ]</Text>
                                            </Box>
                                        ) : (
                                            <Text color={monthlyVal ? colors.text : colors.textMuted}>
                                                [ {monthlyVal ? monthlyVal : '0 (∞)'} ]
                                            </Text>
                                        )}
                                    </Box>

                                    {/* Daily Cost */}
                                    <Box width={18} paddingLeft={1} flexDirection="row">
                                        {isDailyCostFocused ? (
                                            <Box flexDirection="row">
                                                <Text color={colors.primary || "cyan"} bold>[ $</Text>
                                                <TextInput
                                                    value={dailyCostVal}
                                                    onChange={(val) => {
                                                        setPbfFormState(prev => ({
                                                            ...prev,
                                                            [prov]: { ...(prev[prov] || {}), dailyCostLimit: val }
                                                        }));
                                                    }}
                                                    onSubmit={() => setPbfFieldIndex(monthlyCostIdx)}
                                                />
                                                <Text color={colors.primary || "cyan"} bold> ]</Text>
                                            </Box>
                                        ) : (
                                            <Text color={dailyCostVal ? (colors.warning || 'yellow') : colors.textMuted}>
                                                [ {dailyCostVal ? `$${dailyCostVal}` : '0 (∞)'} ]
                                            </Text>
                                        )}
                                    </Box>

                                    {/* Monthly Cost */}
                                    <Box width={20} paddingLeft={1} flexDirection="row">
                                        {isMonthlyCostFocused ? (
                                            <Box flexDirection="row">
                                                <Text color={colors.primary || "cyan"} bold>[ $</Text>
                                                <TextInput
                                                    value={monthlyCostVal}
                                                    onChange={(val) => {
                                                        setPbfFormState(prev => ({
                                                            ...prev,
                                                            [prov]: { ...(prev[prov] || {}), monthlyCostLimit: val }
                                                        }));
                                                    }}
                                                    onSubmit={() => {
                                                        if (rowIndex + 1 < totalRows) {
                                                            setPbfFieldIndex((rowIndex + 1) * 4);
                                                        } else {
                                                            setPbfFieldIndex(saveButtonIndex);
                                                        }
                                                    }}
                                                />
                                                <Text color={colors.primary || "cyan"} bold> ]</Text>
                                            </Box>
                                        ) : (
                                            <Text color={monthlyCostVal ? (colors.warning || 'yellow') : colors.textMuted}>
                                                [ {monthlyCostVal ? `$${monthlyCostVal}` : '0 (∞)'} ]
                                            </Text>
                                        )}
                                    </Box>
                                </Box>
                            );
                        })}

                        <Box paddingX={1} marginTop={1}>
                            {pbfFieldIndex === saveButtonIndex ? (
                                <Box backgroundColor={colors.highlightBg || "#2a2a2a"} paddingX={1}>
                                    <Text color={colors.success || "green"} bold>❯ [ Save & Apply Budgets ]</Text>
                                </Box>
                            ) : (
                                <Text color={colors.textMuted}>   [ Save & Apply Budgets ]</Text>
                            )}
                        </Box>

                        <Box paddingX={1} marginTop={1} flexDirection="column">
                            <Text color={colors.textMuted} italic>↑↓/←→ Navigate  •  Enter next / save  •  ESC to go back</Text>
                        </Box>
                    </Box>
                );
            }

            case 'budgetResetMode':

                return (
                    <CommandMenu
                        title="SELECT MONTHLY RESET MODE"
                        items={[
                            { label: 'Default (Rolling 30-Day Window)', value: 'Rolling' },
                            { label: 'Custom (Set reset day of month)', value: 'Custom' },
                            { label: 'Back', value: 'chat' }
                        ]}
                        theme={systemSettings.theme}
                        onSelect={(item) => {
                            if (item.value === 'chat' || item.value === 'Back') {
                                setActiveView('chat');
                                return;
                            }

                            const selectedMode = item.value;
                            const updatedQuotas = { ...quotas, resetMode: selectedMode };
                            setQuotas(updatedQuotas);

                            if (selectedMode === 'Custom') {
                                setInputConfig({
                                    label: "Enter monthly reset day (1-30):",
                                    key: 'quotas',
                                    subKey: 'resetDay',
                                    value: String(quotas.resetDay || 1),
                                    returnView: 'chat'
                                });
                                setActiveView('input');
                            } else {
                                saveSettings({ apiTier, quotas: updatedQuotas });
                                setActiveView('chat');
                            }
                        }}
                        onClose={() => setActiveView('chat')}
                    />
                );

            case 'budgetView': {
                const reqCurrent = dailyUsage?.agent || 0;
                const reqLimit = quotas.agentLimit || 99999999;
                const tokenCurrent = dailyUsage?.tokens || 0;
                const tokenLimit = quotas.tokenLimit || 99999999999999;
                const monthlyCurrent = quotas.resetMode === 'Custom' ? (customPeriodUsage?.tokens || 0) : (monthlyUsage?.tokens || 0);
                const monthlyLimit = quotas.monthlyTokenLimit || 99999999999999;
                const dailyCostCurrent = dailyUsage?.cost || 0;
                const dailyCostLimit = quotas.dailyCostLimit || 99999999999999;
                const monthlyCostCurrent = quotas.resetMode === 'Custom' ? (customPeriodUsage?.cost || 0) : (monthlyUsage?.cost || 0);
                const monthlyCostLimit = quotas.monthlyCostLimit || 99999999999999;

                const isFreeTier = apiTier !== 'Paid';
                const usingProviderBudgets = !!(quotas.providerBudgets?.__useProvider);
                const providerBudgetsMap = quotas.providerBudgets || {};
                const configuredProviders = ['Google', 'DeepSeek', 'Mistral', 'NVIDIA', 'OpenRouter', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside', 'ExpLabs', 'TokenHarbor', 'Infron', 'Numes', 'APInex', 'xKiro', 'CoArena'].filter(
                    p => providerBudgetsMap[p] && (providerBudgetsMap[p].agentLimit || providerBudgetsMap[p].tokenLimit || providerBudgetsMap[p].monthlyTokenLimit || providerBudgetsMap[p].dailyCostLimit || providerBudgetsMap[p].monthlyCostLimit)
                );
                const limitsNotSet = !usingProviderBudgets && (shouldClearValue(tokenLimit) || shouldClearValue(monthlyLimit)) && (shouldClearValue(dailyCostLimit) || shouldClearValue(monthlyCostLimit));

                let resetInfo = '';
                let resetCountdown = '';
                if (quotas.resetMode === 'Custom') {
                    const today = new Date();
                    const resetDay = quotas.resetDay || 1;
                    let resetYear = today.getFullYear();
                    let resetMonth = today.getMonth();
                    if (today.getDate() >= resetDay) {
                        resetMonth += 1;
                        if (resetMonth > 11) {
                            resetMonth = 0;
                            resetYear += 1;
                        }
                    }
                    const targetResetDate = new Date(resetYear, resetMonth, resetDay, 0, 0, 0);
                    const monthName = targetResetDate.toLocaleString('default', { month: 'short' }).toUpperCase();
                    resetInfo = `${monthName}-${resetDay}`;

                    const diffMs = Math.max(0, targetResetDate.getTime() - today.getTime());
                    const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
                    const daysLeft = Math.floor(totalHours / 24);
                    const hoursLeft = totalHours % 24;

                    resetCountdown = `(${daysLeft} days: ${hoursLeft} hrs left)`;
                }

                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} padding={1} paddingBottom={0} paddingTop={0} width="100%">
                        <Box marginBottom={1} justifyContent="space-between" width="100%">
                            <Text color={colors.text} bold underline>USAGE LIMITS</Text>
                            <Text color={colors.textMuted}>[ ESC to Close ]</Text>
                        </Box>
                        {limitsNotSet ? (
                            <Box padding={1} justifyContent="center" alignItems="center" width="100%">
                                <Text color={colors.text} bold>LIMITS NOT SET</Text>
                            </Box>
                        ) : usingProviderBudgets && configuredProviders.length > 0 ? (
                            <Box flexDirection="column" gap={0} width="100%">
                                {(() => {
                                    const cols = stdout?.columns || terminalSize?.columns || 80;
                                    const isNarrow = cols < 115;

                                    if (isNarrow) {
                                        // 1-column layout for narrow screens: barW dynamically shrinks with terminal width
                                        const barW = Math.max(5, Math.min(30, cols - 50));
                                        return configuredProviders.map((prov) => {
                                            const pb = providerBudgetsMap[prov];
                                            let provTokenCurrent = 0;
                                            const dailyModels = dailyUsage?.models?.[prov] || {};
                                            for (const m in dailyModels) {
                                                provTokenCurrent += dailyModels[m]?.tokens || 0;
                                            }

                                            let provMonthlyCurrent = 0;
                                            const monthlySource = quotas.resetMode === 'Custom' ? customPeriodUsage : monthlyUsage;
                                            const monthlyModels = monthlySource?.models?.[prov] || {};
                                            for (const m in monthlyModels) {
                                                provMonthlyCurrent += monthlyModels[m]?.tokens || 0;
                                            }

                                            let provDailyCost = 0;
                                            for (const m in dailyModels) {
                                                provDailyCost += dailyModels[m]?.cost || 0;
                                            }
                                            let provMonthlyCost = 0;
                                            for (const m in monthlyModels) {
                                                provMonthlyCost += monthlyModels[m]?.cost || 0;
                                            }

                                            return (
                                                <Box key={prov} flexDirection="column" borderStyle="single" borderColor={colors.borderMuted} paddingX={1} width="100%">
                                                    <Box marginBottom={0}>
                                                        <Text color={colors.primary} bold>◆ {prov}</Text>
                                                    </Box>
                                                    {renderProgressBar('Daily', provTokenCurrent, pb.tokenLimit || 99999999999999, barW, 2, 9)}
                                                    {renderProgressBar('Monthly', provMonthlyCurrent, pb.monthlyTokenLimit || 99999999999999, barW, 2, 9)}
                                                    {(!shouldClearValue(pb.dailyCostLimit) || !shouldClearValue(pb.monthlyCostLimit)) && (
                                                        <>
                                                            {renderProgressBar('Daily Cost', provDailyCost, pb.dailyCostLimit || 99999999999999, barW, 2, 11)}
                                                            {renderProgressBar('Monthly Cost', provMonthlyCost, pb.monthlyCostLimit || 99999999999999, barW, 2, 11)}
                                                        </>
                                                    )}
                                                </Box>
                                            );
                                        });
                                    }

                                    // 2-column grid layout for wide screens
                                    const rows = [];
                                    for (let i = 0; i < configuredProviders.length; i += 2) {
                                        rows.push(configuredProviders.slice(i, i + 2));
                                    }
                                    return rows.map((row, rIdx) => (
                                        <Box key={rIdx} flexDirection="row" width="100%">
                                            {row.map((prov) => {
                                                const pb = providerBudgetsMap[prov];
                                                let provTokenCurrent = 0;
                                                const dailyModels = dailyUsage?.models?.[prov] || {};
                                                for (const m in dailyModels) {
                                                    provTokenCurrent += dailyModels[m]?.tokens || 0;
                                                }

                                                let provMonthlyCurrent = 0;
                                                const monthlySource = quotas.resetMode === 'Custom' ? customPeriodUsage : monthlyUsage;
                                                const monthlyModels = monthlySource?.models?.[prov] || {};
                                                for (const m in monthlyModels) {
                                                    provMonthlyCurrent += monthlyModels[m]?.tokens || 0;
                                                }

                                                let provDailyCost = 0;
                                                for (const m in dailyModels) {
                                                    provDailyCost += dailyModels[m]?.cost || 0;
                                                }
                                                let provMonthlyCost = 0;
                                                for (const m in monthlyModels) {
                                                    provMonthlyCost += monthlyModels[m]?.cost || 0;
                                                }

                                                const isFullWidth = row.length === 1;
                                                const targetCardCols = isFullWidth ? cols : Math.floor(cols / 2);
                                                const barW = Math.max(5, Math.min(25, targetCardCols - 36));

                                                return (
                                                    <Box key={prov} flexDirection="column" borderStyle="single" borderColor={colors.borderMuted} paddingX={1} width={isFullWidth ? "100%" : "50%"}>
                                                        <Box marginBottom={0}>
                                                            <Text color={colors.primary} bold>◆ {prov}</Text>
                                                        </Box>
                                                        {renderProgressBar('Daily', provTokenCurrent, pb.tokenLimit || 99999999999999, barW, 2, 9)}
                                                        {renderProgressBar('Monthly', provMonthlyCurrent, pb.monthlyTokenLimit || 99999999999999, barW, 2, 9)}
                                                        {(!shouldClearValue(pb.dailyCostLimit) || !shouldClearValue(pb.monthlyCostLimit)) && (
                                                            <>
                                                                {renderProgressBar('Daily Cost', provDailyCost, pb.dailyCostLimit || 99999999999999, barW, 2, 11)}
                                                                {renderProgressBar('Monthly Cost', provMonthlyCost, pb.monthlyCostLimit || 99999999999999, barW, 2, 11)}
                                                            </>
                                                        )}
                                                    </Box>
                                                );
                                            })}
                                        </Box>
                                    ));
                                })()}
                                {resetInfo ? (
                                    <Box marginLeft={2} marginTop={1}>
                                        <Text color={colors.textMuted}>Monthly Reset: </Text>
                                        <Text color={colors.accent || "magenta"} bold>{resetInfo}</Text>
                                        {resetCountdown ? <Text color={colors.textMuted}>{` ${resetCountdown}`}</Text> : null}
                                    </Box>
                                ) : (
                                    <Box marginLeft={2} marginTop={1}>
                                        <Text color={colors.textMuted}>Monthly Reset: </Text>
                                        <Text color={colors.secondary || "blue"} bold>Rolling 30-Day Window</Text>
                                    </Box>
                                )}
                            </Box>
                        ) : (
                            <Box flexDirection="column" borderStyle="single" borderColor={colors.borderMuted} paddingX={1} width="100%">
                                {renderProgressBar('Daily Tokens', tokenCurrent, tokenLimit, 'green')}
                                {renderProgressBar('Monthly Tokens', monthlyCurrent, monthlyLimit, 'yellow')}
                                {(!shouldClearValue(dailyCostLimit) || !shouldClearValue(monthlyCostLimit)) && (
                                    <>
                                        {renderProgressBar('Daily Cost', dailyCostCurrent, dailyCostLimit)}
                                        {renderProgressBar('Monthly Cost', monthlyCostCurrent, monthlyCostLimit)}
                                    </>
                                )}
                                {resetInfo ? (
                                    <Box marginLeft={4} marginTop={1}>
                                        <Text color={colors.textMuted}>Monthly Reset: </Text>
                                        <Text color={colors.accent || "magenta"} bold>{resetInfo}</Text>
                                        {resetCountdown ? <Text color={colors.textMuted}>{` ${resetCountdown}`}</Text> : null}
                                    </Box>
                                ) : (
                                    <Box marginLeft={4} marginTop={1}>
                                        <Text color={colors.textMuted}>Monthly Reset: </Text>
                                        <Text color={colors.secondary || "blue"} bold>Rolling 30-Day Window</Text>
                                    </Box>
                                )}
                            </Box>
                        )}
                    </Box>
                );
            }

            case 'input':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} padding={0} width="100%">
                        <Box paddingX={1}>
                            <Text color={colors.text} bold>DATA CONFIGURATION</Text>
                        </Box>

                        {inputConfig?.note && (
                            <Box paddingX={1} marginBottom={1}>
                                <Text color={colors.textMuted} italic>
                                    {inputConfig.note}
                                </Text>
                            </Box>
                        )}

                        <Box paddingX={1} flexDirection="row">
                            <Text color={colors.text} bold>{inputConfig?.label} </Text>
                            <TextInput
                                value={inputConfig?.value || ''}
                                onChange={(val) => setInputConfig(prev => ({ ...prev, value: val }))}
                                onSubmit={async (val) => {
                                    const { key, subKey, next, onDone } = inputConfig;

                                    let newQuotas = { ...quotas };
                                    let newSettings = {};

                                    if (key === 'quotas') {
                                        let parsedValue;
                                        if (subKey.toLowerCase().includes('costlimit')) {
                                            parsedValue = parseFloat(val) || 0;
                                        } else if (subKey.toLowerCase().includes('limit') || subKey === 'resetDay') {
                                            parsedValue = parseInt(val) || 0;
                                        } else {
                                            parsedValue = val;
                                        }
                                        if (subKey === 'resetDay') {
                                            parsedValue = Math.max(1, Math.min(30, parsedValue));
                                        }
                                        newQuotas[subKey] = parsedValue;
                                        setQuotas(newQuotas);
                                        newSettings.quotas = newQuotas;
                                    } else if (key === 'providerBudgets') {
                                        const prov = inputConfig.providerKey;
                                        const parsedValue = subKey.toLowerCase().includes('limit') ? parseInt(val) || 0 : val;
                                        const existingPBudgets = newQuotas.providerBudgets || {};
                                        newQuotas.providerBudgets = {
                                            ...existingPBudgets,
                                            [prov]: {
                                                ...(existingPBudgets[prov] || {}),
                                                [subKey]: parsedValue
                                            }
                                        };
                                        setQuotas(newQuotas);
                                        newSettings.quotas = newQuotas;
                                    } else if (key === 'activeModel') {
                                        setActiveModel(val);
                                        newSettings.activeModel = val;
                                    } else if (key === 'janitorModel') {
                                        setJanitorModel(val);
                                        newSettings.janitorModel = val;
                                    } else if (key === 'autoApproveCommands' || key === 'autoDisallowCommands' || key === 'alwaysAskCommands') {
                                        const newSysSettings = { ...systemSettings, [key]: val.trim(), sandboxPreset: 'Custom' };
                                        setSystemSettings(newSysSettings);
                                        newSettings.systemSettings = newSysSettings;
                                    } else if (key === 'externalDataPath') {
                                        const newSysSettings = { ...systemSettings, useExternalData: true, externalDataPath: val.trim() };
                                        setSystemSettings(newSysSettings);
                                        newSettings.systemSettings = newSysSettings;
                                        setMessages(prev => [...prev, { id: Date.now(), role: 'system', text: '[EXTERNAL STORAGE] Flux Flow will use ' + val.trim() + ' for data after restart.' }]);
                                    } else if (key === 'customOpenAIBaseUrl') {
                                        const cleanUrl = val.trim().replace(/\/+$/, '');
                                        const newSysSettings = { ...systemSettings, customOpenAIBaseUrl: cleanUrl, memory: false };
                                        setSystemSettings(newSysSettings);
                                        newSettings.systemSettings = newSysSettings;

                                        const targetTier = (quotas.providerTiers || {})['c_openai'] || 'Free';
                                        const defaultModel = getDefaultModel('c_openai', targetTier) || '';
                                        setAiProvider('c_openai');
                                        setActiveModel(defaultModel);
                                        setApiTier(targetTier);
                                        newSettings.aiProvider = 'c_openai';
                                        newSettings.activeModel = defaultModel;
                                        newSettings.apiTier = targetTier;

                                        const key = await getProviderAPIKey('c_openai');
                                        const effectiveKey = key || '';
                                        setApiKey(effectiveKey);
                                        initAI(effectiveKey, { aiProvider: 'c_openai', onIDEApproval: resetPendingApproval });

                                        setMessages(prev => [
                                            ...prev,
                                            {
                                                id: Date.now(),
                                                role: 'system',
                                                text: `✦ Custom OpenAI Base URL saved!\n⠀⠀\x1b[2m└─\x1b[22m Switched to Custom (OpenAI)\n⠀⠀\x1b[2m└─\x1b[22m Endpoint: ${cleanUrl}${defaultModel ? `\n⠀⠀\x1b[2m└─\x1b[22m Model: ${defaultModel}` : ''}\n⠀`,
                                                isMeta: true
                                            }
                                        ]);
                                    } else if (key === 'imageSettings') {
                                        const apiKeyInput = val.trim();
                                        if (apiKeyInput.startsWith('sk_')) {
                                            const updatedSettings = { ...imageSettings, apiKey: apiKeyInput };
                                            setImageSettings(updatedSettings);
                                            newSettings.imageSettings = updatedSettings;
                                            setMessages(prev => {
                                                setCompletedIndex(prev.length + 1);
                                                return [...prev, { id: Date.now(), role: 'system', text: `[IMAGE KEY] Custom API key saved successfully.`, isMeta: true }];
                                            });
                                        }
                                    } else if (key === 'providerKey') {
                                        let keyInput = val.trim();
                                        const prov = inputConfig.provider;
                                        if ((prov === 'Ollama' || prov === '9router') && (keyInput === 'LOCAL' || keyInput === '')) {
                                            keyInput = 'LOCAL';
                                            if (prov === 'Ollama') {
                                                setSystemSettings(s => ({ ...s, ollamaEndpoint: 'Local' }));
                                                newSettings.systemSettings = { ...systemSettings, ollamaEndpoint: 'Local' };
                                            }
                                        }

                                        let warningMsg = '';
                                        if (prov === '9router') {
                                            const check = await check9RouterReachable();
                                            if (!check.ok) {
                                                warningMsg = `\n\n\x1b[33m✦ WARNING: 9router does not appear to be running on ${check.url}.\x1b[39m\n⠀⠀\x1b[2m└─\x1b[22m To start 9router: \x1b[36mnpx 9router\x1b[39m or \x1b[36mnpm i -g 9router && 9router\x1b[39m\n⠀`;
                                            }
                                        }

                                        await saveProviderAPIKey(prov, keyInput);
                                        setAiProvider(prov);
                                        setApiKey(keyInput);
                                        initAI(keyInput, { aiProvider: prov, onIDEApproval: resetPendingApproval });
                                        const targetTier = (quotas.providerTiers || {})[prov] || 'Free';
                                        const defaultModel = getDefaultModel(prov, targetTier);
                                        setActiveModel(defaultModel);
                                        setApiTier(targetTier);
                                        newSettings.aiProvider = prov;
                                        newSettings.activeModel = defaultModel;
                                        newSettings.apiTier = targetTier;

                                        if ((prov === 'NVIDIA' && process.env.NVIDIA_BASE_URL) || prov === 'Ollama' || prov === 'CrofAI' || prov === 'InferX' || prov === 'SenseNova' || prov === 'AIHubMix' || prov === 'Poolside' || prov === '9router' || prov === 'ExpLabs' || prov === 'TokenHarbor' || prov === 'Infron' || prov === 'Numes' || prov === 'APInex' || prov === 'xKiro' || prov === 'CoArena') {
                                            setSystemSettings(s => ({ ...s, memory: false }));
                                            newSettings.systemSettings = { ...systemSettings, memory: false };
                                        }

                                        setMessages(prev => {
                                            setCompletedIndex(prev.length + 1);
                                            return [...prev, { id: Date.now(), role: 'system', text: `✦ ${prov} API Key saved successfully! ${defaultModel ? `\n⠀⠀\x1b[2m└─\x1b[22m Model: ${defaultModel}` : ''}${prov === 'Ollama' && keyInput === 'LOCAL' ? '\n⠀⠀\x1b[2m└─\x1b[22m Ollama Endpoint automatically switched to Local' : ''}${prov === 'Ollama' || prov === 'CrofAI' || prov === 'InferX' || prov === 'SenseNova' || prov === 'AIHubMix' || prov === 'Poolside' || prov === '9router' || prov === 'ExpLabs' || prov === 'TokenHarbor' || prov === 'Infron' || prov === 'Numes' || prov === 'APInex' || prov === 'xKiro' || prov === 'CoArena' ? `\n⠀⠀\x1b[2m└─\x1b[22m Memory is not available with ${prov}` : ''}${(prov === 'NVIDIA' && process.env.NVIDIA_BASE_URL) ? '\n⠀⠀\x1b[2m└─\x1b[22m Memory is not available' : ''}${warningMsg}\n⠀⠀`, isMeta: true }];
                                        });
                                    }

                                    if (next) {
                                        const nextConfig = next(key === 'quotas' || key === 'providerBudgets' ? newQuotas : val);
                                        setInputConfig(nextConfig);
                                    } else if (onDone) {
                                        saveSettings({ ...newSettings, apiTier, quotas: newQuotas, imageSettings: newSettings.imageSettings || imageSettings });
                                        setInputConfig(null);
                                        onDone(newQuotas);
                                    } else {
                                        saveSettings({ ...newSettings, apiTier, quotas: newQuotas, imageSettings: newSettings.imageSettings || imageSettings });
                                        setInputConfig(null);
                                        setActiveView(inputConfig?.returnView || 'settings');
                                    }
                                }}
                            />
                        </Box>

                        <Box paddingX={1} marginTop={1}>
                            <Text color={colors.textMuted} dimColor italic>(Press Enter to confirm selection)</Text>
                        </Box>
                    </Box>
                );

            case 'stats': {
                const isModelBreakdown = statsMode === 'modelBreakdown' || statsMode === 'dailyModelBreakdown';
                const isDaily = statsMode === 'daily' || statsMode === 'dailyModelBreakdown';
                const u = isDaily ? dailyUsage : monthlyUsage;
                const trackerTitle = isDaily ? 'TODAY\'s USAGE' : 'LAST 30 DAYS USAGE';
                const modelBreakdownTitle = isDaily ? 'TODAY\'S MODEL TOKEN BREAKDOWN' : '30-DAY MODEL TOKEN BREAKDOWN';
                const timeLabel = 'Wall Time:';
                const tokensLabel = 'Tokens Used:';
                const imagesLabel = 'Images Made:';
                const imageCreditsLabel = 'Image Credits:';
                const codeChangesLabel = 'Code Changes:';
                const toolCallsLabel = 'Tool Calls:';

                const maxRows = Math.max(4, (stdout?.rows || terminalSize?.rows || 24) - 15); // [MAX ROWS FOR MODEL BREAKDOWN]
                const renderLeaderRow = (key, leftText, rightText, leftColor, rightColor, indent = 0, isBold = false) => {
                    const cols = stdout?.columns || terminalSize?.columns || 80;
                    const boxWidth = Math.min(125, cols - 2);
                    const lineWidth = Math.max(20, boxWidth - 6);

                    const maxLeftLen = Math.max(5, lineWidth - indent - rightText.length - 5);
                    let cleanLeftText = leftText;
                    if (cleanLeftText.length > maxLeftLen) {
                        cleanLeftText = cleanLeftText.substring(0, maxLeftLen - 1) + '…';
                    }

                    const dotsCount = Math.max(2, lineWidth - indent - cleanLeftText.length - rightText.length - 2);
                    const dotsStr = ' ' + '.'.repeat(dotsCount) + ' ';
                    const indentStr = ' '.repeat(indent);

                    return (
                        <Box key={key} width={lineWidth}>
                            <Text wrap="truncate">
                                <Text>{indentStr}</Text>
                                <Text color={leftColor} bold={isBold}>{cleanLeftText}</Text>
                                <Text color={colors.textMuted} dimColor>{dotsStr}</Text>
                                <Text color={rightColor} bold={isBold}>{rightText}</Text>
                            </Text>
                        </Box>
                    );
                };

                const formatCostBracket = (val) => {
                    const num = Number(val) || 0;
                    if (num <= 0) return '';
                    if (num < 0.001) return ' [<$0.001]';
                    return ` [$${num.toFixed(num < 0.01 ? 4 : 3)}]`;
                };

                const formatCostLabel = (val) => {
                    const num = Number(val) || 0;
                    if (num <= 0) return '';
                    if (num < 0.001) return '<$0.001';
                    return `$${num.toFixed(num < 0.01 ? 4 : 3)}`;
                };

                const breakdownRows = [];
                const usageModels = u?.models;
                if (!usageModels || Object.keys(usageModels).length === 0) {
                    breakdownRows.push(
                        <Box key="empty" marginTop={1}>
                            <Text color={colors.textMuted} italic>No model token usage recorded for {isDaily ? 'today' : 'the last 30 days'}.</Text>
                        </Box>
                    );
                } else {
                    const rawSearch = (modelBreakdownSearch || '').trim();
                    let providerFilter = '';
                    let modelFilter = '';

                    if (rawSearch.includes(':')) {
                        const colonIdx = rawSearch.indexOf(':');
                        providerFilter = rawSearch.substring(0, colonIdx).trim().toLowerCase();
                        modelFilter = rawSearch.substring(colonIdx + 1).trim().toLowerCase();
                    } else {
                        providerFilter = rawSearch.toLowerCase();
                    }

                    const sortedProviders = Object.entries(usageModels)
                        .sort(([provA], [provB]) => provA.localeCompare(provB, undefined, { sensitivity: 'base' }))
                        .filter(([provider, models]) => {
                            if (providerFilter && !provider.toLowerCase().includes(providerFilter)) {
                                return false;
                            }
                            if (modelFilter) {
                                return Object.keys(models).some(mName => mName.toLowerCase().includes(modelFilter));
                            }
                            return true;
                        });

                    if (sortedProviders.length === 0) {
                        breakdownRows.push(
                            <Box key="no-matches" marginTop={1}>
                                <Text color={colors.textMuted} italic>No results found matching "{modelBreakdownSearch}".</Text>
                            </Box>
                        );
                    } else {
                        sortedProviders.forEach(([provider, models], pIdx) => {
                            const filteredModels = Object.entries(models)
                                .sort(([modA], [modB]) => modA.localeCompare(modB, undefined, { sensitivity: 'base' }))
                                .filter(([modelName]) => !modelFilter || modelName.toLowerCase().includes(modelFilter));

                            if (filteredModels.length === 0) return;

                            const providerTotalTokens = filteredModels.reduce((sum, [, m]) => sum + (m.tokens || 0), 0);
                            const providerTotalCost = filteredModels.reduce((sum, [modelName, m]) => {
                                if ((m.cost || 0) > 0) return sum + m.cost;
                                const pricing = getModelPricing(provider, modelName);
                                if (!pricing) return sum;
                                const rawInput = (m.tokens || 0) - (m.candidateTokens || 0);
                                const rawCached = m.cachedTokens || 0;
                                const rawUncached = Math.max(0, rawInput - rawCached);
                                const rawOutput = m.candidateTokens || 0;
                                const cost = ((rawUncached / 1000000) * pricing.IN) + ((rawCached / 1000000) * pricing.CR) + ((rawOutput / 1000000) * pricing.OUT);
                                return sum + cost;
                            }, 0);
                            const providerReqs = (u?.providerRequests && u.providerRequests[provider]) || 0;
                            if (pIdx > 0 && breakdownRows.length > 0) {
                                breakdownRows.push(<Box key={`space-prov-${provider}`}><Text>{' '}</Text></Box>);
                            }
                            const provCostStr = formatCostBracket(providerTotalCost);
                            breakdownRows.push(
                                renderLeaderRow(`prov-${provider}`, `${provider}:`, `${formatTokens(providerTotalTokens)} (${providerReqs})${provCostStr}`, colors.primary, colors.text, 0, true)
                            );
                            filteredModels.forEach(([modelName, stats], mIdx) => {
                                if (mIdx > 0) {
                                    breakdownRows.push(<Box key={`space-mod-${provider}-${modelName}`}><Text>{' '}</Text></Box>);
                                }
                                const pricing = getModelPricing(provider, modelName);
                                const rawInput = (stats.tokens || 0) - (stats.candidateTokens || 0);
                                const rawCached = stats.cachedTokens || 0;
                                const rawUncached = Math.max(0, rawInput - rawCached);
                                const rawOutput = stats.candidateTokens || 0;

                                let inCost = 0;
                                let crCost = 0;
                                let outCost = 0;
                                if (pricing) {
                                    inCost = (rawUncached / 1000000) * pricing.IN;
                                    crCost = (rawCached / 1000000) * pricing.CR;
                                    outCost = (rawOutput / 1000000) * pricing.OUT;
                                }

                                // Use accumulated cost if available, otherwise fallback to token * pricing calculation
                                const effectiveCost = (stats.cost || 0) > 0 ? stats.cost : (inCost + crCost + outCost);
                                const modCostStr = formatCostBracket(effectiveCost);
                                breakdownRows.push(
                                    renderLeaderRow(`mod-${provider}-${modelName}`, `» ${modelName}:`, `${formatTokens(stats.tokens || 0)}${modCostStr}`, colors.secondary, colors.text, 2, true)
                                );

                                const inCostStr = formatCostBracket(inCost);
                                const crCostStr = formatCostBracket(crCost);
                                const outCostStr = formatCostBracket(outCost);

                                breakdownRows.push(
                                    renderLeaderRow(`in-${provider}-${modelName}`, '» Input Tokens:', `${formatTokens(rawInput)}${inCostStr}`, colors.textMuted, colors.text, 5, false)
                                );
                                if (rawCached > 0) {
                                    breakdownRows.push(
                                        renderLeaderRow(`cache-${provider}-${modelName}`, '» Cached:', `${formatTokens(rawCached)}${crCostStr}`, colors.textMuted, colors.text, 7, false)
                                    );
                                }
                                breakdownRows.push(
                                    renderLeaderRow(`out-${provider}-${modelName}`, '» Output Tokens:', `${formatTokens(rawOutput)}${outCostStr}`, colors.textMuted, colors.text, 5, false)
                                );
                            });
                        });
                    }
                }

                const totalRows = breakdownRows.length;
                const maxScroll = Math.max(0, totalRows - maxRows);
                maxScrollRef.current = maxScroll;
                const effectiveScroll = Math.min(statsScrollOffset, maxScroll);
                const visibleRows = breakdownRows.slice(effectiveScroll, effectiveScroll + maxRows);

                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={3} paddingY={1} paddingBottom={0} width={Math.min(125, (stdout?.columns || 100) - 2)}>
                        {isModelBreakdown ? (
                            <Box flexDirection="column">
                                <Box justifyContent="space-between">
                                    <Text color={colors.text} bold underline>{modelBreakdownTitle}</Text>
                                    {totalRows > maxRows && (
                                        <Text color={colors.textMuted} dimColor>
                                            [{effectiveScroll + 1}-{Math.min(totalRows, effectiveScroll + maxRows)} of {totalRows}] ▲▼
                                        </Text>
                                    )}
                                </Box>
                                <Box marginTop={1}>
                                    <Text color={colors.secondary} bold>Filter (provider:model): </Text>
                                    <Text color={colors.text}>{modelBreakdownSearch}</Text>
                                    <Text color={colors.primary} bold>▊</Text>
                                    {modelBreakdownSearch.length > 0 && (
                                        <Text color={colors.textMuted} dimColor italic> (Type to search, Esc/Backspace to clear)</Text>
                                    )}
                                </Box>
                                <Box flexDirection="column" height={maxRows} marginTop={1}>
                                    {visibleRows}
                                </Box>
                            </Box>
                        ) : (
                            <>
                                <Box marginBottom={1}>
                                    <Text color={colors.text} bold underline>SESSION TELEMETRY</Text>
                                </Box>

                                <Box flexDirection="column">
                                    <Box>
                                        <Box width={25}><Text color={colors.secondary}>Session Duration:</Text></Box>
                                        <Text color={colors.text}>{formatMsDuration(Date.now() - SESSION_START_TIME)}</Text>
                                    </Box>
                                    {sessionAgentCalls > 0 && (
                                        <>
                                            <Box>
                                                <Box width={25}><Text color={colors.secondary}>Model Requests:</Text></Box>
                                                <Text color={colors.text}>{sessionAgentCalls}</Text>
                                            </Box>
                                            <Box marginLeft={2}>
                                                <Box width={23}><Text color={colors.textMuted}>» API Time:</Text></Box>
                                                <Text color={colors.text}>{formatMsDuration(sessionApiTime)}</Text>
                                            </Box>
                                            <Box marginLeft={2}>
                                                <Box width={23}><Text color={colors.textMuted}>» Tool Time:</Text></Box>
                                                <Text color={colors.text}>{formatMsDuration(sessionToolTime)}</Text>
                                            </Box>
                                        </>
                                    )}
                                    {sessionBackgroundCalls > 0 && (
                                        <Box>
                                            <Box width={25}><Text color={colors.secondary}>Memory Agent:</Text></Box>
                                            <Text color={colors.text}>{sessionBackgroundCalls}</Text>
                                        </Box>
                                    )}
                                    {sessionTotalTokens > 0 && (
                                        <>
                                            <Box>
                                                <Box width={25}><Text color={colors.secondary}>Tokens Consumed:</Text></Box>
                                                <Text color={colors.text}>{formatTokens(sessionTotalTokens)}</Text>
                                            </Box>
                                            {(runtimeSession?.cost || 0) > 0 && (
                                                <Box marginLeft={2}>
                                                    <Box width={23}><Text color={colors.textMuted}>» Cost Estimate:</Text></Box>
                                                    <Text color={colors.success || "green"}>{formatCostLabel(runtimeSession.cost)}</Text>
                                                </Box>
                                            )}
                                            <Box marginLeft={2}>
                                                <Box width={23}><Text color={colors.textMuted}>» Input Tokens:</Text></Box>
                                                <Text color={colors.text}>{formatTokens(sessionTotalTokens - sessionTotalCandidateTokens)}</Text>
                                            </Box>
                                            {sessionTotalCachedTokens > 0 && (
                                                <Box marginLeft={4}>
                                                    <Box width={21}><Text color={colors.textMuted}>» Cached:</Text></Box>
                                                    <Text color={colors.text}>{formatTokens(sessionTotalCachedTokens)}</Text>
                                                </Box>
                                            )}
                                            {sessionTotalCandidateTokens > 0 && (
                                                <Box marginLeft={2}>
                                                    <Box width={23}><Text color={colors.textMuted}>» Output Tokens:</Text></Box>
                                                    <Text color={colors.text}>{formatTokens(sessionTotalCandidateTokens)}</Text>
                                                </Box>
                                            )}
                                        </>
                                    )}
                                    {sessionStats?.tokens > 0 && (
                                        <Box>
                                            <Box width={25}><Text color={colors.secondary}>Active Context:</Text></Box>
                                            <Text color={colors.text}>
                                                {formatTokens(sessionStats.tokens)}{' '}
                                                {(() => {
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
                                                    let maxLimit = CONTEXT_MAP[systemSettings?.contextLength] || 256000;

                                                    const gemma_nonsense = process.env.GOOGLE_GEMMA_NONSENSE === 'true' || process.env.GOOGLE_GEMMA_NONSENSE === true || false;

                                                    if ((aiProvider === 'NVIDIA' && (activeModel?.includes('gpt') || activeModel?.includes('qwen') || activeModel?.includes('medium') || activeModel.includes('muse'))) || aiProvider === 'Mistral') {
                                                        maxLimit = 126000;
                                                    }
                                                    if (aiProvider === 'Google' && activeModel?.includes('gemma') && gemma_nonsense) {
                                                        maxLimit = 16000;
                                                    }
                                                    const pct = (sessionStats.tokens / maxLimit) * 100;
                                                    const color = pct < 60 ? colors.text : pct < 80 ? colors.warning : colors.danger;
                                                    return <Text color={color} dimColor>({pct.toFixed(0)}%)</Text>;
                                                })()}
                                            </Text>
                                        </Box>
                                    )}
                                    {sessionImageCount > 0 && (
                                        <>
                                            <Box>
                                                <Box width={25}><Text color={colors.secondary}>Images Made:</Text></Box>
                                                <Text color={colors.text}>{sessionImageCount}</Text>
                                            </Box>
                                            <Box>
                                                <Box width={25}><Text color={colors.secondary}>Image Credits:</Text></Box>
                                                <Text color={colors.text}>{Number(((sessionImageCredits || 0) * 1000).toFixed(0))} credits</Text>
                                            </Box>
                                        </>
                                    )}
                                    <Box>
                                        <Box width={25}><Text color={colors.secondary}>Code Changes (Sess):</Text></Box>
                                        <Text color={colors.text}><Text color={colors.success || "green"}>+{runtimeSession.linesAdded}</Text> <Text color={colors.danger || "red"}>-{runtimeSession.linesRemoved}</Text></Text>
                                    </Box>
                                    <Box>
                                        <Box width={25}><Text color={colors.secondary}>Tool Calls (Sess):</Text></Box>
                                        <Text color={colors.text}>{runtimeSession.toolSuccess + runtimeSession.toolFailure + runtimeSession.toolDenied} ( </Text>
                                        <Text color={colors.success || "green"}>✔ {runtimeSession.toolSuccess}</Text>
                                        <Text color={colors.text}> </Text>
                                        <Text color={colors.warning || "yellow"}>🛇 {runtimeSession.toolDenied}</Text>
                                        <Text color={colors.text}> </Text>
                                        <Text color={colors.danger || "red"}>✘ {runtimeSession.toolFailure}</Text>
                                        <Text color={colors.text}> )</Text>
                                    </Box>
                                </Box>

                                <Box flexDirection="column" marginTop={1}>
                                    <Text color={colors.text} bold underline>{trackerTitle}</Text>
                                    <Box marginTop={1}>
                                        <Box width={25}><Text color={colors.secondary}>{timeLabel}</Text></Box>
                                        <Text color={colors.text}>{formatDuration(u?.duration || 0)}</Text>
                                    </Box>
                                    {(u?.agent || 0) > 0 && (
                                        <Box>
                                            <Box width={25}><Text color={colors.secondary}>Model Requests:</Text></Box>
                                            <Text color={colors.text}>{u?.agent || 0}</Text>
                                        </Box>
                                    )}
                                    {(u?.background || 0) > 0 && (
                                        <Box>
                                            <Box width={25}><Text color={colors.secondary}>Memory Agent:</Text></Box>
                                            <Text color={colors.text}>{u?.background || 0}</Text>
                                        </Box>
                                    )}
                                    {(u?.tokens || 0) > 0 && (
                                        <>
                                            <Box>
                                                <Box width={25}><Text color={colors.secondary}>{tokensLabel}</Text></Box>
                                                <Text color={colors.text}>{formatTokens(u?.tokens || 0)}</Text>
                                            </Box>
                                            {(u?.cost || 0) > 0 && (
                                                <Box marginLeft={2}>
                                                    <Box width={23}><Text color={colors.textMuted}>» Cost Estimate:</Text></Box>
                                                    <Text color={colors.success || "green"}>{formatCostLabel(u.cost)}</Text>
                                                </Box>
                                            )}
                                            <Box marginLeft={2}>
                                                <Box width={23}><Text color={colors.textMuted}>» Input Tokens:</Text></Box>
                                                <Text color={colors.text}>{formatTokens((u?.tokens || 0) - (u?.candidateTokens || 0))}</Text>
                                            </Box>
                                            {(u?.cachedTokens || 0) > 0 && (
                                                <Box marginLeft={4}>
                                                    <Box width={21}><Text color={colors.textMuted}>» Cached:</Text></Box>
                                                    <Text color={colors.text}>{formatTokens(u.cachedTokens)}</Text>
                                                </Box>
                                            )}
                                            {(u?.candidateTokens || 0) > 0 && (
                                                <Box marginLeft={2}>
                                                    <Box width={23}><Text color={colors.textMuted}>» Output Tokens:</Text></Box>
                                                    <Text color={colors.text}>{formatTokens(u.candidateTokens)}</Text>
                                                </Box>
                                            )}
                                        </>
                                    )}
                                    {(u?.imageCalls?.length || 0) > 0 && (
                                        <>
                                            <Box>
                                                <Box width={25}><Text color={colors.secondary}>{imagesLabel}</Text></Box>
                                                <Text color={colors.text}>{u.imageCalls.length}</Text>
                                            </Box>
                                            <Box>
                                                <Box width={25}><Text color={colors.secondary}>{imageCreditsLabel}</Text></Box>
                                                <Text color={colors.text}>{Number(((u.imageCalls.reduce((sum, c) => sum + c.cost, 0) || 0) * 1000).toFixed(0))} credits</Text>
                                            </Box>
                                        </>
                                    )}
                                    <Box>
                                        <Box width={25}><Text color={colors.secondary}>{codeChangesLabel}</Text></Box>
                                        <Text color={colors.text}><Text color={colors.success || "green"}>+{u?.linesAdded || 0}</Text> <Text color={colors.danger || "red"}>-{u?.linesRemoved || 0}</Text></Text>
                                    </Box>
                                    <Box>
                                        <Box width={25}><Text color={colors.secondary}>{toolCallsLabel}</Text></Box>
                                        <Text color={colors.text}>{(u?.toolSuccess || 0) + (u?.toolFailure || 0) + (u?.toolDenied || 0)} ( </Text>
                                        <Text color={colors.success || "green"}>✔ {u?.toolSuccess || 0}</Text>
                                        <Text color={colors.text}> </Text>
                                        <Text color={colors.warning || "yellow"}>🛇 {u?.toolDenied || 0}</Text>
                                        <Text color={colors.text}> </Text>
                                        <Text color={colors.danger || "red"}>✘ {u?.toolFailure || 0}</Text>
                                        <Text color={colors.text}> )</Text>
                                    </Box>
                                </Box>
                            </>
                        )}

                        <Text color={colors.textMuted} dimColor italic>{'\n'}(Press TAB to toggle Today/30-Day views, SPACE to toggle Model Breakdown, ESC to return)</Text>
                    </Box>
                );
            }
            case 'dynamicDirDanger':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.warning || "yellow"} bold underline>DYNAMIC DIRECTORY AWARENESS</Text>
                        <Text marginTop={1} color={colors.text}>Enabling this keeps the agent aware of filesystem state in real time, but may reduce prompt cache efficiency.</Text>
                        <Text color={colors.text}>{'\n'}RECOMMENDED SCENARIOS TO TURN ON:</Text>
                        <Text color={colors.textMuted}>• Repo is small.</Text>
                        <Text color={colors.textMuted}>• The task benefits from real-time filesystem awareness.</Text>
                        <Text color={colors.textMuted}>• Files are often created, renamed, or deleted.</Text>
                        <Text color={colors.textMuted}>• You know exactly what you're signing up for.</Text>
                        <Text color={colors.textMuted}>• You don't have conflicting decisions regarding token bills.</Text>
                        <Text color={colors.textMuted}>• You want to see your wallet crying at 3am.</Text>
                        <Box marginTop={1}>
                            <CommandMenu
                                title="Confirm Intent"
                                theme={systemSettings.theme}
                                items={[
                                    { label: 'Turn On Dynamic Directory Awareness', value: 'on' },
                                    { label: 'Keep Off (Recommended)', value: 'off' }
                                ]}
                                onSelect={(item) => {
                                    if (item.value === 'on') {
                                        setSystemSettings(s => {
                                            const updated = { ...s, dynamicDirAwareness: true };
                                            saveSettings({ systemSettings: updated, apiTier, quotas });
                                            return updated;
                                        });
                                    }
                                    setActiveView('settings');
                                }}
                            />
                        </Box>
                    </Box>
                );
            case 'dynamicDirHelp':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.text} bold underline>DYNAMIC DIRECTORY AWARENESS — HELP & EXPLANATION</Text>
                        <Text color={colors.text} bold>{'\n'}OFF (Default):</Text>
                        <Text color={colors.textMuted}>• Takes a static directory snapshot at conversation/session start and places it in System Context.</Text>
                        <Text color={colors.textMuted}>• Prompt cache remains stable across user turns, saving tokens and money.</Text>
                        <Text color={colors.text} bold>{'\n'}ON:</Text>
                        <Text color={colors.textMuted}>• Rescans and updates the directory's state dynamically on every single user turn.</Text>
                        <Text color={colors.textMuted}>• Provides real-time filesystem awareness if files are continuously created, renamed, or removed.</Text>
                        <Text color={colors.textMuted}>• Changes Prompt Context on each turn, invalidating part of prompt caches and increasing token usage.</Text>
                        <Box marginTop={1}>
                            <CommandMenu
                                title="Actions"
                                theme={systemSettings.theme}
                                items={[
                                    { label: 'Back to Settings', value: 'back' }
                                ]}
                                onSelect={() => setActiveView('settings')}
                            />
                        </Box>
                    </Box>
                );
            case 'autoExecDanger':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.warning || "yellow"} bold underline>SECURITY WARNING: YOLO MODE</Text>
                        <Text marginTop={1} color={colors.text}>Turning this ON allows the agent to execute terminal commands automatically without requiring your approval for each step.</Text>
                        <Text marginTop={1} color={colors.text} bold>RISKS INVOLVED:</Text>
                        <Text color={colors.textMuted}>• The agent may execute destructive commands (rm -rf, etc.) by mistake unless specified in sandbox rules.</Text>
                        <Text color={colors.textMuted}>• Unintended system changes if the agent hallucinates a path or command.</Text>
                        <Text color={colors.textMuted}>• Reduced control over the agent's step-by-step decision making.</Text>
                        <Box marginTop={1}>
                            <CommandMenu
                                title="Confirm Intent"
                                theme={systemSettings.theme}
                                items={[
                                    { label: 'I know the risk and turning on intentionally', value: 'on' },
                                    { label: 'Keep Off (Recommended)', value: 'off' }
                                ]}
                                onSelect={(item) => {
                                    if (item.value === 'on') {
                                        setSystemSettings(s => ({ ...s, autoExec: true }));
                                    }
                                    setActiveView('settings');
                                }}
                            />
                        </Box>
                    </Box>
                );
            case 'advanceRollbackDanger':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} paddingTop={0} width="100%">
                        <Text color={colors.warning || "yellow"} bold>⚠ Emergency Rollback Notice</Text>
                        <Text marginTop={1} color={colors.text}>When enabled, full repo snapshots exist only during active AI turns.</Text>
                        <Text marginTop={1} color={colors.text}>If catastrophic changes occur during a turn, avoid abruptly stopping the agent unless absolutely necessary (external damages out of codebase).</Text>
                        <Text color={colors.textMuted}>The agent may be able to automatically restore the repo to a safe state.</Text>
                        <Text marginTop={1} color={colors.textMuted}>Once the turn ends, emergency snapshots are deleted and standard /revert takes over which may not retain full repo content.</Text>
                        <Text marginTop={1} color={colors.textMuted}>(Requires Restart to take effect)</Text>
                        <Box marginTop={1}>
                            <CommandMenu
                                title="Confirm"
                                theme={systemSettings.theme}
                                items={[
                                    { label: 'I understand and wish to enable', value: 'on' },
                                    { label: 'Keep Off', value: 'off' }
                                ]}
                                onSelect={(item) => {
                                    if (item.value === 'on') {
                                        setSystemSettings(s => ({ ...s, advanceRollback: true }));
                                    }
                                    setActiveView('settings');
                                }}
                            />
                        </Box>
                    </Box>
                );
            case 'externalDanger':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.warning || "yellow"} bold underline>SECURITY WARNING: EXTERNAL WORKSPACE ACCESS</Text>
                        <Text marginTop={1} color={colors.text}>Turning this ON allows the agent to execute tools (Read/Write/Exec) outside of the current active workspace directory.</Text>
                        <Text marginTop={1} color={colors.text} bold>RISKS INVOLVED:</Text>
                        <Text color={colors.textMuted}>• Access to sensitive system files (SSH keys, Browser data, etc.)</Text>
                        <Text color={colors.textMuted}>• Potential for accidental or malicious deletion of OS-critical files.</Text>
                        <Text color={colors.textMuted}>• Unauthorized script execution across your entire file system.</Text>
                        <Box marginTop={1}>
                            <CommandMenu
                                title="Confirm Intent"
                                theme={systemSettings.theme}
                                items={[
                                    { label: 'I know the risk and turning on intentionally', value: 'on' },
                                    { label: 'Keep Off (Recommended)', value: 'off' }
                                ]}
                                onSelect={(item) => {
                                    if (item.value === 'on') {
                                        setSystemSettings(s => ({ ...s, allowExternalAccess: true }));
                                    }
                                    setActiveView('settings');
                                }}
                            />
                        </Box>
                    </Box>
                );
            case 'doubleDanger':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.danger || "red"} bold underline>CRITICAL SECURITY WARNING: COMBINED SYSTEM RISK</Text>
                        <Text marginTop={1} color={colors.text}>You are attempting to enable BOTH [YOLO Mode] and [External Workspace Access] simultaneously.</Text>
                        <Text marginTop={1} color={colors.danger || "red"} bold>THIS IS NOT RECOMMENDED.</Text>
                        <Text marginTop={1} color={colors.text} bold>THE CRITICAL RISK:</Text>
                        <Text color={colors.textMuted}>The agent will have the power to execute any command across your entire system WITHOUT your approval or supervision.</Text>
                        <Text color={colors.danger || "red"} italic marginTop={1}>A single hallucination or error could result in full system wipe or data theft.</Text>
                        <Box marginTop={1}>
                            <CommandMenu
                                title="Final Confirmation"
                                theme={systemSettings.theme}
                                items={[
                                    { label: 'I agree knowing the consequences', value: 'on' },
                                    { label: 'Keep Off', value: 'off' }
                                ]}
                                onSelect={(item) => {
                                    if (item.value === 'on') {
                                        setSystemSettings(s => ({ ...s, autoExec: true, allowExternalAccess: true }));
                                    }
                                    setActiveView('settings');
                                }}
                            />
                        </Box>
                    </Box>
                );
            case 'key':
            case 'deleteKey':
                return null;
            case 'exit':
                return null;
            case 'ask':
                return (
                    <Box width="100%">
                        <AskUserModal
                            key={pendingAsk?.id || 'ask'}
                            question={pendingAsk?.question}
                            options={pendingAsk?.options}
                            onResolve={(choice) => {
                                // Resolving advances the FCFS queue (or returns to chat if empty).
                                if (pendingAsk?.resolve) {
                                    pendingAsk.resolve(choice);
                                } else {
                                    advanceAskQueue();
                                }
                            }}
                            theme={systemSettings.theme}
                        />
                    </Box>
                );
            case 'revert':
                return (
                    <Box width="100%" alignItems="center" justifyContent="center">
                        <RevertModal
                            prompts={recentPrompts}
                            onSelect={async (txId) => {
                                if (stdout) {
                                    stdout.write('\x1b[2J\x1b[3J\x1b[H');
                                    if (stdout.isTTY) {
                                        stdout.write('\x1b[?2004h');
                                    }
                                }
                                try {
                                    const result = await RevertManager.rollbackToBefore(txId);
                                    if (result.success) {
                                        const { targetPrompt } = result;
                                        // deleteChatSummary(chatId);

                                        setClearKey(prev => prev + 1);
                                        clearBlocksCache();
                                        cachedHistoryRef.current = {
                                            completedIndex: 0,
                                            columns: terminalSize.columns,
                                            historicalBlocks: [],
                                            seenSelections: new Set(),
                                            chatId: chatId,
                                            clearKey: clearKey + 1
                                        };

                                        // Find index of reverted user message
                                        const targetIdx = messages.findLastIndex(m =>
                                            m.role === 'user' &&
                                            m.text &&
                                            (m.text.startsWith(targetPrompt) || m.text.includes(targetPrompt))
                                        );

                                        let newMsgs = [...messages];
                                        if (targetIdx !== -1) {
                                            newMsgs = messages.slice(0, targetIdx);
                                        }

                                        setMessages(newMsgs);
                                        setCompletedIndex(newMsgs.length);
                                        setInput(targetPrompt);
                                        setIsExpanded(targetPrompt.split('\n').length > 2);

                                        // Persist reverted history
                                        const historyToSave = newMsgs.filter(m => !String(m.id).startsWith('welcome') && (!m.isMeta || (m.text && m.text.includes('Request Cancelled'))));
                                        await saveChat(chatId, null, historyToSave);

                                        const s = emojiSpace(2);
                                        setMessages(prev => {
                                            const finalMsgs = [...prev, {
                                                id: 'revert-ok-' + Date.now(),
                                                role: 'system',
                                                text: `✦ Rollback Successful\n⠀⠀\x1b[2m└─\x1b[22m Reverted prompt loaded to input box.\n⠀`,
                                                isMeta: true
                                            }];
                                            setCompletedIndex(finalMsgs.length);
                                            return finalMsgs;
                                        });

                                        setActiveView('chat');
                                    }
                                } catch (err) {
                                    const s = emojiSpace(2);
                                    setMessages(prev => {
                                        const finalMsgs = [...prev, {
                                            id: 'revert-err-' + Date.now(),
                                            role: 'system',
                                            text: `✦ ERROR\n⠀⠀\x1b[2m└─\x1b[22m ${err.message}\n⠀`,
                                            isMeta: true
                                        }];
                                        setCompletedIndex(finalMsgs.length);
                                        return finalMsgs;
                                    });
                                    setActiveView('chat');
                                }
                            }}
                            onClose={() => setActiveView('chat')}
                            theme={systemSettings.theme}
                        />
                    </Box>
                );
            case 'resume':
                return (
                    <Box width="100%" alignItems="center" justifyContent="center">
                        <ResumeModal
                            onSelect={async (id) => {
                                const h = await loadHistory();
                                if (h[id]) {
                                    const prevWorkspace = getChatWorkspacePath(id);
                                    const workspaceMismatch = prevWorkspace && !isSameWorkspace(prevWorkspace, process.cwd()) ? prevWorkspace : null;
                                    setResumePathLock(workspaceMismatch);
                                    stdout.write('\x1b[2J\x1b[3J\x1b[H'); // Thorough clear for fresh context
                                    if (process.stdout.isTTY) {
                                        const chatName = h[id]?.name || '';
                                        const title = (chatName && !chatName.startsWith('flow-') && !chatName.startsWith('Session ')) ? chatName : 'FluxFlow | Resumed';
                                        process.stdout.write(`\x1b]0;${title}\x07`);
                                        process.stdout.write(`\x1b]633;P;TerminalTitle=${title}\x07`);
                                    }
                                    clearBlocksCache();
                                    chatLoadingRef.current = true;
                                    setChatId(id);

                                    const savedData = await loadChatContext(id);
                                    chatTokenStartRef.current = sessionTotalTokens - savedData.total;
                                    chatCachedTokenStartRef.current = sessionTotalCachedTokens;
                                    chatSessionPromptStartRef.current = sessionTotalPromptTokens;
                                    recentTurnsCacheRef.current = [];
                                    setChatTokens(savedData.total);
                                    setChatCachedTokens(0);
                                    setChatCacheTokenLatest(0);
                                    setChatPromptTokens(0);
                                    setSessionStats({ tokens: savedData.context });
                                    chatLoadingRef.current = false;

                                    // Ensure logo is present at the start of resumed history
                                    const resumedMsgs = [...h[id].messages];
                                    const hasLogo = resumedMsgs[0]?.text?.includes('░░░███');
                                    if (!hasLogo) {
                                        resumedMsgs.unshift({ id: 'logo-' + Date.now(), role: 'system', isLogo: true, isMeta: true });
                                    }

                                    setMessages(resumedMsgs);
                                    setActiveView('chat');
                                    setMessages(prev => {
                                        const newMsgs = [...prev, { id: 'sys-' + Date.now(), role: 'system', text: `✦ SESSION RESUMED\n⠀⠀\x1b[2m└─\x1b[22m ${id}\n⠀`, isMeta: true }];
                                        setCompletedIndex(newMsgs.length);
                                        return newMsgs;
                                    });
                                }
                            }}
                            onDelete={async (id) => {
                                const newHistory = await deleteChat(id);
                                return newHistory;
                            }}
                            onClose={() => setActiveView('chat')}
                            theme={systemSettings.theme}
                        />
                    </Box>
                );
            case 'keybindingsPrompt':
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.text} bold underline>CONFIGURE SHIFT+ENTER NEWLINE</Text>
                        <Text>
                            {'\n'}To support multi-line inputs with <Text bold color={colors.text}>Shift + Enter</Text> for newline, a terminal sequence keybinding needs to be added to your IDE configuration.
                            {'\n\n'}Would you like FluxFlow to automatically add this to your {getIDEName()} keybindings?
                        </Text>
                        <Box marginTop={1}>
                            <CommandMenu
                                title="Add Keybinding?"
                                items={[
                                    { label: 'Yes, configure automatically', value: 'yes' },
                                    { label: 'No, skip', value: 'no' }
                                ]}
                                onSelect={async (item) => {
                                    if (item.value === 'yes') {
                                        await addShiftEnterBinding(getIDEName());
                                    } else {
                                        cachedShortcut = '\\ + Enter';
                                    }
                                    setActiveView('chat');
                                }}
                                theme={systemSettings.theme}
                            />
                        </Box>
                    </Box>
                );
            case 'memory':
                return (
                    <Box width="100%" alignItems="center" justifyContent="center">
                        <MemoryModal onClose={() => setActiveView('chat')} theme={systemSettings.theme} />
                    </Box>
                );
            case 'parserDownload':
                return (
                    <Box width="100%" alignItems="center" justifyContent="center">
                        <ParserDownloadModal onClose={() => setActiveView('settings')} theme={systemSettings.theme} />
                    </Box>
                );
            case 'resolution':
                return (
                    <Box width="100%" alignItems="center" justifyContent="center">
                        <ResolutionModal
                            data={resolutionData}
                            theme={systemSettings.theme}
                            onResolve={(val) => {
                                setResolutionData(null);
                                setActiveView('chat');
                                // Defer execution to ensure state has settled and modal is unmounted
                                setTimeout(() => {
                                    handleSubmit(val, true);
                                }, 500);
                            }}
                            onEdit={(val) => {
                                setResolutionData(null);
                                setActiveView('chat');
                                setInput(val);
                            }}
                        />
                    </Box>
                );
            case 'approval':
                const isOverwriteModal = Boolean(pendingApproval?.isOverwrite);
                const approvalParsedArgs = parseArgs(pendingApproval?.args || '{}');
                const approvalFilePath = approvalParsedArgs.path || approvalParsedArgs.targetPath || approvalParsedArgs.file || '';
                const approvalActorLabel = pendingApproval?.subagentName ? `SubAgent ${pendingApproval.subagentName}` : 'Agent';

                if (isOverwriteModal) {
                    return (
                        <Box flexDirection="column" borderStyle="round" borderColor={colors.border || colors.text} paddingX={2} paddingY={1} width="100%">
                            <Text color={colors.text} bold underline>OVERWRITE PROTECTION</Text>
                            <Text marginTop={1}>{approvalActorLabel} wants to rewrite <Text color={colors.primary} bold>{approvalFilePath || 'file'}</Text>. This will overwrite the existing file content completely.</Text>

                            <Box marginTop={1}>
                                <CommandMenu
                                    title="Action Required"
                                    items={[
                                        { label: 'Accept', value: 'allow' },
                                        { label: 'Deny', value: 'deny' }
                                    ]}
                                    onSelect={(item) => {
                                        const decision = item.value === 'deny' ? 'deny' : 'allow';
                                        pendingApproval.resolve(decision);
                                    }}
                                    theme={systemSettings.theme}
                                />
                            </Box>
                        </Box>
                    );
                }

                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.border || colors.text} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.text} bold underline>{pendingApproval?.tool === 'view_file' ? 'FILE READ PERMISSION' : 'FILE WRITE PERMISSION'}</Text>
                        <Text marginTop={1}>{approvalActorLabel} wants to {pendingApproval?.tool === 'view_file' ? 'read' : 'modify'}: <Text color={colors.primary}>{parseArgs(pendingApproval?.args || '{}').path || 'Unknown File'}</Text></Text>

                        {pendingApproval?.tool === 'view_file' ? null : (!isBridgeConnected() ? (
                            <Box marginTop={1} borderStyle="single" borderColor="#333" paddingX={1} flexDirection="column">
                                <Text color={colors.textMuted}>--- PROPOSED CONTENT ---</Text>
                                {(() => {
                                    const args = parseArgs(pendingApproval?.args || '{}');

                                    // Collect all patch pairs
                                    const patchPairs = [];
                                    const indices = new Set();
                                    Object.keys(args).forEach(key => {
                                        const m = key.match(/^(searchContent|replaceContent|newContent|content_to_replace|content_to_add|TargetContent|ReplacementContent|replacementContent)(\d+)?$/);
                                        if (m) {
                                            const index = m[2] ? parseInt(m[2]) : 1;
                                            indices.add(index);
                                        }
                                    });

                                    const sortedIndices = Array.from(indices).sort((a, b) => a - b);
                                    sortedIndices.forEach(i => {
                                        let r, n;
                                        if (i === 1) {
                                            r = args.searchContent1 ?? args.searchContent ?? args.replaceContent1 ?? args.content_to_replace1 ?? args.replaceContent ?? args.content_to_replace ?? args.TargetContent ?? null;
                                            n = args.newContent1 ?? args.content_to_add1 ?? args.newContent ?? args.content_to_add ?? args.ReplacementContent ?? args.replacementContent ?? null;
                                        } else {
                                            r = args[`searchContent${i}`] ?? args[`replaceContent${i}`] ?? args[`content_to_replace${i}`] ?? null;
                                            n = args[`newContent${i}`] ?? args[`content_to_add${i}`] ?? null;
                                        }
                                        if (r !== null || n !== null) {
                                            patchPairs.push({ replace: r, new: n });
                                        }
                                    });

                                    if (patchPairs.length > 0) {
                                        return (
                                            <Box flexDirection="column" marginTop={1}>
                                                {patchPairs.map((pair, idx) => {
                                                    const hasOld = pair.replace !== null;
                                                    const hasNew = pair.new !== null;
                                                    return (
                                                        <Box key={idx} flexDirection="column" marginTop={idx > 0 ? 1 : 0}>
                                                            {patchPairs.length > 1 && <Text color={colors.textMuted}>Block {idx + 1}:</Text>}
                                                            {hasOld && <Box><Text color="red" wrap="anywhere" bold>- {pair.replace}</Text></Box>}
                                                            {hasNew && <Box marginTop={hasOld ? 0 : 0}><Text color="green" wrap="anywhere" bold>+ {pair.new.replace(/\[\/n\]?/g, '\\n')}</Text></Box>}
                                                        </Box>
                                                    );
                                                })}
                                            </Box>
                                        );
                                    }

                                    const newVal = args.content || args.ReplacementContent || args.content_to_add || args.replacementContent || args.newContent || null;
                                    return <Text color={colors.text} wrap="anywhere">{(newVal ? newVal.replace(/\[\/n\]?/g, '\\n') : null) || 'Updating file content...'}</Text>;
                                })()}
                            </Box>
                        ) : (
                            <Box marginTop={1} paddingX={1}>
                                <Text color={colors.primary} italic>FluxFlow Companion is active. Review the changes in your editor.</Text>
                            </Box>
                        ))}

                        <Box marginTop={1}>
                            {(() => {
                                const tool = pendingApproval?.tool;
                                const parsedArgs = parseArgs(pendingApproval?.args || '{}');
                                const filePath = parsedArgs.path || parsedArgs.targetPath || parsedArgs.file || '';
                                const fileExt = filePath ? path.extname(filePath).toLowerCase() : '';
                                const fileName = filePath ? path.basename(filePath) : 'this file';

                                let sessionLabel = 'Accept for this session';
                                if (tool === 'write_file' && fileExt) {
                                    sessionLabel = `Accept for this session (*${fileExt})`;
                                } else if (tool === 'update_file' && fileName) {
                                    sessionLabel = `Accept for this session (${fileName})`;
                                }

                                return (
                                    <CommandMenu
                                        title="Action Required"
                                        items={[
                                            { label: 'Accept this time', value: 'allow' },
                                            ...(tool === 'view_file' ? [] : [{ label: sessionLabel, value: 'always' }]),
                                            { label: 'Don\'t accept', value: 'deny' }
                                        ]}
                                        onSelect={(item) => {
                                            if (item.value === 'always') {
                                                if (tool === 'write_file') {
                                                    if (fileExt) approvedExtensionsRef.current.add(fileExt);
                                                    else setAutoAcceptWrites(true);
                                                } else if (tool === 'update_file') {
                                                    if (filePath) approvedFilesRef.current.add(path.resolve(filePath).toLowerCase());
                                                    else setAutoAcceptWrites(true);
                                                } else {
                                                    setAutoAcceptWrites(true);
                                                }
                                            }

                                            const decision = item.value === 'deny' ? 'deny' : 'allow';
                                            pendingApproval.resolve(decision);
                                        }}
                                        theme={systemSettings.theme}
                                    />
                                );
                            })()}
                        </Box>
                    </Box>
                );
            case 'mode':
                return (
                    <CommandMenu
                        title="SELECT EXECUTION MODE"
                        items={[
                            { label: `Flux     (Dev Toolset Mode) ${mode === 'Flux' ? '●' : ''}`, value: 'Flux' },
                            { label: `Flow     (Chat / Conversation Mode) ${mode === 'Flow' ? '●' : ''}`, value: 'Flow' },
                            { label: `ICU      (Interactive Computer Use) ${mode === 'ICU' ? '●' : ''}`, value: 'ICU' },
                            { label: `FluxCU   (Autonomous Flux Computer Use) ${mode === 'FluxCU' ? '●' : ''}`, value: 'FluxCU' },
                            { label: 'Back', value: 'chat' }
                        ]}
                        theme={systemSettings.theme}
                        onSelect={(item) => {
                            if (item.value === 'chat' || item.value === 'Back') {
                                setActiveView('chat');
                                return;
                            }
                            const newMode = item.value;
                            setMode(newMode);

                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ Mode switched to ${getModeDisplayName(newMode)}\n⠀`, isMeta: true }];
                            });
                            setActiveView('chat');
                        }}
                        onClose={() => setActiveView('chat')}
                    />
                );
            case 'display':
                return (
                    <CommandMenu
                        title="SELECT ACTIVE DISPLAY FOR COMPUTER USE"
                        items={[
                            { label: `Primary Display (Display 1) ${activeDisplay === 0 ? '●' : ''}`, value: 0 },
                            { label: `Secondary Display (Display 2) ${activeDisplay === 1 ? '●' : ''}`, value: 1 },
                            { label: 'Back', value: 'chat' }
                        ]}
                        theme={systemSettings.theme}
                        onSelect={(item) => {
                            if (item.value === 'chat' || item.value === 'Back') {
                                setActiveView('chat');
                                return;
                            }
                            const newDisplay = Number(item.value);
                            setActiveDisplay(newDisplay);
                            saveSettings({ display: newDisplay }).catch(() => { });
                            const displayName = newDisplay === 0 ? 'Primary (Display 1)' : 'Secondary (Display 2)';
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, { id: Date.now(), role: 'system', text: `✦ Active Computer Use display set to: ${displayName}\n⠀`, isMeta: true }];
                            });
                            setActiveView('chat');
                        }}
                        onClose={() => setActiveView('chat')}
                    />
                );
            case 'updateManager':
                return (
                    <CommandMenu
                        title="Select Preferred Update Manager"
                        subtitle="NOTE: If you are unsure about these, go with NPM"
                        items={[
                            { label: 'NPM   (Standard)', value: 'npm' },
                            { label: 'PNPM  (Recommended)', value: 'pnpm' },
                            { label: 'BUN   (Ultra Fast)', value: 'bun' },
                            { label: 'YARN  (Classic)', value: 'yarn' },
                            { label: 'Custom Command', value: 'custom' },
                            { label: 'Back', value: 'settings' }
                        ]}
                        onSelect={(item) => {
                            if (item.value === 'settings' || item.value === 'Back') {
                                setActiveView('settings');
                                return;
                            }

                            if (item.value === 'custom') {
                                setInputConfig({
                                    label: "Enter Custom Update Command (Global install recommended):",
                                    key: 'customUpdateCommand',
                                    value: systemSettings.customUpdateCommand,
                                    next: (val) => {
                                        setSystemSettings(s => ({ ...s, updateManager: 'custom', customUpdateCommand: val }));
                                        return null; // Return to settings handled below
                                    }
                                });
                                setActiveView('input');
                            } else {
                                setSystemSettings(s => ({ ...s, updateManager: item.value }));
                                setActiveView('settings');
                            }
                        }}
                        theme={systemSettings.theme}
                    />
                );
            case 'update':
                return (
                    <UpdateProcessor
                        latest={latestVer}
                        current={versionFluxflow}
                        settings={systemSettings}
                        theme={systemSettings.theme}
                        onClose={() => setActiveView('chat')}
                        onSuccess={() => {
                            setMessages(prev => {
                                setCompletedIndex(prev.length + 1);
                                return [...prev, {
                                    id: 'update-success-' + Date.now(),
                                    role: 'system',
                                    text: `**[UPDATE COMPLETED]** Flux Flow successfully updated to v${latestVer}.\n **Restart to see changes.**`,
                                    isMeta: true
                                }];
                            });
                            setActiveView('chat');
                        }}
                        onUpdateSettings={(manager) => {
                            setActiveView('updateManager');
                        }}
                    />
                );
            case 'terminalApproval':
                const terminalActorLabel = pendingApproval?.subagentName ? `SubAgent ${pendingApproval.subagentName}` : 'Agent';
                return (
                    <Box flexDirection="column" borderStyle="round" borderColor={colors.border || colors.text} paddingX={2} paddingY={1} width="100%">
                        <Text color={colors.text} bold underline>TERMINAL COMMAND OVERSIGHT</Text>
                        <Box marginTop={1}>
                            <Text>{terminalActorLabel} wants to run: <Text color="yellow" bold>{parseArgs(pendingApproval?.args || '{}').command || 'Unknown Command'}</Text></Text>
                        </Box>

                        <Box marginTop={1}>
                            {(() => {
                                const parsedArgs = parseArgs(pendingApproval?.args || '{}');
                                const rawCmd = (parsedArgs.command || '').trim();

                                return (
                                    <CommandMenu
                                        title="Risk Assessment Required"
                                        items={[
                                            { label: 'Run', value: 'allow' },
                                            { label: 'Accept for this session', value: 'always' },
                                            { label: 'Deny', value: 'deny' }
                                        ]}
                                        onSelect={(item) => {
                                            if (item.value === 'always') {
                                                if (rawCmd) approvedCommandsRef.current.add(rawCmd);
                                            }

                                            const decision = item.value === 'deny' ? 'deny' : 'allow';
                                            pendingApproval.resolve(decision);
                                        }}
                                        theme={systemSettings.theme}
                                    />
                                );
                            })()}
                        </Box>
                    </Box>
                );
            default:
                return (
                    <Box flexDirection="column" marginTop={1} flexShrink={0} width="100%">
                        {showBtwBox && btwResponse && (
                            <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={1} width="100%" marginBottom={1}>
                                <Box justifyContent="space-between" width="100%">
                                    <Text color={colors.text} bold underline>INQUIRY RESPONSE</Text>
                                    <Text color={colors.textMuted}>[ ESC to Close ]</Text>
                                </Box>
                                <Box marginTop={1} width="100%">
                                    <CodeRenderer text={btwResponse} columns={terminalSize.columns - 6} theme={systemSettings.theme} />
                                </Box>
                            </Box>
                        )}
                        {/* 🤖 ACTIVE SUBAGENTS BOX */}
                        {activeSubagents.filter(sa => sa.status === 'running').length > 0 && (
                            <Box flexDirection="column" borderStyle="round" borderColor={colors.borderMuted} paddingX={2} paddingY={0} width="100%" marginBottom={1}>
                                <Box justifyContent="space-between" width="100%">
                                    <Text color={colors.text} bold>ACTIVE SUBAGENTS</Text>
                                </Box>
                                <Box flexDirection="column" marginTop={1} width="100%">
                                    {activeSubagents.filter(sa => sa.status === 'running').map(sa => (
                                        <SubagentRow key={sa.id} sa={sa} showTPMEstimate={systemSettings.showTPMEstimate} theme={systemSettings.theme} />
                                    ))}
                                </Box>
                            </Box>
                        )}
                        {/* ⏳ QUEUED STEERING HINT BOX */}
                        {queuedPrompt && (
                            <Box
                                flexDirection="column"
                                borderStyle="round"
                                borderColor={colors.borderMuted}
                                paddingX={2}
                                paddingY={0}
                                width="100%"
                                marginBottom={0}
                            >
                                <Box justifyContent="space-between" width="100%">
                                    <Box flexDirection="row" gap={1}>
                                        <Text color={colors.warning || 'yellow'} bold>
                                            ✦ {queuedPrompt.startsWith('/btw') ? 'Question Queued' : 'Steering Hint Queued'}
                                        </Text>
                                    </Box>
                                </Box>
                                <Box marginTop={0} paddingLeft={2}>
                                    <Text color={colors.text} bold>
                                        └─ {queuedPrompt.startsWith('/btw') ? queuedPrompt.replace(/^\/btw\s*/, '') : queuedPrompt}
                                    </Text>
                                </Box>
                            </Box>
                        )}
                        {/* 🏗️ INPUT HEADER BAR */}
                        <Box paddingX={1} marginBottom={0} justifyContent="space-between" width="100%">
                            <Box>
                                {statusText ? (
                                    <Box gap={1}>
                                        <Spinner />

                                        {/* Look at the shine! (≧∇≦)/ */}
                                        <GlintText
                                            text={statusText.trim().length > 40 && !statusText.toLowerCase().includes('trying') ? `${statusText.trim().slice(0, 40)}...` : statusText.trim()}
                                            theme={systemSettings.theme}
                                            baseColor={colors.textExclusive || colors.text}
                                            glintColor={colors.textMutedExclusive || colors.textMuted}
                                            // baseColor="#B5B8D9"
                                            // glintColor="#D4DEE7"
                                            speed={60}
                                            italic={true}
                                            glintWidth={2}
                                            typeSpeed={10}
                                        />

                                        <Text color={colors.textMuted}>
                                            {activeTime > 0 ? `(${activeTime.toFixed(0)}s)` : ""}
                                        </Text>
                                    </Box>
                                ) : (
                                    <Text color={colors.textMuted} italic>{input.length > 0 && escPressCount ? "Press ESC again to clear input" : hasPasteBlock ? 'Press CTRL + O to expand' : process.env.HALLOWEEN_EEGG === "true" ? 'Looking for shadows...' : process.env.FROSTBYTE_EEGG === "true" ? (new Date().getMonth() === 0 && new Date().getDate() <= 2) ? 'Watching Fuji...' : 'Waiting for snowfall...' : "Waiting for input..."}</Text>
                                )}
                            </Box>
                            <Box>
                                {(() => {
                                    const status = statusText?.toLowerCase() ?? "";
                                    const showWaiting =
                                        isProcessing &&
                                        Date.now() - lastChunkTime > 15000 &&
                                        activeSubagents.length === 0 &&
                                        (status.includes("connecting") || status.includes("consulting") || status.includes("working") || status.includes("haunting") || status.includes("queue"));

                                    if (showWaiting) {
                                        return (
                                            <Box>
                                                <GlintText
                                                    text="Waiting for API Response"
                                                    theme={systemSettings.theme}
                                                    baseColor={colors.text}
                                                    glintColor={colors.textMuted}
                                                    glintWidth={4}
                                                    speed={100}
                                                />
                                                <Text color={colors.textMuted} dimColor> ┃ </Text>
                                            </Box>
                                        );
                                    }

                                    if (wittyPhrase) {
                                        return (
                                            <Box>
                                                <GlintText
                                                    text={wittyPhrase}
                                                    theme={systemSettings.theme}
                                                    baseColor={colors.text}
                                                    glintColor={colors.textMuted}
                                                    italic
                                                    speed={85}
                                                    typeSpeed={15}
                                                />
                                                <Text color={colors.textMuted} dimColor> ┃ </Text>
                                            </Box>
                                        );
                                    }

                                    return null;
                                })()}

                                <GlintText
                                    text={(() => {
                                        const raw = String(activeModel || '').trim();
                                        if (!raw || raw.length <= 1) return 'Use \'/model model-id\' to select model';
                                        // Provider nonsense guard: 'free', 'default', 'none', etc.
                                        if (/^(free|default|none|auto|n\/a|null)$/i.test(raw)) return 'Use \'/model model-id\' to select model';
                                        // 'longnonsense@model-id' → show clean 'model-id'
                                        const atIdx = raw.lastIndexOf('@');
                                        if (atIdx !== -1) {
                                            const idPart = raw.slice(atIdx + 1).trim();
                                            if (idPart.length > 1) return idPart;
                                        }
                                        return path.basename(raw) || raw;
                                    })()}
                                    theme={systemSettings.theme}
                                    baseColor={colors.text}
                                    glintColor={colors.textMuted}
                                    glintWidth={3}
                                    speed={80}
                                />
                                <Text color={colors.textMuted}>{activeModel.length > 0 ? thinkingLevel.toLocaleLowerCase().includes('xhigh') ? `` : ` (${thinkingLevel})` : ''}</Text>
                                {loadedFilesCount > 0 && (
                                    <Text color={colors.textMuted}> [{loadedFilesCount} {loadedFilesCount === 1 ? 'file' : 'files'}]</Text>
                                )}
                            </Box>
                        </Box>

                        {/* 🌊 MAIN COMMAND CONSOLE */}
                        <Box flexDirection="column" width="100%">
                            <Box width="100%" height={1} overflow="hidden">
                                <Text color={colors.inputBorder}>{'─'.repeat(Math.max(1, terminalSize.columns))}</Text>
                            </Box>
                            <Box
                                paddingX={1}
                                paddingY={0}
                                width="100%"
                                flexDirection="column"
                            >
                                <Box flexDirection="column" width="100%">
                                    <Box flexDirection="row" width="100%" paddingY={0}>
                                        <Box flexShrink={0} width={4}>
                                            <Text color={colors.inputPrompt} bold>{(isProcessing || isCompressing || isIndexing) ? "✦  " : " ❯  "}</Text>
                                        </Box>
                                        <Box flexGrow={1}>
                                            <Box flexGrow={1} position="relative">
                                                {input === '' && (
                                                    <Box position="absolute" paddingLeft={0}>
                                                        {resumePathLock ? (
                                                            <Text color={colors.warning || 'yellow'} bold>{`  ⚠ This chat was in ${resumePathLock.replaceAll('\\', '/').replace(`${os.homedir().replaceAll('\\', '/')}/`, '~/')}. Start a new chat for this workspace (/new).`}</Text>
                                                        ) : activeCommand && !isTerminalFocused ? (
                                                            <Text color="yellow">{isTerminalWaitingForInput ? "  Terminal is waiting for user input. Press TAB to interact" : "  Press TAB to interact with terminal..."}</Text>
                                                        ) : activeCommand && isTerminalFocused ? (
                                                            <Text color="yellow" bold>  [ TERMINAL FOCUSED ] Type to interact, press TAB to exit...</Text>
                                                        ) : escPressCount === 1 ? (
                                                            <Text color={colors.inputPrompt} bold>  Press ESC again to {input.length > 0 ? 'clear input' : 'revert codebase to checkpoint'}...</Text>
                                                        ) : (
                                                            <Text color={colors.inputPlaceholder}>{escPressed ? "  Press ESC again to cancel the request." : isIndexing ? `  ${indexingStatus || 'Indexing workspace for semantic search, please wait (Ctrl+C to pause)...'}` : isCompressing ? "  Compacting session history, please wait..." : !isProcessing ? (messages.filter(m => m.role === 'user').length === 0 ? `  Send message, @file or /cmd (${terminalEnv.shortcut} for newline)` : "  Ask Follow-ups") : "  Enter a prompt to steer the agent."}</Text>
                                                        )}
                                                    </Box>
                                                )}
                                                <MultilineInput
                                                    key={`input-${inputKey}`}
                                                    theme={systemSettings.theme}
                                                    onPasteStateChange={setHasPasteBlock}
                                                    focus={!isTerminalFocused && !isCompressing && !isIndexing}
                                                    showCursor={isAppFocused && !isCompressing && !isIndexing}
                                                    cursorColor={colors.inputText}
                                                    lastFocusEventTime={lastFocusEventTime.current}
                                                    value={input}
                                                    textStyle={{ color: colors.inputText }}
                                                    columns={terminalSize.columns}
                                                    onChange={(val) => {
                                                        const cleanVal = val.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\\\s*\n/g, '\n');
                                                        setInput(cleanVal);
                                                        setIsFilePickerDismissed(false);
                                                        // Any manual edit exits history browsing mode —
                                                        // unless the change is the echo of a history hop.
                                                        if (historyAppliedValueRef.current !== null && cleanVal === historyAppliedValueRef.current) {
                                                            historyAppliedValueRef.current = null;
                                                        } else if (historyCursor !== -1) {
                                                            setHistoryCursor(-1);
                                                        }
                                                    }}
                                                    historyEnabled={activeView === 'chat' && !isCompressing && !isIndexing && (suggestions.length === 0 || historyCursor !== -1)}
                                                    isBrowsingHistory={historyCursor !== -1}
                                                    onHistoryPrev={() => {
                                                        const h = promptHistoryRef.current;
                                                        if (h.length === 0) return;
                                                        if (historyCursor === -1) {
                                                            historyDraftRef.current = input;
                                                            const idx = h.length - 1;
                                                            historyAppliedValueRef.current = h[idx];
                                                            setHistoryCursor(idx);
                                                            setInput(h[idx]);
                                                            setInputKey(prev => prev + 1);
                                                        } else if (historyCursor > 0) {
                                                            const idx = historyCursor - 1;
                                                            historyAppliedValueRef.current = h[idx];
                                                            setHistoryCursor(idx);
                                                            setInput(h[idx]);
                                                            setInputKey(prev => prev + 1);
                                                        }
                                                    }}
                                                    onHistoryNext={() => {
                                                        const h = promptHistoryRef.current;
                                                        if (historyCursor === -1) return;
                                                        if (historyCursor < h.length - 1) {
                                                            const idx = historyCursor + 1;
                                                            historyAppliedValueRef.current = h[idx];
                                                            setHistoryCursor(idx);
                                                            setInput(h[idx]);
                                                            setInputKey(prev => prev + 1);
                                                        } else {
                                                            const draft = historyDraftRef.current || '';
                                                            historyAppliedValueRef.current = draft;
                                                            setHistoryCursor(-1);
                                                            setInput(draft);
                                                            setInputKey(prev => prev + 1);
                                                        }
                                                    }}
                                                    onSubmit={handleSubmit}
                                                    rows={1}
                                                    maxRows={10}
                                                    keyBindings={{
                                                        submit: (key) => key.return && !key.shift && !key.ctrl,
                                                        newline: (key) => (key.return && key.shift) || (key.return && key.ctrl)
                                                    }}
                                                />
                                            </Box>
                                        </Box>
                                    </Box>
                                </Box>
                            </Box>
                            <Box width="100%" height={1} overflow="hidden">
                                <Text color={colors.inputBorder}>{'─'.repeat(Math.max(1, terminalSize.columns))}</Text>
                            </Box>
                        </Box>
                    </Box>
                );
        }
    };

    return (
        <Box flexDirection="column" width="100%">
            {isInitializing ? (
                <Box flexDirection="column" paddingX={1} width="100%">
                    <Box borderStyle="round" borderColor={colors.primary} padding={1} flexDirection="column" flexShrink={0} width="100%">
                        <Box flexDirection="row">
                            <Text color={colors.primary}>
                                <Spinner type="dots" />
                            </Text>
                            <Text color={colors.primary} bold> {installingDepsStatus || 'Starting FluxFlow...'}</Text>
                        </Box>
                        {installingDepsStatus && (
                            <Box marginTop={1}>
                                <Text color={colors.textMuted}>Downloading and setting up Chromium engine in background, please wait...</Text>
                            </Box>
                        )}
                    </Box>
                </Box>
            ) : showBridgeRejection ? (
                <BridgeRejected width={stdout?.columns || 80} height={stdout?.rows || 24} aiProvider={aiProvider} theme={systemSettings.theme} reason={showBridgeRejection} />
            ) : showBridgePromo ? (
                <BridgePromo width={stdout?.columns || 80} height={stdout?.rows || 24} selectedIndex={promoSelectedIndex} aiProvider={aiProvider} theme={systemSettings.theme} />
            ) : (
                <>
                    <Box paddingX={1} flexDirection="column" width="100%">
                        <Static key={`static-${clearKey}-${chatId}-${terminalSize.columns}-${systemSettings.theme}`} items={parsedBlocks.completed}>
                            {(block) => (
                                <BlockItem
                                    key={block.key}
                                    block={block}
                                    columns={(stdout?.columns || 80) - 2}
                                    showFullThinking={showFullThinking}
                                    aiProvider={aiProvider}
                                    version={versionFluxflow}
                                    theme={systemSettings.theme}
                                />
                            )}
                        </Static>
                    </Box>

                    <Box flexDirection="column" paddingX={1} paddingBottom={0} width="100%">
                        {(activeView === 'chat' || ['ask', 'approval', 'terminalApproval'].includes(activeView)) && (
                            <Box flexDirection="column" width="100%">
                                {parsedBlocks.active.map((block) => (
                                    <BlockItem
                                        key={block.key}
                                        block={block}
                                        columns={Math.max(20, (stdout?.columns || 80) - 2)}
                                        showFullThinking={showFullThinking}
                                        aiProvider={aiProvider}
                                        version={versionFluxflow}
                                        theme={systemSettings.theme}
                                    />
                                ))}
                                {activeCommand && (
                                    <Box marginTop={1}>
                                        <TerminalBox command={activeCommand} output={execOutput} isFocused={isTerminalFocused} isPty={isActiveCommandPty} terminalHeight={terminalSize.rows} columns={terminalSize.columns} />
                                    </Box>
                                )}
                            </Box>
                        )}

                        {(!apiKey && !(aiProvider === 'c_openai' && systemSettings.customOpenAIBaseUrl)) ? (
                            <Box borderStyle="round" borderColor={colors.border || colors.text} padding={0} flexDirection="column" flexShrink={0} width="100%">
                                <Box paddingX={1} marginBottom={1}>
                                    <Text color={colors.textMuted} bold>{aiProvider === 'c_openai' ? 'CUSTOM BASE URL REQUIRED' : 'API KEY REQUIRED'}</Text>
                                </Box>

                                <Box paddingX={1} flexDirection="column">
                                    {setupStep === 0 ? (
                                        <>
                                            <Text color={colors.text}>Select your Preferred Provider:</Text>
                                            <Box marginTop={1}>
                                                <CommandMenu
                                                    searchable={true}
                                                    items={[
                                                        { label: 'Google', value: 'Google' },
                                                        { label: 'Nvidia', value: 'NVIDIA' },
                                                        { label: 'DeepSeek', value: 'DeepSeek' },
                                                        // { label: 'InferX', value: 'InferX' }, // Gone, Company Shutdown
                                                        { label: 'SenseNova', value: 'SenseNova' },
                                                        // { label: 'CrofAI', value: 'CrofAI' }, // Cleanup
                                                        // { label: 'Poolside', value: 'Poolside' }, // Gone, Public inference platform shutdown
                                                        { label: 'Experiential Labs', value: 'ExpLabs' },
                                                        { label: 'Token Harbor', value: 'TokenHarbor' },
                                                        { label: 'Infron', value: 'Infron' },
                                                        { label: 'Numes', value: 'Numes' },
                                                        { label: 'APInex', value: 'APInex' },
                                                        { label: 'xKiro', value: 'xKiro' },
                                                        { label: 'CoArena', value: 'CoArena' },
                                                        { label: 'Ollama', value: 'Ollama' },
                                                        ...(process.env.ENABLE_9ROUTER === 'true' || process.env.ENABLE_9ROUTER === true ? [{ label: '9router      [Local Proxy]', value: '9router' }] : []),
                                                        { label: 'AIHubMix     [Experimental]', value: 'AIHubMix' },
                                                        { label: 'Mistral      [Experimental]', value: 'Mistral' },
                                                        { label: 'OpenRouter   [Experimental]', value: 'OpenRouter' },
                                                        { label: 'Custom       [OpenAI Chat Completion]', value: 'c_openai' },
                                                    ]}
                                                    onSelect={(item) => {
                                                        setAiProvider(item.value);
                                                        setSetupStep(1);
                                                    }}
                                                />
                                            </Box>
                                        </>
                                    ) : (
                                        <>
                                            <Text color={colors.text}>
                                                {aiProvider === 'Ollama'
                                                    ? 'Enter Ollama API Key (or type LOCAL to use local host):'
                                                    : (aiProvider === 'c_openai' ? 'Enter Custom OpenAI Base URL (.../v1):' : `Enter your ${aiProvider} API Key:`)}
                                            </Text>
                                            <Box marginTop={1}>
                                                <Text color={colors.textMuted} bold> {'>'} </Text>
                                                <TextInput
                                                    value={tempKey}
                                                    onChange={setTempKey}
                                                    onSubmit={handleSetup}
                                                    mask={aiProvider === 'c_openai' ? undefined : '*'}
                                                />
                                            </Box>
                                        </>
                                    )}
                                </Box>

                                <Box paddingX={1} marginTop={1}>
                                    <Text color={colors.textMuted} italic>{setupStep === 0 ? '(Use arrows to select and Enter to confirm, ESC to go back)' : '(Press Enter to confirm and initialize, ESC to go back)'}</Text>
                                </Box>
                            </Box>
                        ) : (
                            renderActiveView()
                        )}

                        {confirmExit && (
                            <Box borderStyle="round" borderColor={colors.borderMuted} paddingX={1} marginY={0} width="100%">
                                <Text>
                                    <Text color="red" bold>🔴 EXIT: </Text>
                                    <Text color={colors.text}>Press </Text>
                                    <Text color={colors.text} bold>CTRL+C</Text>
                                    <Text color={colors.text}> again to exit ({exitCountdown}s) • Press </Text>
                                    <Text color={colors.textMuted} bold>ESC</Text>
                                    <Text color={colors.text}> to cancel</Text>
                                </Text>
                            </Box>
                        )}

                        {/* 💡 Modernized Suggestion Box - Sleek, structured, and premium */}
                        {suggestions.length > 0 && (() => {
                            const windowSize = 5;
                            let startIdx = suggestionOffsetRef.current;

                            // Find the first selectable index
                            let firstSelectableIndex = 0;
                            while (firstSelectableIndex < suggestions.length) {
                                const sug = suggestions[firstSelectableIndex];
                                const cmdName = sug?.cmd || sug || "";
                                if (typeof cmdName === "string" && cmdName.trimStart().startsWith("---")) {
                                    firstSelectableIndex++;
                                } else {
                                    break;
                                }
                            }

                            // Adjust offset based on selectedIndex to scroll only at edges
                            if (selectedIndex <= firstSelectableIndex) {
                                startIdx = 0;
                            } else if (selectedIndex < startIdx) {
                                startIdx = selectedIndex;
                            } else if (selectedIndex >= startIdx + windowSize) {
                                startIdx = selectedIndex - windowSize + 1;
                            }

                            // Clamp to bounds in case suggestions list shrinks
                            startIdx = Math.max(0, Math.min(startIdx, Math.max(0, suggestions.length - windowSize)));
                            suggestionOffsetRef.current = startIdx;

                            const visible = suggestions.slice(startIdx, startIdx + windowSize);
                            const remaining = suggestions.length - (startIdx + visible.length);
                            const isAliasSug = input.trim().split(' ').pop()?.startsWith('$');
                            const isFileSug = suggestions[0]?.cmd?.startsWith("@") || suggestions[0]?.cmd?.startsWith("\\@");
                            const isModelSug = input.startsWith("/model");
                            const isKillSug = input.startsWith("/kill");
                            const isThinkingSug = input.startsWith("/thinking");
                            const totalCount = suggestions.length;
                            const currentPos = Math.min(totalCount, selectedIndex + 1);

                            return (
                                <Box
                                    flexDirection="column"
                                    width="100%"
                                    marginBottom={1}
                                    marginTop={0}
                                >
                                    {/* Header Row */}
                                    <Box paddingX={1} marginBottom={0} justifyContent="space-between" width="100%">
                                        <Box flexDirection="row">
                                            <Text color={colors.primary || colors.text} bold>
                                                {isFileSug ? "WORKSPACE FILES" : isAliasSug ? "ALIASES" : isModelSug ? "SAVED MODELS" : isKillSug ? "ACTIVE PROCESSES" : isThinkingSug ? "THINKING LEVELS" : "COMMANDS"}
                                            </Text>
                                            <Text color={colors.textMuted}> ({totalCount})</Text>
                                        </Box>
                                        <Box flexDirection="row">
                                            {isFileSug ? (
                                                <Text color={colors.textMuted} italic>
                                                    Use #Lstart-Lend for line range • Tab to select
                                                </Text>
                                            ) : (
                                                <Text color={colors.textMuted} italic>
                                                    ↑/↓ navigate • Tab / Enter select • Esc dismiss
                                                </Text>
                                            )}
                                        </Box>
                                    </Box>

                                    {/* Divider */}
                                    <Box width="100%" height={1} overflow="hidden">
                                        <Text color={colors.borderDim || colors.inputBorder || colors.textDim}>{"─".repeat(Math.max(1, terminalSize.columns))}</Text>
                                    </Box>

                                    {/* Suggestions List */}
                                    {visible.slice(0, suggestionVisibleCount).map((s, i) => {
                                        const actualIdx = startIdx + i;
                                        const isActive = actualIdx === selectedIndex;
                                        const isDivider = typeof s.cmd === "string" && s.cmd.trimStart().startsWith("---");
                                        const isGemmaDisabled = s.cmd === getDefaultModel("Google", "Free") && apiTier !== "Free";

                                        const label = s.display || (s.cmd && (s.cmd.startsWith("@[") || s.cmd.startsWith("\\@[")) && s.cmd.endsWith("]") ? (() => {
                                            const pathPart = s.cmd.startsWith("\\@[") ? s.cmd.slice(3, -1) : s.cmd.slice(2, -1);
                                            const parts = pathPart.split(/[\/\\]/);
                                            return parts[parts.length - 1];
                                        })() : (!isModelSug && !isKillSug && s.cmd && s.cmd.includes("/") ? s.cmd.split("/").pop() : s.cmd));

                                        if (isModelSug) {
                                            const isMulti = s.multimodal === true || isModelMultimodal(s.cmd || s);
                                            const badgeText = isMulti ? "Vision" : "Text Only";
                                            return (
                                                <Box
                                                    key={s.cmd || i}
                                                    flexDirection="row"
                                                    backgroundColor={isActive ? colors.highlightBg : undefined}
                                                    paddingX={1}
                                                    height={1}
                                                    alignItems="center"
                                                    justifyContent="space-between"
                                                >
                                                    <Box flexDirection="row" alignItems="center" flexGrow={1} overflow="hidden">
                                                        <Box width={3} flexShrink={0}>
                                                            <Text color={isActive ? (colors.primary || colors.text) : colors.textMuted} bold={isActive}>
                                                                {isActive ? "❯ " : "  "}
                                                            </Text>
                                                        </Box>
                                                        <Text
                                                            color={isDivider ? colors.textDim : (isGemmaDisabled ? colors.textMuted : (isActive ? (colors.inputText || colors.text) : colors.text))}
                                                            bold={isActive}
                                                        >
                                                            {label}
                                                        </Text>
                                                    </Box>
                                                    <Box flexShrink={0} marginLeft={2}>
                                                        <Text color={isActive ? colors.text : colors.textMuted} italic={!isActive}>
                                                            {badgeText}
                                                        </Text>
                                                    </Box>
                                                </Box>
                                            );
                                        }

                                        if (isKillSug && s.rightDesc) {
                                            return (
                                                <Box
                                                    key={s.cmd || i}
                                                    flexDirection="row"
                                                    backgroundColor={isActive ? colors.highlightBg : undefined}
                                                    paddingX={1}
                                                    height={1}
                                                    alignItems="center"
                                                    justifyContent="space-between"
                                                >
                                                    <Box flexDirection="row" alignItems="center" flexGrow={1} overflow="hidden">
                                                        <Box width={3} flexShrink={0}>
                                                            <Text color={isActive ? (colors.primary || colors.text) : colors.textMuted} bold={isActive}>
                                                                {isActive ? "❯ " : "  "}
                                                            </Text>
                                                        </Box>
                                                        <Text
                                                            color={isActive ? (colors.inputText || colors.text) : colors.text}
                                                            bold={isActive}
                                                        >
                                                            {label}
                                                        </Text>
                                                    </Box>
                                                    <Box flexShrink={0} marginLeft={2}>
                                                        <Text color={isActive ? colors.text : colors.textMuted} italic={!isActive}>
                                                            {s.rightDesc}
                                                        </Text>
                                                    </Box>
                                                </Box>
                                            );
                                        }

                                        return (
                                            <Box
                                                key={s.cmd || i}
                                                flexDirection="row"
                                                backgroundColor={isActive ? colors.highlightBg : undefined}
                                                paddingX={1}
                                                height={1}
                                                alignItems="center"
                                            >
                                                <Box width={3} flexShrink={0}>
                                                    <Text color={isActive ? (colors.primary || colors.text) : colors.textMuted} bold={isActive}>
                                                        {isActive ? "❯ " : "  "}
                                                    </Text>
                                                </Box>
                                                <Box width={isFileSug ? undefined : 26} flexGrow={isFileSug ? 1 : 0} flexShrink={isFileSug ? 1 : 0} overflow="hidden">
                                                    <Text
                                                        color={isDivider ? colors.textDim : (isGemmaDisabled ? colors.textMuted : (isActive ? (colors.inputText || colors.text) : colors.text))}
                                                        bold={isActive}
                                                    >
                                                        {label}
                                                    </Text>
                                                </Box>
                                                <Box flexGrow={isFileSug ? 0 : 1} flexShrink={isFileSug ? 1 : 0} marginLeft={isFileSug ? 2 : 0} justifyContent={isFileSug ? "flex-end" : undefined} overflow="hidden">
                                                    <Text color={isActive ? colors.text : colors.textMuted} italic={!isActive}>
                                                        {s.desc}
                                                    </Text>
                                                </Box>
                                            </Box>
                                        );
                                    })}

                                    {/* Footer line with counter if more than windowSize */}
                                    {suggestions.length > 5 && (
                                        <Box paddingX={1} height={1} justifyContent="space-between" width="100%">
                                            <Text color={colors.textMuted} dimColor italic>
                                                {remaining > 0 ? `... ${remaining} more available` : `(End of list)`}
                                            </Text>
                                            <Text color={colors.textMuted} dimColor>
                                                {`${currentPos}/${totalCount}`}
                                            </Text>
                                        </Box>
                                    )}
                                </Box>
                            );
                        })()}


                        <Box flexShrink={0} width="100%">
                            <StatusBar
                                mode={mode}
                                thinkingLevel={thinkingLevel}
                                tokens={sessionStats.tokens}
                                tokensTotal={chatTokens}
                                cachedTokens={chatCachedTokens}
                                promptTokens={chatPromptTokens}
                                chatCacheTokenLatest={chatCacheTokenLatest}
                                cacheCalculateMode={systemSettings.cacheCalculateMode || 'Session'}
                                chatId={chatId}
                                isMemoryEnabled={systemSettings.memory}
                                apiTier={apiTier}
                                aiProvider={aiProvider}
                                activeModel={activeModel}
                                isProcessing={isProcessing}
                                lastChunkTime={lastChunkTime}
                                theme={systemSettings.theme}
                                wps={streamingWordStatsRef.current.wps}
                                showTPMEstimate={systemSettings.showTPMEstimate}
                            />
                        </Box>

                        {activeView === 'exit' && (() => {
                            const wallTimeMs = Date.now() - SESSION_START_TIME;

                            const totalTools = runtimeSession.toolSuccess + runtimeSession.toolFailure;
                            const successRate = totalTools > 0 ? ((runtimeSession.toolSuccess / totalTools) * 100).toFixed(1) : '0.0';

                            const agentActiveMs = sessionApiTime + sessionToolTime;
                            const apiPercent = agentActiveMs > 0 ? ((sessionApiTime / agentActiveMs) * 100).toFixed(1) : '0.0';
                            const toolPercent = agentActiveMs > 0 ? ((sessionToolTime / agentActiveMs) * 100).toFixed(1) : '0.0';

                            return (
                                <Box flexDirection="column" borderStyle="round" paddingX={3} paddingY={1} borderColor={colors.borderMuted} width={Math.min(100, (stdout?.columns || 100) - 2)} marginTop={0} marginBottom={0}>
                                    <Box marginBottom={1}>
                                        <Text bold>{gradient(colors.logoGradient || ['blue', 'purple'])('Agent powering down. Goodbye!')}</Text>
                                    </Box>
                                    <Box flexDirection="column">
                                        <Text color={colors.text} bold underline>Interaction Summary</Text>
                                        <Box marginTop={1}>
                                            <Box width={20}><Text color={colors.secondary}>Session ID:</Text></Box>
                                            <Text color={colors.text}>{chatId}</Text>
                                        </Box>
                                        <Box>
                                            <Box width={20}><Text color={colors.secondary}>Tool Calls:</Text></Box>
                                            <Text color={colors.text}>{runtimeSession.toolSuccess + runtimeSession.toolFailure + runtimeSession.toolDenied} ( <Text color="green">✔ {runtimeSession.toolSuccess}</Text> <Text color="yellow">🛇 {runtimeSession.toolDenied}</Text> <Text color="red">✘ {runtimeSession.toolFailure}</Text> )</Text>
                                        </Box>
                                        <Box>
                                            <Box width={20}><Text color={colors.secondary}>Success Rate:</Text></Box>
                                            <Text color={colors.text}>{successRate}%</Text>
                                        </Box>
                                        <Box>
                                            <Box width={20}><Text color={colors.secondary}>Code Changes:</Text></Box>
                                            <Text color={colors.text}><Text color="green">+{runtimeSession.linesAdded}</Text> <Text color="red">-{runtimeSession.linesRemoved}</Text></Text>
                                        </Box>
                                        {sessionTotalTokens > 0 && (
                                            <>
                                                <Box>
                                                    <Box width={20}><Text color={colors.secondary}>Tokens Consumed:</Text></Box>
                                                    <Text color={colors.text}>{formatTokens(sessionTotalTokens)}</Text>
                                                </Box>
                                                {(runtimeSession?.cost || 0) > 0 && (
                                                    <Box marginLeft={2}>
                                                        <Box width={18}><Text color={colors.textMuted}>» Cost Estimate:</Text></Box>
                                                        <Text color={colors.success || "green"}>{(() => { const n = Number(runtimeSession.cost) || 0; if (n <= 0) return ''; if (n < 0.001) return '<$0.001'; return `$${n.toFixed(n < 0.01 ? 4 : 3)}`; })()}</Text>
                                                    </Box>
                                                )}
                                                <Box marginLeft={2}>
                                                    <Box width={18}><Text color={colors.textMuted}>» Input Tokens:</Text></Box>
                                                    <Text color={colors.text}>{formatTokens(sessionTotalTokens - sessionTotalCandidateTokens)}</Text>
                                                </Box>
                                                {sessionTotalCachedTokens > 0 && (
                                                    <Box marginLeft={4}>
                                                        <Box width={16}><Text color={colors.textMuted}>» Cached:</Text></Box>
                                                        <Text color={colors.text}>{formatTokens(sessionTotalCachedTokens)}</Text>
                                                    </Box>
                                                )}
                                                {sessionTotalCandidateTokens > 0 && (
                                                    <Box marginLeft={2}>
                                                        <Box width={18}><Text color={colors.textMuted}>» Output Tokens:</Text></Box>
                                                        <Text color={colors.text}>{formatTokens(sessionTotalCandidateTokens)}</Text>
                                                    </Box>
                                                )}
                                            </>
                                        )}
                                        {sessionImageCount > 0 && (
                                            <>
                                                <Box>
                                                    <Box width={20}><Text color={colors.secondary}>Images Made:</Text></Box>
                                                    <Text color={colors.text}>{sessionImageCount}</Text>
                                                </Box>
                                                <Box>
                                                    <Box width={20}><Text color={colors.secondary}>Image Credits:</Text></Box>
                                                    <Text color={colors.text}>{Number(((sessionImageCredits || 0) * 1000).toFixed(0))} credits</Text>
                                                </Box>
                                            </>
                                        )}
                                    </Box>

                                    <Box flexDirection="column" marginTop={1}>
                                        <Text color={colors.text} bold underline>Performance</Text>
                                        <Box marginTop={1}>
                                            <Box width={20}><Text color={colors.secondary}>Wall Time:</Text></Box>
                                            <Text color={colors.text}>{formatMsDuration(wallTimeMs)}</Text>
                                        </Box>
                                        <Box>
                                            <Box width={20}><Text color={colors.secondary}>Agent Active:</Text></Box>
                                            <Text color={colors.text}>{formatMsDuration(agentActiveMs)}</Text>
                                        </Box>
                                        <Box marginLeft={2}>
                                            <Box width={18}><Text color={colors.textMuted}>» API Time:</Text></Box>
                                            <Text color={colors.text}>{formatMsDuration(sessionApiTime)} ({apiPercent}%)</Text>
                                        </Box>
                                        <Box marginLeft={2}>
                                            <Box width={18}><Text color={colors.textMuted}>» Tool Time:</Text></Box>
                                            <Text color={colors.text}>{formatMsDuration(sessionToolTime)} ({toolPercent}%)</Text>
                                        </Box>
                                    </Box>
                                </Box>
                            );
                        })()}
                    </Box>
                </>
            )}
        </Box>
    );
}
