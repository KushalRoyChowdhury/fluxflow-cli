export const changelogData_v3 = {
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
    }
};
