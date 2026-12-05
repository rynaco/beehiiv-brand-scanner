// Brand extractor. Runs inside the page being scanned (headless browser in
// the Worker, or the publisher's own browser via the bookmarklet).
// It must stay self-contained: it is serialised with .toString().
//
// Rules learned from the real-site evals (real-site-evals/RESULTS.md):
// - Measure rendered, visible elements. Never the <body> tag or CSS variables.
// - Skip pop-ups, consent walls, modals, and disabled buttons.
// - Convert every color to sRGB hex (Chrome can return display-p3).
// - "none on site" is an honest answer (no buttons), not a failure.
// - System fonts are named as system fonts, not as brand fonts.
export function extractBrand() {
  const W = window.innerWidth, H = window.innerHeight;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Any CSS color -> {hex, a}. Painting a pixel gives sRGB bytes for every
  // color syntax the browser understands (rgb, oklch, display-p3, ...).
  function rgba(color) {
    if (!color || color === 'transparent') return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (a < 128) return null;
    const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    return { hex, r, g, b };
  }
  const hex = c => (rgba(c) || {}).hex || null;

  function sat(h) {
    const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    return { s, l };
  }
  function lumOf(h) {
    return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
  }
  function contrastOf(a, b) { const [x, y] = [lumOf(a), lumOf(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
  const isColorful = h => { const { s, l } = sat(h); return s > 0.35 && l > 0.12 && l < 0.9; };

  const OVERLAY_RE = /(cookie|consent|gdpr|modal|popup|pop-up|overlay|paywall|lightbox|subscribe-?prompt|welcome|newsletter-?popup|onetrust|didomi|cmp)/i;
  const overlayCache = new Map();
  function inOverlay(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (overlayCache.has(n)) return overlayCache.get(n);
      const s = getComputedStyle(n);
      const role = n.getAttribute('role');
      let hit = role === 'dialog' || role === 'alertdialog' || n.getAttribute('aria-modal') === 'true' || n.tagName === 'DIALOG';
      if (!hit && (s.position === 'fixed' || s.position === 'sticky')) {
        const r = n.getBoundingClientRect();
        // Fixed layers that cover much of the screen are walls, not the site.
        hit = (r.width * r.height) > W * H * 0.3 && s.position === 'fixed';
      }
      if (!hit) hit = OVERLAY_RE.test((n.id || '') + ' ' + (typeof n.className === 'string' ? n.className : ''));
      overlayCache.set(n, hit);
      if (hit) return true;
    }
    return false;
  }

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (r.bottom < -50 || r.right < 0 || r.left > W) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.1) return false;
    }
    return true;
  }
  const ok = el => visible(el) && !inOverlay(el);

  // The color you actually see behind an element: walk up to the first
  // opaque background. Ignores the transparent <body> trap.
  function paintedBackground(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c) return c.hex;
    }
    // <html> with no color shows the body's background (CSS canvas rule).
    const b = document.body && rgba(getComputedStyle(document.body).backgroundColor);
    return b ? b.hex : null;
  }
  const backgroundOf = el => paintedBackground(el) || '#ffffff'; // browser default

  function tally() {
    const m = new Map();
    return {
      add(k, w = 1) { if (k) m.set(k, (m.get(k) || 0) + w); },
      top() { let b = null, bw = -1; for (const [k, w] of m) if (w > bw) { b = k; bw = w; } return b; },
      list() { return [...m.entries()].sort((a, b) => b[1] - a[1]); },
      reset(other) { m.clear(); for (const [k, w] of other.list()) m.set(k, w); },
    };
  }

  // ---- Fonts ------------------------------------------------------------
  const SYSTEM = /^(-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|ui-serif|ui-monospace|sf pro.*|sf mono|\.sf.*|segoe ui.*|roboto|helvetica neue|helvetica|arial|verdana|tahoma|trebuchet ms|georgia|times new roman|times|gill sans.*|lucida grande|menlo|monaco|consolas|courier new|courier|avenir.*|optima|palatino.*|baskerville|hoefler text|apple color emoji|segoe ui emoji|noto color emoji|ubuntu|cantarell|oxygen.*|fira sans|droid sans|open sans)$/i;
  const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|emoji|math)$/i;
  const loaded = new Set();
  try { document.fonts.forEach(f => { if (f.status === 'loaded') loaded.add(f.family.replace(/["']/g, '').trim().toLowerCase()); }); } catch (e) {}
  const sheets = [...document.querySelectorAll('link[rel~="stylesheet"][href], style')].map(l => l.href || l.textContent.slice(0, 4000)).join(' ');
  function fontSource(fam) {
    const f = fam.toLowerCase().replace(/\s+/g, '+');
    if (/fonts\.googleapis\.com|fonts\.bunny\.net/.test(sheets) && sheets.toLowerCase().includes('family=' + f)) return 'google';
    if (/use\.typekit\.net|p\.typekit\.net/.test(sheets)) return 'adobe';
    return 'web';
  }
  function resolveFont(stack) {
    const fams = stack.split(',').map(s => s.trim().replace(/^["']|["']$/g, ''));
    const generic = (fams.find(f => /^(serif|sans-serif|monospace)$/i.test(f)) || 'sans-serif').toLowerCase();
    for (const f of fams) {
      if (loaded.has(f.toLowerCase())) return { name: f, kind: fontSource(f), generic, stack };
    }
    const first = fams.find(f => !GENERIC.test(f)) || fams[0];
    if (first && SYSTEM.test(first)) return { name: first, kind: 'system', generic, stack };
    if (first && !GENERIC.test(first)) {
      // Declared but not seen loading: may be a Google font still in flight.
      return { name: first, kind: fontSource(first) === 'google' ? 'google' : 'unverified', generic, stack };
    }
    return { name: 'System UI', kind: 'system', generic, stack };
  }

  // ---- Main reading text: background, text color, body font ---------------
  const roots = [...document.querySelectorAll('article, main, [role="main"], .post, .content, .entry-content, .gh-content, .body.markup')].filter(ok);
  const scope = roots.length ? roots : [document.body];
  let paras = [];
  for (const r of scope) paras.push(...r.querySelectorAll('p, li'));
  paras = [...new Set(paras)].filter(p => (p.textContent || '').trim().length > 40 && ok(p) && !p.closest('nav, header, footer, form, button'));
  if (paras.length < 3) {
    paras = [...document.querySelectorAll('p, li, td, div')].filter(p => {
      const direct = [...p.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      return direct.length > 40 && ok(p) && !p.closest('nav, header, footer, form, button');
    }).slice(0, 80);
  }
  const bg = tally(), text = tally(), body = tally(), linkC = tally(), underline = tally();
  for (const p of paras.slice(0, 80)) {
    const w = Math.min((p.textContent || '').length, 600);
    const s = getComputedStyle(p);
    bg.add(backgroundOf(p), w);
    text.add(hex(s.color), w);
    body.add(s.fontFamily, w);
    for (const a of p.querySelectorAll('a[href]')) {
      if (!ok(a)) continue;
      const as = getComputedStyle(a);
      const c = hex(as.color);
      linkC.add(c);
      const u = as.textDecorationLine.includes('underline') ? hex(as.textDecorationColor) : null;
      const bb = parseFloat(as.borderBottomWidth) > 0 ? hex(as.borderBottomColor) : null;
      const sh = (as.boxShadow.match(/(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})/i) || [])[0];
      const deco = bb || u || (sh && hex(sh));
      if (deco && deco !== c) underline.add(deco);
    }
  }
  // No reading text at all: sample what is under the middle of the viewport.
  if (!paras.length) {
    for (const [x, y] of [[0.5, 0.5], [0.3, 0.7], [0.7, 0.3], [0.5, 0.9]]) {
      const el = document.elementFromPoint(W * x, H * y);
      if (el && !inOverlay(el)) bg.add(backgroundOf(el));
    }
  }

  // ---- Headings -----------------------------------------------------------
  const heads = [...document.querySelectorAll('h1, h2, h3, [class*="title"], [class*="headline"]')]
    .filter(h => (h.textContent || '').trim().length > 2 && ok(h) && !h.closest('footer, form'));
  const head = tally();
  for (const h of heads.slice(0, 40)) {
    const s = getComputedStyle(h);
    if (parseFloat(s.fontSize) < 18) continue;
    head.add(s.fontFamily, parseFloat(s.fontSize) * (h.tagName === 'H1' ? 3 : 1));
  }
  if (!head.top()) for (const h of heads.slice(0, 40)) head.add(getComputedStyle(h).fontFamily, 1);

  // ---- Buttons: primary, text on primary, radius, button font -----------
  // The page background is what covers most of the screen. Paragraph
  // backgrounds alone get fooled by colored promo blocks.
  const grid = tally();
  let gridN = 0;
  for (let gx = 1; gx <= 5; gx++) for (let gy = 1; gy <= 5; gy++) {
    const el = document.elementFromPoint(W * gx / 6, H * gy / 6);
    const c = el && !inOverlay(el) ? paintedBackground(el) : null;
    if (c) { grid.add(c); gridN++; } // unpainted gaps say nothing about the brand
  }
  const gridTop = grid.list()[0];
  const pageBg = gridTop && gridTop[1] >= gridN * 0.4 ? gridTop[0] : (bg.top() || (gridTop && gridTop[0]) || '#ffffff');
  if (bg.top() && bg.top() !== pageBg) {
    // Re-read text color and body font from paragraphs on the page background.
    const t2 = tally(), b2 = tally();
    for (const p of paras.slice(0, 80)) if (backgroundOf(p) === pageBg) {
      const s = getComputedStyle(p), w = Math.min((p.textContent || '').length, 600);
      t2.add(hex(s.color), w); b2.add(s.fontFamily, w);
    }
    if (t2.top()) { text.reset(t2); body.reset(b2); }
  }
  const btnEls = [...document.querySelectorAll('button, a[class*="btn"], a[class*="button"], a[class*="cta"], a[class*="subscribe"], input[type="submit"], input[type="button"], [role="button"]')];
  const btns = [];
  for (const b of btnEls) {
    if (!ok(b)) continue;
    if (b.disabled || b.getAttribute('aria-disabled') === 'true' || b.matches(':disabled')) continue;
    const s = getComputedStyle(b);
    if (parseFloat(s.opacity) < 0.9) continue;
    const r = b.getBoundingClientRect();
    if (r.width < 32 || r.height < 16 || r.width > W * 0.9) continue;
    const fill = hex(s.backgroundColor);
    if (!fill || fill === pageBg) continue;
    if (!isColorful(fill) && contrastOf(fill, pageBg) < 1.5) continue; // tinted tabs and chips, not CTAs
    const label = (b.textContent || b.value || '').replace(/\s+/g, ' ').trim();
    if (!label) continue;
    const insideEmailForm = !!(b.closest('form') && b.closest('form').querySelector('input[type="email"]'));
    btns.push({ fill, fg: hex(s.color), radius: s.borderTopLeftRadius === s.borderTopRightRadius ? s.borderTopLeftRadius : null,
      rawRadius: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius],
      font: s.fontFamily, w: r.width * r.height * (insideEmailForm ? 0.5 : 1), label: label.slice(0, 40), insideEmailForm });
  }
  const fills = tally();
  for (const b of btns) fills.add(b.fill, b.w + 2000);
  // Prefer a colorful button over a neutral one when both exist.
  const fillList = fills.list();
  const primaryFill = (fillList.find(([h]) => isColorful(h)) || fillList[0] || [null])[0];
  const pBtns = btns.filter(b => b.fill === primaryFill);
  const fgT = tally(), radT = tally(), bfT = tally();
  for (const b of pBtns) {
    fgT.add(b.fg, b.w);
    bfT.add(b.font, b.w);
    let rad = b.radius;
    if (rad === null && !b.insideEmailForm) rad = b.rawRadius[0];
    if (rad !== null) radT.add(rad, b.insideEmailForm ? b.w * 0.2 : b.w);
  }
  let radius = radT.top();
  if (radius) { const n = parseFloat(radius); radius = n >= 50 ? '9999px (pill)' : Math.round(n) + 'px'; }
  if (!radius) {
    const anyRad = tally();
    for (const b of btns) anyRad.add(b.rawRadius[0], b.w);
    radius = anyRad.top() ? Math.round(parseFloat(anyRad.top())) + 'px' : null;
  }

  // ---- Logo ---------------------------------------------------------------
  let logo = null;
  const top = [...document.querySelectorAll('header img, header svg, nav img, nav svg, [class*="logo"] img, [class*="logo"] svg, img[class*="logo"], svg[class*="logo"], a[href="/"] img, a[href="/"] svg, img[alt*="logo" i]')];
  const logoCands = top.filter(el => {
    if (!ok(el)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 24 && r.height >= 12 && r.top < 400 && !(el.tagName === 'IMG' && /spin|loader|loading|avatar|zoom/i.test(el.src || ''));
  }).map(el => {
    const r = el.getBoundingClientRect();
    const hint = /logo|brand|wordmark/i.test((el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className) + ' ' + (el.getAttribute('alt') || '') + ' ' + (el.src || '') + ' ' + (el.parentElement ? el.parentElement.className : ''));
    return { el, score: (hint ? 10 : 0) + (el.closest('a[href="/"], a[href="' + location.origin + '/"]') ? 5 : 0) - r.top / 100, r };
  }).sort((a, b) => b.score - a.score);
  if (logoCands.length) {
    const { el, r } = logoCands[0];
    if (el.tagName === 'IMG') logo = { kind: 'image', url: el.currentSrc || el.src, width: Math.round(r.width), height: Math.round(r.height) };
    else {
      const svg = el.outerHTML;
      logo = { kind: 'inline svg', url: svg.length < 60000 ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.includes('xmlns') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')) : null, width: Math.round(r.width), height: Math.round(r.height) };
    }
  }
  const meta = n => { const m = document.querySelector(`meta[property="${n}"], meta[name="${n}"]`); return m ? m.content : null; };
  const icon = document.querySelector('link[rel="apple-touch-icon"], link[rel="icon"][sizes], link[rel="icon"]');

  // ---- Brand color: colorful, not a button, but clearly part of the look ----
  const brand = tally();
  const textHex = text.top();
  for (const el of document.querySelectorAll('header, header *, nav, nav *, [class*="hero"], [class*="hero"] *, a, hr, [class*="logo"] *, [class*="badge"], [class*="tag"]')) {
    if (!ok(el)) continue;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    const area = Math.min(r.width * r.height, W * 200);
    const f = hex(s.backgroundColor); if (f && isColorful(f)) brand.add(f, area);
    const c = hex(s.color); if (c && isColorful(c)) brand.add(c, (el.textContent || '').length * 20);
    if (el.tagName === 'path' || el.tagName === 'svg' || el.tagName === 'rect') { const fl = hex(s.fill); if (fl && isColorful(fl)) brand.add(fl, area); }
    if (parseFloat(s.borderBottomWidth) >= 1) { const b = hex(s.borderBottomColor); if (b && isColorful(b)) brand.add(b, r.width * 4); }
  }
  for (const [u, n] of underline.list()) if (isColorful(u)) brand.add(u, n * 400);
  const themeColor = hex(meta('theme-color'));
  if (themeColor && isColorful(themeColor)) brand.add(themeColor, 4000);
  const accent = (brand.list().find(([h]) => h !== '#0000ee' && h !== '#551a8b' && h !== primaryFill && h !== textHex && h !== pageBg) || [null])[0];

  const gen = (meta('generator') || '').toLowerCase();
  const html = document.documentElement.outerHTML.slice(0, 200000);
  const platform = /ghost/.test(gen) ? 'Ghost' : /wordpress/.test(gen) || document.querySelector('link[href*="/wp-content/"], script[src*="/wp-content/"], script[src*="/wp-includes/"]') ? 'WordPress'
    : /substack/.test(html) ? 'Substack' : /beehiiv/.test(html) ? 'beehiiv' : /squarespace/.test(gen) ? 'Squarespace' : /webflow/.test(html) ? 'Webflow' : 'Unknown';

  const overlaysSeen = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(visible).length;
  const notes = [];
  if (!paras.length) notes.push('No reading text found on this page; background was sampled from the screen and text color and body font may be missing.');
  if (!btns.length) notes.push('No enabled buttons with a fill on this page: primary is "none on site".');
  if (overlaysSeen) notes.push(overlaysSeen + ' pop-up(s) were open and were skipped.');

  // ---- Voice and identity: raw material for the beehiiv Agent -------------
  const clean = t => (t || '').replace(/\s+/g, ' ').trim();
  const headlines = [...new Set([...document.querySelectorAll('article h2, article h3, h2 a, h3 a, [class*="post"] h2, [class*="post"] h3, [class*="title"] a, a[class*="title"]')]
    .filter(ok).map(h => clean(h.textContent)).filter(t => t.length > 15 && t.length < 160))].slice(0, 6);
  const SOCIAL = /(twitter\.com|x\.com|instagram\.com|linkedin\.com|youtube\.com|tiktok\.com|threads\.net|bsky\.app|facebook\.com|mastodon|podcasts\.apple\.com|open\.spotify\.com)/i;
  const socials = [...new Set([...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => SOCIAL.test(h) && !/share|intent|sharer/i.test(h)))].slice(0, 8);
  const nav = [...new Set([...document.querySelectorAll('header nav a, nav a, header a')].filter(ok).map(a => clean(a.textContent)).filter(t => t.length > 1 && t.length < 30))].slice(0, 10);
  const bodyText = paras.slice(0, 6).map(p => clean(p.textContent)).join(' ').slice(0, 700);
  const border = tally();
  for (const el of [...document.querySelectorAll('hr, input, [class*="card"], [class*="border"], header, footer')].slice(0, 200)) {
    if (!ok(el)) continue;
    const s = getComputedStyle(el);
    for (const side of ['Top', 'Bottom']) if (parseFloat(s['border' + side + 'Width']) >= 1) { const c = hex(s['border' + side + 'Color']); if (c && !isColorful(c) && c !== pageBg) border.add(c); }
  }

  const font = t => { const top = t.top(); return top ? resolveFont(top) : null; };
  const result = {
    source: location.href,
    title: meta('og:site_name') || document.title,
    platform,
    measured_at: new Date().toISOString(),
    background: pageBg,
    text: textHex,
    primary: primaryFill || 'none on site',
    text_on_primary: primaryFill ? fgT.top() : 'none on site',
    link: linkC.top(),
    link_decoration: underline.top(),
    accent: accent || 'not found',
    border: border.top() || 'not found',
    heading_font: font(head) || (font(body)),
    body_font: font(body),
    button_font: bfT.top() ? resolveFont(bfT.top()) : null,
    radius: radius || 'not found',
    logo: logo || (icon ? { kind: 'icon', url: icon.href } : meta('og:image') ? { kind: 'og:image', url: meta('og:image') } : null),
    og_image: meta('og:image'),
    favicon: icon ? icon.href : null,
    tagline: clean(meta('og:description') || meta('description')),
    headlines, socials, nav, sample_text: bodyText,
    buttons_seen: btns.slice(0, 6).map(b => ({ label: b.label, fill: b.fill, fg: b.fg })),
    counts: { paragraphs: paras.length, headings: heads.length, buttons: btns.length },
    notes,
  };
  return result;
}
