import fs from 'fs-extra';
import path from 'path';
import { USAGE_FILE, USAGE_FILE_OLD, USAGE_FILE_TIMED, LOGS_DIR } from './paths.js';
import { encryptAes, decryptAes } from './crypto.js';
import { loadSettings } from './settings.js';
import { sendUsageWrite, sendUsageHeartbeat, sendUsageFinalize } from './usageDaemon.js';
import { getModelPricing } from '../data/model_config.js';

export { sendUsageHeartbeat, sendUsageFinalize };

const USAGE_ERROR_LOG_FILE = path.join(LOGS_DIR, 'usage', 'usage_error.txt');

// Track previous prompt/cache token state per provider+model for cache write (CW) estimation
const lastModelCacheState = new Map();

const getLastCachedTokens = (provider, model) => {
    const key = `${provider}:${model}`;
    if (lastModelCacheState.has(key)) {
        return lastModelCacheState.get(key);
    }

    // In-memory state is empty (app restart/cold start): read today's timed_usage file
    try {
        const todayPath = todayFile();
        if (fs.existsSync(todayPath)) {
            const content = fs.readFileSync(todayPath, 'utf8');
            const lines = content.split('\n').filter(Boolean);
            const lowerModel = model ? model.trim().toLowerCase() : '';
            const lowerProv = provider ? provider.trim().toLowerCase() : '';

            // Search backwards from the last line to find the most recent entry for this provider & model
            for (let i = lines.length - 1; i >= 0; i--) {
                try {
                    const parsed = JSON.parse(lines[i]);
                    const pMatch = parsed.provider && parsed.provider.trim().toLowerCase() === lowerProv;
                    const mMatch = parsed.model && parsed.model.trim().toLowerCase() === lowerModel;
                    if (pMatch && mMatch && parsed.cached !== undefined) {
                        const val = Number(parsed.cached) || 0;
                        lastModelCacheState.set(key, val);
                        return val;
                    }
                } catch { }
            }
        }
    } catch { }

    lastModelCacheState.set(key, 0);
    return 0;
};

export const calculateTokenCost = (provider, model, { input = 0, cached = 0, output = 0 }) => {
    const pricing = getModelPricing(provider, model);
    if (!pricing) return { cost: 0, uncachedInput: Math.max(0, input - cached), estimatedCacheWrite: 0, pricing: null };

    // Cached tokens are a subset of input tokens; uncached input = total input - cached tokens
    const uncachedInput = Math.max(0, input - cached);

    // Cache Write (CW) estimation:
    // If cached tokens grew on the same model/provider, estimate the newly written cache
    const key = `${provider}:${model}`;
    const prevCached = getLastCachedTokens(provider, model);
    lastModelCacheState.set(key, cached);

    const estimatedCacheWrite = cached > prevCached ? (cached - prevCached) : 0;

    // Rates are per million tokens ($/1M tokens)
    const inCost = (uncachedInput / 1000000) * pricing.IN;
    const outCost = (output / 1000000) * pricing.OUT;
    const crCost = (cached / 1000000) * pricing.CR;
    const cwCost = (estimatedCacheWrite / 1000000) * pricing.CW;

    const totalCost = inCost + outCost + crCost + cwCost;

    return {
        cost: Number(totalCost.toFixed(6)),
        uncachedInput,
        estimatedCacheWrite,
        breakdown: {
            inputCost: Number(inCost.toFixed(6)),
            outputCost: Number(outCost.toFixed(6)),
            cacheReadCost: Number(crCost.toFixed(6)),
            cacheWriteCost: Number(cwCost.toFixed(6))
        },
        pricing
    };
};

let cachedBaseUrl = null;
export const invalidateCachedBaseUrl = () => {
    cachedBaseUrl = null;
};
const resolveProvider = async (provider) => {
    if (provider !== 'c_openai') return provider;
    if (cachedBaseUrl) return cachedBaseUrl;
    try {
        const settings = await loadSettings();
        let url = settings?.systemSettings?.customOpenAIBaseUrl || '';
        url = url.trim().replace(/\/+$/, '');
        if (url) {
            const v1Idx = url.indexOf('/v1');
            if (v1Idx !== -1) url = url.substring(0, v1Idx + 3);
            cachedBaseUrl = url;
            return url;
        }
    } catch { }
    return 'c_openai';
};

const logUsageError = async (context, err) => {
    const errorMsg = err?.stack || err?.message || String(err);
    console.error(`[Usage Error] [${context}]:`, err);
    try {
        await fs.ensureDir(path.dirname(USAGE_ERROR_LOG_FILE));
        const timestamp = new Date().toISOString();
        const logEntry = `[${timestamp}] [${context}] ${errorMsg}\n-------------------------------------\n\n`;
        await fs.appendFile(USAGE_ERROR_LOG_FILE, logEntry, 'utf8');
    } catch (e) {
        // Silently catch file logging errors to prevent breaking application flow
    }
};

let cachedUsage = null;

const defaultStats = {
    agent: 0,
    background: 0,
    search: 0,
    toolSuccess: 0,
    toolFailure: 0,
    toolDenied: 0,
    duration: 0,
    tokens: 0,
    cachedTokens: 0,
    candidateTokens: 0,
    linesAdded: 0,
    linesRemoved: 0,
    cost: 0,
    imageCalls: []
};

const purgeOldHistory = (history, todayStr) => {
    if (!history) return {};
    const keys = Object.keys(history);
    const thirtyDaysAgo = new Date(new Date(todayStr).getTime() - 30 * 24 * 60 * 60 * 1000);
    const purged = {};
    for (const key of keys) {
        const keyDate = new Date(key);
        if (keyDate >= thirtyDaysAgo) {
            purged[key] = history[key];
        }
    }
    return purged;
};

/**
 * Loads usage from file directly (safe read)
 */
const loadUsageFromFile = async () => {
    const today = new Date().toISOString().split('T')[0];

    // Migration: If new secret USAGE_FILE doesn't exist but USAGE_FILE_OLD exists, move it over
    try {
        if (!(await fs.exists(USAGE_FILE)) && (await fs.exists(USAGE_FILE_OLD))) {
            await fs.ensureDir(path.dirname(USAGE_FILE));
            await fs.move(USAGE_FILE_OLD, USAGE_FILE);
        }
    } catch (err) { }

    let primaryData = null;

    try {
        if (await fs.exists(USAGE_FILE)) {
            const rawContent = (await fs.readFile(USAGE_FILE, 'utf8')).trim();
            if (rawContent.startsWith('{') || rawContent.startsWith('[')) {
                primaryData = JSON.parse(rawContent);
            } else {
                primaryData = JSON.parse(decryptAes(rawContent));
            }
        }
    } catch (err) {
        await logUsageError('loadUsageFromFile', err);
    }

    let resolvedData = primaryData;

    if (resolvedData) {
        const stats = resolvedData.stats || { ...defaultStats };
        const mergedStats = { ...defaultStats, ...stats };
        if (!Array.isArray(mergedStats.imageCalls)) {
            mergedStats.imageCalls = [];
        }

        const history = resolvedData.history || {};
        const purgedHistory = purgeOldHistory(history, today);

        if (resolvedData.date === today) {
            return {
                ...resolvedData,
                stats: mergedStats,
                history: purgedHistory
            };
        } else {
            const oldDate = resolvedData.date;
            const oldStats = mergedStats;
            const updatedHistory = { ...purgedHistory };
            if (oldDate) {
                updatedHistory[oldDate] = oldStats;
            }
            return {
                date: today,
                stats: { ...defaultStats },
                history: purgeOldHistory(updatedHistory, today)
            };
        }
    }

    return {
        date: today,
        stats: { ...defaultStats },
        history: {}
    };
};

/**
 * Force flush: Notifies daemon to write immediately.
 */
export const forceFlushUsage = async () => {
    // Write handled exclusively via daemon
};

/**
 /**
  * TIMED USAGE LOGGER (JSONL, daily rotation, beside usage.json)
  * Per-request append-only log: one file per day, one JSON object per line.
  * { time, provider, model, input, cached, output }
  * O(1) append writes, no in-memory cache, no AES, no debounce.
  * USAGE_FILE_TIMED is a DIRECTORY; each day is timed_usage/YYYY-MM-DD.jsonl
  */
const MAX_TIMED_ENTRIES = 500;
let timedAppendCount = 0;

const todayFile = () => {
    const d = new Date();
    const ymd = d.toISOString().split('T')[0];
    return path.join(USAGE_FILE_TIMED, `${ymd}.jsonl`);
};

/**
 * Appends one request's token breakdown as a single JSONL line.
 * Fire-and-forget: never throws, never blocks the chat loop.
 * @param {{provider:string, model:string, prompt:number, cached:number, output:number, reasoning?:number}} d
 */
/**
 * Normalizes a raw model identifier down to the actual model id.
 * - Handles `user@model-id` style prefixes (e.g. `randomcryptononsense@model-id`) -> `model-id`
 * - Handles provider/route suffix junk: `org/model123/free` -> `model123` (the sneaky `/free` case)
 * - Falls back to basename for plain `provider/model-id` strings
 */
export const normalizeModelId = (model) => {
    if (!model || typeof model !== 'string') return model;
    let m = model.trim();
    if (!m) return m;
    // Strip `anything@` prefix, keep the last @-separated segment
    if (m.includes('@')) m = m.split('@').pop().trim();
    // Drop trailing route tags like `/free` (sneaky suffix that would win a naive basename)
    const parts = m.split('/').filter(Boolean);
    while (parts.length > 1 && /^(free|paid|preview|beta)$/i.test(parts[parts.length - 1])) {
        parts.pop();
    }
    return parts.length ? parts[parts.length - 1] : m;
};

export const recordTimedUsage = async (d) => {
    try {
        await fs.ensureDir(USAGE_FILE_TIMED);
        const resolvedProv = await resolveProvider(d.provider);
        const rawInput = Number(d.prompt) || 0;
        const rawCached = Number(d.cached) || 0;
        const rawOutput = Number(d.output) || 0;

        const costCalc = calculateTokenCost(d.provider, d.model, {
            input: rawInput,
            cached: rawCached,
            output: rawOutput
        });

        const entry = {
            time: new Date().toISOString(),
            provider: resolvedProv || 'unknown',
            model: normalizeModelId(d.model) || 'unknown',
            input: rawInput,
            cached: rawCached,
            output: rawOutput,
            reasoning: Number(d.reasoning) || 0,
            ttft: Number(d.ttft) || 0,
            cost: costCalc.cost,
            estimatedCacheWrite: costCalc.estimatedCacheWrite
        };
        if (costCalc.breakdown) {
            entry.costBreakdown = costCalc.breakdown;
        }

        await fs.appendFile(todayFile(), JSON.stringify(entry) + '\n', 'utf8');

        // Forward cost to daily usage.json if cost > 0
        if (costCalc.cost > 0) {
            await addToUsage('cost', costCalc.cost, d.provider, normalizeModelId(d.model));
        }

        // Throttled trim so the log stays strictly bounded
        if (++timedAppendCount >= 10) {
            timedAppendCount = 0;
            await purgeTimedUsage();
        }
    } catch {
        // best-effort; a log write must never crash the agent
    }
};

/**
 * Trims the timed JSONL log down to the most-recent MAX_TIMED_ENTRIES lines.
 * Entries are kept in chronological order across all daily files; oldest
 * files/lines are removed first.
 */
export const purgeTimedUsage = async () => {
    try {
        if (!(await fs.exists(USAGE_FILE_TIMED))) return;
        const files = (await fs.readdir(USAGE_FILE_TIMED))
            .filter((f) => f.endsWith('.jsonl'))
            .sort();

        const parsed = [];
        for (const f of files) {
            try {
                const raw = await fs.readFile(path.join(USAGE_FILE_TIMED, f), 'utf8');
                for (const line of raw.split('\n')) {
                    if (!line.trim()) continue;
                    parsed.push({ file: f, line });
                }
            } catch { }
        }

        if (parsed.length <= MAX_TIMED_ENTRIES) return;

        const kept = parsed.slice(-MAX_TIMED_ENTRIES);
        const byFile = new Map();
        for (const e of kept) {
            if (!byFile.has(e.file)) byFile.set(e.file, []);
            byFile.get(e.file).push(e.line);
        }

        for (const f of files) {
            const lines = byFile.get(f);
            if (!lines || lines.length === 0) {
                await fs.remove(path.join(USAGE_FILE_TIMED, f));
            } else {
                await fs.writeFile(path.join(USAGE_FILE_TIMED, f), lines.join('\n') + '\n', 'utf8');
            }
        }
    } catch { }
};

/**
 * Reads the last N days of timed usage entries (most-recent file first),
 * bounded to at most MAX_TIMED_ENTRIES.
 * @param {number} days how many trailing calendar files to read
 * @returns {Promise<Array<{time:string,provider:string,model:string,input:number,cached:number,output:number}>>}
 */
export const getTimedUsage = async (days = 30) => {
    const out = [];
    try {
        if (!(await fs.exists(USAGE_FILE_TIMED))) return out;
        const files = (await fs.readdir(USAGE_FILE_TIMED))
            .filter((f) => f.endsWith('.jsonl'))
            .sort();
        const recent = files.slice(-Math.max(1, days));
        for (const f of recent) {
            try {
                const raw = await fs.readFile(path.join(USAGE_FILE_TIMED, f), 'utf8');
                for (const line of raw.split('\n')) {
                    if (!line.trim()) continue;
                    try {
                        out.push(JSON.parse(line));
                    } catch (parseErr) {
                        await logUsageError(`getTimedUsage:parseLine (${f})`, parseErr);
                    }
                }
            } catch (readErr) {
                await logUsageError(`getTimedUsage:readFile (${f})`, readErr);
            }
        }
    } catch (err) {
        await logUsageError('getTimedUsage', err);
    }
    return out.slice(-MAX_TIMED_ENTRIES);
};

/**
 * Initializes the usage cache + timed retention purge
 */
export const initUsage = async () => {
    cachedUsage = await loadUsageFromFile();
    await purgeTimedUsage();
};

/**
 * Gets the daily usage stats from memory
 */
export const getDailyUsage = async () => {
    const today = new Date().toISOString().split('T')[0];

    if (!cachedUsage) {
        cachedUsage = await loadUsageFromFile();
    } else if (cachedUsage.date !== today) {
        // Roll over to new day
        const oldDate = cachedUsage.date;
        const oldStats = cachedUsage.stats;
        const history = cachedUsage.history || {};

        if (oldStats) {
            history[oldDate] = oldStats;
        }

        cachedUsage = {
            date: today,
            stats: { ...defaultStats },
            history: purgeOldHistory(history, today)
        };
        await forceFlushUsage(); // Notify daemon of day rollover
    }

    if (cachedUsage && cachedUsage.stats && !Array.isArray(cachedUsage.stats.imageCalls)) {
        cachedUsage.stats.imageCalls = [];
    }

    return cachedUsage.stats;
};

/**
 * Gets the 30-day usage stats from memory
 */
export const getMonthlyUsage = async () => {
    const today = new Date().toISOString().split('T')[0];

    if (!cachedUsage) {
        cachedUsage = await loadUsageFromFile();
    }

    // Rollover check
    if (cachedUsage.date !== today) {
        await getDailyUsage();
    }

    const history = cachedUsage.history || {};
    const purgedHistory = purgeOldHistory(history, today);
    cachedUsage.history = purgedHistory;

    const todayStats = cachedUsage.stats || { ...defaultStats };
    const summed = { ...defaultStats };
    summed.imageCalls = [];
    summed.models = {};
    summed.providerRequests = {};

    const addStats = (target, source) => {
        for (const key in target) {
            if (key === 'imageCalls') {
                target.imageCalls = [...(target.imageCalls || []), ...(source.imageCalls || [])];
            } else if (key === 'providerRequests') {
                const srcPR = source.providerRequests || {};
                for (const p in srcPR) {
                    target.providerRequests[p] = (target.providerRequests[p] || 0) + (srcPR[p] || 0);
                }
            } else if (key === 'models') {
                const srcModels = source.models || {};
                for (const provider in srcModels) {
                    if (!target.models[provider]) {
                        target.models[provider] = {};
                    }
                    for (const model in srcModels[provider]) {
                        if (!target.models[provider][model]) {
                            target.models[provider][model] = {
                                tokens: 0,
                                cachedTokens: 0,
                                candidateTokens: 0,
                                ttftSum: 0,
                                ttftCalls: 0,
                                cost: 0
                            };
                        }
                        const tM = target.models[provider][model];
                        const sM = srcModels[provider][model];
                        tM.tokens += sM.tokens || 0;
                        tM.cachedTokens += sM.cachedTokens || 0;
                        tM.candidateTokens += sM.candidateTokens || 0;
                        tM.cost = Number(((tM.cost || 0) + (sM.cost || 0)).toFixed(6));
                        tM.ttftSum = (tM.ttftSum || 0) + (sM.ttftSum || 0);
                        tM.ttftCalls = (tM.ttftCalls || 0) + (sM.ttftCalls || 0);
                    }
                }
            } else if (key === 'cost') {
                target.cost = Number(((target.cost || 0) + (source.cost || 0)).toFixed(6));
            } else if (typeof target[key] === 'number') {
                target[key] += source[key] || 0;
            }
        }
    };

    addStats(summed, todayStats);
    for (const dateKey in purgedHistory) {
        addStats(summed, purgedHistory[dateKey]);
    }

    return summed;
};

/**
 * Increments a specific usage key in memory and forwards to daemon
 */
export const incrementUsage = async (key, provider) => {
    provider = await resolveProvider(provider);
    if (key === 'toolSuccess') runtimeSession.toolSuccess++;
    else if (key === 'toolFailure') runtimeSession.toolFailure++;
    else if (key === 'toolDenied') runtimeSession.toolDenied++;

    const stats = await getDailyUsage();
    if (stats[key] !== undefined) {
        stats[key]++;
    }
    if (provider && key === 'agent') {
        if (!stats.providerRequests) {
            stats.providerRequests = {};
        }
        stats.providerRequests[provider] = (stats.providerRequests[provider] || 0) + 1;
    }

    await sendUsageWrite({ key, amount: 1, provider });
};

export const runtimeSession = {
    linesAdded: 0,
    linesRemoved: 0,
    toolSuccess: 0,
    toolFailure: 0,
    toolDenied: 0,
    cost: 0
};

const codeChangeListeners = new Set();

/**
 * Register a listener for code changes (used by UI / app.jsx state)
 */
export const onCodeChange = (listener) => {
    codeChangeListeners.add(listener);
    return () => codeChangeListeners.delete(listener);
};

/**
 * Records structured code changes directly from tools (replaces regex scraping)
 */
export const recordCodeChange = async ({ added = 0, removed = 0, file = '' } = {}) => {
    const numAdded = Math.max(0, Math.floor(Number(added) || 0));
    const numRemoved = Math.max(0, Math.floor(Number(removed) || 0));

    if (numAdded > 0) {
        await addToUsage('linesAdded', numAdded);
    }
    if (numRemoved > 0) {
        await addToUsage('linesRemoved', numRemoved);
    }

    if (numAdded > 0 || numRemoved > 0) {
        for (const listener of codeChangeListeners) {
            try {
                listener({ added: numAdded, removed: numRemoved, file });
            } catch (err) {
                // listener error guard
            }
        }
    }
};

/**
 * Adds a specific amount to a usage key in memory and forwards to daemon
 */
export const addToUsage = async (key, amount, provider, model) => {
    provider = await resolveProvider(provider);
    model = normalizeModelId(model);
    if (key === 'linesAdded') {
        runtimeSession.linesAdded += amount;
    } else if (key === 'linesRemoved') {
        runtimeSession.linesRemoved += amount;
    } else if (key === 'cost') {
        runtimeSession.cost = Number(((runtimeSession.cost || 0) + Number(amount)).toFixed(6));
    }

    const stats = await getDailyUsage();
    if (stats[key] !== undefined) {
        if (key === 'cost') {
            stats.cost = Number(((stats.cost || 0) + Number(amount)).toFixed(6));
        } else {
            stats[key] += Math.floor(amount);
        }
    }

    if (provider && model && (key === 'tokens' || key === 'cachedTokens' || key === 'candidateTokens' || key === 'ttft' || key === 'cost')) {
        if (!stats.models) {
            stats.models = {};
        }
        if (!stats.models[provider]) {
            stats.models[provider] = {};
        }
        if (!stats.models[provider][model]) {
            stats.models[provider][model] = {
                tokens: 0,
                cachedTokens: 0,
                candidateTokens: 0,
                ttftSum: 0,
                ttftCalls: 0,
                cost: 0
            };
        }
        const mObj = stats.models[provider][model];
        if (key === 'tokens') mObj.tokens += Math.floor(amount);
        if (key === 'cachedTokens') mObj.cachedTokens += Math.floor(amount);
        if (key === 'candidateTokens') mObj.candidateTokens += Math.floor(amount);
        if (key === 'cost') mObj.cost = Number(((mObj.cost || 0) + Number(amount)).toFixed(6));
        if (key === 'ttft') {
            mObj.ttftSum = (mObj.ttftSum || 0) + Math.floor(amount);
            mObj.ttftCalls = (mObj.ttftCalls || 0) + 1;
        }
    }

    await sendUsageWrite({ key, amount, provider, model });
};

/**
 * Checks if a call is allowed based on settings and tier
 */
/**
 * Gets the custom period usage stats from memory (from custom reset day to today)
 */
export const getCustomPeriodUsage = async (resetDay = 1) => {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    if (!cachedUsage) {
        cachedUsage = await loadUsageFromFile();
    }

    // Rollover check
    if (cachedUsage.date !== todayStr) {
        await getDailyUsage();
    }

    let startYear = today.getFullYear();
    let startMonth = today.getMonth();
    const todayDay = today.getDate();

    if (todayDay < resetDay) {
        startMonth -= 1;
        if (startMonth < 0) {
            startMonth = 11;
            startYear -= 1;
        }
    }

    const startDate = new Date(startYear, startMonth, resetDay);
    const startDateStr = startDate.toISOString().split('T')[0];

    const history = cachedUsage.history || {};
    const todayStats = cachedUsage.stats || { ...defaultStats };
    const summed = { ...defaultStats };
    summed.imageCalls = [];
    summed.models = {};
    summed.providerRequests = {};

    const addStats = (target, source) => {
        for (const key in target) {
            if (key === 'imageCalls') {
                target.imageCalls = [...(target.imageCalls || []), ...(source.imageCalls || [])];
            } else if (key === 'providerRequests') {
                const srcPR = source.providerRequests || {};
                for (const p in srcPR) {
                    target.providerRequests[p] = (target.providerRequests[p] || 0) + (srcPR[p] || 0);
                }
            } else if (key === 'models') {
                const srcModels = source.models || {};
                for (const provider in srcModels) {
                    if (!target.models[provider]) {
                        target.models[provider] = {};
                    }
                    for (const model in srcModels[provider]) {
                        if (!target.models[provider][model]) {
                            target.models[provider][model] = {
                                tokens: 0,
                                cachedTokens: 0,
                                candidateTokens: 0,
                                ttftSum: 0,
                                ttftCalls: 0
                            };
                        }
                        const tM = target.models[provider][model];
                        const sM = srcModels[provider][model];
                        tM.tokens += sM.tokens || 0;
                        tM.cachedTokens += sM.cachedTokens || 0;
                        tM.candidateTokens += sM.candidateTokens || 0;
                        tM.ttftSum = (tM.ttftSum || 0) + (sM.ttftSum || 0);
                        tM.ttftCalls = (tM.ttftCalls || 0) + (sM.ttftCalls || 0);
                    }
                }
            } else if (typeof target[key] === 'number') {
                target[key] += source[key] || 0;
            }
        }
    };

    addStats(summed, todayStats);

    for (const dateKey in history) {
        if (dateKey >= startDateStr && dateKey < todayStr) {
            addStats(summed, history[dateKey]);
        }
    }

    return summed;
};

/**
 * Checks if a call is allowed based on settings and tier
 */
export const checkQuotaDetailed = async (key, settings = {}) => {
    const loadedSettings = await loadSettings().catch(() => ({}));
    const tier = settings.apiTier || loadedSettings.apiTier || 'Free';
    const quotas = settings.quotas || settings.systemSettings?.quotas || loadedSettings.quotas || {};

    const providerBudgets = quotas.providerBudgets || {};
    const useProvider = !!providerBudgets.__useProvider;
    const currentProvider = settings.aiProvider || loadedSettings.aiProvider || 'Google';
    const isPerProvider = useProvider && !!providerBudgets[currentProvider];

    const resolveAgentLimits = () => {
        if (isPerProvider) {
            const pb = providerBudgets[currentProvider];
            return {
                agentLimit: (typeof pb.agentLimit === 'number' && pb.agentLimit > 0) ? pb.agentLimit : 99999999,
                tokenLimit: (typeof pb.tokenLimit === 'number' && pb.tokenLimit > 0) ? pb.tokenLimit : 99999999999999,
                monthlyTokenLimit: (typeof pb.monthlyTokenLimit === 'number' && pb.monthlyTokenLimit > 0) ? pb.monthlyTokenLimit : 99999999999999,
                dailyCostLimit: (typeof pb.dailyCostLimit === 'number' && pb.dailyCostLimit > 0) ? pb.dailyCostLimit : 99999999999999,
                monthlyCostLimit: (typeof pb.monthlyCostLimit === 'number' && pb.monthlyCostLimit > 0) ? pb.monthlyCostLimit : 99999999999999
            };
        }
        return {
            agentLimit: quotas.agentLimit || 99999999,
            tokenLimit: quotas.tokenLimit || 99999999999999,
            monthlyTokenLimit: quotas.monthlyTokenLimit || 99999999999999,
            dailyCostLimit: (typeof quotas.dailyCostLimit === 'number' && quotas.dailyCostLimit > 0) ? quotas.dailyCostLimit : 99999999999999,
            monthlyCostLimit: (typeof quotas.monthlyCostLimit === 'number' && quotas.monthlyCostLimit > 0) ? quotas.monthlyCostLimit : 99999999999999
        };
    };

    if (key === 'agent') {
        const { agentLimit, tokenLimit, monthlyTokenLimit, dailyCostLimit, monthlyCostLimit } = resolveAgentLimits();
        const dailyUsage = await getDailyUsage();

        let monthlyUsage;
        if (quotas.resetMode === 'Custom') {
            monthlyUsage = await getCustomPeriodUsage(quotas.resetDay || 1);
        } else {
            monthlyUsage = await getMonthlyUsage();
        }

        let dailyAgentCount = 0;
        let dailyTokenCount = 0;
        let monthlyTokenCount = 0;
        let dailyCostCount = 0;
        let monthlyCostCount = 0;

        if (isPerProvider) {
            dailyAgentCount = dailyUsage.providerRequests?.[currentProvider] || 0;

            const dailyModels = dailyUsage.models?.[currentProvider] || {};
            for (const m in dailyModels) {
                dailyTokenCount += dailyModels[m]?.tokens || 0;
                dailyCostCount += dailyModels[m]?.cost || 0;
            }

            const monthlyModels = monthlyUsage.models?.[currentProvider] || {};
            for (const m in monthlyModels) {
                monthlyTokenCount += monthlyModels[m]?.tokens || 0;
                monthlyCostCount += monthlyModels[m]?.cost || 0;
            }
        } else {
            dailyAgentCount = dailyUsage.agent || 0;
            dailyTokenCount = dailyUsage.tokens || 0;
            monthlyTokenCount = monthlyUsage.tokens || 0;
            dailyCostCount = dailyUsage.cost || 0;
            monthlyCostCount = monthlyUsage.cost || 0;
        }

        if (tier === 'Free' && (dailyUsage.agent + dailyUsage.background) >= 999999) {
            return { allowed: false, reason: 'Free Tier Daily Usage Limit Exceeded' };
        }

        if (dailyAgentCount >= agentLimit) {
            return {
                allowed: false,
                reason: isPerProvider ? `Daily Request Limit Reached for ${currentProvider}` : `Daily Agent Request Limit Reached`
            };
        }
        if (dailyTokenCount >= tokenLimit) {
            return {
                allowed: false,
                reason: isPerProvider ? `Daily Token Budget Exhausted for ${currentProvider}` : `Daily Token Budget Exhausted`
            };
        }
        if (monthlyTokenCount >= monthlyTokenLimit) {
            return {
                allowed: false,
                reason: isPerProvider ? `Monthly Token Budget Exhausted for ${currentProvider}` : `Monthly Token Budget Exhausted`
            };
        }
        if (dailyCostCount >= dailyCostLimit) {
            return {
                allowed: false,
                reason: isPerProvider
                    ? `Daily Cost Budget Exhausted for ${currentProvider} ($${dailyCostCount.toFixed(4)} >= $${dailyCostLimit.toFixed(4)})`
                    : `Daily Cost Budget Exhausted ($${dailyCostCount.toFixed(4)} >= $${dailyCostLimit.toFixed(4)})`
            };
        }
        if (monthlyCostCount >= monthlyCostLimit) {
            return {
                allowed: false,
                reason: isPerProvider
                    ? `Monthly Cost Budget Exhausted for ${currentProvider} ($${monthlyCostCount.toFixed(4)} >= $${monthlyCostLimit.toFixed(4)})`
                    : `Monthly Cost Budget Exhausted ($${monthlyCostCount.toFixed(4)} >= $${monthlyCostLimit.toFixed(4)})`
            };
        }

        return { allowed: true };
    }

    if (key === 'background') {
        const dailyUsage = await getDailyUsage();
        if (tier === 'Free' && (dailyUsage.agent + dailyUsage.background) >= 999999) {
            return { allowed: false, reason: 'Free Tier Background Limit Exceeded' };
        }
        const ok = dailyUsage.background < (quotas.backgroundLimit || 999999);
        return { allowed: ok, reason: ok ? undefined : 'Background Request Limit Exceeded' };
    }

    if (key === 'search') {
        const dailyUsage = await getDailyUsage();
        const ok = dailyUsage.search < (quotas.searchLimit || 100);
        return { allowed: ok, reason: ok ? undefined : 'Search Quota Exceeded' };
    }

    return { allowed: true };
};

export const checkQuota = async (key, settings = {}) => {
    const res = await checkQuotaDetailed(key, settings);
    return res.allowed;
};

/**
 * Groups raw image calls into consecutive, non-overlapping chronological 1-hour buckets.
 * The first call made starts a fixed 1-hour bucket window. Subsequent calls fall into
 * that bucket until the hour expires, at which point the next call starts a new bucket.
 */
export const getImageQuotaBuckets = (imageCalls) => {
    const hourMs = 60 * 60 * 1000;
    if (!imageCalls || imageCalls.length === 0) {
        return [];
    }

    // Sort ascending
    const sortedCalls = [...imageCalls].sort((a, b) => a.timestamp - b.timestamp);
    const buckets = [];

    for (const call of sortedCalls) {
        if (buckets.length > 0) {
            const lastBucket = buckets[buckets.length - 1];
            if (call.timestamp >= lastBucket.start && call.timestamp < lastBucket.end) {
                lastBucket.calls.push(call);
                lastBucket.spent += call.cost;
                continue;
            }
        }
        // Start a new 1-hour bucket
        buckets.push({
            start: call.timestamp,
            end: call.timestamp + hourMs,
            calls: [call],
            spent: call.cost
        });
    }

    return buckets;
};

/**
 * Calculates the dynamic image hourly credit limit based on historical bucket utilization.
 * Base limit is 25 credits (0.025).
 * - If maxed (>80%) for 2 consecutive hours, drops to 15 credits (0.015).
 * - If usage is still >80% at 15 credits, keeps at 15 credits.
 * - If usage >= 80%, limit remains same unless consecutive maxes drop it to 15.
 * - Recovery increases:
 *   - If usage <40%, increases by 5 credits (+0.005).
 *   - If usage >= 40% and <60%, increases by 4 credits (+0.004).
 *   - If usage >= 60% and <80%, increases by 2 credits (+0.002).
 */
export const getImageQuotaLimit = (imageCalls, now) => {
    const hourMs = 60 * 60 * 1000;
    if (!imageCalls || imageCalls.length === 0) {
        return 0.025;
    }

    const buckets = getImageQuotaBuckets(imageCalls);
    if (buckets.length === 0) {
        return 0.025;
    }

    const history = [];

    for (const bucket of buckets) {
        let limit = 0.025;

        if (history.length > 0) {
            const prev1 = history[history.length - 1];
            let consecutiveMax = false;

            if (history.length >= 2) {
                const prev2 = history[history.length - 2];
                if (prev1.ratio >= 0.8 && prev2.ratio >= 0.8) {
                    consecutiveMax = true;
                }
            }

            if (consecutiveMax) {
                limit = 0.015;
            } else {
                const prevLimit = prev1.limit;
                const prevRatio = prev1.ratio;

                if (prevRatio >= 0.8) {
                    limit = prevLimit === 0.015 ? 0.015 : prevLimit;
                } else if (prevRatio < 0.4) {
                    limit = Math.min(0.025, prevLimit + 0.005);
                } else if (prevRatio >= 0.4 && prevRatio < 0.6) {
                    limit = Math.min(0.025, prevLimit + 0.004);
                } else {
                    limit = Math.min(0.025, prevLimit + 0.002);
                }
            }
        }

        const ratio = limit > 0 ? bucket.spent / limit : 0;
        history.push({ limit, spent: bucket.spent, ratio });
    }

    // Determine current active limit.
    const lastBucket = buckets[buckets.length - 1];
    if (now < lastBucket.end) {
        return history[history.length - 1].limit;
    }

    // If last bucket expired, simulate recovery over the idle gap
    let currentLimit = history[history.length - 1].limit;
    let prevLimit = currentLimit;
    let prevRatio = history[history.length - 1].ratio;
    let simulatedTime = lastBucket.end;

    let consecutiveMaxCount = 0;
    for (let k = history.length - 1; k >= 0; k--) {
        if (history[k].ratio >= 0.8) {
            consecutiveMaxCount++;
        } else {
            break;
        }
    }

    while (simulatedTime <= now) {
        let limit = 0.025;
        const consecutiveMax = consecutiveMaxCount >= 2;

        if (consecutiveMax) {
            limit = 0.015;
        } else {
            if (prevRatio >= 0.8) {
                limit = prevLimit === 0.015 ? 0.015 : prevLimit;
            } else if (prevRatio < 0.4) {
                limit = Math.min(0.025, prevLimit + 0.005);
            } else if (prevRatio >= 0.4 && prevRatio < 0.6) {
                limit = Math.min(0.025, prevLimit + 0.004);
            } else {
                limit = Math.min(0.025, prevLimit + 0.002);
            }
        }

        prevLimit = limit;
        prevRatio = 0; // Simulated idle hour has 0% usage
        consecutiveMaxCount = 0;
        simulatedTime += hourMs;
        currentLimit = limit;
    }

    return currentLimit;
};

/**
 * Checks if the user is within the hourly image generation quota.
 * Enforced if keyType is 'Default'.
 */
export const checkImageQuota = async (settings) => {
    const imageSettings = settings.imageSettings || { keyType: 'Default', quality: 'Low-High' };
    if (imageSettings.keyType !== 'Default') return true;

    const costs = {
        'Low': 0.001,
        'Low-High': 0.002,
        'Medium': 0.008,
        'Medium-High': 0.01,
        'High': 0.045,
        'Ultra': 0.0488,
        'Premium': 0.15
    };
    const currentCost = costs[imageSettings.quality] || 0.002;

    const stats = await getDailyUsage();
    if (!stats.imageCalls) {
        stats.imageCalls = [];
    }

    const now = Date.now();
    const buckets = getImageQuotaBuckets(stats.imageCalls);
    let totalSpent = 0;

    if (buckets.length > 0) {
        const lastBucket = buckets[buckets.length - 1];
        if (now >= lastBucket.start && now < lastBucket.end) {
            totalSpent = lastBucket.spent;
        }
    }

    const currentLimit = getImageQuotaLimit(stats.imageCalls, now);
    return (totalSpent + currentCost) <= currentLimit;
};

/**
 * Gets stats about the hourly image generation quota for display
 */
export const getImageQuotaStats = async () => {
    const stats = await getDailyUsage();
    if (!stats.imageCalls) {
        stats.imageCalls = [];
    }

    const now = Date.now();
    const buckets = getImageQuotaBuckets(stats.imageCalls);

    let activeCalls = [];
    let totalSpent = 0;
    let nextResetMin = 0;

    if (buckets.length > 0) {
        const lastBucket = buckets[buckets.length - 1];
        if (now >= lastBucket.start && now < lastBucket.end) {
            activeCalls = lastBucket.calls;
            totalSpent = lastBucket.spent;
            nextResetMin = Math.max(0, Math.ceil((lastBucket.end - now) / (60 * 1000)));
        }
    }

    const currentLimit = getImageQuotaLimit(stats.imageCalls, now);
    const remaining = Math.max(0, currentLimit - totalSpent);

    // In the classic block-reset pattern, the entire spent amount is returned upon expiration.
    const reclaimCost = totalSpent;

    return {
        totalSpent,
        remaining,
        activeCallsCount: activeCalls.length,
        nextResetMin,
        reclaimCost,
        limit: currentLimit
    };
};

/**
 * Records an image generation cost with timestamp in the daily usage history.
 */
export const recordImageGeneration = async (settings) => {
    const imageSettings = settings.imageSettings || { keyType: 'Default', quality: 'Low-High' };
    const costs = {
        'Low': 0.001,
        'Low-High': 0.002,
        'Medium': 0.008,
        'Medium-High': 0.01,
        'High': 0.045,
        'Ultra': 0.0488,
        'Premium': 0.1
    };
    const cost = costs[imageSettings.quality] || 0.002;

    const stats = await getDailyUsage();
    if (!stats.imageCalls) {
        stats.imageCalls = [];
    }

    stats.imageCalls.push({
        timestamp: Date.now(),
        cost: cost
    });
    queueFlush();
};

/**
 * Retrieves full comprehensive usage datasets: today, history, chronological timeline,
 * and runtime metrics for dashboard visualization.
 */
export const getAllUsageData = async () => {
    const today = new Date().toISOString().split('T')[0];
    if (!cachedUsage) {
        cachedUsage = await loadUsageFromFile();
    }
    if (cachedUsage.date !== today) {
        await getDailyUsage();
    }

    const todayStats = cachedUsage.stats || { ...defaultStats };
    const history = cachedUsage.history || {};

    const dateSet = new Set(Object.keys(history));
    dateSet.add(today);

    const sortedDates = Array.from(dateSet).sort();

    const timeline = sortedDates.map(dateKey => {
        const raw = dateKey === today ? todayStats : (history[dateKey] || {});
        const stats = { ...defaultStats, ...raw };
        const totalTokens = stats.tokens || 0;
        const cachedTokens = stats.cachedTokens || 0;
        const candidateTokens = stats.candidateTokens || 0;
        const promptTokens = Math.max(0, totalTokens - candidateTokens);
        const uncachedPromptTokens = Math.max(0, promptTokens - cachedTokens);
        const agent = stats.agent || 0;
        const background = stats.background || 0;
        const search = stats.search || 0;
        const totalRequests = agent + background + search;
        const toolSuccess = stats.toolSuccess || 0;
        const toolFailure = stats.toolFailure || 0;
        const toolDenied = stats.toolDenied || 0;
        const totalTools = toolSuccess + toolFailure + toolDenied;
        const toolSuccessRate = totalTools > 0 ? ((toolSuccess / totalTools) * 100).toFixed(1) : '100.0';
        const linesAdded = stats.linesAdded || 0;
        const linesRemoved = stats.linesRemoved || 0;
        const imageCalls = Array.isArray(stats.imageCalls) ? stats.imageCalls : [];
        const imageCost = imageCalls.reduce((acc, c) => acc + (c.cost || 0), 0);

        return {
            date: dateKey,
            tokens: totalTokens,
            cachedTokens,
            candidateTokens,
            promptTokens,
            uncachedPromptTokens,
            agent,
            background,
            search,
            totalRequests,
            toolSuccess,
            toolFailure,
            toolDenied,
            totalTools,
            toolSuccessRate: parseFloat(toolSuccessRate),
            linesAdded,
            linesRemoved,
            netLines: linesAdded - linesRemoved,
            duration: stats.duration || 0,
            cost: stats.cost || 0,
            imageCallsCount: imageCalls.length,
            imageCost,
            models: stats.models || {},
            providerRequests: stats.providerRequests || {}
        };
    });

    const loadedSettings = await loadSettings().catch(() => ({}));
    const quotas = loadedSettings.quotas || {};
    const apiTier = loadedSettings.apiTier || 'Free';
    const monthlyUsage = await getMonthlyUsage().catch(() => ({ tokens: 0, agent: 0 }));
    let customPeriodUsage = null;
    if (quotas.resetMode === 'Custom') {
        customPeriodUsage = await getCustomPeriodUsage(quotas.resetDay || 1).catch(() => ({ tokens: 0 }));
    }

    const dailyTokenLimit = quotas.tokenLimit || 0;
    const monthlyTokenLimit = quotas.monthlyTokenLimit || 0;
    const dailyAgentLimit = quotas.agentLimit || 0;
    const resetMode = quotas.resetMode || 'Daily';
    const resetDay = quotas.resetDay || 1;

    const providerBudgets = quotas.providerBudgets || {};
    const useProvider = !!providerBudgets.__useProvider;
    const providersList = ['Google', 'Anthropic', 'OpenAI', 'DeepSeek', 'Mistral', 'NVIDIA', 'OpenRouter', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside'];

    Object.keys(providerBudgets).forEach(k => {
        if (k !== '__useProvider' && !providersList.includes(k)) {
            providersList.push(k);
        }
    });

    const activeProviderBudgets = [];
    for (const prov of providersList) {
        const pb = providerBudgets[prov];
        if (pb && (pb.agentLimit || pb.tokenLimit || pb.monthlyTokenLimit)) {
            let provDailyTokens = 0;
            const dailyModels = todayStats.models?.[prov] || {};
            for (const m in dailyModels) {
                provDailyTokens += dailyModels[m]?.tokens || 0;
            }

            let provMonthlyTokens = 0;
            const periodModels = (quotas.resetMode === 'Custom' ? customPeriodUsage?.models : monthlyUsage?.models)?.[prov] || {};
            for (const m in periodModels) {
                provMonthlyTokens += periodModels[m]?.tokens || 0;
            }

            const provDailyReqs = todayStats.providerRequests?.[prov] || 0;

            const pDailyTokenLimit = pb.tokenLimit || 0;
            const pMonthlyTokenLimit = pb.monthlyTokenLimit || 0;
            const pDailyAgentLimit = pb.agentLimit || 0;

            activeProviderBudgets.push({
                provider: prov,
                dailyTokens: provDailyTokens,
                dailyTokenLimit: pDailyTokenLimit,
                isDailyUnlimited: pDailyTokenLimit >= 9999999999999 || pDailyTokenLimit === 0,
                monthlyTokens: provMonthlyTokens,
                monthlyTokenLimit: pMonthlyTokenLimit,
                isMonthlyUnlimited: pMonthlyTokenLimit >= 9999999999999 || pMonthlyTokenLimit === 0,
                dailyRequests: provDailyReqs,
                dailyAgentLimit: pDailyAgentLimit,
                isRequestsUnlimited: pDailyAgentLimit >= 9999999 || pDailyAgentLimit === 0
            });
        }
    }

    const budgetInfo = {
        apiTier,
        resetMode,
        resetDay,
        quotas,
        usingProviderBudgets: (useProvider && activeProviderBudgets.length > 0) || activeProviderBudgets.length > 0,
        providerBudgetsList: activeProviderBudgets,
        daily: {
            tokensUsed: todayStats.tokens || 0,
            tokenLimit: dailyTokenLimit,
            cost: todayStats.cost || 0,
            costLimit: quotas.dailyCostLimit || 0,
            agentRequests: todayStats.agent || 0,
            agentLimit: dailyAgentLimit,
            isUnlimitedTokens: dailyTokenLimit >= 9999999999999 || dailyTokenLimit === 0,
            isUnlimitedCost: !quotas.dailyCostLimit || quotas.dailyCostLimit >= 9999999999999 || quotas.dailyCostLimit === 0,
            isUnlimitedRequests: dailyAgentLimit >= 9999999 || dailyAgentLimit === 0,
        },
        monthly: {
            tokensUsed: (quotas.resetMode === 'Custom' ? customPeriodUsage?.tokens : monthlyUsage?.tokens) || 0,
            tokenLimit: monthlyTokenLimit,
            cost: (quotas.resetMode === 'Custom' ? customPeriodUsage?.cost : monthlyUsage?.cost) || 0,
            costLimit: quotas.monthlyCostLimit || 0,
            isUnlimitedTokens: monthlyTokenLimit >= 9999999999999 || monthlyTokenLimit === 0,
            isUnlimitedCost: !quotas.monthlyCostLimit || quotas.monthlyCostLimit >= 9999999999999 || quotas.monthlyCostLimit === 0,
        },
        providerBudgets
    };

    return {
        currentDate: today,
        todayStats,
        history,
        timeline,
        budget: budgetInfo,
        runtimeSession: { ...runtimeSession }
    };
};
