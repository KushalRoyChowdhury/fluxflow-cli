import fs from 'fs/promises';
import path from 'path';
import fg from 'fast-glob';
import { Minimatch } from 'minimatch';
import { parseArgs } from '../utils/arg_parser.js';
import { FLUXFLOW_DIR, DEFAULT_EXCLUDES, getGitignoreExcludes, matchesPathPattern, resolvePathWithTilde } from '../utils/paths.js';
import { loadSettings } from '../utils/settings.js';
import fsSync from 'fs';

/**
 * Helper function to recursively scan a directory for files,
 * respecting the exclusion list and limiting recursion to a depth of 12.
 */
async function getFilesRecursively(dir, excludes, baseDir = dir, depth = 1) {
    if (depth > 12) return [];

    let results = [];
    let list;

    try {
        list = await fs.readdir(dir, { withFileTypes: true });
    } catch {
        return []; // Gracefully skip unreadable or restricted directories
    }

    for (const file of list) {
        const fullPath = path.join(dir, file.name);
        const relativePath = path.relative(baseDir, fullPath);

        const pathSegments = relativePath.split(path.sep).map(s => s.toLowerCase());
        const fileNameLower = file.name.toLowerCase();

        const isExcluded = excludes.some(ex => {
            const exLower = ex.toLowerCase();
            if (exLower.startsWith('.') && fileNameLower.endsWith(exLower)) {
                return true;
            }
            return pathSegments.some(seg => seg === exLower || seg.startsWith('.pnpm'));
        });

        if (isExcluded) continue;

        if (file.isDirectory()) {
            const nestedFiles = await getFilesRecursively(fullPath, excludes, baseDir, depth + 1);
            results = results.concat(nestedFiles);
        } else if (file.isFile()) {
            results.push({ fullPath, relativePath });
        }
    }

    return results;
}

/**
 * Normalize and tokenize a string for code-aware fuzzy comparison:
 * Splits on camelCase, snake_case, punctuation, and whitespace.
 */
function tokenizeStr(s, isKeyword = false) {
    if (!s) return [];
    // Split camelCase boundaries (e.g. "searchKeyword" -> "search Keyword")
    const decamelized = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
    // Replace non-alphanumeric with spaces and extract lowercase tokens
    const tokens = decamelized.toLowerCase().replace(/[^a-z0-9]/g, ' ').split(/\s+/).filter(Boolean);
    if (isKeyword && tokens.length > 1) {
        // When keyword has multiple words (e.g. "/ vrson"), filter out 1-char noise tokens like "/" or "a"
        const filtered = tokens.filter(t => t.length > 1);
        return filtered.length > 0 ? filtered : tokens;
    }
    return tokens;
}

/**
 * Levenshtein distance between two strings (capped early for performance).
 */
function levenshtein(a, b, cap = Infinity) {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    if (Math.abs(a.length - b.length) > cap) return cap + 1;

    let row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        let nextRow = [i];
        let minInRow = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const dist = Math.min(
                nextRow[j - 1] + 1, // insertion
                row[j] + 1,        // deletion
                row[j - 1] + cost  // substitution
            );
            nextRow.push(dist);
            if (dist < minInRow) minInRow = dist;
        }
        row = nextRow;
        if (minInRow > cap) return cap + 1;
    }
    return row[b.length];
}

/**
 * Dynamic proportional threshold for allowed edit distance.
 */
function getMaxEditDistance(len) {
    if (len <= 2) return 0;
    if (len <= 5) return 1;
    if (len <= 10) return 2;
    return Math.min(3, Math.floor(len * 0.25));
}

function fuzzyMatch(line, keyword) {
    if (!line || !keyword) return false;
    const normLine = line.toLowerCase();
    const normKw = keyword.toLowerCase();

    // 1. Direct substring check (fastest path)
    if (normLine.includes(normKw)) return true;

    const lineWords = normLine.split(/[^a-z0-9]+/).filter(w => w.length > 0);
    const kwTokens = normKw.split(/[^a-z0-9]+/).filter(t => t.length > 1 || (normKw.length === 1 && t.length > 0));

    if (kwTokens.length === 0) return false;

    // 2. Every non-trivial token in the keyword must find a close match in lineWords
    return kwTokens.every(kwToken => {
        const maxDist = kwToken.length <= 2 ? 0 : (kwToken.length <= 5 ? 1 : 2);

        for (const lineWord of lineWords) {
            // A) Exact substring within lineWord (e.g. "files" in "getFilesRecursively")
            if (lineWord.includes(kwToken)) return true;

            // B) Levenshtein match for tokens of length >= 3
            if (kwToken.length >= 3 && lineWord.length >= 3 && Math.abs(lineWord.length - kwToken.length) <= maxDist) {
                if (levenshtein(kwToken, lineWord, maxDist) <= maxDist) return true;
            }
        }
        return false;
    });
}

// async function searchDocsDirectory(keyword) {
//     const skillDir = path.join(FLUXFLOW_DIR, 'skills', 'fluxflow');
//     const referencesDir = path.join(skillDir, 'references');
//     if (!fsSync.existsSync(referencesDir)) {
//         return `No documentation found in #docs.`;
//     }

//     const getAllFiles = async (dir) => {
//         let results = [];
//         try {
//             const entries = await fs.readdir(dir, { withFileTypes: true });
//             for (const entry of entries) {
//                 const fullPath = path.join(dir, entry.name);
//                 if (entry.isDirectory()) {
//                     results = results.concat(await getAllFiles(fullPath));
//                 } else if (entry.isFile()) {
//                     results.push(fullPath);
//                 }
//             }
//         } catch { }
//         return results;
//     };

//     const files = await getAllFiles(referencesDir);
//     if (files.length === 0) {
//         return `No documentation found in #docs.`;
//     }

//     let regex = null;
//     try {
//         regex = new RegExp(keyword, 'i');
//     } catch { }

//     const lowerKeyword = keyword.toLowerCase();
//     const matchedFiles = [];

//     for (const filePath of files) {
//         try {
//             const content = await fs.readFile(filePath, 'utf8');
//             const isMatch = (regex && regex.test(content)) || content.toLowerCase().includes(lowerKeyword);
//             if (isMatch) {
//                 const relPath = path.relative(skillDir, filePath).replace(/\\/g, '/');
//                 matchedFiles.push(relPath);
//             }
//         } catch { }
//     }

//     if (matchedFiles.length === 0) {
//         return `No matches found for "${keyword}" in #docs.`;
//     }

//     return `DOCs Search "${keyword}":\n${matchedFiles.map(f => `- ${f}`).join('\n')}`;
// }

/**
 * Search Keyword Tool
 * Searches for a specific keyword in the current workspace natively without shell commands.
 *
 * @param {string}  keyword          - The keyword/word (or regex pattern) to search for.
 * @param {string}  [path]           - Optional: restrict search to a specific file or directory.
 *                                     If a file path is given, only that file is searched.
 *                                     If a directory path is given (trailing slash optional),
 *                                     all files inside that directory are searched recursively.
 * @param {boolean} [fuzzy=false]    - When true, enables typo-tolerant fuzzy matching.
 * @param {boolean} [regex=false]    - When true, treats keyword as a regex pattern (case-insensitive).
 */
export const search_keyword = async (args) => {
    const { keyword: rawKeyword, path: pathArgRaw, fuzzy, subString, regex } = parseArgs(args, ['keyword', 'path']);
    if (rawKeyword === undefined || rawKeyword === null) return 'ERROR: Missing "keyword" argument.';
    const keyword = String(rawKeyword);

    let pathArg = pathArgRaw;
    let tildeResolved = false;
    if (pathArg) {
        const { resolvedPath, isTildeResolved } = resolvePathWithTilde(pathArg);
        pathArg = resolvedPath;
        tildeResolved = isTildeResolved;
        const pNorm = pathArg.trim().toLowerCase();
        if (pNorm === '#docs' || pNorm === '#doc' || pNorm === '#documentation' || pNorm.includes('#skill/global/fluxflow') || pNorm.startsWith('#skill')) {
            // return searchDocsDirectory(keyword);
            return "ERROR: Cannot search in reserved VFS '#skill' namespace. Use 'ReadFile' to read specific skills."
        }
    }

    // Normalise boolean-like flags
    const toBool = v => v === true || v === 'true' || v === 1 || v === '1' || v === 'yes';
    const regexExplicitlyFalse = regex === false || regex === 'false' || regex === 0 || regex === '0' || regex === 'no';
    const regexExplicitlyTrue = regex === true || regex === 'true' || regex === 1 || regex === '1' || regex === 'yes';
    const isFuzzy = toBool(fuzzy) || toBool(subString);

    // Build search matchers
    let regexPattern = null; // used for regex mode
    let wordRegex = null;    // used for normal (whole-word) mode
    let regexSplitParts = []; // used for per-branch matching (keyword split on '|')

    // Helper to build word-boundary regex only on sides that actually start/end with a word character
    const buildWordRegex = (kw) => {
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const leadingBoundary = /^\w/.test(kw) ? '(?<![\\w])' : '';
        const trailingBoundary = /\w$/.test(kw) ? '(?![\\w])' : '';
        return new RegExp(`${leadingBoundary}${escaped}${trailingBoundary}`, 'i');
    };

    if (regexExplicitlyFalse) {
        if (!isFuzzy) {
            wordRegex = buildWordRegex(keyword);
        }
    } else {
        // If regex is not explicitly false (default or explicit true), search both regex & normal whole-word unless regex fails
        try {
            // Auto mode: collapse '||' (JS/SQL-style OR) into single '|' regex alternation.
            // Explicit regex:true keeps '||' verbatim — model asked for raw regex.
            // Auto mode: strip a leading (?i) hint (invalid in JS RegExp; case-insensitivity is already applied via the 'i' flag).
            // strip (?i) ANYWHERE — invalid JS group; case-insensitivity is already global via 'i' flag.
            // Then drop empty alternation branches left behind (e.g. "a|(?i)|b" → "a||b" → "a|b"):
            // a trailing/empty branch matches EVERY line, silently turning the search into match-all.
            let regexSource = regexExplicitlyTrue ? keyword : keyword.replace(/\(\?i\)/g, '');
            // Auto mode: collapse '||' (JS/SQL-style OR) into single '|' regex alternation.
            // The word-boundary fallback (wordRegex) still uses the original keyword.
            if (!regexExplicitlyTrue && regexSource.includes('||')) {
                regexSource = regexSource.replace(/\|\|/g, '|');
            }
            if (!regexExplicitlyTrue && regexSource.includes('|')) {
                const branches = regexSource.split('|').map(b => b.trim()).filter(Boolean);
                regexSource = branches.length > 0 ? branches.join('|') : regexSource;
            }
            if (!regexExplicitlyTrue && regexSource.trim() === '') {
                throw new Error('empty regex after (?i) cleanup'); // force word-regex fallback instead of match-all ('' compiles and matches EVERY line)
            }
            regexPattern = new RegExp(regexSource, 'i');
        } catch (e) {
            if (regexExplicitlyTrue) {
                return `ERROR: Invalid regex pattern "${keyword}": ${e.message}`;
            }
            // If regex auto-failed and wasn't explicitly requested as true, fall back gracefully
        }
        wordRegex = buildWordRegex(keyword);
    }

    // New logic: split the keyword on '|', trim each branch, and keep only branches
    // whose trimmed length > 0. Each valid branch becomes its own matcher. This gives a
    // robust per-alternative fallback even if the combined regex is odd or fails to compile.
    // A branch that is not valid regex on its own falls back to a literal whole-word match.
    for (const branch of keyword.split('|').map(b => b.trim()).filter(b => b.length > 0)) {
        try {
            regexSplitParts.push(new RegExp(branch, 'i'));
        } catch {
            regexSplitParts.push(buildWordRegex(branch));
        }
    }

    const excludes = Array.from(new Set([
        ...DEFAULT_EXCLUDES,
        ...getGitignoreExcludes(process.cwd())
    ]));
    const maxMatches = 150;

    try {
        let filesToSearch = [];
        const rootDir = process.cwd();
        let pathArgType = null; // 'file' | 'dir' | 'glob' | null

        if (pathArg) {
            // Support multiple patterns via semicolon separation, enabling negative globs (!pattern) without breaking brace expansion.
            // Exclusions may be prefixed with either '!' (glob negation) or '-' (simple CLI-style); normalize '-' to '!' internally
            // so ALL downstream exclusion logic (negative-only walker, fast-glob array) works for both forms.
            const normalizeExclusion = (p) => (p.startsWith('!') || !p.startsWith('-')) ? p : '!' + p.replace(/^-+/, '');
            // Accept BOTH ';' and ',' as path-list separators, but NEVER split on a ',' that sits inside
            // brace expansion (e.g. "src/**/*.{js,jsx}"), since splitting there shreds the pattern into
            // invalid halves ("src/**/*.{js" + "jsx}"). Semicolons always split; commas split at depth 0.
            const splitPathList = (s) => {
                    const out = [];
                    let depth = 0, cur = '';
                    for (const ch of s) {
                            if (ch === '{') depth++;
                            else if (ch === '}') depth = Math.max(0, depth - 1);
                            if (depth === 0 && (ch === ';' || ch === ',')) { out.push(cur); cur = ''; continue; }
                            cur += ch;
                    }
                    out.push(cur);
                    return out;
            };
            let patterns = splitPathList(pathArg).map(p => p.trim()).filter(Boolean).map(normalizeExclusion).filter(p => p !== '!');
            // Preprocess bare extensions (".js") and plain "*.ext" globs into recursive globs ("**/*.js")
            // so pattern matching hits every nested file instead of failing as a literal (non-existent) path.
            const expandExtGlob = (p) => {
                const isNeg = p.startsWith('!');
                const body = isNeg ? p.slice(1) : p;
                if (/^(\*\.)?\.[A-Za-z0-9][A-Za-z0-9._-]*$/.test(body) || /^\*\.[A-Za-z0-9][A-Za-z0-9._-]*$/.test(body)) {
                    // ".ext" / "*.ext" / "**.ext" all mean "any file with this extension" → "**/*.ext"
                    return (isNeg ? '!' : '') + `**/*.${body.replace(/^(\*\.|\.)/, '')}`;
                }
                return p;
            };
            patterns = patterns.map(expandExtGlob);
            const hasNegation = patterns.some(p => p.startsWith('!'));
            const hasGlobChars = (p) => fg.isDynamicPattern(p) || /[*?{}[\]()|+]/.test(p);
            const plainInSet = patterns.filter(p => !hasGlobChars(p));
            const isGlob = patterns.some(hasGlobChars);
            if (isGlob) {
                pathArgType = 'glob';
                const posixPath = pathArg.replace(/\\/g, '/');
                // Mixed input (plain paths + globs): promote plain paths to recursive
                // globs so fast-glob yields the union, natively deduped. Plain dirs
                // become dir/**, plain files stay literals (stat decides which).
                let mixedPromoted = null;
                if (plainInSet.length > 0 && plainInSet.length < patterns.length) {
                    mixedPromoted = {};
                    for (const p of plainInSet) {
                        const bare = p.replace(/[\\/]+$/, '').replace(/\\/g, '/');
                        try {
                            const st = await fs.stat(path.resolve(rootDir, bare));
                            mixedPromoted[p] = st.isDirectory() ? `${bare}/**` : bare;
                        } catch {
                            mixedPromoted[p] = `${bare}/**`;
                        }
                    }
                }
                const posixPatterns = patterns.map(p => mixedPromoted && mixedPromoted[p] !== undefined ? mixedPromoted[p] : p.replace(/\\/g, '/'));
                const globExcludes = excludes.map(ex => ex.startsWith('.') ? `**/*${ex}` : `**/${ex}/**`);
                const isNegativeOnly = hasNegation && !patterns.some(p => !p.startsWith('!'));

                if (isNegativeOnly) {
                    // Negative-only patterns: use recursive walker (prunes excludes during traversal, avoids node_modules walk)
                    const allFiles = await getFilesRecursively(rootDir, excludes, rootDir);
                    // Normalize: directory patterns like "src/" -> "src/**" to match contents
                    const normalizePattern = (p) => p.endsWith('/') ? p + '**' : p;
                    const negPatterns = posixPatterns.filter(p => p.startsWith('!')).map(p => normalizePattern(p.slice(1)));
                    const posPatterns = posixPatterns.filter(p => !p.startsWith('!')).map(normalizePattern);

                    filesToSearch = allFiles.filter(f => {
                        const rel = f.relativePath.replace(/\\/g, '/');
                        // Must match at least one positive pattern (or all if none specified)
                        const posMatch = posPatterns.length === 0 || posPatterns.some(p => {
                            try { return new Minimatch(p).match(rel); } catch { return false; }
                        });
                        // Must NOT match any negative pattern
                        const negMatch = negPatterns.some(p => {
                            try { return new Minimatch(p).match(rel); } catch { return false; }
                        });
                        return posMatch && !negMatch;
                    });
                } else {
                    // Mixed/positive patterns: fast-glob natively handles braces + negation in arrays
                    const hasRegexSyntax = posixPatterns.some(p => /[\(\)\|]|\.\*/.test(p));
                    let matchedPaths = [];
                    if (!hasRegexSyntax) {
                        try {
                            matchedPaths = await fg(posixPatterns, {
                                cwd: rootDir,
                                ignore: globExcludes,
                                dot: true,
                                onlyFiles: true,
                                absolute: false
                            });
                        } catch {
                            matchedPaths = [];
                        }
                    }

                    // If fast-glob was skipped or returned 0 matches and path has regex syntax, fallback to RegExp file filtering
                    if (matchedPaths.length === 0 && (hasRegexSyntax || fg.isDynamicPattern(posixPath))) {
                        // Extract static base directory before regex characters
                        const baseDirMatch = posixPath.match(/^([^\*\?\(\)\|\[\]\s]+)\//);
                        const scanDir = (baseDirMatch && !/[\*\?\(\)\|\[\]]/.test(baseDirMatch[1]))
                            ? path.resolve(rootDir, baseDirMatch[1])
                            : rootDir;
                        const allFiles = await getFilesRecursively(scanDir, excludes, rootDir);

                        try {
                            let cleanRegexStr = posixPath.replace(/^\.\//, '');
                            // Fix common model regex path patterns like `.*read_folder.*/.js` or `.*/.js` where `.*/.` was meant to match `.js` or `/\w+\.js`
                            cleanRegexStr = cleanRegexStr.replace(/\.\*\/(\\.|[^\/])/g, '.*$1');
                            if (!cleanRegexStr.startsWith('^') && !cleanRegexStr.startsWith('.*')) {
                                cleanRegexStr = `.*${cleanRegexStr}`;
                            }
                            const pathRegex = new RegExp(cleanRegexStr.endsWith('$') ? cleanRegexStr : `${cleanRegexStr}$`, 'i');
                            filesToSearch = allFiles.filter(f => {
                                const rel = f.relativePath.replace(/\\/g, '/');
                                return pathRegex.test(rel);
                            });
                        } catch {
                            filesToSearch = [];
                        }
                    } else {
                        filesToSearch = matchedPaths.map(relP => ({
                            fullPath: path.resolve(rootDir, relP),
                            relativePath: relP
                        }));
                    }
                }
            } else {
                // Non-glob: honor ;-separated list of plain file/dir paths (Bug #1 fix)
                const resolved = [];
                let sawFile = false;
                let sawDir = false;

                // Pass 1: resolve & normalise all paths (strip trailing slash)
                const candidates = patterns.map(p => ({
                    raw: p,
                    fullPath: path.resolve(rootDir, p.replace(/[\/\\]+$/, ''))
                }));

                // Pass 2: prune nested paths — if a path is inside another given
                // path, the parent's recursive walk already covers it, so skip it
                const pruned = candidates.filter(c =>
                    !candidates.some(o =>
                        o !== c &&
                        (c.fullPath + path.sep).startsWith(o.fullPath + path.sep)
                    )
                );

                for (const { raw, fullPath } of pruned) {
                    try {
                        const stat = await fs.stat(fullPath);
                        if (stat.isDirectory()) {
                            sawDir = true;
                            const sub = await getFilesRecursively(fullPath, excludes, rootDir);
                            resolved.push(...sub);
                        } else if (stat.isFile()) {
                            sawFile = true;
                            resolved.push({ fullPath, relativePath: path.relative(rootDir, fullPath) });
                        } else {
                            return `ERROR: Path is neither a file nor a directory: ${raw}`;
                        }
                    } catch {
                        return `ERROR: Path not found: ${raw}`;
                    }
                }
                filesToSearch = resolved;
                if (sawFile && !sawDir) pathArgType = 'file';
                else if (sawDir && !sawFile) pathArgType = 'dir';
                else pathArgType = 'dir'; // mixed or empty → treat as dir-like scope
            }
        } else {
            filesToSearch = await getFilesRecursively(rootDir, excludes);
        }

        // Parallel processing of files for massive asynchronous performance boosts! ⚡
        const searchPromises = filesToSearch.map(async (fileObj) => {
            try {
                const content = await fs.readFile(fileObj.fullPath, 'utf-8');

                if (content.includes('\u0000')) return [];

                const lines = content.split(/\r?\n/);
                const fileMatches = [];

                for (let i = 0; i < lines.length; i++) {
                    const matched = isFuzzy
                        ? (lines[i].toLowerCase().includes(keyword.toLowerCase()) || fuzzyMatch(lines[i], keyword))
                        : (regexExplicitlyFalse
                            ? (wordRegex && wordRegex.test(lines[i]))
                            : ((regexPattern && regexPattern.test(lines[i]))
                                || (wordRegex && wordRegex.test(lines[i]))
                                || regexSplitParts.some(r => r.test(lines[i]))));
                    if (matched) {
                        fileMatches.push({ line: i + 1, content: lines[i].trim() });
                    }
                }

                if (fileMatches.length === 0) return null;

                const displayPath = fileObj.relativePath.replace(/\\/g, '/');
                return { path: displayPath, matches: fileMatches };
            } catch {
                return []; // Skip if file is strictly locked by the OS
            }
        });

        const settledResults = await Promise.all(searchPromises);
        // Filter out null (no-match) entries and enforce the global cap by total match count
        const fileGroups = [];
        let totalMatches = 0;
        for (const result of settledResults) {
            if (!result || !result.matches) continue;
            if (totalMatches >= maxMatches) break;
            const remaining = maxMatches - totalMatches;
            const trimmedMatches = result.matches.slice(0, remaining);
            fileGroups.push({ path: result.path, matches: trimmedMatches });
            totalMatches += trimmedMatches.length;
        }

        if (typeof global.gc === 'function') {
            global.gc();
        }

        const modeLabel = null;

        if (fileGroups.length === 0) {
            const zeroLocation = pathArgType === 'file'
                ? ` in '${pathArg}'`
                : (pathArgType === 'dir' || pathArgType === 'glob')
                    ? ` in '${pathArg}'`
                    : '. Try to specify files';
            const dirPrefix = pathArgType === 'dir' ? '[DIR]' : (pathArgType === 'glob' ? '[GLOB]' : '');
            return `${dirPrefix}${dirPrefix ? ' ' : ''}Found 0 matches of '${keyword}'${zeroLocation}${modeLabel ? ` ${modeLabel}` : ''}`;
        }

        const ml = modeLabel ? ` ${modeLabel}` : '';
        const fileCount = `${fileGroups.length} file${fileGroups.length === 1 ? '' : 's'}`;
        const matchCount = `${totalMatches} match${totalMatches === 1 ? '' : 'es'}`;
        let outputHeader;
        if (pathArgType === 'file') {
            outputHeader = `Found ${matchCount} of '${keyword}' in '${pathArg}'${ml}:`;
        } else if (pathArgType === 'dir' || pathArgType === 'glob') {
            outputHeader = `Found ${matchCount} of '${keyword}' in '${pathArg}' across ${fileCount}${ml}:`;
        } else {
            outputHeader = `Found ${matchCount} of '${keyword}' across ${fileCount}${ml}:`;
        }
        const dirPrefix = pathArgType === 'dir' ? '[DIR]' : (pathArgType === 'glob' ? '[GLOB]' : '');
        let output = `${dirPrefix}${dirPrefix ? ' ' : ''}${outputHeader}\n\n`;

        let alwaysAskFilesPattern = '';
        try {
            const currentSettings = await loadSettings();
            if (currentSettings?.systemSettings?.alwaysAskFiles) {
                alwaysAskFilesPattern = currentSettings.systemSettings.alwaysAskFiles;
            }
        } catch (e) { }

        for (const group of fileGroups) {
            output += `${group.path}:\n`;
            const isRestricted = matchesPathPattern(group.path, alwaysAskFilesPattern);

            if (isRestricted) {
                const lineNumbers = group.matches.map(m => `Line ${m.line}`).join(', ');
                output += `  ${lineNumbers}. Line snapshot not available due to file restriction policy. ReadFile if needed\n\n`;
            } else {
                for (const m of group.matches) {
                    output += `  Line ${m.line}: ${m.content}\n`;
                }
                output += '\n';
            }
        }

        const tildeNote = tildeResolved ? `\n[Note: '~' resolved to user home directory. To target literal '~' in current directory, escape it as '\\~']` : '';
        return `${output.trimEnd()}${tildeNote}`;

    } catch (error) {
        return `ERROR: ${error.message}`;
    }
};
