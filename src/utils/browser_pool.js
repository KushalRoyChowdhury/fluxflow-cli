import puppeteer from 'puppeteer';
import { getPuppeteerConfig } from './puppeteer_helper.js';
import { CHROME_DIR } from './paths.js'

// Avoid rebrowser-patches' detectable binding handshake fallback when looking up
// the page execution context ID; our tools only access standard DOM APIs.
if (!process.env.REBROWSER_PATCHES_RUNTIME_FIX_MODE) {
    process.env.REBROWSER_PATCHES_RUNTIME_FIX_MODE = 'alwaysIsolated';
}

const IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes

// Default (unset or anything other than 'false'): auto-start 3s after module load and
// keep the browser alive in the background until the main process exits.
// Set PERSISTENT_BROWSER='false' to restore lazy start on first hit + 60m idle TTL.
const PERSISTENT_BROWSER = process.env.PERSISTENT_BROWSER !== 'false';
const AUTO_START_DELAY_MS = 3000;

let browserInstance = null;
let launchPromise = null;
let idleTimer = null;
let activeUsers = 0;
let currentHeadless = true;

async function launch(headless = currentHeadless) {
    const cfg = getPuppeteerConfig();
    const browser = await puppeteer.launch({
        ...(cfg.browser ? { browser: cfg.browser } : {}),
        headless,
        ...(headless ? {} : { defaultViewport: null }),
        executablePath: cfg.executablePath || undefined,
        userDataDir: `${CHROME_DIR}`,
        ignoreDefaultArgs: ['--enable-automation'], // Stops the default snitch flag
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-blink-features=AutomationControlled', // Hides navigator.webdriver
            ...(headless ? ['--window-size=1366,768'] : ['--start-maximized']),
            '--hide-crash-restore-bubble',
            '--disable-session-crashed-bubble'
        ]
    });

    // Self-heal: if the cached browser dies, drop it so the next call relaunches
    browser.on('disconnected', () => {
        if (browserInstance === browser) {
            browserInstance = null;
            launchPromise = null;
            clearIdleTimer();
        }
    });

    return browser;
}

function clearIdleTimer() {
    if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
    }
}

function scheduleIdleClose() {
    clearIdleTimer();
    if (PERSISTENT_BROWSER) return; // persistent mode: never idle-close
    if (activeUsers > 0) return;
    idleTimer = setTimeout(() => {
        idleTimer = null;
        if (activeUsers === 0) teardown();
    }, IDLE_TIMEOUT_MS);
    // Never keep the Node process alive just for the idle countdown
    if (typeof idleTimer.unref === 'function') idleTimer.unref();
}

function teardown() {
    clearIdleTimer();
    const browser = browserInstance;
    browserInstance = null;
    launchPromise = null;
    if (browser) {
        browser.close().catch(() => { /* already gone */ });
    }
}

function ensureBrowser() {
    const existing = browserInstance;
    if (existing && existing.connected) return Promise.resolve(existing);

    if (!launchPromise) {
        browserInstance = null;
        launchPromise = launch()
            .then((b) => {
                browserInstance = b;
                launchPromise = null;
                return b;
            })
            .catch((err) => {
                browserInstance = null;
                launchPromise = null;
                throw err;
            });
    }
    return launchPromise;
}

export async function acquireBrowser() {
    clearIdleTimer();
    activeUsers++;

    try {
        const browser = await ensureBrowser();

        if (!browser || !browser.connected) {
            throw new Error('BROWSER_DISCONNECTED');
        }

        return browser;
    } catch (err) {
        activeUsers = Math.max(0, activeUsers - 1);
        if (activeUsers === 0) scheduleIdleClose();
        throw err;
    }
}

export function releaseBrowser() {
    activeUsers = Math.max(0, activeUsers - 1);
    if (activeUsers === 0) scheduleIdleClose();
}

export async function closePage(page) {
    if (!page) return;
    try {
        if (!page.isClosed()) await page.close();
    } catch { /* page already gone */ }
}

export async function withBrowserPage(fn) {
    const browser = await acquireBrowser();
    let page = null;
    try {
        page = await browser.newPage();
        return await fn(page, browser);
    } finally {
        await closePage(page);
        releaseBrowser();
    }
}

export async function shutdownBrowser() {
    teardown();
}

export async function relaunchBrowser(headless) {
    clearIdleTimer();
    const oldBrowser = browserInstance;
    browserInstance = null;
    launchPromise = null;
    currentHeadless = headless;

    if (oldBrowser) {
        const forceKill = () => {
            try {
                const proc = oldBrowser.process();
                if (proc && !proc.killed) proc.kill('SIGKILL');
            } catch { /* already gone */ }
        };
        try {
            await Promise.race([
                oldBrowser.close(),
                new Promise((_, reject) => setTimeout(() => reject(new Error('CLOSE_TIMEOUT')), 3000))
            ]);
        } catch {
            forceKill();
        }
    }

    launchPromise = launch(headless)
        .then((b) => {
            browserInstance = b;
            launchPromise = null;
            return b;
        })
        .catch((err) => {
            browserInstance = null;
            launchPromise = null;
            throw err;
        });

    return launchPromise;
}

export function relaunchHeadful() {
    return relaunchBrowser(false);
}

export function relaunchHeadless() {
    return relaunchBrowser(true);
}

// Persistent mode: warm the browser up 3s after module load and keep it alive.
if (PERSISTENT_BROWSER) {
    const autoStartTimer = setTimeout(() => {
        ensureBrowser().catch((err) => {
            console.error('[browser_pool] auto-start failed:', err?.message || err);
        });
    }, AUTO_START_DELAY_MS);
    // Never keep the Node process alive just for the auto-start countdown
    if (typeof autoStartTimer.unref === 'function') autoStartTimer.unref();
}

// Best-effort synchronous cleanup so Chromium does not outlive the process
process.once('exit', () => {
    const browser = browserInstance;
    if (browser) {
        try {
            const proc = browser.process();
            if (proc) proc.kill();
        } catch { /* ignore */ }
    }
});
