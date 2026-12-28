import { Link } from 'react-router-dom'
import DocPage from '../components/DocPage'

const headings = [
    { id: 'session-management', text: 'Session Management', level: 2 },
    { id: 'agent-controls', text: 'Agent Controls', level: 2 },
    { id: 'thinking-flags', text: '/thinking Flags', level: 3 },
    { id: 'system-configuration', text: 'System & Configuration', level: 2 },
    { id: 'utility-commands', text: 'Utility Commands', level: 2 },
]

export default function AppCommands() {
    return (
        <DocPage headings={headings}>
            <h1 id="app-commands">App Commands & Slash System</h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed mb-10">
                FluxFlow features a rich set of in-app slash commands to control the agent,
                manage your session, and configure settings on the fly directly in the chat input.
            </p>

            <h2 id="session-management">Session Management</h2>
            <ul>
                <li><strong><code>/new</code></strong> — Starts a new chat for the current workspace (alias: <code>/clear</code>).</li>
                <li><strong><code>/save</code></strong> — Forces a manual save of the current chat session.</li>
                <li><strong><code>/resume &lt;chat-id&gt;</code></strong> — Opens a modal or switches back to a previous conversation.</li>
                <li><strong><code>/chats</code></strong> — Lists all saved chat sessions.</li>
                <li><strong><code>/export</code></strong> — Exports the current chat transcript to a <code>.txt</code> file in your workspace.</li>

                <li><strong><code>/truncate</code></strong> — Replaces completed tool results in the active history with compact markers to reduce context usage.</li>
                <li><strong><code>/revert</code></strong> — Opens the high-fidelity checkpoint viewer to rollback codebase changes to a previous state.</li>
                <li><strong><code>/quit</code></strong> — Safely exits and shuts down FluxFlow.</li>
            </ul>

            <h2 id="agent-controls">Agent Controls</h2>
            <ul>
                <li>
                    <strong><code>/mode [flux|flow|icu|fluxcu]</code></strong> — Switch operating mode:
                    <ul>
                        <li><code>flux</code>: Enables Dev toolset and full workspace access.</li>
                        <li><code>flow</code>: Creative studio, document, PDF, web, and conversation tools.</li>
                        <li><code>icu</code>: Dedicated Computer Use mode for interactive desktop automation.</li>
                        <li><code>fluxcu</code>: Autonomous workspace and desktop execution.</li>
                    </ul>
                </li>
                <li><strong><code>/model [name]</code></strong> — Select, save, rename, and remove models, including multimodal and default-model flags. See the <Link to="/models" className="text-blue-600 dark:text-blue-400 font-medium hover:underline">Model Management</Link> page for the full guide.</li>
                <li>
                    <strong><code>/thinking [fast|low|medium|standard|high|xhigh|custom|max]</code></strong> — Adjust reasoning depth, with optional modifier flags:
                    <ul>
                        <li><code>--bypass (alias -b)</code> — allow <code>xHigh</code> reasoning under strict-mode restriction in Flow mode. [DEPRECATED]</li>
                        <li><code>--force (alias -f)</code> — force chain-of-thought reasoning on models that do not natively support it.</li>
                        <li><code>--raw (alias -r)</code> — Strips harness reasoning guidance and falls back to the model's native reasoning.</li>
                        <li><code>--map (alias -m) &lt;target&gt;</code> — remap a thinking level to a specific value, e.g. <code>/thinking Custom -m high</code>.</li>
                    </ul>
                </li>
                <li><strong><code>/wildcard-tooling</code></strong> — Toggle compatibility mode for models without native tooling support or Chinese models as they are often over-trained for proprietary XML based tooling which don't generalize to fluxflow DSL well.</li>
                <li>
                    <strong><code>/display [index]</code></strong> — Used for Computer Use mode to set which display screen the agent can see and operate on.
                </li>
                <li>
                    <strong><code>/btw &lt;question&gt;</code></strong> — Sends a raw inquiry to the agent mid-turn without interrupting the active loop.
                </li>
            </ul>

            <h3 id="thinking-flags" className="text-lg font-semibold text-slate-900 dark:text-white mt-8 mb-3">
                <code className="text-blue-500 font-mono">/thinking</code> Flags &amp; Clustering
            </h3>
            <p className="text-slate-600 dark:text-slate-400 mb-4">
                Single-letter short flags combine into one token, Unix-style. Order does not matter:
            </p>
            <pre className="bg-slate-900 text-slate-200 rounded-lg p-4 text-sm overflow-x-auto"><code>{`/thinking high -bf          # same as: -b -f
/thinking high -bfr         # same as: -b -f -r
/thinking high -rfb         # order does not matter
/thinking high --bypass --force`}</code></pre>
            <p className="text-slate-600 dark:text-slate-400 mt-4 mb-2">
                <strong className="text-slate-800 dark:text-slate-200">Exception:</strong>{' '}
                <code className="font-mono">-m</code> takes a value, so it must be the <em>last</em> letter of a cluster.
            </p>
            <pre className="bg-slate-900 text-slate-200 rounded-lg p-4 text-sm overflow-x-auto"><code>{`/thinking Custom -bfm high  ✓  -b -f -m high
/thinking Custom -mb high   ✗  rejected: -m takes a value, must be last`}</code></pre>

            <h2 id="system-configuration">System & Configuration</h2>
            <ul>
                <li><strong><code>/settings</code></strong> — Opens the main configuration menu for system preferences, external data, and sandbox presets.</li>
                <li><strong><code>/budget</code></strong> — Set or view request and token quota limits.</li>
                <li><strong><code>/provider</code> or <code>/providers</code></strong> — Switch the active AI provider.</li>
                <li><strong><code>/key</code></strong> — Manage API keys in a fixed 10-slot vault per provider, switch active keys, use temporary session keys, or run keyless against local endpoints. See the <Link to="/api-keys" className="text-blue-600 dark:text-blue-400 font-medium hover:underline">API Keys &amp; Providers</Link> page for the full guide.</li>

                <li><strong><code>/profile</code></strong> — Update developer persona, nickname, and custom instructions.</li>
            </ul>

            <h2 id="utility-commands">Utility Commands</h2>
            <ul>
                <li><strong><code>/help</code></strong> — List all available commands in chat.</li>
                <li><strong><code>/theme</code></strong> — Select the UI color theme.</li>
                <li><strong><code>/usage</code></strong> — Opens the graphical token-usage analytics dashboard in the browser.</li>
                <li><strong><code>/stats</code></strong> — Shows session token usage and context limits.</li>
                <li><strong><code>/about</code></strong> — Displays project info, version, and credits.</li>
                <li><strong><code>/changelog</code></strong> — Opens the latest release notes in your default browser.</li>
                <li><strong><code>/docs</code></strong> — Opens documentation site in your default browser.</li>
                <li><strong><code>/reset</code></strong> — Warning: Wipes all project-specific data (history, checkpoints).</li>
                <li><strong><code>/fluxflow</code></strong> — Project management tools:
                    <ul>
                        <li><code>global</code>: Opens the global FluxFlow directory.</li>
                        <li><code>saves</code>: Opens the FluxFlow AppData/saves directory.</li>
                    </ul>
                </li>
                <li>
                    <strong><code>/update</code></strong> — Update FluxFlow to the latest version:
                    <ul>
                        <li><code>check</code>: Checks npm registry for updates.</li>
                        <li><code>latest</code>: Initiates the auto-updater to install the latest release.</li>
                    </ul>
                </li>
                <li><strong><code>/move</code></strong> — In playground mode, copies the playground to <code>CWD/playground-export</code>.</li>
                <li><strong><code>/files</code></strong> — Lists loaded instruction and skill files.</li>
                <li><strong><code>/target</code></strong> — Shows the current provider and model as a unique target.</li>
                <li><strong><code>/gemini</code></strong> — Prints a Gemini CLI quote.</li>
            </ul>
        </DocPage>
    )
}
