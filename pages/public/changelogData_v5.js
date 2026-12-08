export const changelogData_v5 = {
    "5.25.0": {
        "note": "DECEMBER 9",
        "added": [],
        "changed": [
            "Improve CodeSearch (grep search) tool matching algorithm."
        ],
        "fixes": []
    },
    "5.24.0": {
        "note": "DECEMBER 8",
        "added": [
            "Updated tool parser *(Fidelity Engine v3.8)* for a rare edge case with numeric string parameter handling."
        ],
        "changed": [],
        "fixes": []
    },
    "5.23.0": {
        "note": "DECEMBER 8",
        "added": [
            "Added subagent idle wakeup. If subagent fires an event while the main agent is asleep (not in tool loop) the system now auto wakes the main agent."
        ],
        "changed": [],
        "fixes": []
    },
    "5.22.0": {
        "note": "DECEMBER 7",
        "added": [
            "Added a new flag in CLI headless mode: `--persist`/`-P`. Overrides the default headless idle timeout from 10min to 1hr. Can accept optional second argument `-P 12` for 12hr idle timeout (upto 24hr max)."
        ],
        "changed": [
            "Improved tool parser *(Fidelity Engine v3.7)* adding auto-indexing ...technical jargon. Improving reliability with many models. For more info refer [Fidelity v3.7](https://fluxflow-cli.onrender.com/parser#v37)."
        ],
        "fixes": []
    },
    "5.21.1": {
        "note": "DECEMBER 6. Update Recommended.",
        "added": [],
        "changed": [],
        "fixes": [
            "Fixed a bug with SSE stream handler.",
            "Fixed a rare case deadlock."
        ]
    },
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
    }
};
