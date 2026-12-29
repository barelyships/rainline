// Sanity checks for the hand-built city: node tools/check-world.mjs [--area name]
// Bounds, budgets, gates, lamp density, floating or buried things, and which roofs can be reached from which.
import { Kit } from '../src/world/kit.js';
import { build, AREAS, GATES } from '../src/world/city.js';
import { GRID, lampWeight } from '../src/world/light-layout.js';
import { args } from './lib.mjs';

const a = args(),
  only = a.area ? [a.area] : null,
  k = new Kit(),
  problems = [],
  marks = {};
const say = (m) => problems.push(m);
const orig = {}; // remember what each area contributed
for (const [name, A] of Object.entries(AREAS)) {
  orig[name] = A.build;
  A.build = (kit) => {
    const i = kit.inst.length,
      l = kit.lights.length,
      c = kit.colliders.length,
      r = kit.roofs.length;
    orig[name](kit);
    marks[name] = { inst: [i, kit.inst.length], lights: [l, kit.lights.length], col: [c, kit.colliders.length], roofs: [r, kit.roofs.length] };
  };
}
build(k, { only });

const inRect = (x, z, rects, m) => rects.some(([x0, x1, z0, z1]) => x >= x0 - m && x <= x1 + m && z >= z0 - m && z <= z1 + m);
console.log('area         instances   far away  colliders  lamps  roofs');
for (const [name, m] of Object.entries(marks)) {
  if (only && !only.includes(name)) continue;
  const inst = k.inst.slice(...m.inst),
    near = inst.filter((i) => i.lod === 2).length,
    n = inst.length;
  console.log(
    `${name.padEnd(12)} ${String(n).padStart(9)} ${String(inst.filter((i) => !i.lod).length).padStart(10)} ${String(m.col[1] - m.col[0]).padStart(10)} ${String(m.lights[1] - m.lights[0]).padStart(6)} ${String(m.roofs[1] - m.roofs[0]).padStart(6)}`,
  );
  const far = inst.filter((i) => !i.lod).length;
  if (n > 30000) say(`${name}: ${n} instances, budget is 30000`);
  if (far > 6000)
    say(
      `${name}: ${far} instances visible from afar, budget is 6000 (use k.detail(1, ...) for what nobody can see at 130 m); tools/draw-cost.mjs counts whole frames`,
    );
  if (m.lights[1] - m.lights[0] > 260) say(`${name}: ${m.lights[1] - m.lights[0]} lamps, budget is 260`);
  for (const r of k.roofs.slice(...m.roofs))
    if (!inRect(r.x, r.z, AREAS[name].rects, -Math.min(r.w, r.d) * 0.3))
      say(`${name}: building ${r.name} at (${r.x | 0}, ${r.z | 0}) sits outside its bounds`);
  for (const i of inst)
    if (i.p.some((v) => !Number.isFinite(v)) || i.k.some((v) => !(v > 0))) {
      say(`${name}: broken instance ${JSON.stringify({ s: i.s, p: i.p, k: i.k })}`);
      break;
    }
}
// overlapping buildings (axis-aligned estimate)
const R = k.roofs.map((r) => {
  const c = Math.abs(Math.cos(r.yaw)),
    s = Math.abs(Math.sin(r.yaw));
  return { ...r, hx: (r.w * c + r.d * s) / 2, hz: (r.w * s + r.d * c) / 2 };
});
for (let i = 0; i < R.length; i++)
  for (let j = i + 1; j < R.length; j++) {
    const p = R[i],
      q = R[j],
      ox = p.hx + q.hx - Math.abs(p.x - q.x),
      oz = p.hz + q.hz - Math.abs(p.z - q.z);
    if (ox > 1.5 && oz > 1.5 && !p.yaw && !q.yaw && Math.abs(p.top - q.top) < 1 && p.district === q.district)
      say(`${p.name} and ${q.name} overlap by ${ox.toFixed(1)} x ${oz.toFixed(1)} m at the same height`);
  }
// gates: is there a roof edge close to the crossing on each side?
for (const g of GATES)
  for (const side of g.between) {
    if (only && !only.includes(side)) continue;
    const near = R.filter((r) => r.district === side)
      .map((r) => ({ r, d: Math.hypot(Math.max(0, Math.abs(g.p[0] - r.x) - r.hx), Math.max(0, Math.abs(g.p[1] - r.z) - r.hz)) }))
      .filter((o) => o.d <= 3.6 && Math.abs(o.r.top - g.y) <= 4.5);
    if (!near.length) say(`gate ${g.between.join(' - ')} at (${g.p}) y ${g.y}: no roof edge within 3 m on the ${side} side`);
  }
// lamps per cell: more than eight means some are dropped and seams show
const cells = new Map();
for (const l of k.lights) {
  const lo = l.p.map((v, i) => Math.floor((v - l.r - GRID.min[i]) / GRID.cell)),
    hi = l.p.map((v, i) => Math.floor((v + l.r - GRID.min[i]) / GRID.cell));
  for (let x = lo[0]; x <= hi[0]; x++)
    for (let y = lo[1]; y <= hi[1]; y++)
      for (let z = lo[2]; z <= hi[2]; z++) {
        if (lampWeight(l, ...[x, y, z].map((c, i) => GRID.min[i] + c * GRID.cell)))
          cells.set(`${x},${y},${z}`, (cells.get(`${x},${y},${z}`) || 0) + 1);
      }
}
const worst = [...cells]
  .sort((p, q) => q[1] - p[1])
  .slice(0, 3)
  .map(([c, n]) => {
    const [x, y, z] = c.split(',').map(Number);
    return `${n} at (${x * 8 - 356}, ${y * 8 - 4}, ${z * 8 - 356})`;
  });
console.log(`lamps: ${k.lights.length}; most in one 8 m cell: ${worst.join('; ')}; cells over 8: ${[...cells.values()].filter((n) => n > 8).length}`);
if (a.lamps)
  for (const [c] of [...cells].sort((p, q) => q[1] - p[1]).slice(0, Number(a.lamps))) {
    const [x, y, z] = c.split(',').map((v, i) => GRID.min[i] + v * GRID.cell + 4);
    console.log(
      `  around ${x}, ${y}, ${z}: ` +
        k.lights
          .filter((l) => lampWeight(l, x - 4, y - 4, z - 4))
          .map((l) => `(${l.p.map((v) => v.toFixed(0))} r ${l.r.toFixed(0)} i ${l.i.toFixed(1)}${l.pw ? ' pw' : ''})`)
          .join(' '),
    );
  }
console.log(`total: ${JSON.stringify(k.stats())}`);
console.log(
  `notes: ${k.notes.map((n) => n.id).join(' ') || '-'}   lanterns: ${k.lanterns.map((l) => l.id).join(' ') || '-'}   spawns: ${k.spawns.map((s) => s.id).join(' ') || '-'}   views: ${Object.keys(k.marks).join(' ') || '-'}   paths: ${Object.keys(k.paths).join(' ') || '-'}`,
);
if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const p of problems.slice(0, 40)) console.log(' - ' + p);
  process.exitCode = 1;
} else console.log('\nno problems found');
