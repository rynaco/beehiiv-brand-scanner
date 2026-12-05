// A hard daily ceiling on browser scans, so a public demo can't run up the
// Browser Run bill. One Durable Object holds today's count (UTC day).
import { DurableObject } from 'cloudflare:workers';

export class DailyCap extends DurableObject {
  // True if there was room, and counts this scan against today.
  async take(limit) {
    const day = new Date().toISOString().slice(0, 10);
    let s = await this.ctx.storage.get('count');
    if (!s || s.day !== day) s = { day, n: 0 };
    if (s.n >= limit) return false;
    s.n++;
    await this.ctx.storage.put('count', s);
    return true;
  }
}
