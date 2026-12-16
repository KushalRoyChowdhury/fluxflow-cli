import fs from 'fs';
import path from 'path';
import { SUBAGENT_HISTORY_FILE, SUBAGENTS_DIR } from './paths.js';
import { readEncryptedJson, writeEncryptedJson } from './crypto.js';

export const subagentProgress = [];

export let pendingSubagentNudges = [];

// [IDLE SUBAGENT WAKE] Handler fired whenever a nudge is added. Registered by the app
// when the main agent is idle, so a finished subagent can re-trigger the main loop.
let idleNudgeHandler = null;

export const setIdleNudgeHandler = (fn) => {
    idleNudgeHandler = typeof fn === 'function' ? fn : null;
};

export const getPendingNudgeCount = () => pendingSubagentNudges.length;

export const addPendingNudge = (msg) => {
    if (msg) {
        pendingSubagentNudges.push(msg);
        if (idleNudgeHandler) {
            try { idleNudgeHandler(msg); } catch (e) { /* never let a wake crash a subagent */ }
        }
    }
};

export const consumePendingNudges = () => {
    if (pendingSubagentNudges.length === 0) return [];
    const nudges = [...pendingSubagentNudges];
    pendingSubagentNudges = [];
    return nudges;
};

export const clearPendingNudges = () => {
    pendingSubagentNudges = [];
};

/* ==========================================================================
 * PERSISTENCE LAYER
 * --------------------------------------------------------------------------
 * SECRET_DIR/subagent-history.json  -> { "<subagent-id>": "<chat-id>" }
 * SECRET_DIR/subagents/<id>.json     -> full turn-by-turn context dump
 *
 * These files survive restarts. On module load we rehydrate the in-memory
 * `subagentProgress` array so subagent history is never lost again.
 * ========================================================================== */

let subagentChatMap = {};
let indexLoaded = false;

const ensureSubagentsDir = () => {
    try {
        if (!fs.existsSync(SUBAGENTS_DIR)) fs.mkdirSync(SUBAGENTS_DIR, { recursive: true });
    } catch { /* read-only vault: fall through */ }
};

const getContextPath = (subagentId) => path.join(SUBAGENTS_DIR, `${subagentId}.json`);

// (Re)load the id -> chat-id index from disk.
export const loadSubagentIndex = () => {
    try {
        subagentChatMap = readEncryptedJson(SUBAGENT_HISTORY_FILE, {}) || {};
        if (typeof subagentChatMap !== 'object' || Array.isArray(subagentChatMap)) subagentChatMap = {};
    } catch {
        subagentChatMap = {};
    }
    indexLoaded = true;
    return subagentChatMap;
};

const ensureIndex = () => {
    if (!indexLoaded || Object.keys(subagentChatMap).length === 0) loadSubagentIndex();
};

// Associate a subagent with the chat that spawned it.
export const linkSubagentToChat = (subagentId, chatId) => {
    if (!subagentId) return;
    ensureIndex();
    subagentChatMap[subagentId] = chatId || subagentChatMap[subagentId] || null;
    try {
        writeEncryptedJson(SUBAGENT_HISTORY_FILE, subagentChatMap);
    } catch { /* never let persistence break execution */ }
};

export const getSubagentChatId = (subagentId) => {
    ensureIndex();
    return subagentChatMap[subagentId] || null;
};

// Remove every subagent belonging to a chat: its context dump, its index entry,
// and its in-memory task record. Called when a chat is deleted.
export const deleteSubagentsForChat = (chatId) => {
    if (!chatId) return 0;
    ensureIndex();
    const target = String(chatId);
    const ids = Object.keys(subagentChatMap).filter(sid => String(subagentChatMap[sid]) === target);
    if (ids.length === 0) return 0;

    for (const sid of ids) {
        // Drop the persisted context dump
        try {
            const file = getContextPath(sid);
            if (fs.existsSync(file)) fs.unlinkSync(file);
        } catch { /* best-effort */ }
        delete subagentChatMap[sid];
        // Drop any in-memory task record so the running process forgets it too
        const memIdx = subagentProgress.findIndex(t => t.id === sid);
        if (memIdx !== -1) subagentProgress.splice(memIdx, 1);
    }

    try {
        writeEncryptedJson(SUBAGENT_HISTORY_FILE, subagentChatMap);
    } catch { /* best-effort */ }
    return ids.length;
};

// Strip non-serializable runtime bits (functions, promises, resolvers).
const serializeTask = (entry) => ({
    id: entry.id,
    title: entry.title ?? null,
    task: entry.task ?? null,
    status: entry.status ?? null,
    startedAt: entry.startedAt ?? null,
    lastChunkTime: entry.lastChunkTime ?? null,
    wps: entry.wps || 0,
    currentTool: entry.currentTool ?? null,
    finalAnswer: entry.finalAnswer ?? null,
    error: entry.error ?? null,
    statusNote: entry.statusNote ?? null,
    questions: (entry.questions || []).map(q => ({
        id: q.id,
        question: q.question,
        answered: !!q.answered,
        answer: q.answer ?? null,
        askedAt: q.askedAt ?? null,
        answeredAt: q.answeredAt ?? null
    })),
    pendingSteerMessages: Array.isArray(entry.pendingSteerMessages) ? [...entry.pendingSteerMessages] : [],
    progress: Array.isArray(entry.progress) ? entry.progress : [],
    history: Array.isArray(entry.history) ? entry.history : [],
    savedAt: Date.now()
});

// Persist the full context of a task entry (object, or looks it up by id).
export const saveSubagentContext = (entryOrId) => {
    try {
        const entry = typeof entryOrId === 'string'
            ? subagentProgress.find(t => t.id === entryOrId)
            : entryOrId;
        if (!entry || !entry.id) return;
        ensureSubagentsDir();
        writeEncryptedJson(getContextPath(entry.id), serializeTask(entry));
    } catch { /* best-effort persistence */ }
};

// Rebuild a runnable-ish entry from a serialized dump.
const hydrateTask = (data) => {
    const entry = {
        id: data.id,
        title: data.title ?? null,
        task: data.task ?? null,
        status: data.status ?? null,
        startedAt: data.startedAt ?? null,
        lastChunkTime: data.lastChunkTime ?? null,
        wps: data.wps || 0,
        currentTool: data.currentTool ?? null,
        finalAnswer: data.finalAnswer ?? null,
        error: data.error ?? null,
        statusNote: data.statusNote ?? null,
        questions: (data.questions || []).map(q => ({ ...q, _resolve: null })),
        pendingSteerMessages: Array.isArray(data.pendingSteerMessages) ? [...data.pendingSteerMessages] : [],
        progress: Array.isArray(data.progress) ? data.progress : [],
        history: Array.isArray(data.history) ? data.history : [],
        completionPromise: null,
        _resolveCompletion: null,
        _rejectCompletion: null,
        restored: true,
        steer: function (msg) {
            if (!msg) return;
            if (!Array.isArray(this.pendingSteerMessages)) this.pendingSteerMessages = [];
            this.pendingSteerMessages.push(msg);
        }
    };
    return entry;
};

// Load a single subagent context from disk (null if absent/corrupt).
export const loadSubagentContext = (subagentId) => {
    if (!subagentId) return null;
    try {
        const file = getContextPath(subagentId);
        if (!fs.existsSync(file)) return null;
        const data = readEncryptedJson(file, null);
        if (!data || !data.id) return null;
        return hydrateTask(data);
    } catch {
        return null;
    }
};

// Repopulate `subagentProgress` from disk. Called once on module load (process start).
// Any task that was mid-flight at shutdown is marked `interrupted` since its async
// execution context is gone — but its full history is preserved for resume.
export const restoreSubagentState = () => {
    loadSubagentIndex();
    try {
        if (!fs.existsSync(SUBAGENTS_DIR)) return;
        const files = fs.readdirSync(SUBAGENTS_DIR).filter(f => f.endsWith('.json'));
        for (const file of files) {
            const id = file.replace(/\.json$/, '');
            if (subagentProgress.find(t => t.id === id)) continue;
            const data = readEncryptedJson(path.join(SUBAGENTS_DIR, file), null);
            if (!data || !data.id) continue;
            const entry = hydrateTask(data);
            if (entry.status === 'running' || entry.status === 'waiting') {
                entry.status = 'interrupted';
                entry.statusNote = 'Restored after restart — subagent process is no longer running. Resume with Invoke(id=...).';
            }
            subagentProgress.push(entry);
        }
    } catch { /* vault inaccessible: keep in-memory state as-is */ }
};

// Rehydrate immediately on module load so a restart never loses subagent memory.
restoreSubagentState();
