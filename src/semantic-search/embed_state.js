import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import { FLUXFLOW_DIR, DATA_DIR } from '../utils/paths.js';
import { encryptAes, decryptAes } from '../utils/crypto.js';

const EMBED_STATE_FILE = path.join(FLUXFLOW_DIR, 'embed.json');

function normalizeCwdKey(cwd = process.cwd()) {
    const resolved = path.resolve(cwd).replace(/\\/g, '/');
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Returns the persistent index directory for a workspace under <DATA_DIR>/embed/<workspace-hash>.
 * @param {string} [cwd]
 * @returns {string}
 */
export function getWorkspaceIndexDir(cwd = process.cwd()) {
    const key = normalizeCwdKey(cwd);
    const hash = crypto.createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
    return path.join(DATA_DIR, 'embed', hash);
}

function readAllEmbedStates() {
    try {
        if (!fs.existsSync(EMBED_STATE_FILE)) return {};
        const raw = fs.readFileSync(EMBED_STATE_FILE, 'utf8').trim();
        if (!raw) return {};

        const decrypted = decryptAes(raw, true);
        const parsed = JSON.parse(decrypted);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeAllEmbedStates(stateObj) {
    if (!fs.existsSync(FLUXFLOW_DIR)) {
        fs.mkdirSync(FLUXFLOW_DIR, { recursive: true });
    }
    const encrypted = encryptAes(JSON.stringify(stateObj), true);
    const tmpFile = `${EMBED_STATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, encrypted, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, EMBED_STATE_FILE);
}

/**
 * Returns whether the given workspace cwd has completed full semantic indexing
 * and its LanceDB directory exists on disk. Always defaults to false.
 * @param {string} [cwd]
 * @returns {boolean}
 */
export function isWorkspaceIndexed(cwd = process.cwd()) {
    const states = readAllEmbedStates();
    const key = normalizeCwdKey(cwd);
    if (states[key]?.indexed !== true) return false;
    const dbDir = path.join(getWorkspaceIndexDir(cwd), 'lancedb');
    return fs.existsSync(dbDir);
}

/**
 * Persists the encrypted indexing flag for a specific workspace cwd.
 * @param {string} [cwd]
 * @param {boolean} [indexed]
 */
export function setWorkspaceIndexed(cwd = process.cwd(), indexed = true) {
    const states = readAllEmbedStates();
    const key = normalizeCwdKey(cwd);
    states[key] = {
        indexed: Boolean(indexed),
        workspace: normalizeCwdKey(cwd),
        updatedAt: Date.now(),
    };
    writeAllEmbedStates(states);
}
