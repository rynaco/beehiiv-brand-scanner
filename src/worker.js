// Brand scanner Worker: serves the page from /public and scans a URL with
// Cloudflare Browser Run (headless Chrome), so styles are measured as rendered.
import puppeteer from '@cloudflare/puppeteer';
import { runScan } from './scan.js';
import { checkTarget } from './guard.js';

const CACHE_SECONDS = 3600;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/scan' && request.method === 'POST') return scan(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } });

async function scan(request, env, ctx) {
  // 1. Rate limit per visitor (Workers Rate Limiting binding, see wrangler.toml).
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (env.SCAN_LIMITER) {
    const { success } = await env.SCAN_LIMITER.limit({ key: ip });
    if (!success) return json({ error: 'Too many scans from your network. Try again in a minute.' }, 429);
  }

  let target;
  try {
    const body = await request.json();
    target = await checkTarget(String(body.url || ''));
  } catch (e) {
    return json({ error: e.message || 'Bad request' }, 400);
  }

  // 2. Cache by URL so repeat demos don't spend browser time.
  const cacheKey = new Request('https://cache.local/scan?u=' + encodeURIComponent(target.href));
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) return new Response(hit.body, { headers: { 'content-type': 'application/json', 'x-cache': 'hit' } });

  let browser;
  try {
    browser = await puppeteer.launch(env.BROWSER);
    const result = await runScan(browser, target);
    const body = JSON.stringify(result);
    ctx.waitUntil(cache.put(cacheKey, new Response(body, { headers: { 'cache-control': `max-age=${CACHE_SECONDS}` } })));
    return json(result, 200, { 'x-cache': 'miss' });
  } catch (e) {
    return json({ error: "Couldn't read that page: " + (e.message || e).toString().slice(0, 160) }, 502);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

