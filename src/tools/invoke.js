import { subagentProgress, addPendingNudge, linkSubagentToChat, saveSubagentContext, loadSubagentContext } from '../utils/subagent_state.js';
import { parseArgs } from '../utils/arg_parser.js';
import fs from 'fs';

export const invoke = async (args, context = {}) => {
    const { runSubagent } = await import('../utils/ai.js');
    const parsed = parseArgs(args, ['task', 'instruction', 'prompt', 'model', 'title', 'tools', 'id']);
    const task = parsed.task || parsed.instruction || parsed.prompt;
    const model = parsed.model || null;
    const title = parsed.title || null;
    const toolsRaw = parsed.tools || null;
    const requestedId = parsed.id && parsed.id !== 'null' && parsed.id !== 'undefined' && parsed.id !== '' ? String(parsed.id).trim() : null;

    if (!task) {
        return 'ERROR: Missing "task" argument for invoke.';
    }

    // Check if resuming existing subagent session
    let existingEntry = null;
    let notFoundNote = '';
    if (requestedId) {
        existingEntry = subagentProgress.find(t => t.id === requestedId);
        // Restart recovery: fall back to the persisted context dump so a known id survives reboots
        if (!existingEntry) {
            const restored = loadSubagentContext(requestedId);
            if (restored) {
                subagentProgress.push(restored);
                existingEntry = restored;
            }
        }
    }
    const currentChatId = context.chatId || context.sessionId || null;

    const isResuming = !!existingEntry;
    // If model specified an ID, honor it! Otherwise generate random subagent- ID
    const taskId = isResuming ? existingEntry.id : (requestedId || `subagent-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
    const history = isResuming ? existingEntry.history || [] : [];

    // Parse allowed tools array if provided
    let allowedTools = null;
    if (toolsRaw) {
        try {
            let cleaned = toolsRaw.trim();
            if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
                cleaned = cleaned.substring(1, cleaned.length - 1);
            }
            allowedTools = cleaned.split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
        } catch (e) {
            // fallback
        }
    }

    let _resolveCompletion = null;
    let _rejectCompletion = null;
    const completionPromise = new Promise((res, rej) => {
        _resolveCompletion = res;
        _rejectCompletion = rej;
    });

    let taskEntry = existingEntry;
    if (!taskEntry) {
        taskEntry = {
            id: taskId,
            title: title || task.substring(0, 30),
            task: task,
            status: 'running',
            startedAt: Date.now(),
            lastChunkTime: Date.now(),
            wps: 0,
            questions: [],
            pendingSteerMessages: [],
            steer: (msg) => {
                if (msg) {
                    taskEntry.pendingSteerMessages.push(msg);
                }
            },
            completionPromise,
            _resolveCompletion,
            _rejectCompletion,
            progress: [], // Array of arrays containing logs for each turn
            history: []
        };
        subagentProgress.push(taskEntry);
    } else {
        taskEntry.status = 'running';
        taskEntry.task = task;
        if (title) taskEntry.title = title;
        // Clear stale terminal fields from a previously finished/restored run
        taskEntry.finalAnswer = null;
        taskEntry.error = null;
        taskEntry.statusNote = null;
        taskEntry.startedAt = Date.now();
        taskEntry.lastChunkTime = Date.now();
        taskEntry.completionPromise = completionPromise;
        taskEntry._resolveCompletion = _resolveCompletion;
        taskEntry._rejectCompletion = _rejectCompletion;
    }

    // Persist identity + initial snapshot so this subagent survives a restart
    linkSubagentToChat(taskId, currentChatId);
    saveSubagentContext(taskEntry);

    // Sliding-window word stats (mirrors the main agent's streamingWordStatsRef logic)
    const wordStats = { chunks: [], totalWords: 0 };

    if (context.onSubagentUpdate) {
        context.onSubagentUpdate();
    }

    // Run the subagent asynchronously
    let currentTurnLogs = [];
    const subagentContext = {
        ...context,
        taskId: taskId,
        subagentTitle: title,
        onHistoryUpdate: (updatedHistory) => {
            taskEntry.history = [...updatedHistory];
            saveSubagentContext(taskEntry);
        },
        onAskMain: async (questionText) => {
            const questionId = `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
            let questionResolver = null;
            const qPromise = new Promise((resolve) => {
                questionResolver = resolve;
            });

            const qEntry = {
                id: questionId,
                question: questionText,
                answered: false,
                answer: null,
                askedAt: Date.now(),
                _resolve: questionResolver
            };

            taskEntry.questions.push(qEntry);
            taskEntry.status = 'waiting';
            if (context.onSubagentUpdate) {
                context.onSubagentUpdate();
            }

            // Nudge main agent with complete Answer tool call syntax (JIT injection saves turn tokens)
            addPendingNudge(`<system> Background subagent "${taskEntry.title}" is WAITING FOR YOUR INPUT: "${questionText}"\nRespond using tool: [action:Answer(id="${taskId}", answer="...")]\n</system>`);

            const answer = await qPromise;
            return answer;
        },
        onVisualFeedback: (feedbackLabel) => {
            taskEntry.lastChunkTime = Date.now();
            const clean = feedbackLabel.replace(/\x1b\[[0-9;]*m/g, '');
            const match = clean.match(/[✔✘✗✖🔍📖→➕↻•]\s*([A-Za-z0-9\s-]+)/);
            if (match) {
                taskEntry.currentTool = match[1].trim();
            } else {
                taskEntry.currentTool = clean;
            }
            if (context.onSubagentUpdate) {
                context.onSubagentUpdate();
            }
        },
        onTokenChunk: (_chunkText, chunkWordCount) => {
            const now = Date.now();
            taskEntry.lastChunkTime = now;
            taskEntry.currentTool = 'Thinking';

            // Sliding-window TPS (same 400ms window as the main agent)
            if (typeof chunkWordCount === 'number' && chunkWordCount > 0) {
                wordStats.totalWords += chunkWordCount;
                wordStats.chunks.push({ time: now, words: chunkWordCount });
                const cutoff = now - 400;
                wordStats.chunks = wordStats.chunks.filter(c => c.time >= cutoff);
                if (wordStats.chunks.length > 0) {
                    const windowWords = wordStats.chunks.reduce((acc, c) => acc + c.words, 0);
                    const oldestTime = wordStats.chunks[0].time;
                    const timeSpanSec = Math.max(0.4, (now - oldestTime) / 1000);
                    taskEntry.wps = Math.round(windowWords / timeSpanSec);
                }
            }

            if (context.onSubagentUpdate) {
                context.onSubagentUpdate();
            }
        }
    };
    runSubagent(task, subagentContext, model, allowedTools, null, (logMessage) => {
        if (taskEntry.status === 'cancelled') return;
        if (logMessage.startsWith('[Subagent Turn')) {
            if (currentTurnLogs.length > 0) {
                taskEntry.progress.push([...currentTurnLogs]);
                currentTurnLogs = [];
            }
        }

        if (logMessage.includes('[Executing Tool]')) {
            const m = logMessage.match(/\[Executing Tool\]\s*([a-zA-Z0-9_]+)/);
            if (m) {
                // If not already set by onVisualFeedback, fall back to parsed tool name
                if (!taskEntry.currentTool || taskEntry.currentTool === 'Thinking') {
                    taskEntry.currentTool = m[1];
                }
            }
        }

        let displayLog = logMessage;
        if (displayLog.startsWith('[Tool Result]') || displayLog.startsWith('[Action Result]')) {
            const lines = displayLog.split('\n');
            if (lines.length > 5) {
                displayLog = lines.slice(0, 4).join('\n') + '\n... [Content/Diff Truncated from Logs] ...';
            }
        }

        currentTurnLogs.push(displayLog);
        if (context.onSubagentUpdate) {
            context.onSubagentUpdate();
        }
    }, true, history).then((finalAnswer) => {
        if (taskEntry.status === 'cancelled') {
            if (taskEntry._resolveCompletion) taskEntry._resolveCompletion(finalAnswer);
            return;
        }
        if (currentTurnLogs.length > 0) {
            taskEntry.progress.push([...currentTurnLogs]);
            currentTurnLogs = [];
        }
        taskEntry.status = 'completed';
        taskEntry.finalAnswer = finalAnswer;
        saveSubagentContext(taskEntry);
        if (context.onSubagentUpdate) {
            context.onSubagentUpdate();
        }
        addPendingNudge(`<system> Background subagent "${taskEntry.title}" (id: ${taskId}) has FINISHED. Call GetProgress(id="${taskId}") to see the final result. </system>`);
        if (taskEntry._resolveCompletion) taskEntry._resolveCompletion(finalAnswer);
    }).catch(async (err) => {
        const { isTerminationSignaled } = await import('../utils/ai.js');
        const isCancelled = err.message === 'Subagent task was cancelled.' || taskEntry.status === 'cancelled' || isTerminationSignaled();
        if (isCancelled) {
            taskEntry.status = 'cancelled';
            currentTurnLogs.push(`[SUBAGENT CANCELLED] Task was cancelled.`);
            taskEntry.progress.push([...currentTurnLogs]);
            saveSubagentContext(taskEntry);
            if (context.onSubagentUpdate) {
                context.onSubagentUpdate();
            }
            if (taskEntry._resolveCompletion) taskEntry._resolveCompletion(null);
            return;
        }
        currentTurnLogs.push(`[SUBAGENT FAILURE] Error: ${err.message}`);
        taskEntry.progress.push([...currentTurnLogs]);
        taskEntry.status = 'failed';
        taskEntry.error = err.message;
        saveSubagentContext(taskEntry);
        if (context.onSubagentUpdate) {
            context.onSubagentUpdate();
        }
        addPendingNudge(`<system> Background subagent "${taskEntry.title}" (id: ${taskId}) FAILED with error: ${err.message}. </system>`);
        if (taskEntry._rejectCompletion) taskEntry._rejectCompletion(err);
    });

    if (isResuming) {
        return `Background subagent ${taskId} resumed.`;
    }

    if (notFoundNote) {
        return `Background subagent started. Task ID: ${taskId}.${notFoundNote}`;
    }

    return `Background subagent started. Task ID: ${taskId}`;
};
