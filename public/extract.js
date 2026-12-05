// Brand extractor. Runs inside the page being scanned (headless browser in
// the Worker).
// It must stay self-contained: it is serialised with .toString().
//
// Rules learned from the real-site evals:
// - Measure rendered, visible elements. Never the <body> tag or CSS variables.
// - Skip pop-ups, consent walls, modals, and disabled buttons.
// - Convert every color to sRGB hex (Chrome can return display-p3).
// - Missing values are null. No buttons means primary is null, not a guess.
// - System fonts are named as system fonts, not as brand fonts.
export function extractBrand() {
  const W = window.innerWidth, H = window.innerHeight;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Any CSS color -> '#rrggbb', or null if (mostly) transparent. Painting a
  // pixel gives sRGB bytes for every syntax: rgb, oklch, display-p3, ...
  function hex(color) {
    if (!color || color === 'transparent') return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return a < 128 ? null : '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  const channels = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  function isColorful(h) {
    const c = channels(h), max = Math.max(...c), min = Math.min(...c), l = (max + min) / 2;
    const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    return s > 0.35 && l > 0.12 && l < 0.9;
  }
  const lum = h => channels(h).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  const memo = fn => { const m = new Map(); const f = el => { if (!m.has(el)) m.set(el, fn(el)); return m.get(el); }; return f; };

  const OVERLAY_RE = /(cookie|consent|gdpr|modal|popup|pop-up|overlay|paywall|lightbox|subscribe-?prompt|welcome|newsletter-?popup|onetrust|didomi|cmp)/i;
  // True if this node, or any ancestor, is a dialog or wall rather than the site.
  const inOverlay = memo(n => {
    if (!n || n === document.body || n.nodeType !== 1) return false;
    const role = n.getAttribute('role');
    if (role === 'dialog' || role === 'alertdialog' || n.getAttribute('aria-modal') === 'true' || n.tagName === 'DIALOG') return true;
    if (getComputedStyle(n).position === 'fixed') {
      const r = n.getBoundingClientRect();
      if (r.width * r.height > W * H * 0.3) return true; // full-screen fixed layers are walls
    }
    if (OVERLAY_RE.test((n.id || '') + ' ' + (typeof n.className === 'string' ? n.className : ''))) return true;
    return inOverlay(n.parentElement);
  });

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < -50 || r.right < 0 || r.left > W) return false;
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  const ok = el => visible(el) && !inOverlay(el);

  // The color you actually see behind an element: the first opaque ancestor.
  // <html> with no color shows the body's background (CSS canvas rule).
  const painted = memo(n => (!n || n.nodeType !== 1)
    ? (document.body && hex(getComputedStyle(document.body).backgroundColor))
    : hex(getComputedStyle(n).backgroundColor) || painted(n.parentElement));
  const backgroundOf = el => painted(el) || '#ffffff'; // browser default

  function tally() {
    const m = new Map();
    return {
      add(k, w = 1) { if (k) m.set(k, (m.get(k) || 0) + w); },
      weight: k => m.get(k) || 0,
      list: () => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k),
      top() { return this.list()[0] || null; },
    };
  }

  // ---- Fonts ------------------------------------------------------------
  const SYSTEM = /^(-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|ui-serif|ui-monospace|sf pro.*|sf mono|\.sf.*|segoe ui.*|roboto|helvetica neue|helvetica|arial|verdana|tahoma|trebuchet ms|georgia|times new roman|times|gill sans.*|lucida grande|menlo|monaco|consolas|courier new|courier|avenir.*|optima|palatino.*|baskerville|hoefler text|apple color emoji|segoe ui emoji|noto color emoji|ubuntu|cantarell|oxygen.*|fira sans|droid sans|open sans)$/i;
  const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|emoji|math)$/i;
  const loaded = new Set();
  document.fonts.forEach(f => { if (f.status === 'loaded') loaded.add(f.family.replace(/["']/g, '').trim().toLowerCase()); });
  const sheets = [...document.querySelectorAll('link[rel~="stylesheet"][href], style')].map(l => l.href || l.textContent.slice(0, 4000)).join(' ').toLowerCase();
  // Self-hosted copies of Google fonts carry build suffixes ("Instrument Sans
  // Variable", "__Inter_d65c78", "Inter Fallback"). Strip them, then match the
  // plain name against well-known Google families.
  const GOOGLE = /^(inter|inter tight|instrument sans|instrument serif|roboto( (mono|slab|serif|condensed|flex))?|open sans|lato|montserrat|poppins|oswald|raleway|nunito( sans)?|merriweather( sans)?|playfair display|source (sans|serif|code) (3|4|pro)|pt (sans|serif|mono)|noto (sans|serif)( display)?|work sans|dm (sans|serif display|serif text|mono)|manrope|rubik|karla|lora|libre (baskerville|franklin|caslon text)|eb garamond|cormorant( garamond)?|crimson (text|pro)|space (grotesk|mono)|ibm plex (sans|serif|mono)|fira (sans|code|mono)|jetbrains mono|archivo( narrow| black)?|barlow( condensed)?|bebas neue|anton|outfit|plus jakarta sans|figtree|sora|lexend|urbanist|mulish|quicksand|josefin sans|cabin|bitter|spectral|newsreader|fraunces|literata|alegreya( sans)?|zilla slab|public sans|red hat (display|text)|be vietnam pro|onest|geist( mono)?|bricolage grotesque|schibsted grotesk|hanken grotesk|albert sans|epilogue|syne|unbounded|chivo|overpass|ubuntu|inconsolata|domine|vollkorn|gelasio|young serif|abril fatface)$/i;
  function cleanName(fam) {
    let n = fam.replace(/^__/, '').replace(/_[0-9a-f]{5,}$/i, '').replace(/_/g, ' ').trim(), prev;
    do { prev = n; n = n.replace(/\s+(variable|var|vf|fallback|web|webfont)$/i, '').trim(); } while (n !== prev && n);
    return n || fam;
  }
  function fontSource(fam) {
    if (GOOGLE.test(fam)) return 'google';
    if (/fonts\.googleapis\.com|fonts\.bunny\.net/.test(sheets) && sheets.includes('family=' + fam.toLowerCase().replace(/\s+/g, '+'))) return 'google';
    return /typekit\.net/.test(sheets) ? 'adobe' : 'web';
  }
  function resolveFont(stack) {
    if (!stack) return null;
    const fams = stack.split(',').map(s => s.trim().replace(/^["']|["']$/g, ''));
    const generic = (fams.find(f => /^(serif|sans-serif|monospace)$/i.test(f)) || 'sans-serif').toLowerCase();
    const named = fams.find(f => loaded.has(f.toLowerCase()));
    if (named) return { name: cleanName(named), kind: fontSource(cleanName(named)), generic };
    const first = fams.find(f => !GENERIC.test(f));
    if (!first) return { name: 'System UI', kind: 'system', generic };
    if (SYSTEM.test(first)) return { name: first, kind: 'system', generic };
    // Declared but not seen loading: may be a Google font still in flight.
    const clean = cleanName(first);
    return { name: clean, kind: fontSource(clean) === 'google' ? 'google' : 'unverified', generic };
  }

  // ---- Reading text --------------------------------------------------------
  const roots = [...document.querySelectorAll('article, main, [role="main"], .post, .content, .entry-content, .gh-content, .body.markup')].filter(ok);
  const outside = p => !p.closest('nav, header, footer, form, button');
  let paras = [...new Set((roots.length ? roots : [document.body]).flatMap(r => [...r.querySelectorAll('p, li')]))]
    .filter(p => p.textContent.trim().length > 40 && outside(p) && ok(p));
  if (paras.length < 3) {
    paras = [...document.querySelectorAll('p, li, td, div')].filter(p => {
      const own = [...p.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      return own.length > 40 && outside(p) && ok(p);
    });
  }
  paras = paras.slice(0, 80).map(el => ({ el, bg: backgroundOf(el), style: getComputedStyle(el), w: Math.min(el.textContent.length, 600) }));

  // ---- Page background: what covers most of the screen ---------------------
  // A 5x5 grid of points. Paragraph backgrounds alone get fooled by colored
  // promo blocks; the body tag is often transparent.
  const grid = tally();
  let gridN = 0;
  for (let gx = 1; gx <= 5; gx++) for (let gy = 1; gy <= 5; gy++) {
    const el = document.elementFromPoint(W * gx / 6, H * gy / 6);
    // Photos and video fill the screen on many home pages; the placeholder
    // color behind them is not the page background.
    const media = el && el.closest('img, picture, video, canvas, iframe, figure, svg');
    const c = el && !media && !inOverlay(el) ? painted(el) : null;
    if (c) { grid.add(c); gridN++; } // unpainted gaps say nothing about the brand
  }
  const paraBg = tally();
  for (const p of paras) paraBg.add(p.bg, p.w);
  const gridTop = grid.top();
  let pageBg = gridTop && grid.weight(gridTop) >= gridN * 0.4 ? gridTop : (paraBg.top() || gridTop || '#ffffff');
  // If nothing readable sits on that color, the reading background wins.
  if (paras.length && !paraBg.weight(pageBg)) pageBg = paraBg.top();

  // Text and body font come from paragraphs on the page background when
  // there are any (a red promo block has white text that isn't the brand).
  const onPage = paras.filter(p => p.bg === pageBg);
  const text = tally(), body = tally(), linkC = tally(), underline = tally();
  for (const p of onPage.length ? onPage : paras) {
    text.add(hex(p.style.color), p.w);
    body.add(p.style.fontFamily, p.w);
    for (const a of p.el.querySelectorAll('a[href]')) {
      if (!ok(a)) continue;
      const as = getComputedStyle(a), c = hex(as.color);
      linkC.add(c);
      const shadow = (as.boxShadow.match(/(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})/i) || [])[0];
      const deco = (parseFloat(as.borderBottomWidth) > 0 && hex(as.borderBottomColor))
        || (as.textDecorationLine.includes('underline') && hex(as.textDecorationColor))
        || (shadow && hex(shadow));
      if (deco && deco !== c) underline.add(deco);
    }
  }

  // ---- Headings -----------------------------------------------------------
  const heads = [...document.querySelectorAll('h1, h2, h3, [class*="title"], [class*="headline"]')]
    .filter(h => h.textContent.trim().length > 2 && !h.closest('footer, form') && ok(h)).slice(0, 40);
  const head = tally();
  for (const h of heads) {
    const s = getComputedStyle(h), size = parseFloat(s.fontSize);
    if (size >= 18) head.add(s.fontFamily, size * (h.tagName === 'H1' ? 3 : 1));
  }
  if (!head.top()) for (const h of heads) head.add(getComputedStyle(h).fontFamily);

  // ---- Buttons: primary, text on primary, radius, button font -------------
  const btns = [];
  for (const b of document.querySelectorAll('button, a[class*="btn"], a[class*="button"], a[class*="cta"], a[class*="subscribe"], input[type="submit"], input[type="button"], [role="button"]')) {
    if (b.matches(':disabled') || b.getAttribute('aria-disabled') === 'true' || !ok(b)) continue;
    const s = getComputedStyle(b), r = b.getBoundingClientRect();
    if (parseFloat(s.opacity) < 0.9 || r.width < 32 || r.height < 16 || r.width > W * 0.9) continue;
    const fill = hex(s.backgroundColor);
    if (!fill || fill === pageBg) continue;
    if (!isColorful(fill) && contrast(fill, pageBg) < 1.5) continue; // tinted tabs and chips, not CTAs
    if (!(b.textContent || b.value || '').trim()) continue;
    // Buttons glued to an email field often have one-sided corners: weigh them less.
    const inEmailForm = !!b.closest('form')?.querySelector('input[type="email"]');
    btns.push({ fill, fg: hex(s.color), font: s.fontFamily, corner: parseFloat(s.borderTopLeftRadius) || 0,
      uniform: s.borderTopLeftRadius === s.borderTopRightRadius && !inEmailForm, w: r.width * r.height * (inEmailForm ? 0.5 : 1) });
  }
  const fills = tally();
  for (const b of btns) fills.add(b.fill, b.w + 2000);
  const primary = fills.list().find(isColorful) || fills.top(); // a colorful CTA beats a neutral one
  const fg = tally(), radius = tally(), btnFont = tally();
  for (const b of btns.filter(b => b.fill === primary)) {
    fg.add(b.fg, b.w);
    btnFont.add(b.font, b.w);
    radius.add(String(b.corner), b.uniform ? b.w : b.w * 0.2);
  }
  // One px value, as beehiiv's theme takes it. 999 means fully rounded.
  const radiusPx = radius.top() === null ? null : Math.min(Math.round(parseFloat(radius.top())), 999);

  // ---- Logo ---------------------------------------------------------------
  const logoEl = [...document.querySelectorAll('header img, header svg, nav img, nav svg, [class*="logo"] img, [class*="logo"] svg, img[class*="logo"], svg[class*="logo"], a[href="/"] img, a[href="/"] svg, img[alt*="logo" i]')]
    .map(el => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ el, r }) => r.width >= 24 && r.height >= 12 && r.top < 400 && !(el.tagName === 'IMG' && /spin|loader|loading|avatar|zoom/i.test(el.src)) && ok(el))
    .map(c => {
      const cls = c.el.className.baseVal ?? c.el.className;
      const hint = /logo|brand|wordmark/i.test(`${cls} ${c.el.getAttribute('alt') || ''} ${c.el.src || ''} ${c.el.parentElement?.className || ''}`);
      return { ...c, score: (hint ? 10 : 0) + (c.el.closest(`a[href="/"], a[href="${location.origin}/"]`) ? 5 : 0) - c.r.top / 100 };
    })
    .sort((a, b) => b.score - a.score)[0]?.el;
  const meta = n => document.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content || null;
  const icon = document.querySelector('link[rel="apple-touch-icon"], link[rel="icon"][sizes], link[rel="icon"]');
  let logo = null;
  if (logoEl?.tagName === 'IMG') logo = { kind: 'image', url: logoEl.currentSrc || logoEl.src };
  else if (logoEl) {
    const svg = logoEl.outerHTML.includes('xmlns') ? logoEl.outerHTML : logoEl.outerHTML.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    logo = { kind: 'inline svg', url: svg.length < 60000 ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : null };
  } else if (icon) logo = { kind: 'icon', url: icon.href };

  // ---- Accent candidates: colorful, part of the look, ranked --------------
  // Links are measured separately, so they are not candidates here.
  const brand = tally();
  for (const el of document.querySelectorAll('header, header *, nav, nav *, [class*="hero"], [class*="hero"] *, hr, [class*="logo"] *, [class*="badge"], [class*="tag"]')) {
    if (!ok(el)) continue;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    const area = Math.min(r.width * r.height, W * 200);
    // Link text color is measured separately (and is often the browser default).
    for (const [c, w] of [[s.backgroundColor, area], [el.closest('a') ? null : s.color, el.textContent.length * 20],
      [['path', 'svg', 'rect'].includes(el.tagName) && s.fill, area],
      [parseFloat(s.borderBottomWidth) >= 1 && s.borderBottomColor, r.width * 4]]) {
      const h = c && hex(c);
      if (h && isColorful(h)) brand.add(h, w);
    }
  }
  // A colored link underline is usually the brand's accent (Stratechery's orange).
  for (const u of underline.list()) if (isColorful(u)) brand.add(u, 1e9 * underline.weight(u));
  const theme = hex(meta('theme-color'));
  if (theme && isColorful(theme)) brand.add(theme, 4000);
  const textHex = text.top(), linkHex = linkC.top();
  const accents = brand.list().filter(h => ![primary, textHex, pageBg, linkHex].includes(h));

  const border = tally();
  for (const el of [...document.querySelectorAll('hr, input, [class*="card"], [class*="border"], header, footer')].slice(0, 200)) {
    if (!ok(el)) continue;
    const s = getComputedStyle(el);
    for (const side of ['Top', 'Bottom']) {
      const c = parseFloat(s[`border${side}Width`]) >= 1 && hex(s[`border${side}Color`]);
      if (c && !isColorful(c) && c !== pageBg) border.add(c);
    }
  }

  const gen = (meta('generator') || '').toLowerCase();
  const has = sel => !!document.querySelector(sel);
  const platform = /ghost/.test(gen) ? 'Ghost'
    : /wordpress/.test(gen) || has('link[href*="/wp-content/"], script[src*="/wp-content/"], script[src*="/wp-includes/"]') ? 'WordPress'
    : has('[src*="substack"], [href*="substackcdn"], [href*="substack.com"]') ? 'Substack'
    : has('[src*="beehiiv"], [href*="beehiiv"]') ? 'beehiiv'
    : /squarespace/.test(gen) ? 'Squarespace' : /webflow/.test(gen) ? 'Webflow' : 'Unknown';

  const clean = t => (t || '').replace(/\s+/g, ' ').trim();
  return {
    source: location.href,
    title: meta('og:site_name') || document.title,
    platform,
    measured_at: new Date().toISOString(),
    background: pageBg,
    text: textHex,
    primary: primary || null,
    text_on_primary: primary ? fg.top() : null,
    link: linkHex,
    link_decoration: underline.top(),
    accents,
    border: border.top(),
    heading_font: resolveFont(head.top() || body.top()),
    body_font: resolveFont(body.top()),
    button_font: resolveFont(btnFont.top()),
    radius_px: radiusPx,
    logo,
    // For the preview only.
    tagline: clean(meta('og:description') || meta('description')),
    headlines: [...new Set([...document.querySelectorAll('article h2, article h3, h2 a, h3 a, [class*="post"] h2, [class*="post"] h3, [class*="title"] a, a[class*="title"]')]
      .filter(ok).map(h => clean(h.textContent)).filter(t => t.length > 15 && t.length < 160))].slice(0, 3),
    counts: { paragraphs: paras.length, headings: heads.length, buttons: btns.length,
      overlays: [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(visible).length },
  };
}
