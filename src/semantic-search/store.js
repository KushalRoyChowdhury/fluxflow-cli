import path from 'path';
import fs from 'fs-extra';
import * as lancedb from '@lancedb/lancedb';
import { getWorkspaceIndexDir } from './embed_state.js';

const TABLE_NAME = 'code_chunks';
const stores = new Map();

/**
 * Escapes a string value for use inside a LanceDB SQL predicate literal.
 * @param {string} value
 * @returns {string}
 */
export function escapeSqlString(value) {
    return String(value).replace(/'/g, "''");
}

class SemanticStore {
    constructor(dbPath) {
        this.dbPath = dbPath;
        this.dbPromise = null;
        this.table = null;
        this.writeQueue = Promise.resolve();
    }

    async getDb() {
        if (!this.dbPromise) {
            this.dbPromise = (async () => {
                await fs.ensureDir(this.dbPath);
                return lancedb.connect(this.dbPath);
            })().catch((err) => {
                this.dbPromise = null;
                throw err;
            });
        }
        return this.dbPromise;
    }

    /**
     * Serializes all mutating operations on LanceDB to prevent transaction lock collisions.
     * @template T
     * @param {() => Promise<T>} task
     * @returns {Promise<T>}
     */
    enqueueWrite(task) {
        const next = this.writeQueue.then(task, task);
        this.writeQueue = next.catch(() => {});
        return next;
    }

    async getTable() {
        if (this.table) return this.table;
        const db = await this.getDb();
        const names = await db.tableNames();
        if (names.includes(TABLE_NAME)) {
            this.table = await db.openTable(TABLE_NAME);
            return this.table;
        }
        return null;
    }

    async addRows(rows) {
        if (!rows || rows.length === 0) return;
        return this.enqueueWrite(async () => {
            const db = await this.getDb();
            const existing = await this.getTable();
            if (!existing) {
                this.table = await db.createTable(TABLE_NAME, rows);
            } else {
                await existing.add(rows);
            }
        });
    }

    async deleteWhere(predicate) {
        return this.enqueueWrite(async () => {
            const table = await this.getTable();
            if (!table) return;
            await table.delete(predicate);
        });
    }

    async ensureFtsIndex() {
        return this.enqueueWrite(async () => {
            const table = await this.getTable();
            if (!table) return false;
            try {
                await table.optimize();
            } catch { /* ignore optimize errors on older/empty tables */ }
            try {
                await table.createIndex('text', {
                    config: lancedb.Index.fts(),
                    replace: true,
                });
                return true;
            } catch {
                // Fallback: try without replace option if older/newer API differs
                try {
                    await table.createIndex('text', {
                        config: lancedb.Index.fts(),
                    });
                    return true;
                } catch {
                    return false;
                }
            }
        });
    }

    async verify() {
        try {
            if (!(await fs.pathExists(this.dbPath))) {
                return { ok: false, error: 'Database directory not found' };
            }
            const db = await lancedb.connect(this.dbPath);
            const names = await db.tableNames();
            if (!names.includes(TABLE_NAME)) {
                return { ok: false, error: `Missing table "${TABLE_NAME}"` };
            }
            const table = await db.openTable(TABLE_NAME);
            await table.query().select(['id']).limit(1).toArray();
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err?.message || String(err) };
        }
    }
}

export async function verifyDb(rootDir = process.cwd(), indexDirName = null) {
    const store = getStore(rootDir, indexDirName);
    return store.verify();
}

/**
 * Returns a singleton SemanticStore for the given workspace/index directory.
 * Defaults to <DATA_DIR>/embed/<workspace-hash>/lancedb.
 * @param {string} [rootDir]
 * @param {string | null} [indexDirName]
 * @returns {SemanticStore}
 */
export function getStore(rootDir = process.cwd(), indexDirName = null) {
    const baseDir = indexDirName
        ? path.resolve(rootDir, indexDirName)
        : getWorkspaceIndexDir(rootDir);
    const dbPath = path.join(baseDir, 'lancedb');
    if (!stores.has(dbPath)) {
        stores.set(dbPath, new SemanticStore(dbPath));
    }
    return stores.get(dbPath);
}

export { TABLE_NAME };
