import { execFile } from 'child_process';
import { promisify } from 'util';
import { acquireBrowser, releaseBrowser, closePage, relaunchHeadful, relaunchHeadless } from '../utils/browser_pool.js';
const execFileAsync = promisify(execFile);
import fs from 'fs';
import path from 'path';
import TurndownService from 'turndown';
import { LOGS_DIR } from '../utils/paths.js';
import { getPuppeteerConfig, getNoBrowserNote, getInstallCommand } from '../utils/puppeteer_helper.js';
import { gfm } from 'turndown-plugin-gfm';

/**
 * Converts Turndown's default 4-space list indentation and `*   ` markers
 * to 2-space indentation (`* ` + 2-space indent) outside fenced code blocks.
 */
function normalizeListIndentation(md) {
    let inCodeFence = false;
    return md.split('\n').map(line => {
        const trimmed = line.trimStart();
        if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
            inCodeFence = !inCodeFence;
            return line;
        }
        if (inCodeFence) return line;
        return line
            .replace(/^( {4})+/, m => '  '.repeat(m.length / 4))
            .replace(/^( *)\*   /, '$1* ');
    }).join('\n');
}

/**
 * Removes markdown headings (e.g. collapsed footer/FAQ accordions) that have
 * no body content or deeper subheadings before the next same-or-higher-level heading.
 */
function removeEmptyHeadings(md) {
    let lines = md.split('\n');
    let removed;
    do {
        removed = false;
        let inCodeFence = false;
        const inFence = new Array(lines.length).fill(false);
        for (let i = 0; i < lines.length; i++) {
            const trimmed = lines[i].trimStart();
            if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
                inCodeFence = !inCodeFence;
                inFence[i] = true;
            } else {
                inFence[i] = inCodeFence;
            }
        }

        const nextLines = [];
        for (let i = 0; i < lines.length; i++) {
            const match = !inFence[i] && lines[i].match(/^(#{1,6})\s+\S/);
            if (match) {
                const level = match[1].length;
                let j = i + 1;
                while (j < lines.length && lines[j].trim() === '') j++;
                const nextMatch = j < lines.length && !inFence[j] && lines[j].match(/^(#{1,6})\s+\S/);
                if (j >= lines.length || (nextMatch && nextMatch[1].length <= level)) {
                    removed = true;
                    continue;
                }
            }
            nextLines.push(lines[i]);
        }
        lines = nextLines;
    } while (removed);

    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Advanced Web Scraping Tool (Puppeteer Powered)
 * Uses a full Chromium instance to handle JS-heavy pages and single-page apps.
 */
export const web_scrape = async (args) => {
    let rawUrl = args;
    if (typeof args === 'object' && args !== null) {
        rawUrl = args.url || args.targetUrl || args.href || '';
    } else if (typeof args === 'string') {
        const urlMatch = args.match(/url\s*=\s*["'](.*)["']/);
        rawUrl = urlMatch ? urlMatch[1] : args;
    }

    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!url) {
        return "ERROR: No target URL provided.";
    }

    const maxRetries = 3;
    let lastError = null;

    // No browser anywhere? Degrade to curl for raw, non-hydrated HTML.
    if (!getPuppeteerConfig().executablePath) {
        try {
            const { stdout: html } = await execFileAsync(
                'curl',
                ['-sL', '-A', `Mozilla/5.0 (Windows NT 10.0; Win64; x64)`, url.replace(/"/g, '')],
                { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, timeout: 30000 }
            );
            return `${getNoBrowserNote()}\n\nRaw HTML (curl fallback, NO JS hydration) from [${url}]:\n\n${html.substring(0, 50000)}`;
        } catch (curlErr) {
            return `${getNoBrowserNote()}\n\nERROR: curl fallback also failed: ${curlErr.message}\nTo enable JS-rendered scraping, run: ${getInstallCommand()}`;
        }
    }

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        let browser = null;
        let page = null;
        let isHeadful = false;
        try {
            // 1. Borrow the shared, warm browser
            browser = await acquireBrowser();

            page = await browser.newPage();
            await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Safari/537.36');

            // 2. Set Viewport (let Chromium report its native User-Agent & Client Hints)
            await page.setViewport({ width: 1920, height: 1440 });

            // 3. Jitter Delay
            const jitter = attempt === 1 ? Math.random() * 1000 + 500 : Math.random() * 2000 + 1000;
            await new Promise(r => setTimeout(r, jitter));

            // 4. Navigate and Wait for Hydration
            await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });

            // 5. Deep Hydration Delay: Wait an additional 1s flat before reading data
            await new Promise(r => setTimeout(r, 1000));

            // 5.5. If we hit a bot/challenge interstitial, relaunch headful with the same profile
            const detectChallenge = () => {
                const title = (document.title || '').toLowerCase();
                const href = (window.location.href || '').toLowerCase();
                const titleHits = [
                    'just a moment',
                    'attention required',
                    'checking your browser',
                    'access denied',
                    'verify you are human',
                    'are you a robot',
                    'robot or human',
                    'pardon our interruption',
                    'security check',
                    'ddos-guard',
                    'bot verification'
                ];
                if (titleHits.some(t => title.includes(t))) return true;

                const urlHits = ['/sorry/', '/cdn-cgi/challenge-platform', '/captcha', '/checkpoint/'];
                if (urlHits.some(u => href.includes(u))) return true;

                const domSelectors = [
                    '#challenge-running',
                    '#challenge-form',
                    '#cf-challenge-running',
                    '.cf-turnstile',
                    '#px-captcha',
                    '#px-captcha-wrapper',
                    '[id*="px-captcha"]',
                    '[class*="px-captcha"]',
                    '#amzn-captcha',
                    'iframe[src*="recaptcha"]',
                    'iframe[src*="hcaptcha"]',
                    'iframe[src*="challenges.cloudflare.com"]',
                    'iframe[src*="px-cloud"]',
                    'iframe[src*="perimeterx"]',
                    'iframe[src*="arkoselabs"]',
                    'iframe[src*="funcaptcha"]',
                    'iframe[src*="geetest"]',
                    'iframe[src*="datadome"]'
                ];
                const isVisible = (el) => {
                    const style = window.getComputedStyle(el);
                    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
                    const rect = el.getBoundingClientRect();
                    return rect.width > 0 && rect.height > 0;
                };
                if (domSelectors.some(sel => Array.from(document.querySelectorAll(sel)).some(isVisible))) return true;

                // Body-text check for short interstitial pages (e.g. PerimeterX Press & Hold,
                // where the widget itself may live inside a Shadow DOM or cross-origin iframe).
                const bodyText = (document.body?.innerText || '').trim().toLowerCase();
                if (bodyText && bodyText.length < 1500) {
                    const bodyHits = [
                        'press & hold',
                        'press and hold',
                        'confirm you are a human',
                        'verify you are human',
                        'verify you are a human',
                        'not a bot',
                        'are you a robot',
                        'robot or human',
                        'access to this page has been denied',
                        'before we continue',
                        'checking your browser',
                        'human verification',
                        'complete the security check',
                        'please enable js and disable any ad blocker'
                    ];
                    if (bodyHits.some(b => bodyText.includes(b))) return true;
                }

                return false;
            };

            if (await page.evaluate(detectChallenge)) {
                await closePage(page);
                browser = await relaunchHeadful();
                isHeadful = true;

                page = await browser.newPage();
                await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.8154.107 Safari/537.36');

                // Attach close/disconnect listeners before navigating so closing the tab
                // or browser during initial load fails immediately instead of hanging.
                let closed = false;
                let closeReason = null;
                let rejectClosed;
                const closedPromise = new Promise((_, reject) => {
                    rejectClosed = reject;
                });
                closedPromise.catch(() => {});

                const onDisconnect = () => {
                    if (closed) return;
                    closed = true;
                    closeReason = new Error('Browser disconnected');
                    rejectClosed(closeReason);
                };
                const onClose = () => {
                    if (closed) return;
                    closed = true;
                    closeReason = new Error('Target closed');
                    rejectClosed(closeReason);
                };

                browser.once('disconnected', onDisconnect);
                page.once('close', onClose);

                try {
                    // Use domcontentloaded instead of networkidle2 so challenge pages with
                    // persistent requests/websockets don't stall forever.
                    try {
                        await Promise.race([
                            page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }),
                            closedPromise
                        ]);
                    } catch (navErr) {
                        const msg = navErr?.message || '';
                        if (closed || page.isClosed() || !browser.connected || /(target closed|session closed|browser has been closed|disconnected)/i.test(msg)) {
                            throw closeReason || navErr;
                        }
                        // Slow navigation timeout on an interactive challenge page: proceed to polling.
                    }

                    // Poll from Node instead of page.waitForFunction so we survive navigations,
                    // redirects, throttled RAF in background tabs, and isolated context churn.
                    // Require several consecutive clear polls after the page finishes loading so
                    // late-mounting challenges (like PerimeterX "Press & Hold") never cause the
                    // headful window to close prematurely right after domcontentloaded.
                    const REQUIRED_CLEAR_POLLS = 4; // 4 * 750ms = 3s continuously clear
                    let clearStreak = 0;

                    while (true) {
                        if (closed || page.isClosed() || !browser.connected) {
                            throw closeReason || new Error('Target closed');
                        }

                        let state = { challenged: false, ready: false, hasBody: false };
                        try {
                            const challenged = await Promise.race([
                                page.evaluate(detectChallenge),
                                closedPromise
                            ]);
                            const docState = await Promise.race([
                                page.evaluate(() => ({
                                    ready: document.readyState === 'complete' || document.readyState === 'interactive',
                                    hasBody: Boolean(document.body && document.body.innerText.trim().length > 0)
                                })),
                                closedPromise
                            ]);
                            state = {
                                challenged: Boolean(challenged),
                                ready: Boolean(docState?.ready),
                                hasBody: Boolean(docState?.hasBody)
                            };
                        } catch (evalErr) {
                            const msg = evalErr?.message || '';
                            if (closed || page.isClosed() || !browser.connected || /(target closed|session closed|browser has been closed|disconnected)/i.test(msg)) {
                                throw closeReason || evalErr;
                            }
                            // Transient context error while the challenge page redirects — reset and keep polling.
                            clearStreak = 0;
                            await new Promise(r => setTimeout(r, 750));
                            continue;
                        }

                        if (!state.challenged && state.ready && state.hasBody) {
                            clearStreak++;
                            if (clearStreak >= REQUIRED_CLEAR_POLLS) {
                                break;
                            }
                        } else {
                            clearStreak = 0;
                        }

                        await new Promise(r => setTimeout(r, 750));
                    }

                    await Promise.race([
                        new Promise(r => setTimeout(r, 1000)),
                        closedPromise
                    ]);
                } finally {
                    browser.off('disconnected', onDisconnect);
                    page.off('close', onClose);
                }
            }

            // 6. Deep Semantic Extraction: High-signal HTML
            let htmlContent = await page.evaluate(() => {
                // 0. Remove hidden and aria-hidden elements while styles are still intact
                //    (preserve collapsed accordion/tab panels like FAQs that are hidden until expanded)
                const isExpandablePanel = (el) => {
                    if (el.matches('[role="region"][aria-labelledby], [role="tabpanel"]')) return true;
                    if (el.id) {
                        try {
                            if (document.querySelector(`[aria-expanded="false"][aria-controls="${CSS.escape(el.id)}"]`)) {
                                return true;
                            }
                        } catch { /* ignore invalid selector */ }
                    }
                    return false;
                };

                document.body.querySelectorAll('*').forEach(el => {
                    if (!el.isConnected) return;
                    if (el.getAttribute('aria-hidden') === 'true') {
                        el.remove();
                        return;
                    }
                    if (isExpandablePanel(el)) return;
                    if (el.hasAttribute('hidden')) {
                        el.remove();
                        return;
                    }
                    const style = window.getComputedStyle(el);
                    if (style.display === 'none') {
                        el.remove();
                    } else if (style.visibility === 'hidden') {
                        const hasVisibleChild = Array.from(el.querySelectorAll('*')).some(
                            child => window.getComputedStyle(child).visibility === 'visible'
                        );
                        if (!hasVisibleChild) el.remove();
                    }
                });

                // 1. Remove cookie consent banners / CMP dialogs (before stripping styles/attributes)
                const cmpSelectors = [
                    '#onetrust-banner-sdk', '#onetrust-consent-sdk', '.onetrust-pc-dark-filter',
                    '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay',
                    '#cookie-law-info-bar', '.cli-modal-backdrop',
                    '#truste-consent-track', '#consent_blackbar',
                    '.qc-cmp2-container', '#didomi-host', '#didomi-popup',
                    '.osano-cm-window', '.klaro .cookie-modal', '.klaro .cookie-notice',
                    '.cky-consent-container', '.cky-modal', '#cmplz-cookiebanner-container',
                    '[data-testid*="cookie" i]', '[aria-label*="cookie" i][role="dialog"]',
                    '[aria-label*="consent" i][role="dialog"]'
                ];
                document.querySelectorAll(cmpSelectors.join(', ')).forEach(el => el.remove());

                const cookieTextRe = /(cookie\s*(settings|preferences|policy|notice|consent|banner)|we use cookies|accept all cookies|reject all|manage (your )?cookies)/i;
                const cookieActionRe = /\b(accept|reject|decline|customize|manage|agree|allow|save preferences)\b/i;
                document.body.querySelectorAll('div, section, aside, form, footer, [role="dialog"], [role="alertdialog"]').forEach(el => {
                    if (!el.isConnected) return;
                    if (el.querySelector('main, article, h1, table')) return;
                    const text = (el.innerText || '').trim();
                    if (!text || text.length > 1500) return;
                    if (!cookieTextRe.test(text)) return;

                    const pos = window.getComputedStyle(el).position;
                    const attrHint = `${el.id} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('data-testid') || ''}`;
                    const isOverlayOrDialog = pos === 'fixed' || pos === 'sticky' || el.getAttribute('role') === 'dialog' || el.getAttribute('role') === 'alertdialog' || el.getAttribute('aria-modal') === 'true' || /cookie|consent|gdpr|ccpa/i.test(attrHint);
                    const hasActionControl = Array.from(el.querySelectorAll('button, a, [role="button"]')).some(btn => cookieActionRe.test(btn.innerText || ''));

                    if (isOverlayOrDialog || hasActionControl) {
                        el.remove();
                    }
                });

                // 2. Inject separators between CSS block/flex/inline-block siblings before <style> is removed and <div>/<span> are unwrapped
                const blockDisplays = new Set(['block', 'flex', 'grid', 'list-item', 'table', 'table-row']);
                const inlineBlockDisplays = new Set(['inline-block', 'inline-flex', 'inline-grid']);
                Array.from(document.body.querySelectorAll('div, span, a, button')).forEach(el => {
                    if (!el.isConnected || !el.parentNode || el.closest('pre, code')) return;
                    const text = (el.innerText || '').trim();
                    if (!text || /[“"‘'(\[]$/.test(text)) return;
                    const next = el.nextSibling;
                    if (!next) return;
                    const hasMeaningfulNext = Boolean(
                        el.nextElementSibling ||
                        (next.nodeType === Node.TEXT_NODE && next.textContent.trim())
                    );
                    if (!hasMeaningfulNext) return;
                    if (next.nodeType === Node.TEXT_NODE && /^\s/.test(next.textContent)) return;
                    const nextText = (next.textContent || '').trimStart();
                    if (/^[”"’').,;:!?\]%]/.test(nextText)) return;

                    const display = window.getComputedStyle(el).display;
                    if (blockDisplays.has(display)) {
                        const sep = el.closest('td, th') ? ' ' : (el.tagName === 'DIV' || el.tagName === 'SPAN' ? '\n\n' : '');
                        if (sep) el.after(document.createTextNode(sep));
                    } else if (inlineBlockDisplays.has(display)) {
                        el.after(document.createTextNode(' '));
                    }
                });

                // 3. Remove absolute junk (Keeping navigation, headers, footers, buttons for CTAs, but removing images as they are token-heavy)
                const junk = document.querySelectorAll('script, style, noscript, svg, canvas, iframe, ad, .ads, link, meta, img');
                junk.forEach(el => el.remove());

                // Remove accessibility skip links and unlinked nav/header dropdown trigger buttons
                document.body.querySelectorAll('a[href^="#"]').forEach(a => {
                    if (/^skip\s+to\s+/i.test((a.innerText || '').trim())) a.remove();
                });
                document.body.querySelectorAll('nav button, header button').forEach(btn => {
                    if (!btn.querySelector('a')) btn.remove();
                });

                // 2. Strip comments
                const iterator = document.createNodeIterator(document.body, NodeFilter.SHOW_COMMENT);
                let currentNode;
                while (currentNode = iterator.nextNode()) {
                    currentNode.remove();
                }

                // 3. Process all elements
                const allElements = document.querySelectorAll('*');
                allElements.forEach(el => {
                    // Strip all attributes except 'href' and 'src'
                    const attributes = el.attributes;
                    for (let i = attributes.length - 1; i >= 0; i--) {
                        const attrName = attributes[i].name;
                        if (attrName !== 'href' && attrName !== 'src') {
                            el.removeAttribute(attrName);
                        }
                    }
                });

                // Unwrap all <div> and <span> tags entirely
                while (document.querySelector('div, span')) {
                    document.querySelectorAll('div, span').forEach(el => {
                        if (el.parentNode) {
                            el.replaceWith(...el.childNodes);
                        }
                    });
                }

                // Replace <br> elements with \n\n text nodes
                document.querySelectorAll('br').forEach(br => {
                    br.replaceWith(document.createTextNode('\n\n'));
                });

                // 4. Prune empty elements (preserve structural table cells so column alignment stays intact)
                const pruneEmpty = () => {
                    let found = false;
                    document.body.querySelectorAll('*').forEach(el => {
                        if (el.tagName === 'TD' || el.tagName === 'TH') return;
                        if (el.childNodes.length === 0 && !el.innerText.trim()) {
                            el.remove();
                            found = true;
                        }
                    });
                    if (found) pruneEmpty(); // Recursive prune
                };
                pruneEmpty();

                return document.body.innerHTML;
            });

            if (!htmlContent) throw new Error("EMPTY_RENDER_RESULT");

            // 7. Clean and Convert HTML to Markdown
            const cleanedHtml = htmlContent
                .replace(/<br\s*\/?>/gi, '\n\n')
                .replace(/[ \t]+/g, ' ')      // Collapse horizontal whitespace
                .replace(/\n\s+/g, '\n')      // Clean whitespace after newlines
                .replace(/\n{3,}/g, '\n\n')   // Limit consecutive newlines to double newline
                .trim();

            const turndownService = new TurndownService({
                headingStyle: 'atx',
                codeBlockStyle: 'fenced'
            });
            turndownService.use(gfm);
            const rawMarkdown = removeEmptyHeadings(
                normalizeListIndentation(
                    turndownService.turndown(cleanedHtml)
                        .replace(/\.[ \t]*(\n+)/g, '$1')
                        .replace(/\t/g, '  ')
                        .replace(/[ \t]+\n/g, '\n')
                        .replace(/\n{3,}/g, '\n\n')
                )
            );
            const markdown = rawMarkdown.substring(0, 60000);

            await closePage(page);
            if (isHeadful) await relaunchHeadless().catch(() => {});
            if (browser) releaseBrowser();
            browser = null;
            // fs.writeFileSync(`scraped.md`, `Markdown parsed from [${url}]:\n\n${markdown}${rawMarkdown.length > 50000 ? '\n\n[TRUNCATED AT 50K CHARS]' : ''}`);
            return `Markdown parsed from [${url}]:\n\n${markdown}${rawMarkdown.length > 60000 ? '\n\n...Truncated at 60K chars' : ''}`;

        } catch (err) {
            lastError = err;
            const closedDuringHeadful = isHeadful && (
                /(target closed|session closed|browser has been closed|disconnected)/i.test(err?.message || '') ||
                !page || page.isClosed() ||
                !browser || !browser.connected
            );
            await closePage(page);
            if (isHeadful) {
                if (closedDuringHeadful) {
                    relaunchHeadless().catch(() => {});
                } else {
                    await relaunchHeadless().catch(() => {});
                }
            }
            if (browser) releaseBrowser();
            browser = null;
            if (closedDuringHeadful) {
                return "ERROR: Content got blocked by bot detection";
            }
            try {
                const errDir = path.join(LOGS_DIR, "web_tools", "scrape");
                fs.mkdirSync(errDir, { recursive: true });
                const exePath = getPuppeteerConfig().executablePath || '(puppeteer default discovery)';
                fs.writeFileSync(path.join(errDir, "ERROR.txt"), `[${new Date().toISOString()}] ${err.message}\nexecutablePath: ${exePath}\n`);
            } catch { /* logging must never crash the tool */ }
            if (attempt < maxRetries) {
                const backoff = Math.pow(2, attempt) * 1000;
                await new Promise(r => setTimeout(r, backoff));
            }
        }
    }

    return `ERROR: Scrape failed after ${maxRetries + 1} attempts. Last error: ${lastError.message}`;
};
