import DocPage from '../components/DocPage'

const headings = [
    { id: 'v1-regex', text: 'v1.0 — Regex-Based Matcher & JSON Unescape', level: 2 },
    { id: 'v2-grammar', text: 'v2.0 — Grammar-Based Separation', level: 2 },
    { id: 'v3-fidelity', text: 'v3.0 — The Fidelity Smart Heuristic Parser', level: 2 },
    { id: 'v35-streaming', text: 'v3.5 — Streaming & Strict-Quote Extraction', level: 2 },
    { id: 'v36-optional-syntax', text: 'v3.6 — Optional Parameter Grammar Tolerance', level: 2 },
    { id: 'v37-wildcard-auto-indexing', text: 'v3.7 — Wildcard Key Auto-Indexing', level: 2 },
    { id: 'v38-no-number', text: 'v3.8 — String-Preserving Parameters', level: 2 }
]

export default function Parser() {
    return (
        <DocPage headings={headings}>
            <h1 id="fidelity-parser">Fidelity: The Tool Signal Argument Parser</h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed mb-10">
                FluxFlow employs a <strong>custom DSL-based tool-calling format</strong> — a
                lightweight, human-readable signal syntax (<code>toolName(key=value, ...)</code>)
                rather than conventional structured JSON tool payloads. <strong>Fidelity</strong>
                is the dedicated parser for this DSL: the internal engine responsible for
                transforming raw tool-call signal strings emitted by language models into
                structured, typed argument objects. This document traces its evolution from a
                brittle regex matcher to a streaming-aware heuristic parser.
            </p>


            <h2 id="v1-regex">v1.0 — Regex-Based Matcher &amp; JSON Unescape <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">CLI v1.0</span></h2>
            <p><strong>Signature:</strong> <code>parseArgs(argsString)</code></p>
            <p>
                The initial implementation relied on a single comprehensive regular
                expression with inline type conversions.
            </p>
            <ul>
                <li><strong>Regex Matching</strong> — <code>(\w+)\s*=\s*(?:("')((?:\\.|(?!\2)[\s\S])*)\2|([^,\s\)]+))/g</code>, handling double-quoted, single-quoted, and unquoted literals (<code>key=123</code>, <code>key=true</code>).</li>
                <li><strong>Unescaping</strong> — Quoted contents were wrapped in <code>JSON.parse("...")</code> for escape handling (<code>\n</code>, <code>\t</code>, <code>\"</code>), with basic regex fallbacks such as <code>.replace(/\\"/g, '"')</code>.</li>
                <li><strong>Type Conversion</strong> — <code>'true'</code>/<code>'false'</code> were coerced to booleans and numeric strings to <code>Number</code>.</li>
            </ul>
            <p><strong>Limitations.</strong> This approach broke entirely on any unescaped quote inside string bodies (greedy/non-greedy matching cut off early), failed on multi-line text or raw code containing quotes and syntax characters, and offered no array-literal support or streaming awareness.</p>

            <h2 id="v2-grammar">v2.0 — Grammar-Based Separation <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">CLI v1.2</span></h2>
            <p><strong>Signature:</strong> <code>parseArgs(argsString)</code></p>
            <p>
                The second iteration replaced the monolithic regex with an iterative parser
                using grammar-based boundary detection to survive common unescaped quotes.
            </p>
            <ul>
                <li><strong>Boundary Detection</strong> — Strict grammar patterns (e.g. <code>", key=</code> or a trailing <code>)</code>) marked the boundaries between arguments.</li>
                <li><strong>Partial Tolerance</strong> — Common unescaped quotes within strings were handled by continuing until a separator strictly resembling <code>, nextKey=</code> was encountered.</li>
            </ul>
            <p><strong>Limitations.</strong> The parser did not count balanced quotes or inspect downstream tokens. It could not validate whether a candidate key was well-formed or dangling, and could prematurely slice or misinterpret content containing code snippets, commas, or words followed by <code>=</code>.</p>

            <h2 id="v3-fidelity">v3.0 — The Fidelity Smart Heuristic Parser <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">CLI v5.5</span></h2>
            <p><strong>Signature:</strong> <code>parseArgs(argsString, knownKeys = [])</code></p>
            <p>
                The major upgrade — and the point at which the parser earned its name —
                introduced heuristics capable of handling complex nested strings, unescaped
                quotes in code payloads, and multi-line script content.
            </p>
            <ul>
                <li><strong><code>knownKeys</code> Whitelisting</strong> — Argument keys are matched against expected names, prefixes (<code>prefix*</code>), or RegExps, discarding noise tokens.</li>
                <li><strong>Heuristic End-of-String Boundary</strong> — Candidate boundaries are validated against allowed and previously captured keys. Duplicate downstream occurrences of the candidate key (highest-index encounter) prevent early termination inside code bodies.</li>
                <li><strong>Candidate Argument Well-Formedness</strong> — Content following <code>, nextKey=</code> is inspected: quoted candidates require matching non-escaped closing quotes; array-literal candidates verify bracket balance (<code>[...]</code>); unquoted candidates are checked for dangling delimiters (<code>"</code>, <code>'</code>, backtick).</li>
                <li><strong>Multi-Line Awareness</strong> — Line-break checks prevent spurious splits across embedded multi-line payloads.</li>
                <li><strong>High-Fidelity Unescaping</strong> — Single-pass handling of <code>\n</code>, <code>\r</code>, <code>\t</code>, <code>\\</code>, and escaped quotes.</li>
                <li><strong>Array Literal Support</strong> — Nested quote and bracket-balance handling for array-valued arguments.</li>
            </ul>

            <h2 id="v35-streaming">v3.5 — Streaming &amp; Strict-Quote Extraction <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">CLI v5.6.3</span></h2>
            <p><strong>Signature:</strong> <code>parseArgs(argsString, knownKeys = [], strictQuoteKeys = [])</code></p>
            <p>
                This revision added selective, deterministic quote-to-quote parsing for
                streaming and peek scenarios in which later parameters have not yet finished
                generating.
            </p>
            <ul>
                <li><strong><code>strictQuoteKeys</code> Parameter</strong> — Target keys (e.g. <code>path</code>, <code>basename</code>, <code>file</code>, <code>keyword</code>) strictly terminate at their first unescaped quote, bypassing multi-line and candidate lookahead heuristics for those keys only.</li>
                <li><strong>Streaming / Live Tool Sniffing</strong> — Resolves partial stream truncation, where unfinished subsequent values (e.g. an unclosed <code>content="..."</code>) previously caused earlier fields (<code>path="..."</code>) to fail lookahead validation and bleed into later content.</li>
                <li><strong>Backwards Compatibility</strong> — All v3.0 smart heuristic capabilities are retained.</li>
            </ul>

            <h2 id="v36-optional-syntax">v3.6 — Optional Parameter Grammar Tolerance <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">CLI v5.13.0</span></h2>
            <p><strong>Signature:</strong> <code>parseArgs(argsString, knownKeys = [], strictQuoteKeys = [])</code></p>
            <p>
                FluxFlow define optional parameters with TypeScript-like syntax (e.g. <code>allowMultiple?=bool:false</code> or <code>recursive?=bool</code>). Language models frequently mimic this schema definition literally during invocation, generating calls like <code>tool(allowMultiple?=true, path="...")</code>.
            </p>
            <ul>
                <li><strong>Safe <code>key?=</code> Demotion</strong> — Model output containing <code>key?=value</code> is seamlessly parsed and normalized to standard key-value assignments (e.g. <code>allowMultiple: true</code>).</li>
                <li><strong>Strict <code>knownKeys</code> Guard</strong> — To eliminate false positive boundaries inside code or raw text strings, <code>key?=</code> is <strong>only</strong> recognized when <code>knownKeys</code> are explicitly provided and the key matches the whitelist. If no <code>knownKeys</code> are provided, <code>key?=</code> is not treated specially and is ignored as normal noise.</li>
                <li><strong>Lookahead &amp; Downstream Awareness</strong> — Both quoted lookahead validators and unquoted boundary delimiters account for optional <code>?</code> markers downstream (e.g. <code>,\s*&lt;nextKey&gt;?\s*=</code>), preserving multi-line code integrity without premature truncation.</li>
            </ul>

            <h2 id="v37-wildcard-auto-indexing">v3.7 — Wildcard Key Auto-Indexing <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">CLI v5.22.0</span></h2>
            <p>
                When models emit multiple repeated unindexed parameters (such as <code>searchContent="1", newContent="_1", searchContent="2", newContent="_2"</code>), naive key-value assignment would overwrite earlier pairs and lose data.
            </p>
            <ul>
                <li><strong>Wildcard-Gated Auto-Indexing</strong> — If a key matches a <code>*</code>-suffixed pattern in <code>knownKeys</code> (e.g. <code>searchContent*</code>, <code>newContent*</code>) and appears more than once, <code>parseArgs</code> automatically promotes the first occurrence to <code>&lt;key&gt;1</code> (when not already set) and assigns subsequent occurrences to <code>&lt;key&gt;2</code>, <code>&lt;key&gt;3</code>, etc., preserving call order.</li>
                <li><strong>Single-Key Preservation</strong> — Non-repeated keys and non-wildcard keys remain untouched as <code>args[key]</code>, keeping downstream behavior unchanged.</li>
            </ul>

            <h2 id="v38-no-number">v3.8 — String-Preserving Parameters (Current) <span className="ml-2 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">CLI v5.24.0</span></h2>
            <p><strong>Signature:</strong> <code>parseArgs(argsString, knownKeys = [], strictQuoteKeys = [], noNumber = [])</code><br />
            <span className='opacity-50'>EdgeCase discovered by Gemini 4 Neon.</span></p>
            <p>
                Numeric-looking string arguments such as <code>searchContent="4"</code> or <code>content="42"</code> were previously coerced to <code>Number</code>, causing downstream string operations like <code>.replace()</code> and <code>.trim()</code> to fail.
            </p>
            <ul>
                <li><strong><code>noNumber</code> Parameter</strong> — Optional 4th array parameter specifying keys that must remain strings and skip automatic <code>Number(value)</code> conversion.</li>
                <li><strong>Wildcard &amp; RegExp Matching</strong> — Supports exact keys, <code>*</code>-suffixed prefix wildcards (e.g. <code>searchContent*</code>, <code>newContent*</code>), and <code>RegExp</code> patterns, matching <code>knownKeys</code> semantics.</li>
            </ul>

        </DocPage>
    )
}
