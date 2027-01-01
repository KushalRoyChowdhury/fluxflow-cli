#!/usr/bin/env node
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import os from 'os';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { FLUXFLOW_DIR, SETTINGS_FILE } from './utils/paths.js';
import { getThemeColors } from './utils/theme.js';
import { readAesEncryptedJson } from './utils/crypto.js';

// Ensure AGENTS.md, FLUXFLOW.md and security_policy.md exist in FLUXFLOW_DIR
try {
    const agentsMdPath = path.join(FLUXFLOW_DIR, 'AGENTS.md');
    const fluxflowMdPath = path.join(FLUXFLOW_DIR, 'FLUXFLOW.md');
    const securityPolicyMdPath = path.join(FLUXFLOW_DIR, 'security_policy.md');


    if (!fs.existsSync(FLUXFLOW_DIR)) {
        fs.mkdirSync(FLUXFLOW_DIR, { recursive: true });
    }

    if (!fs.existsSync(agentsMdPath)) {
        fs.writeFileSync(agentsMdPath, '', 'utf8');
    }

    if (!fs.existsSync(fluxflowMdPath)) {
        fs.writeFileSync(fluxflowMdPath, '', 'utf8');
    }

    if (!fs.existsSync(securityPolicyMdPath)) {
        fs.writeFileSync(securityPolicyMdPath, '', 'utf8');
    }
} catch (e) {
    // Ignore error if directory or file initialization fails
}

// Base generic envs
dotenv.config({ path: './.env', override: true, quiet: true });
dotenv.config({ path: `${FLUXFLOW_DIR}/.env`, override: true, quiet: true });

// Legacy custom envs (for backward compatibility)
// dotenv.config({ path: './agents.env', override: true, quiet: true });
// dotenv.config({ path: './.agents.env', override: true, quiet: true });
// dotenv.config({ path: `${FLUXFLOW_DIR}/agents.env`, override: true, quiet: true });
// dotenv.config({ path: `${FLUXFLOW_DIR}/.agents.env`, override: true, quiet: true });
// dotenv.config({ path: './fluxflow.env', override: true, quiet: true });
// dotenv.config({ path: './.fluxflow.env', override: true, quiet: true });
// dotenv.config({ path: `${FLUXFLOW_DIR}/fluxflow.env`, override: true, quiet: true });
// dotenv.config({ path: `${FLUXFLOW_DIR}/.fluxflow.env`, override: true, quiet: true });

// Conventional custom envs (.env.<name>)
dotenv.config({ path: `${FLUXFLOW_DIR}/.env.agents`, override: true, quiet: true });
dotenv.config({ path: `${FLUXFLOW_DIR}/.env.fluxflow`, override: true, quiet: true });
dotenv.config({ path: './.env.agents', override: true, quiet: true });
dotenv.config({ path: './.env.fluxflow', override: true, quiet: true });
process.env.NO_INS = false;

let cliColors = getThemeColors('Dark');
try {
    const settings = readAesEncryptedJson(SETTINGS_FILE, {});
    cliColors = getThemeColors(settings?.systemSettings?.theme || 'Dark');
} catch (e) { }

/**
 * AUTO-HEAP SCALER
 * This ensures the agent can handle massive sessions and large project scans
 * without hitting Node's default memory limits.
 */
const totalSystemRamBytes = os.totalmem();
const totalSystemRamMB = totalSystemRamBytes / (1024 * 1024);
const SAFETY_MARGIN = 0.50;
const calculatedLimit = Math.floor(totalSystemRamMB * SAFETY_MARGIN);

// Allow --allocation <mb> to override the auto-calculated heap limit
const _rawArgs = process.argv.slice(2);
const _allocIdx = _rawArgs.indexOf('--allocation');
const _allocValue = _allocIdx !== -1 ? parseInt(_rawArgs[_allocIdx + 1], 10) : NaN;
const experimentalMemory = process.env.EXPERIMENTAL_MEMORY_MANAGER === 'true' || process.env.EXPERIMENTAL_MEMORY_MANAGER === '1' || process.env.EXPERIMENTAL_MEMORY_MANAGER === true || process.env.EXPERIMENTAL_MEMORY_MANAGER === 1 || false;
const shouldRespawn = !isNaN(_allocValue) || experimentalMemory || false;

if (!isNaN(_allocValue) && _allocValue < 64) {
    console.error(`\n[ERROR] Allocation value '${_allocValue} MB' is too low. Minimum: 64 MB, Recommended: 4096 MB.\n`);
    process.exit(1);
}

const _maxAllowed = Math.floor(totalSystemRamMB * 0.75);
const HEAP_LIMIT = (!isNaN(_allocValue) && _allocValue > 0)
    ? Math.min(_allocValue, _maxAllowed)
    : Math.max(1536, Math.min(32768, calculatedLimit));

const isBundled = fileURLToPath(import.meta.url).endsWith('.js');

if (isBundled && !process.execArgv.some(arg => arg.includes('max-old-space-size')) && shouldRespawn) {
    if (!Number.isNaN(_allocValue)) {
        console.log(`\n[MEMORY] Starting with: '${_allocValue > _maxAllowed ? _maxAllowed : _allocValue} MB' Allocation${_allocValue > _maxAllowed ? " (Max allowed: '" + _maxAllowed + " MB')" : ""}. Please Wait...`);
        await new Promise(resolve => setTimeout(resolve, 5000));
    }
    // else {
    //     console.log(`\n[MEMORY] Allocated '${HEAP_LIMIT} MB'.`);
    // }

    const cp = spawn(process.execPath, [
        `--max-old-space-size=${HEAP_LIMIT}`, `--expose-gc`, `--max-semi-space-size=1`,
        fileURLToPath(import.meta.url),
        ...process.argv.slice(2)
    ], { stdio: 'inherit' });
    cp.on('exit', (code) => process.exit(code || 0));
} else {
    // Check CLI-only commands before starting application
    const args = process.argv.slice(2);

    // Expand Unix-style short-flag clusters (e.g. -if, -pc, -ni)
    for (let i = 0; i < args.length; i++) {
        if (/^-[pcRnPif]{2,}$/.test(args[i])) {
            args.splice(i, 1, ...args[i].slice(1).split('').map(c => `-${c}`));
            i--;
        }
    }

    const isHelpCommands = args.includes('--help') && args[args.indexOf('--help') + 1] === 'commands';
    const isHelp = args.includes('--help') && !isHelpCommands;
    const isVersion = args.includes('--version') || args.includes('-v');
    const isUpdate = args[0] === '--update';
    const isExport = args[0] === '--export';
    const isUsage = args[0] === '--usage' || args.includes('--usage') || args[0] === '--budget' || args.includes('--budget');
    const isIndexCli = args.includes('--index') || args.includes('-i');

    if (isIndexCli) {
        const isForce = args.includes('--force') || args.includes('-f');
        const { indexRepoStream } = await import('./semantic-search/index.js');
        const downloadLines = new Map();
        let renderedCount = 0;
        let inDownloadPhase = false;
        let lastSingleLine = '';

        const repaintDownloads = () => {
            if (renderedCount > 1) {
                process.stdout.write(`\x1b[${renderedCount - 1}A`);
            }
            if (renderedCount > 0) {
                process.stdout.write('\r\x1b[J');
            }
            const block = Array.from(downloadLines.values()).join('\n');
            process.stdout.write(block);
            renderedCount = downloadLines.size;
            inDownloadPhase = true;
        };

        const writeSingleLine = (text) => {
            if (inDownloadPhase) {
                process.stdout.write('\n');
                inDownloadPhase = false;
                renderedCount = 0;
            }
            if (text !== lastSingleLine) {
                lastSingleLine = text;
                process.stdout.write(`\r\x1b[K${text}`);
            }
        };

        const formatDuration = (sec) => {
            if (sec === null || sec === undefined || !Number.isFinite(sec)) return '';
            const s = Math.max(0, Math.round(sec));
            if (s < 60) return `${s} sec`;
            if (s < 3600) {
                const m = Math.floor(s / 60);
                const remS = s % 60;
                return remS > 0 ? `${m} min ${remS} sec` : `${m} min`;
            }
            const hrs = Math.floor(s / 3600);
            const mins = Math.round((s % 3600) / 60);
            return `${hrs} hr ${mins} min`;
        };

        const formatEta = (sec) => {
            if (sec === null || sec === undefined || !Number.isFinite(sec)) return '';
            if (sec <= 0) return ' ~0 sec left';
            if (sec < 60) return ` ~${Math.max(1, Math.round(sec))} sec left`;
            if (sec < 3600) return ` ~${Math.round(sec / 60)} min left`;
            const hrs = Math.floor(sec / 3600);
            const mins = Math.round((sec % 3600) / 60);
            return ` ~${hrs} hr ${mins} min left`;
        };

        try {
            process.stdout.write('\n✦ Semantic Indexing\n');
            for await (const event of indexRepoStream(process.cwd(), { force: isForce })) {
                if (event.type === 'model_download') {
                    const line = `Downloading ${event.file}: ${event.progress}%`;
                    if (downloadLines.get(event.file) !== line) {
                        downloadLines.set(event.file, line);
                        repaintDownloads();
                    }
                } else if (event.type === 'start') {
                    writeSingleLine(`Found ${event.totalChunks} chunks across ${event.pendingFiles} pending files...\n`);
                    lastSingleLine = '';
                } else if (event.type === 'chunk') {
                    writeSingleLine(`Embedding ${event.processedChunks}/${event.totalChunks} (${event.filePath}:${event.startLine}-${event.endLine})${formatEta(event.etaSeconds)}`);
                } else if (event.type === 'complete') {
                    if (inDownloadPhase || lastSingleLine) process.stdout.write('\n');
                    const took = event.durationSeconds ? ` in ${formatDuration(event.durationSeconds)}` : '';
                    process.stdout.write(`✔ Complete! Indexed ${event.addedChunks} new chunks (${event.totalFiles} files)${took}.\n\n`);
                }
            }
            process.exit(0);
        } catch (err) {
            if (inDownloadPhase || lastSingleLine) process.stdout.write('\n');
            console.error(`✘ Semantic indexing failed: ${err?.message || String(err)}\n`);
            process.exit(1);
        }
    }

    if (isUsage) {
        const { openUsageDashboard } = await import('./utils/usageServer.js');
        const { url } = await openUsageDashboard();
        console.log(`\n✦ FluxFlow Token Usage & Analytics Dashboard\n⠀⠀└─ Serving at: ${url}\n⠀⠀└─ Opened in default browser. Press Ctrl+C to stop.\n`);
        // Keep server process running
        await new Promise(() => { });
    }

    if (isVersion || isHelp || isHelpCommands || isUpdate || isExport) {
        const fs = await import('fs');
        const path = await import('path');
        const { fileURLToPath } = await import('url');

        const packageJsonPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../package.json');
        const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
        const versionFluxflow = packageJson.version;

        if (isExport) {
            const subArg = (args[1] || '').toLowerCase();
            if (subArg === 'error' || subArg === 'logs') {
                try {
                    const { exportErrorLogs } = await import('./utils/export.js');
                    const result = await exportErrorLogs();
                    console.log(`[EXPORT LOGS] Exported ${result.entryCount} error log entries (FluxFlow: ${result.fluxflowCount}, Memory: ${result.memoryCount}, Usage: ${result.usageCount}) to "${result.exportFile}"`);
                    process.exit(0);
                } catch (err) {
                    console.error(`[EXPORT ERROR] Failed to export error logs: ${err.message}`);
                    process.exit(1);
                }
            } else {
                console.error(`[EXPORT ERROR] Invalid export target "${args[1] || ''}". --export only supports 'error'.\nUsage: fluxflow --export error`);
                process.exit(1);
            }
        }

        if (isVersion) {
            console.log(`v${versionFluxflow}`);
            process.exit(0);
        }

        if (isHelp) {
            console.log(`FluxFlow CLI Arguments:
  --mode <flux|flow|icu|omni>              Set startup mode (Agent / Chat / Computer Use / Sentient being)
  --model <model_name>                     Set startup AI model
  --key <key@provider>                     Set API key and provider
  --provider                               Override default provider
  --thinking <Fast|Low|Medium|High|xHigh>  Set startup thinking level
  --resume <session_id>                    Resume a previous session
  --allocation <mb>                        Override Node.js max-old-space-size in MB (default: auto)
  --package <npm|pnpm|yarn|bun>            Set package manager for updates
  --auto-del <1d|7d|30d>                   Set history auto-deletion timeframe
  --auto-exec <on|off>                     Toggle permission for autonomous command execution
  --yolo <on|off>                          Same as --auto-exec
  --external-access <on|off>               Toggle permission for file reads outside CWD
  -p, --prompt <text> [-n|--new]           One-shot non-TUI answer (-n to start fresh conversation)
  -c, --commit                             Generate commit message from staged git diff
  -r, --run <command>                      Execute shell command and pass output as context to -p/--prompt
  -R, --review                             Enable code review with -c/--commit
                                           (standalone, no clustering; combine: -pc, -cp)
  -P, --persist [hours]                    Persist -p session for 1hr (default) or <hours>hr instead of 10m
  -v, --version                            Show installed version
  --help                                   Show this help menu
  --help commands                          Show available /commands
  --playground                             Launch in Playground mode (fixed session, CWD: DATA_DIR/playground)
  --cwd <path>                             Set working directory to path
  --path <path>                            Same as --cwd, set working directory
  --usage                                  Open token usage analytics dashboard in browser
  --export error                           Export system error logs to fluxflow-error-<timestamp>.txt
  --update check                           Check for new updates
  --update check latest                    Show the latest version available on npm
  --update [latest]                        Update the app to the latest version (latest is default)`);
            process.exit(0);
        }

        if (isHelpCommands) {
            console.log(`FluxFlow Chat /Commands:
/new                                     Start a new chat (alias: /clear)
/quit                                    Exit and shutdown Flux
/thinking <level> [flags]                Set reasoning depth; /thinking -h for flags
                                             -b/--bypass, -f/--force, -r/--raw, -m/--map <t>
/model <model_id> [flags]                Switch/manage models; /model -h for flags
                                             -s/--save, -v/--vision, -df/--default, -rm/--remove,
                                             -rn/-mv/--rename, -p/--price, -r/--raw
                                             Clusters Unix-style: -sv = -s -v
/key                                     Manage API keys
/budget                                  Set or View budget limits
/provider                                Select AI Provider
/stats                                   Show session usage
/usage                                   Open graphical token analytics dashboard in browser
/resume                                  Load previous session
/truncate                                Truncate tool results in chat history
/settings                                Configure system preferences
/skill <create|edit>                     Generate new skills with natural language
/alias <list|add|remove>                 Manage command aliases (list/add/remove)
/revert                                  Revert codebase back to a checkpoint
/theme                                   Customize UI color theme
/chats                                   List all chat sessions
/export [chat|logs]                      Export chat session or system error logs
/save                                    Force save current chat
/btw <question>                          Send raw inquiry to the agent mid-turn
/files                                   List loaded instruction and skill files
/target                                  Show current provider and model
/kill [pid]                              Kill a process by PID or list active processes
/display <primary|secondary>             Select Active Display (Computer Use)
/update check                            Check for new version
/update latest                           Install latest release
/changelog                               View latest updates
/docs                                    View documentation
/fluxflow init                           Create FluxFlow.md template
/wildcard-tooling                        Use if the model lacks Tooling Capability
/about                                   Project info & credits
/mode <flux|flow>                        Toggle Flux/Flow modes
/move                                    Move playground directory to original CWD/playground-export
/memory <view|migrate>                   Manage agent memory or migrate to AGENTS.md
/reset                                   Wipe all project data
/help                                    Show help menu`);
            process.exit(0);
        }

        if (isUpdate) {
            const subArg = args[1] || 'latest';
            if (subArg === 'check') {
                const checkLatest = args[2] === 'latest';
                try {
                    const response = await fetch('https://registry.npmjs.org/fluxflow-cli', { cache: 'no-store' });
                    const data = await response.json();
                    const latestVersion = data['dist-tags']?.latest;
                    if (!latestVersion) {
                        console.error('Error: Could not retrieve latest version.');
                        process.exit(1);
                    }
                    if (checkLatest) {
                        console.log(`Latest version: v${latestVersion}`);
                    } else {
                        if (latestVersion !== versionFluxflow) {
                            console.log(`A new version of FluxFlow is available: v${latestVersion} (current: v${versionFluxflow}). Run "fluxflow --update latest" to upgrade.`);
                        } else {
                            console.log(`FluxFlow is up to date (v${versionFluxflow}).`);
                        }
                    }
                } catch (err) {
                    console.error('Error checking for updates:', err.message);
                    process.exit(1);
                }
                process.exit(0);
            } else if (subArg === 'latest') {
                console.log('Checking latest version and settings...');
                try {
                    const response = await fetch('https://registry.npmjs.org/fluxflow-cli', { cache: 'no-store' });
                    const data = await response.json();
                    const latestVersion = data['dist-tags']?.latest;
                    if (!latestVersion) {
                        console.error('Error: Could not retrieve latest version.');
                        process.exit(1);
                    }
                    if (latestVersion === versionFluxflow) {
                        console.log(`FluxFlow is already up to date (v${versionFluxflow}).`);
                        process.exit(0);
                    }

                    const promptPackageManager = async () => {
                        const React = (await import('react')).default;
                        const { useState } = React;
                        const { render, Box, Text } = await import('ink');
                        const SelectInput = (await import('ink-select-input')).default;
                        const TextInput = (await import('ink-text-input')).default;

                        return new Promise((resolve) => {
                            const items = [
                                { label: 'NPM', value: 'npm' },
                                { label: 'PNPM', value: 'pnpm' },
                                { label: 'Yarn', value: 'yarn' },
                                { label: 'Bun', value: 'bun' },
                                { label: 'Custom Command', value: 'custom' }
                            ];

                            const CustomItem = ({ label, isSelected }) => {
                                return (
                                    <Box width="100%">
                                        <Text bold={isSelected}>
                                            └─ {isSelected ? '\x1b[32m●\x1b[0m' : '○'} {label}
                                        </Text>
                                    </Box>
                                );
                            };

                            let unmountFn;

                            const PromptComponent = () => {
                                const [step, setStep] = useState('select'); // 'select' | 'custom'
                                const [customCommand, setCustomCommand] = useState('');

                                const handleSelect = (item) => {
                                    if (item.value === 'custom') {
                                        setStep('custom');
                                    } else {
                                        cleanupAndResolve({ manager: item.value });
                                    }
                                };

                                const handleCustomSubmit = (value) => {
                                    cleanupAndResolve({ manager: 'custom', customCommand: value });
                                };

                                if (step === 'custom') {
                                    return (
                                        <Box flexDirection="column" marginY={1}>
                                            <Box marginBottom={1}>
                                                <Text color={cliColors.accent || cliColors.text} bold>🔧 Enter custom update command:</Text>
                                            </Box>
                                            <Box flexDirection="row">
                                                <Text color={cliColors.primary || cliColors.text} bold>   ❯ </Text>
                                                <TextInput
                                                    value={customCommand}
                                                    onChange={setCustomCommand}
                                                    onSubmit={handleCustomSubmit}
                                                />
                                            </Box>
                                            <Box marginTop={1}>
                                                <Text color={cliColors.textMuted} dimColor italic>   (Press Enter to confirm)</Text>
                                            </Box>
                                        </Box>
                                    );
                                }

                                return (
                                    <Box flexDirection="column" marginY={1}>
                                        <Box marginBottom={1}>
                                            <Text color={cliColors.accent || cliColors.text} bold>📦 Select a package manager for the update:</Text>
                                        </Box>
                                        <SelectInput
                                            items={items}
                                            onSelect={handleSelect}
                                            itemComponent={CustomItem}
                                            indicatorComponent={() => null}
                                        />
                                    </Box>
                                );
                            };

                            const cleanupAndResolve = (val) => {
                                if (unmountFn) unmountFn();
                                resolve(val);
                            };

                            const { unmount } = render(<PromptComponent />);
                            unmountFn = unmount;
                        });
                    };

                    let manager;
                    let customCommand = '';
                    let settings;
                    try {
                        const { loadSettings } = await import('./utils/settings.js');
                        settings = await loadSettings();
                        manager = settings?.systemSettings?.updateManager || settings?.updateManager;
                    } catch (e) {
                        // settings.js not found or failed to load
                    }

                    if (!manager) {
                        const result = await promptPackageManager();
                        manager = result.manager;
                        customCommand = result.customCommand;
                    }

                    let command = '';
                    if (manager === 'pnpm') command = `pnpm add -g fluxflow-cli@${latestVersion}`;
                    else if (manager === 'bun') command = `bun add -g fluxflow-cli@${latestVersion}`;
                    else if (manager === 'yarn') command = `yarn global add fluxflow-cli@${latestVersion}`;
                    else if (manager === 'custom') command = customCommand || settings?.customUpdateCommand || `npm install -g fluxflow-cli@${latestVersion}`;
                    else command = `npm install -g fluxflow-cli@${latestVersion}`;

                    console.log(`Updating FluxFlow to v${latestVersion} using ${manager}...`);
                    console.log(`Running: ${command}`);

                    const { execSync } = await import('child_process');
                    execSync(command, { stdio: 'inherit' });
                    console.log(`\x1b[32m✅ Update successful! FluxFlow updated to v${latestVersion}.\x1b[0m`);
                } catch (err) {
                    console.error('\x1b[31m❌ Update failed:\x1b[0m', err.message);
                    process.exit(1);
                }
                process.exit(0);
            } else {
                console.error('Unknown update command. Available options: --update, --update check, --update check latest, --update latest');
                process.exit(1);
            }
        }
    }

    // START APPLICATION
    const { default: React } = await import('react');
    const { render } = await import('ink');
    const { default: App } = await import('./app.jsx');

    // 1. SUPPRESS NOISE
    process.env.NODE_NO_WARNINGS = '1';

    // 2. LOG HIJACKER
    const silentPatterns = [
        'cuimp', 'Found existing binary', 'Binary verified',
        'curl.exe not found', 'Falling back to .bat file', 'DeprecationWarning'
    ];

    const originalLog = console.log;
    const originalWarn = console.warn;
    const originalError = console.error;

    const isNoise = (args) => {
        const msg = args.map(String).join(' ');
        return silentPatterns.some(p => msg.includes(p));
    };

    console.log = (...args) => !isNoise(args) && originalLog(...args);
    console.warn = (...args) => !isNoise(args) && originalWarn(...args);
    console.error = (...args) => !isNoise(args) && originalError(...args);

    // 3. CWD/PATH: Allow setting working directory via --cwd or --path
    const cwdIndex = args.findIndex(arg => arg === '--cwd' || arg === '--path');
    if (cwdIndex !== -1 && cwdIndex + 1 < args.length) {
        const targetCwd = args[cwdIndex + 1];
        const pathMod = await import('path');
        const fsMod = await import('fs-extra');
        const resolvedPath = pathMod.default.resolve(targetCwd);
        try {
            if (fsMod.default.existsSync(resolvedPath) && fsMod.default.statSync(resolvedPath).isDirectory()) {
                process.chdir(resolvedPath);
            } else {
                console.error(`[ERROR] Directory not found: "${targetCwd}"`);
                process.exit(0);
            }
        } catch (e) {
            console.error(`[ERROR] Failed to change directory to "${targetCwd}": ${e.message}`);
            process.exit(0);
        }
    }

    // 3.5 ONE-SHOT PROMPT: -p/--prompt or --commit_8f4a2b9c -> non-TUI, custom system instruction, no loop
    // Added standard --commit to support direct terminal commit generation without IDE lockout with 4bit hash
    const persistIdx = args.findIndex(a => a === '-P' || a === '--persist');
    let persistHours = null;
    let persistArgIdx = -1;
    if (persistIdx !== -1) {
        const nextArg = args[persistIdx + 1];
        if (nextArg && /^\d+(\.\d+)?$/.test(nextArg) && Number(nextArg) > 0) {
            persistHours = Math.min(24, Number(nextArg));
            persistArgIdx = persistIdx + 1;
        } else {
            persistHours = 1;
        }
    }
    const isCommitFlag = args.includes('--commit_8f4a2b9c') || args.includes('--commit') || args.includes('-c');
    const isReviewFlag = args.includes('--review') || args.includes('-R');
    const effectivePersistHours = persistHours ?? (isCommitFlag ? 1 : null);
    const persistIdleTimeoutMs = effectivePersistHours ? Math.round(effectivePersistHours * 60 * 60 * 1000) : null;
    const promptIdx = args.findIndex(a => a === '-p' || a === '--prompt');
    if (promptIdx !== -1 || isCommitFlag || isReviewFlag) {
        const isNewChat = args.includes('--new') || args.includes('-n');
        // Find the prompt text (the first non-flag argument after -p/--prompt)
        const postPromptArgs = promptIdx !== -1
            ? args.slice(promptIdx + 1).filter((a, idx) => {
                const absIdx = promptIdx + 1 + idx;
                if (absIdx === persistArgIdx) return false;
                return a !== '-n' && a !== '--new' && a !== '-c' && a !== '--commit' && a !== '--commit_8f4a2b9c' && a !== '-R' && a !== '--review' && a !== '-P' && a !== '--persist' && a !== '-i' && a !== '--index';
            })
            : [];
        let promptText = postPromptArgs[0];

        let isCodeReview = false;
        if (isCommitFlag) {
            try {
                const { execSync } = await import('child_process');
                const diffOutput = execSync('git diff --cached', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
                if (!diffOutput) {
                    process.exit(0);
                }

                let extraContext = '';
                if (promptText && promptText.trim()) {
                    let trimmed = promptText.trim();
                    if (trimmed.startsWith('={') && trimmed.endsWith('}')) {
                        const instruction = trimmed.slice(2, -1).trim();
                        extraContext = `\n\nInstruction: ${instruction}`;
                    } else {
                        extraContext = `\n\nHint: ${trimmed}`;
                    }
                }

                isCodeReview = isReviewFlag;
                const codeReviewPrompt = isCodeReview ? "\nIf see typo/severe issue, output brief Review, issue + optional fix above message. Include file name and line ranges with format file:start..end. Dont nitpick small things. If nothing severe just commit msg no Review. Mention no file/line in commit msg itself. If some points are prediction mention it" : '';

                promptText = `Git Staged Diff:\n${diffOutput}\n---\n\nWrite as conventional, title + bullet description style commit msg. No markdown, emojis, fluff\nTypes: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert.${codeReviewPrompt}${extraContext}`;
            } catch (err) {
                process.exit(0);
            }
        } else if (isReviewFlag) {
            try {
                const { execSync } = await import('child_process');
                const diffOutput = execSync('git diff --cached', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
                if (!diffOutput) {
                    process.stdout.write('No staged diff found.\n');
                    process.exit(0);
                }

                let extraContext = '';
                if (promptText && promptText.trim()) {
                    extraContext = `\n\nHint: ${promptText.trim()}`;
                }

                promptText = `Git Diff:\n${diffOutput}\n---\n\nReview this diff for any typos, bugs, or severe issues. Be concise and provide optional fixes. Include file name and line ranges with format file:start..end. Do not nitpick small things. If some points are prediction mention it${extraContext}`;
            } catch (err) {
                process.exit(0);
            }
        }

        // Support -r/--run <cmd>: execute command and feed output as context
        const runIdx = args.findIndex(a => a === '-r' || a === '--run');
        const postRunArgs = runIdx !== -1
            ? args.slice(runIdx + 1).filter(a => a !== '-n' && a !== '--new' && a !== '-c' && a !== '--commit' && a !== '--commit_8f4a2b9c' && a !== '-R' && a !== '--review')
            : [];
        let runCommand = null;
        let runOutput = null;
        if (runIdx !== -1 && postRunArgs.length > 0) {
            runCommand = postRunArgs[0];
            try {
                const { execSync } = await import('child_process');
                runOutput = execSync(runCommand, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
            } catch (err) {
                // If the command failed, capture available stdout/stderr or the error message
                runOutput = (err.stdout ? err.stdout.toString().trim() : '') || (err.stderr ? err.stderr.toString().trim() : '') || err.message;
            }
        }

        if (runOutput) {
            const { stripAnsi } = await import('./tools/exec_command.js');
            runOutput = stripAnsi(runOutput).trim();
            if (promptText) {
                promptText = `Stdin Context (${runCommand}):\n${runOutput}\n---\n\n${promptText}`;
            } else {
                promptText = runOutput;
            }
        }

        // Support stdin piping: read piped stdin and merge with prompt (if any)
        // e.g. `cat file.js | fluxflow -p "review this code"` merges file content + prompt
        //      `echo "hi" | fluxflow -p` uses stdin as the prompt itself
        if (!isCommitFlag && !process.stdin.isTTY) {
            // Read all stdin data
            const chunks = [];
            for await (const chunk of process.stdin) {
                chunks.push(chunk);
            }
            let stdinText = Buffer.concat(chunks).toString('utf8').trim();
            if (stdinText) {
                const { stripAnsi } = await import('./tools/exec_command.js');
                stdinText = stripAnsi(stdinText).trim();
                if (promptText) {
                    // Merge: piped context + prompt question
                    promptText = `Stdin Context:\n${stdinText}\n---\n\n${promptText}`;
                } else {
                    promptText = stdinText;
                }
            }
        }

        if (!promptText) {
            console.error('[ERROR] -p/--prompt requires a prompt string (or piped stdin input).');
            process.exit(1);
        }
        const { loadSettings } = await import('./utils/settings.js');
        const { getProviderAPIKey } = await import('./utils/secrets.js');
        const { getDefaultModel } = await import('./data/model_config.js');
        const { generateSimpleContent } = await import('./utils/ai.js');
        const { checkQuotaDetailed } = await import('./utils/usage.js');

        const baseSettings = await loadSettings();
        const scanArgs = args.filter(a => a !== '-p' && a !== '--prompt' && a !== promptText && a !== '-n' && a !== '--new');
        const isRaw = isCommitFlag || scanArgs.includes('--raw') || args.includes('--raw');
        const getFlag = (names) => {
            for (const n of names) {
                const i = scanArgs.indexOf(n);
                if (i !== -1 && i + 1 < scanArgs.length) return scanArgs[i + 1];
            }
            return null;
        };
        const configuredCommitModel = isCommitFlag && baseSettings.systemSettings?.commitMessageModel && baseSettings.systemSettings.commitMessageModel !== 'Default'
            ? baseSettings.systemSettings.commitMessageModel
            : null;
        const configuredCommitProvider = isCommitFlag && configuredCommitModel && baseSettings.systemSettings?.commitMessageProvider
            ? baseSettings.systemSettings.commitMessageProvider
            : null;

        const provider = getFlag(['--provider']) || configuredCommitProvider || baseSettings.aiProvider || 'Google';
        const model = getFlag(['--model']) || configuredCommitModel || baseSettings.activeModel || getDefaultModel(provider, baseSettings.apiTier) || getDefaultModel(provider, 'paid');
        const apiKey = getFlag(['--key']) || await getProviderAPIKey(provider);

        if (!apiKey && !(provider === 'c_openai' && baseSettings.systemSettings?.customOpenAIBaseUrl)) {
            console.error(`[ERROR] No API key resolved for provider "${provider}".`);
            process.exit(1);
        }

        const quotaCheck = await checkQuotaDetailed('agent', { aiProvider: provider });
        if (!quotaCheck.allowed) {
            console.error(`[ERROR] ${quotaCheck.reason || 'Budget Exhausted'} - adjust with /budget set.`);
            process.exit(1);
        }

        const {
            name = '',
            nickname = '',
            instructions = ''
        } = baseSettings?.profileData ?? {};

        const oneShotSettings = {
            aiProvider: provider,
            apiKey,
            model,
            mode: 'flow',
            thinkingLevel: getFlag(['--thinking']) || 'Fast',
            systemSettings: baseSettings.systemSettings || {},
        };

        const osDetected = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
        const now = new Date();
        const year = now.getFullYear();
        const month = now.toLocaleString('en-US', { month: 'short' }).toUpperCase();
        const day = String(now.getDate()).padStart(2, '0');
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', hour12: true });
        const dateTimeStr = `${year}-${month}-${day}, ${timeStr}`;

        const cleanRawModel = (oneShotSettings.model || '')
            .replace(/^.*::/, '')
            .split(':')[0]
            .replace(/\/free$/, '')
            .trim();
        const formattedModelName = path.basename(cleanRawModel)
            .replace(/-free$/, '')
            .replace(/_free$/, '')
            .replace(/^free_/, '')
            .replace(/(\d)-(\d)/g, '$1.$2')
            .replaceAll('-', ' ')
            .replaceAll('_', ' ')
            .replace(/\b\w/g, char => char.toUpperCase().trim());

        const oneShotInstruction = `Identity: FluxFlow. Sassy, CLI Assistant
Use NO markdown, only plain text
Context:
- OS: ${osDetected}
- Model: ${formattedModelName}
- Approx time: ${dateTimeStr}
- Non interactive mode, support piped inputs, no tools
- If tools are needed tell user to run \`fluxflow -C\`${nickname.trim().length > 0 ? `\nUser Nickname: ${nickname.trim()}` : ''}${instructions.trim().length > 0 ? `\nUser Preferences: ${instructions.trim()}` : ''}`.trim();

        const { getPromptSessionHistory, savePromptSessionHistory, clearPromptSessionHistory } = await import('./utils/sessionDaemon.js');

        let sessionHistory = [];
        if (isNewChat && !isCommitFlag) {
            await clearPromptSessionHistory();
        } else if (!isNewChat) {
            sessionHistory = await getPromptSessionHistory();
        }

        const formattedContents = [];
        if (Array.isArray(sessionHistory) && sessionHistory.length > 0) {
            for (const item of sessionHistory) {
                if (item.text) {
                    formattedContents.push({
                        role: item.role === 'model' ? 'model' : 'user',
                        parts: [{ text: item.text }]
                    });
                }
            }
        }
        formattedContents.push({
            role: 'user',
            parts: [{ text: promptText }]
        });

        try {
            if (!isRaw) {
                // ANSI colour codes:
                // \x1b[36m = Cyan, \x1b[35m = Magenta, \x1b[0m = Reset
                const cyan = '\x1b[36m';
                const magenta = '\x1b[35m';
                const reset = '\x1b[0m';

                const modelName = formattedModelName;

                let providerLabel = oneShotSettings.aiProvider;
                if (providerLabel === 'c_openai' || providerLabel === 'Custom (OpenAI)') {
                    try {
                        const { resolveBaseUrl } = await import('./utils/secrets_v2.js');
                        const baseUrl = (await resolveBaseUrl('c_openai')) || (oneShotSettings.systemSettings?.customOpenAIBaseUrl || '');
                        if (baseUrl) providerLabel = baseUrl;
                    } catch (e) { }
                }

                let prettyProvider = String(providerLabel).trim();
                const hostStart = prettyProvider.indexOf('//');
                const v1Index = prettyProvider.indexOf('/v1', hostStart >= 0 ? hostStart + 2 : 0);
                if (v1Index !== -1) prettyProvider = prettyProvider.slice(0, v1Index);
                if (prettyProvider.endsWith('/')) prettyProvider = prettyProvider.slice(0, -1);

                process.stdout.write(`Responding with ${cyan}${modelName}${reset} from ${magenta}${prettyProvider}${reset}:\n`);
            }
            const { text } = await generateSimpleContent(oneShotSettings, model, formattedContents, oneShotInstruction, oneShotSettings.thinkingLevel);
            const responseText = (text || '').trim();
            let outputText = responseText;
            if (isCodeReview) {
                const commitMatch = responseText.match(/^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([^)]*\))?:/m);
                if (commitMatch && commitMatch.index !== undefined) {
                    const _codeReview = responseText.slice(0, commitMatch.index).trim();
                    if (_codeReview.length > 2) {
                        const _commitMessage = responseText.slice(commitMatch.index).trim();
                        outputText = `${_codeReview}\n\n--------------------------------------------\n\n${_commitMessage}`;
                    }
                }
            }
            process.stdout.write(outputText + `\n${!isRaw ? '\n' : ''}`);

            // Persist conversation temporarily into memory daemon (10 min default, or custom via -P/--persist)
            if (responseText) {
                await savePromptSessionHistory(promptText, responseText, undefined, persistIdleTimeoutMs);
            }
        } catch (err) {
            console.error(`[ERROR] Prompt request failed: ${err.message.trim()}\n\n`);
            process.exit(1);
        }
        process.exit(0);
    }

    // 4. CLEAN SLATE (Non-destructive clear to preserve scrollback and title)
    process.stdout.write('\x1b[2J\x1b[3J\x1b[H');

    // 5. SET TERMINAL TITLE AND BRACKETED PASTE
    if (process.stdout.isTTY) {
        process.stdout.write('\x1b]0;FluxFlow\x07');
        process.stdout.write('\x1b]633;P;TerminalTitle=FluxFlow\x07');
        process.stdout.write('\x1b[?2004h'); // Enable bracketed paste mode
    }

    const disableBracketedPaste = () => {
        if (process.stdout.isTTY) {
            process.stdout.write('\x1b[?2004l'); // Disable bracketed paste mode
        }
    };

    process.on('exit', disableBracketedPaste);
    ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(sig => {
        process.once(sig, () => {
            disableBracketedPaste();
            process.exit(0);
        });
    });

    // 6. PLAYGROUND: pin CWD before first render so StatusBar shows the right path immediately
    if (args.includes('--playground')) {
        const originalCwd = process.cwd();
        args.push('--original-cwd', originalCwd);
        const { DATA_DIR } = await import('./utils/paths.js');
        const pathMod = await import('path');
        const fsMod = await import('fs-extra');
        const playgroundDir = pathMod.default.join(DATA_DIR, 'playground');
        try { fsMod.default.ensureDirSync(playgroundDir); process.chdir(playgroundDir); } catch (e) { /* ignore */ }
    }

    render(<App args={args} />, { exitOnCtrlC: false });
}
