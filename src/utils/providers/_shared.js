// Shared utilities used across provider stream functions

export const fetchWithBackoff = async (url, options, retries = 5, delay = 1000) => {
    const signal = options?.signal;
    for (let i = 0; i < retries; i++) {
        if (signal?.aborted) {
            throw new DOMException('The user aborted a request.', 'AbortError');
        }
        try {
            const response = await fetch(url, options);
            // Clear performance measures to prevent undici/fetch buffer overflow (Node 18+)
            if (typeof performance !== 'undefined' && performance.clearMeasures) {
                performance.clearMeasures();
                performance.clearMarks();
            }
            if (response.ok) return response;
            if (response.status !== 429 && response.status < 500) return response;
        } catch (e) {
            if (typeof performance !== 'undefined' && performance.clearMeasures) {
                performance.clearMeasures();
                performance.clearMarks();
            }
            if (e.name === 'AbortError' || signal?.aborted) throw e;
            if (i === retries - 1) throw e;
        }
        if (signal) {
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    signal.removeEventListener('abort', abortHandler);
                    resolve();
                }, Math.min(24000, delay * Math.pow(2, i)));
                const abortHandler = () => {
                    clearTimeout(timer);
                    reject(new DOMException('The user aborted a request.', 'AbortError'));
                };
                signal.addEventListener('abort', abortHandler);
            });
        } else {
            await new Promise(resolve => setTimeout(resolve, Math.min(24000, delay * Math.pow(2, i))));
        }
    }
    if (signal?.aborted) {
        throw new DOMException('The user aborted a request.', 'AbortError');
    }
    const response = await fetch(url, options);
    if (typeof performance !== 'undefined' && performance.clearMeasures) {
        performance.clearMeasures();
        performance.clearMarks();
    }
    return response;
};

export async function hash(input) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", data);

    return [...new Uint8Array(digest).slice(0, 16)]
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
}

export const convertChannelThinkTags = (str) => {
    if (typeof str !== 'string') return str;
    return str
        .replace(/<\|channel>thought/gi, '<thoughts>')
        .replace(/<channel\|>/gi, '</thoughts>');
};

/**
 * Robust SSE line splitter: handles \r\n, \n, and \r, plus splits
 * multiple concatenated `data: ` events on the same line.
 */
export const extractSseLines = (buffer) => {
    const rawLines = buffer.split(/\r?\n|\r/);
    const uncompleted = rawLines.pop() || '';
    const lines = [];
    for (const rLine of rawLines) {
        if (rLine.includes('data: ')) {
            // Split concatenated `data: ` events only outside JSON strings at brace/bracket depth 0.
            let inString = false;
            let escaped = false;
            let depth = 0;
            let start = 0;
            for (let i = 0; i < rLine.length; i++) {
                const ch = rLine[i];
                if (escaped) { escaped = false; continue; }
                if (inString) {
                    if (ch === '\\') escaped = true;
                    else if (ch === '"') inString = false;
                    continue;
                }
                if (ch === '"') inString = true;
                else if (ch === '{' || ch === '[') depth++;
                else if (ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
                else if (depth === 0 && i > start && rLine.startsWith('data: ', i)) {
                    const part = rLine.slice(start, i);
                    if (part.trim()) lines.push(part);
                    start = i;
                }
            }
            const tail = rLine.slice(start);
            if (tail.trim()) lines.push(tail);
        } else if (rLine.trim()) {
            lines.push(rLine);
        }
    }
    return { lines, uncompleted };
};
