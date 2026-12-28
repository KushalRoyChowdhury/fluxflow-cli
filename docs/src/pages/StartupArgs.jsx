import DocPage from '../components/DocPage'

const headings = [
    { id: 'overview', text: 'Overview', level: 2 },
    { id: 'core-settings', text: 'Core Settings', level: 2 },
    { id: 'ai-configuration', text: 'AI & Model Configuration', level: 2 },
    { id: 'security-permissions', text: 'Security & Permissions', level: 2 },
    { id: 'one-shot-scripting', text: 'One-Shot & Scripting', level: 2 },
    { id: 'utility-flags', text: 'Utility Flags', level: 2 },
]

export default function StartupArgs() {
    return (
        <DocPage headings={headings}>
            <h1 id="startup-arguments">Startup Arguments</h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed mb-10">
                You can customize your FluxFlow session parameters directly from the terminal
                when launching the application. These flags temporarily override your saved
                settings for the duration of the session.
            </p>

            <pre><code>fluxflow [options]</code></pre>

            <h2 id="overview">Overview</h2>
            <p>
                Startup arguments are useful for quickly changing contexts, testing different
                models, or bypassing default security presets without navigating through the
                in-app <code>/settings</code> menu.
            </p>

            <h2 id="core-settings">Core Settings</h2>
            <ul>
                <li>
                    <strong><code>--mode &lt;flux|flow|icu|fluxcu&gt;</code></strong><br />
                    Set the startup operating mode. <code>icu</code> starts Computer Use and <code>fluxcu</code> starts autonomous workspace plus desktop execution.
                </li>
                <li>
                    <strong><code>--cwd &lt;path&gt;</code></strong><br />
                    Set the working directory for the session. Accepts relative or absolute paths.
                </li>
                <li>
                    <strong><code>--path &lt;path&gt;</code></strong><br />
                    Alias for <code>--cwd</code>. Set the working directory for the session.
                </li>
                <li>
                    <strong><code>--resume &lt;session_id&gt;</code></strong><br />
                    Programmatically resume a previous chat session using its unique ID.
                </li>
                <li>
                    <strong><code>--auto-del &lt;1d|7d|30d&gt;</code></strong><br />
                    Set the automated chat log deletion schedule.
                </li>
                <li>
                    <strong><code>--playground</code></strong><br />
                    Start FluxFlow in an isolated playground/experimentation session. Pins the CWD to a dedicated playground directory and forces external workspace access OFF.
                </li>
            </ul>

            <h2 id="ai-configuration">AI & Model Configuration</h2>
            <ul>
                <li>
                    <strong><code>--model &lt;model_name&gt;</code></strong><br />
                    Temporary override for the active AI model (e.g., <code>gemini-3.7-flash</code>). This keeps your global settings file untouched.
                </li>
                <li>
                    <strong><code>--provider &lt;provider&gt;</code></strong><br />
                    Override the default AI provider for the session. Provider availability depends on the installed configuration and API keys; use the in-app provider selector for the current list.
                </li>
                <li>
                    <strong><code>--key &lt;key@provider&gt;</code></strong><br />
                    Provide an API key and its associated provider inline (e.g., <code>--key AIzaSy...@google</code>).
                </li>
                <li>
                    <strong><code>--thinking &lt;Fast|Low|Medium|High|xHigh|Custom|Max&gt;</code></strong><br />
                    Override the thinking level. <code>Standard</code> is an alias for <code>Medium</code>.
                </li>
            </ul>

            <h2 id="security-permissions">Security & Permissions</h2>
            <ul>
                <li>
                    <strong><code>--auto-exec &lt;on|off&gt;</code></strong><br />
                    Toggle permission for autonomous command execution without user confirmation.
                </li>
                <li>
                    <strong><code>--yolo &lt;on|off&gt;</code></strong><br />
                    An alias for <code>--auto-exec</code>.
                </li>
                <li>
                    <strong><code>--external-access &lt;on|off&gt;</code></strong><br />
                    Toggle permission to let the agent read files outside the Current Working Directory (CWD).
                </li>
                <li>
                    <strong><code>--external-data &lt;path&gt;</code></strong><br />
                    Anchor and pivot external data sanctuary operations (logs, history) to a specified custom directory path upon startup.
                </li>
            </ul>

            <h2 id="one-shot-scripting">One-Shot & Scripting</h2>
            <ul>
                <li>
                    <strong><code>-p, --prompt &lt;text&gt;</code></strong><br />
                    Run a one-shot non-TUI prompt and print the answer directly to the terminal.
                </li>
                <li>
                    <strong><code>-n, --new</code></strong><br />
                    Start a fresh conversation instead of continuing the previous session (used with <code>-p</code>/<code>--prompt</code> or <code>-c</code>/<code>--commit</code>).
                </li>
                <li>
                    <strong><code>-c, --commit</code></strong><br />
                    Generate a conventional commit message from the staged git diff (<code>git diff --cached</code>).
                </li>
                <li>
                    <strong><code>-R, --review</code></strong><br />
                    Review staged changes (or unstaged <code>git diff</code> if none staged) for typos, bugs, or severe issues. Can be used standalone or combined with <code>-c</code>/<code>--commit</code> (<code>-cR</code>).
                </li>
                <li>
                    <strong><code>-r, --run &lt;command&gt;</code></strong><br />
                    Execute a shell command and pass its output as context to <code>-p</code>/<code>--prompt</code>.
                </li>
                <li>
                    <strong><code>-C, --continue</code></strong><br />
                    Resume the last headless (<code>-p</code>) conversation in interactive TUI mode.
                </li>
                <li>
                    <strong><code>-P, --persist [hours]</code></strong><br />
                    Persist the <code>-p</code> session daemon for 1 hour (default) or <code>&lt;hours&gt;</code> hours instead of the default 10 minutes.
                </li>
            </ul>
            <p>
                Single-letter short flags (<code>p</code>, <code>c</code>, <code>R</code>, <code>n</code>, <code>P</code>) can be combined into Unix-style clusters:
            </p>
            <pre><code>{`fluxflow -pc "focus on auth"           # same as: -p -c
fluxflow -cpnR                         # same as: -c -p -n -R
fluxflow -cR                           # same as: -c -R`}</code></pre>

            <h2 id="utility-flags">Utility Flags</h2>
            <ul>
                <li>
                    <strong><code>-v, --version</code></strong><br />
                    Print the currently installed version of FluxFlow and exit.
                </li>
                <li>
                    <strong><code>--help</code></strong><br />
                    Display the help menu listing all available startup arguments.
                </li>
                <li>
                    <strong><code>--help commands</code></strong><br />
                    Display a list of all available in-app <code>/commands</code>.
                </li>
                <li>
                    <strong><code>--update check</code></strong><br />
                    Check if a new version of FluxFlow is available.
                </li>
                <li>
                    <strong><code>--update check latest</code></strong><br />
                    Display the latest version on npm.
                </li>
                <li>
                    <strong><code>--update latest</code></strong><br />
                    Automatically download and install the latest release.
                </li>
                <li>
                    <strong><code>--package &lt;npm|pnpm|yarn|bun&gt;</code></strong><br />
                    Set the package manager to be used when running core application updates (used in conjunction with <code>--update latest</code>).
                </li>
                <li>
                    <strong><code>--allocation &lt;mb&gt;</code></strong><br />
                    Set custom Memory Allocation limit.
                </li>
            </ul>
        </DocPage>
    )
}
