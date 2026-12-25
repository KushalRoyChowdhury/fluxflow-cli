import os from 'os';
import { DATA_DIR } from './paths.js';
import fs from 'fs';
import { structuredPatch } from 'diff';

export const LINE_ANCHOR_RE = /^\^[ \t]*(\d+)(?:[ \t]*(?:\.\.|[:-])[ \t]*(\d+))?[ \t]*\$$/;
export const isLineAnchor = (value) => typeof value === 'string' && LINE_ANCHOR_RE.test(value.trim());

export const flattenString = (str) => {
    if (typeof str !== 'string') return str;
    return str.length > 12 ? (str + '').replace('', '') : str;
};

/**
 * High-fidelity word wrapping that preserves indentation and whitespace.
 * ANSI-aware: does not count escape sequences in width calculation.
 */
export const wrapText = (text, width) => {
    if (!text) return '';
    const ansiRegex = /\x1B\[[0-?]*[ -/]*[@-~]/g;

    // Split by standard newline only, since processOutput already normalized it
    const sourceLines = text.split('\n');
    let finalLines = [];

    if (width <= 5) return text;

    // East Asian Width & Emoji 2-column wide check
    const getCharWidth = (cp) => {
        if (cp < 0x20 || (cp >= 0x7F && cp < 0xA0)) return 0;
        // Combining marks
        if ((cp >= 0x300 && cp <= 0x36F) || (cp >= 0x1DC0 && cp <= 0x1DFF) || (cp >= 0x20D0 && cp <= 0x20FF) || (cp >= 0xFE20 && cp <= 0xFE2F)) return 0;
        // Wide / Fullwidth ranges (CJK Ideographs, Hiragana, Katakana, Hangul, Fullwidth forms, Emojis)
        if (
            (cp >= 0x1100 && cp <= 0x115F) ||
            (cp >= 0x2329 && cp <= 0x232A) ||
            (cp >= 0x2E80 && cp <= 0x303E) ||
            (cp >= 0x3040 && cp <= 0xA4CF) ||
            (cp >= 0xAC00 && cp <= 0xD7A3) ||
            (cp >= 0xF900 && cp <= 0xFAFF) ||
            (cp >= 0xFE10 && cp <= 0xFE19) ||
            (cp >= 0xFE30 && cp <= 0xFE6F) ||
            (cp >= 0xFF00 && cp <= 0xFF60) ||
            (cp >= 0xFFE0 && cp <= 0xFFE6) ||
            (cp >= 0x1F300 && cp <= 0x1F64F) ||
            (cp >= 0x1F680 && cp <= 0x1F6FF) ||
            (cp >= 0x20000 && cp <= 0x3FFFD)
        ) {
            return 2;
        }
        return 1;
    };

    const getVisibleLength = (str) => {
        const clean = str.replace(ansiRegex, '');
        let len = 0;
        for (let i = 0; i < clean.length; i++) {
            const cp = clean.codePointAt(i);
            if (cp > 0xFFFF) i++; // Account for surrogate pairs
            len += getCharWidth(cp);
        }
        return len;
    };

    const sliceAnsiAware = (str, maxLen) => {
        let visibleCount = 0;
        let cutIdx = str.length;
        let inAnsi = false;

        for (let i = 0; i < str.length; i++) {
            if (str[i] === '\x1B' && str[i + 1] === '[') {
                inAnsi = true;
            }
            if (inAnsi) {
                if (str[i] === 'm' || (str[i] >= '@' && str[i] <= '~' && str[i] !== '[')) {
                    inAnsi = false;
                }
                continue;
            }
            const cp = str.codePointAt(i);
            if (cp > 0xFFFF) i++;
            const charW = getCharWidth(cp);
            if (visibleCount + charW > maxLen) {
                cutIdx = cp > 0xFFFF ? i - 1 : i;
                break;
            }
            visibleCount += charW;
            if (visibleCount >= maxLen) {
                cutIdx = i + 1;
                break;
            }
        }
        return { head: str.substring(0, cutIdx), tail: str.substring(cutIdx) };
    };

    sourceLines.forEach(sLine => {
        const visibleLength = getVisibleLength(sLine);

        if (visibleLength <= width) {
            finalLines.push(sLine);
            return;
        }

        // For lines that need wrapping, we split into words but preserve spaces
        const tokens = sLine.split(/(\s+)/);
        let currentLine = '';
        let currentVisibleLength = 0;

        const leadingSpaceMatch = sLine.match(/^(\s*)/);
        const indent = leadingSpaceMatch ? leadingSpaceMatch[1] : '';

        tokens.forEach((token) => {
            if (token.length === 0) return;

            let remainingToken = token;

            while (remainingToken.length > 0) {
                const tokenVisLen = getVisibleLength(remainingToken);

                if (currentVisibleLength + tokenVisLen <= width) {
                    currentLine += remainingToken;
                    currentVisibleLength += tokenVisLen;
                    break;
                }

                // Space exceeded: If we already have content on the line, flush it first
                if (currentLine.trim().length > 0) {
                    finalLines.push(currentLine.trimEnd());
                    const cappedIndent = indent.substring(0, Math.min(indent.length, 8));
                    currentLine = cappedIndent;
                    currentVisibleLength = getVisibleLength(currentLine);
                }

                // Threat situation: Single token/word (e.g. CJK text, uninterrupted string)
                // cannot fit into an empty/indented line because it exceeds max horizontal cells.
                const availableWidth = Math.max(1, width - currentVisibleLength);
                if (getVisibleLength(remainingToken) > availableWidth) {
                    const { head, tail } = sliceAnsiAware(remainingToken, availableWidth);
                    finalLines.push((currentLine + head).trimEnd());
                    const cappedIndent = indent.substring(0, Math.min(indent.length, 8));
                    currentLine = cappedIndent;
                    currentVisibleLength = getVisibleLength(currentLine);
                    remainingToken = tail;
                } else {
                    currentLine += remainingToken;
                    currentVisibleLength += getVisibleLength(remainingToken);
                    remainingToken = '';
                }
            }
        });

        if (currentLine.trimEnd().length > 0 || currentLine === indent) {
            finalLines.push(currentLine.trimEnd());
        }
    });

    return flattenString(finalLines.join('\n'));
};

/**
 * Fast, calibrated token estimator for streaming TPS calculation.
 * - In modern multilingual LLMs (Gemini, Llama 3, Qwen, DeepSeek), CJK averages ~1.8 to 2 chars per token (~0.55 tokens/char).
 * - Repeated/adjacent punctuation and symbols group together into composite tokens.
 */
export const estimateTokenCount = (str) => {
    if (!str) return 0;

    let count = 0;

    // 1. CJK / East Asian characters: average ~0.55 tokens per character across modern tokenizers
    const cjkMatches = str.match(/[\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/g);
    if (cjkMatches) {
        count += cjkMatches.length * 0.55;
    }

    // 2. Remove CJK characters to process remaining text
    const nonCjk = str.replace(/[\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/g, ' ');

    // 3. Count clustered symbols/punctuation (<, >, /, _, @, #, etc.) — adjacent symbols tokenize as single tokens
    const symbolClusters = nonCjk.match(/[<>/\._@#$%^&*+=`~|\\:;!?'"()\[\]{}-]+/g);
    if (symbolClusters) {
        count += symbolClusters.length;
    }

    // 4. Count alphanumeric word tokens
    const words = nonCjk.split(/[\s<>/\._@#$%^&*+=`~|\\:;!?'"()\[\]{}-]+/g).filter(Boolean);
    count += words.length;

    return Math.max(0.1, count);
};

/**
 * Splits streaming text chunks into fine-grained tokens for smooth progressive typewriter rendering.
 * - CJK characters are emitted individually so Japanese/Chinese streams smoothly character-by-character
 * - Code delimiters, symbols, and whitespace are preserved
 * - Alphanumeric words stay together
 */
export const splitTypewriterTokens = (str) => {
    if (!str) return [];
    // Captures:
    // 1. Single CJK characters / emojis
    // 2. Whitespace runs (\s+)
    // 3. Clustered symbols/punctuation
    // 4. Words
    const matches = str.match(/[\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]|\s+|[<>/\._@#$%^&*+=`~|\\:;!?'"()\[\]{}-]+|[^\s<>/\._@#$%^&*+=`~|\\:;!?'"()\[\]{}\-\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]+/g);
    return matches || [str];
};

/**
 * Formats token counts into human-readable strings (e.g., 1.5k, 2.1m)
 */
export const formatTokens = (tokens) => {
    if (!tokens && tokens !== 0) return '0.0k';
    const num = typeof tokens === 'string' ? parseFloat(tokens) : tokens;

    if (num >= 1000000) {
        return `${(num / 1000000).toFixed(1)}m`;
    } else if (num >= 1000) {
        return `${(num / 1000).toFixed(1)}k`;
    }
    return num.toString();
};

/**
 * Middle-truncates a string (usually a path) to fit within a maximum length.
 */
export const truncatePath = (p, maxLength = 40) => {
    // represent home dir by ~
    let data_dir = DATA_DIR.replaceAll('\\\\', '\\');
    // console.log('D - ' + data_dir + '\nP - ' + p);
    p = p.replace(os.homedir(), '~').replace(data_dir, 'FluxFlow').replaceAll('\\', '/');
    if (!p || p.length <= maxLength) return flattenString(p);
    const half = Math.floor((maxLength - 3) / 2);
    return flattenString(p.substring(0, half) + '...' + p.substring(p.length - half).replaceAll('\\', '/'));
};

export const parsePatchPairs = (args) => {
    const patchPairs = [];
    const indices = new Set();
    const replaceAll = args.replaceAll === true || String(args.replaceAll).toLowerCase() === 'true';

    Object.keys(args).forEach(key => {
        const m = key.match(/^(searchContent|search_content|replaceContent|replace_content|newContent|new_content|content_to_replace|content_to_add|searchBlock|search_block|newBlock|new_block)_?(\d+)?$/i);
        if (m) {
            const index = m[2] ? parseInt(m[2], 10) : 1;
            indices.add(index);
        }
    });

    const sortedIndices = Array.from(indices).sort((a, b) => a - b);
    const searchNames = ['searchContent', 'search_content', 'replaceContent', 'replace_content', 'content_to_replace', 'searchBlock', 'search_block'];
    const newNames = ['newContent', 'new_content', 'content_to_add', 'newBlock', 'new_block'];

    const getVal = (index, searchList, newList) => {
        let r, n;
        for (const name of searchList) {
            const keysToTry = index === 1
                ? [`${name}1`, name, `${name}_1`]
                : [`${name}${index}`, `${name}_${index}`];
            for (const k of keysToTry) {
                if (args[k] !== undefined) { r = args[k]; break; }
            }
            if (r !== undefined) break;
        }
        for (const name of newList) {
            const keysToTry = index === 1
                ? [`${name}1`, name, `${name}_1`]
                : [`${name}${index}`, `${name}_${index}`];
            for (const k of keysToTry) {
                if (args[k] !== undefined) { n = args[k]; break; }
            }
            if (n !== undefined) break;
        }
        return { r, n };
    };

    for (const i of sortedIndices) {
        const { r, n } = getVal(i, searchNames, newNames);
        if (r !== undefined && n !== undefined) {
            patchPairs.push({ replace: r, new: n });
        } else if (r !== undefined || n !== undefined) {
            return { error: `Mismatched replacement pair for index ${i}. Both replacement and new content must be provided.`, replaceAll };
        }
    }

    return { patchPairs, replaceAll };
};


export const applyPatches = (content, patches, options = {}) => {
    const replaceAll = typeof options === 'boolean' ? options : !!(options && options.replaceAll);
    let currentFileContent = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const strip = (t) => t.replace(/^```[\w]*\n?/, '').replace(/```\s*$/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    const splitLinesOf = (text) => text.split('\n');
    const leadingWsOf = (line) => /^[ \t]*/.exec(line)[0];
    const indentColsOf = (ws) => {
        let cols = 0;
        for (const ch of ws) cols += ch === '\t' ? 8 - (cols % 8) : 1;
        return cols;
    };

    // Detect the indentation style at the patch site (tab vs space, step width).
    // The style is taken from the anchor line and the matched lines only — a
    // tab-indented section elsewhere in the file must not force tabs onto a
    // space-indented (or YAML/template) region.
    const detectIndentStyle = (fileContent, originalMatch, anchorWs) => {
            const sampleLines = splitLinesOf(originalMatch).filter(l => l.trim() !== '');
            const localWs = [anchorWs, ...sampleLines.map(l => leadingWsOf(l))].filter(ws => ws !== '');
            const hasTab = (s) => s.includes('\t');
            if (localWs.some(hasTab)) {
                    return { tab: true, unit: '\t', cols: 8 };
            }

            const stepFrom = (widths) => {
                    const unique = [...new Set(widths.filter(w => w > 0))].sort((a, b) => a - b);
                    if (unique.length === 0) return 0;
                    let step = 0;
                    for (let i = 1; i < unique.length; i++) {
                            const d = unique[i] - unique[i - 1];
                            if (d > 0 && (step === 0 || d < step)) step = d;
                    }
                    return step || unique[0];
            };

            let unitCols = stepFrom(localWs.map(indentColsOf));
            if (unitCols === 0 || unitCols > 8) {
                    // No usable local indent info (anchor + matched lines are all at
                    // column 0). Infer from the file: a tab-dominated file keeps tabs,
                    // otherwise use its most frequent positive space width.
                    let tabLines = 0;
                    const widthCounts = new Map();
                    for (const line of fileContent ? splitLinesOf(fileContent) : []) {
                            if (line.trim() === '') continue;
                            const ws = leadingWsOf(line);
                            if (ws === '') continue;
                            if (hasTab(ws)) { tabLines++; continue; }
                            if (ws.length <= 8) widthCounts.set(ws.length, (widthCounts.get(ws.length) || 0) + 1);
                    }
                    let spaceLines = 0;
                    for (const count of widthCounts.values()) spaceLines += count;
                    if (tabLines > 0 && tabLines >= spaceLines) {
                            return { tab: true, unit: '\t', cols: 8 };
                    }
                    let bestWidth = 0;
                    for (const [w, count] of widthCounts) {
                            if (bestWidth === 0 || count > widthCounts.get(bestWidth) || (count === widthCounts.get(bestWidth) && w < bestWidth)) {
                                    bestWidth = w;
                            }
                    }
                    unitCols = bestWidth;
            }
            if (unitCols === 0 || unitCols > 8) unitCols = 4;
            return { tab: false, unit: ' '.repeat(unitCols), cols: unitCols };
    };

    // Uniform translation: every line keeps its relative depth and the block is
    // re-anchored onto the file line's indentation. Relative indentation is
    // semantic in Python/YAML block scalars, so it is never guessed or rescaled
    // unless the model's step divides the remaining width exactly.
    const adjustIndentation = (newText, originalMatch, leadingContext = '', fileContent = '') => {
        if (!newText || typeof originalMatch !== 'string') return newText;

        const newLines = splitLinesOf(newText);
        const modelFirst = newLines.find(l => l.trim() !== '');
        if (!modelFirst) return newLines.map(() => '').join('\n');

        const origLines = splitLinesOf(originalMatch);
        // Full indent of the file line where the match begins. When code sits
        // before the match on the same line, the match's own leading ws is not
        // line indentation and must not be added on top of the container's.
        const containerIndent = leadingWsOf(leadingContext ?? '');
        const ctxHasCode = (leadingContext ?? '').trim() !== '';
        const origLine0Indent = leadingWsOf(origLines[0]);
        const anchorWs = containerIndent + (ctxHasCode ? '' : origLine0Indent);

        const style = detectIndentStyle(fileContent, originalMatch, anchorWs);

        // Chop the model's own base indent (its first non-empty line).
        const chopCols = indentColsOf(leadingWsOf(modelFirst));

        // Model indent step = smallest positive step between its own lines.
        const modelWidths = newLines.filter(l => l.trim() !== '').map(l => indentColsOf(leadingWsOf(l)));
        let modelUnitCols = 0;
        for (let i = 1; i < modelWidths.length; i++) {
            const d = modelWidths[i] - modelWidths[i - 1];
            if (d > 0 && (modelUnitCols === 0 || d < modelUnitCols)) modelUnitCols = d;
        }

        const emitRest = (cols) => {
            if (cols <= 0) return '';
            if (modelUnitCols > 0 && cols % modelUnitCols === 0) {
                const levels = cols / modelUnitCols;
                return style.tab ? '\t'.repeat(levels) : style.unit.repeat(levels);
            }
            return ' '.repeat(cols);
        };

        return newLines.map((line, i) => {
            if (line.trim() === '') return '';
            const ws = leadingWsOf(line);
            const restCols = Math.max(0, indentColsOf(ws) - chopCols);
            const indent = i === 0 ? origLine0Indent : anchorWs;
            return indent + emitRest(restCols) + line.slice(ws.length);
        }).join('\n');
    };

    // Pre-match all patches in the original content
    const patchMatches = [];
    for (let i = 0; i < patches.length; i++) {
        const pair = patches[i];
        const rawReplace = (pair.replace || '').trim();
        const content_to_add = strip(pair.new || '');

        // Guard: empty or whitespace-only searchContent matches every position and shreds the file
        if (!rawReplace || rawReplace.length < 1) {
            patchMatches.push({
                index: i,
                success: false,
                error: `Block ${i + 1}: searchContent cannot be empty`
            });
            continue;
        }

        // --- LINE-ANCHORED PATCH SUPPORT (^startLine..endLine$, ^startLine-endLine$, or ^startLine:endLine$) ---
        const lineAnchorMatch = LINE_ANCHOR_RE.exec(rawReplace);
        if (lineAnchorMatch) {
            const startLine = Number(lineAnchorMatch[1]);
            const endLine = lineAnchorMatch[2] !== undefined ? Number(lineAnchorMatch[2]) : startLine;

            if (Number.isInteger(startLine) && Number.isInteger(endLine)) {
                const fileLines = currentFileContent.split('\n');

                if (startLine < 1 || startLine > fileLines.length || endLine < startLine || endLine > fileLines.length) {
                    patchMatches.push({
                        index: i,
                        success: false,
                        error: `Block ${i + 1}: Line range ^${startLine}..${endLine}$ out of bounds (file has ${fileLines.length} lines).`
                    });
                    continue;
                }

                const slicedLines = fileLines.slice(startLine - 1, endLine);
                const firstMatchContent = slicedLines.join('\n');

                let startPos = 0;
                for (let k = 0; k < startLine - 1; k++) {
                    startPos += fileLines[k].length + 1;
                }

                patchMatches.push({
                    index: i,
                    success: true,
                    startPos,
                    firstMatchContent,
                    content_to_add
                });
                continue;
            }
        }

        const content_to_replace = strip(pair.replace || '');

        if (content_to_replace === '' && content_to_add === '') {
            patchMatches.push({ index: i, success: false, error: `Block ${i + 1}: Empty replace and add content.` });
            continue;
        }

        const exactPattern = content_to_replace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        let matchRegex = null;

        let fuzzyMatch = false;
        if (content_to_replace !== '' && currentFileContent.includes(content_to_replace)) {
            matchRegex = new RegExp(exactPattern, 'g');
        } else {
            fuzzyMatch = true;
            const fuzzyLines = content_to_replace.split('\n').map(line => line.trim()).filter(line => line.length > 0)
                .map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));

            if (fuzzyLines.length > 0) {
                const fuzzyPattern = fuzzyLines.join('\\s+');
                try { matchRegex = new RegExp(fuzzyPattern, 'g'); } catch (e) { matchRegex = new RegExp(exactPattern, 'g'); }
            } else {
                matchRegex = new RegExp(exactPattern, 'g');
            }
        }

        let matches = [...currentFileContent.matchAll(matchRegex)];

        if (matches.length === 0) {
            patchMatches.push({ index: i, success: false, error: `Block ${i + 1}: Could not find match.` });
            continue;
        }
        if (matches.length > 1 && !replaceAll) {
            patchMatches.push({ index: i, success: false, error: `Block ${i + 1}: Found ${matches.length} matches (must be unique or use replaceAll: true if sure).` });
            continue;
        }

        for (const matchItem of matches) {
            let startPos = matchItem.index;
            let firstMatchContent = matchItem[0];
            if (fuzzyMatch) {
                // Fuzzy regexes mangle indentation (\s* eats real newlines/
                // leading ws), so the adjuster gets fabricated context. Re-slice
                // the match from the FILE so indentation is real. Snap startPos
                // back to line start ONLY when the skipped prefix is pure
                // whitespace — never eat real code on the same line.
                const lineStart = currentFileContent.lastIndexOf('\n', startPos) + 1;
                const prefix = currentFileContent.slice(lineStart, startPos);
                if (/^\s*$/.test(prefix) && prefix.length > 0) startPos = lineStart;
                // Span must reach the ORIGINAL match end — snapping start back
                // extends the span by the same prefix length.
                const matchEnd = matchItem.index + firstMatchContent.length;
                firstMatchContent = currentFileContent.slice(startPos, matchEnd);
            }
            patchMatches.push({
                index: i,
                success: true,
                startPos,
                firstMatchContent,
                content_to_add
            });
        }
    }

    // Identify and mark overlapping patches
    const successful = patchMatches.filter(m => m.success).sort((a, b) => a.startPos - b.startPos);
    for (let j = 0; j < successful.length - 1; j++) {
        const curr = successful[j];
        const next = successful[j + 1];
        if (curr.startPos + curr.firstMatchContent.length > next.startPos) {
            curr.success = false;
            curr.error = `Block ${curr.index + 1}: Overlaps with another block.`;
            next.success = false;
            next.error = `Block ${next.index + 1}: Overlaps with another block.`;
        }
    }

    // Now execute/apply them in ascending order of startPos
    const resultsMap = new Map();
    let finalContent = currentFileContent;
    let charOffset = 0;
    let lineOffset = 0;

    const toApply = patchMatches.filter(m => m.success).sort((a, b) => a.startPos - b.startPos);

    for (const match of toApply) {
        const originalStartPos = match.startPos;
        const originalStartLine = currentFileContent.substring(0, originalStartPos).split('\n').length;

        const finalStartPos = originalStartPos + charOffset;
        const finalStartLine = originalStartLine + lineOffset;

        const lineStart = finalContent.lastIndexOf('\n', finalStartPos) + 1;
        const leadingContext = finalContent.substring(lineStart, finalStartPos);

        const finalReplacement = adjustIndentation(match.content_to_add, match.firstMatchContent, leadingContext, currentFileContent);

        const allLines = finalContent.split('\n');
        const contextBefore = [];
        for (let j = Math.max(0, finalStartLine - 4); j < finalStartLine - 1; j++) {
            contextBefore.push({ num: j + 1, text: allLines[j] });
        }
        const patchOldLines = match.firstMatchContent.split('\n');
        const contextAfter = [];
        const patchEndLineIdx = finalStartLine + patchOldLines.length - 1;
        for (let j = patchEndLineIdx; j < Math.min(allLines.length, patchEndLineIdx + 3); j++) {
            contextAfter.push({ num: j + 1, text: allLines[j] });
        }

        resultsMap.set(match, {
            success: true,
            index: match.index,
            oldContent: match.firstMatchContent,
            newContent: finalReplacement,
            originalStartLine,
            finalStartLine,
            contextBefore,
            contextAfter
        });

        // Apply replacement in finalContent
        finalContent = finalContent.substring(0, finalStartPos) + finalReplacement + finalContent.substring(finalStartPos + match.firstMatchContent.length);

        // Update offsets
        charOffset += finalReplacement.length - match.firstMatchContent.length;
        lineOffset += finalReplacement.split('\n').length - match.firstMatchContent.split('\n').length;
    }

    const results = [];
    for (let i = 0; i < patches.length; i++) {
        const matchesForI = toApply.filter(m => m.index === i);
        if (matchesForI.length > 0) {
            for (const match of matchesForI) {
                if (resultsMap.has(match)) {
                    results.push(resultsMap.get(match));
                }
            }
        } else {
            const failedMatch = patchMatches.find(m => m.index === i);
            results.push({
                success: false,
                error: failedMatch ? failedMatch.error : `Block ${i + 1}: Unknown error.`
            });
        }
    }

    const noMatchFailures = results.filter(r => !r.success && r.error && r.error.includes("Could not find match"));
    if (noMatchFailures.length === 1) {
        noMatchFailures[0].error += " (Use Line Anchor or Run tool safely if search string fails)";
    } else if (noMatchFailures.length > 1) {
        const lastNoMatch = noMatchFailures[noMatchFailures.length - 1];
        lastNoMatch.error += "\n  (Tip: Use Line Anchor or Run tool safely if search string fails)";
    }

    return { content: finalContent, results };
};

/**
 * Computes structured line stats (+added, -removed) directly from structured patch hunks
 */
export const computeStructuredPatchStats = (originalContent, finalContent) => {
    if (originalContent === finalContent) return { added: 0, removed: 0 };
    const patch = structuredPatch('', '', originalContent || '', finalContent || '', '', '', { context: 3 });
    if (!patch || !patch.hunks || patch.hunks.length === 0) {
        return { added: 0, removed: 0 };
    }
    let added = 0;
    let removed = 0;
    for (const hunk of patch.hunks) {
        for (const line of hunk.lines) {
            if (line[0] === '+') added++;
            else if (line[0] === '-') removed++;
        }
    }
    return { added, removed };
};

export const generateHighFidelityDiff = (originalContent, finalContent, patchResults, threshold = 8, compressToolResults = false) => {
    if (originalContent === finalContent) return "";

    const allLinesOriginal = (originalContent || '').split(/\r?\n/);
    const allLinesFinal = (finalContent || '').split(/\r?\n/);

    const maxLineNum = Math.max(allLinesOriginal.length, allLinesFinal.length, 1);
    const gutterWidth = Math.max(4, String(maxLineNum).length);
    const fmtNum = (num) => String(num).padStart(gutterWidth, ' ');

    let diffText = `[DIFF_START]\n`;
    const separatorLine = '═'.repeat(88);

    // Compute exact structured patch between original and final content
    const patch = structuredPatch('', '', originalContent || '', finalContent || '', '', '', { context: 3 });

    if (!patch || !patch.hunks || patch.hunks.length === 0) {
        return "";
    }

    patch.hunks.forEach((hunk, hIdx) => {
        let addedCount = 0;
        let removedCount = 0;
        for (const line of hunk.lines) {
            if (line[0] === '+') addedCount++;
            else if (line[0] === '-') removedCount++;
        }

        const parts = [];
        if (addedCount > 0) parts.push(`+${addedCount}`);
        if (removedCount > 0) parts.push(`-${removedCount}`);
        const hunkHeader = `@@ ${parts.join(' ')} @@`;
        diffText += `[UI_CONTEXT] ${hunkHeader}\n`;

        let oldLineIdx = hunk.oldStart;
        let newLineIdx = hunk.newStart;

        for (const line of hunk.lines) {
            const marker = line[0];
            const text = line.slice(1);

            if (marker === ' ') {
                diffText += `[UI_CONTEXT] ${fmtNum(newLineIdx)} |${text}\n`;
                oldLineIdx++;
                newLineIdx++;
            } else if (marker === '-') {
                diffText += `-${fmtNum(oldLineIdx)} |${text}\n`;
                oldLineIdx++;
            } else if (marker === '+') {
                diffText += `+${fmtNum(newLineIdx)} |${text}\n`;
                newLineIdx++;
            }
        }
    });

    if (compressToolResults) {
        const header = `[DIFF_START]\n`;
        const body = diffText.substring(header.length);
        const sep = `[UI_CONTEXT] ${separatorLine}\n`;
        const blocks = body.split(sep);
        const processedBlocks = blocks.map(block => {
            const lines = block.split('\n').filter(l => l.trim() !== '');
            if (lines.length > 120) {
                return `[[VERIFIED]]\n${block}\n[[/VERIFIED]]`;
            }
            return block;
        });
        diffText = header + processedBlocks.join(sep);
    }

    diffText += `[DIFF_END]`;
    return flattenString(diffText);
};

export const parseLineInfo = (l) => {
    if (!l) return null;
    const clean = l.replace('[UI_CONTEXT]', '').replace(/\r/g, '');

    // Check formatting indicators
    const isR = clean.startsWith('-');
    const isA = clean.startsWith('+');

    // Slice away the prefix symbol if it exists, otherwise keep it clean
    let rest = (isR || isA) ? clean.substring(1) : clean;

    const splitIdx = rest.indexOf('|');

    // Extract gutter values cleanly
    const num = splitIdx !== -1 ? flattenString(rest.substring(0, splitIdx).trim()) : '';
    const content = splitIdx !== -1 ? flattenString(rest.substring(splitIdx + 1)) : flattenString(rest);

    return { isR, isA, num, content };
};

export const getSimilarity = (s1, s2) => {
    if (!s1 && !s2) return 1.0;
    if (!s1 || !s2) return 0.0;

    const l1 = s1.length;
    const l2 = s2.length;

    // Optimisation: Make sure s2 is the shorter string to save space/time
    let str1 = s1;
    let str2 = s2;
    if (l1 < l2) {
        str1 = s2;
        str2 = s1;
    }

    const n = str1.length;
    const m = str2.length;

    const prevRow = new Int32Array(m + 1);
    const currRow = new Int32Array(m + 1);

    for (let j = 0; j <= m; j++) {
        prevRow[j] = j;
    }

    for (let i = 1; i <= n; i++) {
        currRow[0] = i;
        const char1 = str1[i - 1];
        for (let j = 1; j <= m; j++) {
            if (char1 === str2[j - 1]) {
                currRow[j] = prevRow[j - 1];
            } else {
                currRow[j] = Math.min(prevRow[j], currRow[j - 1], prevRow[j - 1]) + 1;
            }
        }
        // Copy currRow to prevRow for next iteration
        prevRow.set(currRow);
    }

    const dist = prevRow[m];
    const maxLen = Math.max(l1, l2);
    if (maxLen === 0) return 1.0;
    return 1.0 - dist / maxLen;
};


export const alignChangeGroup = (group) => {
    const removals = [];
    const additions = [];

    group.forEach((item, index) => {
        if (item.parsed.isR) {
            removals.push({ index, content: item.parsed.content });
        } else if (item.parsed.isA) {
            additions.push({ index, content: item.parsed.content });
        }
    });

    const N = removals.length;
    const M = additions.length;
    if (N === 0 || M === 0) return;

    const dp = Array.from({ length: N + 1 }, () => Array(M + 1).fill(0));
    const choices = Array.from({ length: N + 1 }, () => Array(M + 1).fill(''));

    for (let i = 1; i <= N; i++) choices[i][0] = 'up';
    for (let j = 1; j <= M; j++) choices[0][j] = 'left';

    const simMatrix = Array.from({ length: N }, () => Array(M).fill(0));
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < M; j++) {
            simMatrix[i][j] = getSimilarity(removals[i].content.trim(), additions[j].content.trim());
        }
    }

    for (let i = 1; i <= N; i++) {
        for (let j = 1; j <= M; j++) {
            const matchScore = simMatrix[i - 1][j - 1];
            const score = matchScore >= 0.2 ? matchScore : -10;

            const diag = dp[i - 1][j - 1] + score;
            const up = dp[i - 1][j];
            const left = dp[i][j - 1];

            if (diag >= up && diag >= left) {
                dp[i][j] = diag;
                choices[i][j] = 'diag';
            } else if (up >= left) {
                dp[i][j] = up;
                choices[i][j] = 'up';
            } else {
                dp[i][j] = left;
                choices[i][j] = 'left';
            }
        }
    }

    let i = N;
    let j = M;
    while (i > 0 || j > 0) {
        if (choices[i][j] === 'diag') {
            const matchScore = simMatrix[i - 1][j - 1];
            if (matchScore >= 0.2) {
                const rIdx = removals[i - 1].index;
                const aIdx = additions[j - 1].index;
                group[rIdx].pairContent = group[aIdx].parsed.content;
                group[aIdx].pairContent = group[rIdx].parsed.content;
            }
            i--;
            j--;
        } else if (choices[i][j] === 'up') {
            i--;
        } else {
            j--;
        }
    }
};

const blocksCache = new Map();
const streamingBlocksCache = new Map();

const MAX_CACHE_SIZE = 200;
const CHUNK_SIZE = 5; // Lines per Static batch (active buffer ≤ CHUNK_SIZE lines)

// Hoisted to module scope — avoids recreating a closure on every streaming tick
const indexBlockIntoMap = (b, map) => {
    map.set(b.key, b);
    if (b.type === 'chunk' && b.blocks) b.blocks.forEach(sub => indexBlockIntoMap(sub, map));
};

export const parseMessageToBlocks = (msg, columns) => {
    if (!msg) return { completed: [], active: [] };
    // Cache key includes workedDuration — prevents stale cache hits when duration is set post-parse
    const cacheKey = `${msg.id}-${msg.text?.length || 0}-${columns}-${msg.isStreaming}-${msg.workedDuration || 0}`;
    if (!msg.isStreaming && blocksCache.has(cacheKey)) {
        return blocksCache.get(cacheKey);
    }
    const text = flattenString(cleanSignals(msg.text || '', msg.role));

    const streamCacheKey = `${msg.id}-${columns}`;
    let cachedBlocks = new Map();
    if (msg.isStreaming) {
        const cached = streamingBlocksCache.get(streamCacheKey);
        if (cached && text.startsWith(cached.text)) {
            cachedBlocks = cached.blocksMap;
        }
    }

    const getBlock = (key, type, textContent, extra = {}) => {
        const existing = cachedBlocks.get(key);
        if (
            existing &&
            existing.text === textContent &&
            existing.type === type &&
            !!existing.isActiveBlock === !!extra.isActiveBlock &&
            !!existing.isStreaming === !!extra.isStreaming &&
            existing.pairContent === extra.pairContent
        ) {
            return existing;
        }

        // V8 Memory Leak Fix: Flatten strings so cached blocks don't retain the giant growing streaming strings.
        const flatText = flattenString(textContent);

        const flatExtra = { ...extra };
        if (typeof flatExtra.pairContent === 'string') {
            flatExtra.pairContent = flattenString(flatExtra.pairContent);
        }
        if (Array.isArray(flatExtra.wrappedLines)) {
            flatExtra.wrappedLines = flatExtra.wrappedLines.map(flattenString);
        }

        return {
            key,
            isStreamingMsg: !!msg.isStreaming,
            workedDuration: msg.workedDuration,
            type,
            text: flatText,
            msg: type === 'full-message' ? msg : undefined, // Only full-message requires role/meta checks
            ...flatExtra
        };
    };

    if (text.includes('- Content Preview:')) {
        let extension = '';
        const fileMatch = text.match(/File\s+\[(.*?)\]/i);
        if (fileMatch) {
            extension = fileMatch[1].split('.').pop().toLowerCase();
        }

        const mainParts = text.split('- Content Preview:');
        const contentPart = mainParts[1] || '';
        const footerMarker = '<system> Check the content preview for verification </system>';
        let content = contentPart.split(footerMarker)[0]?.trim() || '';
        content = content.replace(/\n\s*\[Note:\s*'~'\s*resolved\s*to\s*user\s*home\s*directory[\s\S]*?\]\s*$/, '').trimEnd();

        const codeLines = content.split('\n').map(l => l.replace(/\r$/, ''));
        const gutterWidth = String(codeLines.length).length;

        const completedBlocks = [];
        let activeBlock = null;
        let writeChunk = [];

        const flushWrite = () => {
            if (!writeChunk.length) return;
            const batch = writeChunk;
            writeChunk = [];  // fresh array; old one handed off — no spread needed
            completedBlocks.push(batch.length === 1 ? batch[0] : {
                key: `${batch[0].key}-chunk`, type: 'chunk', blocks: batch
            });
        };

        const innerWidth = columns - (gutterWidth + 6);
        codeLines.forEach((line, idx) => {
            const isLast = idx === codeLines.length - 1;
            const wrappedLines = wrapText(line, innerWidth).split('\n');
            const block = getBlock(`${msg.id || Date.now()}-write-line-${idx}`, 'write-line', line, {
                gutterWidth, lineNum: idx + 1, isFirstLine: idx === 0, isLastLine: isLast, extension, wrappedLines
            });
            if (isLast && msg.isStreaming) {
                flushWrite();
                activeBlock = block;
            } else {
                writeChunk.push(block);
                if (writeChunk.length >= CHUNK_SIZE) flushWrite();
            }
        });
        flushWrite();

        return { completed: completedBlocks, active: activeBlock ? [activeBlock] : [] };
    }

    // SCENARIO: Surgical Diff [DIFF_START]
    // If [DIFF_START] is wrapped in backticks/code fences or inside a tool's result preview, treat it as standard text.
    const diffIndex = text.indexOf('[DIFF_START]');
    const isDiffMarkerActive = diffIndex !== -1 && !isInsideBacktick(text, diffIndex) && !text.includes('- Content Preview:');

    if (isDiffMarkerActive) {
        const match = text.match(/\[DIFF_START\]([\s\S]*?)(?:\[DIFF_END\]|$)/);
        const diffBody = match ? match[1].trim() : '';
        const diffLines = diffBody.split('\n').map(l => l.replace(/\r$/, ''));

        const parsedLines = diffLines.map(line => ({ line, parsed: parseLineInfo(line), pairContent: null }));

        let currentGroup = [];
        for (let i = 0; i < parsedLines.length; i++) {
            const item = parsedLines[i];
            if (item.parsed && (item.parsed.isR || item.parsed.isA)) {
                currentGroup.push(item);
            } else {
                if (currentGroup.length > 0) { alignChangeGroup(currentGroup); currentGroup = []; }
            }
        }
        if (currentGroup.length > 0) alignChangeGroup(currentGroup);

        const completedBlocks = [];
        let activeBlock = null;
        let diffChunk = [];

        const flushDiff = () => {
            if (!diffChunk.length) return;
            const batch = diffChunk;
            diffChunk = [];  // fresh array; old one handed off — no spread needed
            completedBlocks.push(batch.length === 1 ? batch[0] : {
                key: `${batch[0].key}-chunk`, type: 'chunk', blocks: batch
            });
        };

        diffLines.forEach((line, i) => {
            const isLast = i === diffLines.length - 1;
            const parsed = parsedLines[i].parsed;
            let wrappedLines = null;
            if (parsed) {
                wrappedLines = wrapText(parsed.content, columns - 17).split('\n');
            }
            const block = getBlock(`${msg.id || Date.now()}-diff-${i}`, 'diff-line', line, {
                isFirstLine: i === 0, isLastLine: isLast, pairContent: parsedLines[i].pairContent, wrappedLines
            });
            if (isLast && msg.isStreaming) {
                flushDiff();
                activeBlock = block;
            } else {
                diffChunk.push(block);
                if (diffChunk.length >= CHUNK_SIZE) flushDiff();
            }
        });
        flushDiff();

        return { completed: completedBlocks, active: activeBlock ? [activeBlock] : [] };
    }

    // If it's a system message, special record, user message, it's a single completed block
    if (msg.role === 'system' || msg.isLogo || msg.isHelpRecord || msg.isTerminalRecord || msg.isHomeWarning || msg.isImageStats || msg.isAskRecord || msg.isAboutRecord || msg.isUpdateNotification || msg.role === 'user') {
        // Drop empty system messages (e.g. hidden internal error messages or empty tool results)
        if (!text && !msg.isLogo && !msg.isHelpRecord && !msg.isTerminalRecord && !msg.isHomeWarning && !msg.isImageStats && !msg.isAskRecord && !msg.isAboutRecord && !msg.isUpdateNotification) {
            const emptyResult = { completed: [], active: [] };
            blocksCache.set(cacheKey, emptyResult);
            return emptyResult;
        }
        return {
            completed: [getBlock(`${msg.id || Date.now()}-full`, 'full-message', text)],
            active: []
        };
    }

    // It is a think or agent message (either streaming or completed)
    // Early exit: if cleanSignals stripped everything (e.g. tool-call-only messages), don't emit any blocks.
    // Without this, "".split('\n') produces [''], which enqueues one empty agent-line → a blank rendered line.
    if (!text && !msg.isStreaming) {
        const emptyResult = { completed: [], active: [] };
        blocksCache.set(cacheKey, emptyResult);
        return emptyResult;
    }

    const completedBlocks = [];
    let activeBlock = null;

    // ── Chunk-batching infrastructure ────────────────────────────────────────
    // Per-line blocks are batched into groups of CHUNK_SIZE before being committed
    // to Static, reducing total block count and React reconciler work.
    let pendingChunk = [];
    let pendingChunkType = null;

    const flushPending = () => {
        if (!pendingChunk.length) return;
        const batch = pendingChunk;
        pendingChunk = [];  // fresh array; old one handed off — no spread needed
        pendingChunkType = null;
        completedBlocks.push(batch.length === 1 ? batch[0] : {
            key: `${msg.id || 'x'}-chunk-${batch[0].key}`,
            type: 'chunk',
            blocks: batch
        });
    };

    // Enqueue a per-line block. Flushes on type change or when CHUNK_SIZE is reached.
    const enqueue = (block, isLastOfMessage = false) => {
        if (pendingChunkType !== null && pendingChunkType !== block.type) flushPending();
        pendingChunk.push(block);
        pendingChunkType = block.type;
        if (pendingChunk.length >= CHUNK_SIZE) {
            if (msg.isStreaming && isLastOfMessage) return;
            flushPending();
        }
    };
    // ─────────────────────────────────────────────────────────────────────────

    const wrapWidth = Math.max(20, (columns || 80) - 6);
    const thinkWrapWidth = Math.max(20, (columns || 80) - 8);

    if (msg.role === 'think') {
        completedBlocks.push(getBlock(`${msg.id}-header`, 'think-header', '', { duration: msg.duration }));
        const rawLines = text.split('\n');
        const lines = [];
        rawLines.forEach(l => {
            const wrapped = wrapText(l, thinkWrapWidth);
            wrapped.split('\n').forEach(wl => lines.push(wl));
        });
        lines.forEach((line, idx) => {
            const isLast = idx === lines.length - 1;
            enqueue(getBlock(`${msg.id}-${idx}`, 'think-line', line, {}), isLast);
        });
        if (!msg.isStreaming) {
            flushPending();
            completedBlocks.push({ key: `${msg.id}-footer-padding`, type: 'think-footer-padding', text: '' });
        }
    } else {
        const rawLines = text.split('\n');
        let inTable = false;
        let tableLines = [];
        let inCodeBlock = false;
        let currentLang = '';
        let codeLineNum = 0;
        let codeStartIdx = 0;

        const lines = [];
        rawLines.forEach(l => {
            const trimmed = l.trim();
            if (trimmed.startsWith('```')) {
                inCodeBlock = !inCodeBlock;
                lines.push(l);
            } else if (inCodeBlock || trimmed.startsWith('|')) {
                lines.push(l);
            } else {
                const wrapped = wrapText(l, wrapWidth);
                wrapped.split('\n').forEach(wl => lines.push(wl));
            }
        });

        inCodeBlock = false;

        lines.forEach((line, idx) => {
            const isLast = idx === lines.length - 1;
            const isTableRow = line.trim().startsWith('|');
            const isCodeBlockMarker = line.trim().startsWith('```');

            if (inCodeBlock) {
                if (isCodeBlockMarker) {
                    inCodeBlock = false;
                    enqueue(getBlock(`${msg.id}-code-close-${codeStartIdx}`, 'code-fence-close', '', {}), isLast);
                } else {
                    codeLineNum++;
                    enqueue(getBlock(`${msg.id}-code-line-${idx}`, 'code-line', line, { lineNum: codeLineNum, lang: currentLang }), isLast);
                }
            } else if (isCodeBlockMarker) {
                inCodeBlock = true;
                codeStartIdx = idx;
                codeLineNum = 0;
                currentLang = line.trim().replace(/^```/, '').trim();
                enqueue(getBlock(`${msg.id}-code-open-${idx}`, 'code-fence-open', currentLang, {}), isLast);
            } else if (isTableRow) {
                if (!inTable) {
                    inTable = true;
                    tableLines = [];
                }
                tableLines.push(line);

                // When we have at least 2 lines (header + separator), we emit the header block
                if (tableLines.length === 2) {
                    const headerLine = tableLines[0];
                    const rawParts = headerLine.split('|');
                    if (rawParts[0] !== undefined && rawParts[0].trim() === '') rawParts.shift();
                    if (rawParts.length > 0 && rawParts[rawParts.length - 1].trim() === '') rawParts.pop();
                    const colHeaders = rawParts.map(c => c.trim());
                    enqueue(getBlock(`${msg.id}-table-hdr-${idx}`, 'table-header', headerLine, { colHeaders, colCount: colHeaders.length }), isLast);
                } else if (tableLines.length > 2) {
                    // Subsequent data rows stream line-by-line to Static
                    const rawParts = line.split('|');
                    if (rawParts[0] !== undefined && rawParts[0].trim() === '') rawParts.shift();
                    if (rawParts.length > 0 && rawParts[rawParts.length - 1].trim() === '') rawParts.pop();
                    const cells = rawParts.map(c => c.trim());
                    const firstHeader = tableLines[0].split('|');
                    if (firstHeader[0] !== undefined && firstHeader[0].trim() === '') firstHeader.shift();
                    if (firstHeader.length > 0 && firstHeader[firstHeader.length - 1].trim() === '') firstHeader.pop();
                    const colHeaders = firstHeader.map(c => c.trim());
                    const colCount = Math.max(1, colHeaders.length);
                    enqueue(getBlock(`${msg.id}-table-row-${idx}`, 'table-row', line, { cells, colHeaders, colCount, rowIndex: tableLines.length - 3 }), isLast);
                }

                // Only emit table-close if the message is NOT streaming or this was guaranteed the last line of the finished message
                if (isLast && !msg.isStreaming) {
                    flushPending();
                    enqueue(getBlock(`${msg.id}-table-end-${idx}`, 'table-close', '', {}), true);
                }
            } else {
                if (inTable) {
                    enqueue(getBlock(`${msg.id}-table-end-${idx}`, 'table-close', '', {}), isLast);
                    inTable = false;
                    tableLines = [];
                }
                enqueue(getBlock(`${msg.id}-${idx}`, 'agent-line', line, {}), isLast);
            }
        });

        if (!msg.isStreaming && msg.workedDuration) {
            flushPending();
            completedBlocks.push(getBlock(`${msg.id}-worked-duration`, 'worked-duration', ''));
        }
    }

    // Finalize: trailing pending chunk → activeBlock if streaming, else flush to completed
    if (msg.isStreaming && pendingChunk.length > 0) {
        // pendingChunk goes out of scope here — assign directly, no spread needed
        activeBlock = pendingChunk.length === 1 ? pendingChunk[0] : {
            key: `${msg.id || 'x'}-chunk-active-${pendingChunk[0].key}`,
            type: 'chunk',
            blocks: pendingChunk
        };
    } else {
        flushPending();
    }

    const result = {
        completed: completedBlocks,
        active: activeBlock ? [activeBlock] : []
    };
    if (!msg.isStreaming) {
        blocksCache.set(cacheKey, result);
        if (blocksCache.size > MAX_CACHE_SIZE) {
            const firstKey = blocksCache.keys().next().value;
            blocksCache.delete(firstKey);
        }
        streamingBlocksCache.delete(streamCacheKey);
    } else {
        // Index both top-level blocks and chunk sub-blocks for getBlock cache hits
        const blocksMap = new Map();
        completedBlocks.forEach(b => indexBlockIntoMap(b, blocksMap));
        if (activeBlock) indexBlockIntoMap(activeBlock, blocksMap);
        streamingBlocksCache.set(streamCacheKey, { text, blocksMap });
        if (streamingBlocksCache.size > MAX_CACHE_SIZE) {
            const firstKey = streamingBlocksCache.keys().next().value;
            streamingBlocksCache.delete(firstKey);
        }
    }
    return result;
};

export const TOOL_LABELS = {

    // DEPRECATED LABELS

    // 'write_file': 'WriteFile',
    // 'update_file': 'UpdateFile',
    // 'read_folder': 'ReadFolder',
    // 'view_file': 'ViewFile',
    // 'exec_command': 'ExecuteCommand',
    // 'web_search': 'WebSearch',
    // 'web_scrape': 'ReadSite',
    // 'search_keyword': 'SearchKeyword',
    // 'write_pdf': 'CreatePDF',
    // 'write_docx': 'CreateDocument',
    // 'generate_image': 'GenerateImage',

    // // PascalCase Support
    // 'WriteFile': 'WriteFile',
    // 'PatchFile': 'PatchFile',
    // 'ReadFolder': 'ReadFolder',
    // 'ReadFile': 'ReadFile',
    // 'Run': 'RunCommand',
    // 'WebSearch': 'WebSearch',
    // 'WebScrape': 'WebScrape',
    // 'SearchKeyword': 'SearchKeyword',
    // 'WritePDF': 'WritePDF',
    // 'WriteDoc': 'WriteDoc',
    // 'Memory': 'Memory',
    // 'Chat': 'Chat',
    // 'GenerateImage': 'GenerateImage'
};

// ============================================================================
// PRE-COMPILED REGEXES
// Hoisted out of cleanSignals to prevent V8 from re-compiling during stream GC
// ============================================================================
const REGEX_INITIAL_TOOL = /(\r?\n){2}(?=\[?(?:tool:(?:functions\.)?|tool\.functions|action:(?:functions\.)?|action:|action\.functions|\s*turn\s*:))/gi;
// Helper: returns true when `idx` in `str` falls inside a backtick code block or inline code span
export const isInsideBacktick = (str, idx) => {
    let inFence = false;
    let inInlineCode = false;
    let i = 0;
    while (i < idx) {
        if (str.startsWith('```', i)) {
            inFence = !inFence;
            i += 3;
            continue;
        }
        if (inFence) {
            i++;
            continue;
        }
        if (str[i] === '\n') {
            inInlineCode = false;
            i++;
            continue;
        }
        if (str[i] === '`' && (i === 0 || str[i - 1] !== '\\')) {
            inInlineCode = !inInlineCode;
        }
        i++;
    }
    if (inFence) return true;
    if (inInlineCode) {
        // Ensure there is a matching closing backtick on the current line
        const nextNewline = str.indexOf('\n', idx);
        const lineEnd = nextNewline === -1 ? str.length : nextNewline;
        const restOfLine = str.substring(idx, lineEnd);
        if (restOfLine.includes('`')) return true;
    }
    return false;
};
const REGEX_DSML_CALLS = /<\s*[｜|]+\s*DSML\s*[｜|]+\s*(calls|function_calls|tool_calls|invoke|parameter)\b[\s\S]*?(?:<\/\s*[｜|]+\s*DSML\s*[｜|]+\s*\1\s*>|$)/gi;
const REGEX_DSML_STRAY = /(?:<\/?\s*[｜|]+\s*DSML\b|[｜|]+\s*DSML\s*[｜|]+)[^>\r\n]*(?:>|$)/gi;
const REGEX_DSML_PARTIAL_EOF = /<\/?\s*[｜|]+(?:\s*D(?:S(?:M(?:L)?)?)?)?$/i;
const REGEX_CLEAN_SIGNALS = /<system>[\s\S]*?<\/system>|<answer>[\s\S]*?(?:<\/answer>|$)|\[(?:TOOL|ACTION) RESULTS?\]:?\s*|\[\s*turn\s*:\s*(continue|finish)\s*\]|\[\[END\]\]|\[\s*turn\s*:?.*?$|\n\s*turn\s*:?.*?$|\[\s*(?:turn|TOOL|ACTION).*?$|\n\nResponded on .*|\n\n\[Prompted on: .*\]|@\[TerminalName:.*?, ProcessId:.*?\]/gm;
const REGEX_ARROWS_ALL = /(\$?\\?\/?\\rightarrow\$?|\$\\rightarrow\$)|(\$?\\?\/?\\leftarrow\$?|\$\\leftarrow\$)|(\$?\\?\/?\\uparrow\$?|\$\\uparrow\$)|(\$?\\?\/?\\downarrow\$?|\$\\downarrow\$)|(\$?\\?\/?\\leftrightarrow\$?|\$\\leftrightarrow\$)/gi;
const REGEX_TOOLS = /\b(write_file|update_file|read_folder|view_file|exec_command|web_search|web_scrape|search_keyword|write_pdf|write_docx|generate_image)\b/gi;

// Set to true for models that wrap tool calls in backticks so the backtick-skip logic is bypassed.
export let bypassBacktick = false;

export const cleanSignals = (text, role = 'agent') => {
    if (!text) return text;

    const isThinkRole = role === true || role === 'think';
    const isAgentRole = role === false || role === 'agent';

    let normalizedText = text
        .replace(/<\|channel>thought/gi, '<thoughts>')
        .replace(/<channel\|>/gi, '</thoughts>');

    if (isThinkRole) {
        return normalizedText
            .replace(/^<thoughts>/gi, '')
            .replace(/<\/thoughts>$/gi, '')
            .replace(/^\r?\n+/, '')
            .replace(/\r?\n+$/, '');
    }

    let result = normalizedText;

    // Hide internal error messages from the UI entirely (regardless of role: system, agent, etc.)
    if (normalizedText.trimStart().startsWith('ERROR: [INTERNAL CRITICAL] ')) return '';

    if (isAgentRole) {
        // Strip only the <thoughts> and </thoughts> tags from agent responses if not wrapped in code backticks
        result = result.replace(/<\/?thoughts>/gi, (match, offset, str) =>
            isInsideBacktick(str, offset) ? match : '');

        result = result.replace(REGEX_INITIAL_TOOL, (match, _nl, offset, str) =>
            (!bypassBacktick && isInsideBacktick(str, offset)) ? match : '');

        // Strip raw DeepSeek DSML tool calls early (before [tool:/[action: parsing and regardless of backtick wrapping)
        if (result.includes('｜') || /dsml/i.test(result) || /<\/?\s*\|+$/.test(result)) {
            result = result.replace(/```[a-zA-Z]*\s*\n?\s*(<\s*[｜|]+\s*DSML[\s\S]*?)(?:\n?\s*```|$)/gi, '$1');
            result = result.replace(REGEX_DSML_CALLS, '');
            result = result.replace(REGEX_DSML_STRAY, '');
            result = result.replace(REGEX_DSML_PARTIAL_EOF, '');
            // Strip orphaned DSML parameter attribute tails when prefix was cut (e.g. " string="false">1 or true">path/file)
            result = result.replace(/^(?:["']?\s*string\s*=\s*["'](?:true|false)["']\s*>[^\r\n]*|(?:true|false)["']\s*>[^\r\n]*)/gim, '');
        }

        // Strip XML/YAML/code fence wrappers around tool calls so raw wrappers are not shown in UI
        if (result && (result.includes('[tool:') || result.includes('[action:') || result.includes('<tool:') || result.includes('<action:'))) {
            result = result.replace(/<(\w+)(?:[^>]*)>\s*([\s\S]*?[\[<](?:tool|action):[^\]>]*[\]>][\s\S]*?)\s*<\/\1>/gi, (match, tagName, innerContent) => {
                if (innerContent && (innerContent.includes('[tool:') || innerContent.includes('[action:') || innerContent.includes('<tool:') || innerContent.includes('<action:'))) return innerContent.trim();
                return match;
            });
            if (bypassBacktick) {
                result = result.replace(/```(?:tool|action|yaml|function|json)?\s*\n?([\s\S]*?)\n?\```/gi, (match, inner) => {
                    if (inner.includes('[tool:') || inner.includes('[action:') || inner.includes('<tool:') || inner.includes('<action:')) return inner.trim();
                    return match;
                });
            }
        }
    }


    const trigger = 'tool:';
    const actionTrigger = 'action:';

    // FAST PATH: Bypass the heavy while-loop entirely if the tool trigger isn't present or not agent role
    if (isAgentRole && (result.toLowerCase().includes(trigger) || result.toLowerCase().includes(actionTrigger))) {
        // Greedy loop to strip all tool calls
        while (true) {
            const lowerResult = result.toLowerCase();
            let triggerIdx = lowerResult.indexOf(trigger);
            let actionIdx = lowerResult.indexOf(actionTrigger);

            let currentTrigger = trigger;
            let triggerIdxToUse = triggerIdx;
            if (triggerIdx === -1 || (actionIdx !== -1 && actionIdx < triggerIdx)) {
                currentTrigger = actionTrigger;
                triggerIdxToUse = actionIdx;
            }
            if (triggerIdxToUse === -1) break;

            // Skip tool calls that are inside backtick inline-code spans
            if (!bypassBacktick && isInsideBacktick(result, triggerIdxToUse)) {
                // Advance past this occurrence so we don't loop forever
                let safeIdx = -1;
                let searchPos = 0;
                while (true) {
                    const tIdx = lowerResult.indexOf(trigger, searchPos);
                    const aIdx = lowerResult.indexOf(actionTrigger, searchPos);
                    let candidate = -1;
                    let candidateTrigger = trigger;
                    if (tIdx === -1 && aIdx === -1) break;
                    if (tIdx === -1 || (aIdx !== -1 && aIdx < tIdx)) { candidate = aIdx; candidateTrigger = actionTrigger; }
                    else { candidate = tIdx; }
                    if (!isInsideBacktick(result, candidate)) { safeIdx = candidate; currentTrigger = candidateTrigger; break; }
                    searchPos = candidate + candidateTrigger.length;
                }
                if (safeIdx === -1) break;
                triggerIdxToUse = safeIdx;
            }

            let startIdx = triggerIdxToUse;
            let hasOuterBracket = false;
            let hasOuterAngle = false;

            let k = triggerIdxToUse - 1;
            while (k >= 0 && /\s/.test(result[k])) k--;
            if (k >= 0 && (result[k] === '[' || result[k] === '<')) {
                startIdx = k;
                hasOuterBracket = true;
                hasOuterAngle = result[k] === '<';
            }

            let balance = 0;
            let bracketBalance = 0;
            let foundStart = false;
            let inString = null;
            let j = triggerIdxToUse;

            while (j < result.length) {
                const char = result[j];
                if (!inString && (char === "'" || char === '"' || char === '`')) {
                    inString = char;
                } else if (inString && char === inString) {
                    let backslashCount = 0;
                    for (let b = j - 1; b >= startIdx && result[b] === '\\'; b--) {
                        backslashCount++;
                    }
                    if (backslashCount % 2 === 0) {
                        inString = null;
                    }
                }

                if (!inString) {
                    if (foundStart && j > triggerIdxToUse && (
                        result.startsWith('[action:', j) || result.startsWith('[tool:', j) ||
                        result.startsWith('<action:', j) || result.startsWith('<tool:', j)
                    )) {
                        result = result.substring(0, startIdx) + result.substring(j);
                        break;
                    }
                    if (char === '(') {
                        balance++;
                        foundStart = true;
                    } else if (char === ')') {
                        balance--;
                    } else if (foundStart && char === '[') {
                        bracketBalance++;
                    } else if (foundStart && char === ']' && bracketBalance > 0) {
                        bracketBalance--;
                    } else if (
                        foundStart &&
                        hasOuterBracket &&
                        balance === 1 &&
                        bracketBalance === 0 &&
                        (char === ']' || (char === '>' && hasOuterAngle))
                    ) {
                        // Missing ')' before closing ']' or '>' (matches ai.js detectToolCalls repair)
                        let endIdx = j;
                        while (endIdx + 1 < result.length && (result[endIdx + 1] === ']' || result[endIdx + 1] === '>')) {
                            endIdx++;
                        }
                        result = result.substring(0, startIdx) + result.substring(endIdx + 1);
                        break;
                    }
                }

                if (foundStart && balance === 0 && !inString) {
                    let endIdx = j;
                    if (hasOuterBracket) {
                        let m = j + 1;
                        while (m < result.length && /\s/.test(result[m])) m++;
                        if (m < result.length && (result[m] === ']' || result[m] === '>')) {
                            while (m + 1 < result.length && (result[m + 1] === ']' || result[m + 1] === '>')) {
                                m++;
                            }
                            endIdx = m;
                        }
                    }
                    result = result.substring(0, startIdx) + result.substring(endIdx + 1);
                    break;
                }
                j++;
                if (j === result.length) {
                    // If tool call is in progress/unclosed at end of text (streaming or truncated), strip from startIdx to end
                    result = result.substring(0, startIdx);
                    break;
                }
            }
        }
    }

    // Secondary cleanup: strip any stray or orphaned tool invocation / argument fragments that leaked (guarded by backtick check)
    if (isAgentRole) {
        // Strip any remaining complete/balanced tool patterns [action:Name(...)] or <action:Name(...)>
        result = result.replace(/[\[<]\s*(?:tool|action):[a-zA-Z0-9_.]*\s*\([\s\S]*?\)\s*[\]>]/gi, (match, offset, str) =>
            (!bypassBacktick && isInsideBacktick(str, offset)) ? match : '');
        // Strip unclosed streaming tool calls at the end: [action:Name(... or <action:Name(...
        result = result.replace(/[\[<]\s*(?:tool|action):[a-zA-Z0-9_.]*[\s\S]*$/gi, (match, offset, str) =>
            (!bypassBacktick && isInsideBacktick(str, offset)) ? match : '');
        // Strip orphaned parameter fragments that leaked when the tool prefix was cut (e.g. ="path/file.ext", arg2="val")] or path="...", startLine=...)]
        // Require ')' before ']' or '>' so normal HTML/JSX attributes (e.g. class="foo">) are never stripped
        result = result.replace(/^(?:\s*=\s*["'][^"'\n]*["']|\s*[a-zA-Z0-9_]+\s*=\s*(?:["'][^"'\n]*["']|\d+|true|false))(?:\s*,\s*[a-zA-Z0-9_]+\s*=\s*(?:["'][^"'\n]*["']|\d+|true|false))*\s*\)\s*[\]>]\s*/gm, (match, offset, str) =>
            (!bypassBacktick && isInsideBacktick(str, offset)) ? match : '');
        result = result.replace(/(?:\r?\n|^)\s*=\s*["'][^"'\n]*["'][^\r\n]*?\s*\)\s*[\]>]\s*/g, (match, offset, str) =>
            (!bypassBacktick && isInsideBacktick(str, offset)) ? match : '\n');
    }

    // Consolidated regex pass eliminates string allocations scaling linearly with replace rules
    const isToolOrActionResultRole = role === 'tool_result' || role === 'tool' || role === 'action' || role === 'action_result';
    result = result.replace(REGEX_CLEAN_SIGNALS, (match, _p1, offset, str) => {
        // If this is an ACTION / TOOL RESULT signal and it's inside backticks, code fences, or the message itself is a tool result, don't hide it
        if (/^\[(?:TOOL|ACTION) RESULTS?\]:?\s*/i.test(match) || /^\[\s*(?:TOOL|ACTION).*?$/i.test(match)) {
            if (isToolOrActionResultRole || isInsideBacktick(str, offset)) {
                return match;
            }
        } else if (isInsideBacktick(str, offset)) {
            return match;
        }
        return '';
    });

    // Single pass for all formatting arrows
    result = result.replace(REGEX_ARROWS_ALL, (match) => {
        const lower = match.toLowerCase();
        if (lower.includes('leftrightarrow')) return '↔';
        if (lower.includes('rightarrow')) return '→';
        if (lower.includes('leftarrow')) return '←';
        if (lower.includes('uparrow')) return '↑';
        if (lower.includes('downarrow')) return '↓';
        return match;
    });

    result = result.replace(REGEX_TOOLS, (match) => TOOL_LABELS[match.toLowerCase()] || match);

    return result.trim();
};

export const clearBlocksCache = () => {
    blocksCache.clear();
    streamingBlocksCache.clear();
};
