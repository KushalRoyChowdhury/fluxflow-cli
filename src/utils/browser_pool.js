import puppeteer from 'puppeteer';
import { getPuppeteerConfig } from './puppeteer_helper.js';

const IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes

let browserInstance = null;
let launchPromise = null;
let idleTimer = null;
let activeUsers = 0;

async function launch() {
    const cfg = getPuppeteerConfig();
    const browser = await puppeteer.launch({
        ...(cfg.browser ? { browser: cfg.browser } : {}),
        headless: true,
        executablePath: cfg.executablePath || undefined,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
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

export async function acquireBrowser() {
    clearIdleTimer();
    activeUsers++;

    try {
        let browser = browserInstance;

        if (!browser || !browser.connected) {
            if (!launchPromise) {
                browserInstance = null;
                launchPromise = launch()
                    .then((b) => {
                        browserInstance = b;
                        return b;
                    })
                    .catch((err) => {
                        browserInstance = null;
                        launchPromise = null;
                        throw err;
                    });
            }
            browser = await launchPromise;
            launchPromise = null;
        }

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
