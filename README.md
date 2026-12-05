# Brand scanner: URL to beehiiv Agent prompt

A one-page tool for moving your look to beehiiv. Paste a site URL and a
headless browser measures the colors, fonts, border radius, and logo
readers actually see. The page shows a beehiiv-style preview and writes a
prompt you paste into the beehiiv Agent.

The prompt uses the exact keys of beehiiv's `save_site_theme` tool. Whether
a theme change lands as a draft depends on the site type, so the prompt
asks the Agent to show current versus proposed first. Email is styled per post template, so the
prompt asks for one template you'll use going forward, and the Agent shows
current and proposed values before saving. It pairs with the
`bring-your-brand` skill and follows the same rules and `brand.md` format.

There are no AI calls and no API keys. The beehiiv Agent does the thinking
on the other end, so the only thing to abuse is browser time.

## Deploy (about 10 minutes, free plan is enough)

Before you start: `rynaco.fyi` must be a zone in your Cloudflare account
(Cloudflare runs its DNS). `wrangler.toml` already routes
`beehiiv.rynaco.fyi` to the Worker as a custom domain; Cloudflare creates
the DNS record and the certificate on deploy. If the domain's DNS lives
elsewhere, delete the `routes` line and use the `workers.dev` URL instead.

```
git clone <this repo> && cd beehiiv-brand-scanner
npm install
npx wrangler login      # opens the browser once
npx wrangler deploy
```

Browser Run (formerly Browser Rendering) is on by default for Workers. The
free plan gives 10 browser-minutes a day. A scan reads 2 or 3 pages, about
5 to 12 seconds, so plan on 50 or more fresh scans a day. Repeat scans of
the same URL are cached for an hour and cost nothing. When the daily
minutes run out, scans fail with an error until the next day: no surprise
bill on the free plan. Paid Workers ($5/month) gives 10 hours a month, then
$0.09 an hour.

## How it protects itself

- **SSRF guard** (`src/guard.js`): http/https only, standard ports, no
  logins in URLs, no IP literals, no `localhost`/`.local`/`.internal`
  names, and the domain's A and AAAA records must all be public (checked
  over DNS-over-HTTPS). Every request the headless page makes, including
  redirects, is checked again and private addresses are aborted. The
  browser itself runs on Cloudflare's network, not yours.
- **Rate limits**: 5 scans a minute per visitor IP, and 20 a minute across
  everyone, so the browser budget can't be drained from many addresses
  (Workers Rate Limiting bindings in `wrangler.toml`).
- **Cache**: one hour per URL.
- Nothing is stored. No beehiiv login.

## How it measures (lessons from the real-site evals)

All in `public/extract.js`, which runs inside the page:

- Background is what covers most of the screen (a 5x5 grid of points), not
  the `<body>` tag. Text color and body font come from visible paragraphs
  on that background.
- Colors come from rendered pixels, so `display-p3`, `oklch` and CSS
  variables all end as the sRGB hex you see. CSS variables are never read.
- Primary is the fill of enabled, visible buttons, and the border radius is
  their corner as one px value, the way beehiiv's theme slider takes it. Disabled, faded and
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

- **Downloads**: `brand.md` in the skill's format, and raw JSON.

## Deploys from Git

The Worker is connected to this repo in the Cloudflare dashboard (Settings,
Build), so every push to `main` builds and deploys. The `name` in
`wrangler.toml` has to match the Worker's name in Cloudflare.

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
| `public/extract.js` | The extractor, run inside the scanned page |
| `src/worker.js` | Worker entry: rate limit, cache, Browser Run |
| `src/scan.js` | Scan flow: home, wall fallback, one post, merge |
| `PROMPT-TEMPLATE.md` | Why the prompt looks the way it does |
| `src/guard.js` | SSRF checks |
| `dev/` | Local server and eval runner |
| `EVALS.md` | Results on 6 real sites and 10 fixtures |

## Known gaps

- Gradients and hero images have no beehiiv slot and are not carried.
- The beehiiv Agent can't open URLs, so the prompt asks where to upload the
  logo rather than passing a link.
- Font substitutes are a heuristic list, not a check against beehiiv's
  actual font library.
- The "Your beehiiv publication" panel is a mock built from the values, not
  a render of a real beehiiv theme.
