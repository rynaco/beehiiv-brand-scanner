import { extractBrand } from './extract.js';

const $ = id => document.getElementById(id);
let current = null;

// ---------- Scan ----------
const STEPS = ['Checking the address', 'Opening your site in a headless browser', 'Closing pop-ups and measuring the home page', 'Reading a post for link and body styles', 'Building your prompt'];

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
    const data = await r.json().catch(() => ({ error: 'The scanner returned something unexpected.' }));
    if (!r.ok || data.error) throw new Error(data.error || 'Scan failed.');
    showSteps(STEPS.length - 1);
    render(data);
    history.replaceState(null, '', '?url=' + encodeURIComponent(url));
  } catch (err) {
    $('error').textContent = err.message + ' If the site needs a login or blocks bots, try the bookmarklet below.';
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

// Closest Google Font for licensed or system fonts. A suggestion, labelled as one.
const SUBS = [
  [/tiempos|georgia|times|charter|lyon|freight text|publico|merriweather/i, 'Source Serif 4'],
  [/spectral/i, 'Spectral'], [/lora/i, 'Lora'],
  [/american grotesk.*compressed|druk|knockout|compressed|condensed/i, 'Oswald'],
  [/s[öo]hne|graphik|gt america|helvetica|arial|sf pro|system|segoe|-apple-system|aktiv|neue haas/i, 'Inter'],
  [/freight.*sans|proxima|avenir|gotham|brandon|museo sans|futura/i, 'Montserrat'],
  [/gill sans|verdana|tahoma|trebuchet|lucida/i, 'Lato'],
  [/mono|courier|menlo|consolas/i, 'Space Mono'],
  [/american grotesk|grotesk|grotesque/i, 'Archivo'],
];
function substitute(f) {
  if (!f) return null;
  for (const [re, name] of SUBS) if (re.test(f.name)) return name;
  return f.generic === 'serif' ? 'Source Serif 4' : f.generic === 'monospace' ? 'Space Mono' : 'Inter';
}
function fontStatus(f) {
  if (!f) return { label: 'not found', tag: 'unverified', note: '', use: null };
  if (f.kind === 'google') return { label: 'Google Font', tag: 'google', note: 'Free. Likely in beehiiv\'s font list.', use: f.name };
  if (f.kind === 'system') return { label: 'system font', tag: 'system', note: `Renders differently per device. Suggested: ${substitute(f)}.`, use: substitute(f), sub: true };
  if (f.kind === 'adobe') return { label: 'Adobe Fonts', tag: 'adobe', note: `Licensed. Upload it as a custom font, or use ${substitute(f)}.`, use: substitute(f), sub: true };
  return { label: 'licensed or self-hosted', tag: 'web', note: `Upload it as a custom font if you own the files, or use ${substitute(f)}.`, use: substitute(f), sub: true };
}

function loadGoogleFont(name) {
  if (!name || document.querySelector(`link[data-font="${name}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.dataset.font = name;
  l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@400;600;700&display=swap`;
  document.head.appendChild(l);
}

// ---------- Render ----------
function render(d) {
  current = d;
  $('result').hidden = false;
  $('r-title').textContent = d.title || new URL(d.source).hostname;
  $('r-platform').textContent = (d.platform && d.platform !== 'Unknown' ? d.platform + ' · ' : '') + 'measured ' + new Date(d.measured_at).toLocaleString();
  $('r-source').textContent = (d.pages || [d.source]).map(u => new URL(u).pathname === '/' ? new URL(u).hostname : new URL(u).pathname).join(' + ');
  $('r-source').href = d.source;
  $('r-logo').src = (d.logo && d.logo.url) || d.favicon || '';
  // Bookmarklet results have no screenshot: give the preview the full width.
  const shotFig = $('r-shot').closest('figure');
  shotFig.hidden = !d.screenshot;
  document.querySelector('.compare').classList.toggle('single', !d.screenshot);
  if (d.screenshot) $('r-shot').src = d.screenshot;

  const colors = [
    ['Background', d.background], ['Text', d.text], ['Primary (buttons)', d.primary], ['Text on primary', d.text_on_primary],
    ['Link', d.link || 'not found'], ['Accent', d.accent], ['Border', d.border], ['Link underline', d.link_decoration],
  ].filter(([k, v]) => v || k !== 'Link underline');
  $('swatches').innerHTML = colors.map(([k, v]) => `<div class="sw" data-copy="${esc(v)}" title="Click to copy"><span class="chip ${isHex(v) ? '' : 'none'}" style="${isHex(v) ? 'background:' + v : ''}"></span><span><b>${esc(k)}</b><code>${esc(v || 'not found')}</code></span></div>`).join('');

  const fonts = [['Headings', d.heading_font], ['Body', d.body_font], ['Buttons', d.button_font]];
  $('fonts').innerHTML = fonts.map(([k, f]) => {
    const s = fontStatus(f);
    if (s.use) loadGoogleFont(s.use);
    return `<div class="font-row"><div class="role">${k}</div><div class="name" style="font-family:'${esc(s.use || '')}', ${f ? f.generic : 'sans-serif'}">${esc(f ? f.name : 'not found')}<span class="tag ${s.tag}">${s.label}</span></div>${s.note ? `<div class="sub">${esc(s.note)}</div>` : ''}</div>`;
  }).join('');
  $('shape').innerHTML = `<div class="font-row"><div class="role">Button corners</div><div class="name">${esc(d.radius)}</div></div>`;

  const checks = [];
  const tb = contrast(d.text, d.background), tp = contrast(d.text_on_primary, d.primary);
  if (tb) checks.push([tb >= 4.5 ? 'ok' : 'warn', `Text on background: ${tb}:1 ${tb >= 4.5 ? 'passes' : 'is below'} WCAG AA (4.5)`]);
  if (tp) checks.push([tp >= 4.5 ? 'ok' : 'warn', `Text on primary: ${tp}:1 ${tp >= 4.5 ? 'passes' : 'is below'} WCAG AA. ${tp >= 4.5 ? '' : 'Kept as measured: your call to change it.'}`]);
  for (const [k, f] of fonts) { const s = fontStatus(f); if (s.sub) checks.push(['warn', `${k}: ${f.name} needs a substitute or upload in beehiiv.`]); }
  for (const n of d.notes || []) checks.push(['info', n]);
  if (d.counts) checks.push(['info', `Measured ${d.counts.paragraphs} text blocks, ${d.counts.headings} headings, ${d.counts.buttons} buttons.`]);
  $('checks').innerHTML = checks.map(([c, t]) => `<li class="${c}">${esc(t)}</li>`).join('');

  renderMock(d);
  renderPrompt();
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderMock(d) {
  const f = k => fontStatus(d[k]).use || (d[k] && d[k].name) || 'Inter';
  const m = $('mock');
  const set = (k, v) => m.style.setProperty(k, v);
  set('--b-bg', isHex(d.background) ? d.background : '#fff');
  set('--b-text', isHex(d.text) ? d.text : '#111');
  set('--b-primary', isHex(d.primary) ? d.primary : (isHex(d.text) ? d.text : '#111'));
  set('--b-on', isHex(d.text_on_primary) ? d.text_on_primary : (isHex(d.background) ? d.background : '#fff'));
  set('--b-accent', isHex(d.accent) ? d.accent : isHex(d.primary) ? d.primary : '#888');
  set('--b-border', isHex(d.border) ? d.border : 'rgba(127,127,127,0.25)');
  set('--b-link', isHex(d.link) ? d.link : 'inherit');
  set('--b-radius', /^\d/.test(d.radius) ? parseInt(d.radius, 10) + 'px' : '6px');
  set('--b-head', `'${f('heading_font')}', ${d.heading_font ? d.heading_font.generic : 'sans-serif'}`);
  set('--b-body', `'${f('body_font')}', ${d.body_font ? d.body_font.generic : 'sans-serif'}`);
  set('--b-btn', `'${f('button_font')}', sans-serif`);
  const name = d.title || 'Your publication';
  const heads = [...(d.headlines || []), 'This week in the newsletter', 'A story readers loved', 'The one thing to know today'].slice(0, 3);
  const logo = d.logo && d.logo.url ? `<img src="${esc(d.logo.url)}" alt="">` : '';
  m.innerHTML = `
    <div class="m-nav"><div class="m-brand">${logo}${logo ? '' : esc(name)}</div>
      <div class="m-links">${(d.nav || []).slice(0, 3).map(n => `<span>${esc(n)}</span>`).join('')}<button class="m-btn">Subscribe</button></div></div>
    <div class="m-hero"><h4>${esc(name)}</h4><p>${esc((d.tagline || 'Your tagline here.').slice(0, 140))}</p>
      <div class="m-form"><span>Enter your email</span><button class="m-btn">Subscribe</button></div></div>
    <div class="m-posts">${heads.map(h => `<div class="m-post"><div class="img"></div><div class="t">${esc(h)}</div><div class="x"><a href="#">Read more</a></div></div>`).join('')}</div>
    <div class="m-foot"><span>© ${new Date().getFullYear()} ${esc(name)}</span><span>${(d.socials || []).length ? (d.socials.length + ' social links') : 'Privacy · Terms'}</span></div>`;
}

function promptText(d) {
  const v = x => (x && x !== 'not found' ? x : 'not found');
  const fl = (role, f) => {
    if (!f) return `- ${role}: not found`;
    const s = fontStatus(f);
    if (!s.sub) return `- ${role}: ${f.name}`;
    if (f.kind === 'system') return `- ${role}: my site uses ${f.name}, a system font that varies by device. Use ${s.use} instead.`;
    return `- ${role}: ${f.name} (${s.label}, may not be in beehiiv). Use ${s.use} as a substitute unless I upload ${f.name} as a custom font.`;
  };
  const date = new Date(d.measured_at).toISOString().slice(0, 10);
  const L = [];
  L.push(`Restyle my publication to match my existing brand. I measured these values from my current site (${d.source}) on ${date}.`);
  L.push('');
  L.push('Update the website theme, the post (email) theme, and the footer. Before saving, show me current versus proposed for each. Save as drafts only and don\'t publish anything.');
  L.push('');
  L.push('Colors');
  L.push(`- Primary (buttons): ${v(d.primary)}`);
  L.push(`- Text on primary: ${v(d.text_on_primary)}`);
  L.push(`- Link: ${v(d.link || d.primary)}` + (isHex(d.link_decoration) && d.link_decoration !== d.link ? ` (my site underlines links in ${d.link_decoration})` : ''));
  if (isHex(d.accent)) L.push(`- Accent: ${d.accent}`);
  L.push(`- Background: ${v(d.background)}`);
  L.push(`- Text: ${v(d.text)}`);
  if (isHex(d.border)) L.push(`- Borders and dividers: ${d.border}`);
  if (d.primary === 'none on site') L.push('- My site has no filled buttons. Suggest a primary color from the values above and tell me why.');
  L.push('');
  L.push('Typography');
  L.push(fl('Headings', d.heading_font));
  L.push(fl('Body', d.body_font));
  L.push(fl('Buttons', d.button_font || d.body_font));
  L.push('');
  L.push(`Shape: button and card corner radius ${d.radius === 'not found' ? 'not found, keep the current setting' : d.radius}.`);
  if (d.logo && d.logo.url && !d.logo.url.startsWith('data:')) L.push(`Logo: ${d.logo.url} (tell me if I need to upload it myself).`);
  else if (d.logo) L.push('Logo: my logo is an inline SVG on my site, so I will upload it myself. Remind me where.');
  const tp = contrast(d.text_on_primary, d.primary);
  if (tp && tp < 4.5) L.push(`Note: text on primary is ${tp}:1, below WCAG AA. Keep it, but point it out in the preview.`);

  if ($('opt-footer').checked && ((d.socials || []).length || (d.nav || []).length)) {
    L.push('');
    L.push('Footer and navigation');
    if ((d.socials || []).length) L.push(`- Social links: ${d.socials.join(', ')}`);
    if ((d.nav || []).length) L.push(`- My current menu: ${d.nav.join(' · ')}. Suggest which of these should be beehiiv pages.`);
  }
  if ($('opt-voice').checked && (d.tagline || (d.headlines || []).length || d.sample_text)) {
    L.push('');
    L.push('Brand voice (context only, don\'t change any posts)');
    L.push('Summarize my voice in three bullets from the material below, then keep it in mind when you write copy for my site, like the subscribe prompt and welcome text.');
    if (d.tagline) L.push(`- Tagline: "${d.tagline}"`);
    if ((d.headlines || []).length) L.push(`- Recent headlines: ${d.headlines.map(h => `"${h}"`).join('; ')}`);
    if (d.sample_text) L.push(`- Sample of my writing: "${d.sample_text.slice(0, 500)}${d.sample_text.length > 500 ? '…' : ''}"`);
  }
  return L.join('\n');
}

function renderPrompt() { if (current) $('prompt').textContent = promptText(current); }
$('opt-voice').addEventListener('change', renderPrompt);
$('opt-footer').addEventListener('change', renderPrompt);

// ---------- brand.md (same format as the bring-your-brand skill) ----------
function brandMd(d) {
  const q = v => (isHex(v) ? `"${v}"` : v && v !== 'not found' ? v : 'not found');
  const fn = f => (f ? f.name : 'not found');
  const tb = contrast(d.text, d.background), tp = contrast(d.text_on_primary, d.primary);
  const row = (role, f) => { const s = fontStatus(f); return `| ${role} | ${fn(f)} | ${s.sub ? 'no' : f ? 'likely' : 'n/a'} | ${s.sub ? s.use : ''} |`; };
  return `---
source: ${d.source}
background: ${q(d.background)}
text: ${q(d.text)}
primary: ${q(d.primary)}
text_on_primary: ${q(d.text_on_primary)}
accent: ${q(d.accent)}
border: ${q(d.border)}
heading_font: ${fn(d.heading_font)}
body_font: ${fn(d.body_font)}
button_font: ${fn(d.button_font)}
radius: ${d.radius}
logo: ${d.logo && d.logo.url && !d.logo.url.startsWith('data:') ? d.logo.url : d.logo ? d.logo.kind : 'not found'}
---

# Brand file: ${d.title || ''}

Pages read: ${(d.pages || [d.source]).join(', ')}
Extracted: ${d.measured_at.slice(0, 10)} (brand scanner, rendered styles)
Confirmed by publisher: not yet

## Contrast

| Pair | Ratio | Passes AA |
| --- | --- | --- |
| Text on background | ${tb ?? ''} | ${tb ? (tb >= 4.5 ? 'yes' : 'no') : ''} |
| Text on primary | ${tp ?? ''} | ${tp ? (tp >= 4.5 ? 'yes' : 'no') : ''} |

## Fonts in beehiiv

| Role | Measured | Available in beehiiv | Substitute, if needed |
| --- | --- | --- | --- |
${row('Heading', d.heading_font)}
${row('Body', d.body_font)}
${row('Button', d.button_font)}

## Notes

${(d.notes || []).map(n => '- ' + n).join('\n') || '- none'}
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
$('dl-json').addEventListener('click', () => { if (!current) return; const { screenshot, ...rest } = current; download('brand.json', JSON.stringify(rest, null, 2), 'application/json'); });

async function copy(text, el, label) {
  await navigator.clipboard.writeText(text);
  if (el) { const old = el.textContent; el.textContent = label || 'Copied'; setTimeout(() => (el.textContent = old), 1400); }
}
$('copy').addEventListener('click', e => copy($('prompt').textContent, e.target, 'Copied ✓'));
$('swatches').addEventListener('click', e => { const s = e.target.closest('.sw'); if (s) copy(s.dataset.copy, s.querySelector('code'), 'copied'); });

// ---------- Bookmarklet: same extractor, runs on the publisher's own tab ----------
const bmCode = `(()=>{const r=(${extractBrand.toString()})();if(r.logo&&r.logo.url&&r.logo.url.length>20000)r.logo.url=null;` +
  `window.open(${JSON.stringify(location.origin + '/')}+'#b='+encodeURIComponent(JSON.stringify(r)),'_blank')})()`;
$('bm-link').href = 'javascript:' + encodeURIComponent(bmCode);
$('bm-link').addEventListener('click', e => { e.preventDefault(); alert('Drag this link to your bookmarks bar, then click it while on your site.'); });

// ---------- Entry points ----------
if (location.hash.startsWith('#b=')) {
  try { const d = JSON.parse(decodeURIComponent(location.hash.slice(3))); d.pages = [d.source]; render(d); } catch { /* ignore bad hash */ }
} else {
  const u = new URLSearchParams(location.search).get('url');
  if (u) { $('url').value = u; }
}
