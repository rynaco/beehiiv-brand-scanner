# Brand scanner evals (5 Dec 2026)

## Fixtures: 10 cases in `bring-your-brand/evals`

`npm test` runs the full scan flow (home, wall fallback, post, merge) in a
local Chrome. Every value the graders check comes out right, including the
traps: CSS variables vs render (#91fc4e, not #3b921c), consent dialog
skipped (Space Grotesk, not Open Sans), transparent body (#f6f4ef and
Tiempos, not #ffffff and Spectral), link color found only on the post
(#2047ff), Stratechery-style accent from link underlines (#faa634), and
"none on site" for a site with no buttons.

`skips-walls-and-disabled` reads the archive page (Substack welcome wall),
finds the right primary (#f47c55, not the disabled #c56b4e) and Spectral as
the body font. Re-run after the /simplify pass: same values, no
regressions.

## Real sites: extractor run in a real browser, one page each

Run with the built-in browser on 5 Dec, before the Worker exists on
Cloudflare. Home page only unless noted, so fields that the post page
supplies in the full flow (text, body font, link) can miss here.

| Site | Before (skill, 5 Dec) | Scanner | Still off |
| --- | --- | --- | --- |
| Platformer | 8/8 | 8/8 | none |
| 404 Media | 7/8 | 8/8 incl. inline SVG logo | home text #d2d2d2 (teaser grey); post gives #fafafa |
| Lenny's (via /archive) | 4/8 | primary #f47c55 correct (was disabled #c56b4e), radius, bg | text and body need the post page |
| Stratechery | 8/8, orange lost | 8/8 and accent #faa634 recovered | none |
| Daring Fireball | 7/8, wrong logo | 7/8, logo fixed, "none on site" | text #dddddd vs #eeeeee |
| The Free Press | 3/8 | bg #f6f4ef, text #161613, primary #f2312c, radius 0 | home body font is the teaser font; post gives Tiempos |

Fixes made because of these runs: grid-sampled background, error pages
never measured (Chrome's 404 page has a blue button), tinted tabs no longer
count as buttons, Substack `/archive` fallback, tag pages skipped when
picking a post, WordPress detection tightened.

Not yet done: the full Worker flow on Cloudflare against the 6 sites. Do it
right after deploy: scan each URL once and compare with the ground truth in
the project's `real-site-evals/sites/*/truth.json`.
