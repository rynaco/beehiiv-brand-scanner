// Brand scanner Worker: serves the page from /public and scans a URL with
// Cloudflare Browser Run (headless Chrome), so styles are measured as rendered.
import puppeteer from '@cloudflare/puppeteer';
import { runScan } from './scan.js';
import { parseTarget, assertPublic } from './guard.js';
export { DailyCap } from './cap.js';

// Browser Run limits how fast new browsers can start. Wait and retry so a
// second scan right after the first is slower, not an error.
const BUSY = /429|rate limit/i;
async function launch(env) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await puppeteer.launch(env.BROWSER);
    } catch (e) {
      if (attempt >= 4 || !BUSY.test(String(e.message || e))) throw e;
      await new Promise(r => setTimeout(r, 6000));
    }
  }
}

// Spending guards. Cached results never count against either.
const DAILY_SCANS = 200;      // new browser scans per UTC day, everyone combined
const SCAN_TIMEOUT = 45000;   // one scan may hold a browser this long at most

const CACHE_VERSION = 4;
const CACHE_SECONDS = 3600;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/scan' && request.method === 'POST') return scan(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};

async function scan(request, env, ctx) {
  let target;
  try {
    target = parseTarget(String((await request.json()).url || ''));
  } catch (e) {
    return Response.json({ error: e.message || 'Bad request' }, { status: 400 });
  }

  // Repeat scans of a URL are free: only URLs that passed every check are cached.
  // Bump CACHE_VERSION when the extractor changes, so old results are not served.
  const cacheKey = new Request(`https://cache.local/scan?v=${CACHE_VERSION}&u=` + encodeURIComponent(target.href));
  const hit = await caches.default.match(cacheKey);
  if (hit) {
    const res = new Response(hit.body, hit);
    res.headers.set('x-cache', 'hit');
    return res;
  }

  // Rate limits (wrangler.toml): per visitor, and across everyone so the
  // browser budget can't be drained from many addresses.
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (!(await env.SCAN_LIMITER.limit({ key: ip })).success)
    return Response.json({ error: 'Too many scans from your network. Give it a minute.' }, { status: 429 });
  if (!(await env.GLOBAL_LIMITER.limit({ key: 'all' })).success)
    return Response.json({ error: 'The scanner is busy right now. Give it a minute.' }, { status: 429 });

  try {
    await assertPublic(target);
  } catch (e) {
    return Response.json({ error: e.message }, { status: 400 });
  }

  // If the counter itself fails, the per-minute limits above still apply.
  let room = true;
  try { room = await env.CAP.get(env.CAP.idFromName('global')).take(DAILY_SCANS); } catch { /* fail open */ }
  if (!room)
    return Response.json({ error: "This demo has hit its scan limit for today. Sites scanned in the last hour still load, and new scans are back tomorrow." }, { status: 429 });

  let browser;
  try {
    browser = await launch(env);
    const result = await Promise.race([
      runScan(browser, target),
      new Promise((_, no) => setTimeout(() => no(new Error('the site took too long to load')), SCAN_TIMEOUT)),
    ]);
    const res = Response.json(result, { headers: { 'cache-control': `max-age=${CACHE_SECONDS}` } });
    // An empty read may just be a slow page: let the next try scan it again.
    if (result.text || result.heading_font) ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
    res.headers.set('x-cache', 'miss');
    return res;
  } catch (e) {
    if (BUSY.test(String(e.message || e)))
      return Response.json({ error: 'The scanner is busy right now. Give it a minute and try again.' }, { status: 429 });
    return Response.json({ error: "Couldn't read that page: " + String(e.message || e).slice(0, 160) }, { status: 502 });
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
