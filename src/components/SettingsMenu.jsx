import React, { useState, useEffect } from 'react';
import { Box, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';
import { getThemeColors, THEMES } from '../utils/theme.js';
import { setPreserveThinkingCache, renderHighlightedLine } from './ChatLayout.jsx';
import { getModels, getCustomOpenAIGroups } from '../data/model_config.js';
import { getProviderAPIKey } from '../utils/secrets.js';
import v8 from 'v8';
import { DATA_DIR, FLUXFLOW_DIR } from '../utils/paths.js';
import os from 'os';
import { PROVIDER_BASE_URLS } from '../utils/settings.js';

const themeOptions = [...Object.keys(THEMES), 'Mystery'];

// Human-readable endpoint label for a custom base URL (each one is its own provider).
const endpointLabel = (url) => {
    const clean = String(url || '').trim();
    if (!clean) return 'default';
    try {
        return new URL(clean).host || clean;
    } catch (e) {
        return clean.replace(/^https?:\/\//i, '').replace(/\/.*$/, '') || 'default';
    }
};

const CATEGORIES = [
    { id: 'appearance', label: 'Appearance', desc: 'Customize UI theme & rendering options' },
    { id: 'memory', label: 'Personalization', desc: 'Manage system context & agent\'s memory' },
    { id: 'secondaryModels', label: 'Secondary Models', desc: 'Sub-agents & auto-completion models' },
    { id: 'other', label: 'Miscellaneous', desc: 'Miscellaneous preferences' },
    { id: 'providers', label: 'Providers', desc: 'Configure AI models' },
    { id: 'security', label: 'Security', desc: 'Configure permissions & data safety' },
    { id: 'updater', label: 'Updater', desc: 'Manage application updates' },
    { id: 'exit', label: 'Exit Settings', desc: 'Return to chat view' }
];

const getActivePreset = (settings) => {
    const approve = settings.autoApproveCommands || '';
    const disallow = settings.autoDisallowCommands || '';
    const alwaysAsk = settings.alwaysAskCommands || '';

    const isStrict =
        settings.autoExec === false &&
        settings.allowExternalAccess === false &&
        settings.networkAccess === false &&
        approve === '' &&
        disallow === 'rm -rf, rm -f, del /f, del /q, rd /s, rmdir /s, format, mkfs, dd if=/dev, shred, srm, Remove-Item -Recurse -Force, Initialize-Disk, Clear-Disk, format c:, flashrom, nvram -c' &&
        alwaysAsk === 'killall, pkill, taskkill, shutdown, reboot, init 0, init 6, Stop-Process, Stop-Service, mv /*, move c:\\*, chmod 000, chmod -R 777, chown, icacls, netsh advfirewall, iptables -F, ufw disable, git reset --hard, git clean -fd, npm r, npm uninstall' &&
        settings.autoApproveGit === false &&
        settings.overwriteProtection !== false;

    const isBalanced =
        settings.autoExec === true &&
        settings.allowExternalAccess === false &&
        settings.networkAccess !== false &&
        approve === 'ls, dir, cat, type, echo, pwd, cd, git status, git log, git diff, git branch, git show, help, mkdir, touch, md, whoami, hostname, ps, Get-Process, date, time, mkdir' &&
        disallow === 'rm -rf, rm -f, del /f, del /q, rd /s, rmdir /s, format, mkfs, dd if=/dev, shred, srm, Remove-Item -Recurse -Force, Initialize-Disk, Clear-Disk, format c:, flashrom, nvram -c' &&
        alwaysAsk === 'killall, pkill, taskkill, Stop-Process, mv /*, move c:\\*, chmod 000, chmod -R 777, chown, icacls, shutdown, reboot, init 0, init 6, git reset --hard, git clean -fd, npm r, npm uninstall' &&
        settings.autoApproveGit === false &&
        settings.overwriteProtection !== false;

    const isAutonomous =
        settings.autoExec === true &&
        settings.allowExternalAccess === true &&
        settings.networkAccess !== false &&
        approve === 'ls, dir, cat, type, echo, pwd, cd, git status, git log, git diff, git branch, git show, help, mkdir, touch, md, whoami, hostname, ps, Get-Process, date, time, mkdir' &&
        disallow === '' &&
        alwaysAsk === 'rm -rf, rm -f, del /f, del /q, rd /s, rmdir /s, format, mkfs, dd if=/dev, shred, srm, Remove-Item -Recurse -Force, Initialize-Disk, Clear-Disk, format c:, flashrom, nvram -c' &&
        settings.autoApproveGit === true &&
        settings.overwriteProtection === false;

    if (isStrict) return 'Strict';
    if (isBalanced) return 'Balanced';
    if (isAutonomous) return 'Autonomous';
    return settings.sandboxPreset || 'Custom';
};

const truncateCSV = (val) => {
    if (!val || val.trim() === '') return 'None';
    if (val.length > 40) return val.substring(0, 40) + '...';
    return val;
};

export default function SettingsMenu({
    systemSettings,
    setSystemSettings,
    apiTier,
    setActiveView,
    setInputConfig,
    saveSettings,
    quotas,
    setMessages,
    aiProvider,
    autoCompletion,
    setAutoCompletion,
    profileData,
    setProfileData,
    initialSelectingTheme = false,
    onCloseTheme = null,
    setProviderReturnView = null,
    setApiKey = null,
    initAI = null
}) {
    const activeTheme = (systemSettings.theme === 'Chaos' || systemSettings.theme === 'Mystery') ? 'Mystery' : (systemSettings.theme || 'Dark');
    const defaultIdx = themeOptions.indexOf(activeTheme);

    const [activeColumn, setActiveColumn] = useState('categories'); // 'categories' or 'items'
    const [selectedCategoryIndex, setSelectedCategoryIndex] = useState(0);
    const [selectedItemIndex, setSelectedItemIndex] = useState(0);
    const [securityTab, setSecurityTab] = useState('Sandbox'); // 'Sandbox' or 'Other'
    const [editingItem, setEditingItem] = useState(null);
    const [editValue, setEditValue] = useState('');
    const [isSelectingTheme, setIsSelectingTheme] = useState(initialSelectingTheme);
    const [themeIndex, setThemeIndex] = useState(defaultIdx >= 0 ? defaultIdx : 0);
    const [initialTheme, setInitialTheme] = useState(systemSettings.theme || 'Dark');

    const [isSelectingSubAgentModel, setIsSelectingSubAgentModel] = useState(false);
    const [modelPickerTarget, setModelPickerTarget] = useState('subAgent');
    const [subAgentModelIndex, setSubAgentModelIndex] = useState(0);
    const [subAgentScrollOffset, setSubAgentScrollOffset] = useState(0);
    const [subAgentSearchQuery, setSubAgentSearchQuery] = useState('');
    const [subAgentFocusMode, setSubAgentFocusMode] = useState('list'); // 'search' or 'list'
    const [activeProviderKeys, setActiveProviderKeys] = useState({});

    useEffect(() => {
        const checkKeys = async () => {
            const providers = ['Google', 'DeepSeek', 'OpenRouter', 'NVIDIA', 'Mistral', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside', '9router', 'ExpLabs', 'TokenHarbor', 'Infron', 'Numes', 'APInex', 'xKiro', 'CoArena', 'c_openai'];
            const keyMap = {};
            for (const p of providers) {
                try {
                    const k = await getProviderAPIKey(p, { silent: true });
                    if (k) keyMap[p] = true;
                } catch (e) { }
            }
            setActiveProviderKeys(keyMap);
        };
        checkKeys();
    }, []);

    const allSubAgentItems = React.useMemo(() => {
        const ALL_PROVIDERS = ['Google', 'DeepSeek', 'OpenRouter', 'NVIDIA', 'Mistral', 'Ollama', 'InferX', 'SenseNova', 'AIHubMix', 'Poolside', '9router', 'ExpLabs', 'TokenHarbor', 'Infron', 'Numes', 'APInex', 'xKiro', 'CoArena', 'c_openai'];
        const hasEnv = !!(process.env.SUBAGENT_MODEL && process.env.SUBAGENT_MODEL.trim());
        const envLabel = hasEnv ? `ENV (${process.env.SUBAGENT_MODEL.trim()})` : 'ENV';

        const items = [
            { label: 'Default (use the current model)', value: 'Default', isHeader: false },
            { label: envLabel, value: 'ENV', isHeader: false }
        ];

        const pushGroup = (headerLabel, rawModels, providerName, baseUrl = '') => {
            const valid = [];
            for (const m of rawModels) {
                const name = typeof m === 'string' ? m : (m.cmd || m.name || m.id || String(m));
                if (!name) continue;
                const trimmed = String(name).trim();
                if (!trimmed || trimmed.startsWith('---')) continue;
                valid.push({
                    label: trimmed,
                    value: trimmed,
                    isHeader: false,
                    provider: providerName,
                    baseUrl: baseUrl || ''
                });
            }
            if (valid.length === 0) return;
            items.push({ label: headerLabel, isHeader: true });
            for (const v of valid) items.push(v);
        };

        // Custom (c_openai) models: every unique saved base URL is treated as its own provider
        const customGroups = getCustomOpenAIGroups();

        // Primary: current active provider first
        const activeTier = quotas?.providerTiers?.[aiProvider] || apiTier || 'Free';
        if (aiProvider === 'c_openai' || aiProvider === 'Custom (OpenAI)') {
            for (const g of customGroups) {
                pushGroup(
                    `── CUSTOM (${endpointLabel(g.baseUrl)})${activeTier !== 'Free' ? ` (${activeTier})` : ''} ──`,
                    g.models,
                    'c_openai',
                    g.baseUrl
                );
            }
        } else {
            const currentModels = getModels(aiProvider, activeTier, systemSettings?.customOpenAIBaseUrl) || [];
            pushGroup(`── ${aiProvider.toUpperCase()}${activeTier !== 'Free' ? ` (${activeTier})` : ''} ──`, currentModels, aiProvider);
        }

        // Other providers with saved keys
        for (const p of ALL_PROVIDERS) {
            if (p === aiProvider || p === 'c_openai') continue;
            if (!activeProviderKeys[p]) continue;
            const tier = quotas?.providerTiers?.[p] || 'Free';
            const models = getModels(p, tier) || [];
            pushGroup(`── ${p.toUpperCase()}${tier !== 'Free' ? ` (${tier})` : ''} ──`, models, p);
        }

        // Saved custom endpoints stay visible even when another provider is active
        if (aiProvider !== 'c_openai' && aiProvider !== 'Custom (OpenAI)') {
            for (const g of customGroups) {
                pushGroup(`── CUSTOM (${endpointLabel(g.baseUrl)}) ──`, g.models, 'c_openai', g.baseUrl);
            }
        }

        return items;
    }, [aiProvider, apiTier, quotas, activeProviderKeys, systemSettings?.customOpenAIBaseUrl]);

    const availableModels = React.useMemo(() => {
        if (!subAgentSearchQuery.trim()) return allSubAgentItems;
        const q = subAgentSearchQuery.trim().toLowerCase();

        const filtered = [];
        let currentHeader = null;

        for (const item of allSubAgentItems) {
            if (item.isHeader) {
                currentHeader = item;
            } else {
                const matches = item.label.toLowerCase().includes(q) || (item.value && item.value.toLowerCase().includes(q));
                if (matches) {
                    if (currentHeader && !filtered.includes(currentHeader)) {
                        filtered.push(currentHeader);
                    }
                    filtered.push(item);
                }
            }
        }
        return filtered;
    }, [allSubAgentItems, subAgentSearchQuery]);

    // Reset cursor & scroll offset to top whenever search query changes
    useEffect(() => {
        if (isSelectingSubAgentModel) {
            let firstValid = availableModels.findIndex(item => !item.isHeader);
            setSubAgentModelIndex(firstValid >= 0 ? firstValid : 0);
            setSubAgentScrollOffset(0);
        }
    }, [subAgentSearchQuery]);

    // Keep subAgentModelIndex valid when availableModels changes
    useEffect(() => {
        if (isSelectingSubAgentModel) {
            if (availableModels.length === 0) {
                setSubAgentModelIndex(0);
                setSubAgentScrollOffset(0);
                return;
            }
            if (subAgentModelIndex >= availableModels.length || availableModels[subAgentModelIndex]?.isHeader) {
                let firstValid = availableModels.findIndex(item => !item.isHeader);
                setSubAgentModelIndex(firstValid >= 0 ? firstValid : 0);
            }
        }
    }, [availableModels, isSelectingSubAgentModel]);

    const [currentMemory, setCurrentMemory] = useState(0);
    const [maxMemory, setMaxMemory] = useState(0);
    const [memoryUnit, setMemoryUnit] = useState('MB');
    const [isPtyAvailable, setIsPtyAvailable] = useState(false);

    // Lazy-check PTY support so exec_command (and node-pty) stay out of the boot graph.
    useEffect(() => {
        let cancelled = false;
        import('../tools/exec_command.js')
            .then(m => { if (!cancelled) setIsPtyAvailable(!!m.isPtyAvailable); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        // 1. Get the absolute max limit in bytes (Runs ONCE on mount)
        const maxLimitBytes = v8.getHeapStatistics().heap_size_limit;

        // 2. Decide the best unit based on the MAX limit so they match perfectly
        const isGB = maxLimitBytes >= 1024 * 1024 * 1024;
        const unitLabel = isGB ? 'GB' : 'MB';
        const divisor = isGB ? (1024 * 1024 * 1024) : (1024 * 1024);

        // Set the stable max limit state
        setMaxMemory(parseFloat((maxLimitBytes / divisor).toFixed(2)));
        setMemoryUnit(unitLabel);

        const getMemoryStats = () => {
            const usage = process.memoryUsage();

            // Switch to usage.heapTotal here if you prefer allocated space over actual used!
            const targetBytes = usage.rss;
            const converted = targetBytes / divisor;

            // Keep 2 decimals for GB stats, or round nicely for MB stats
            const formattedCurrent = isGB
                ? parseFloat(converted.toFixed(2))
                : Math.round(converted);

            setCurrentMemory(formattedCurrent);
        }

        getMemoryStats();

        // 3. Track the live memory usage every 1 seconds
        const interval = setInterval(() => {
            getMemoryStats();
        }, 30000);

        // Keep your memory leak-free! 🧹
        return () => clearInterval(interval);
    }, []);

    // Get items for current category
    const getCategoryItems = (catId) => {
        switch (catId) {
            case 'providers': {
                const items = [
                    { label: 'Current Provider', value: 'aiProvider', status: aiProvider === 'c_openai' ? 'Custom (OpenAI)' : aiProvider },
                    // ...(
                    //     aiProvider.toLowerCase() === 'google' ||
                    //         aiProvider.toLowerCase() === 'openrouter'
                    //         ? [{
                    //             label: 'Show Paid Models?',
                    //             value: 'apiTier',
                    //             status: apiTier === 'Free' ? 'No' : 'Yes'
                    //         }]
                    //         : []
                    // )
                ];
                if (aiProvider === 'Ollama') {
                    items.push({
                        label: 'Endpoint',
                        value: 'ollamaEndpoint',
                        status: systemSettings.ollamaEndpoint || 'Cloud'
                    });
                }
                if (aiProvider === 'c_openai' || aiProvider === 'Custom (OpenAI)') {
                    items.push({
                        label: 'Base URL',
                        value: 'customOpenAIBaseUrl',
                        status: systemSettings.customOpenAIBaseUrl || 'Not Configured'
                    });
                    items.push({
                        label: 'API Key (if needed)',
                        value: 'customOpenAIKey',
                        status: activeProviderKeys['c_openai'] ? 'Set' : 'None'
                    });
                }
                return items;
            }
            case 'appearance':
                return [
                    { label: 'Theme', value: 'theme', status: systemSettings.theme || 'Dark' },
                    { label: 'Loading Phrases', value: 'loadingPhrases', status: systemSettings.loadingPhrases !== false ? 'ON' : 'OFF' },
                    { label: 'Progressive Rendering [EXPERIMENTAL]', value: 'progressiveRendering', status: systemSettings.progressiveRendering ? 'ON' : 'OFF' },
                    { label: 'Show TPM Estimate', value: 'showTPMEstimate', status: systemSettings.showTPMEstimate ? 'ON' : 'OFF' },
                    { label: 'Verbose Thinking', value: 'preserveThinking', status: systemSettings.preserveThinking !== false ? 'ON' : 'OFF' }
                ];
            case 'memory':
                return [
                    { label: 'Base Personality', value: 'profilePreset', status: profileData?.preset || 'Default' },
                    { label: 'Nickname', value: 'profileNickname', status: profileData?.nickname || 'None' },
                    { label: 'Custom Instructions', value: 'profileInstructions', status: truncateCSV(profileData?.instructions) },

                ];
            case 'security': {
                const activePreset = getActivePreset(systemSettings);
                const allSecItems = [
                    { label: 'Sandbox Preset', value: 'sandboxPreset', status: activePreset, section: 'Sandbox' },
                    { label: 'YOLO Mode', value: 'autoExec', status: systemSettings.autoExec ? 'ON' : 'OFF', section: 'Sandbox' },
                    { label: 'External Workspace Access', value: 'externalAccess', status: systemSettings.allowExternalAccess ? 'ON' : 'OFF', section: 'Sandbox' },
                    { label: 'Network Access (Terminal)', value: 'networkAccess', status: systemSettings.networkAccess !== false ? 'ON' : 'OFF', section: 'Sandbox' },
                    { label: 'Always Ask Commands', value: 'alwaysAsk', status: truncateCSV(systemSettings.alwaysAskCommands), section: 'Sandbox' },
                    { label: 'Always Ask Files/Paths', value: 'alwaysAskFiles', status: truncateCSV(systemSettings.alwaysAskFiles || '.env, .env.*, *.env'), section: 'Sandbox' },
                    { label: 'Auto Approve Commands', value: 'autoApprove', status: truncateCSV(systemSettings.autoApproveCommands), section: 'Sandbox' },
                    { label: 'Auto Disapprove Commands', value: 'autoDisallow', status: truncateCSV(systemSettings.autoDisallowCommands), section: 'Sandbox' },
            { label: 'Auto Approve Git Commits', value: 'autoApproveGit', status: systemSettings.autoApproveGit ? 'ON' : 'OFF', section: 'Sandbox' },
            { label: 'Overwrite Protection', value: 'overwriteProtection', status: systemSettings.overwriteProtection !== false ? 'ON' : 'OFF', section: 'Sandbox' },
                    { label: 'Advanced Recovery [EXPERIMENTAL]', value: 'advanceRollback', status: systemSettings.advanceRollback ? 'ON' : 'OFF', section: 'Other' },
                    { label: 'Auto-Delete History', value: 'autoDelete', status: systemSettings.autoDeleteHistory || '30d', section: 'Other' },
                    { label: 'Save AppData Externally', value: 'externalData', status: systemSettings.useExternalData ? 'ON' : 'OFF', section: 'Other' },
                    { label: 'Agent Clipboard Context', value: 'clipboardContext', status: systemSettings.clipboardContext ? 'ON' : 'OFF', section: 'Other' },
                    { label: 'Loop Limits', value: 'loopLimits', status: systemSettings.loopLimits || 'Default', section: 'Other' }
                ];
                return allSecItems.filter(item => item.section.toLowerCase() === securityTab.toLowerCase());
            }
            case 'updater':
                return [
                    { label: 'Auto-Update', value: 'autoUpdate', status: systemSettings.autoUpdate ? 'ON' : 'OFF' },
                    { label: 'Preferred Package Manager', value: 'updateManager', status: (systemSettings.updateManager || 'npm') === 'custom' ? 'Custom' : (systemSettings.updateManager || 'npm').toUpperCase() }
                ];
            case 'secondaryModels':
                return [
                    { label: 'Sub-Agents', value: 'subAgents', status: systemSettings.subAgents !== false ? 'ON' : 'OFF' },
                    { label: 'SubAgent Wildcard Tooling', value: 'subAgentWildcardTooling', status: systemSettings.subAgentWildcardTooling ? 'ON' : 'OFF' },
                    { label: 'Sub-Agent Model', value: 'subAgentModel', status: (systemSettings.CustomSubAgent && systemSettings.SubAgentModel) ? `${systemSettings.SubAgentModel}${systemSettings.SubAgentProvider === 'c_openai' ? ` @ ${endpointLabel(systemSettings.SubAgentBaseUrl)}` : ''}` : 'Default' },
                    { label: 'Enable Auto-Completion', value: 'autoCompletionEnabled', status: autoCompletion?.enabled ? 'ON' : 'OFF' },
                    { label: 'Auto-Completion Model', value: 'autoCompletionModel', status: (autoCompletion?.model && autoCompletion.model !== 'Default') ? autoCompletion.model : 'Default' },
                    { label: 'Commit Msg & Review Model', value: 'commitMessageModel', status: (systemSettings.commitMessageModel && systemSettings.commitMessageModel !== 'Default') ? systemSettings.commitMessageModel : 'Default' }
                ];
            case 'other':
                return [
                    { label: 'Directory Tree Design', value: 'indentationTree', status: systemSettings.indentationTree !== false ? 'Modern' : 'Legacy' },
                    { label: 'Compact Large Tool Results', value: 'compressToolResults', status: systemSettings.compressToolResults ? 'ON' : 'OFF' },
                    { label: 'Auto Truncate Results', value: 'autoTruncateResults', status: systemSettings.autoTruncateResults ? 'ON' : 'OFF' },
                    { label: 'Agent Finish Notification', value: 'agentFinishSound', status: systemSettings.agentFinishSound ? 'ON' : 'OFF' },
                    { label: 'Image History for CU', value: 'imageHistoryCU', status: systemSettings.imageHistoryCU || 'Standard' },
                    { label: 'Context Length', value: 'contextLength', status: systemSettings.contextLength || '256k' },
                    { label: 'Keep Reasoning Context', value: 'keepReasoningContext', status: systemSettings.keepReasoningContext ? 'ON' : 'OFF' },
                    { label: 'Auto Exclude Metadata', value: 'autoExcludeMetadata', status: systemSettings.autoExcludeMetadata ? 'ON' : 'OFF' },
                    { label: 'Disable Todo', value: 'disableTodo', status: systemSettings.disableTodo ? 'ON' : 'OFF' },
                    ...(process.platform === 'win32' ? [{ label: 'Prefer Bash', value: 'preferBash', status: systemSettings.preferBash !== false ? 'ON' : 'OFF' }] : []),
                    { label: 'Cache Calculate Mode', value: 'cacheCalculateMode', status: systemSettings.cacheCalculateMode || 'Session' },
                    // { label: 'Download Language Parsers', value: 'parserDownload', status: 'ACTION' } // Dont remove this comment
                ];
            default:
                return [];
        }
    };

    const currentCatId = CATEGORIES[selectedCategoryIndex].id;
    const currentItems = getCategoryItems(currentCatId);

    useInput((input, key) => {
        if (isSelectingSubAgentModel) {
            if (key.tab) {
                setSubAgentFocusMode(prev => prev === 'search' ? 'list' : 'search');
                return;
            }

            if (subAgentFocusMode === 'search') {
                if (key.escape) {
                    setIsSelectingSubAgentModel(false);
                } else if (key.downArrow || key.return) {
                    setSubAgentFocusMode('list');
                } else if (key.backspace || key.delete) {
                    setSubAgentSearchQuery(q => q.slice(0, -1));
                } else if (input && !key.ctrl && !key.meta && input.length === 1) {
                    setSubAgentSearchQuery(q => q + input);
                }
                return;
            }

            if (key.upArrow) {
                setSubAgentModelIndex(prev => {
                    if (availableModels.length === 0) return 0;
                    let next = (prev - 1 + availableModels.length) % availableModels.length;
                    let count = 0;
                    while (availableModels[next]?.isHeader && count < availableModels.length) {
                        next = (next - 1 + availableModels.length) % availableModels.length;
                        count++;
                    }
                    return next;
                });
            } else if (key.downArrow) {
                setSubAgentModelIndex(prev => {
                    if (availableModels.length === 0) return 0;
                    let next = (prev + 1) % availableModels.length;
                    let count = 0;
                    while (availableModels[next]?.isHeader && count < availableModels.length) {
                        next = (next + 1) % availableModels.length;
                        count++;
                    }
                    return next;
                });
            } else if (key.return) {
                const selectedOpt = availableModels[subAgentModelIndex];
                if (selectedOpt && !selectedOpt.isHeader) {
                    const isDefault = selectedOpt.value === 'Default';
                    if (modelPickerTarget === 'autoCompletion') {
                        setAutoCompletion(ac => {
                            const provider = isDefault ? '' : (selectedOpt.provider || '');
                            const next = {
                                ...ac,
                                model: selectedOpt.value,
                                provider,
                                baseUrl: isDefault ? '' : (selectedOpt.baseUrl || PROVIDER_BASE_URLS[provider] || '')
                            };
                            saveSettings({ autoCompletion: next, apiTier, quotas });
                            return next;
                        });
                    } else if (modelPickerTarget === 'commitMessage') {
                        setSystemSettings(s => {
                            const newSysSettings = {
                                ...s,
                                commitMessageModel: isDefault ? 'Default' : selectedOpt.value,
                                commitMessageProvider: isDefault ? '' : (selectedOpt.provider || ''),
                                commitMessageBaseUrl: isDefault ? '' : (selectedOpt.baseUrl || '')
                            };
                            saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                            return newSysSettings;
                        });
                    } else {
                        setSystemSettings(s => {
                            const newSysSettings = {
                                ...s,
                                CustomSubAgent: !isDefault,
                                SubAgentModel: selectedOpt.value,
                                SubAgentProvider: isDefault ? '' : (selectedOpt.provider || ''),
                                SubAgentBaseUrl: isDefault ? '' : (selectedOpt.baseUrl || '')
                            };
                            saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                            return newSysSettings;
                        });
                    }
                    setIsSelectingSubAgentModel(false);
                }
            } else if (key.escape) {
                setIsSelectingSubAgentModel(false);
            } else if (input && !key.ctrl && !key.meta && input.length === 1) {
                // Quick jump to search if typing while in list mode
                setSubAgentSearchQuery(q => q + input);
                setSubAgentFocusMode('search');
            }
            return;
        }

        if (isSelectingTheme) {
            if (key.upArrow) {
                const nextIdx = (themeIndex - 1 + themeOptions.length) % themeOptions.length;
                setThemeIndex(nextIdx);
            } else if (key.downArrow) {
                const nextIdx = (themeIndex + 1) % themeOptions.length;
                setThemeIndex(nextIdx);
            } else if (key.return) {
                const selectedTheme = themeOptions[themeIndex];
                setSystemSettings(s => {
                    const newSysSettings = { ...s, theme: selectedTheme };
                    saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                    return newSysSettings;
                });
                if (onCloseTheme) onCloseTheme();
                else setIsSelectingTheme(false);
            } else if (key.escape) {
                if (onCloseTheme) onCloseTheme();
                else setIsSelectingTheme(false);
            }
            return;
        }

        if (editingItem) {
            if (key.escape) {
                setEditingItem(null);
            }
            return;
        }

        if (activeColumn === 'categories') {
            if (key.upArrow) {
                setSelectedCategoryIndex(prev => (prev - 1 + CATEGORIES.length) % CATEGORIES.length);
            } else if (key.downArrow) {
                setSelectedCategoryIndex(prev => (prev + 1) % CATEGORIES.length);
            } else if (key.return || key.rightArrow) {
                const targetCat = CATEGORIES[selectedCategoryIndex];
                if (targetCat.id === 'exit') {
                    setActiveView('chat');
                } else {
                    setActiveColumn('items');
                    setSelectedItemIndex(0);
                }
            } else if (key.escape) {
                setActiveView('chat');
            }
        } else if (activeColumn === 'items') {
            if (currentCatId === 'security' && (key.tab || input === '\t')) {
                setSecurityTab(prev => prev === 'Sandbox' ? 'Other' : 'Sandbox');
                setSelectedItemIndex(0);
                return;
            }
            if (key.upArrow) {
                setSelectedItemIndex(prev => (prev - 1 + currentItems.length) % currentItems.length);
            } else if (key.downArrow) {
                setSelectedItemIndex(prev => (prev + 1) % currentItems.length);
            } else if (key.leftArrow) {
                if (currentCatId === 'security' && securityTab === 'Other') {
                    setSecurityTab('Sandbox');
                    setSelectedItemIndex(0);
                } else {
                    setActiveColumn('categories');
                }
            } else if (key.rightArrow && currentCatId === 'security' && securityTab === 'Sandbox') {
                setSecurityTab('Other');
                setSelectedItemIndex(0);
            } else if (key.escape) {
                setActiveColumn('categories');
            } else if (key.return) {
                const item = currentItems[selectedItemIndex];
                handleSelect(item);
            }
        }
    });

    const handleSelect = (item) => {
        if (item.value === 'profilePreset') {
            const presets = ['Default', 'Sassy', 'Friendly', 'Playful', 'Efficient', 'Professional'];
            const currentPreset = profileData?.preset || 'Default';
            const curIndex = presets.indexOf(currentPreset);
            const nextIndex = (curIndex + 1) % presets.length;
            const nextPreset = presets[nextIndex >= 0 ? nextIndex : 0];
            const newProfile = { ...(profileData || {}), preset: nextPreset };
            if (setProfileData) setProfileData(newProfile);
            saveSettings({ profileData: newProfile, systemSettings, apiTier, quotas });
        } else if (item.value === 'profileNickname') {
            setEditingItem('profileNickname');
            setEditValue(profileData?.nickname || '');
        } else if (item.value === 'profileInstructions') {
            setEditingItem('profileInstructions');
            setEditValue(profileData?.instructions || '');
        } else if (item.value === 'memory') {
            setSystemSettings(s => ({ ...s, memory: !s.memory }));
        } else if (item.value === 'sandboxPreset') {
            const activePreset = getActivePreset(systemSettings);
            const presets = ['Autonomous', 'Balanced', 'Strict'];
            const curIndex = presets.indexOf(activePreset);
            const nextIndex = (curIndex + 1) % presets.length;
            const nextPreset = presets[nextIndex];

            setSystemSettings(s => {
                const updated = { ...s, sandboxPreset: nextPreset };
                if (nextPreset === 'Strict') {
                    updated.autoExec = false;
                    updated.allowExternalAccess = false;
                    updated.networkAccess = false;
                    updated.autoApproveCommands = '';
                    updated.autoDisallowCommands = 'rm -rf, rm -f, del /f, del /q, rd /s, rmdir /s, format, mkfs, dd if=/dev, shred, srm, Remove-Item -Recurse -Force, Initialize-Disk, Clear-Disk, format c:, flashrom, nvram -c';
                    updated.alwaysAskCommands = 'killall, pkill, taskkill, shutdown, reboot, init 0, init 6, Stop-Process, Stop-Service, mv /*, move c:\\*, chmod 000, chmod -R 777, chown, icacls, netsh advfirewall, iptables -F, ufw disable, git reset --hard, git clean -fd, npm r, npm uninstall';
                    updated.autoApproveGit = false;
                    updated.overwriteProtection = true;
                } else if (nextPreset === 'Balanced') {
                    updated.autoExec = true;
                    updated.allowExternalAccess = false;
                    updated.networkAccess = true;
                    updated.autoApproveCommands = 'ls, dir, cat, type, echo, pwd, cd, git status, git log, git diff, git branch, git show, help, mkdir, touch, md, whoami, hostname, ps, Get-Process, date, time';
                    updated.autoDisallowCommands = 'rm -rf, rm -f, del /f, del /q, rd /s, rmdir /s, format, mkfs, dd if=/dev, shred, srm, Remove-Item -Recurse -Force, Initialize-Disk, Clear-Disk, format c:, flashrom, nvram -c';
                    updated.alwaysAskCommands = 'killall, pkill, taskkill, Stop-Process, mv /*, move c:\\*, chmod 000, chmod -R 777, chown, icacls, shutdown, reboot, init 0, init 6, git reset --hard, git clean -fd, npm r, npm uninstall';
                    updated.autoApproveGit = false;
                    updated.overwriteProtection = true;
                } else if (nextPreset === 'Autonomous') {
                    updated.autoExec = true;
                    updated.allowExternalAccess = true;
                    updated.networkAccess = true;
                    updated.autoApproveCommands = 'ls, dir, cat, type, echo, pwd, cd, git status, git log, git diff, git branch, git show, help, mkdir, touch, md, whoami, hostname, ps, Get-Process, date, time';
                    updated.autoDisallowCommands = '';
                    updated.alwaysAskCommands = 'rm -rf, rm -f, del /f, del /q, rd /s, rmdir /s, format, mkfs, dd if=/dev, shred, srm, Remove-Item -Recurse -Force, Initialize-Disk, Clear-Disk, format c:, flashrom, nvram -c';
                    updated.autoApproveGit = true;
                    updated.overwriteProtection = false;
                }
                return updated;
            });
        } else if (item.value === 'autoExec') {
            if (!systemSettings.autoExec) {
                if (systemSettings.allowExternalAccess) {
                    setActiveView('doubleDanger');
                } else {
                    setActiveView('autoExecDanger');
                }
            } else {
                setSystemSettings(s => ({ ...s, autoExec: false, sandboxPreset: 'Custom' }));
            }
        } else if (item.value === 'externalAccess') {
            if (!systemSettings.allowExternalAccess) {
                if (systemSettings.autoExec) {
                    setActiveView('doubleDanger');
                } else {
                    setActiveView('externalDanger');
                }
            } else {
                setSystemSettings(s => ({ ...s, allowExternalAccess: false, sandboxPreset: 'Custom' }));
            }
        } else if (item.value === 'networkAccess') {
            setSystemSettings(s => ({ ...s, networkAccess: s.networkAccess === false, sandboxPreset: 'Custom' }));
        } else if (item.value === 'alwaysAsk') {
            setEditingItem('alwaysAskCommands');
            setEditValue(systemSettings.alwaysAskCommands || '');
        } else if (item.value === 'alwaysAskFiles') {
            setEditingItem('alwaysAskFiles');
            setEditValue(systemSettings.alwaysAskFiles || '.env, .env.*, *.env');
        } else if (item.value === 'autoApprove') {
            setEditingItem('autoApproveCommands');
            setEditValue(systemSettings.autoApproveCommands || '');
        } else if (item.value === 'autoDisallow') {
            setEditingItem('autoDisallowCommands');
            setEditValue(systemSettings.autoDisallowCommands || '');
        } else if (item.value === 'autoApproveGit') {
            setSystemSettings(s => ({ ...s, autoApproveGit: !s.autoApproveGit, sandboxPreset: 'Custom' }));
        } else if (item.value === 'overwriteProtection') {
            setSystemSettings(s => ({ ...s, overwriteProtection: s.overwriteProtection === false, sandboxPreset: 'Custom' }));
        } else if (item.value === 'customOpenAIBaseUrl') {
            setEditingItem('customOpenAIBaseUrl');
            setEditValue(systemSettings.customOpenAIBaseUrl || '');
        } else if (item.value === 'customOpenAIKey') {
            setEditingItem('customOpenAIKey');
            setEditValue('');
        } else if (item.value === 'ollamaEndpoint') {
            setSystemSettings(s => {
                const nextEndpoint = (s.ollamaEndpoint === 'Local') ? 'Cloud' : 'Local';
                const updated = { ...s, ollamaEndpoint: nextEndpoint };
                saveSettings({ systemSettings: updated, apiTier, quotas });
                return updated;
            });
        } else if (item.value === 'apiTier') {
            setActiveView('apiTier');
        } else if (item.value === 'aiProvider') {
            if (setProviderReturnView) setProviderReturnView('settings');
            setActiveView('selectProvider');
        } else if (item.value === 'advanceRollback') {
            if (!systemSettings.advanceRollback) {
                setActiveView('advanceRollbackDanger');
            } else {
                setSystemSettings(s => {
                    const newSysSettings = { ...s, advanceRollback: false };
                    saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                    return newSysSettings;
                });
            }
        } else if (item.value === 'autoDelete') {
            const options = ['1d', '7d', '30d'];
            const currentIndex = options.indexOf(systemSettings.autoDeleteHistory || '30d');
            const nextIndex = (currentIndex + 1) % options.length;
            setSystemSettings(s => ({ ...s, autoDeleteHistory: options[nextIndex] }));
        } else if (item.value === 'autoUpdate') {
            setSystemSettings(s => ({ ...s, autoUpdate: !s.autoUpdate }));
        } else if (item.value === 'externalData') {
            if (!systemSettings.useExternalData) {
                setInputConfig({
                    label: "Enter absolute path for External AppData:",
                    note: "All history, logs and secrets will be stored here. ~/.fluxflow/config.json stays as anchor.",
                    key: 'externalDataPath',
                    value: systemSettings.externalDataPath || ''
                });
                setActiveView('input');
            } else {
                const newSettings = { ...systemSettings, useExternalData: false };
                setSystemSettings(newSettings);
                saveSettings({ systemSettings: newSettings, apiTier, quotas });
                setMessages(prev => [...prev, { id: Date.now(), role: 'system', text: '[STORAGE RESET] Flux Flow will return to default ~/.fluxflow after restart.' }]);
                setActiveView('chat');
            }
        } else if (item.value === 'updateManager') {
            setActiveView('updateManager');
        } else if (item.value === 'parserDownload') {
            setActiveView('parserDownload');
        } else if (item.value === 'indentationTree') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, indentationTree: s.indentationTree === false ? true : false };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'compressToolResults') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, compressToolResults: !s.compressToolResults };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'autoTruncateResults') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, autoTruncateResults: !s.autoTruncateResults };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'agentFinishSound') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, agentFinishSound: !s.agentFinishSound };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'loopLimits') {
            const options = ['Default', 'Extended', 'ENV'];
            const currentIndex = options.indexOf(systemSettings.loopLimits || 'Default');
            const nextIndex = (currentIndex + 1) % options.length;
            setSystemSettings(s => {
                const newSysSettings = { ...s, loopLimits: options[nextIndex] };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'imageHistoryCU') {
            const options = ['Low', 'Standard', 'Extended', 'Max'];
            const currentIndex = options.indexOf(systemSettings.imageHistoryCU || 'Standard');
            const nextIndex = (currentIndex + 1) % options.length;
            setSystemSettings(s => {
                const newSysSettings = { ...s, imageHistoryCU: options[nextIndex] };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'contextLength') {
            const options = ['16k', '32k', '64k', '128k', '196k', '256k', '512k', '1M'];
            const currentIndex = options.indexOf(systemSettings.contextLength || '256k');
            const nextIndex = (currentIndex + 1) % options.length;
            setSystemSettings(s => {
                const newSysSettings = { ...s, contextLength: options[nextIndex] };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'keepReasoningContext') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, keepReasoningContext: !s.keepReasoningContext };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'autoExcludeMetadata') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, autoExcludeMetadata: !s.autoExcludeMetadata };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'disableTodo') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, disableTodo: !s.disableTodo };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'preferBash') {
            setSystemSettings(s => {
                const currentVal = s.preferBash !== false;
                const newSysSettings = { ...s, preferBash: !currentVal };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'cacheCalculateMode') {
            const options = ['Session', 'Current'];
            const currentIndex = options.indexOf(systemSettings.cacheCalculateMode || 'Session');
            const nextIndex = (currentIndex + 1) % options.length;
            setSystemSettings(s => {
                const newSysSettings = { ...s, cacheCalculateMode: options[nextIndex] };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'subAgents') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, subAgents: s.subAgents === false ? true : false };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'subAgentWildcardTooling') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, subAgentWildcardTooling: !s.subAgentWildcardTooling };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'subAgentModel') {
            const currentSubAgentModel = (systemSettings.CustomSubAgent && systemSettings.SubAgentModel) ? systemSettings.SubAgentModel : 'Default';
            const savedSubAgentBase = String(systemSettings.SubAgentBaseUrl || '').trim().replace(/\/+$/, '');
            const curIdx = availableModels.findIndex(m =>
                m.value === currentSubAgentModel &&
                (m.provider !== 'c_openai' || !m.baseUrl || String(m.baseUrl).trim().replace(/\/+$/, '') === savedSubAgentBase)
            );
            setSubAgentModelIndex(curIdx >= 0 ? curIdx : 0);
            setModelPickerTarget('subAgent');
            setIsSelectingSubAgentModel(true);
        } else if (item.value === 'autoCompletionEnabled') {
            setAutoCompletion(ac => {
                const next = { ...ac, enabled: !ac.enabled };
                saveSettings({ autoCompletion: next, apiTier, quotas });
                return next;
            });
        } else if (item.value === 'clipboardContext') {
            setSystemSettings(s => {
                const next = { ...s, clipboardContext: !s.clipboardContext };
                saveSettings({ systemSettings: next, apiTier, quotas });
                return next;
            });
        } else if (item.value === 'autoCompletionModel') {
            const currentModel = autoCompletion?.model || 'Default';
            const savedAcBase = String(autoCompletion?.baseUrl || '').trim().replace(/\/+$/, '');
            const curIdx = availableModels.findIndex(m =>
                m.value === currentModel &&
                (m.provider !== 'c_openai' || !m.baseUrl || String(m.baseUrl).trim().replace(/\/+$/, '') === savedAcBase)
            );
            setSubAgentModelIndex(curIdx >= 0 ? curIdx : 0);
            setModelPickerTarget('autoCompletion');
            setIsSelectingSubAgentModel(true);
        } else if (item.value === 'commitMessageModel') {
            const currentModel = systemSettings.commitMessageModel || 'Default';
            const savedCommitBase = String(systemSettings.commitMessageBaseUrl || '').trim().replace(/\/+$/, '');
            const curIdx = availableModels.findIndex(m =>
                m.value === currentModel &&
                (m.provider !== 'c_openai' || !m.baseUrl || String(m.baseUrl).trim().replace(/\/+$/, '') === savedCommitBase)
            );
            setSubAgentModelIndex(curIdx >= 0 ? curIdx : 0);
            setModelPickerTarget('commitMessage');
            setIsSelectingSubAgentModel(true);
        } else if (item.value === 'preserveThinking') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, preserveThinking: s.preserveThinking === false ? true : false };
                setPreserveThinkingCache(newSysSettings.preserveThinking);
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'loadingPhrases') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, loadingPhrases: s.loadingPhrases === false ? true : false };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'progressiveRendering') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, progressiveRendering: !s.progressiveRendering };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'showTPMEstimate') {
            setSystemSettings(s => {
                const newSysSettings = { ...s, showTPMEstimate: !s.showTPMEstimate };
                saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                return newSysSettings;
            });
        } else if (item.value === 'theme') {
            const activeTheme = (systemSettings.theme === 'Chaos' || systemSettings.theme === 'Mystery') ? 'Mystery' : (systemSettings.theme || 'Dark');
            const idx = themeOptions.indexOf(activeTheme);
            setThemeIndex(idx >= 0 ? idx : 0);
            setInitialTheme(systemSettings.theme || 'Dark');
            setIsSelectingTheme(true);
        }
    };

    const colors = getThemeColors(systemSettings.theme);

    if (isSelectingSubAgentModel) {
        const normUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
        const currentSavedModel = modelPickerTarget === 'autoCompletion'
            ? (autoCompletion?.model || 'Default')
            : modelPickerTarget === 'commitMessage'
                ? (systemSettings.commitMessageModel || 'Default')
                : ((systemSettings.CustomSubAgent && systemSettings.SubAgentModel) ? systemSettings.SubAgentModel : 'Default');
        const currentSavedBaseUrl = modelPickerTarget === 'autoCompletion'
            ? (autoCompletion?.baseUrl || '')
            : modelPickerTarget === 'commitMessage'
                ? (systemSettings.commitMessageBaseUrl || '')
                : (systemSettings.SubAgentBaseUrl || '');

        // Proper Viewport Scroll Logic:
        // Keep window fixed while cursor moves inside [offset, offset + VISIBLE_COUNT - 1]
        const VISIBLE_COUNT = 15;
        let startIndex = subAgentScrollOffset;
        if (subAgentModelIndex < startIndex) {
            startIndex = subAgentModelIndex;
        } else if (subAgentModelIndex >= startIndex + VISIBLE_COUNT) {
            startIndex = subAgentModelIndex - VISIBLE_COUNT + 1;
        }
        startIndex = Math.max(0, Math.min(startIndex, Math.max(0, availableModels.length - VISIBLE_COUNT)));

        if (startIndex !== subAgentScrollOffset) {
            setSubAgentScrollOffset(startIndex);
        }

        const visibleItems = availableModels.slice(startIndex, startIndex + VISIBLE_COUNT);

        return (
            <Box flexDirection="column" borderStyle="round" borderColor={colors.border} padding={1} width="100%" minHeight={32}>
                {/* Title */}
                <Box marginBottom={1} flexDirection="row" justifyContent="space-between">
                    <Text color={colors.text} bold underline>
                        {modelPickerTarget === 'autoCompletion'
                            ? 'Select Auto-Completion Model:'
                            : modelPickerTarget === 'commitMessage'
                                ? 'Select Commit Message Model:'
                                : 'Select Sub-Agent Model:'}
                    </Text>
                    {availableModels.length > 0 && (
                        <Text color={colors.textMuted}>
                            {subAgentModelIndex + 1}/{availableModels.length}
                        </Text>
                    )}
                </Box>

                {/* Search Bar */}
                <Box
                    borderStyle="single"
                    borderColor={subAgentFocusMode === 'search' ? colors.primary || 'cyan' : colors.borderMuted}
                    paddingX={1}
                    marginBottom={1}
                >
                    <Text color={subAgentFocusMode === 'search' ? colors.primary || 'cyan' : colors.textMuted} bold>
                        🔍 Search: {' '}
                    </Text>
                    <Text color={colors.text}>
                        {subAgentSearchQuery}
                    </Text>
                    {subAgentFocusMode === 'search' && (
                        <Text color={colors.primary || 'cyan'}>█</Text>
                    )}
                    {!subAgentSearchQuery && subAgentFocusMode !== 'search' && (
                        <Text color={colors.textMuted} italic>(Press TAB or type to filter models...)</Text>
                    )}
                </Box>

                {/* Windowed Item List */}
                <Box flexDirection="column" flexGrow={1} height={VISIBLE_COUNT}>
                    {visibleItems.length > 0 ? (
                        visibleItems.map((opt, idx) => {
                            const actualIndex = startIndex + idx;
                            if (opt.isHeader) {
                                return (
                                    <Box key={`hdr-${actualIndex}`} paddingX={1}>
                                        <Text color={colors.textMuted} bold underline>{opt.label}</Text>
                                    </Box>
                                );
                            }

                            const isSelected = subAgentModelIndex === actualIndex && subAgentFocusMode === 'list';
                            const isSaved = currentSavedModel === opt.value &&
                                (opt.provider !== 'c_openai' || !opt.baseUrl || normUrl(opt.baseUrl) === normUrl(currentSavedBaseUrl));
                            return (
                                <Box key={`item-${opt.value}-${actualIndex}`} paddingX={1} backgroundColor={isSelected ? colors.highlightBg : undefined}>
                                    <Text color={isSelected ? colors.text : colors.textDim} bold={isSelected}>
                                        {isSelected ? '❯ ' : '  '}{opt.label}
                                        {isSaved ? <Text color={colors.primary || 'cyan'} italic> (active)</Text> : ''}
                                    </Text>
                                </Box>
                            );
                        })
                    ) : (
                        <Box paddingX={1}>
                            <Text color={colors.textMuted} italic>No models matching "{subAgentSearchQuery}"</Text>
                        </Box>
                    )}
                </Box>

                {/* Footer Navigation */}
                <Box paddingX={1} marginTop={1} flexDirection="row" justifyContent="space-between">
                    <Text color={colors.textMuted} italic>
                        TAB to switch search/list • ▲▼ Navigate • ENTER to Select • ESC to Cancel
                    </Text>
                    <Text color={subAgentFocusMode === 'search' ? colors.primary || 'cyan' : colors.textMuted} bold>
                        [{subAgentFocusMode.toUpperCase()} MODE]
                    </Text>
                </Box>
            </Box>
        );
    }

    if (isSelectingTheme) {
        const previewThemeName = themeOptions[themeIndex];
        const previewColors = getThemeColors(previewThemeName);

        return (
            <Box flexDirection="column" borderStyle="round" borderColor={previewColors.border} padding={1} width="100%" minHeight={32}>
                {/* Title */}
                <Box marginBottom={1}>
                    <Text color={previewColors.text} bold>
                        Choose your color scheme:
                    </Text>
                </Box>

                {/* 2 Column Main Body */}
                <Box flexDirection="row" width="100%" flexGrow={1}>
                    {/* Left Column: Theme List (No box border, clean list) */}
                    <Box flexDirection="column" width="30%" paddingRight={1}>
                        {themeOptions.map((tName, index) => {
                            const isSelected = themeIndex === index;
                            const isSaved = (systemSettings.theme || 'Dark') === tName;
                            const isSpecial = tName === 'Forest Sprite' || tName === 'Spookfest' || tName === 'Frostbyte';
                            return (
                                <Box key={tName} paddingX={0}>
                                    <Text color={isSelected ? previewColors.text : previewColors.textDim} bold={isSelected}>
                                        {isSelected ? '> ' : '  '}{tName}
                                        {isSpecial && <Text color={isSelected ? (previewColors.success || '#52b788') : 'green'} bold> ★</Text>}
                                        {isSaved ? <Text color={previewColors.primary || 'cyan'} italic> (saved)</Text> : ''}
                                    </Text>
                                </Box>
                            );
                        })}
                    </Box>

                    {/* Right Column: Dummy Terminal & Diff Viewer Box */}
                    <Box flexDirection="column" flexGrow={1} borderStyle="round" borderColor={previewColors.borderMuted} paddingX={2} paddingY={1} backgroundColor={previewColors.cardBg}>
                        {/* User Prompt */}
                        <Box marginBottom={1}>
                            <Text color={previewColors.secondary || 'cyan'} bold>{'> '}you: </Text>
                            <Text color={previewColors.text}>add a greeting function</Text>
                        </Box>

                        {/* Heading */}
                        <Box marginBottom={1}>
                            <Text color={previewColors.success || 'green'}>  Here's the change:</Text>
                        </Box>

                        {/* Diff Lines */}
                        <Box flexDirection="column" marginLeft={2} marginBottom={1}>
                            <Text>
                                <Text color={previewColors.textDim}>3 </Text>
                                {renderHighlightedLine('  import "fmt"', '.go', undefined)}
                            </Text>
                            <Text color={previewColors.textDim}>4</Text>
                            <Box backgroundColor={previewColors.diffRemovalBg}>
                                <Text>
                                    <Text color={previewColors.diffRemovalNum || previewColors.diffRemovalText}>5 </Text>
                                    <Text color={previewColors.diffRemovalPrefix || previewColors.diffRemovalText}>- </Text>
                                    {renderHighlightedLine('func ', '.go', undefined)}
                                    {renderHighlightedLine('main()', '.go', undefined, previewColors.diffRemovalHighlightBg)}
                                    {renderHighlightedLine(' {', '.go', undefined)}
                                </Text>
                            </Box>
                            <Box backgroundColor={previewColors.diffAdditionBg}>
                                <Text>
                                    <Text color={previewColors.diffAdditionNum || previewColors.diffAdditionText}>5 </Text>
                                    <Text color={previewColors.diffAdditionPrefix || previewColors.diffAdditionText}>+ </Text>
                                    {renderHighlightedLine('func ', '.go', undefined)}
                                    {renderHighlightedLine('greet(name string)', '.go', undefined, previewColors.diffAdditionHighlightBg)}
                                    {renderHighlightedLine(' {', '.go', undefined)}
                                </Text>
                            </Box>
                            <Box backgroundColor={previewColors.diffAdditionBg}>
                                <Text>
                                    <Text color={previewColors.diffAdditionNum || previewColors.diffAdditionText}>6 </Text>
                                    <Text color={previewColors.diffAdditionPrefix || previewColors.diffAdditionText}>+ </Text>
                                    <Text>    </Text>
                                    {renderHighlightedLine('fmt.Printf("Hello, %s!\\n", name)', '.go', undefined, previewColors.diffAdditionHighlightBg)}
                                </Text>
                            </Box>
                            <Text>7   &#125;</Text>
                        </Box>

                        {/* Thought Process */}
                        <Box flexDirection="column" marginTop={1} marginBottom={1}>
                            <Text color={previewColors.textDim}>▾ Thought Process</Text>
                            <Text color={previewColors.textMuted}>  I need to add a greeting function. I'll use fmt.Printf.</Text>
                        </Box>

                        {/* UI Indicators */}
                        <Box flexDirection="column">
                            <Text><Text color={previewColors.warning || 'yellow'}>⚙ tool: </Text><Text color={previewColors.text}>write_file main.go</Text></Text>
                            <Text><Text color={previewColors.accent || 'magenta'}>⦿ task: </Text><Text color={previewColors.text}>Implementing greeting</Text></Text>
                            <Text><Text color={previewColors.danger || 'red'}>X error: </Text><Text color={previewColors.text}>compilation failed</Text></Text>
                            <Text><Text color={previewColors.warning || 'yellow'}>⚠ warning: </Text><Text color={previewColors.text}>deprecation warning</Text></Text>
                            <Text><Text color={previewColors.info || 'blue'}>→ link: </Text><Text color={previewColors.info || 'blue'} underline>file:///path/to/main.go</Text></Text>
                            <Text><Text color={previewColors.accent || 'magenta'}>★ accent: </Text><Text color={previewColors.text}>highlighted text</Text></Text>
                            <Text color={previewColors.textDim}>· dim: press Enter to continue</Text>
                        </Box>
                    </Box>
                </Box>

                {/* Footer Navigation */}
                <Box paddingX={1} marginTop={1} flexDirection="row" justifyContent="space-between">
                    <Text color={colors.textMuted} italic>
                        ▲▼ Navigate • ENTER to Select • ESC to Cancel
                    </Text>
                    <Text color={colors.textMuted}>
                        Previewing: {themeOptions[themeIndex]}{themeOptions[themeIndex] === 'Forest Sprite' ? ' ★' : ''}
                    </Text>
                </Box>
            </Box>
        );
    }

    return (
        <Box flexDirection="column" borderStyle="round" borderColor={colors.border} padding={0} width="100%" minHeight={26}>
            {/* Title Bar */}
            <Box paddingX={1} paddingY={0} marginBottom={0} borderStyle="single" borderColor={colors.borderMuted} width="100%">
                <Text color={colors.text} bold>SYSTEM CONFIGURATION</Text>
            </Box>

            {/* Main Area: 2 Columns */}
            <Box flexDirection="row" width="100%" minHeight={20}>
                {/* Left Column: Categories */}
                <Box flexDirection="column" width="30%" maxWidth={40} borderStyle="round" borderColor={activeColumn === 'categories' ? colors.border : colors.borderMuted} padding={1} paddingY={0}>
                    <Box marginBottom={1}>
                        <Text color={activeColumn === 'categories' ? colors.text : colors.textDim} bold underline>
                            CATEGORIES
                        </Text>
                    </Box>
                    {CATEGORIES.map((cat, index) => {
                        const isSelected = selectedCategoryIndex === index;
                        const isExit = cat.id === 'exit';
                        return (
                            <Box
                                key={cat.id}
                                marginTop={isExit ? 9 : 0}
                                backgroundColor={isSelected ? (activeColumn === 'categories' ? colors.highlightBg : colors.cardBg) : undefined}
                                paddingX={1}
                            >
                                <Text
                                    color={isSelected ? (activeColumn === 'categories' ? colors.text : colors.textDim) : colors.textDim}
                                    bold={isSelected}
                                >
                                    {isSelected ? '❯ ' : '  '}{cat.label}
                                </Text>
                            </Box>
                        );
                    })}
                </Box>

                {/* Right Column: Settings */}
                <Box flexDirection="column" flexGrow={1} borderStyle="round" borderColor={activeColumn === 'items' ? colors.border : colors.borderMuted} paddingX={1} marginLeft={1} paddingY={0}>
                    <Box marginBottom={1} flexDirection="row" justifyContent="space-between" alignItems="center">
                        <Text color={activeColumn === 'items' ? colors.text : colors.textDim} bold underline>
                            {CATEGORIES[selectedCategoryIndex].label.toUpperCase().includes('EXIT') ? 'Runtime Information' : `${CATEGORIES[selectedCategoryIndex].label} Settings`}
                        </Text>
                        {currentCatId === 'security' && (
                            <Box flexDirection="row">
                                <Box
                                    paddingX={1}
                                    backgroundColor={securityTab === 'Sandbox' ? (activeColumn === 'items' ? colors.highlightBg : colors.cardBg) : undefined}
                                >
                                    <Text
                                        bold={securityTab === 'Sandbox'}
                                        color={securityTab === 'Sandbox' ? colors.primary || 'cyan' : colors.textDim}
                                    >
                                        [ Sandbox ]
                                    </Text>
                                </Box>
                                <Box
                                    paddingX={1}
                                    backgroundColor={securityTab === 'Other' ? (activeColumn === 'items' ? colors.highlightBg : colors.cardBg) : undefined}
                                >
                                    <Text
                                        bold={securityTab === 'Other'}
                                        color={securityTab === 'Other' ? colors.primary || 'cyan' : colors.textDim}
                                    >
                                        [ Others ]
                                    </Text>
                                </Box>
                            </Box>
                        )}
                    </Box>

                    {currentItems.length > 0 ? (
                        (() => {
                            let lastSection = null;
                            const elements = [];

                            const getListItems = (val) => (val || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
                            const approveList = getListItems(systemSettings.autoApproveCommands);
                            const disallowList = getListItems(systemSettings.autoDisallowCommands);
                            const askList = getListItems(systemSettings.alwaysAskCommands);
                            const allLists = [...approveList, ...disallowList, ...askList];
                            const uniqueLists = new Set(allLists);
                            const hasConflict = currentCatId === 'security' && allLists.length !== uniqueLists.size;

                            currentItems.forEach((item, index) => {
                                const isSelected = activeColumn === 'items' && selectedItemIndex === index;
                                // Calculate padding to align statuses perfectly
                                const labelLength = item.label.length;
                                const dotsCount = Math.max(2, 38 - labelLength);
                                const dots = '.'.repeat(dotsCount);

                                const getStatusColor = (item) => {
                                    if (currentCatId === 'security') {
                                        if ((item.value === 'autoExec' || item.value === 'externalAccess') && item.status === 'ON') {
                                            return colors.statusOn;
                                        }
                                        return colors.statusOff;
                                    }
                                    if (item.status?.startsWith('✓')) return colors.statusOn;
                                    if (item.status?.startsWith('⚠')) return colors.statusOff;
                                    return item.status === 'ON' ? colors.statusOn : (item.status === 'OFF' ? colors.statusOff : colors.text);
                                };

                                // Render section header if it changed (skip for security since tabs denote section)
                                if (item.section && item.section !== lastSection && currentCatId !== 'security') {
                                    lastSection = item.section;
                                    elements.push(
                                        <Box key={`sec-hdr-${item.section}`} marginTop={elements.length > 0 ? 1 : 0} marginBottom={0} paddingX={1}>
                                            <Text color={colors.textMuted} bold underline>{item.section.toUpperCase()}</Text>
                                        </Box>
                                    );
                                }

                                const isEditingThis = isSelected && editingItem &&
                                    ((editingItem === 'alwaysAskCommands' && item.value === 'alwaysAsk') ||
                                        (editingItem === 'alwaysAskFiles' && item.value === 'alwaysAskFiles') ||
                                        (editingItem === 'autoApproveCommands' && item.value === 'autoApprove') ||
                                        (editingItem === 'autoDisallowCommands' && item.value === 'autoDisallow') ||
                                        (editingItem === 'customOpenAIBaseUrl' && item.value === 'customOpenAIBaseUrl') ||
                                        (editingItem === 'customOpenAIKey' && item.value === 'customOpenAIKey') ||
                                        (editingItem === 'profileNickname' && item.value === 'profileNickname') ||
                                        (editingItem === 'profileInstructions' && item.value === 'profileInstructions'));
                                const isCommandListItem = item.value === 'alwaysAsk' || item.value === 'alwaysAskFiles' || item.value === 'autoApprove' || item.value === 'autoDisallow' || item.value === 'profileInstructions';
                                const isParserDownload = item.value === 'parserDownload';

                                elements.push(
                                    <Box key={item.value} flexDirection="column">
                                        <Box backgroundColor={isSelected && !isEditingThis ? colors.highlightBg : undefined} paddingX={2}>
                                            <Text
                                                color={isSelected ? colors.text : colors.textDim}
                                                bold={isSelected}
                                            >
                                                {isSelected ? '❯ ' : '  '}{item.label}
                                            </Text>
                                            {!isCommandListItem && !isParserDownload && (
                                                <>
                                                    <Text color={colors.textMuted}>{dots}</Text>
                                                    <Text color={getStatusColor(item)} bold>
                                                        {item.value === 'aiProvider' ? item.status : `[ ${item.status} ]`}
                                                    </Text>
                                                </>
                                            )}
                                        </Box>
                                        {isCommandListItem && !isEditingThis && item.status !== 'None' && (
                                            <Box paddingX={4} marginBottom={1}>
                                                <Text color={colors.textMuted}>↳ {item.status}</Text>
                                            </Box>
                                        )}
                                        {isEditingThis && (
                                            <Box flexDirection="column" marginLeft={4} marginBottom={1}>
                                                <Box paddingX={1} borderStyle="single" borderColor={colors.borderMuted} flexDirection="row">
                                                    <Text color={colors.textMuted} bold>{'> '} </Text>
                                                    <TextInput
                                                        value={editValue}
                                                        onChange={(val) => {
                                                            const max = editingItem === 'profileNickname' ? 20 : (editingItem === 'profileInstructions' ? 250 : Infinity);
                                                            setEditValue(val.slice(0, max));
                                                        }}
                                                        onSubmit={async (val) => {
                                                            if (editingItem === 'customOpenAIBaseUrl') {
                                                                 const cleanUrl = val.trim().replace(/\/+$/, '');
                                                                 const newSysSettings = { ...systemSettings, customOpenAIBaseUrl: cleanUrl };
                                                                 setSystemSettings(newSysSettings);
                                                                 saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                                                            } else if (editingItem === 'customOpenAIKey') {
                                                                 const trimmedKey = val.trim();
                                                                 const { replaceActiveProviderKey } = await import('../utils/secrets.js');
                                                                 const result = await replaceActiveProviderKey('c_openai', trimmedKey);
                                                                 if (trimmedKey && (!result || result.ok !== false)) {
                                                                     setActiveProviderKeys(prev => ({ ...prev, c_openai: true }));
                                                                     if (aiProvider === 'c_openai') {
                                                                         if (setApiKey) setApiKey(trimmedKey);
                                                                         if (initAI) initAI(trimmedKey, { aiProvider: 'c_openai' });
                                                                     }
                                                                 }
                                                            } else if (editingItem === 'profileNickname') {
                                                                 const newNick = val.trim().slice(0, 20);
                                                                 const newProfile = { ...(profileData || {}), nickname: newNick };
                                                                 if (setProfileData) setProfileData(newProfile);
                                                                 saveSettings({ profileData: newProfile, systemSettings, apiTier, quotas });
                                                            } else if (editingItem === 'profileInstructions') {
                                                                 const newInstr = val.trim().slice(0, 250);
                                                                 const newProfile = { ...(profileData || {}), instructions: newInstr };
                                                                 if (setProfileData) setProfileData(newProfile);
                                                                 saveSettings({ profileData: newProfile, systemSettings, apiTier, quotas });
                                                            } else {
                                                                 const newSysSettings = { ...systemSettings, [editingItem]: val.trim(), sandboxPreset: 'Custom' };
                                                                 setSystemSettings(newSysSettings);
                                                                 saveSettings({ systemSettings: newSysSettings, apiTier, quotas });
                                                            }
                                                            setEditingItem(null);
                                                        }}
                                                    />
                                                </Box>
                                                <Text color={colors.textMuted} italic>  {
                                                    editingItem === 'customOpenAIBaseUrl'
                                                        ? 'Enter Base URL (.../v1) • Press Enter to save, Esc to cancel'
                                                        : (editingItem === 'customOpenAIKey'
                                                            ? 'Enter API Key • Press Enter to save, Esc to cancel'
                                                            : (editingItem === 'profileNickname'
                                                                ? `Enter Nickname (${editValue.length}/20) • Press Enter to save, Esc to cancel`
                                                                : (editingItem === 'profileInstructions'
                                                                    ? `Enter Custom Instructions (${editValue.length}/250) • Press Enter to save, Esc to cancel`
                                                                    : 'Comma separated • Press Enter to save, Esc to cancel')))
                                                }</Text>
                                            </Box>
                                        )}
                                    </Box>
                                );
                            });

                            if (hasConflict) {
                                elements.push(
                                    <Box key="conflict-warning" marginTop={1} paddingX={1}>
                                        <Text color={colors.text} italic>
                                            * Conflicting commands will be ignored and defaulted to highest priority
                                        </Text>
                                    </Box>
                                );
                            }

                            return elements;
                        })()
                    ) : (
                        <Box paddingX={1} flexDirection="column" width="100%">
                            {currentCatId === 'exit' ? (
                                <>
                                    {/* System Info Panel */}
                                    <Box flexDirection="column" marginBottom={1}>
                                            {/* OS */}
                                            <Box flexDirection="row">
                                                <Text color={colors.textDim}>OS{' '}</Text>
                                                <Text color={colors.textMuted}>{'..................... '}</Text>
                                                <Text color={colors.text}>{process.env.OS || process.platform || 'N/A'}</Text>
                                            </Box>

                                            {/* Computer Name */}
                                            <Box flexDirection="row">
                                                <Text color={colors.textDim}>Computer Name{' '}</Text>
                                                <Text color={colors.textMuted}>{'.......... '}</Text>
                                                <Text color={colors.text}>{process.env.COMPUTERNAME || process.env.HOSTNAME || 'N/A'}</Text>
                                            </Box>

                                            {/* Processor Count */}
                                            <Box flexDirection="row">
                                                <Text color={colors.textDim}>Processor Count{' '}</Text>
                                                <Text color={colors.textMuted}>{'........ '}</Text>
                                                <Text color={colors.text}>{process.env.NUMBER_OF_PROCESSORS || 'N/A'}</Text>
                                            </Box>

                                            {/* Node.js Version */}
                                            <Box flexDirection="row">
                                                <Text color={colors.textDim}>Node.js Version{' '}</Text>
                                                <Text color={colors.textMuted}>{'........ '}</Text>
                                                <Text color={colors.text}>v{process.versions.node}</Text>
                                            </Box>

                                            {/* V8 Version */}
                                            <Box flexDirection="row">
                                                <Text color={colors.textDim}>V8 Version{' '}</Text>
                                                <Text color={colors.textMuted}>{'...... ...... '}</Text>
                                                <Text color={colors.text}>v{process.versions.v8}</Text>
                                            </Box>

                                            {/* Data Directory */}
                                            <Box flexDirection="row">
                                                <Text color={colors.textDim}>Data Directory{' '}</Text>
                                                <Text color={colors.textMuted}>{'......... '}</Text>
                                                {FLUXFLOW_DIR === DATA_DIR ? '' : <Text color={colors.text}>{FLUXFLOW_DIR.replaceAll(os.homedir(), '~').replaceAll('\\\\', '/').replaceAll('\\', '/')}, </Text>}
                                                <Text color={colors.text}>{DATA_DIR.replaceAll(os.homedir(), '~').replaceAll('\\\\', '/').replaceAll('\\', '/')}</Text>
                                            </Box>

                                            {/* Viewport */}
                                            <Box flexDirection="row">
                                                <Text color={colors.textDim}>Viewport{' '}</Text>
                                                <Text color={colors.textMuted}>{'............... '}</Text>
                                                <Text color={colors.text}>{process.stdout.rows || '?'} rows × {process.stdout.columns || '?'} cols {process.stdout.columns < 90 ? '(too small width)' : ''}</Text>
                                            </Box>

                                            {/* Memory Load */}
                                            <Box flexDirection="row" marginBottom={0}>
                                                <Text color={colors.textDim}>Memory Load{' '}</Text>
                                                <Text color={colors.textMuted}>{'............ '}</Text>
                                                <Text color={colors.text}>{currentMemory}/{maxMemory} {memoryUnit}</Text>
                                            </Box>
                                    </Box>

                                    {/* PTY Status */}
                                    <Box key="pty-notice" paddingX={0} marginTop={0}>
                                        <Text color={isPtyAvailable ? colors.statusOn : colors.warning}>
                                            {isPtyAvailable ? '✓ Advance Interactive Terminal Supported' : '⚠ Interactive Terminal is Limited'}
                                        </Text>
                                    </Box>
                                </>
                            ) : (
                                <Text color={colors.textMuted} italic>
                                    {CATEGORIES[selectedCategoryIndex].desc}
                                </Text>
                            )}
                        </Box>
                    )}
                </Box>
            </Box>

            {/* Navigation Guide Footer */}
            <Box paddingX={1} marginTop={0} flexDirection="row" justifyContent="space-between">
                <Text color={colors.textMuted} italic>
                    {activeColumn === 'categories'
                        ? '▲▼ Select Category • Enter/► to configure'
                        : (currentCatId === 'security'
                            ? '▲▼ Select Option • TAB/◄► Switch Tab • Enter to Edit/Toggle • ESC to go back'
                            : '▲▼ Select Option • Enter to Toggle • ◄/ESC to go back')}
                </Text>
                {activeColumn === 'categories' && (
                    <Text color={colors.textMuted}>
                        {CATEGORIES[selectedCategoryIndex].desc}
                    </Text>
                )}
            </Box>
        </Box>
    );
}
