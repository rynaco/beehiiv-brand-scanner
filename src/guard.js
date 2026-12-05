// SSRF guard. The browser runs on Cloudflare's network, not yours, but we
// still refuse anything that points at private, local or metadata addresses.

const BLOCKED_NAMES = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|arpa)$/i;

function ipv4Private(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !(n >= 0 && n <= 255))) return false;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

function ipv6Private(ip) {
  const s = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (s === '::' || s === '::1') return true;
  if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s)) return true;
  const v4 = s.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return v4 ? ipv4Private(v4[1]) : false;
}

const isIp = h => /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':');

export function isBlockedHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h || !h.includes('.') && !h.includes(':')) return true;
  if (BLOCKED_NAMES.test(h)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return ipv4Private(h);
  if (h.includes(':')) return ipv6Private(h);
  if (/^(0x[0-9a-f]+|\d+)$/i.test(h)) return true; // 2130706433 style IPs
  return false;
}

async function resolves(hostname, type) {
  const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`,
    { headers: { accept: 'application/dns-json' } });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.Answer || []).filter(a => a.type === (type === 'A' ? 1 : 28)).map(a => a.data);
}

// Validate what the visitor typed. Returns a URL or throws a readable error.
export async function checkTarget(input) {
  let s = input.trim();
  if (!s) throw new Error('Enter a URL.');
  if (s.length > 500) throw new Error('That URL is too long.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Error("That doesn't look like a URL."); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https URLs.');
  if (u.username || u.password) throw new Error('URLs with logins are not supported.');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('Only standard ports.');
  if (isIp(u.hostname) || isBlockedHost(u.hostname)) throw new Error('That address is not public.');
  const addrs = [...await resolves(u.hostname, 'A'), ...await resolves(u.hostname, 'AAAA')];
  if (!addrs.length) throw new Error("That domain doesn't resolve.");
  if (addrs.some(a => (a.includes(':') ? ipv6Private(a) : ipv4Private(a)))) throw new Error('That address is not public.');
  u.hash = '';
  return u;
}
