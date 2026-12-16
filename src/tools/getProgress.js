import { subagentProgress, loadSubagentContext } from '../utils/subagent_state.js';
import { parseArgs } from '../utils/arg_parser.js';
import fs from 'fs';

export const getProgress = async (args, context = {}) => {
    const parsed = parseArgs(args, ['id']);
    const id = parsed.id;

    if (!id) {
        return 'ERROR: Missing "id" argument for getProgress.';
    }

    let task = subagentProgress.find(t => t.id === id);
    if (!task) {
        // Restart recovery: hydrate from the persisted context dump
        task = loadSubagentContext(id);
        if (task) subagentProgress.push(task);
    }
    if (!task) {
        return `ERROR: Subagent task with ID [${id}] not found.`;
    }

    let output = `Subagent task status: ${task.status.toUpperCase()}\n`;
    output += `Title: ${task.title}\n`;
    output += `Task: ${task.task}\n`;
    if (task.startedAt) {
        const elapsedSec = Math.floor((Date.now() - task.startedAt) / 1000);
        output += `Elapsed Time: ${elapsedSec}s\n`;
    }
    output += `Turns Completed: ${task.progress.length}\n`;
    if (task.status === 'running' || task.status === 'waiting' || task.status === 'interrupted') {
        if (task.currentTool) output += `Current Tool: ${task.currentTool}\n`;
        const timeSinceLast = task.lastChunkTime ? (Date.now() - task.lastChunkTime) : 9999;
        const currentTps = timeSinceLast < 1000 && task.wps > 0 ? Math.round(task.wps) : 0;
        if (currentTps > 0) output += `tok/s: ${currentTps}\n`;
    }

    if (task.questions && task.questions.length > 0) {
        const pending = task.questions.filter(q => !q.answered);
        if (pending.length > 0) {
            output += `\n**PENDING QUESTION**\n`;
            pending.forEach((q) => {
                output += `"${q.question}"\n`;
            });
            output += `Respond using action: [action:Answer(id="${task.id}", answer="...")]\n\n`;
        }
    }

    output += `\nProgress Log:\n`;


    task.progress.forEach((turnLogs, index) => {
        output += `--- Turn ${index + 1} ---\n`;
        const filteredLogs = turnLogs.filter(log => !log.startsWith('[SUBAGENT SUCCESS]'));
        const processedLogs = filteredLogs.map(log => {
            if (log.startsWith('[Subagent Response]')) {
                const header = '[Subagent Response]';
                const body = log.substring(header.length);
                let result = body;
                const triggers = ['action:', 'tool:'];
                while (true) {
                    const lowerResult = result.toLowerCase();
                    let earliestIdx = -1;
                    let matchedTrigger = '';

                    for (const trig of triggers) {
                        const idx = lowerResult.indexOf(trig);
                        if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
                            earliestIdx = idx;
                            matchedTrigger = trig;
                        }
                    }

                    if (earliestIdx === -1) break;
                    const triggerIdx = earliestIdx;

                    let startIdx = triggerIdx;
                    let hasOuterBracket = false;

                    let k = triggerIdx - 1;
                    while (k >= 0 && /\s/.test(result[k])) k--;
                    if (k >= 0 && result[k] === '[') {
                        startIdx = k;
                        hasOuterBracket = true;
                    }

                    let balance = 0;
                    let foundStart = false;
                    let inString = null;
                    let j = triggerIdx;
                    while (j < result.length) {
                        const char = result[j];
                        if (!inString && (char === "'" || char === '"' || char === '`')) {
                            inString = char;
                        } else if (inString && char === inString && result[j - 1] !== '\\') {
                            inString = null;
                        }
                        if (!inString) {
                            if (char === '(') {
                                balance++;
                                foundStart = true;
                            } else if (char === ')') {
                                balance--;
                            }
                        }
                        if (foundStart && balance === 0 && !inString) {
                            let endIdx = j;
                            if (hasOuterBracket) {
                                let m = j + 1;
                                while (m < result.length && /\s/.test(result[m])) m++;
                                if (m < result.length && result[m] === ']') {
                                    endIdx = m;
                                }
                            }
                            result = result.substring(0, startIdx) + result.substring(endIdx + 1);
                            break;
                        }
                        j++;
                        if (j === result.length) {
                            result = result.substring(0, startIdx);
                            break;
                        }
                    }
                }
                return header + '\n' + result.trim();
            }
            if (log.startsWith('[Executing Tool]')) {
                if (log.length > 256) {
                    return log.substring(0, 256) + '...[truncated from logs]';
                }
            }
            return log;
        });
        output += processedLogs.join('\n') + '\n\n';
    });

    if (task.status === 'failed' && task.error) {
        output += `Failure Error: ${task.error}\n`;
    }
    if (task.status === 'interrupted' && task.statusNote) {
        output += `Note: ${task.statusNote}\n`;
    }

    // Replace Windows CRLF and clamp 3+ consecutive newlines to max \n\n (max one blank line)
    const sanitized = output
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .replace(/\[(?:TOOL|ACTION) RESULT\]/gi, 'ACTION RESULT:');

    return sanitized;
};
