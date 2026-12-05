// Runs the full scan (home + post, wall handling) against every eval case
// that has site files, and prints the fields the graders check.
//   node dev/test.mjs [evals-dir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { runScan } from '../src/scan.js';

const evals = process.argv[2] || path.resolve('../bring-your-brand/evals');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let root = '';
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const tries = [p.endsWith('/') ? p + 'index.html' : p, p + '.html'];
  const f = tries.map(t => path.join(root, t)).find(t => t.startsWith(root) && fs.existsSync(t) && fs.statSync(t).isFile());
  if (!f) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', f.endsWith('.svg') ? 'image/svg+xml' : 'text/html');
  fs.createReadStream(f).pipe(res);
}).listen(0);
const port = server.address().port;

for (const c of fs.readdirSync(evals).sort()) {
  const site = path.join(evals, c, 'files', 'site');
  if (!fs.existsSync(site)) continue;
  root = site;
  // Fixtures don't link their post page, so point the scanner at it.
  const post = ['article.html', 'post.html'].find(f => fs.existsSync(path.join(site, f)));
  const r = await runScan(browser, new URL(`http://127.0.0.1:${port}/`), { allowHost: () => true, postPath: post ? '/' + post : null });
  const f = x => (x ? x.name : null);
  console.log(c.padEnd(36), JSON.stringify({ bg: r.background, text: r.text, primary: r.primary, on: r.text_on_primary, link: r.link, ul: r.link_decoration,
    accent: r.accents[0] ?? null, head: f(r.heading_font), body: f(r.body_font), btn: f(r.button_font), radius: r.radius_px, logo: r.logo && r.logo.kind, pages: r.pages.map(u => new URL(u).pathname), archive: r.read_archive }));
}
await browser.close();
server.close();
