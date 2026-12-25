import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

let _gitBashPath = undefined;
export const getGitBashPath = () => {
    if (process.platform !== 'win32') return 'bash';
    if (_gitBashPath !== undefined) return _gitBashPath;

    if (process.env.GIT_BASH_PATH && fs.existsSync(process.env.GIT_BASH_PATH)) {
        _gitBashPath = process.env.GIT_BASH_PATH;
        return _gitBashPath;
    }

    const commonPaths = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
        path.join(process.env.LOCALAPPDATA || '', 'Programs\\Git\\bin\\bash.exe')
    ];
    for (const p of commonPaths) {
        if (p && fs.existsSync(p)) {
            _gitBashPath = p;
            return _gitBashPath;
        }
    }

    try {
        const gitOutput = execSync('where.exe git.exe', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
        const gitExe = gitOutput.split(/\r?\n/).find(line => line.trim().length > 0);
        if (gitExe) {
            const derived = path.resolve(path.dirname(gitExe), '..', 'bin', 'bash.exe');
            if (fs.existsSync(derived)) {
                _gitBashPath = derived;
                return _gitBashPath;
            }
        }
    } catch (e) {}

    try {
        const bashOutput = execSync('where.exe bash.exe', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
        const bashExe = bashOutput.split(/\r?\n/).find(line => line.trim().length > 0);
        if (bashExe && !bashExe.toLowerCase().includes('system32')) {
            _gitBashPath = bashExe;
            return _gitBashPath;
        }
    } catch (e) {}

    _gitBashPath = null;
    return null;
};

export const isBashAvailable = () => {
    if (process.platform !== 'win32') return true;
    return !!getGitBashPath();
};

let _isPwshAvailable = null;
export const isPwshAvailable = () => {
    if (process.platform !== 'win32') return false;
    if (_isPwshAvailable !== null) return _isPwshAvailable;
    try {
        execSync('where.exe pwsh.exe', { stdio: 'ignore', windowsHide: true });
        _isPwshAvailable = true;
    } catch (e) {
        _isPwshAvailable = false;
    }
    return _isPwshAvailable;
};

let _isPsAvailable = null;
export const isPsAvailable = () => {
    if (process.platform !== 'win32') return false;
    if (_isPsAvailable !== null) return _isPsAvailable;
    try {
        execSync('where.exe powershell.exe', { stdio: 'ignore', windowsHide: true });
        _isPsAvailable = true;
    } catch (e) {
        _isPsAvailable = false;
    }
    return _isPsAvailable;
};

export const getPreferredWindowsShell = (preferBash = false) => {
    if (preferBash && isBashAvailable()) return 'bash';
    if (isPwshAvailable()) return 'pwsh';
    if (isPsAvailable()) return 'powershell';
    return 'cmd';
};

let _cachedAdvanceRollback = null;


export const TOOL_PROTOCOL = (mode, osDetected, isMultiModal, aiProvider, advanceRollback = false, enableSubAgents = true, autoExec, disableTodo = false, preferBash = true) => {
    if (_cachedAdvanceRollback === null) {
        _cachedAdvanceRollback = advanceRollback;
    }

    const isWin = osDetected === 'Windows';
    const bashActive = isWin && preferBash && isBashAvailable();
    let runSignature = `Run(command)`;
    let runDesc = `Runs ${isWin ? (isPsAvailable() ? `powershell` : `windows CMD`) : `bash`} command`;

    if (bashActive) {
        const hasPs = isPwshAvailable() || isPsAvailable();
        const fallbackParam = hasPs ? `forcePowershell?=bool` : `forceCwd?=bool`;
        runSignature = `Run(command, ${fallbackParam})`;
        runDesc = `Runs in git bash. Or force native shell`;
    }

    const maxToolLimit = process.env.MAX_TOOL_LIMIT || '5';
    const lineAnchorOnly = process.env.LINE_ANCHOR_ONLY === 'true' || false;

    const fluxInstructions = `- JSON escape literal sequences, backslash \\\\, newLine \\\\n${autoExec ? '' : '\n- Action denied? Ask for guidance'}\n`;

    // =====================================================================================================

    const fluxTools = `#### Workspace (path = relative; first argument; separator: '/')
- ReadFile(path, startLine?, endLine?)
- ReadFolder(path, recurse?=1..3)
- CodeSearch(keyword="regex OR word", path="file/glob, include;!exclude"). Need text or large file? CodeSearch > Large Read
- PatchFile(path, ${lineAnchorOnly ? '' : 'replaceAll?=bool, '}searchContent1=${lineAnchorOnly ? '"^int..int$"' : '"string match OR line anchor"'}, newContent1, ...max15). ALWAYS batch upto 20 searchContent/newContent pairs in ONE PatchFile call for same file edits. ${lineAnchorOnly ? 'Line Anchor search only. Edits in same batch are drift proof' : 'Line Anchor: ^int..int$ syntax, must for large blocks & escape sequences. replaceAll replaces every search match'}
- WriteFile(path, content). Creates/Overwrites. Exists? PatchFile > WriteFile
- ${runSignature}. ${runDesc}${!disableTodo ? `\n- Goal(method="create/append/get", tasks=string[], markDone=string[]). Multi step? Create first. get + markDone completes` : ''}
${_cachedAdvanceRollback ? `
#### Emergency
Info: initial = current task prompt. Revert id = turn before disaster (eg. disaster: turn_3 → revert: turn_2). Reason explicitly
- EmergencyRollback(method="getCheckpoint/forceRevert", id). Rollback workspace in this agent loop. ONLY for catastrophic corruption. Before ending, verify no catastrophe. getCheckpoint: id excluded\n` : ''}${enableSubAgents ? `
#### Sub Agent
Prefer subagents whenever helpful. Invoke: async, parallel tasks. InvokeSync: blocking. Sequential, repetitive or delegated
- InvokeSync/Invoke(title, task, id?). task: detailed steps & paths. id: unique=new, existing=resume
- Await(id, timeout?=..180)
- GetProgress(id). Poll sparingly
- Steer(id, message). Add instruction to active async
- Cancel(id). ONLY if stalled or incorrect` : ''}`;
// - FindFile(basename=string) // Didn't see enough use of this tool to justify its token usage. Models are smart enough to use Shell for such cases. Else CodeSearch already lists that from imports and dependency graph

    // =====================================================================================================

    const flowTools = `#### Creative Actions (path = relative; first argument, path separator: '/')
- WritePDF(path=string, content=string, orientation="landscape/portrait"). Proactive A4 page breaks must in css. HTML/CSS for premium layout, stable margins & headers/footers, no watermarks
- WriteDoc(path=string, content=string). A4 Word document, no watermarks, stable margins & headers/footers`;

    // =====================================================================================================

    const computerTools = `#### Computer Use (Desktop Automation)
- Click(gridId=int, type="single/double", button="left/middle/right", intendedClickText?, ocrCorrection=bool). intendedClickText: literal screen text (upto 3 words). Double click desktop icons; text click? ocrCorrection=true
- Scroll(direction="up/down", gridId=int). Scroll viewport; gridId hovers window
- KeyboardTyping(text, autoPressEnter?=bool). Type into active input. JSON escape literal escape sequences
- KeyPress(key="key or ;combo, eg: enter, back, backspace, clearInput, ctrl;c, alt;tab"). Press key, combo, f1-f12, or clear input
- RecaptureScreen(canvasMode?=bool:false). Fresh gridded screenshot. canvasMode: static grid (eg paint)`;

    // - Drag(fromGridId=int, toGridId=int). Drag mouse from start grid number to target grid number
    // =====================================================================================================

    return `
## ACTIONS
**You do NOT have & CANNOT execute tools. Instead write the action string in chat you WOULD have written. Then wait for system response**
In chat Action String \`[action:ActionName(arg1="value1")]\`
Rules:
- Max ${maxToolLimit} actions/turn
${mode === 'Flux' || mode.toLowerCase() === 'fluxcu' ? `${fluxInstructions}` : ""}
#### User Communication
- AskUser(question, optionA?="title::description", ...MAX4). Mid task Ambiguity Resolution

#### Web
- WebSearch(query, aiMode?=bool, limit?=3..10). Unknown, recent, fact/docs
- WebScrape(url)

${mode === 'ICU' ? `${computerTools}` : mode === 'FluxCU' ? `${fluxTools}\n${computerTools}` : mode === 'Flux' ? `${fluxTools}` : `${flowTools}`}`.trim();
};
// [DEPRICATED] - GenerateImage(path="... png", prompt="detailed", ratio="16:9, 9:16, 1:1").. Mockups, PDF thumbnails, any visual content
// [DEPRICATED] - FileMap(path="..."). Shows file's code structure
