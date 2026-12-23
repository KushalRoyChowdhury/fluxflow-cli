// Export ENV.md content to string
export const ENV_MD = `# Env Variables

* Locations:
  * Shell
  * Global: ~/.fluxflow/.env.fluxflow | ~/.fluxflow/.env.agents
  * Workspace: ./.env.fluxflow | ./.env.agents

## Core Variables
* SUBAGENT_MODEL → Model override for sub-agents
* SUBAGENT_PROVIDER → Provider override for sub-agents
* NVIDIA_BASE_URL → Custom endpoint URL for NVIDIA NIM (Cloud/Local OpenAI Compatible)
* SUBAGENT_THINKING - Fast, Low (default), Medium, High. Affects at High Level, not Low Level. --map takes priority
* NVIDIA_API_KEY → API key for NVIDIA NIM
* OLLAMA_HOST → If different from default
* SHELL → Terminal shell executable
* ADJUST_WINDOWS_COMMAND - If true, Flux Flow will adjust commands for windows if model mistakenly use UNIX all time.
* ENABLE_9ROUTER → Enables 9Router provider. Can use OAuth subscription like Codex, Claude Code, GitHub Copilot etc. or use providers not natively in Fluxflow. Set ENV ENABLE_9ROUTER=true, needs 9router package installed (via npm/npx etc) & running
* NINEROUTER_URL → If different from default, Any OpenAI Compatible
* NINEROUTER_KEY → if any
* MAX_LOOPS → ENV control for number of max turns for main agent
* SUBAGENT_MAX_TURNS
* LINE_ANCHOR_ONLY → Enables Line anchor based patch & disable string match

* DASHBOARD_SYSTEM_FONT → Wheather to use system font in GUI dashboard. Defaults to Plus Jakarta Sans when undefined

## Diagnostic & Optimization Flags
* SHOW_DEBUG_GRID → (true|false, default: false) Coordinate grid overlay for Computer Use tooling
* DEBUG_OCR → (true|false, default: false) Enables verbose OCR diagnostic logs
* EXPERIMENTAL_MEMORY_MANAGER → (true|false, default: false) Reduces app memory footprint, slower boot times

* NO_DEV → (true|false, default: false) Token optimization flag; strips developer metadata and docs

* I_HAVE_TOO_MUCH_MONEY → (true|false, default: false) Fun Flag; inserts random padding in system prompt to break provider caching. Not intended for paid APIs unless user hate money
* GOOGLE_GEMMA_NONSENSE → (true|false, default: false) for the 16k TPM nonsense of gemma models on gemini API. False defaults to 256k
`;
