// Scan logic shared by the Worker (Cloudflare Browser Run) and the local
// Node test harness (puppeteer-core). Takes a puppeteer Browser.
import { extractBrand } from '../public/extract.js';
import { isBlockedHost } from './guard.js';

const PAGE_TIMEOUT = 15000;

export async function runScan(browser, target, { allowHost = () => false, postPath = null } = {}) {
  const blocked = h => !allowHost(h) && isBlockedHost(h);
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36 brand-scanner-demo');

  // SSRF guard for every request the page makes, including redirects.
  await page.setRequestInterception(true);
  page.on('request', req => {
    let u;
    try { u = new URL(req.url()); } catch { return req.abort(); }
    if (!/^(https?|data|blob):$/.test(u.protocol) || (u.hostname && blocked(u.hostname))) return req.abort();
    if (['media', 'websocket'].includes(req.resourceType())) return req.abort();
    req.continue();
  });

  const home = await visit(page, target.href, blocked);
  const screenshot = 'data:image/jpeg;base64,' + await page.screenshot({ type: 'jpeg', quality: 55, encoding: 'base64' });
  let postUrl = postPath ? new URL(postPath, target).href : await page.evaluate(findPost);

  // Welcome walls (Substack's home page is one) hide the real theme. The
  // archive page shows the site's own buttons and links to posts.
  let archive = null;
  if (home.platform === 'Substack' || (home.counts.buttons === 0 && home.counts.paragraphs < 3)) {
    archive = await visit(page, new URL('/archive', target).href, blocked).catch(() => null);
    if (archive && archive.counts.buttons === 0 && archive.counts.headings <= home.counts.headings) archive = null;
    if (archive && !postPath) postUrl = (await page.evaluate(findPost)) || postUrl;
  }

  // A post page has the real link and reading styles; home pages often don't.
  const post = postUrl && !blocked(new URL(postUrl).hostname) ? await visit(page, postUrl, blocked).catch(() => null) : null;

  return { ...merge(home, archive, post), screenshot, read_archive: !!archive };
}

// Runs in the page: the best link to one post.
function findPost() {
  const origin = location.origin;
  const path = h => new URL(h).pathname;
  const links = sel => [...document.querySelectorAll(sel)]
    .filter(a => a.href.startsWith(origin) && !a.href.includes('#') && a.href !== origin + '/')
    .map(a => a.href)
    .filter(h => !/\/(t|tag|tags|category|categories|author|authors|topics?|section)\//.test(path(h)));
  const looksLikePost = h => /\/(p|posts?|articles?|blog|\d{4})\/|\/(article|post)[^/]*$/.test(path(h));
  // Headline links first: on almost every publication they lead to a post.
  const headline = links('h1 a[href], h2 a[href], h3 a[href], article a[href], [class*="post"] a[href]');
  return headline.find(looksLikePost) || links('a[href]').find(looksLikePost) || headline[0] || null;
}

async function visit(page, href, blocked) {
  const res = await page.goto(href, { waitUntil: 'load', timeout: PAGE_TIMEOUT }).catch(e => {
    if (!/timeout/i.test(e.message)) throw e; // slow trackers: measure what rendered
    return null;
  });
  // Never measure an error page: Chrome's own 404 screen has a blue button.
  if (res && res.status() >= 400) throw new Error(`the page answered ${res.status()}`);
  if (blocked(new URL(page.url()).hostname)) throw new Error('redirected to a blocked address');
  // Give late scripts a moment to render, without waiting on every tracker.
  await page.waitForNetworkIdle({ idleTime: 400, timeout: 2500 }).catch(() => {});
  if (await dismissWalls(page)) await new Promise(r => setTimeout(r, 600));
  await page.evaluate(() => document.fonts.ready);
  // Some sites sit behind a loading screen for a few seconds. If nothing
  // readable is on the page yet, wait and measure again.
  let brand = await page.evaluate(extractBrand);
  for (let i = 0; i < 5 && !brand.text && !brand.heading_font; i++) {
    await new Promise(r => setTimeout(r, 1500));
    brand = await page.evaluate(extractBrand);
  }
  return brand;
}

// Close consent and subscribe walls the way a reader would. True if it clicked.
async function dismissWalls(page) {
  const clicked = await page.evaluate(() => {
    const words = /^(accept|accept all|agree|i agree|ok|got it|allow all|no thanks|maybe later|continue reading|let me read it first|close|dismiss|×|✕)$/i;
    let n = 0;
    for (const s of document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog, [class*="cookie"], [class*="consent"], [id*="cookie"], [id*="consent"], [class*="modal"], [class*="popup"]')) {
      const b = [...s.querySelectorAll('button, a, [role="button"]')].find(b => words.test((b.textContent || b.getAttribute('aria-label') || '').trim()));
      if (b) { b.click(); n++; }
    }
    return n > 0;
  }).catch(() => false);
  await page.keyboard.press('Escape').catch(() => {});
  return clicked;
}

// One result from up to three pages. Identity and screenshot come from the
// home page, buttons from the first page that has them (archive, home, post),
// reading styles from the first page with readable text (post, archive, home).
function merge(home, archive, post) {
  const pages = [home, archive, post].filter(Boolean);
  const first = (order, test) => order.filter(Boolean).find(test);
  const buttons = first([archive, home, post], p => p.primary) || home;
  const reading = first([post, archive, home], p => p.counts.paragraphs > 0 && p.text) || archive || home;
  const firstValue = (order, k) => first(order, p => p[k])?.[k] ?? null;

  const out = {
    ...home,
    pages: pages.map(p => p.source),
    background: reading.background,
    text: reading.text,
    body_font: reading.body_font,
    primary: buttons.primary,
    text_on_primary: buttons.text_on_primary,
    radius_px: buttons.radius_px,
    button_font: buttons.button_font,
    heading_font: firstValue([archive, home, post], 'heading_font'),
    link: firstValue([post, archive, home], 'link'),
    link_decoration: firstValue([post, archive, home], 'link_decoration'),
    border: firstValue([archive, home, post], 'border'),
    counts: { ...reading.counts, buttons: buttons.counts.buttons, overlays: Math.max(...pages.map(p => p.counts.overlays)) },
  };
  const taken = [out.primary, out.link, out.text, out.background];
  out.accents = [...new Set(pages.slice().reverse().flatMap(p => p.accents))].filter(h => !taken.includes(h));
  return out;
}
