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
    let runSignature = `Run(command=string)`;
    let runDesc = `Runs ${isWin ? (isPsAvailable() ? `powershell` : `windows CMD`) : `bash`} command`;

    if (bashActive) {
        const hasPs = isPwshAvailable() || isPsAvailable();
        const fallbackParam = hasPs ? `forcePowershell?=bool:false` : `forceCwd?=bool:false`;
        runSignature = `Run(command=string, ${fallbackParam})`;
        runDesc = `Runs in git bash. Or force native shell`;
    }

    const maxToolLimit = process.env.MAX_TOOL_LIMIT || '5';
    const lineAnchorOnly = process.env.LINE_ANCHOR_ONLY === 'true' || false;

    const fluxInstructions = `- JSON escape literal sequences, backslash \\\\, newLine \\\\n${autoExec ? '' : '\n- Action denied? Ask for guidance'}\n`;

    // =====================================================================================================

    const fluxTools = `#### Workspace (path = relative; first argument; separator: '/')
- ReadFile(path=string, startLine?=int, endLine?=int)
- ReadFolder(path=string, recurse?=int[1..3])
- CodeSearch(keyword="regex OR word match", path="file/glob, inclusion !exclusion ;separated"). Need text or large file? CodeSearch > Full Read
- PatchFile(path=string, replaceAll?=bool, searchContent1="${lineAnchorOnly ? '^LINE:start..end$' : 'string match OR line anchor'}", newContent1=string, ...max15). ${lineAnchorOnly ? 'Edits in same batch are drift proof. ' : 'Small search string. Line Anchor: ^LINE:start..end$ syntax, must for large blocks, escape sequences. replaceAll replaces every search match. '}Same file multiple edits? MUST batch upto 15 searchContent/newContent pairs in ONE PatchFile call
- WriteFile(path=string, content=string). Creates/Overwrites. File Exist? PatchFile > WriteFile
- ${runSignature}. ${runDesc}${!disableTodo ? `\n- Goal(method="create/append/get", tasks=string[], markDone=string[]). If long multi step: create Goals before starting. get + markDone marks complete` : ''}
${_cachedAdvanceRollback ? `
#### Emergency
Info: initial = current task prompt. Revert id = turn before disaster (eg. disaster: turn_3 → revert: turn_2). Reason explicitly
- EmergencyRollback(method="getCheckpoint/forceRevert", id=string). Rollback workspace in this agent loop. ONLY for catastrophic corruption. Before ending, verify no catastrophe. getCheckpoint: id excluded\n` : ''}${enableSubAgents ? `
#### Sub Agent
Default to using subagents whenever helpful
Invocations:
• Invoke, async/background. Parallelize tasks
• InvokeSync, sync/blocking. Sequential, repetitive or delegated tasks
- InvokeSync/Invoke(title=string, task=string, id?=string). task: detailed steps & file paths. id: unique=new, existing=resume subagent
- Await(id=string, timeout?=int[..180])
- GetProgress(id=string). Poll sparingly
- Steer(id=string, message=string). Inject additional instruction into active async subagent
- Cancel(id=string). Cancel async task ONLY if stalled or incorrect` : ''}`;
// - FindFile(basename=string) // Didn't see enough use of this tool to justify its token usage. Models are smart enough to use Shell for such cases. Else CodeSearch already lists that from imports and dependency graph

    // =====================================================================================================

    const flowTools = `#### Creative Actions (path = relative; first argument, path separator: '/')
- WritePDF(path=string, content=string, orientation="landscape/portrait"). Proactive A4 page breaks must in css. HTML/CSS for premium layout, stable margins & headers/footers, no watermarks
- WriteDoc(path=string, content=string). A4 Word document, no watermarks, stable margins & headers/footers`;

    // =====================================================================================================

    const computerTools = `#### Computer Use (Desktop Automation)
- Click(gridId=int, type="single/double", button="left/middle/right", intendedClickText?=string, ocrCorrection=bool). Click target grid number, intendedClickText: literal text on screen (OCR scannable, upto 3 words). Double click desktop icons, clicking text? set ocrCorrection=true
- Scroll(direction="up/down", gridId=int). Scrolls viewport, gridId to hover over window
- KeyboardTyping(text=string, autoPressEnter?=bool). Type text string into currently active input. JSON escape literal escape sequences
- KeyPress(key="key or ;-separated combination, eg: enter, back, backspace, clearInput, ctrl;c, alt;tab, f5, f11, alt;f4"). Press key, shortcut, function key (f1-f12), or clear active input field
- RecaptureScreen(canvasMode?=bool:false). Request fresh gridded screenshot. Use canvasMode when static grid needed, like paint`;

    // - Drag(fromGridId=int, toGridId=int). Drag mouse from start grid number to target grid number
    // =====================================================================================================

    return `
## ACTIONS
In chat Action String \`[action:ActionName(arg1="value1")]\`
Rules:
- You do NOT have & CANNOT execute tools. Instead write the action string in chat you WOULD have written. Then wait for system response
- Max ${maxToolLimit} actions/turn
${mode === 'Flux' || mode.toLowerCase() === 'fluxcu' ? `${fluxInstructions}` : ""}
#### User Communication
- AskUser(question=string, optionA?="title::description", ...MAX4). Mid task Ambiguity Resolution

#### Web
- WebSearch(query=string, aiMode?=bool, limit?=int[3..10]). For unknown topic, time sensitive, fact/docs checking
- WebScrape(url=string)

${mode === 'ICU' ? `${computerTools}` : mode === 'FluxCU' ? `${fluxTools}\n${computerTools}` : mode === 'Flux' ? `${fluxTools}` : `${flowTools}`}`.trim();
};
// [DEPRICATED] - GenerateImage(path="... png", prompt="detailed", ratio="16:9, 9:16, 1:1").. Mockups, PDF thumbnails, any visual content
// [DEPRICATED] - FileMap(path="..."). Shows file's code structure
