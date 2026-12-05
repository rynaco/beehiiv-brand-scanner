// SSRF guard. The browser runs on Cloudflare's network, not yours, but we
// still refuse anything that points at private, local or metadata addresses.

const BLOCKED_NAMES = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|arpa)$/i;
const IPV4 = /^\d+\.\d+\.\d+\.\d+$/;

function ipv4Private(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

function ipv6Private(ip) {
  const s = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (s === '::' || s === '::1' || /^(fc|fd|fe[89ab]|ff)/.test(s)) return true;
  // IPv4-mapped, in dotted (::ffff:127.0.0.1) or URL-normalised hex (::ffff:7f00:1) form.
  const dotted = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return ipv4Private(dotted[1]);
  const hex = s.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) { const [h, l] = [parseInt(hex[1], 16), parseInt(hex[2], 16)]; return ipv4Private(`${h >> 8}.${h & 255}.${l >> 8}.${l & 255}`); }
  return false;
}

// Hostnames here always come from new URL(), which already turns
// 2130706433 or 0x7f000001 into 127.0.0.1.
export function isBlockedHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h.includes('.') && !h.includes(':')) return true;
  if (BLOCKED_NAMES.test(h)) return true;
  if (IPV4.test(h)) return ipv4Private(h);
  return h.includes(':') && ipv6Private(h);
}

// What the visitor typed -> URL, or a readable error. No network.
export function parseTarget(input) {
  let s = input.trim();
  if (!s) throw new Error('Enter a URL.');
  if (s.length > 500) throw new Error('That URL is too long.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Error("That doesn't look like a URL."); }
  if (u.username || u.password) throw new Error('URLs with logins are not supported.');
  if (u.port) throw new Error('Only standard ports.');
  if (IPV4.test(u.hostname) || u.hostname.includes(':') || isBlockedHost(u.hostname)) throw new Error('That address is not public.');
  u.hash = '';
  return u;
}

async function resolves(hostname, type) {
  const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`,
    { headers: { accept: 'application/dns-json' } });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.Answer || []).filter(a => a.type === (type === 'A' ? 1 : 28)).map(a => a.data);
}

// Every A and AAAA record must be public.
export async function assertPublic(u) {
  const addrs = (await Promise.all([resolves(u.hostname, 'A'), resolves(u.hostname, 'AAAA')])).flat();
  if (!addrs.length) throw new Error("That domain doesn't resolve.");
  if (addrs.some(a => (a.includes(':') ? ipv6Private(a) : ipv4Private(a)))) throw new Error('That address is not public.');
}
