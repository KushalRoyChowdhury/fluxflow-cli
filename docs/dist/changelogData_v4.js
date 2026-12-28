export const changelogData_v4 = {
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
    }
};
