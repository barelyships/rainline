// Is there room for something along a path? node tools/corridor.mjs "x,y,z x,y,z ..." [--r 5] [--free]. Lists what stands within r metres of a smooth curve through the points,
// piece by piece, and what lies underneath. For drawing surf runs, bridges and cables through a finished city.
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { smoothPath } from '../src/world/catchers.js';
import { qConj, qRot, vsub } from '../src/core/m.js';
import { args } from './lib.mjs';

export function obstacles(k, pts, r = 5, own = null) {
  const found = new Map();
  for (const [i, c] of k.colliders.entries()) {
    if (own?.has(i)) continue;
    const h = c.h ?? [c.r, c.hh, c.r],
      big = Math.hypot(...h) + r;
    for (const p of pts) {
      if (Math.abs(c.p[0] - p[0]) > big || Math.abs(c.p[1] - p[1]) > big || Math.abs(c.p[2] - p[2]) > big) continue;
      const l = qRot(qConj(c.q), vsub(p, c.p)),
        d = Math.hypot(...h.map((q, m) => Math.max(0, Math.abs(l[m]) - q)));
      if (d < r && d < (found.get(i)?.d ?? 99)) found.set(i, { d, p, c });
    }
  }
  return [...found.values()].sort((a, b) => a.p[2] - b.p[2]);
}
if (process.argv[1]?.endsWith('corridor.mjs')) {
  const a = args(),
    k = new Kit();
  build(k);
  const pts = smoothPath(
      String(process.argv[2])
        .split(' ')
        .map((s) => s.split(',').map(Number)),
      3,
    ),
    list = obstacles(k, pts, Number(a.r ?? 5));
  for (const { d, p, c } of list.slice(0, 40)) {
    const top = c.p[1] + (c.h ? c.h[1] : c.hh);
    console.log(
      `at ${p.map((v) => v.toFixed(0)).join(' ')}: ${d.toFixed(1)} m from ${c.s} ${(c.h ?? [c.r, c.hh, c.r]).map((v) => (2 * v).toFixed(1)).join(' x ')} at ${c.p.map((v) => v.toFixed(0)).join(' ')}, top ${top.toFixed(1)}`,
    );
  }
  console.log(list.length ? `${list.length} things in the way` : 'free');
  let last = null;
  for (const p of pts) {
    const roof = k.roofs.filter((r) => Math.abs(r.x - p[0]) < r.w / 2 && Math.abs(r.z - p[2]) < r.d / 2)[0];
    if (roof?.name !== last) {
      last = roof?.name;
      console.log(`  over ${roof ? `${roof.name}, top ${roof.top.toFixed(1)}` : 'water'} from ${p.map((v) => v.toFixed(0)).join(' ')}`);
    }
  }
}
