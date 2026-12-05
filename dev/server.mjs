// Local stand-in for the Worker: serves public/ and runs /api/scan with a
// local Chrome via puppeteer-core. Usage:
//   CHROME=/path/to/chrome node dev/server.mjs [port]
// ALLOW_LOCAL=1 lets it scan localhost fixtures (tests only).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { runScan } from '../src/scan.js';
import { parseTarget, assertPublic } from '../src/guard.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const port = Number(process.argv[2] || 8787);
const allowLocal = process.env.ALLOW_LOCAL === '1';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });

http.createServer(async (req, res) => {
  if (req.url === '/api/scan' && req.method === 'POST') {
    let body = '';
    for await (const c of req) body += c;
    res.setHeader('content-type', 'application/json');
    try {
      const { url } = JSON.parse(body);
      const target = allowLocal ? new URL(/^https?:/.test(url) ? url : 'https://' + url) : parseTarget(url);
      if (!allowLocal) await assertPublic(target);
      const out = await runScan(browser, target, { allowHost: () => allowLocal });
      res.end(JSON.stringify(out));
    } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: e.message })); }
    return;
  }
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('content-type', types[path.extname(p)] || 'application/octet-stream');
  fs.createReadStream(p).pipe(res);
}).listen(port, () => console.log('brand scanner on http://localhost:' + port));
