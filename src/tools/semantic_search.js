import { parseArgs } from '../utils/arg_parser.js';
import { query as semanticQuery, isWorkspaceIndexed } from '../semantic-search/index.js';

const MAX_SNIPPET_LINES = 45;

/**
 * Extracts up to MAX_SNIPPET_LINES centered around the highest query-term density
 * inside a chunk, keeping startLine/endLine exact.
 */
function extractFocusedSnippet(text, startLine, endLine, queryText, maxLines = MAX_SNIPPET_LINES) {
    const lines = text.split(/\r?\n/);
    if (lines.length <= maxLines) {
        return { text, startLine, endLine };
    }

    const terms = (queryText.toLowerCase().match(/[a-z0-9_]{3,}/g) || []);
    let bestCenter = 0;
    let bestScore = -1;

    if (terms.length > 0) {
        for (let i = 0; i < lines.length; i++) {
            const lower = lines[i].toLowerCase();
            let score = 0;
            for (const term of terms) {
                if (lower.includes(term)) score++;
            }
            if (score > bestScore) {
                bestScore = score;
                bestCenter = i;
            }
        }
    }

    const half = Math.floor(maxLines / 2);
    let winStart = bestScore > 0 ? Math.max(0, bestCenter - half) : 0;
    if (winStart + maxLines > lines.length) {
        winStart = Math.max(0, lines.length - maxLines);
    }

    const sliced = lines.slice(winStart, winStart + maxLines);
    const snippetStart = startLine + winStart;
    const snippetEnd = snippetStart + sliced.length - 1;

    return {
        text: sliced.join('\n'),
        startLine: snippetStart,
        endLine: snippetEnd,
    };
}

/**
 * Flux-Flow tool wrapper for local semantic + BM25 hybrid code search.
 * Signature: SemanticSearch(query, limit?=8, confidence?=0.2..0.7)
 * @param {Record<string, any> | string} args
 */
export async function semantic_search(args) {
    const parsed = typeof args === 'string'
        ? parseArgs(args, ['query', 'limit', 'confidence'])
        : (args || {});

    const queryText = parsed.query;
    if (!queryText || typeof queryText !== 'string' || !queryText.trim()) {
        return 'ERROR: Missing required "query" parameter for SemanticSearch.';
    }

    const rootDir = process.cwd();
    if (!isWorkspaceIndexed(rootDir)) {
        return 'ERROR: Workspace is not indexed yet. Ask the user to run /index first.';
    }

    const limit = Number.isFinite(Number(parsed.limit)) && Number(parsed.limit) > 0
        ? Math.min(Number(parsed.limit), 25)
        : 4;

    const rawConfidence = Number(parsed.confidence);
    const confidence = Number.isFinite(rawConfidence)
        ? Math.min(0.7, Math.max(0.2, rawConfidence))
        : 0.55;

    try {
        const results = await semanticQuery(queryText, {
            rootDir,
            limit,
            confidence,
        });

        if (!results || results.length === 0) {
            return `No semantic matches found for "${queryText}". Try lowering confidence or rephrasing.`;
        }

        return results
            .map((r, i) => {
                const focused = extractFocusedSnippet(r.text, r.startLine, r.endLine, queryText);
                const symbolTag = r.symbol && r.symbol !== 'block' && r.symbol !== 'anonymous'
                    ? ` (${r.symbol})`
                    : '';
                return `### ${i + 1}. ${r.filePath}:${focused.startLine}-${focused.endLine}${symbolTag}\n${focused.text}`;
            })
            .join('\n\n');
    } catch (err) {
        return `ERROR in SemanticSearch: ${err?.message || String(err)}`;
    }
}
