// Draws a level from above, the way a level designer sketches it: heights as shades, routes, tether points, lamps, notes.
//   node tools/plan.mjs --area saltmarket --out plan.png [--rect x0,x1,z0,z1] [--scale 5] [--paths name,name|all]
// North is up. Grid lines every 10 m, stronger ones every 50 m. Grey to white: roofs from 30 to 70 m. Blue: water. Red hatching: slippery.
import { writeFile, mkdir } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { Kit, F } from '../src/world/kit.js';
import { build, AREAS } from '../src/world/city.js';
import { CollisionWorld } from '../src/world/collision.js';
import { args, at } from './lib.mjs';

const a = args(),
  kit = new Kit();
build(kit, { only: a.area ? a.area.split(',') : null });
const world = new CollisionWorld(kit.colliders),
  rects = a.area ? a.area.split(',').flatMap((n) => AREAS[n].rects) : [[-292, 292, -262, 290]];
const [x0, x1, z0, z1] = a.rect
  ? a.rect.split(',').map(Number)
  : [
      Math.min(...rects.map((r) => r[0])) - 12,
      Math.max(...rects.map((r) => r[1])) + 12,
      Math.min(...rects.map((r) => r[2])) - 6,
      Math.max(...rects.map((r) => r[3])) + 4,
    ];
const S = Number(a.scale ?? 5),
  W = Math.round((x1 - x0) * S),
  H = Math.round((z1 - z0) * S),
  px = new Uint8Array(W * H * 3),
  hit = {},
  high = new Float32Array(W * H);

const put = (i, j, r, g, b, k = 1) => {
  if (i < 0 || j < 0 || i >= W || j >= H) return;
  const o = (j * W + i) * 3;
  px[o] += (r - px[o]) * k;
  px[o + 1] += (g - px[o + 1]) * k;
  px[o + 2] += (b - px[o + 2]) * k;
};
const to = (x, z) => [Math.round((x - x0) * S), Math.round((z - z0) * S)];

// what a gull sees
for (let j = 0; j < H; j++)
  for (let i = 0; i < W; i++) {
    const x = x0 + (i + 0.5) / S,
      z = z0 + (j + 0.5) / S,
      g = world.raycast(x, 400, z, 0, -1, 0, 400, 0, hit),
      y = g ? g.y : 0;
    high[j * W + i] = y;
    if (y < 0.5) {
      put(i, j, 18, 40, 62);
      continue;
    }
    const v = Math.max(0, Math.min(1, (y - 30) / 40)),
      slope = 1 - g.ny,
      slide = g.col.f & F.SLIDE && (i + j) % 6 < 2,
      soft = g.col.f & F.SOFT;
    const c = y > 75 ? [120, 96, 140] : [62 + 170 * v, 62 + 165 * v, 60 + 150 * v];
    put(i, j, ...(slide ? [230, 90, 60] : soft ? [90, 150, 110] : c));
    if (slope > 0.01) put(i, j, 90, 130, 170, 0.35);
  }
// edges: a step of more than half a metre gets an outline, a drop of more than three a darker one
for (let j = 1; j < H; j++)
  for (let i = 1; i < W; i++) {
    const h = high[j * W + i],
      d = Math.max(Math.abs(h - high[j * W + i - 1]), Math.abs(h - high[(j - 1) * W + i]));
    if (d > 0.4) put(i, j, 0, 0, 0, d > 3 ? 0.75 : 0.35);
  }
for (let x = Math.ceil(x0 / 10) * 10; x < x1; x += 10) for (let j = 0; j < H; j++) put(to(x, 0)[0], j, 255, 255, 255, x % 50 ? 0.07 : 0.3);
for (let z = Math.ceil(z0 / 10) * 10; z < z1; z += 10) for (let i = 0; i < W; i++) put(i, to(0, z)[1], 255, 255, 255, z % 50 ? 0.07 : 0.3);

const dot = (x, z, r, c, k = 1) => {
  const [i, j] = to(x, z);
  for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) if (u * u + v * v <= r * r) put(i + u, j + v, ...c, k);
};
const line = (p, q, c, k = 0.9) => {
  const [i, j] = to(p[0], p[2]),
    [m, n] = to(q[0], q[2]),
    s = Math.max(1, Math.abs(m - i), Math.abs(n - j));
  for (let t = 0; t <= s; t++) put(Math.round(i + ((m - i) * t) / s), Math.round(j + ((n - j) * t) / s), ...c, k);
};
for (const l of kit.lights) dot(l.p[0], l.p[2], l.i > 0.5 ? 2 : 1, l.pw ? [255, 170, 60] : [255, 240, 150], 0.9);
for (const u of kit.updrafts) dot(u.p[0], u.p[2], Math.round(u.r * S), [120, 230, 255], 0.35);
for (const l of kit.ziplines) line(l.a, l.b, [255, 255, 255]);
for (const q of kit.anchors) {
  dot(q.p[0], q.p[2], 4, [0, 0, 0]);
  dot(q.p[0], q.p[2], 3, [255, 60, 200]);
}
for (const n of kit.notes) {
  dot(n.p[0], n.p[2], 4, [0, 0, 0]);
  dot(n.p[0], n.p[2], 3, [255, 255, 255]);
}
for (const l of kit.lanterns) {
  dot(l.p[0], l.p[2], 9, [0, 0, 0]);
  dot(l.p[0], l.p[2], 7, [255, 200, 40]);
}
const tones = [
    [255, 70, 50],
    [80, 220, 120],
    [90, 160, 255],
    [255, 200, 60],
    [230, 110, 255],
    [70, 230, 230],
  ],
  names = a.paths === 'none' ? [] : Object.keys(kit.paths).filter((n) => !a.paths || a.paths === 'all' || a.paths.split(',').includes(n));
names.forEach((n, i) => {
  const c = tones[i % tones.length];
  kit.paths[n].forEach((p, j, all) => {
    if (j) line(all[j - 1], p, c);
    dot(p[0], p[2], 2, c);
  });
});

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => {
  let c = ~0 >>> 0;
  for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};
const chunk = (name, data) => {
  const o = Buffer.alloc(data.length + 12);
  o.writeUInt32BE(data.length);
  o.write(name, 4, 'latin1');
  data.copy(o, 8);
  o.writeUInt32BE(crc(o.subarray(4, data.length + 8)), data.length + 8);
  return o;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(W);
head.writeUInt32BE(H, 4);
head[8] = 8;
head[9] = 2;
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let j = 0; j < H; j++) Buffer.from(px.buffer, j * W * 3, W * 3).copy(raw, j * (W * 3 + 1) + 1);
const out = path.resolve(a.out ?? at('shots/plan.png'));
await mkdir(path.dirname(out), { recursive: true });
await writeFile(
  out,
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
console.log(`${out}  ${W} x ${H}, x ${x0}..${x1}, z ${z0}..${z1}`);
if (names.length) console.log(`paths: ${names.map((n, i) => `${n} (${['red', 'green', 'blue', 'yellow', 'violet', 'cyan'][i % 6]})`).join(', ')}`);
