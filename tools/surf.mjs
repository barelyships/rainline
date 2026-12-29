// Rides every glass gutter of the city: node tools/surf.mjs [--only name] [--trace]. Says how long it takes, how fast it gets, how much of it is on the glass and whether anything is in the way.
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { SurfBot } from './surf-bot.mjs';
import { args } from './lib.mjs';

/** One ride. Returns what happened. */
export function ride(world, kit, { pts }, o = {}) {
  const p = new Player(world, kit, null),
    [a, b] = pts,
    DT = 1 / 120,
    bot = new SurfBot(p, pts, o),
    v = o.speed ?? 8,
    L = Math.hypot(b[0] - a[0], b[2] - a[2]);
  p.autoHop = true;
  p.teleport(a[0] + ((b[0] - a[0]) / L) * 1.5, a[1] + 0.6, a[2] + ((b[2] - a[2]) / L) * 1.5, Math.atan2(-(b[0] - a[0]), -(b[2] - a[2])));
  p.vel.x = ((b[0] - a[0]) / L) * v;
  p.vel.z = ((b[2] - a[2]) / L) * v;
  let t = 0,
    top = 0,
    glass = 0,
    slow = 0,
    worst = 99,
    where = null;
  const trace = [];
  for (; t < 90 && !bot.done && !(p.drowning > 0); t += DT) {
    p.step(DT, bot.step(DT));
    const s = Math.hypot(p.vel.x, p.vel.y, p.vel.z);
    top = Math.max(top, s);
    if (p.surfing) glass += DT;
    if (t > 1.5 && s < worst) {
      worst = s;
      where = [p.pos.x, p.pos.y, p.pos.z];
    }
    if (s < 2) slow += DT;
    else slow = 0;
    if (slow > 2) break;
    if (o.trace && Math.round(t / DT) % 24 === 0)
      trace.push(
        `${t.toFixed(1)} ${p.state}${p.surfing ? ' glass' : ''} ${s.toFixed(1)} m/s at ${[p.pos.x, p.pos.y, p.pos.z].map((q) => q.toFixed(1)).join(' ')} (piece ${bot.i} of ${pts.length})`,
      );
  }
  return { ok: bot.done, t, top, glass: glass / t, worst, where, out: bot.i / pts.length, wet: p.drowning > 0, trace, p };
}

if (process.argv[1]?.endsWith('surf.mjs')) {
  const a = args(),
    k = new Kit();
  build(k);
  const world = new CollisionWorld(k.colliders);
  let bad = 0;
  for (const s of k.surfs) {
    if (a.only && !(s.name ?? '').toLowerCase().includes(String(a.only).toLowerCase())) continue;
    for (const [how, o] of [
      ['swinging', {}],
      ['straight', { swing: 0 }],
    ]) {
      const r = ride(world, k, s, { ...o, trace: a.trace });
      if (!r.ok) bad++;
      for (const l of r.trace) console.log('  ' + l);
      console.log(
        `${r.ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(22)} ${how}: ${s.length.toFixed(0)} m in ${r.t.toFixed(1)} s, top ${r.top.toFixed(1)} m/s, slowest ${r.worst.toFixed(1)}${r.worst < 6 ? ` at ${r.where.map((v) => v.toFixed(0)).join(' ')}` : ''}, ${(100 * r.glass).toFixed(0)} % on the glass${r.ok ? '' : `; ${r.wet ? 'fell into the water' : 'stopped'} after ${(100 * r.out).toFixed(0)} % at ${[r.p.pos.x, r.p.pos.y, r.p.pos.z].map((v) => v.toFixed(0)).join(' ')}`}`,
      );
    }
  }
  process.exit(bad ? 1 : 0);
}
