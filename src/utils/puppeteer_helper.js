import os from 'os';
import { execFileSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_CHROME_VERSION = '159.0.8154.107';
const DEFAULT_CACHE_DIR = path.join(os.homedir(), '.cache', 'puppeteer');

/**
 * Programmatically resolves the Chrome/Chromium executable path.
 * Checks default Puppeteer cache directory and fallback version 148.0.7778.178.
 *
 * @returns {object} { executablePath: string | undefined, cacheDirectory: string | undefined }
 */
export function getPuppeteerConfig() {
    const platform = os.platform();
    const arch = os.arch();

    let pptrPlatform = '';
    let execName = '';
    let subDir = '';

    if (platform === 'win32') {
        pptrPlatform = arch === 'x64' ? 'win64' : 'win32';
        execName = 'chrome.exe';
        subDir = `chrome-${pptrPlatform}`;
    } else if (platform === 'darwin') {
        pptrPlatform = arch === 'arm64' ? 'mac_arm' : 'mac';
        const archSuffix = arch === 'arm64' ? 'arm64' : 'x64';
        execName = 'Google Chrome.app/Contents/MacOS/Google Chrome';
        subDir = `chrome-mac-${archSuffix}`;
    } else if (platform === 'linux') {
        pptrPlatform = 'linux';
        execName = 'chrome';
        subDir = 'chrome-linux64';
    } else {
        return {};
    }

    try {
        const cacheDir = process.env.PUPPETEER_CACHE_DIR || DEFAULT_CACHE_DIR;
        const version = DEFAULT_CHROME_VERSION;

        process.env.PUPPETEER_CACHE_DIR = cacheDir;

        const expectedPath = path.join(
            cacheDir,
            'chrome',
            `${pptrPlatform}-${version}`,
            subDir,
            execName
        );

        if (fs.existsSync(expectedPath)) {
            return {
                executablePath: expectedPath,
                cacheDirectory: cacheDir
            };
        }

        // Fallback: Recursively search the cache directory for the executable
        // Prioritize paths containing the target version if specified
        const findExecutable = (dir) => {
            if (!fs.existsSync(dir)) return null;
            try {
                const files = fs.readdirSync(dir);
                const dirsToSearch = [];

                for (const file of files) {
                    const fullPath = path.join(dir, file);
                    let stat;
                    try {
                        stat = fs.statSync(fullPath);
                    } catch (e) {
                        continue; // Skip inaccessible files/symlinks
                    }

                    if (stat.isDirectory()) {
                        dirsToSearch.push(fullPath);
                    } else if (file.toLowerCase() === execName.toLowerCase()) {
                        // A legitimate Chrome binary is multi-MB. A truncated/interrupted
                        // download is tiny and causes an opaque "spawn UNKNOWN" on launch.
                        // Reject suspiciously small candidates so we never spawn garbage.
                        if (stat.size > 1024 * 1024) {
                            // If a version is pinned, prefer a path containing the version string
                            if (!version || fullPath.includes(version)) {
                                return fullPath;
                            }
                        }
                    }
                }

                // First search directories that match the version
                if (version) {
                    for (const d of dirsToSearch) {
                        if (d.includes(version)) {
                            const found = findExecutable(d);
                            if (found) return found;
                        }
                    }
                }

                // Otherwise search remaining directories
                for (const d of dirsToSearch) {
                    if (!version || !d.includes(version)) {
                        const found = findExecutable(d);
                        if (found) return found;
                    }
                }
            } catch (e) {
                // Ignore directory read errors
            }
            return null;
        };

        const foundPath = findExecutable(cacheDir);
        if (foundPath) {
            return {
                executablePath: foundPath,
                cacheDirectory: cacheDir
            };
        }
    } catch (error) {
        // Fall back to default puppeteer discovery
    }

    return findSystemBrowser();
}

/**
 * Last resort: locate an already-installed browser on the system
 * (Chrome → Edge → Firefox) so we can skip the ~500MB download.
 * @returns {object} { executablePath: string, source: 'system' } or {}
 */
function findSystemBrowser() {
    const platform = os.platform();
    const candidates = [];

    if (platform === 'win32') {
        const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
        const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        candidates.push(
            path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(pf, 'Mozilla Firefox', 'firefox.exe'),
            path.join(pf86, 'Mozilla Firefox', 'firefox.exe')
        );
    } else if (platform === 'darwin') {
        candidates.push(
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Firefox.app/Contents/MacOS/firefox'
        );
    } else if (platform === 'linux') {
        for (const bin of ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'microsoft-edge-stable', 'firefox']) {
            try {
                const found = execFileSync('which', [bin], { encoding: 'utf8' }).trim();
                if (found) candidates.push(found);
            } catch (e) { /* not installed */ }
        }
    }

    for (const exe of candidates) {
        try {
            const stat = fs.existsSync(exe) && fs.statSync(exe);
            if (stat && stat.isFile() && stat.size > 1024 * 1024) {
                const base = path.basename(exe).toLowerCase();
                const config = { executablePath: exe, source: 'system' };
                if (base === 'firefox' || base === 'firefox.exe') {
                    config.browser = 'firefox';
                }
                return config;
            }
        } catch (e) { /* next candidate */ }
    }
    return {};
}

/**
 * Exact install command (with pinned version) for when NO browser — cached or system — exists.
 * Passed to the model/user so they can install the precise version expected by the tools.
 * @returns {string}
 */
export function getInstallCommand() {
    return 'npx @puppeteer/browsers install chrome@159.0.8154.107';
}

/**
 * Standard note shown when falling back to curl (no JS hydration).
 * @returns {string}
 */
export function getNoBrowserNote() {
    return `Note: No usable installed browser found (cache empty, no system Chrome/Edge/Firefox). Used raw curl fallback — NO JS hydration, dynamic pages may look broken. If JS rendering is needed, run: ${getInstallCommand()}`;
}
