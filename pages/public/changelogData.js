export const stableVersions = ["999.999.999"]

// Lazy chunked loader — each major version's data is a separate small file,
// fetched over the network individually (newest chunks resolve first).
const CHUNKS = ['./changelogData_v6.js', './changelogData_v5.js', './changelogData_v4.js', './changelogData_v3.js', './changelogData_v2.js', './changelogData_v1.js'];

export const changelogData = {};

for await (const chunk of CHUNKS.map(p => import(/* @vite-ignore */ p))) {
    for (const mod of Object.values(chunk)) {
        if (typeof mod === 'object' && mod !== null) Object.assign(changelogData, mod);
    }
}
 