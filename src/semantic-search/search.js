import * as lancedb from '@lancedb/lancedb';
import { embedQuery } from './embedder.js';
import { getStore, escapeSqlString } from './store.js';

// Max theoretical RRF score across 2 rankers with default k=60: 2 / (60 + 1)
const MAX_RRF_SCORE = 2 / 61;

function normalizeScore(row) {
    if (typeof row._relevance_score === 'number') {
        return Math.min(1, Math.max(0, row._relevance_score / MAX_RRF_SCORE));
    }
    if (typeof row._distance === 'number') {
        return Math.min(1, Math.max(0, 1 / (1 + row._distance)));
    }
    return 0;
}

/**
 * Runs hybrid (Vector + BM25 FTS with RRF) code search, falling back cleanly
 * to pure vector search if the FTS index is unavailable.
 * @param {string} queryText
 * @param {{ rootDir?: string, indexDirName?: string, limit?: number, confidence?: number, dims?: number, pathPrefix?: string }} [options]
 * @returns {Promise<Array<{ filePath: string, symbol: string, startLine: number, endLine: number, score: number, text: string }>>}
 */
export async function query(
    queryText,
    {
        rootDir = process.cwd(),
        indexDirName = null,
        limit = 8,
        confidence = 0.2,
        dims = 768,
        pathPrefix = null,
    } = {}
) {
    if (!queryText || !queryText.trim()) return [];

    const store = getStore(rootDir, indexDirName);
    const table = await store.getTable();
    if (!table) return [];

    const minConfidence = Math.min(1, Math.max(0, Number.isFinite(Number(confidence)) ? Number(confidence) : 0.2));
    const queryVector = await embedQuery(queryText, { dims });
    const whereClause = pathPrefix
        ? `"filePath" LIKE '${escapeSqlString(pathPrefix.replace(/\\/g, '/'))}%'`
        : null;

    let rows;
    try {
        const reranker =
            typeof lancedb.rerankers?.RRFReranker?.create === 'function'
                ? await lancedb.rerankers.RRFReranker.create()
                : new lancedb.rerankers.RRFReranker();

        let q = table.query().nearestTo(queryVector).fullTextSearch(queryText).rerank(reranker);
        if (whereClause) q = q.where(whereClause);
        rows = await q.limit(limit).toArray();
    } catch {
        let q = table.query().nearestTo(queryVector);
        if (whereClause) q = q.where(whereClause);
        rows = await q.limit(limit).toArray();
    }

    return rows
        .map((row) => ({
            filePath: row.filePath,
            symbol: row.symbol,
            startLine: row.startLine,
            endLine: row.endLine,
            score: Number(normalizeScore(row).toFixed(4)),
            text: row.text,
        }))
        .filter((item) => item.score >= minConfidence);
}
