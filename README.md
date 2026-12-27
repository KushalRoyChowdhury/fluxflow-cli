# 🌊 Flux Flow
![Flux Flow Hero](https://github.com/KushalRoyChowdhury/fluxflow-cli/blob/main/fluxflow.png)

<p align="left">
  <a href="https://github.com/KushalRoyChowdhury/fluxflow-cli"><img src="https://img.shields.io/badge/FluxFlow-v6-blue" alt="FluxFlow Version"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License MIT"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-%3E%3D22-green" alt="Node Compatibility"></a>
  <a href="https://100milionseek.top/"><img src="https://img.shields.io/badge/Thanks%20to-100milionseek-10b981?labelColor=1f2328" alt="Thanks to 100milionseek"></a>
</p>

**A Beautiful, Autonomous Terminal AI Agent**
### One of the lightest, fastest, high-fidelity agentic CLI with sub-agents & computer use.
#### *Only ~350 tokens total system prompt with tools.*

📖 **[Official Documentation](https://fluxflow-cli.onrender.com/)**

Flux Flow is an advanced, fully autonomous AI agent that lives directly in your terminal. Built with Node.js and [Ink](https://github.com/vadimdemedes/ink) (React for interactive command-line apps), it provides a highly responsive, component-based UI powered by a sophisticated AI architecture.

Whether you need a conversational partner or an autonomous developer that can write code, run shell commands, and read your project files, Flux Flow adapts to your needs.

---

## ✨ Features

- **Multi-Provider Support**: Choose your preferred engine!
  - **Gemini**
  - **DeepSeek**
  - **NVIDIA**
  - **Ollama**
  - **Mistral**
  - **CrofAI** (*Removed from v4.16+*)
  - **InferX** (*Removed from v6.3+*)
  - **SenseNovaAI**
  - **Poolside** (*Removed from v5.2+*)
  - **Token Harbor**
  - **APInex**
  - **CoArena AI**
  - **Numes AI**
  - **Infron**
  - **xKiro**
  - **9Router**
  - **Experimental Labs** (*Experimental*)
  - **AIHubMix** (*Experimental*)
  - **OpenRouter** (*Experimental*)

> *Removals are due to Platform/Company shutdown. Search online for details.*

---

- **High-Fidelity IDE Companion**: Flux Flow now pairs with a dedicated VS Code extension to bridge the gap between terminal and editor:
  - **Surgical Diagnostic Sync**: The agent has "Red Squiggle Radar"—it proactively detects errors across your entire workspace and offers a "Magic Wand" fix button.
  - **Live Status Heartbeat**: Real-time telemetry in the VS Code Status Bar shows exactly what the agent is doing (e.g., *Thinking...*, *Reading file.js...*, *Patching app.jsx...*).
  - **Clickable Terminal Links**: All file paths and line numbers printed in the terminal are live links; click them to jump straight to that code in your IDE.
  - **Selection-Driven Reasoning**: Select code and right-click -> "Chat with FluxFlow" to instantly focus the agent with full context.
  - **Smart Context Awareness**: The agent knows your cursor position, active selection, and even errors in files you don't have open.
  - **Universal Compatibility**: Works flawlessly with VS Code, Cursor, VSCodium, Trae, and Antigravity.

- **Native Multimodality**: Flux Flow can now see! Analyze images (JPG, PNG) and PDF documents natively through the `ReadFile` tool with high-fidelity context retention (Only on supported models).
- **Document Engineering Suite**: Generate professional, branded PDF, DOCX documents on the fly. Features native HTML-to-Office translation for selectable text, high-performance rendering, and automatic watermarking.
- **Codebase Time Travel (Git-less Reversion)**: Refactor and build with absolute fearlessness. Flux Flow maintains transaction-based secure snapshots of files before they are generated or edited:
  - **Instant Rollback**: Revert your workspace files (source code, generated documents, images) to their exact state prior to any selected prompt in the history.
  - **Double-ESC Shortcut**: Press `ESC` twice while idle to pop open a sleek selection modal.
  - **`/revert` Command**: Run the `/revert` command directly in the chat to open the checkpoint viewer.
- **External Data Sanctuary**: Redirect your logs and history to any external path for maximum portability and privacy.
- **Responsive Terminal UI**: A gorgeous, reactive interface built with React and Ink, featuring multi-line input, status bars, modals, and diff views.
- **Four Operating Modes**:
  - **Flux (Dev Mode)**: Full system access. The agent can read/write files, execute shell commands, and run autonomous agentic loops, subagents, safety tools to solve complex coding tasks.
  - **Flow (Chat Mode)**: Focused on conversation and web research, with limited agentic loops for faster response times.
  - **Computer Use (GUI Automation)**: Agents can control computer GUI, with mouse and keyboard.
  - **FluxCU/Omni (Automated Workflow Engine)**: Agents can control computer GUI for automated workflows and tasks, with mouse and keyboard.

- **Agentic Tooling**: Built-in tools for smart file patching, web scraping, web searching, terminal execution and high-fidelity Office document generation (PDF/DOCX).
- **Autonomous Project Alignment**: Automatically detects and adheres to project-specific instructions in `Agent.md`, `Skills.md`, and `fluxflow.md` for high-fidelity coding standards and complex workflows.
- **Customizable "Thinking" Levels**: Adjust the depth of the model's reasoning process (from Fast to xHigh).
- **Autonomous Subagent System**: Spawns subagents in either blocking mode (`invokeSync`) or asynchronous mode (`invoke`) to offload tasks. Runs with a permanent suite of system tools (e.g. ReadFile, PatchFile, WebSearch). Telemetry is quietly tracked in the CLI's active subagents UI block and backed up in transaction-safe restoration records.

## 🚀 Quick Start

### Prerequisites
- [Node.js](https://nodejs.org/) (v22 or higher required)
- `npm`, `yarn`, or `pnpm`

### Via NPM (Global & Instant)
You can run the agent instantly or install it globally for high-speed access:

```bash
# Run instantly (Zero Setup)
npx fluxflow-cli

# OR Install Globally
npm install -g fluxflow-cli
fluxflow
```

### From Source (Local Development)
1. Clone the repository and install dependencies:
   ```bash
   git clone https://github.com/KushalRoyChowdhury/fluxflow-cli
   cd fluxflow-cli
   npm install
   ```

2. Start the agent:
   ```bash
   npm start
   ```

## 📖 Documentation

🌐 **Official Documentation**: [HERE](https://fluxflow-cli.onrender.com/)

To keep this README concise, detailed information about specific components of Flux Flow has been split into separate documents:

- **[Architecture & Design](./ARCHITECTURE.md)**: Deep dive into the React/Ink rendering, the Agentic Loop.
- **[Agent Tools & Capabilities](./TOOLS.md)**: A comprehensive list of the tools available to the agent (e.g., File I/O, Execution, Web tools).
- **[UI & Interaction Features](./UI_FEATURES.md)**: Details on commands, thinking levels, and human-in-the-loop verification.

## 💻 CLI Startup Arguments

Customize your session parameters directly from your console launch command:

```bash
fluxflow [options]
```

### Supported Flags:
- `--model <model-name>`: Temporary override for the active AI model (e.g., `gemini-3.7-flash`). Keeps settings file untouched.
 - `--cwd <path>`: Set the working directory for the session (relative or absolute path).
 - `--path <path>`: Alias for `--cwd`. Set the working directory for the session.
 - `--resume <session-id>`: Resume a previous chat session programmatically.
 - `--update <check | latest>`: Manually run an update check (`check`) or execute latest update setup (`latest`).
 - `--package <npm | pnpm | yarn | bun>`: Override default package manager to run core application updates.
 - `--auto-del <1d | 7d | 30d>`: Set automated chat log deletion schedule.
 - `--yolo <on | off>`: Toggle autonomous execution permission.
 - `--external-access <on | off>`: Toggle permission to let agent read files outside CWD.
 - `--thinking <Low | Medium/Standard | High>`: Override thinking level for reasoning depth.
 - `--key <key@google | key@deepseek | key@openrouter>`: Set API key and provider.
 - `--provider <google | deepseek | openrouter>`: Override default provider.
 - `--usage`: Launches the usage dashboard in your browser
 - `--mode <flux | flow | icu | omni>`: Set startup mode (Agent / Chat / Computer Use / Sentient being).
 - `--allocation <mb>`: Override Node.js max-old-space-size in MB (default: auto).
 - `--auto-exec <on | off>`: Toggle permission for autonomous command execution (same as `--yolo`).
 - `-p, --prompt <text> [-n | --new]`: One-shot non-TUI answer (`-n` to start fresh conversation).
 - `-r, --run <command>`: Execute shell command and pass output as context to `-p`/`--prompt`.
 - `-v, --version`: Show installed version.
 - `--help`: Show this help menu.
 - `--help commands`: Show available `/commands`.
 - `--playground`: Launch in Playground mode (fixed session, CWD: `DATA_DIR/playground`).
 - `--export error`: Export system error logs to `fluxflow-error-<timestamp>.txt`.

---

## 🔒 Security & Privacy

Flux Flow runs entirely locally on your machine.
- **Sandbox Presets**: Choose from **Strict**, **Balanced**, **Autonomous**, or **Custom** profiles to fine-tune agent autonomy out of the box.
- **Granular Command Policies**: Configure Auto-Approve, Auto-Disallow, Network Access toggle, and Auto-Approve Git Commits independently.
- **Global Storage**: All history and API keys are stored securely in your home directory at `~/.fluxflow`.
- **Nuclear Reset**: Use the `/reset` command to instantly purge all logs, secrets, and settings from the global storage directory.
- **Configurable Boundaries**: In Flux mode, file access can be strictly confined to the Current Working Directory, or expanded globally via settings.
- **API Keys**: You supply your own API keys for your preferred provider: Google GenAI, DeepSeek, OpenRouter, Nvidia, Ollama, or Mistral.

## 🛠️ Built With

- **[React](https://react.dev/) & [Ink](https://github.com/vadimdemedes/ink)**: For the interactive CLI rendering.
- **[chalk](https://www.npmjs.com/package/chalk) & [gradient-string](https://www.npmjs.com/package/gradient-string)**: For terminal styling and aesthetics.
- **[fs-extra](https://www.npmjs.com/package/fs-extra)**: For robust file system operations.

---

## 🏁 License

MIT © 2026 Flux Flow

---
*Forged with ⚡ and 🧬. Welcome to the FluxFlow.*
