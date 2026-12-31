import fs from 'fs-extra';
import path from 'path';
import { createRequire } from 'module';
import { EXTENSION_TO_WASM, downloadWasm } from '../utils/parsers.js';
import { PARSER_DIR } from '../utils/paths.js';

const require = createRequire(import.meta.url);
const TreeSitter = require('web-tree-sitter');

const MAX_CHUNK_CHARS = 6000; // ~1,500 tokens
const SUBCHUNK_LINES = 120;
const SUBCHUNK_OVERLAP = 20;
const FALLBACK_CHUNK_LINES = 100;
const FALLBACK_OVERLAP = 20;

let parserInitPromise = null;
const languageCache = new Map();
const failedDownloads = new Set();

async function ensureParserInitialized() {
    if (!parserInitPromise) {
        parserInitPromise = (async () => {
            const Parser = TreeSitter.Parser;
            let tsWasmPath;
            try {
                tsWasmPath = path.join(path.dirname(require.resolve('web-tree-sitter')), 'tree-sitter.wasm');
            } catch {
                tsWasmPath = path.join(process.cwd(), 'node_modules', 'web-tree-sitter', 'tree-sitter.wasm');
            }

            await Parser.init({
                locateFile: (p) => {
                    if (p === 'tree-sitter.wasm' || p.endsWith('tree-sitter.wasm')) {
                        return tsWasmPath;
                    }
                    return p;
                },
            });
            return Parser;
        })().catch((err) => {
            parserInitPromise = null;
            throw err;
        });
    }
    return parserInitPromise;
}

async function getLanguageForExtension(ext) {
    const wasmFile = EXTENSION_TO_WASM[ext];
    if (!wasmFile) return null;

    if (languageCache.has(wasmFile)) {
        return languageCache.get(wasmFile);
    }

    const wasmPath = path.resolve(PARSER_DIR, wasmFile);
    if (!(await fs.pathExists(wasmPath))) {
        if (failedDownloads.has(wasmFile)) return null;
        try {
            await downloadWasm(wasmFile);
        } catch {
            failedDownloads.add(wasmFile);
            return null;
        }
    }

    try {
        const lang = await TreeSitter.Language.load(wasmPath);
        languageCache.set(wasmFile, lang);
        return lang;
    } catch {
        return null;
    }
}

/**
 * Splits a block of lines into overlapping sub-chunks if it exceeds size/line limits.
 * @param {string[]} allLines
 * @param {number} startLine - 1-based inclusive
 * @param {number} endLine - 1-based inclusive
 * @param {string} symbol
 * @param {string} type
 * @param {number} [windowLines]
 * @param {number} [overlapLines]
 */
function splitLineRange(
    allLines,
    startLine,
    endLine,
    symbol,
    type,
    windowLines = SUBCHUNK_LINES,
    overlapLines = SUBCHUNK_OVERLAP
) {
    const total = endLine - startLine + 1;
    const text = allLines.slice(startLine - 1, endLine).join('\n');

    if (total <= windowLines && text.length <= MAX_CHUNK_CHARS) {
        return text.trim() ? [{ symbol, type, startLine, endLine, text }] : [];
    }

    const chunks = [];
    const step = Math.max(1, windowLines - overlapLines);
    for (let offset = 0; offset < total; offset += step) {
        const subStart = startLine + offset;
        const subEnd = Math.min(endLine, subStart + windowLines - 1);
        const subText = allLines.slice(subStart - 1, subEnd).join('\n');
        if (subText.trim()) {
            chunks.push({ symbol, type, startLine: subStart, endLine: subEnd, text: subText });
        }
        if (subEnd >= endLine) break;
    }
    return chunks;
}

function getChildName(node) {
    const nameNode = node.childForFieldName('name');
    if (nameNode) return nameNode.text;
    for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i);
        if (
            child.type === 'identifier' ||
            child.type === 'property_identifier' ||
            child.type === 'type_identifier'
        ) {
            return child.text;
        }
    }
    return 'anonymous';
}

/**
 * Checks if a lexical_declaration / variable_declaration / export_statement
 * wraps a named arrow_function or function_expression.
 */
function extractNamedArrowOrFn(node) {
    let target = node;
    if (target.type === 'export_statement') {
        const decl = target.namedChildren.find(
            (c) => c.type === 'lexical_declaration' || c.type === 'variable_declaration'
        );
        if (!decl) return null;
        target = decl;
    }

    if (target.type !== 'lexical_declaration' && target.type !== 'variable_declaration') {
        return null;
    }

    for (const child of target.namedChildren) {
        if (child.type === 'variable_declarator') {
            const val = child.childForFieldName('value');
            if (val && (val.type === 'arrow_function' || val.type === 'function_expression')) {
                const nameNode = child.childForFieldName('name');
                return {
                    symbol: nameNode ? nameNode.text : 'anonymous',
                    type: val.type === 'arrow_function' ? 'arrow_function' : 'function',
                };
            }
        }
    }
    return null;
}

function collectAstChunks(rootNode, allLines) {
    const rawRanges = [];

    function visit(node) {
        const type = node.type;

        if (type === 'function_declaration' || type === 'function_definition' || type === 'generator_function_declaration') {
            rawRanges.push({
                symbol: getChildName(node),
                type: 'function',
                startLine: node.startPosition.row + 1,
                endLine: node.endPosition.row + 1,
            });
            return;
        }

        if (type === 'method_definition') {
            rawRanges.push({
                symbol: getChildName(node),
                type: 'method',
                startLine: node.startPosition.row + 1,
                endLine: node.endPosition.row + 1,
            });
            return;
        }

        if (type === 'class_declaration' || type === 'class_definition') {
            const startLine = node.startPosition.row + 1;
            const endLine = node.endPosition.row + 1;
            const lineCount = endLine - startLine + 1;
            if (lineCount <= SUBCHUNK_LINES && node.text.length <= MAX_CHUNK_CHARS) {
                rawRanges.push({
                    symbol: getChildName(node),
                    type: 'class',
                    startLine,
                    endLine,
                });
                return;
            }
            // Large class: recurse to extract individual methods
            for (const child of node.namedChildren) {
                visit(child);
            }
            return;
        }

        if (type === 'export_statement' || type === 'lexical_declaration' || type === 'variable_declaration') {
            const fnInfo = extractNamedArrowOrFn(node);
            if (fnInfo) {
                rawRanges.push({
                    symbol: fnInfo.symbol,
                    type: fnInfo.type,
                    startLine: node.startPosition.row + 1,
                    endLine: node.endPosition.row + 1,
                });
                return;
            }
        }

        for (const child of node.namedChildren) {
            visit(child);
        }
    }

    visit(rootNode);

    const chunks = [];
    for (const item of rawRanges) {
        chunks.push(...splitLineRange(allLines, item.startLine, item.endLine, item.symbol, item.type));
    }

    // Collect uncovered top-level / glue code blocks so nothing in the file is invisible
    const covered = new Uint8Array(allLines.length + 1);
    for (const item of rawRanges) {
        for (let l = item.startLine; l <= item.endLine && l <= allLines.length; l++) {
            covered[l] = 1;
        }
    }

    let gapStart = null;
    for (let l = 1; l <= allLines.length; l++) {
        if (!covered[l]) {
            if (gapStart === null) gapStart = l;
        } else if (gapStart !== null) {
            const gapEnd = l - 1;
            if (gapEnd - gapStart + 1 >= 3) {
                chunks.push(...splitLineRange(allLines, gapStart, gapEnd, 'block', 'block', FALLBACK_CHUNK_LINES, FALLBACK_OVERLAP));
            }
            gapStart = null;
        }
    }
    if (gapStart !== null && allLines.length - gapStart + 1 >= 3) {
        chunks.push(...splitLineRange(allLines, gapStart, allLines.length, 'block', 'block', FALLBACK_CHUNK_LINES, FALLBACK_OVERLAP));
    }

    chunks.sort((a, b) => a.startLine - b.startLine);
    return chunks;
}

/**
 * Chunks a source file into AST function/class/method bodies (with line-based fallback).
 * @param {string} filePath
 * @param {string} [sourceCode]
 * @returns {Promise<Array<{ symbol: string, type: string, startLine: number, endLine: number, text: string }>>}
 */
export async function chunkFile(filePath, sourceCode = null) {
    const content = sourceCode !== null ? sourceCode : await fs.readFile(filePath, 'utf8');
    if (!content || !content.trim()) return [];

    const allLines = content.split(/\r?\n/);
    const rawExt = path.extname(filePath).slice(1).toLowerCase();
    const ext = rawExt === 'mjs' || rawExt === 'cjs' ? 'js' : rawExt;

    try {
        const Parser = await ensureParserInitialized();
        const lang = await getLanguageForExtension(ext);
        if (lang) {
            const parser = new Parser();
            parser.setLanguage(lang);
            const tree = parser.parse(content);
            const astChunks = collectAstChunks(tree.rootNode, allLines);
            tree.delete();
            parser.delete();
            if (astChunks.length > 0) {
                return astChunks;
            }
        }
    } catch {
        // Fall back cleanly to line-based chunking on any parser failure
    }

    return splitLineRange(
        allLines,
        1,
        allLines.length,
        'block',
        'block',
        FALLBACK_CHUNK_LINES,
        FALLBACK_OVERLAP
    );
}
