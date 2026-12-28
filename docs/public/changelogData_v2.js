export const changelogData_v2 = {
    "2.16.9": {
        "note": "JULY 2.",
        "added": [
            "Added support for `NVIDIA NEMOTRON 3 Ultra 550B` in NVIDIA API."
        ],
        "changed": [
            "Increased Context Window by ~2% across all models & providers (OpenRouter EXTERIMENTAL)."
        ],
        "fixes": []
    },
    "2.16.7": {
        "note": "JULY 2. Bug Fixes.",
        "added": [
            "Added support for PowerShell 7.6 in Windows with fallback to PowerShell 5.1.",
            "Added support for `QWEN 3.5 397B` in NVIDIA API."
        ],
        "changed": [
            "Better Tuning."
        ],
        "fixes": [
            "Fixed app crash on terminal execution.",
            "Fix few UI and chat persistance issues."
        ]
    },
    "2.16.0": {
        "note": "JULY 1.",
        "added": [
            "Code Highlighting for easier reading."
        ],
        "changed": [],
        "fixes": [
            "Defeated `Memory Leak v2: Final Boss Edition` (hopefully for good)."
        ]
    },
    "2.15.0": {
        "note": "JUNE 30. Budgeting Overhaul.",
        "added": [
            "New command `/budgets reset` to reset existing budgets."
        ],
        "changed": [
            "Budgeting flow removed from `/settings`.",
            "Changed how budgets are set. Now set a 'Global Budget' to limit overall usage, OR set 'Provider Specific' budgets to limit each provider usage.",
            "All previously set budgets will be auto-migrated to 'Global Budgets' by default.\n\n**NOTE:**\n*Budgets are calculated as `\"Token Usage per Provider/Overall\"`. Using premium models on same provider & same limit will cost more \"per token\" than same token limit with cheaper models.*\n***FluxFlow ONLY tracks \"Token Usage\" NOT \"API Costs\".***"
        ],
        "fixes": []
    },
    "2.14.2": {
        "note": "JUNE 29.",
        "added": [],
        "changed": [
            "Improved & Stable reasoning configs across models/providers."
        ],
        "fixes": []
    },
    "2.14.0": {
        "note": "JUNE 29.",
        "added": [
            "Added Memory stats in status bar.",
            "Added GPT-OSS 20b & GPT-OSS 120B in NVIDIA API.",
            "Added `--allocation {MEMORY_IN_MB}` startup command to run the app with specific memory requirements."
        ],
        "changed": [
            "Improved dynamic Memory Allocation.",
            "Improved DIFF viewer in terminal UI.",
            "Improved Keyboard navigation support.",
            "New & Improved typing experience with Bracketed Pastes, Auto Collapsing etc.",
            "Improved Terminal rendering.",
            "Improved sub string keyword search for agent side tools.",
            "Improved Model descriptions.",
            "Improved Multimodal Support for NVIDIA API."
        ],
        "fixes": [
            "Resolved a bug where the rendering might glitch out on long chats.",
            "Better tool stability with Kimi models.",
            "Fixed critical memory leaks (~200MB/s 💀)."
        ]
    },
    "2.13.0": {
        "note": "JUNE 26. Performance Improvements.",
        "added": [
            "New rendering engine with massive performance improvement and all time low rendering overhead giving upto 99% more smoothness and lower resource usage than prior versions."
        ],
        "changed": [
            "UI Component redesigns to support this new renderer efficiently without broken layout."
        ],
        "fixes": [
            "Resolved a bug where the screen jumps to start on middle scroll re-renders (from v1.0.0 btw)."
        ]
    },
    "2.12.3": {
        "note": "JUNE 25. Upgrades to Playground.",
        "added": [
            "Added new command `/move` to copy playground codebase to original working directory under `playground-export/` (`/move` is only valid in playground mode)."
        ],
        "changed": [],
        "fixes": [
            "Patched auto-CWD restore on `/clear`.",
            "Stability & Efficiency patches to IDE Companion Extention. Update to v1.4.2 recomended. Download here, [VS Code](https://marketplace.visualstudio.com/items?itemName=fluxflow-cli.fluxflow-cli-companion), [VSIX](https://github.com/KushalRoyChowdhury/fluxflow-cli/releases/tag/1.4)"
        ]
    },
    "2.12.0": {
        "note": "JUNE 24. Playground Mode.",
        "added": [
            "**Playground Mode:** Launch FluxFlow with `fluxflow --playground` to enter a persistent, isolated session. Chat ID is fixed to `flow-playground`, CWD is pinned to `FluxFlow/playground`, and history is automatically restored on every launch.",
            "Playground session is silently wiped on session end & Memory features are not available.",
            "`/clear` inside playground exits the mode and starts a fresh normal session."
        ],
        "changed": [],
        "fixes": []
    },
    "2.11.5": {
        "note": "JUNE 23. Bug Fixes!",
        "added": [],
        "changed": [
            "Tuned parameters for more stable tool calling."
        ],
        "fixes": [
            "Fixed a bug where `/memory` command could occationally crash the app.",
            "Improved readability for dense memories.",
            "Resoleved a bug with array parsing inside tool calls."
        ]
    },
    "2.11.1": {
        "note": "JUNE 22. Happy Coding!",
        "added": [
            "Added \"Budgets\" on Non-Billing API Keys, cuz numbers goo BRRR",
            "Added new command `/budgets` to set and view limits easily than checking from settings."
        ],
        "changed": [
            "Changed \"API Tier\" term to \"Budgets\" to reflect practical meaning of the feature."
        ],
        "fixes": []
    },
    "2.11.0": {
        "note": "JUNE 22",
        "added": [
            "New & Improved budgeting for Billing API Keys with Daily/Monthly token limits & visual usage trackers. Set /settings → Others → Budgets → Custom Budgets (Only token count limits, not per model/cost, Premium models cost more per token than lighter models, but token is token... Absolute cost handling is your duty, I'll handle token counts... \"efficiently\".. probably... maybe... 😜).",
            "Better Error Messages in UI for API failures."
        ],
        "changed": [
            "Improved network sandboxing for integrated terminal in linux/macos with kernel level isolation.",
            "Reduce false positives for other command executes when terminal network access is off.",
            "Improved IDE connection stability.",
            "Better 'Recent Manual Edits' context for Agent from IDE (requires IDE Companion v1.4.0+).",
            "Deprecated Image Generation for all previous versions.",
            "Updated IDE Companion to v1.4.0. Download for [VS Code](https://marketplace.visualstudio.com/items?itemName=fluxflow-cli.fluxflow-cli-companion), with [VSIX](https://github.com/KushalRoyChowdhury/fluxflow-cli/releases/tag/1.4)"
        ],
        "fixes": [
            "UI Refinement & Stability Improvements.",
            "More consistent UI theme.",
            "Better detection of Workspace Code errors (requires IDE Companion v1.2.1+)."
        ]
    },
    "2.10.0": {
        "note": "JUNE 20. Inquiry support /btw command.",
        "added": [
            "Added /btw command to ask agent questions while working without interrupting."
        ],
        "changed": [
            "Improved & more contexual sandboxing."
        ],
        "fixes": [
            "Fixed scoped npm packages (like @types/inquirer) being parsed as Windows filesystem paths in Terminal Execution."
        ]
    },
    "2.9.0": {
        "note": "JUNE 19.  Flux Flow CLI.",
        "added": [
            "Auto file read when tagged with `@file` to save re-read input tokens & extra reasoning tokens about tagged file reads."
        ],
        "changed": [],
        "fixes": []
    },
    "2.8.9": {
        "note": "JUNE 19.  Flux Flow CLI.",
        "added": [
            "Added auto set keybinds for IDEs if SHIFT+ENTER is not binded for new line."
        ],
        "changed": [],
        "fixes": []
    },
    "2.8.6": {
        "note": "JUNE 18. Improved Reasoning.",
        "added": [
            "Added Realtime error auto-steering if Agent write broken syntax (IDE Companion REQUIRED)."
        ],
        "changed": [
            "Huge improvement in Google Gemma-4 xHigh reasoning (may consume 30% more tokens & significantly longer reasoning times in xHigh)."
        ],
        "fixes": [
            "Standard Bug fixes and Stability improvements."
        ]
    },
    "2.8.0": {
        "note": "JUNE 18. Improved Telemetry & Stability.",
        "added": [
            "Updated Telemetry to add monthly (last 30d) usage.",
            "Added a new Model Breakdown telemetry to track each model usage."
        ],
        "changed": [],
        "fixes": [
            "Improved stability during LOOONG file writes.",
            "Improved usage of Task List tool."
        ]
    },
    "2.7.2": {
        "note": "JUNE 17. Critical Stability Patches.",
        "added": [],
        "changed": [
            "Improved Documentation Page."
        ],
        "fixes": [
            "Critical Bug fixes on Protocol v3 ensuring long term stability and least errors."
        ]
    },
    "2.7.1": {
        "note": "",
        "added": [
            "Added new tool for agent to stay consistent with planning across long multistep tasks.",
            "New command to view documentation `/docs`."
        ],
        "changed": [
            "Moved PDF/DOCx Generation tool to Flow Mode exclusive only."
        ],
        "fixes": []
    },
    "2.7.0": {
        "note": "System Protocol Upgrade.",
        "added": [],
        "changed": [
            "**FluxFlow Protocol v3:** Improved Tool Protocol to be more deterministic & resilient to edge cases.",
            "*this new protocol may consume ~10% more tokens for same context."
        ],
        "fixes": [
            "Bug Fixes & Improved Stability."
        ]
    },
    "2.6.4": {
        "note": "",
        "added": [
            "Added a counter in `/stats` to show active context loaded in model."
        ],
        "changed": [],
        "fixes": [
            "Bug Fixes."
        ]
    },
    "2.6.0": {
        "note": "Pro Edition Refresh & Stability",
        "added": [
            "Model support for NVIDIA Integration: Minimax M3, Diffusion Gemma (1000+ TPS performance, text → text model)."
        ],
        "changed": [
            "Full UI Overhaul: New professional monochrome aesthetic with improved readability.",
            "Modernized Logo: Dynamic header with real-time provider/version tracking and bold ASCII art.",
            "Persistent Token Metrics: Redesigned token calculation and segment-based tracking."
        ],
        "fixes": [
            "Global Error Mitigation: Hardened agent loop and file operation safety."
        ]
    },
    "2.5.0": {
        "note": "v2.5.1",
        "added": [
            "Added /compress command to let users manually compress chat history when needed instead of waiting for context limit."
        ],
        "changed": [
            "Added model support for NVIDIA integration: Gemma 4 31B, Mistral 3.5.",
            "Added model support for Gemini: Gemini 2.5 Pro, Gemini 2.5 Flash Lite.",
            "Removed [EXPRERIMENTAL] tag for NVIDIA.",
            "Updated GenAI SDK."
        ],
        "fixes": [
            "Resolved a bug where multi turn tool use could affect caching.",
            "Resolved thinking instability issues with NVIDIA API",
            "Improved memory stability with NVIDIA integration & Google.",
        ]
    },
    "2.4.0": {
        "note": "EXPERIMENTAL support for NVIDIA API.",
        "added": [
            "Added support for NVIDIA API with limited models to harness the free unlimited AI.",
            "Stable-ish models: Kimi 2.6 Reasoning, Stepfun 3.7 Flash, GLM 5.1.",
            "Known issues with NVIDIA API integration: Some models might show unstable reasoning regardless of /thinking config. Permanent memory features might be unstable. Caching might not work depending on routing."
        ],
        "changed": [],
        "fixes": []
    },
    "2.3.0": {
        "note": "High-Fidelity Code Mapping",
        "added": [
            "**FileMap Tool:** Introduced a powerful AST based mapping engine that provides structural skeletons of code files (Classes, Functions, Imports) without reading the entire content (95% token efficient than reading full files).",
            "**Language Parser Manager:** New interactive UI in Settings › Other to download/delete language parsers (JS, TS, Python, C++, Java, HTML)."
        ],
        "changed": [
            "Upgraded structural analysis core for improved context efficiency."
        ],
        "fixes": []
    },
    "2.2.10": {
        "note": "Efficiency Improvements & Image Generation Deprecated",
        "added": [],
        "changed": [
            "Image Generation Deprecated. Image Gen in v1.11.0 - v2.2.9 will continue working until 2026-06-22."
        ],
        "fixes": [
            "Fixed terminal output bugs.",
            "Improve context efficiency for terminal outputs."
        ]
    },
    "2.2.8": {
        "note": "",
        "added": [
            "**Quick Patch Acceptance:** Added option to directly accept or reject the changes proposed by the agent in IDE.",
            "Added quick CLI argument for guide, --help (shows available arguments)"
        ],
        "changed": [
            "Improved IDE Connection Stability.",
            "Updated Documentation for recent changes."
        ],
        "fixes": [
            "UI Refinements."
        ]
    },
    "2.1.0": {
        "note": "Native IDE Depth Integration.",
        "added": [
            "**Surgical Diagnostic Sync:** Introduced background scanning for workspace errors. A 'Magic Wand' icon now appears in the IDE for instant AI fixes when code breaks.",
            "**Live Status Heartbeat:** The VS Code Status Bar now acts as a real-time telemetry feed, showing exactly what the agent is doing (*Thinking*, *Patching*, *Reading*, etc.).",
            "**Clickable Terminal Links:** All file paths and line numbers printed in the terminal are now live links that jump straight to your code.",
            "**Indentation Intelligence:** Upgraded the patching engine to handle proportional Tab/Space conversion and automatic style detection for minimal tool errors.",
            "**Right-Click UI Overhaul:** Consolidated all actions into a clean 'FluxFlow ›' sub-menu available in the Editor, Explorer, and Tab contexts."
        ],
        "changed": [
            "Enhanced terminal focus logic in IDE.",
        ],
        "fixes": [
            "Resilved a bug where Agent would cut response pre-maturely."
        ]
    },
    "2.0.0": {
        "note": "🚀 [MAJOR] IDE Integration.",
        "added": [
            "**High-Fidelity IDE Connectivity:** Launched the `FluxFlow-CLI Companion` extension for VS Code and forks (Cursor, Antigravity, etc.).",
            "**Live Context Awareness:** The agent now tracks your active file, cursor position, and opened tabs in real-time.",
            "**Selection-Driven Reasoning:** Select code in your editor and ask the agent about it, it sees exactly what you see.",
            "**Native Edit Highlights:** AI code changes now appear as diff view directly inside your editor.",
            "**Command Palette Integration:** Launch Flux-Flow directly from the IDE using the `FluxFlow: Run` command."
        ],
        "changed": [
            "Renamed 'Auto Execute' to 'YOLO Mode'.",
            "Changed CLI startup argument for `--auto-exec` to `--yolo`."
        ],
        "fixes": []
    }
};
