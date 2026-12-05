# Brand scanner: URL to beehiiv Agent prompt

A one-page tool. Paste a site URL; a headless browser measures the colors,
fonts, corner radius, logo, tagline, headlines and social links people
actually see; the page shows a beehiiv-style preview and writes a prompt to
paste into the beehiiv Agent (website theme, post theme, footer, drafts
only). Companion to the `bring-your-brand` skill: same rules, same
`brand.md` format.

## Deploy (about 5 minutes, free plan is enough)

1. Make a free Cloudflare account if you don't have one.
2. In this folder:

   ```
   npm install
   npx wrangler login      # opens the browser once
   npx wrangler deploy
   ```

3. Wrangler prints the URL, like `https://brand-scanner.<you>.workers.dev`.
   Optional: add a custom domain in the Cloudflare dashboard under
   Workers > brand-scanner > Settings > Domains.

Browser Run (formerly Browser Rendering) is on by default for Workers. The
free plan gives 10 browser-minutes a day. A scan reads 2 or 3 pages, about
8 to 15 seconds, so plan on 40 or more fresh scans a day. Repeat scans of the
same URL are cached for an hour and cost nothing. Paid Workers ($5/month)
gives 10 hours a month.

## How it protects itself

- **SSRF guard** (`src/guard.js`): http/https only, standard ports, no
  logins in URLs, no IP literals, no `localhost`/`.local`/`.internal`
  names, and the domain's A and AAAA records must all be public (checked
  over DNS-over-HTTPS). Every request the headless page makes, including
  redirects, is checked again and private addresses are aborted. The
  browser itself runs on Cloudflare's network, not yours.
- **Rate limit**: 5 scans a minute per visitor IP (Workers Rate Limiting
  binding in `wrangler.toml`).
- **Cache**: one hour per URL.
- Nothing is stored. No beehiiv login.

## How it measures (lessons from the real-site evals)

All in `public/extract.js`, which runs inside the page:

- Background is what covers most of the screen (a 5x5 grid of points), not
  the `<body>` tag. Text color and body font come from visible paragraphs
  on that background.
- Colors come from rendered pixels, so `display-p3`, `oklch` and CSS
  variables all end as the sRGB hex you see. CSS variables are never read.
- Primary is the fill of enabled, visible buttons. Disabled, faded and
  pop-up buttons are skipped, and tinted tabs that barely differ from the
  background don't count. No buttons gives "none on site", not a guess.
- Consent and subscribe walls are closed the way a reader would, then
  anything still in a dialog or full-screen fixed layer is ignored.
- Substack home pages are welcome walls, so the scan reads `/archive`.
- The scan also opens one post (`/p/`, `/2025/`, headline links), because
  link color and reading styles often only show there.
- A colored link underline becomes the accent (Stratechery's orange).
- Fonts are classed as Google, Adobe, licensed/self-hosted or system, with
  a suggested Google substitute for anything beehiiv may not have.

## Also included

- **Bookmarklet** (bottom of the page): the same extractor, run on the
  publisher's own tab. Works behind logins and costs no browser time.
- **Downloads**: `brand.md` in the skill's format, and raw JSON.
- **Brand voice and footer** toggles: the prompt can carry the tagline,
  recent headlines, a writing sample, social links and the current menu,
  and asks the Agent to summarise the voice.

## Local development and tests

```
npm install
CHROME=/path/to/chrome npm run dev        # http://localhost:8787
npm test                                  # runs every eval fixture in ../bring-your-brand/evals
```

`dev/server.mjs` stands in for the Worker with a local Chrome.
`ALLOW_LOCAL=1` lets it scan localhost fixtures.

## Files

| Path | What it is |
| --- | --- |
| `public/index.html`, `app.js`, `app.css` | The page |
| `public/extract.js` | The extractor (shared by Worker and bookmarklet) |
| `src/worker.js` | Worker entry: rate limit, cache, Browser Run |
| `src/scan.js` | Scan flow: home, wall fallback, one post, merge |
| `src/guard.js` | SSRF checks |
| `dev/` | Local server and eval runner |
| `EVALS.md` | Results on 6 real sites and 10 fixtures |

## Known gaps

- Gradients and hero images have no beehiiv slot and are not carried.
- Logos that are inline SVG need a manual upload; the prompt says so.
- Font substitutes are a heuristic list, not a check against beehiiv's
  actual font library.
- The "Your beehiiv publication" panel is a mock built from the values, not
  a render of a real beehiiv theme.
