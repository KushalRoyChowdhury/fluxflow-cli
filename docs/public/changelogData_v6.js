export const changelogData_v = {
    "6.17.0": {
        "note": "JANUARY 02",
        "added": [
            "Added GPU Acceleration for embedding."
        ],
        "changed": [
            "Improved embedding speed.",
            "Added timer for ETA."
        ],
        "fixes": []
    },
    "6.16.0": {
        "note": "JANUARY 01. Happy New year everyone",
        "added": [
            "Added new tool `SemanticSeatch` with local embedding model (embeddinggemma2) for more richer understanding of a project to Agent.",
            "Added new slash command `/index` as opt-in for workspace semantic indexing.\n\n**Warning:** Before using `/index` to embed any workspace, ensure that at least **4 GB of free system memory (RAM)** is available to prevent OOM errors or excessive paging."
        ],
        "changed": [],
        "fixes": []
    },
    "6.15.0": {
        "note": "DECEMBER 31",
        "added": [
            "Added auto tool syntax repair support parallel calling."
        ],
        "changed": [],
        "fixes": []
    },
    "6.14.0": {
        "note": "DECEMBER 30",
        "added": [
            "Added security (HITL) support in SubAgents."
        ],
        "changed": [],
        "fixes": []
    },
    "6.13.0": {
        "note": "DECEMBER 29",
        "added": [],
        "changed": [
            "Improved `WebScrape` anti-bot with human verification popup for captchas."
        ],
        "fixes": []
    },
    "6.12.0": {
        "note": "DECEMBER 27",
        "added": [],
        "changed": [
            "Improved Web scraping tool to retain more semantic information & token accuracy."
        ],
        "fixes": [
            "Anti-bot patches for web scrape tool."
        ]
    },
    "6.11.0": {
        "note": "DECEMBER 27",
        "added": [],
        "changed": [
            "Improved file patching indentation anchoring algorithm to be more accurate to file indentation.",
            "Improved file patching speed and search accuracy."
        ],
        "fixes": [
            "Fixed some UI alignment."
        ]
    },
    "6.10.0": {
        "note": "DECEMBER 26",
        "added": [],
        "changed": [
            "Improved System Prompt efficiency (~350 tokens with tools)."
        ],
        "fixes": [
            "Fixed a globbing error in Agent's Grep tool.",
            "Fixed an issue where AI Search in WebSearch results were getting truncated unintended."
        ]
    },
    "6.9.0": {
        "note": "DECEMBER 25",
        "added": [
            "Added image resolution limit & normalization to `720p` on multimodal reads."
        ],
        "changed": [
            "Improved handling of tool delimiter variations across models.",
            "Improved DSML compatibility.",
            "Updated FluxFlow Companion to `v1.10.3`."
        ],
        "fixes": []
    },
    "6.8.0": {
        "note": "DECEMBER 24",
        "added": [
            "Added delayed startup pre-load for web tools, reducing search times significantly depending on hardware."
        ],
        "changed": [
            "Improved stability."
        ],
        "fixes": []
    },
    "6.7.0": {
        "note": "DECEMBER 23",
        "added": [],
        "changed": [
            "Improved patching Indentation algorithm to retain correct file level indent inside patched block.",
            "Optimized System Prompt to reduce token count by few."
        ],
        "fixes": []
    },
    "6.6.0": {
        "note": "DECEMBER 19",
        "added": [],
        "changed": [],
        "fixes": [
            "Improved messages DB & runtime architecture to remove turn context bugs. Improvements may not be visually noticeable in regular & older sessions but should improve cache hit rates & reduce long context hallucinations in newer sessions."
        ]
    },
    "6.5.0": {
        "note": "DECEMBER 19",
        "added": [],
        "changed": [
            "Improved stability with DSML translation."
        ],
        "fixes": [
            "Fix turn context counting logic when DSML blocks appear mid-context."
        ]
    },
    "6.4.0": {
        "note": "DECEMBER 19",
        "added": [],
        "changed": [
            "Improved DSML compatibility for DeepSeek *[Experimental]*."
        ],
        "fixes": []
    },
    "6.3.0": {
        "note": "DECEMBER 18",
        "added": [],
        "changed": [
            "Removed provider support 'InferX' due to shutdown."
        ],
        "fixes": []
    },
    "6.2.0": {
        "note": "DECEMBER 18",
        "added": [
            "*[EXPERIMENTAL]* Better stability with DeepSeek models by adding compatibility layer for `DeepSeek Markup Language` (`DSML`).",
            "Added runtime tool syntax repairing to improve tool success rates in few cases."
        ],
        "changed": [
            "Improved the agent loop termination logic.",
            "Improved startup performance for web tools.",
            "Improved CLI Code Review."
        ],
        "fixes": []
    },
    "6.1.0": {
        "note": "DECEMBER 17",
        "added": [
            "Added disk persistence to SubAgent context."
        ],
        "changed": [],
        "fixes": []
    },
    "6.0.0": {
        "note": "DECEMBER 12. Ran out of fingers & memory for counting higher patch numbers.",
        "added": [],
        "changed": [
            "Removed fuzzy runtime Shell CWD lock to security policy prompting."
        ],
        "fixes": [
            "This change helps mitigate false positives with genuine commands."
        ]
    }
}
