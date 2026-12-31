import { getStore, verifyDb } from './store.js';
import { syncRepo, syncFile, removeFile, indexRepoStream, createGitignoreMatcher } from './sync.js';
import { query } from './search.js';
import { isWorkspaceIndexed, setWorkspaceIndexed, getWorkspaceIndexDir } from './embed_state.js';

/**
 * Initializes the semantic search store for a repository and optionally syncs it.
 * @param {{ rootDir?: string, indexDirName?: string | null, sync?: boolean, targetDir?: string, dims?: number }} [options]
 */
export async function init({
    rootDir = process.cwd(),
    indexDirName = null,
    sync = false,
    targetDir = '.',
    dims = 768,
} = {}) {
    const store = getStore(rootDir, indexDirName);
    await store.getDb();
    if (sync) {
        return syncRepo(rootDir, { targetDir, indexDirName, dims });
    }
    return { initialized: true };
}

export {
    syncRepo,
    syncFile,
    removeFile,
    indexRepoStream,
    createGitignoreMatcher,
    query,
    verifyDb,
    isWorkspaceIndexed,
    setWorkspaceIndexed,
    getWorkspaceIndexDir,
};
