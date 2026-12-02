export const stableVersions = ["999.999.999"]

export const changelogData = {
    "5.20.0": {
        "note": "DECEMBER 2",
        "added": [],
        "changed": [
            "Optimized the initial dependency download to reduce download by ~450MB on most devices."
        ],
        "fixes": []
    },
    "5.19.0": {
        "note": "DECEMBER 1",
        "added": [
            "Added a new slash command: `/alias`. Or use inline `alias $key=\"values\"` to save repeative text in short aliases. Supports nesting, eg. `alias $newKey=\"value $someKey\"`. Escape with `\\$`."
        ],
        "changed": [],
        "fixes": []
    },
    "5.18.1": {
        "note": "NOVEMBER 30",
        "added": [
            "Improved slash command suggestion accuracy **EVEN MORE**.."
        ],
        "changed": [
            "Improved colour palette for transparent themes."
        ],
        "fixes": [
            "Fixed a bug where subagent's selected model validation was failing at startup."
        ]
    },
    "5.17.0": {
        "note": "NOVEMBER 29",
        "added": [
            "Improved slash command's natural language suggestions accuracy."
        ],
        "changed": [],
        "fixes": []
    },
    "5.16.0": {
        "note": "NOVEMBER 29",
        "added": [
            "Added baseUrl targeting support in FLUXFLOW.md",
            "Added new & simplictic-advance XML syntax support in FLUXFLOW.md. Old syntax is still compatible but won't be updated for future improvements."
        ],
        "changed": [],
        "fixes": []
    },
    "5.15.0": {
        "note": "NOVEMBER 29",
        "added": [],
        "changed": [
            "Reworked on system protocol markers to be more \"efficient\". No breaking change but recomended to not continue on old chats *(chats created before `v5.15`)*."
        ],
        "fixes": []
    },
    "5.14.2": {
        "note": "NOVEMBER 28",
        "added": [
            "Added CLI command `--continue`/`-C` to pass the active headless mode context to interactive session under current workspace. It doesn't get written to disk unless new prompt is sent on that session.",
            "Added CLI command `--review`/`-R` to get a code review of the diff for any suggestions/issues. FluxFlow Companion updated to `v1.10.0` with support for Code Review toggle."
        ],
        "changed": [],
        "fixes": []
    },
    "5.13.0": {
        "note": "NOVEMBER 26",
        "added": [
            "Added sesion-workspace lock. Chats created in `projects/workspaceA` can no longer be used in `projects/workspaceB`. Use `/new` to start a new chat.",
            "Added `--commit`/`-c` for CLI inline commit message generation for staged changes. Printed to `stdout`.",
            "Added support for UNIX style command flag grouping.\nEg. `-cpn \"...\"` = `--commit --new --prompt \"...\"`. Read [FluxFlow Documentation App Commands](https://fluxflow-cli.onrender.com/app-commands) for more details. Or just ask the agent directly.",
            "Added `--clear`/`-c` in input box to clear any queued steering hints during agent operation."
        ],
        "changed": [
            "**BREAKING** *change due to immaculate vibe shift***:** **CLI v5.13+** uses `config.json` for app data from previous `settings.json`. Update FluxFlow Companion to **v1.9.6**.",
            "Slight improvement in parser *(Fidelity Engine v3.6)* for better stability with optional parameters.",
            "Changed slash command `/clear` to `/new` retaining same functionality.",
            "Improved commit message generator to optionally point out typos/logic fails in visible diff prepended before conventional commit message to take appropriate action before commiting."
        ],
        "fixes": [
            "Better session cleanup handling."
        ]
    },
    "5.12.0": {
        "note": "NOVEMBER 24. Winter Special",
        "added": [
            "Added new special theme: FrostByte."
        ],
        "changed": [],
        "fixes": []
    },
    "5.11.2": {
        "note": "NOVEMBER 23",
        "added": [],
        "changed": [
            "Improved skill loading to be model stoopidity proof."
        ],
        "fixes": []
    },
    "5.11.0": {
        "note": "NOVEMBER 22",
        "added": [
            "Added support to use all saved custom openai models as subagent regardless of active selected baseUrl."
        ],
        "changed": [
            "Updated Fluxflow Companion to v1.9.5."
        ],
        "fixes": []
    },
    "5.10.0": {
        "note": "NOVEMBER 22",
        "added": [],
        "changed": [
            "Improved agent web tools security.",
            "Updated chromium engine to `v158`."
        ],
        "fixes": [
            "Fixed UI glitch during initial dependency installation."
        ]
    },
    "5.9.0": {
        "note": "NOVEMBER 21",
        "added": [
            "Added support for 20 Slot API Keys in Custom OpenAI Endpoint mode.",
            "Added user control `security_policy.md` in `~/.fluxflow/` to manage your own base policy (prompt policy)."
        ],
        "changed": [
            "Improved agente's grep search tool for better dedupe and use lower tokens."
        ],
        "fixes": []
    },
    "5.8.0": {
        "note": "NOVEMBER 20",
        "added": [
            "Added \"Wildcard tooling\" support for subagents. Helps when a model can't reliably call tools.",
            "Added customizable parallel tool limit via `env.MAX_TOOL_LIMIT`."
        ],
        "changed": [
            "Improved agent's grep search tool accuracy."
        ],
        "fixes": [
            "Fixed issues when model use `(?i)` cuz tool is written is JS.",
            "Fixed a bug when model can't be saved in Custom Openai endpoint mode if same model-id already exist with another baseUrl."
        ]
    },
    "5.7.0": {
        "note": "NOVEMBER 15",
        "added": [
            "Added new provider: [Numes AI](https://numes.ai/dashboard)."
        ],
        "changed": [],
        "fixes": []
    },
    "5.6.3": {
        "note": "NOVEMBER 14",
        "added": [],
        "changed": [
            "Improved tool parser *(Fidelity Engine v3.5)* with better handling with realtime parsing during streaming."
        ],
        "fixes": [
            "Fixed some issues with path parsing causing failure opening files in editor.",
            "Fixed critical provider nonsense SSE stream parsing."
        ]
    },
    "5.6.0": {
        "note": "NOVEMBER 13",
        "added": [
            "Added new provider: [Coarena AI](https://coarena.ai/account/api)."
        ],
        "changed": [
            "Improved system prompt efficiency."
        ],
        "fixes": []
    },
    "5.5.0": {
        "note": "NOVEMBER 12",
        "added": [
            "Added auto-truncation support for SubAgents.",
            "Added `resume` support for SubAgents with retained context."
        ],
        "changed": [
            "Improved tool parser *(Fidelity Engine v3)* with intelligent contextual decision making for better reliability.",
            "Improved Agent grep performance."
        ],
        "fixes": []
    },
    "5.4.0": {
        "note": "NOVEMBER 10",
        "added": [],
        "changed": [
            "Extended 'Overwrite Protection' safety to file editing tools.",
            "Update FluxFlow Companion to v1.9.2."
        ],
        "fixes": []
    },
    "5.3.0": {
        "note": "NOVEMBER 9",
        "added": [],
        "changed": [
            "Updated Ollama integration to use latest documented cache parameters & resoning configs.",
            "Improved commit message generator (No Companion Extension update needed)."
        ],
        "fixes": []
    },
    "5.2.0": {
        "note": "NOVEMBER 8",
        "added": [
            "Added new command `/skill edit --(skillName) instructions` to edit any existing skills.`"
        ],
        "changed": [
            "Removed Poolside integration due to inference platform shutdown."
        ],
        "fixes": [
            "Improved agent path handling with `~`."
        ]
    },
    "5.1.0": {
        "note": "NOVEMBER 7",
        "added": [
            "Added new command `/skill create`. Usage: `/skill create --(global|project) \"what_the_skill_should_do\"` and agent will make a optimized skill."
        ],
        "changed": [
            "Improved Agent's folder reading tool."
        ],
        "fixes": []
    },
    "5.0.0": {
        "note": "NOVEMBER 7. **Nothing Massive**. `v4` went patch version too high *(4.50)*, so welcome to `v5`.",
        "added": [
            "Use VS Code source control commit box text as prompt hints or instructions *(Write your messy commit message, and FluxFlow will polish it, OR use `={...}` to give instruction for generation)*.",
            "Added support for Mistral4 models on NVIDIA API."
        ],
        "changed": [
            "Removed chat compression and the `/compress` command. Use `/truncate` & `Auto-Truncation` instead.",
            "Removed background user memory manager.",
            "Removed legacy memory system."
        ],
        "fixes": [
            "Fixed state management with System Tokens to reduce false triggers.",
            "Fixed real-time code change tracking accuracy."
        ]
    },
    "4.50.0": {
        "note": "NOVEMBER 5",
        "added": [
            "Added configurale model list based on saved models for commit msg generator."
        ],
        "changed": [],
        "fixes": [
            "Fixes few rare bugs."
        ]
    },
    "4.49.0": {
        "note": "NOVEMBER 4",
        "added": [
            "Added Overwrite Protection feature (`/settings` → `Security` → `Overwrite Protection`).",
            "Added Configurable loop limits (`/settings` → `Security` → `Others` → `Loop Limits`)."
        ],
        "changed": [
            "Removed support for `HIGH_CONTEXT` env flag."
        ],
        "fixes": [
            "Fixed security command validation."
        ]
    },
    "4.48.0": {
        "note": "NOVEMBER 3",
        "added": [],
        "changed": [
            "Improved context efficiency & accuracy for 'Recent Manual Changes' awarness. Update FluxFlow Companion to v1.8+."
        ],
        "fixes": []
    },
    "4.47.0": {
        "note": "NOVEMBER 2",
        "added": [
            "Added `@@ +M -N @@` style diff hunk headers."
        ],
        "changed": [],
        "fixes": [
            "Bug Fixes on tool parsing."
        ]
    },
    "4.46.0": {
        "note": "NOVEMBER 1",
        "added": [
            "Added new flag `--url` for `/key add` to save a custom url directly. *Only valid in Custom OpenAI Endpoint mode.*"
        ],
        "changed": [],
        "fixes": []
    },
    "4.45.0": {
        "note": "NOVEMBER 1",
        "added": [
            "Added new & advance API Key management system, with 10 key slot per provider:\n• 4 new subcommands under `/key`: `use`, `add`, `remove`, `clean`.\n• 4 new flag support: `--provider`, `--index`, `--temp`, `--all`, & `--unmask`.\n(Old keys are migrated automatically.) For more details **SEE** [here👋](https://fluxflow-cli.onrender.com/app-commands).",
            "Added support for Git Bash shell in Windows. Turn ON from `/settings` → `Miscellaneous` → `Prefer Bash`. Agent can still use native shell (aka `pwsh` or `cmd`) if it needs to."
        ],
        "changed": [],
        "fixes": []
    },
    "4.44.0": {
        "note": "OCTOBER 30",
        "added": [
            "Added better web tools validation and postinstall checks."
        ],
        "changed": [],
        "fixes": []
    },
    "4.43.0": {
        "note": "OCTOBER 30",
        "added": [
            "Added support for IDE Code comments (Needs FluxFlow Companion v1.7+).",
            "Added support for new Gemini API key type.",
            "Added new provider: xKiro."
        ],
        "changed": [
            "Improved security.",
            "Improved Computer Use accuracy on canvas based UIs."
        ],
        "fixes": []
    },
    "4.42.0": {
        "note": "OCTOBER 25",
        "added": [],
        "changed": [
            "Improved agent finish notification experience."
        ],
        "fixes": [
            "Fixed several bug with tool parsing *(THIS is 582nd version of the app, and I STILL have tool parsing bugs)*.",
            "Hopefully \"fixed\" animated typing engine bugs that didnt got fixed in `v4.41`."
        ]
    },
    "4.41.0": {
        "note": "OCTOBER 24",
        "added": [
            "Added notification popup when agent finishes its task. Turn on at `/settings → Others → Notifications`."
        ],
        "changed": [],
        "fixes": [
            "Bug fixes in animated typing engine."
        ]
    },
    "4.40.0": {
        "note": "OCTOBER 23",
        "added": [
            "Added configurable base personality in `/settings`."
        ],
        "changed": [
            "Removed `/profile` and moved the functionality to `/settings`."
        ],
        "fixes": []
    },
    "4.39.0": {
        "note": "OCTOBER 21",
        "added": [
            "Added smart inline code completions (Requrire FluxFlow Companion v1.6+)."
        ],
        "changed": [
            "Improved FluxFlow Companion connection startup to check CWD match with CLI.",
            "Increased FluxFlow Companion version to v1.6 adding code completions."
        ],
        "fixes": [
            "Fixed bugs causing tool results to trigger false positives when diff accepted via IDE in non-YOLO mode."
        ]
    },
    "4.38.0": {
        "note": "OCTOBER 19",
        "added": [],
        "changed": [],
        "fixes": [
            "Bug Fixes in IDE Companion."
        ]
    },
    "4.37.0": {
        "note": "OCTOBER 16",
        "added": [
            "Added file/path based read permissions, which will prompt user before reading sensitive/configured files. `/settings → Security → Always ask file/paths`."
        ],
        "changed": [],
        "fixes": []
    },
    "4.36.0": {
        "note": "OCTOBER 16",
        "added": [
            "Added new flag `--info/-i` in `/model model-id -i \"IN ‹number›, OUT ‹number›, CR ‹number›, CW ‹number›\"` to specify a model API cost on that provider (Yes, YOU have to fill the price by yourself ...Welcome to FluxFlow). To set a estimate cost budget/tracking.\n**Note:**\n• Cost estimation can be *SPECTACULARLY* wrong as its just ✨client side estimation✨ based on token prices YOU provide. For accuracy the your provider dashboard.\n• Parameters like: Service Tiers, Peak/Off-peak, Cache retention TTL, High Context, can ruin the estimation accuracy EVEN MORE if provider gets creative.\n• Consider it ✨Vibe Based✨ metric. Use provider dashboard if vibing has consequences."
        ],
        "changed": [],
        "fixes": []
    },
    "4.35.1": {
        "note": "OCTOBER 14.",
        "added": [],
        "changed": [
            "Small **breaking change** in FLUXFLOW.md. Use syntax `‹provider@model›` instead of `‹provider::model›`."
        ],
        "fixes": []
    },
    "4.35.0": {
        "note": "OCTOBER 14. Halloween Special.",
        "added": [
            "Added new special theme: Spookfest."
        ],
        "changed": [],
        "fixes": []
    },
    "4.34.0": {
        "note": "OCTOBER 12",
        "added": [
            "Added new \"Wait\" tool in Computer Use mode."
        ],
        "changed": [
            "UI Stability Improvments."
        ],
        "fixes": []
    },
    "4.33.0": {
        "note": "OCTOBER 11. Breaking Change for OpenRouter.",
        "added": [
            "Added in-app process management. Kill stale background processes or dev servers with `/kill`.",
            "Added provider routing, quantization routing, sorting [ttft, throughput, latency, pricing] for Infron."
        ],
        "changed": [
            "Improved Windows command accuracy.",
            "Eternal fight with turn context hirarchy.",
            "Improved Error messages for Agent.",
            "Changed model slug syntax for openrouter.\n- model-id:provider\n+ provider::model-id"
        ],
        "fixes": []
    },
    "4.32.0": {
        "note": "OCTOBER 8",
        "added": [],
        "changed": [
            "Improved boot times.",
            "Lower memory use."
        ],
        "fixes": []
    },
    "4.31.0": {
        "note": "OCTOBER 8",
        "added": [
            "Added custom date range selector in Analytics GUI."
        ],
        "changed": [
            "Improved Analytics GUI for better experience.",
            "Removed \"Export as JSON\" in Analytics GUI."
        ],
        "fixes": []
    },
    "4.30.0": {
        "note": "OCTOBER 7",
        "added": [
            "Added TTFT counter per request (GUI Analytics exclusive)."
        ],
        "changed": [],
        "fixes": []
    },
    "4.29.0": {
        "note": "OCTOBER 7",
        "added": [
            "Added support for service tiers in Infron."
        ],
        "changed": [],
        "fixes": []
    },
    "4.28.0": {
        "note": "OCTOBER 6",
        "added": [
            "Added native support for Custom OpenAI Compatible (chat completions) endpoints, (without ENV hacks like before).",
            "New & Advance Diff algorithm to reduce context bloat & improve accuracy."
        ],
        "changed": [],
        "fixes": [
            "Bug fix."
        ]
    },
    "4.27.0": {
        "note": "OCTOBER 6",
        "added": [
            "Added daily/monthly request count (api calls) per provider used."
        ],
        "changed": [],
        "fixes": []
    },
    "4.26.0": {
        "note": "OCTOBER 4",
        "added": [
            "Added new Provider: InfronAI."
        ],
        "changed": [],
        "fixes": [
            "Bug Fixes."
        ]
    },
    "4.25.0": {
        "note": "OCTOBER 3",
        "added": [
            "Next-Gen Visual UI Detection: Upgraded Computer Use with an intelligent neural vision engine that automatically recognizes icons, buttons, toggles, and UI controls with pinpoint precision.",
            "Precision Click Controls: Added flexible OCR correction toggling, allowing instant clicks on custom icons, switches, and graphical elements more accurately."
        ],
        "changed": [],
        "fixes": [
            "Cleaned up chat transcript formatting in `/export chat` for seamless session sharing and review."
        ]
    },
    "4.24.0": {
        "note": "SEPTEMBER 30",
        "added": [
            "New `FindFile` Tool for the agent: Quickly pinpoint and locate any file across the workspace by name with intelligent fuzzy matching.",
            "Service Tier Support: Added `:flex` and `:priority` routing options for Google models to optimize latency and wallet management."
        ],
        "changed": [
            "Redesigned Directory Tree: Ultra-compact, token-efficient workspace overview with automatic `.gitignore` awareness, single-path chain collapsing, and glob-style file summaries to save tokens that's always there in context.",
            "Unified Action Engine: Standardized tool execution into a unified action protocol across all providers for faster, more reliable performance.",
            "Streamlined Settings Menu: Polished configuration options and keyboard navigation for a cleaner, smoother experience.",
            "Enhanced VS Code Integration: Progress notifications now seamlessly integrate with your editor's native window status instead of notifications."
        ],
        "fixes": [
            "Optimized file discovery and workspace search performance with centralized project exclusions."
        ]
    },
    "4.23.5": {
        "note": "SEPTEMBER 29",
        "added": [
            "Nickname and custom instructions support in one-shot headless mode.",
            "Parallel model ID polling with auto-generated variant formats (dots to dashes/underscores) for NVIDIA API compatibility."
        ],
        "changed": [
            "Renamed environment variables: `9ROUTER_BASE_URL` to `NINEROUTER_URL` and `9ROUTER_API_KEY` to `NINEROUTER_KEY` across codebase and documentation.",
            "Deprecated `name` field in ProfileForm.",
            "Softened prompt phrasing by replacing 'Mandatorily' and 'Critical' with neutral guidance in tool and thinking prompts.",
            "Reworded tool protocol and subagent instructions for clarity and consistency.",
            "Updated commit message prompts to request bullet style and neutral conventional format.",
        ],
        "fixes": [
            "Headless Session history no longer wiped when not using Headless Context with commit generation."
        ]
    },
    "4.23.0": {
        "note": "SEPTEMBER 28",
        "added": [
            "Source Control (SCM) Commit Message Generator: Direct 1-click FluxFlow commit message generation from your IDE's Source Control tab.",
            "Session context supported. Give instruction to the AI via `-p` mode in terminal. 3-dot in Source Control → Enable Headless Context. Next Commit Message will have context of instruction given in `-p` for next 10 minutes.",
            "FluxFlow CLI Companion extension updated to v1.5.0.",
            "Dedicated headless commit summarization flag with automatic ANSI stripping and optimized prompt formatting for clean, conventional commit messages."
        ],
        "changed": [
            "Prompt Optimization."
        ],
        "fixes": []
    },
    "4.22.0": {
        "note": "SEPTEMBER 28",
        "added": [
            "Added `Disable Todo` setting to toggle the availability of the Todo/Goal tool. Defaulted to on, can be turned OFF to save tokens. (It doesn't affect modern models much)",
            "Piped inputs in `-p` headless mode will get ANSI stripped correct IF any exists.",
            "Added `--raw` flag in headless mode to disable default model intro text & print clean model response to stdout.",
            "Added a new slash command: `/wildercard-tooling`. And extended version of `/wildcard-tooling`. Useful for braindead models."
        ],
        "changed": [],
        "fixes": []
    },
    "4.21.2": {
        "note": "SEPTEMBER 27",
        "added": [
            "Added `--run` (alias `-r`) flag support for `fluxflow -p`. Allows executing shell commands directly (e.g. `fluxflow -r \"git diff\" -p \"summarize this\"`) and passes command output with labeled command context (`Stdin Context (‹command›):`) to the model. Standard OS pipe still supported, but model will only get raw stdout bytes, not the command/binary that generated it.\n--run uses `cmd` on Windows & `/bin/sh` on mac/linux."
        ],
        "changed": [],
        "fixes": []
    },
    "4.21.0": {
        "note": "SEPTEMBER 27",
        "added": [
            "Added stdin piping support for `fluxflow -p`. You can now pipe any command output directly into `--prompt` via `cat file.txt | fluxflow -p \"summarize this\"` or use `echo \"text\" | fluxflow -p -n` to send piped data without a prompt string. Piped context is clearly separated from the prompt question."
        ],
        "changed": [],
        "fixes": []
    },
    "4.20.0": {
        "note": "SEPTEMBER 26",
        "added": [
            "Added conversation context for `fluxflow -p ‹prompt›`. Context will be retained till 10m of inactivity or 69 turns. To start a clean turn without context, use `--new` (alias `-n`) flag."
        ],
        "changed": [],
        "fixes": [
            "Improved architecture for usage database, reducing file corruption by 99.999999%."
        ]
    },
    "4.19.0": {
        "note": "SEPTEMBER 25",
        "added": [],
        "changed": [
            "Added a new \"Timed\" field in Analytics (GUI version). Shows token stats for every single API call FluxFlow makes.",
            "Improved `CodeSearch` tool accuracy."
        ],
        "fixes": []
    },
    "4.18.0": {
        "note": "SEPTEMBER 25",
        "added": [
            "Added new CLI command, `--prompt` (alias `-p`). `fluxflow -p \"text\"`, to run a headless instance. No conversation context, no agentic tools."
        ],
        "changed": [],
        "fixes": [
            "Fixed a tokenization bug with `2>&1` syntax in shell commands."
        ]
    },
    "4.17.0": {
        "note": "SEPTEMBER 24",
        "added": [],
        "changed": [
            "Changed tools schema to be more token efficient & less model hallucunations.",
            "Improved Skill loading system."
        ],
        "fixes": []
    },
    "4.16.17": {
        "note": "SEPTEMBER 23",
        "added": [],
        "changed": [
            "Added auto scope fallback for skill loading tools.",
            "Removed Reasoning Cap for Mistral API due to later changes in model database Architecture.",
            "Status bar improvements."
        ],
        "fixes": [
            "Fixed double reasoning bug in Mistral API.",
            "Fixed UI Rendering Issues.",
            "\"Fixed\" eternal turn context glitches."
        ]
    },
    "4.16.12": {
        "note": "SEPTEMBER 18",
        "added": [
            "Added User Intervention for Safety Loop limits."
        ],
        "changed": [],
        "fixes": []
    },
    "4.16.10": {
        "note": "SEPTEMBER 18",
        "added": [],
        "changed": [
            "LOOONG Chat performance improvements.",
            "Improved Skill system."
        ],
        "fixes": [
            "Fixed a deadlock bug in UI rendering."
        ]
    },
    "4.16.5": {
        "note": "SEPTEMBER 16",
        "added": [],
        "changed": [
            "More performance improvements.",
            "Minor UI Redesign."
        ],
        "fixes": [
            "Minor Bug Fixes."
        ]
    },
    "4.16.0": {
        "note": "SEPTEMBER 15",
        "added": [],
        "changed": [
            "Improved rendering performance.",
            "Improved TPS Estimation Algorithm to be more accurate with Code & CJK.",
            "Removed provider: CrofAI. Going forward CrofAI API will no longer be accessible in FluxFlow until further reports from the service."
        ],
        "fixes": [
            "Fixed few redering bugs like token dublication with CJK."
        ]
    },
    "4.15.0": {
        "note": "SEPTEMBER 14. Breaking Change to AGENTS.md & FLUXFLOW.md System.",
        "added": [],
        "changed": [
            "Separated `AGENTS.md` and `FLUXFLOW.md` instruction files.",
            "`AGENTS.md` is now strictly raw byte-for-byte Markdown/text without proprietary tag preprocessing, ensuring 100% portability across all agents & maintaining open standard.",
            "`FLUXFLOW.md` is now the dedicated file for FluxFlow model and provider conditional tags (`‹start_model_...›`, `‹start_provider_...›`). Only matched conditional blocks are injected; unmatched or raw text in `FLUXFLOW.md` is ignored.",
            "**NOTE:** If your `FLUXFLOW.md` contains any *text prose* that can be moved to `AGENTS.md`, Copy-Paste it there."
        ],
        "fixes": []
    },
    "4.14.0": {
        "note": "SEPTEMBER 14",
        "added": [
            "Added a new / command: `/target`. Returns the unique model identifier for fluxflow in `provider::model` format.",
            "Added conditional model and provider scoping syntax in `AGENTS.md` and `FLUXFLOW.md` with XML tags: `‹start_model_provider::model-id›`, `‹start_model_model-id›`, and `‹start_provider_providerName›` (with nested model grouping support). Close blocks with relative ending tags, `‹end_*›`.",
            "Added new provider: APInex."
        ],
        "changed": [],
        "fixes": [
            "Critical bug fixes for Open Router Integration."
        ]
    },
    "4.13.0": {
        "note": "SEPTEMBER 13",
        "added": [
            "Added model management flags to `/model`: `--save` (`-sv`), `--remove` (`-rm`), `--rename` (`-rn`, `-mv`), and `--default` (`-df`) to customize, persist, and manage models per provider directly.",
            "Added custom thinking level mapping support: `/thinking ‹Level› --map ‹target›` maps standardized thinking levels (`Low`, `Medium`, `High`, `xHigh`) to custom effort targets (eg `/thinking xHigh --map max`). Use if default FluxFlow mapping fails on unconventional thinking levels. Effects the current selected model on current selected provider only.",
            "Added new provider: TokenHarbor."
        ],
        "changed": [
            "Redesigned the input console bar to a modern, minimalist design.",
            "Modernized command & file suggestions."
        ],
        "fixes": []
    },
    "4.12.0": {
        "note": "SEPTEMBER 12",
        "added": [
            "Added a easier way to select max context length in `/settings → Miscellaneous`.",
            "Added new setting `Auto-Exclude Metadata`. Removes Metadata Block when no external Metadata is needed. Will effect agent's Temporal Reasoning Capabilities. Might save Cache Hit & Tokens in specific cases.",
            "Added new setting `Keep Reasoning Content`. Keeps the exact reasoning of model in context for next turns. Uses more tokens. Might improve planning accuracy for very few models."
        ],
        "changed": [
            "Depricated `Memory` & Legacy `/memory`. Will stop working in next major version. Recomended to use `/memory migrate`. New workflow for legacy 'persistent memory' will be to use Global `AGENTS.md` and write the preferences there.",
            "Deprecated `HIGH_CONTEXT` env flag. Will stop working in next major version.",
            "Deprecated Auto-Chat Compaction. Use manual `/compress` when needed. **Compression will be removed entirely in next major version**. Use `/truncate` or `Auto-Truncation` to maximize chat length."
        ],
        "fixes": []
    },
    "4.11.0": {
        "note": "SEPTEMBER 11",
        "added": [
            "Improved the GUI Usage Analytics.",
            "Improved App boot times by ~90%."
        ],
        "changed": [],
        "fixes": [
            "Fixed a bug in Cache Token calculations in Status Bar.",
            "Bug fixes on several components."
        ]
    },
    "4.9.0": {
        "note": "SEPTEMBER 10",
        "added": [
            "Added new Provider: Experimental Labs (Experimental Implementation).",
            "Added support for multimodal inputs in Deepseek API."
        ],
        "changed": [],
        "fixes": []
    },
    "4.8.5": {
        "note": "SEPTEMBER 02",
        "added": [],
        "changed": [
            "Cache Hit %% now shows in the status bar, & moved the active context usage to `/stats`.",
            "Few UI tweaks."
        ],
        "fixes": [
            "Minor Bug Fixes."
        ]
    },
    "4.8.3": {
        "note": "SEPTEMBER 02",
        "added": [],
        "changed": [],
        "fixes": [
            "Fixed few bugs with IDE detection."
        ]
    },
    "4.8.0": {
        "note": "SEPTEMBER 01",
        "added": [
            "Added new Provider: 9Router (Local proxy to use providers not natively implemented in fluxflow, including OAuth based subscriptions like GitHub Copilot, Claude Code etc.), Poolside."
        ],
        "changed": [],
        "fixes": []
    },
    "4.7.2": {
        "note": "AUGUST 31",
        "added": [],
        "changed": [
            "Changed custom ENV filenames from `.fluxflow.env` to `.env.fluxflow` (old style still compatible for now, recommended to update file name asap)."
        ],
        "fixes": []
    },
    "4.7.1": {
        "note": "AUGUST 29",
        "added": [],
        "changed": [
            "Reduced System Prompt size (~590 tokens total with tools)."
        ],
        "fixes": []
    },
    "4.7.0": {
        "note": "AUGUST 28",
        "added": [
            "Added in-app self documentation. You can now ask the agent about fluxflow and it can guide/help you."
        ],
        "changed": [
            "Improved UI for better user experience with Skill Plugin system."
        ],
        "fixes": [
            "Fixed few bugs with unhandled error in UI."
        ]
    },
    "4.6.3": {
        "note": "AUGUST 27",
        "added": [],
        "changed": [
            "Minor adjustments for `AGENTS.md` & `Skills` for better experience."
        ],
        "fixes": []
    },
    "4.6.0": {
        "note": "AUGUST 26",
        "added": [
            "Introduced New Hierarchical Skill & Project Instruction System:\n• Global Instructions (`~/.fluxflow/fluxflow.md` or `agent.md`) and Local Instructions (`./fluxflow.md` or `agent.md`) are automatically detected and merged under `--- Additional Instructions ---`.\n• Global & Local Skill Discovery: Discovers skills from `~/.fluxflow/skills/∗∗/skill.md`, `~/.fluxflow/.skills/∗∗/skill.md`, `./skills/∗∗/skill.md`, and `./.skills/∗∗/skill.md` (case-insensitive).\n• Skill Manifest Format: Skills use standard YAML frontmatter (`name` and `description`) followed by markdown workflows.\n• Modular References Support: Skills can bundle deep guides or API docs in a `references/` directory, accessed on-demand via `#skills/{global|local}/‹skillName›/reference/‹file›.md`. Reference files should be linked in the parent `skill.md` (e.g. `[references/file.md](references/file.md)`) so the agent discovers them.\n• Token & Context Optimization: Descriptions are automatically stripped on load to save tokens, and loaded skills are protected from `/truncate` and `autoTruncateResults\n\nFor details about the internal working, refer 👉 [FluxFlow Docs](https://fluxflow-cli.onrender.com/architecture) 👈`."
        ],
        "changed": [],
        "fixes": [
            "Fixed few bugs with InferX API Implementation."
        ]
    },
    "4.5.0": {
        "note": "AUGUST 25",
        "added": [
            "Added Token Usage & Analytics Dashboard (GUI). Run `fluxflow --usage` OR `/usage` to view."
        ],
        "changed": [
            "Improved general stability & User Experience.",
            "Improved the `/stats` viewer."
        ],
        "fixes": [
            "QoL bug fixes.",
            "Reduce *few* tool's ambiguity.",
            "Major rework to reduce false-positives with system schemas with contextual states."
        ]
    },
    "4.4.0": {
        "note": "AUGUST 24",
        "added": [
            "Added support for new *Experimental* AI Provider: AIHubMix."
        ],
        "changed": [
            "Improved Overall Experience (& better branding) with OpenRouter API Integration.",
            "Better error handling on tool failures."
        ],
        "fixes": [
            "Fixed Several bugs with OpenRouter.",
            "Fixed few *tiny* bugs in NVIDIA API Integration.",
        ]
    },
    "4.3.2": {
        "note": "AUGUST 21",
        "added": [],
        "changed": [
            "Optimized System prompt further ...cuz why not!?"
        ],
        "fixes": [
            "Fixed critical issues with UI rendering."
        ]
    },
    "4.3.0": {
        "note": "AUGUST 21",
        "added": [
            "Added 2 new providers:\n• InferX.\n• SenseNovaAI."
        ],
        "changed": [],
        "fixes": []
    },
    "4.2.5": {
        "note": "AUGUST 19",
        "added": [
            "Added new memory management algorithm. May use lower RAM. Can be turned on via `EXPERIMENTAL_MEMORY_MANAGER` flag via ENV variables.",
            "Added new startup argument `--path path/to/prroject` to open a new FluxFlow instance with a specific path if terminal CWD is different.",
            "Added service tier support for open router. Syntax `model_id:provider/service_tier`. Priority, Flex."
        ],
        "changed": [],
        "fixes": [
            "Improved application boot times."
        ]
    },
    "4.2.3": {
        "note": "AUGUST 17",
        "added": [
            "Improved OpenRouter Integration. Now supports `model_id:provider` to pick any custom provider, for better cache stability and lower cost."
        ],
        "changed": [
            "Improved responsiveness in Computer Use."
        ],
        "fixes": []
    },
    "4.2.2": {
        "note": "AUGUST 17",
        "added": [
            "Support for custom env file `fluxflow.env` to avoid polluting main .env"
        ],
        "changed": [],
        "fixes": [
            "Fixes with critical issues with turn context.",
            "Fixed the issue where new CrofAI models were not showing in sub-agent model selection list."
        ]
    },
    "4.2.0": {
        "note": "AUGUST 17",
        "added": [
            "Added new AI Provider: CrofAI. Memory with this implementation isn't yet supported."
        ],
        "changed": [],
        "fixes": [
            "Massively improved Click accuracy.",
            "Improved Instruction Tuning.",
            "Improved System Prompt efficiency.",
            "Few improvements on tool selection."
        ]
    },
    "4.1.0": {
        "note": "AUGUST 15",
        "added": [
            "Added Full Autonomous Computer Use with File System/Development Tools.\n**NOTE:**\n• EVEN HIGHER Token usage.\n• Don't using in sensitive tasks/environments."
        ],
        "changed": [],
        "fixes": [
            "Several bug fixes and performance improvements with GUI Use tools."
        ]
    },
    "4.0.1": {
        "note": "AUGUST 14",
        "added": [
            "Introducing **Computer Use (GUI Interaction)**\n• Full set of actions including mouse control, typing, etc.\n• Any multimodal reasoning models supported.\n• Uses on-device computer vision for clustering.\n**NOTE:**\n• Higher Token usage.\n• Currently limited to english only.\n• Don't use in sensitive tasks.",
            "Easier mode switch with TAB."
        ],
        "changed": [
            "Full Autonomous Computer Use coming soon."
        ],
        "fixes": [
            "Fixed a issue where reasoning wasn't visible with multimodal inputs in Ollama integration."
        ]
    },
    "3.23.1": {
        "note": "AUGUST 13",
        "added": [],
        "changed": [
            "Improved Auto-Truncation."
        ],
        "fixes": []
    },
    "3.23.0": {
        "note": "AUGUST 12",
        "added": [
            "Added auto tool-truncation (opt-in), to save MASSIVE amount of tokens! *and costs*."
        ],
        "changed": [
            "Reasoning improvement on supported mistral models on mistral api."
        ],
        "fixes": [
            "Bug fixes on turn alteration."
        ]
    },
    "3.22.0": {
        "note": "AUGUST 11.",
        "added": [
            "Redesigned few UI components to look more natural.",
            "Runtime Information section in settings."
        ],
        "changed": [
            "**Updated minimum requirements for `FluxFlow v3.21+`: `Node v22+`.**",
            "Renamed agent's older `SearchKeyword` tool with `CodeSearch` & improved it while we are there.",
            "Improved app's boot times by 42%.",
            "Improved in-app performance & resource utilzation."
        ],
        "fixes": [
            "Bug Fixes."
        ]
    },
    "3.20.0": {
        "note": "AUGUST 8.",
        "added": ["Added \"Compact Tool Results\" feature. Save tokens when turned on, but error detection accuracy might get affected."],
        "changed": [],
        "fixes": []
    },
    "3.19.5": {
        "note": "AUGUST 6.",
        "added": [],
        "changed": [
            "Improved Bi-Directional Communication between Main-Agent & Sub-Agents.",
            "Modified File Edit tool to reduce parameter ambiguity.",
            "Refactored budget calculation & setup flow to be more natural.",
            "Re-designed budget UI.",
            "Removed budgets for request/day. Use Tokens/day & Tokens/month instead.",
            "Somehow squeezed even more token efficiency."
        ],
        "fixes": [
            "Fixed a critical bug with context retention with XML/HTML tags in chat.",
            "Fixed a bug where budgets are not getting applied."
        ]
    },
    "3.19.0": {
        "note": "AUGUST 6.",
        "added": [
            "**Native Ollama Integration**\n• Use ANY model available in Ollama Cloud or downloaded on-device models via Ollama.\n• Select a model using `/model ‹model-id›`.\n• To use local models, enter `LOCAL` when FluxFlow prompts for an API key during setup.\n• Enable multimodality on demand with any supported model using the flag `-m` or `--multimodal` during selection. E.g., `/model gemma3-4b-it -m`. If used `-m` on non-multomodal models, FluxFlow wont stop you, but the model might enter existantial crisis.",
            "Improved environment for non-agentic models in FluxFlow with tool calling:\n• Many models are trained for chat/reasoning and may have weak tool-calling reliability. Use the new command `/wildcard-tooling` to use those models in agentic workflows with better tool-calling reliability."
        ],
        "changed": [
            "Overall tool-calling improvements."
        ],
        "fixes": []
    },
    "3.18.0": {
        "note": "AUGUST 4.",
        "added": [],
        "changed": [
            "**Significant Improvements in File Edit tool**\n• Reduce Error rate in patches.\n• Improve token efficiency.\n• Improved handling of complex escape sequences.",
            "Improve natural communication between Agent & Sub-Agents."
        ],
        "fixes": []
    },
    "3.17.0": {
        "note": "AUGUST 3.",
        "added": [],
        "changed": [
            "**Significant Improvements to Sub-Agent Architecture**\n\n**Bi-directional Communication:** Sub-Agents can now communicate with the main agent and user without losing context, allowing for more natural and interactive workflows.\n**Proactive State Context Passing:** Sub-Agents context are now injected when relevant, reducing the need for manual context requests by main agent.\n**Rich Turn State Information:** Enhanced turn state management with detailed information about each turn, enabling better workflow tracking and debugging."
        ],
        "fixes": [
            "Reduced false positives of tool calling while chatting.",
            "Improved app Performance & Stability."
        ]
    },
    "3.16.3": {
        "note": "AUGUST 2.",
        "added": [
            "Added a new \"/\" command `/truncate` for trimming successful tool executions.\n**Note:**\nThis command is irreversable and can't be undone. Once tool results are deleted the agant can't revrse chnages. **Use with Caution.**\n\n**Use Case difference between `/compress` & `/truncate`:**\n• \n*...wonder where the difference is? It's right here* 👉 [FluxFlow Docs](https://fluxflow-cli.onrender.com/) 👈."
        ],
        "changed": [
            "Improved speed and accuracy of `/compress`."
        ],
        "fixes": []
    },
    "3.16.1": {
        "note": "AUGUST 1.",
        "added": [],
        "changed": [
            "Improved a few UI components.",
            "Reworked the Agent's Web Scraper tool.\n(~40% more token efficiency with +20% information density)"
        ],
        "fixes": []
    },
    "3.16.0": {
        "note": "AUGUST 1.",
        "added": [
            "Deprecated `FileMap` tool in favor of recent advancements in `SearchKeywords`.",
            "**Custom Model Selection for Subagents**\nYou can now pick any model from saved API-key providers for subagents. You may also override via environment variables: `SUBAGENT_MODEL` and `SUBAGENT_PROVIDER`. If only the model env is given, it defaults to the current active provider.",
            "**Shell Tools for Subagents**\nSubagents can now use shell commands, allowing them to run tests, builds, and interact with the system directly."
        ],
        "changed": [
            "Improved Instruction Tuning.",
            "Improved DIFF rendering.",
            "Improved in-memory prompt caching, boosting cache-hit ratios across providers.",
            "Enhanced search tool for better codebase discovery and traversal.",
            "Improved Syntax Highlighting."
        ],
        "fixes": []
    },
    "3.15.2": {
        "note": "JULY 31.",
        "added": [
            "Directory Tree Design\nAdded a **Directory Tree Design** setting under Settings › Others to switch between **Modern** (indentation-based) and **Classic** (box-drawing) tree representations.\n\n- **Modern**: Indentation based grouping. Reduces directory context prompt tokens by **~58%** while retaining 100% of files and depth.\n- **Classic (Deprecated)**: The legacy box-drawing tree structure, for models that prefer explicit tree characters (Uses relatively more tokens). Might get removed in future versions based on further testing!"
        ],
        "changed": [],
        "fixes": []
    },
    "3.15.0": {
        "note": "JULY 31.",
        "added": [
            "Dynamic Directory Awareness\nAdded a toggle for ** Dynamic Directory Awareness**.\nThis used to be the default behavior, so turning it ** ON ** is nothing new—it works exactly like it always has.\nTurning it ** OFF ** switches to a cached directory snapshot, improving prompt cache efficiency.In testing, this increased cache hit rates by around ** 20 %**, with normal coding sessions often reaching ** 90 % + cache hits **, helping reduce token costs during long coding sessions.\nIf your workflow constantly creates, renames, or deletes files, just flip it back on and carry on."
        ],
        "changed": [],
        "fixes": []
    },
    "3.14.0": {
        "note": "JULY 30.",
        "added": [],
        "changed": [
            "Improved UI stability.",
            "Improved IDE Companion communication stability.",
            "Major Rework on Stability, Reliability, & System Prompt Efficiency."
        ],
        "fixes": [
            "Fixed occasional issues with agent stalling mid-task.",
            "Better UI feedback of the current tool state."
        ]
    },
    "3.13.5": {
        "note": "JULY 29.",
        "added": [
            "Added --force flag with `/thinking ‹effort› --force` to force reasoning on local models with no native reasoning support.",
            "Added Alphabet Limits for Custom Instructions."
        ],
        "changed": [
            "Improved Context Efficiency with File Modifications in some cases."
        ],
        "fixes": []
    },
    "3.13.0": {
        "note": "JULY 29.",
        "added": [
            "Improved Code-Search Tools for Agent.",
            "Added new \"/\" commands for better navigation and ease of access to features.",
            "Added ENV support for `NVIDIA_API_KEY` to use any keys directly with `NVIDIA_BASE_URL`.",
            "Added 2 new themes:\n  • Synthwave 84 (Community Designed)\n  • Forest Sprite ⭐ [Flagship]"
        ],
        "changed": [
            "Redesinged Theme Selector to be more Interactive & Intuitive.",
            "Added settings to enable/disable Sub-Agents System (Settings → Other → Enable Sub-Agents)\n\n**NOTE:**\n• Toggling Sub-Agents mid session will affect Prompt Caching negatively."
        ],
        "fixes": [
            "Performance Improvements.",
            "Improved Input Token Efficiency."
        ]
    },
    "3.12.0": {
        "note": "JULY 28.",
        "added": [
            "Added EXPERIMENTAL support for Mistral API (Free/Paid).",
        ],
        "changed": [],
        "fixes": [
            "Bug Fixes."
        ]
    },
    "3.11.6": {
        "note": "JULY 27.",
        "added": [
            "TPS Estimation for Sub-Agents.",
            "Multimodal Support for models via OpenRouter API."
        ],
        "changed": [],
        "fixes": [
            "Several Bug Fixes and UX Improvements."
        ]
    },
    "3.11.0": {
        "note": "JULY 25.",
        "added": [
            "Added Model Speed/TPS Estimation (This relies on client side computation, might be inaccurate).\nEnable in /settings → Appearance → Show TPS Estimation."
        ],
        "changed": [
            "Redisigned few UI Components."
        ],
        "fixes": []
    },
    "3.10.0": {
        "note": "JULY 24.",
        "added": [
            "Added Theme support (/settings → Appearance → Theme). \n  • Dark\n  • Light\n  • GitHub Light/Dark\n  • Transparent Light/Dark: For Blured/Acrylic backgrounds\n  • Chaos: For Chaotic Vibes! 🤪\n",
            "Custom Theme support Coming Soon."
        ],
        "changed": [
            "Added \"AI Mode\" Search for Sub-Agents.",
            "Re-designed Settings UI."
        ],
        "fixes": []
    },
    "3.9.0": {
        "note": "JULY 23.",
        "added": [
            "Added \"AI Mode\" search support for Agent's Web Tool."
        ],
        "changed": [],
        "fixes": []
    },
    "3.8.0": {
        "note": "JULY 23.",
        "added": [
            "Added Prompt Caching on OpenRouter API"
        ],
        "changed": [
            "Improved Prompt Caching for all providers.",

        ],
        "fixes": []
    },
    "3.7.0": {
        "note": "JULY 22.",
        "added": [
            "Added Token Caching support for NVIDIA API",
            "Added support for custom endpoint for NVIDIA API (OpenAI Compatible URL, eg. https://nim.api.nvidia.com/v1) to host local models in NIM and use in FluxFlow. Use via ENV: `NVIDIA_BASE_URL`."
        ],
        "changed": [
            "**Note:**\nNo ThinkingMachine's or PoolSide's models will be added for now."
        ],
        "fixes": []
    },
    "3.6.1": {
        "note": "JULY 21.",
        "added": [],
        "changed": [],
        "fixes": [
            "Improved Tool Calling on Rubbish models."
        ]
    },
    "3.6.0": {
        "note": "JULY 21.",
        "added": [],
        "changed": [
            "Improvements in Advance Recovery & Change Context for faster auto-detection in case of Disaster Recovery."
        ],
        "fixes": [
            "Improved regex search in agent's grep tool."
        ]
    },
    "3.5.0": {
        "note": "JULY 20.",
        "added": [
            "Added internal support for ThinkingMachines & PoolSide models via NVIDIA API.",
            "Added escaping on file tagging. Normal @file, Escaped \\@file. System ingores to auto-read if the file tagged is escaped & let the Agent handle."
        ],
        "changed": [
            "Improved Context Stability with Tool Calls.",
            "Improved UX for few popups."

        ],
        "fixes": []
    },
    "3.4.6": {
        "note": "JULY 14.",
        "added": [
            "Added internal api schama support for bytedance models via NVIDIA API."
        ],
        "changed": [],
        "fixes": []
    },
    "3.4.5": {
        "note": "JULY 12.",
        "added": [],
        "changed": [
            "Improved Reliability for consistant memory.\n\n**Note:**\n　• To experience this advance reliability, you WILL need to set up a NVIDIA API Key in FluxFlow 　　(/settings → Others → Provider → NVIDIA).\n　• If using Billing API on Gemini or DeepSeek, setting up NVIDIA Key is highly recomended to save 　　token costs for memory features.",
            "More Polished & Finished UI."
        ],
        "fixes": [
            "Several Bug Fixes."
        ]
    },
    "3.4.0": {
        "note": "JULY 11.",
        "added": [
            "Server Side model config to get latest models without package updates.",
            "Newly Models in NVIDIA API: `meta/llama-3.3-70b-instruct` & `meta/llama-3.2-90b-vision-instruct`.",
            "New Models in OpenRouter: `anthropic/claude-fable-5`, `z-ai/glm-5.2`, `openai/gpt-5.6-terra`, `openai/gpt-5.6-luna`, `openai/gpt-5.6-sol`, `x-ai/grok-4.5`.",
            "Dynamic Tab Title"
        ],
        "changed": [
            "Categorization of models in UI."
        ],
        "fixes": [
            "Improved Stability"
        ]
    },
    "3.3.1": {
        "note": "JULY 9.",
        "added": [],
        "changed": [],
        "fixes": [
            "Minor improvements with SubAgents & Response Cancellations."
        ]
    },
    "3.3.0": {
        "note": "JULY 9.",
        "added": [
            "Progressive Rendering (typewriter effect) — smooth text animation. Toggle in Settings → Other. May use bit more memory."
        ],
        "changed": [
            "`Kimi k2.6` Deprecated. Looking forward with `Kimi k2.7` soon."
        ],
        "fixes": [
            "Fixed \"Memory Leak v3: Definitive Edition\". Enjoy your agent even with 1GB RAM."
        ]
    },
    "3.2.2": {
        "note": "JULY 8.",
        "added": [
            "UI Animations."
        ],
        "changed": [],
        "fixes": [
            "Minor Optimizations for UI Rendering.",
            "Improved Stability for NVIDIA API."
        ]
    },
    "3.2.0": {
        "note": "JULY 7.",
        "added": [
            "Added more info about API state/queue for NVIDIA API [EXPERIMENTAL].",
            "Added new option in /settings → Others → Preserve Thinking. Turning off will result in deletion of previous thought blocks from persisting in Chat. Will save disk space.",
            "cat.txt - A File Containing a lore. Can be found in the official [GitHub Repository](https://github.com/KushalRoyChowdhury/fluxflow-cli) & NPM Package installed in your device (just 237B)."
        ],
        "changed": [
            "Improved Emergency Recovery [EXPERIMENTAL].",
            "Improved Tracking with Sub-Agents."
        ],
        "fixes": [
            "UI Bug Fixes."
        ]
    },
    "3.1.0": {
        "note": "JULY 5.",
        "added": [
            "Added Emergency Recovery System for the Agent if something goes wrong inside codebase.\n\n**NOTE:**\n**AVOID STOPPING THE AGENT ABRUPTLY IN CASE OF DISASTERS, IF NEEDED STEER IT FOR DAMAGE RECOVERY WITHOUT FORCING TO END ITS TURN OR ABORTING THE RESPONSE.** This feature is currently *EXPERIMENTAL*, can be turned on in /settings → Security. Will use more disk space."
        ],
        "changed": [],
        "fixes": []
    },
    "3.0.19": {
        "note": "JULY 4.",
        "added": [],
        "changed": [],
        "fixes": [
            "Optional Stability Patch for Web Tools."
        ]
    },
    "3.0.18": {
        "note": "JULY 4.",
        "added": [],
        "changed": [],
        "fixes": [
            "Bug Fixes."
        ]
    },
    "3.0.14": {
        "note": "JULY 4.",
        "added": [
            "Added support for `GLM 5.2` in NVIDIA API."
        ],
        "changed": [
            "Improved authority of main agent over lifecycle of Sub-Agents.",
            "Improved Token Efficiency with Sub-Agents.",
            "Improved Sub-Agent experience."
        ],
        "fixes": [
            "Fixed token reporting bugs for other background API calls."
        ]
    },
    "3.0.10": {
        "note": "JULY 3. Stability Patch for API Health Indicator & FluxFixer.",
        "added": [],
        "changed": [
            "Improved API Health Indicator to include SubAgents."
        ],
        "fixes": [
            "Fixed issue where API Health Indicator was missed during tool calls"
        ]
    },
    "3.0.8": {
        "note": "JULY 3.",
        "added": [
            "Added realtime API Health Indicator so you know who to blame: FluxFlow or your API provider?"
        ],
        "changed": [],
        "fixes": []
    },
    "3.0.5": {
        "note": "JULY 3.",
        "added": [
            "SubAgents can now ask the user directly to resolve ambiguity, similar to the Main Agent."
        ],
        "changed": [
            "Improved Reliability & Stability of SubAgents."
        ],
        "fixes": []
    },
    "3.0.0": {
        "note": "JULY 3. MultiAgent Architecture.",
        "added": [
            "Added SubAgent & Multi-Agent Architecture. With 2 invocation methods when main agent decides, `invokeSync` & `invoke` based on task complexity and parallelism benefits. May consume additional tokens."
        ],
        "changed": [
            "Deprecated GLM 5.1 on NVIDIA API."
        ],
        "fixes": [
            "See you in v3.0.1 soon."
        ]
    },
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
    },
    "1.21.1": {
        "note": "⚙️ Settings flow refinement.",
        "added": [
            "**1-Click Provider Switching:** Instantly switch between AI providers in settings. Cached credentials are automatically vaulted in `secrets.json`, and pressing Enter on 'Current Provider' allows quick selection."
        ],
        "changed": [],
        "fixes": [
            "Experimental Fix for stream jittering and tool stability with OpenRouter."
        ]
    },
    "1.21.0": {
        "note": "⭐ [STABLE] DeepSeek Integration.",
        "added": [
            "**Native DeepSeek Integration:** Full support for DeepSeek API (including deepseek-v4-flash and deepseek-v4-pro models) with configurable reasoning/thinking parameters."
        ],
        "changed": [
            "Refined agent loop completion protocol to ensure cleaner finishes when no active tools are pending."
        ],
        "fixes": []
    },
    "1.20.0": {
        "note": "🚀 [EXPERIMENTAL] OpenRouter Integration & Multi-Provider Architecture.",
        "added": [
            "**OpenRouter Integration:** Connect to hundreds of models via OpenRouter SDK integration.",
            "**Multi-Provider Setup:** New 2-step initialization flow allowing users to choose between Google and OpenRouter as their primary AI provider.",
            "**Multimodal OpenRouter Support:** Native handling of Images and Documents (PDF) for OpenRouter models supporting multimodal input.",
        ],
        "changed": [
            "**[STABILITY WARNING]**: OpenRouter integration is currently **EXPERIMENTAL** and may exhibit [UNSTABLE] behavior, API timeouts, or unexpected formatting quirks depending on the chosen provider model.",
            "Updated the `/model` command to dynamically branch its list based on the active AI provider.",
        ],
        "fixes": []
    },
    "1.19.3": {
        "note": "Detailed Token stats",
        "added": [
            "Added Detailed Token Usage Stats in telemetry."
        ],
        "changed": [],
        "fixes": []
    },
    "1.19.0": {
        "note": "Multi Model support.",
        "added": [
            "Added native support for other Gemini 3 & 2.5 models (`Gemini 3.5 Flash` might face occational instablity with web tools).",
            "Prompt Caching to reduce cost (Paid API Only)[Experimental]."
        ],
        "changed": [
            "Rearchitected `SearchKeyword` tool for better reliability and performance."
        ],
        "fixes": [
            "Occasional failures of rendering LaTeX.",
            "Extended Markdown Support."
        ]
    },
    "1.18.16": {
        "note": "Critical Fix.",
        "added": [],
        "changed": [],
        "fixes": [
            "Fixed a issue where agent fail to complete a file with nested escape sequences."
        ]
    },
    "1.18.9": {
        "note": "Context Management.",
        "added": [],
        "changed": [
            "Changed to Dynamic Recursion Depth to better handle larger projects."
        ],
        "fixes": [
            "Fixed Context \"Vaporization\" issue with Iteractive Terminal."
        ]
    },
    "1.18.0": {
        "note": "Performance Tuning & Multi-Block Patching.",
        "added": [
            "Added recursion limit to project tree generation to prevent context bloat."
        ],
        "changed": [
            "Redesinged Input Cursor.",
            "Refined Diff UI.",
            "Advance Interactive Integrated Terminal on Supported Devices/Environments.",
            "Improved Accessibility.",
            "Upgraded the patching tool to support up to 8 simultaneous search-and-replace transactions in a single turn."
        ],
        "fixes": [
            "Resolved cursor visibility and spacing issues in the multiline input console."
        ]
    },
    "1.17.0": {
        "note": "Precision Grounding & Inline Reference Update.",
        "added": [
            "Inline File Completion Engine: Real-time autocomplete suggestions via '@filename' within the main chat console.",
            "Precise Line Ranges (#Lstart-Lend): Integrated interactive hash ranges inside file pickers, enabling users to isolate target lines directly during completion.",
            "Improved Directory Context nuance for better understanding of project structure to agent."
        ],
        "changed": [],
        "fixes": []
    },
    "1.16.2": {
        "note": "Session Stats Bug Fix.",
        "added": [],
        "changed": [],
        "fixes": [
            "Resolved a bug where session code changes stats (+X -Y) would incorrectly reset to 0 after executing the /clear command."
        ]
    },
    "1.16.1": {
        "note": "Improved User control on sandboxed commands and Telemetry Tracking.",
        "added": [
            "Always Ask Command List: Force prompt verification for specific sensitive commands regardless of general settings.",
            "Thinking Duration Visualizer: Displays a beautiful dimmed timer next to 'Thought' (e.g. 'for 5s') once reasoning completes.",
            "High-Fidelity Code Changes Tracker: Real-time telemetry monitoring of total lines added/removed (+X -Y) inside session summaries, the live /stats dashboard, and persistent daily usage logs."
        ],
        "changed": [
            "User-Typed Sandbox Overrides: Replaced fixed toggle presets with inline, comma-separated customizable text inputs for Auto Approve and Auto Disapprove."
        ],
        "fixes": []
    },
    "1.16.0": {
        "note": "Enhanced Sandboxing & Security Policies",
        "added": [
            "Granular Sandbox Presets: Added Strict, Balanced, Autonomous, and Custom sandboxes.",
            "Comprehensive Security Rules: Integrated Auto-Approve, Auto-Disallow, Git Commit approvals, and Network Access controls."
        ],
        "changed": [],
        "fixes": []
    },
    "1.15.0": {
        "note": "Enhanced Thinking Intelligence",
        "added": [
            "Integrated Advanced Decision Intelligence: Enhanced the core system with a more sophisticated decision-making architecture to improve reasoning quality."
        ],
        "changed": [
            "Advanced Reasoning Capabilities: Refined the reasoning engine to handle more complex queries and scenarios.",
            "Enhanced Natural Language Understanding"
        ],
        "fixes": []
    },
    "1.14.5": {
        "note": "General Improvements and Optimizations",
        "added": [],
        "changed": [
            "Optimized System Prompt Engineering to reduce token usage and improve performance."
        ],
        "fixes": [
            "Refined UI for more unified and clean experience."
        ]
    },
    "1.14.0": {
        "note": "Git-less Time Travel Reversion System.",
        "added": [
            "Introduced a Git-less codebase Time Travel Reversion system, enabling transaction-based rollbacks to any selected prompt in the conversation, reverting all modified, added, or deleted files back to their exact pre-prompt state.",
            "Added the `/revert` command and double-ESC shortcut to easily trigger the Time Travel flow."
        ],
        "changed": [],
        "fixes": []
    },
    "1.13.0": {
        "note": "Advanced Memory Architecture.",
        "added": [
            "Added 2 layered Memory System with Global & Session memory. With L1 & L2 caching.",
            "Designed biological **Ebbinghaus-style Geometric Memory Decay** logic to model natural forgetting curves.",
        ],
        "changed": [],
        "fixes": []
    },
    "1.12.8": {
        "note": "Chat Export & Cleanup Update.",
        "added": [
            "Introduced the `/export` command to export the active chat session logs in a clean, structured `.txt` format.",
        ],
        "changed": [],
        "fixes": []
    },
    "1.12.0": {
        "note": "Terminal Startup Arguments & UX Refinements.",
        "added": [
            "Introduced support for CLI startup arguments, enabling command line overrides for models, memory, session resuming, and core settings.",
            "Implemented smooth dynamic scrolling viewports for chat history and command selection menus."
        ],
        "changed": [],
        "fixes": [
            "Resolved profile data prefilling to automatically load and preserve existing configuration values."
        ]
    },
    "1.11.3": {
        "note": "PDF Image rendering, Pacing Delay & UI Layout Update.",
        "added": [
            "Integrated a powerful dynamic Base64 Image Resolution Engine in the PDF exporter, rendering local images perfectly.",
            "Introduced an adaptive, minimum 1-second pacing delay between consecutive tool executions to ensure a smooth, readable terminal execution rhythm.",
            "Added a sneaky `--bypass` override to the `/thinking` command, letting developers unlock higher reasoning levels in Flow mode."
        ],
        "changed": [],
        "fixes": [
            "Resolved a `/clear` and `/resume` layout bug that trapped the gradient logo inside the welcome message's border."
        ]
    },
    "1.11.1": {
        "note": "Image Generation will be depriciated on v1.10 after MAY-23. Update to v1.11 to continue using the feature.",
        "added": [],
        "changed": [
            "Improved predictiveness of Image gen Quota resets."
        ],
        "fixes": []
    },
    "1.11.0": {
        "note": "Secure Vault, Dynamic Quota & Logging Update.",
        "added": [
            "Integrated standard **AES-256-CBC Encryption** across all persistent files (`settings.json`, `usage.json`, `secrets.json`, `memories`, `history.json`), fully securing configuration data.",
            "Designed a highly advanced, chronological **Hour-by-Hour Dynamic Image Generation Quota** scaling engine with consecutive-hour usage suppression and an intelligent multi-tier credit recovery system (15 to 25 credits).",
            "Introduced a granular **Internal Log Janitor** that recursively prunes only expired log entries older than 7 days from inside log files, preserving recent stack traces while eliminating log bloat.",
            "Permanently relocated the persistent `usage.json` stats database coordinates to the home directory (`~/.fluxflow/usage.json`) for centralized configuration alignment."
        ],
        "changed": [
            "Phased out legacy XOR encryption, deploying a self-healing backwards-compatible parser that seamlessly auto-upgrades existing files on the first load.",
        ],
        "fixes": []
    },
    "1.10.0": {
        "note": "Creative, Web & Memory Update.",
        "added": [
            "Introduced fully-featured **Image Generation** with customizable models, aspect ratios, seeds, and real-time budget telemetry tracking.",
            "Get 20 generations per hour on Low preset. BYOK from `pollinations.ai` for higher quotas."
        ],
        "changed": [
            "Improved **Memory Reliability**.",
            "Updated patch for Web Tools."
        ],
        "fixes": []
    },
    "1.9.24": {
        "note": "Reasoning Speed & Platform Hardening Patch.",
        "added": [
            "Introduced **Fast (Thinking Off)** reasoning level for instantaneous responses. Recomended for Factual Tasks/RolePlays."
        ],
        "changed": [],
        "fixes": []
    },
    "1.9.21": {
        "note": "Stability Patch.",
        "added": [],
        "changed": [
            "Better path handling across OSs to reduce errors further."
        ],
        "fixes": []
    },
    "1.9.20": {
        "note": "Tool Removal",
        "added": [],
        "changed": [
            "Removed `PPTGeneration` tool due to unreliability & quality issues."
        ],
        "fixes": []
    },
    "1.9.16": {
        "note": "Updated models.",
        "added": [],
        "changed": [
            "Swapped `gemini-3.1-flash-lite-preview` with `gemini-3.1-flash-lite`."
        ],
        "fixes": []
    },
    "1.9.10": {
        "note": "Web Patch.",
        "added": [],
        "changed": [
            "Updated Patch for Web Tools."
        ],
        "fixes": []
    },
    "1.9.9": {
        "note": "Streamlining and Optimizing Flux Flow.",
        "added": [
            "File Snapshot UI for quick view of file written by Agent.",
            "Added command `/fluxflow init` to quickly create `fluxflow.md` template for customized agent behavior."
        ],
        "changed": [
            "Reduced system prompt's token overhead by ~60%.",
            "Improved & more AI friendly tool architecture for reduced errors.",
            "Removed Alternate Screen Buffer feature."
        ],
        "fixes": []
    },
    "1.9.2": {
        "note": "",
        "added": [],
        "changed": [
            "Extended the support of premium design in more components.",
            "Security Enhancements for Protected System folders."
        ],
        "fixes": []
    },
    "1.9.0": {
        "note": "High-Fidelity UI Modernization & Stability Hardening.",
        "added": [
            "Premium design system.",
        ],
        "changed": [
            "Improved Tools stability."
        ],
        "fixes": []
    },
    "1.8.32": {
        "note": "Stability & Quality Improvements.",
        "added": [],
        "changed": [
            "Improved prompting for better attention layering, cognitive depth, and lower token overhead"
        ],
        "fixes": [
            "Few UI Bug fixes."
        ]
    },
    "1.8.31": {
        "note": "Improved Tool Schema.",
        "added": [],
        "changed": [
            "Redesigned tools for more robust edge case handling with escape characters.",
            "Tuned Thinking for more accuracy and depth on evry task."
        ],
        "fixes": []
    },
    "1.8.26": {
        "note": "Improved API Error resilience",
        "added": [],
        "changed": [
            "Improve Recovery algorithms cuz Google is dying."
        ],
        "fixes": []
    },
    "1.8.12": {
        "note": "Performance Optimization & Cognitive Resilience.",
        "added": [
            "Implemented **Word-Level Stutter Detection** to catch and recover from character/word repetition loops.",
            "Added **Dynamic Component Unmounting** during tool execution to reduce CPU overhead.",
            "Extended tool timeouts to **3 minutes** for `WebSearch`, `WebScrape`, and `WritePdf`."
        ],
        "changed": [
            "Upgraded **Loop Detection** with a new 0.6 threshold for main response body analysis."
        ],
        "fixes": []
    },
    "1.8.10": {
        "note": "Hardened Reliability & Seamless Recovery.",
        "added": [
            "Implemented **Seamless Recovery Engine** for mid-response API failures (500/503 errors).",
            "Introduced **Cognitive Filtering** to prevent system keyword 'leakage' from reasoning process."
        ],
        "changed": [
            "Optimized **Instruction Hierarchy**.",
            "Improved **Termination Sync** across nested retry loops for zero-zombie shutdowns.",
        ],
        "fixes": [
            "Fixed 'Reasoning Leakage' where thought processes could accidentally trigger system commands."
        ]
    },
    "1.8.7": {
        "note": "Vision & Stability Patch.",
        "added": [
            "Implemented **Dynamic 800-line Viewport** for `ReadFile` with intelligent relative paging.",
            "Added **Read-Merge-Write** persistence safety to protect daily telemetry from zombie process resets."
        ],
        "changed": [
            "Modernized **Thought Rendering** UI — Shifted to a clean, fluid monologue style for better readability.",
            "Upgraded **Fuzzy Matcher v6** for `update_file` with significantly improved whitespace elasticity.",
            "Synced terminal status labels with the new 800-line viewing standard."
        ],
        "fixes": [
            "Fixed a background memory leak in the `UpdateProcessor`.",
            "Resolved a bug where telemetry stats would reset to zero during in-app updates."
        ]
    },
    "1.8.0": {
        "note": "The Reasoning Revolution.",
        "added": [
            "Implemented **Stable Monologue Architecture** for deeper, non-pattern-matched thinking.",
            "Dynamic **Context-Awareness** system that adapts instructions based on real-time token usage.",
            "Added `search_keyword` tool for high-speed project-wide discovery."
        ],
        "changed": [
            "Upgraded file tools to handle newlines via custom DSL protocol.",
            "Improved **Precision Delta-Shift** indentation engine for zero-drift code patching.",
            "Tuned generation penalties for better progress and less repetition in loops."
        ],
        "fixes": []
    },
    "1.7.20": {
        "note": "Improved Tools for less failures.",
        "added": [],
        "changed": [
            "Improved `update_file` tool focued on reduce patch failures due to indentation mismatches.",
            "Improved Loop detection algorithm."
        ],
        "fixes": []
    },
    "1.7.11": {
        "note": "Improved UX",
        "added": [],
        "changed": [
            "Added Loop Prevention."
        ],
        "fixes": []
    },
    "1.7.6": {
        "note": "Write Improvements",
        "added": [],
        "changed": [
            "More frequent & atomic saves of daily telemetry.",
            "Updated the `WriteFile` & `UpdateFile` tool to handle newlines contextually.",
        ],
        "fixes": []
    },
    "1.7.5": {
        "note": "Math Improvements",
        "added": [],
        "changed": [],
        "fixes": [
            "Improved Math Rendering with more LaTeX support."
        ]
    },
    "1.7.1": {
        "note": "The Telemetry Engine.",
        "added": [
            "Integrated High-Fidelity Performance Telemetry (Wall Time vs Agent Active Time).",
            "Precision Tool Tracking (Detailed Success/Failure rates with millisecond-accurate timing).",
            "Redesigned 'Instant-Exit' Dashboard with comprehensive session summaries."
        ],
        "changed": [
            "Swapped /quit confirmation for a data-driven shutdown dashboard.",
            "Unified telemetry aesthetics across `/stats` and `/quit` screens."
        ],
        "fixes": [
            "Improved terminal signal handling for Ctrl+C."
        ]
    },
    "1.7.0": {
        "note": "The Office Suite.",
        "added": [
            "Added `WriteDocX` tool for creating Word documents.",
            "Added `WritePPTX` tool for creating PowerPoint presentations."
        ],
        "changed": [],
        "fixes": []
    },
    "1.6.7": {
        "note": "UX Improvements.",
        "added": [],
        "changed": [],
        "fixes": [
            "Fixed the jitteryness in tables."
        ]
    },
    "1.6.6": {
        "note": "Bug fixes.",
        "added": [],
        "changed": [],
        "fixes": [
            "Occational quote escaping issues fixed."
        ]
    },
    "1.6.0": {
        "note": "Improved experience & reliability.",
        "added": [
            "Added client side streaming for more predictictable response generation speed."
        ],
        "changed": [
            "Files written/updated via FluxFlow will be normalized to LF line endings.",
            "Improved LaTeX support."
        ],
        "fixes": [
            "Fixed a bug where occationally `WriteFile` & `UpdateFile` tools get confused by certain keywords resulting in half corrupted file writes.",
            "More reliable file operations with CRLF or LF. Resulting in less update failures."
        ]
    },
    "1.5.4": {
        "note": "General Improvements.",
        "added": [],
        "changed": [
            "Generated PDFs will now include invisible 'AI Generated' watermark."
        ],
        "fixes": [
            "Fixed file path handling glitch in Windows."
        ]
    },
    "1.5.3": {
        "note": "Improved web scraping tool to understand pages.",
        "added": [],
        "changed": [
            "`web_scrape` now preserves more context depth."
        ],
        "fixes": []
    },
    "1.5.2": {
        "note": "New and Advanced Web tools.",
        "added": [],
        "changed": [
            "Re-written `WebSearch` and `WebScrape` tools to be the most reliable with JS hydration capabilities."
        ],
        "fixes": []
    },
    "1.5.1": {
        "note": "Optional update.",
        "added": [],
        "changed": [],
        "fixes": [
            "Updated patch for anti-bot systems."
        ]
    },
    "1.5.0": {
        "note": "The *Multimodal* Era.",
        "added": [
            "Native Multimodal Support on supported models (PDF, JPG, PNG, WEBP).",
            "High-Fidelity Context Retention for non-text assets.",
            "Added `WritePdf` tool to Generate Professional & Creative PDF Documents on the fly."
        ],
        "changed": [
            "Upgraded `ReadFile` tool to handle binary detection and base64 encoding."
        ],
        "fixes": []
    },
    "1.4.3": {
        "note": "Minor patch to ensure better reliability with `\\n` and '\\n' characters in `WriteFile` & `UpdateFile` operations.",
        "added": [],
        "changed": [],
        "fixes": []
    },
    "1.4.2": {
        "note": "CRITICAL PATCH FOR AGENT CONTEXT RETENTION. IMMEDIATE UPDATE STRONGLY RECOMMENDED!",
        "added": [],
        "changed": [],
        "fixes": [
            "Fixed a issue where the system was aggressively truncating `Tool Results` after the agent finish a turn."
        ]
    },
    "1.4.1": {
        "note": "This is a refinement patch to v1.4.0.",
        "added": [],
        "changed": [
            "Refined terminal interaction feedback and placeholders.",
            "Optimized Thinking budgets for better speed vs depth balance."
        ],
        "fixes": [
            "Implemented Emergency Brake (Double-ESC) to kill hanging interactive terminal processes if running program don't have exit state."
        ]
    },
    "1.4.0": {
        "added": [
            "Interactive Sub-Terminal when agent runs terminal commands."
        ],
        "changed": [
            "Improved Thinking style for Depth & Logic."
        ],
        "fixes": []
    },
    "1.3.5": {
        "added": [
            "Smart Word Wrap for better reading experience.",
            "Multiline Input support for native terminals (Windows, Linux, MacOS) with Ctrl+Enter. VS Code's Shift+Enter remains unchanged.",
            "Improved Suggestion accuracy with Fuzzy match",
            "Dual Layer suggestion for nested commands."
        ],
        "changed": [
            "Removed few modals and implemented their functionality directly in command shortcuts to reduce Context Switching during workflow."
        ],
        "fixes": [
            "Better `Table` markdown rendering.",
            "Input placeholder not visible in Windows Terminal (windows being windows)."
        ]
    },
    "1.3.4": {
        "added": [],
        "changed": [
            "Suggestion Modal UI, Now more stable and detailed."
        ],
        "fixes": [
            "Improved Overall Stability.",
            "Fixed the issue where Suggestion Modal was not showing on certain conditions."
        ]
    },
    "1.3.1": {
        "added": [
            "Improved Markdown compatibility."
        ],
        "changed": [
            "Completely redesigned few components for better UI/UX.",
            "Improved Keyboard Shortcuts & Accessibility."
        ],
        "fixes": [
            "Improved Token Efficiency by ~15%.",
            "Patched Impersonation Attacks on Agent via CoT Hijacking.",
        ]
    },
    "1.3.0": {
        "added":
            [
                "Added `Auto Updater` with user prefered package manager.",
                "Added `/update` & `/update check` commands.",
                "Added built-in app updater."
            ],
        "changed": [
            "Real-time context counter window update.",
            "Improved Session Dashboard."
        ],
        "fixes": [
            "Fixed the `read-folder` tool to get a detailed file structure",
            "Fixed the issue where `Agent Called` counter was higher than actual agent calls.",
            "Improved UI spacing."
        ]
    },
    "1.2.0": {
        "note": "MAJOR PATCH to Flux Flow.",
        "added": [
            "Added `STREERING HINT` to let users adjust agent's congitive path in real time. (Just send the prompt during agent is working)"
        ],
        "changed": [
            "Redesigned parser to better handle separation of reasoning & output during streaming.",
        ],
        "fixes": [
            "Improved memory Handling & Garbage Collection.",
            "Improved Long Context Handling & Large Codebase Stability.",
            "Fixed Accidental Termination of Agent by Extended reasoning."
        ]
    },
    "1.1.5": {
        "added": [
            "Added `Alternate Screen Buffer` support (Experimental)."
        ],
        "changed": [
            "Changed Source Code from `CRLF` to `LF`.",
            "Improved Minimalism in Status Bar."
        ],
        "fixes": [
            "Improved Tool Usage"
        ]
    },
    "1.1.2": {
        "added": [],
        "changed": [
            "More robust tool parsing to handle edge case model quirks."
        ],
        "fixes": [
            "Fixed the issue where agent might accidently get terminated after reading a file.",
            "Improved Ask User Tool for better real-world use.",
            "Reduced Token bloat from terminal context."
        ]
    },
    "1.1.1": {
        "added": [
            "Ask User feature where Agent can ask for User decision / confirmation directly during work.",
            "Support for /changelog to view release notes easily.",
            "'Update Available' modal to notify users of new versions."
        ],
        "changed": [
            "Improved `write_file` tool to increase reliability of reversals.",
            "Improved Context retention to 254k tokens."
        ],
        "fixes": [
            "Performance issues in LOOONG Chats.",
            "Improved Markdown rendering.",
            "Improved anti-flicker for long chats.",
            "Incomplete Tool calls.",
            "Reduced memory failures."
        ]
    },
    "1.0.13": {
        "added": [],
        "changed": [],
        "fixes": [
            "Infinite Loops in MAX thinking.",
            "UI Improvements."
        ]
    },
    "1.0.9": {
        "added": [
            "Improved Error handling.",
            "Retry Loops to increase reliability.",
            "Markdown support for chat messages."
        ],
        "changed": [
            "Improved Context retention to 196k tokens."
        ],
        "fixes": []
    },
    "1.0.0": {
        "note": "2026 APRIL 24. Initial Release.",
        "added": [
            "Initial release of **Flux Flow CLI**",
            "Agentic CLI with *Gemini* integration",
            "Human-in-the-loop security gates for terminal commands and file system writes",
            "Dual operation modes: **Flux** (Dev) and **Flow** (Chat)",
            "Background model for memory extraction process",
            "Personalized Memory"
        ],
        "changed": [],
        "fixes": []
    }
};
