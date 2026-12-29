// Can somebody who only knows "hold forward at the wall" get up every kind of skyscraper? Starts on the lowest gallery in front of the first ladder, runs to each
// next ladder, climbs it, and reports how long that takes and where it goes wrong. node tools/climb-towers.mjs [--only saltmarket-taper] [--trace]
import { Kit, F } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { CollisionWorld, Contacts } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { qRot } from '../src/core/m.js';
import { args } from './lib.mjs';

const a = args(),
  k = new Kit();
build(k);
const world = new CollisionWorld(k.colliders),
  DT = 1 / 120,
  KEYS = { mx: 0, mz: 0, jump: false, sprint: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
const rungs = k.colliders
    .filter((c) => c.f & F.CLIMB && c.h && Math.abs(c.h[0] - 0.36) < 0.01)
    .map((c) => ({
      p: c.p,
      up: qRot(c.q, [0, 1, 0]),
      n: [2 * (c.q[0] * c.q[2] + c.q[3] * c.q[1]), 0, 1 - 2 * (c.q[0] ** 2 + c.q[1] ** 2)],
      h: c.h[1],
    })),
  ladders = rungs.filter((l) => l.h < 5.6),
  pipes = rungs.filter((l) => l.h >= 5.6);
let bad = 0;
for (const crown of k.crowns) {
  if (a.only && !crown.name.toLowerCase().includes(String(a.only).toLowerCase())) continue;
  const tower = k.roofs
    .filter((r) => r.top === 90)
    .sort((p, q) => Math.hypot(p.x - crown.p[0], p.z - crown.p[2]) - Math.hypot(q.x - crown.p[0], q.z - crown.p[2]))[0];
  const mine = ladders.filter((l) => Math.hypot(l.p[0] - tower.x, l.p[2] - tower.z) < 20).sort((p, q) => p.p[1] - q.p[1]),
    p = new Player(world, k, null);
  let time = 0,
    stuck = null,
    longest = 0;
  const outward = (l) => {
    const d = Math.hypot(l.n[0], l.n[2]);
    return [l.n[0] / d, l.n[2] / d];
  }; // a ladder's own +z points away from its wall
  for (const [i, l] of mine.entries()) {
    const n = outward(l),
      foot = l.p[1] - l.h;
    p.teleport(l.p[0] - l.up[0] * l.h + n[0] * 0.7, foot + 0.05, l.p[2] - l.up[2] * l.h + n[1] * 0.7, Math.atan2(n[0], n[1]));
    let t = 0;
    for (; t < 12 && !(p.grounded && p.pos.y > foot + 2 * l.h - 0.1); t += DT) {
      p.yaw = Math.atan2(n[0], n[1]);
      p.step(DT, { ...KEYS, mz: 1 });
      if (a.trace && i === Number(a.trace) && Math.round(t / DT) % 12 === 0)
        console.log(t.toFixed(1), p.state, p.pos.y.toFixed(2), (p.pos.x - l.p[0]).toFixed(2), (p.pos.z - l.p[2]).toFixed(2));
    }
    if (t >= 12) {
      stuck = `ladder ${i + 1} of ${mine.length} at y ${foot.toFixed(0)}, got to ${p.pos.y.toFixed(1)}, ${p.state}`;
      const c = new Contacts();
      world.capsule(p.pos.x, p.pos.y + 0.05, p.pos.z, 0.38, 1.8, c);
      stuck +=
        '; touches ' +
        Array.from({ length: c.n }, (_, j) => {
          const q = k.colliders[c.id[j]];
          return `${q.s} ${(q.h ?? [q.r, q.hh]).map((v) => (2 * v).toFixed(1)).join('x')} at ${q.p.map((v) => v.toFixed(1)).join(' ')}`;
        }).join(' | ');
      break;
    }
    time += t;
    longest = Math.max(longest, t);
  }
  const end = mine.at(-1),
    last = end.p[1] + end.h,
    near = Math.hypot(crown.p[0] - end.p[0], crown.p[2] - end.p[2]);
  if (stuck) bad++;
  console.log(
    crown.name.padEnd(24),
    `${mine.length} ladders`,
    stuck ??
      `up to ${last.toFixed(0)} m in ${time.toFixed(0)} s of climbing, longest ${longest.toFixed(1)} s; switch at ${crown.p[1].toFixed(0)} m, ${near.toFixed(0)} m from the last ladder`,
  );
}
console.log(bad ? `${bad} towers cannot be climbed` : 'every tower can be climbed');
// the red pipes in the alleys: from hanging at their lower end to standing on the roof
let lost = 0;
if (!a.only)
  for (const l of pipes) {
    const d = Math.hypot(l.n[0], l.n[2]),
      n = [l.n[0] / d, l.n[2] / d],
      foot = l.p[1] - l.h,
      top = l.p[1] + l.h,
      p = new Player(world, k, null),
      yaw = Math.atan2(n[0], n[1]);
    p.teleport(l.p[0] + n[0] * 0.45, foot + 1, l.p[2] + n[1] * 0.45, yaw);
    let t = 0;
    for (; t < 16 && !(p.grounded && p.pos.y > top - 1.2); t += DT) {
      p.yaw = yaw;
      p.step(DT, { ...KEYS, mz: 1 });
    }
    if (t >= 16) {
      lost++;
      const c = new Contacts();
      world.capsule(p.pos.x, p.pos.y + 0.05, p.pos.z, 0.4, 1.8, c);
      console.log(
        `pipe at ${l.p.map((v) => v.toFixed(0)).join(' ')}, ${foot.toFixed(0)} to ${top.toFixed(0)}: got to ${p.pos.y.toFixed(1)}, ${p.state}; touches ${Array.from(
          { length: c.n },
          (_, j) => {
            const q = k.colliders[c.id[j]];
            return `${q.s} ${(q.h ?? [q.r, q.hh]).map((v) => (2 * v).toFixed(1)).join('x')}`;
          },
        ).join(' | ')}`,
      );
    }
  }
if (!a.only) console.log(`${pipes.length} pipes, ${lost} lead nowhere`);
process.exit(bad || lost ? 1 : 0);
