import crypto from 'node:crypto';
import path from 'path';
import fs from 'fs-extra';
import fg from 'fast-glob';
import { minimatch } from 'minimatch';
import { chunkFile } from './chunker.js';
import { embedDocuments, ensureModelReady, getModelFingerprint } from './embedder.js';
import { getStore, escapeSqlString } from './store.js';
import { setWorkspaceIndexed, getWorkspaceIndexDir } from './embed_state.js';

const DEFAULT_EXTENSIONS = ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py'];
const DEFAULT_IGNORES = [
    '**/node_modules/**',
    '**/.git/**',
    '**/dist/**',
    '**/build/**',
    '**/.semantic-index/**',
    '**/coverage/**',
];

function toPosixRelative(rootDir, filePath) {
    const abs = path.isAbsolute(filePath) ? filePath : path.resolve(rootDir, filePath);
    return path.relative(rootDir, abs).split(path.sep).join('/');
}

function sha256(text) {
    return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function loadGitignorePatterns(rootDir) {
    const gitignorePath = path.join(rootDir, '.gitignore');
    if (!(await fs.pathExists(gitignorePath))) return [];

    const raw = await fs.readFile(gitignorePath, 'utf8');
    const patterns = [];
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
        const clean = trimmed.replace(/^\/+/, '');
        if (clean.endsWith('/')) {
            patterns.push(`**/${clean}**`);
        } else {
            patterns.push(clean, `**/${clean}`, `**/${clean}/**`);
        }
    }
    return patterns;
}

/**
 * Returns a predicate `(relPosixPath) => boolean` that checks `.gitignore` rules.
 * @param {string} [rootDir]
 */
export async function createGitignoreMatcher(rootDir = process.cwd()) {
    const patterns = await loadGitignorePatterns(rootDir);
    if (patterns.length === 0) return () => false;
    return (relPath) => patterns.some((p) => minimatch(relPath, p, { dot: true }));
}

/**
 * Removes all indexed chunks for a given file path.
 * @param {string} filePath
 * @param {{ rootDir?: string, indexDirName?: string }} [options]
 */
export async function removeFile(filePath, { rootDir = process.cwd(), indexDirName = null } = {}) {
    const relPath = toPosixRelative(rootDir, filePath);
    const store = getStore(rootDir, indexDirName);
    await store.deleteWhere(`"filePath" = '${escapeSqlString(relPath)}'`);
    return { filePath: relPath, removed: true };
}

/**
 * Incrementally syncs a single file: deletes only stale chunk hashes and embeds only new/edited chunks.
 * @param {string} filePath
 * @param {{ rootDir?: string, indexDirName?: string, dims?: number, batchSize?: number, rebuildFts?: boolean }} [options]
 */
export async function syncFile(
    filePath,
    {
        rootDir = process.cwd(),
        indexDirName = null,
        dims = 768,
        batchSize = 8,
        rebuildFts = true,
        onProgress = null,
    } = {}
) {
    const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(rootDir, filePath);
    const relPath = toPosixRelative(rootDir, absPath);
    const store = getStore(rootDir, indexDirName);

    if (!(await fs.pathExists(absPath))) {
        await removeFile(relPath, { rootDir, indexDirName });
        return { filePath: relPath, added: 0, deleted: 0 };
    }

    const table = await store.getTable();
    let existingRows = [];
    if (table) {
        existingRows = await table
            .query()
            .where(`"filePath" = '${escapeSqlString(relPath)}'`)
            .select(['id', 'hash'])
            .toArray();
    }

    const chunks = await chunkFile(absPath);
    const chunksWithHash = chunks.map((c) => ({
        ...c,
        filePath: relPath,
        hash: sha256(c.text),
    }));

    const newHashes = new Set(chunksWithHash.map((c) => c.hash));
    const existingHashes = new Set(existingRows.map((r) => r.hash));

    const staleHashes = [...existingHashes].filter((h) => !newHashes.has(h));
    if (staleHashes.length > 0) {
        const inList = staleHashes.map((h) => `'${escapeSqlString(h)}'`).join(', ');
        await store.deleteWhere(`"filePath" = '${escapeSqlString(relPath)}' AND hash IN (${inList})`);
    }

    // Deduplicate new chunks by hash if identical blocks occur, keeping first occurrence
    const seenNew = new Set();
    const toAdd = [];
    for (const chunk of chunksWithHash) {
        if (!existingHashes.has(chunk.hash) && !seenNew.has(chunk.hash)) {
            seenNew.add(chunk.hash);
            toAdd.push(chunk);
        }
    }

    if (toAdd.length > 0) {
        const vectors = await embedDocuments(toAdd, { batchSize, dims, onProgress });
        const newRows = toAdd.map((chunk, idx) => ({
            id: `${relPath}::${chunk.hash}`,
            filePath: relPath,
            symbol: chunk.symbol,
            type: chunk.type,
            startLine: chunk.startLine,
            endLine: chunk.endLine,
            hash: chunk.hash,
            text: chunk.text,
            vector: vectors[idx],
        }));
        await store.addRows(newRows);
    }

    if (rebuildFts && (staleHashes.length > 0 || toAdd.length > 0)) {
        await store.ensureFtsIndex();
    }

    return {
        filePath: relPath,
        added: toAdd.length,
        deleted: staleHashes.length,
    };
}

/**
 * Incrementally syncs an entire repository (or sub-directory) using an mtime manifest.
 * @param {string} [rootDir]
 * @param {{ targetDir?: string, indexDirName?: string, extensions?: string[], dims?: number, batchSize?: number }} [options]
 */
export async function syncRepo(
    rootDir = process.cwd(),
    {
        targetDir = '.',
        indexDirName = null,
        extensions = DEFAULT_EXTENSIONS,
        dims = 768,
        batchSize = 8,
        onProgress = null,
    } = {}
) {
    const streamStartTime = Date.now();
    const absRoot = path.resolve(rootDir);
    const scanRoot = path.resolve(absRoot, targetDir);
    const indexBaseDir = indexDirName ? path.resolve(absRoot, indexDirName) : getWorkspaceIndexDir(absRoot);
    const manifestPath = path.join(indexBaseDir, 'manifest.json');

    let manifest = {};
    if (await fs.pathExists(manifestPath)) {
        try {
            manifest = await fs.readJson(manifestPath);
        } catch {
            manifest = {};
        }
    }

    const currentModelHash = await getModelFingerprint();
    if (manifest.__modelHash && manifest.__modelHash !== currentModelHash) {
        const store = getStore(absRoot, indexDirName);
        await store.deleteWhere('id IS NOT NULL');
        manifest = {};
    }
    manifest.__modelHash = currentModelHash;

    const gitignores = await loadGitignorePatterns(absRoot);
    const extGlob = extensions.length === 1 ? extensions[0] : `{${extensions.join(',')}}`;
    const files = await fg(`**/*.${extGlob}`, {
        cwd: scanRoot,
        absolute: true,
        onlyFiles: true,
        ignore: [...DEFAULT_IGNORES, ...gitignores],
    });

    const diskRelSet = new Set(files.map((f) => toPosixRelative(absRoot, f)));
    const scanPrefix = toPosixRelative(absRoot, scanRoot);
    const isSubdirScan = scanPrefix && scanPrefix !== '.';

    let removed = 0;
    let updated = 0;
    let addedChunks = 0;
    let deletedChunks = 0;

    // Remove deleted files tracked in manifest (within scan scope)
    for (const trackedRel of Object.keys(manifest)) {
        if (trackedRel.startsWith('__')) continue;
        if (isSubdirScan && !trackedRel.startsWith(`${scanPrefix}/`)) continue;
        if (!diskRelSet.has(trackedRel)) {
            await removeFile(trackedRel, { rootDir: absRoot, indexDirName });
            delete manifest[trackedRel];
            removed++;
        }
    }

    // Sync new or modified files
    await fs.ensureDir(path.dirname(manifestPath));
    for (let i = 0; i < files.length; i++) {
        const absFile = files[i];
        const relPath = toPosixRelative(absRoot, absFile);
        const stat = await fs.stat(absFile);
        if (manifest[relPath] === stat.mtimeMs) {
            continue;
        }

        const res = await syncFile(absFile, {
            rootDir: absRoot,
            indexDirName,
            dims,
            batchSize,
            rebuildFts: false,
            onProgress,
        });
        manifest[relPath] = stat.mtimeMs;
        updated++;
        addedChunks += res.added;
        deletedChunks += res.deleted;

        if (onProgress) {
            onProgress({
                type: 'file_synced',
                index: i + 1,
                total: files.length,
                filePath: relPath,
                added: res.added,
                deleted: res.deleted,
            });
        }

        // Save manifest periodically so interrupted runs resume cleanly
        if (updated % 5 === 0) {
            await fs.writeJson(manifestPath, manifest, { spaces: 2 });
        }
    }

    if (updated > 0 || removed > 0) {
        const store = getStore(absRoot, indexDirName);
        await store.ensureFtsIndex();
        await fs.writeJson(manifestPath, manifest, { spaces: 2 });
    }

    return {
        scanned: files.length,
        updated,
        removed,
        addedChunks,
        deletedChunks,
    };
}

/**
 * Async generator that indexes a repository chunk-by-chunk without console.log.
 * Yields structured progress events for model download, chunk embedding, and completion.
 * Only flips the encrypted embed.json flag for `rootDir` when fully completed.
 *
 * @param {string} [rootDir]
 * @param {{ targetDir?: string, indexDirName?: string, extensions?: string[], dims?: number }} [options]
 */
export async function* indexRepoStream(
    rootDir = process.cwd(),
    {
        targetDir = '.',
        indexDirName = null,
        extensions = DEFAULT_EXTENSIONS,
        dims = 768,
        batchSize = 8,
        force = false,
    } = {}
) {
    const streamStartTime = Date.now();
    const absRoot = path.resolve(rootDir);
    const scanRoot = path.resolve(absRoot, targetDir);
    const indexBaseDir = indexDirName ? path.resolve(absRoot, indexDirName) : getWorkspaceIndexDir(absRoot);
    const manifestPath = path.join(indexBaseDir, 'manifest.json');
    const store = getStore(absRoot, indexDirName);

    let manifest = {};
    if (force) {
        setWorkspaceIndexed(absRoot, false);
        await store.deleteWhere('id IS NOT NULL');
        if (await fs.pathExists(manifestPath)) {
            await fs.remove(manifestPath);
        }
    } else if (await fs.pathExists(manifestPath)) {
        try {
            manifest = await fs.readJson(manifestPath);
        } catch {
            manifest = {};
        }
    }

    // 1. Stream model download/load progress if not yet cached in memory
    const dlQueue = [];
    let dlNotify = null;
    let dlDone = false;
    let dlError = null;

    const loadTask = ensureModelReady((info) => {
        dlQueue.push(info);
        if (dlNotify) {
            const fn = dlNotify;
            dlNotify = null;
            fn();
        }
    })
        .catch((err) => {
            dlError = err;
        })
        .finally(() => {
            dlDone = true;
            if (dlNotify) {
                const fn = dlNotify;
                dlNotify = null;
                fn();
            }
        });

    while (!dlDone || dlQueue.length > 0) {
        if (dlQueue.length > 0) {
            yield dlQueue.shift();
        } else {
            await new Promise((resolve) => {
                dlNotify = resolve;
            });
        }
    }
    await loadTask;
    if (dlError) throw dlError;

    const currentModelHash = await getModelFingerprint();
    if (!force && manifest.__modelHash && manifest.__modelHash !== currentModelHash) {
        setWorkspaceIndexed(absRoot, false);
        await store.deleteWhere('id IS NOT NULL');
        manifest = {};
    }
    manifest.__modelHash = currentModelHash;

    // 2. Scan repository files
    const gitignores = await loadGitignorePatterns(absRoot);
    const extGlob = extensions.length === 1 ? extensions[0] : `{${extensions.join(',')}}`;
    const files = await fg(`**/*.${extGlob}`, {
        cwd: scanRoot,
        absolute: true,
        onlyFiles: true,
        ignore: [...DEFAULT_IGNORES, ...gitignores],
    });

    const diskRelSet = new Set(files.map((f) => toPosixRelative(absRoot, f)));
    const scanPrefix = toPosixRelative(absRoot, scanRoot);
    const isSubdirScan = scanPrefix && scanPrefix !== '.';

    let removed = 0;
    for (const trackedRel of Object.keys(manifest)) {
        if (trackedRel.startsWith('__')) continue;
        if (isSubdirScan && !trackedRel.startsWith(`${scanPrefix}/`)) continue;
        if (!diskRelSet.has(trackedRel)) {
            await removeFile(trackedRel, { rootDir: absRoot, indexDirName });
            delete manifest[trackedRel];
            removed++;
        }
    }

    // 3. Prepare per-file chunk deltas so we know exact totalChunks (and resume cleanly)
    const table = await store.getTable();
    const pendingFiles = [];
    let totalChunks = 0;
    let deletedChunks = 0;

    for (const absFile of files) {
        const relPath = toPosixRelative(absRoot, absFile);
        const stat = await fs.stat(absFile);
        if (manifest[relPath] === stat.mtimeMs) continue;

        let existingRows = [];
        if (table) {
            existingRows = await table
                .query()
                .where(`"filePath" = '${escapeSqlString(relPath)}'`)
                .select(['id', 'hash'])
                .toArray();
        }

        const chunks = await chunkFile(absFile);
        const chunksWithHash = chunks.map((c) => ({
            ...c,
            filePath: relPath,
            hash: sha256(c.text),
        }));

        const newHashes = new Set(chunksWithHash.map((c) => c.hash));
        const existingHashes = new Set(existingRows.map((r) => r.hash));

        const staleHashes = [...existingHashes].filter((h) => !newHashes.has(h));
        if (staleHashes.length > 0) {
            const inList = staleHashes.map((h) => `'${escapeSqlString(h)}'`).join(', ');
            await store.deleteWhere(`"filePath" = '${escapeSqlString(relPath)}' AND hash IN (${inList})`);
            deletedChunks += staleHashes.length;
        }

        const seenNew = new Set();
        const toAdd = [];
        for (const chunk of chunksWithHash) {
            if (!existingHashes.has(chunk.hash) && !seenNew.has(chunk.hash)) {
                seenNew.add(chunk.hash);
                toAdd.push(chunk);
            }
        }

        pendingFiles.push({
            absFile,
            relPath,
            mtimeMs: stat.mtimeMs,
            toAdd,
        });
        totalChunks += toAdd.length;
    }

    yield {
        type: 'start',
        totalFiles: files.length,
        pendingFiles: pendingFiles.length,
        totalChunks,
    };

    // 4. Length-sorted batch embedding (minimizes padding waste on CPU)
    await fs.ensureDir(path.dirname(manifestPath));
    let processedChunks = 0;
    let addedChunks = 0;

    const remainingPerFile = new Map();
    const allPendingChunks = [];
    for (const fileEntry of pendingFiles) {
        if (fileEntry.toAdd.length === 0) {
            manifest[fileEntry.relPath] = fileEntry.mtimeMs;
        } else {
            remainingPerFile.set(fileEntry.relPath, {
                count: fileEntry.toAdd.length,
                mtimeMs: fileEntry.mtimeMs,
            });
            for (const chunk of fileEntry.toAdd) {
                allPendingChunks.push(chunk);
            }
        }
    }

    // Sort shortest -> longest so each batch has uniform token lengths
    allPendingChunks.sort((a, b) => a.text.length - b.text.length);

    const totalChars = allPendingChunks.reduce((sum, c) => sum + c.text.length, 0);
    let processedChars = 0;
    const embedStartTime = Date.now();

    const MAX_PADDED_CHARS = 6000;
    const DB_FLUSH_THRESHOLD = 64;
    const pendingRows = [];
    const pendingCompletedFiles = [];

    const flushToDb = async () => {
        if (pendingRows.length === 0) return;
        await store.addRows(pendingRows.splice(0, pendingRows.length));
        if (pendingCompletedFiles.length > 0) {
            for (const { filePath, mtimeMs } of pendingCompletedFiles.splice(0, pendingCompletedFiles.length)) {
                manifest[filePath] = mtimeMs;
            }
            await fs.writeJson(manifestPath, manifest, { spaces: 2 });
        }
    };

    // Build padded-cost adaptive batches: (count * maxLenInBatch) <= MAX_PADDED_CHARS
    const batches = [];
    let cursor = 0;
    while (cursor < allPendingChunks.length) {
        const batch = [];
        let batchChars = 0;
        let maxLen = 0;
        while (cursor < allPendingChunks.length && batch.length < batchSize) {
            const nextLen = allPendingChunks[cursor].text.length;
            const nextMax = Math.max(maxLen, nextLen);
            if (batch.length >= 1 && (batch.length + 1) * nextMax > MAX_PADDED_CHARS) break;
            batch.push(allPendingChunks[cursor]);
            batchChars += nextLen;
            maxLen = nextMax;
            cursor++;
        }
        batches.push({ batch, batchChars });
    }

    for (let b = 0; b < batches.length; b++) {
        const { batch, batchChars } = batches[b];
        const vectors = await embedDocuments(batch, { batchSize, dims });
        for (let idx = 0; idx < batch.length; idx++) {
            const chunk = batch[idx];
            pendingRows.push({
                id: `${chunk.filePath}::${chunk.hash}`,
                filePath: chunk.filePath,
                symbol: chunk.symbol,
                type: chunk.type,
                startLine: chunk.startLine,
                endLine: chunk.endLine,
                hash: chunk.hash,
                text: chunk.text,
                vector: vectors[idx],
            });
        }

        for (const chunk of batch) {
            const tracker = remainingPerFile.get(chunk.filePath);
            if (tracker) {
                tracker.count--;
                if (tracker.count <= 0) {
                    pendingCompletedFiles.push({ filePath: chunk.filePath, mtimeMs: tracker.mtimeMs });
                    remainingPerFile.delete(chunk.filePath);
                }
            }
        }

        if (pendingRows.length >= DB_FLUSH_THRESHOLD) {
            await flushToDb();
        }

        processedChunks += batch.length;
        addedChunks += batch.length;
        processedChars += batchChars;
        const elapsedSec = (Date.now() - embedStartTime) / 1000;
        const remainingChars = Math.max(0, totalChars - processedChars);
        const etaSeconds = processedChars > 0 && elapsedSec > 0
            ? Math.round((elapsedSec / processedChars) * remainingChars)
            : null;
        const last = batch[batch.length - 1];
        yield {
            type: 'chunk',
            processedChunks,
            totalChunks,
            etaSeconds,
            filePath: last.filePath,
            symbol: last.symbol,
            startLine: last.startLine,
            endLine: last.endLine,
        };
    }

    await flushToDb();
    await fs.writeJson(manifestPath, manifest, { spaces: 2 });

    if (addedChunks > 0 || deletedChunks > 0 || removed > 0) {
        await store.ensureFtsIndex();
        await fs.writeJson(manifestPath, manifest, { spaces: 2 });
    }

    // 5. Only flip encrypted embed.json flag for this cwd once 100% finished
    setWorkspaceIndexed(absRoot, true);

    yield {
        type: 'complete',
        totalFiles: files.length,
        totalChunks,
        addedChunks,
        deletedChunks,
        removedFiles: removed,
        durationSeconds: Math.max(1, Math.round((Date.now() - streamStartTime) / 1000)),
    };
}
