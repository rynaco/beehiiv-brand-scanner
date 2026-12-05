
const $ = id => document.getElementById(id);
let current = null;

// ---------- Scan ----------
const STEPS = ['Checking the address', 'Opening your site in a real browser', 'Closing pop-ups and measuring the home page', 'Reading a post for link and body styles', 'Writing your prompt'];

$('scan').addEventListener('submit', async e => {
  e.preventDefault();
  const url = $('url').value.trim();
  if (!url) return;
  $('go').disabled = true;
  $('error').hidden = true;
  $('result').hidden = true;
  showSteps(0);
  let step = 0;
  const timer = setInterval(() => { if (step < STEPS.length - 2) showSteps(++step); }, 3500);
  try {
    const r = await fetch('/api/scan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
    const data = await r.json().catch(() => ({ error: 'The scanner sent back something odd.' }));
    if (r.status === 429) throw Object.assign(new Error(data.error || 'The scanner is busy. Give it a minute.'), { plain: true });
    if (!r.ok || data.error) throw new Error(data.error || 'Scan failed.');
    showSteps(STEPS.length - 1);
    render(data);
    history.replaceState(null, '', '?url=' + encodeURIComponent(url));
  } catch (err) {
    $('error').textContent = err.message + (err.plain ? '' : ' Sites behind a login or a bot check can\'t be scanned.');
    $('error').hidden = false;
  } finally {
    clearInterval(timer);
    $('status').hidden = true;
    $('go').disabled = false;
  }
});

function showSteps(active) {
  $('status').hidden = false;
  $('steps').innerHTML = STEPS.map((s, i) => `<li class="${i < active ? 'done' : i === active ? 'on' : ''}">${s}</li>`).join('');
}

// ---------- Helpers ----------
const isHex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function lum(h) {
  const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  if (!isHex(a) || !isHex(b)) return null;
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}

// Closest Google Font for licensed or system fonts: only rows that beat the
// generic fallback (serif -> Source Serif 4, mono -> Space Mono, else Inter).
const SUBS = [
  [/american grotesk.*compressed|druk|knockout|compressed|condensed/i, 'Oswald'],
  [/freight.*sans|proxima|avenir|gotham|brandon|museo sans|futura/i, 'Montserrat'],
  [/gill sans|verdana|tahoma|trebuchet|lucida/i, 'Lato'],
  [/american grotesk|grotesk|grotesque/i, 'Archivo'],
];
const EMAIL_SAFE = { serif: 'Georgia', monospace: 'Courier New', 'sans-serif': 'Helvetica' };
// Installed everywhere and safe in email, but not in beehiiv's website font list.
const WEB_SAFE = /^(arial|helvetica|helvetica neue|georgia|times|times new roman|verdana|tahoma|trebuchet ms|courier|courier new)$/i;

// Everything the page and the prompt say about one font, worked out once.
function fontInfo(f) {
  if (!f) return { name: 'not found', label: 'not found', tag: 'missing', note: '', use: null, sub: false, email: 'Helvetica' };
  const sub = (SUBS.find(([re]) => re.test(f.name)) || [])[1] || { serif: 'Source Serif 4', monospace: 'Space Mono' }[f.generic] || 'Inter';
  const email = EMAIL_SAFE[f.generic] || 'Helvetica';
  if (f.kind === 'google') return { name: f.name, label: 'Google Font', tag: 'google', note: "Free. Likely in beehiiv's font list.", use: f.name, sub: false, email };
  if (WEB_SAFE.test(f.name)) return { name: f.name, label: 'web-safe font', tag: 'system', note: `Fine in email as is. For the website, use ${sub}.`, use: sub, sub: true, webSafe: true, email: f.name };
  if (f.kind === 'system') return { name: f.name, label: 'system font', tag: 'system', note: `Renders differently per device. Suggested: ${sub}.`, use: sub, sub: true, system: true, email };
  const label = f.kind === 'adobe' ? 'Adobe Fonts' : 'licensed or self-hosted';
  return { name: f.name, label, tag: f.kind, note: `Upload it as a custom font if you own it, or use ${sub}.`, use: sub, sub: true, email };
}

function loadGoogleFont(name) {
  if (!name || document.querySelector(`link[data-font="${name}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.dataset.font = name;
  l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;600;700&display=swap`;
  document.head.appendChild(l);
}

// The scan result plus everything derived from it, so nothing is computed twice.
function derive(d) {
  const fonts = { heading: fontInfo(d.heading_font), body: fontInfo(d.body_font), button: fontInfo(d.button_font || d.body_font) };
  return {
    ...d,
    fonts,
    accent: d.accents?.[0] || null,
    textOnBg: contrast(d.text, d.background),
    textOnPrimary: contrast(d.text_on_primary, d.primary),
    radiusLabel: d.radius_px == null ? 'not found' : d.radius_px >= 999 ? 'fully rounded' : d.radius_px + 'px',
  };
}

// ---------- Render ----------
function render(raw) {
  const d = current = derive(raw);
  $('result').hidden = false;
  // App-style and animated sites have no regular text to measure. Say so plainly.
  if (!raw.text && !raw.heading_font) {
    $('error').textContent = "We couldn't find regular text or buttons on this page, so there isn't much to measure. Interactive or animated sites do this. Try a page with articles on it.";
    $('error').hidden = false;
  }
  $('r-title').textContent = d.title || new URL(d.source).hostname;
  $('r-platform').textContent = (d.platform !== 'Unknown' ? d.platform + ' · ' : '') + 'measured ' + new Date(d.measured_at).toLocaleString();
  $('r-source').textContent = (d.pages || [d.source]).map(u => new URL(u).pathname === '/' ? new URL(u).hostname : new URL(u).pathname).join(' + ');
  $('r-source').href = d.source;
  $('r-logo').src = d.logo?.url || '';
  // No screenshot: give the preview the full width.
  $('r-shot').closest('figure').hidden = !d.screenshot;
  document.querySelector('.compare').classList.toggle('single', !d.screenshot);
  if (d.screenshot) $('r-shot').src = d.screenshot;

  const none = d.primary ? 'not found' : 'none on site';
  const colors = [
    ['Background', d.background], ['Text on background', d.text], ['Primary (buttons)', d.primary || none], ['Text on primary', d.text_on_primary || none],
    ['Border', d.border], ['Link', d.link], ['Accent', d.accent],
  ];
  $('swatches').innerHTML = colors.map(([k, v]) => `<div class="sw" data-copy="${esc(v || 'not found')}" title="Click to copy"><span class="chip ${isHex(v) ? '' : 'none'}" style="${isHex(v) ? 'background:' + v : ''}"></span><span><b>${esc(k)}</b><code>${esc(v || 'not found')}</code></span></div>`).join('');

  $('fonts').innerHTML = [['Headings', d.fonts.heading, d.heading_font], ['Body', d.fonts.body, d.body_font], ['Buttons', d.fonts.button, d.button_font || d.body_font]].map(([k, s, f]) => {
    loadGoogleFont(s.use);
    return `<div class="font-row"><div class="role">${k}</div><div class="name" style="font-family:'${esc(s.use || '')}', ${f ? f.generic : 'sans-serif'}">${esc(s.name)}<span class="tag ${s.tag}">${s.label}</span></div>${s.note ? `<div class="sub">${esc(s.note)}</div>` : ''}</div>`;
  }).join('');
  $('shape').innerHTML = `<div class="font-row"><div class="role">Border radius</div><div class="name">${esc(d.radiusLabel)}</div></div>`;

  // Notes come from the final values, so a later page never has to un-say them.
  const checks = [];
  if (d.textOnBg && d.textOnBg < 2) checks.push(['warn', `Text and background came back almost the same (${d.textOnBg}:1). That\'s probably a misread, so check both before you paste.`]);
  else if (d.textOnBg) checks.push([d.textOnBg >= 4.5 ? 'ok' : 'warn', `Text on background: ${d.textOnBg}:1 ${d.textOnBg >= 4.5 ? 'passes' : 'is below'} WCAG AA (4.5)`]);
  if (d.textOnPrimary) checks.push([d.textOnPrimary >= 4.5 ? 'ok' : 'warn', `Text on primary: ${d.textOnPrimary}:1 ${d.textOnPrimary >= 4.5 ? 'passes WCAG AA' : 'is below WCAG AA. Kept as measured, so it\'s your call to change it.'}`]);
  for (const [k, s] of Object.entries(d.fonts)) if (s.sub) checks.push(['warn', `${k[0].toUpperCase() + k.slice(1)} font: ${s.name} needs a substitute or upload in beehiiv.`]);
  if (!d.primary) checks.push(['info', 'No filled buttons on the site, so primary is set to none on site.']);
  if (!d.text) checks.push(['info', 'Couldn\'t find body text, so text color and body font may be missing.']);
  if (d.read_archive) checks.push(['info', 'Home page is a welcome wall, so styles came from /archive.']);
  if (d.counts?.overlays) checks.push(['info', `${d.counts.overlays} pop-up(s) were open and were skipped.`]);
  $('checks').innerHTML = checks.map(([c, t]) => `<li class="${c}">${esc(t)}</li>`).join('');

  renderMock(d);
  $('prompt').textContent = promptText(d);
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderMock(d) {
  const m = $('mock');
  const pick = (...vs) => vs.find(isHex);
  const vars = {
    '--b-bg': pick(d.background, '#ffffff'), '--b-text': pick(d.text, '#111111'),
    '--b-primary': pick(d.primary, d.text, '#111111'), '--b-on': pick(d.text_on_primary, d.background, '#ffffff'),
    '--b-accent': pick(d.accent, d.primary, '#888888'), '--b-border': pick(d.border) || 'rgba(127,127,127,0.25)',
    '--b-link': pick(d.link) || 'inherit', '--b-radius': (d.radius_px ?? 6) + 'px',
    '--b-head': `'${d.fonts.heading.use || d.fonts.heading.name}', ${d.heading_font?.generic || 'sans-serif'}`,
    '--b-body': `'${d.fonts.body.use || d.fonts.body.name}', ${d.body_font?.generic || 'sans-serif'}`,
    '--b-btn': `'${d.fonts.button.use || d.fonts.button.name}', sans-serif`,
  };
  for (const [k, v] of Object.entries(vars)) m.style.setProperty(k, v);
  const name = d.title || 'Your publication';
  const heads = [...(d.headlines || []), 'This week in the newsletter', 'A story readers loved', 'The one thing to know today'].slice(0, 3);
  m.innerHTML = `
    <div class="m-nav"><div class="m-brand">${d.logo?.url ? `<img src="${esc(d.logo.url)}" alt="">` : esc(name)}</div>
      <div class="m-links"><span>Archive</span><span>About</span><button class="m-btn">Subscribe</button></div></div>
    <div class="m-hero"><h4>${esc(name)}</h4><p>${esc((d.tagline || 'Your tagline here.').slice(0, 140))}</p>
      <div class="m-form"><span>Enter your email</span><button class="m-btn">Subscribe</button></div></div>
    <div class="m-posts">${heads.map(h => `<div class="m-post"><div class="img"></div><div class="t">${esc(h)}</div><div class="x"><a href="#">Read more</a></div></div>`).join('')}</div>
    <div class="m-foot"><span>© ${new Date().getFullYear()} ${esc(name)}</span><span>Privacy · Terms</span></div>`;
}

// The prompt follows PROMPT-TEMPLATE.md: beehiiv's own website theme slot
// keys (save_site_theme), a per-template email section, and an OK before saving.
const emailFont = s => (s.webSafe ? s.name : `${s.name} (fallback ${s.email})`);

function promptText(d) {
  const v = x => x || 'not found';
  const { heading, body, button } = d.fonts;
  const primary = d.primary || 'none on my site (no filled buttons). Suggest one from these colors and tell me why';
  const px = d.radius_px == null ? null : Math.min(d.radius_px, 999) + 'px';
  const radius = px ? (d.radius_px >= 999 ? '999px (fully rounded, use the maximum)' : px) : 'not found, keep the current setting';
  const L = [
    `Restyle my publication to match my brand. Values measured from my current site (${d.source}) on ${d.measured_at.slice(0, 10)}.`,
    '',
    'Website theme (save_site_theme):',
    `background_color ${v(d.background)}`,
    `text_on_background_color ${v(d.text)}`,
    `primary_color ${primary}`,
    `text_on_primary_color ${v(d.text_on_primary)}`,
    `secondary_color ${d.accent || d.primary || v(d.text)}`,
    `border_color ${v(d.border)}`,
    `border_radius ${radius}`,
    `header_font ${heading.name}`,
    `body_font ${body.name}`,
    `button_font ${button.name}`,
    '',
    "Email, suggested from my site's look (a post template I'll use from now on):",
    `paragraph_font_family ${emailFont(body)}, paragraph_color ${v(d.text)}`,
    `h1 to h6 font family ${emailFont(heading)}, color ${v(d.text)}`,
    `inline_link_color ${d.link || d.primary || v(d.text)}`,
    `button_background_color ${d.primary || v(d.text)}, button_text_color ${d.text_on_primary || v(d.background)}, button_border_radius ${px || 'keep the current setting'}`,
    `background_color ${v(d.background)}`,
    '',
    "Show me current versus proposed before saving, and don't publish anything.",
  ];
  const notes = [];
  for (const s of new Map([heading, body, button].filter(s => s.sub).map(s => [s.name, s])).values()) {
    notes.push(s.webSafe ? `${s.name} is a web-safe font: keep it for email, and use ${s.use} on the website.`
      : s.system ? `${s.name} is a system font that looks different on each device. Use ${s.use} instead.`
      : `${s.name} is a licensed font that may not be in beehiiv. Use ${s.use} unless I upload ${s.name} as a custom font.`);
  }
  if (d.textOnBg && d.textOnBg < 2) notes.push(`Text and background measured almost the same (${d.textOnBg}:1), which is probably a misread. Ask me for the right text and background colors before saving.`);
  if (d.textOnPrimary && d.textOnPrimary < 4.5) notes.push(`Text on primary is ${d.textOnPrimary}:1, below WCAG AA. Keep it, but flag it.`);
  if (notes.length) L.push('', ...notes);
  L.push('', "I'll upload my logo myself. Tell me where.");
  return L.join('\n');
}

// ---------- brand.md (same format as the bring-your-brand skill) ----------
function brandMd(d) {
  const q = v => (isHex(v) ? `"${v}"` : v || 'not found');
  const none = d.primary ? 'not found' : 'none on site';
  const row = (role, s) => `| ${role} | ${s.name} | ${s.sub ? 'no' : s.tag === 'missing' ? 'n/a' : 'likely'} | ${s.sub ? s.use : ''} |`;
  const pass = r => (r ? (r >= 4.5 ? 'yes' : 'no') : '');
  return `---
source: ${d.source}
background: ${q(d.background)}
text: ${q(d.text)}
primary: ${d.primary ? q(d.primary) : none}
text_on_primary: ${d.text_on_primary ? q(d.text_on_primary) : none}
accent: ${q(d.accent)}
border: ${q(d.border)}
heading_font: ${d.fonts.heading.name}
body_font: ${d.fonts.body.name}
button_font: ${d.fonts.button.name}
radius: ${d.radius_px == null ? 'not found' : d.radius_px + 'px'}
logo: ${d.logo?.url && !d.logo.url.startsWith('data:') ? d.logo.url : d.logo ? d.logo.kind : 'not found'}
---

# Brand file: ${d.title || ''}

Pages read: ${(d.pages || [d.source]).join(', ')}
Extracted: ${d.measured_at.slice(0, 10)} (brand scanner, rendered styles)
Confirmed by publisher: not yet

## Contrast

| Pair | Ratio | Passes AA |
| --- | --- | --- |
| Text on background | ${d.textOnBg ?? ''} | ${pass(d.textOnBg)} |
| Text on primary | ${d.textOnPrimary ?? ''} | ${pass(d.textOnPrimary)} |

## Fonts in beehiiv

| Role | Measured | Available in beehiiv | Substitute, if needed |
| --- | --- | --- | --- |
${row('Heading', d.fonts.heading)}
${row('Body', d.fonts.body)}
${row('Button', d.fonts.button)}
`;
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('dl-brand').addEventListener('click', () => current && download('brand.md', brandMd(current), 'text/markdown'));
$('dl-json').addEventListener('click', () => {
  if (!current) return;
  const { screenshot, fonts, ...rest } = current;
  download('brand.json', JSON.stringify(rest, null, 2), 'application/json');
});

async function copy(text, el, label) {
  await navigator.clipboard.writeText(text);
  const old = el.textContent;
  el.textContent = label;
  setTimeout(() => (el.textContent = old), 1400);
}
$('copy').addEventListener('click', e => copy($('prompt').textContent, e.target, 'Copied ✓'));
$('swatches').addEventListener('click', e => { const s = e.target.closest('.sw'); if (s) copy(s.dataset.copy, s.querySelector('code'), 'copied'); });

// ---------- Entry points ----------
const preset = new URLSearchParams(location.search).get('url');
if (preset) $('url').value = preset;
