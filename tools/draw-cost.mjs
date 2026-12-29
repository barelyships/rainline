// What a frame costs, counted instead of timed (there is no graphics card in the build machine): draw calls, instances and triangles per pass, from
// every named view and from eye level on every roof.   node tools/draw-cost.mjs [--area saltmarket] [--lod 130,60] [--cells 72,48,32]
import * as THREE from 'three';
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { shapes, group, LOD, CELLS } from '../src/render/city.js';
import { args } from './lib.mjs';

const a = args(),
  kit = new Kit();
build(kit, { only: a.area ? a.area.split(',') : null });
const geo = shapes(),
  tris = Object.fromEntries(Object.entries(geo).map(([n, g]) => [n, g.index ? g.index.count / 3 : g.attributes.position.count / 3]));
const near = a.lod ? a.lod.split(',').map(Number) : LOD.high,
  size = a.cells ? a.cells.split(',').map(Number) : CELLS,
  groups = new Map();
for (const i of kit.inst) {
  const key = group(i, size),
    m = key.split('|')[0];
  let g = groups.get(key);
  if (!g) groups.set(key, (g = { m, lod: +key.split('|')[1], n: 0, box: new THREE.Box3() }));
  g.n++;
  const r = Math.hypot(...i.k) / 2;
  g.box.expandByPoint(new THREE.Vector3(i.p[0] - r, i.p[1] - r, i.p[2] - r));
  g.box.expandByPoint(new THREE.Vector3(i.p[0] + r, i.p[1] + r, i.p[2] + r));
}
for (const g of groups.values()) g.s = g.box.getBoundingSphere(new THREE.Sphere());
const cam = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 2500),
  F = new THREE.Frustum(),
  M = new THREE.Matrix4();
function count(p, look, lod, floor = -1e9, range = 1e9) {
  cam.position.set(...p);
  cam.lookAt(...look);
  cam.updateMatrixWorld(true);
  F.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const o = { calls: 0, inst: 0, tris: 0, pre: 0, preTris: 0 };
  for (const g of groups.values()) {
    const d = Math.max(0, g.s.center.distanceTo(cam.position) - g.s.radius);
    if (d > Math.min(range, lod[g.lod]) || g.box.max.y < floor || !F.intersectsSphere(g.s)) continue;
    o.calls++;
    o.inst += g.n;
    o.tris += g.n * tris[g.m];
    if (g.m === 'box' && g.lod < 2) {
      o.pre++;
      o.preTris += g.n * 12;
    }
  }
  return o;
}
const rows = [];
const at = (name, p, look) => {
  const m = count(p, look, [1e9, ...near]),
    r = count(p, look, [1e9, 60, 0], p[1] - 1.7, 300);
  rows.push({ name, calls: m.calls + m.pre + r.calls, inst: m.inst + r.inst, tris: m.tris + m.preTris + r.tris, main: m });
};
for (const [n, m] of Object.entries(kit.marks)) at(n, m.p, m.look);
for (const r of kit.roofs)
  if (!a.area || a.area.split(',').includes(r.district))
    for (let q = 0; q < 4; q++) at(`${r.name} ${'nesw'[q]}`, [r.x, r.top + 1.66, r.z], [r.x + [0, 9, 0, -9][q], r.top + 1, r.z + [-9, 0, 9, 0][q]]);
rows.sort((p, q) => q.tris - p.tris);
const line = (r) =>
  `${r.name.slice(0, 34).padEnd(35)} ${String(r.calls).padStart(5)} calls  ${String((r.inst / 1000).toFixed(1)).padStart(6)}k instances  ${(r.tris / 1e6).toFixed(2).padStart(5)}M triangles   (main pass: ${r.main.calls} calls, ${(r.main.inst / 1000).toFixed(1)}k)`;
console.log(`${groups.size} groups, ${kit.inst.length} instances, lod ${near}, cells ${size}`);
for (const r of rows.slice(0, 5)) console.log(line(r));
const mid = rows[Math.floor(rows.length / 2)];
console.log('half of all views are lighter than');
console.log(line(mid));
const kinds = {};
for (const key of groups.keys()) {
  const [m, l] = key.split('|');
  (kinds[m] ??= [0, 0, 0])[l]++;
}
console.log(
  'groups per shape (far, mid, near): ' +
    Object.entries(kinds)
      .map(([m, n]) => `${m} ${n}`)
      .join('  '),
);
const by = {};
for (const g of groups.values())
  (by[g.m] ??= [0, 0]).forEach((_, i, x) => {
    x[i] += i ? g.n * tris[g.m] : g.n;
  });
console.log(
  Object.entries(by)
    .sort((p, q) => q[1][1] - p[1][1])
    .map(([n, [c, t]]) => `${n} ${c} x ${tris[n]} = ${(t / 1e6).toFixed(2)}M`)
    .join(', '),
);
