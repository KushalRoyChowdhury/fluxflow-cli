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
