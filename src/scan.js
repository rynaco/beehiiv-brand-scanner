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

  // 3. SSRF guard for every request the page makes, including redirects.
  await page.setRequestInterception(true);
  page.on('request', req => {
    let h;
    try { h = new URL(req.url()); } catch { return req.abort(); }
    if (!/^(https?|data|blob):$/.test(h.protocol) || (h.hostname && blocked(h.hostname))) return req.abort();
    if (['media', 'websocket'].includes(req.resourceType())) return req.abort();
    req.continue();
  });

  let home = await visit(page, target.href, blocked);
  const shot = await page.screenshot({ type: 'jpeg', quality: 55, encoding: 'base64' });

  // Welcome walls (Substack's home page is one) hide the real theme. The
  // archive page shows the site's own buttons and links to posts.
  if (home.platform === 'Substack' || (home.counts.buttons === 0 && home.counts.paragraphs < 3)) {
    try {
      const archive = await visit(page, new URL('/archive', target).href, blocked);
      if (archive.counts.buttons > 0 || archive.counts.headings > home.counts.headings) {
        home = { ...archive, source: home.source, title: home.title, tagline: home.tagline || archive.tagline,
          socials: home.socials.length ? home.socials : archive.socials,
          notes: [...archive.notes.filter(n => !n.startsWith('No reading text')), 'Home page is a welcome wall, so styles were read from /archive.'] };
      } else {
        await visit(page, target.href, blocked);
      }
    } catch { await visit(page, target.href, blocked).catch(() => {}); }
  }

  // A post page has the real link and reading styles; home pages often don't.
  let article = null;
  const postUrl = postPath ? new URL(postPath, target).href : await page.evaluate(() => {
    const origin = location.origin;
    const same = a => a.href.startsWith(origin) && !a.href.includes('#') && a.href !== origin + '/';
    // Headline links first: on almost every publication they lead to a post.
    const looksLikePost = h => /\/(p|posts?|articles?|blog|\d{4})\/|\/(article|post)[^/]*$/.test(new URL(h).pathname);
    const notListing = h => !/\/(t|tag|tags|category|categories|author|authors|topics?|section)\//.test(new URL(h).pathname);
    const headline = [...document.querySelectorAll('h1 a[href], h2 a[href], h3 a[href], article a[href], [class*="post"] a[href]')].filter(same).map(a => a.href).filter(notListing);
    const all = [...document.querySelectorAll('a[href]')].filter(same).map(a => a.href).filter(notListing);
    return headline.find(looksLikePost) || all.find(looksLikePost) || headline[0] || null;
  });
  if (postUrl && !blocked(new URL(postUrl).hostname)) {
    try { article = await visit(page, postUrl, blocked); } catch { /* home alone is still useful */ }
  }

  const result = merge(home, article);
  result.screenshot = 'data:image/jpeg;base64,' + shot;
  return result;
}

async function visit(page, href, blocked) {
  const res = await page.goto(href, { waitUntil: 'networkidle2', timeout: PAGE_TIMEOUT }).catch(e => {
    if (!/timeout/i.test(e.message)) throw e; // slow trackers: measure what rendered
    return null;
  });
  // Never measure an error page: Chrome's own 404 screen has a blue button.
  if (res && res.status() >= 400) throw new Error(`the page answered ${res.status()}`);
  if (blocked(new URL(page.url()).hostname)) throw new Error('redirected to a blocked address');
  await dismissWalls(page);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  return page.evaluate(extractBrand);
}

// Close consent and subscribe walls the way a reader would.
async function dismissWalls(page) {
  await page.evaluate(() => {
    const words = /^(accept|accept all|agree|i agree|ok|got it|allow all|no thanks|maybe later|continue reading|let me read it first|close|dismiss|×|✕)$/i;
    const scopes = document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog, [class*="cookie"], [class*="consent"], [id*="cookie"], [id*="consent"], [class*="modal"], [class*="popup"]');
    for (const s of scopes) for (const b of s.querySelectorAll('button, a, [role="button"]')) {
      const t = (b.textContent || b.getAttribute('aria-label') || '').trim();
      if (words.test(t)) { b.click(); break; }
    }
  }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await new Promise(r => setTimeout(r, 600));
}

function colorful(h) {
  if (!/^#[0-9a-f]{6}$/i.test(h || '')) return false;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  return s > 0.35 && l > 0.12 && l < 0.9;
}

// Home gives buttons, logo and identity; the article gives reading styles.
function merge(home, art) {
  if (!art) return { ...home, pages: [home.source] };
  const pick = (a, b) => (a && a !== 'not found' && a !== 'none on site' ? a : b);
  const out = { ...home, pages: [home.source, art.source] };
  const readable = art.counts.paragraphs >= 1 && !!art.text;
  if (readable) {
    out.background = art.background;
    out.text = art.text;
    out.body_font = art.body_font || home.body_font;
    out.sample_text = art.sample_text || home.sample_text;
  }
  out.link = pick(art.link, home.link);
  out.link_decoration = pick(art.link_decoration, home.link_decoration);
  out.heading_font = home.heading_font || art.heading_font;
  if (home.primary === 'none on site' && art.primary !== 'none on site') {
    for (const k of ['primary', 'text_on_primary', 'radius', 'button_font']) out[k] = art[k];
  }
  // A colored link underline is usually the brand's accent (Stratechery orange).
  const deco = colorful(out.link_decoration) && out.link_decoration !== out.primary ? out.link_decoration : null;
  const notUsed = c => (c && c !== out.primary && c !== out.link ? c : null);
  out.accent = deco || notUsed(pick(home.accent, null)) || notUsed(pick(art.accent, null)) || 'not found';
  out.border = pick(home.border, art.border);
  out.notes = (home.notes || []).filter(n => !(readable && n.startsWith('No reading text')) && !(out.primary !== 'none on site' && n.startsWith('No enabled buttons')));
  return out;
}
