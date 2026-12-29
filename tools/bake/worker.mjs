// One thread of the light bake. Rebuilds the (deterministic) city, then works through the jobs it is sent.
import { parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import { Kit, MAT } from '../../src/world/kit.js';
import { VOL, GRID, TILE, octDir } from '../../src/world/light-layout.js';
import { facadeUniform } from '../../src/render/facades.js';
import { srgbToLinear, clamp } from '../../src/core/m.js';
import { Tracer } from './tracer.mjs';

const kit = new Kit();
(await import(pathToFileURL(workerData.world).href)).build(kit);
const T = new Tracer(kit),
  L = kit.lights,
  FAC = facadeUniform(),
  GAIN = 6,
  shadow = new Uint8Array(workerData.shadow),
  out = {
    a: new Float32Array(workerData.a),
    b: new Float32Array(workerData.b),
    d: new Float32Array(workerData.d),
    v: new Uint8Array(workerData.valid),
  };
const tileOf = [];
let nt = 0;
for (const l of L) tileOf.push(l.shadow ? nt++ : -1);
const col = L.map((l) => l.c.map((c) => srgbToLinear(c) * l.i * GAIN)),
  cosO = L.map((l) => (l.dir ? Math.cos((l.cone * Math.PI) / 360) : -2)),
  cosI = L.map((l) => (l.dir ? Math.cos(((l.cone * Math.PI) / 360) * 0.55) : -1.9));

// how much light each surface gives back, already wet; materials with their own colour carry it here
const BASE = {
  concrete: 0.5,
  panel: 0.5,
  brick: 0.17,
  brickpaint: 0.4,
  stucco: 0.5,
  stone: 0.42,
  walltile: 0.55,
  tar: 0.035,
  gravel: 0.13,
  membrane: 0.42,
  paver: 0.28,
  corrugated: 0.45,
  galv: 0.4,
  paint: 0.6,
  rust: 0.12,
  wood: 0.15,
  stave: 0.12,
  shingle: 0.08,
  copper: 0.2,
  rubber: 0.03,
  canvas: 0.5,
  ply: 0.3,
  grate: 0.15,
  louvre: 0.25,
};
const byId = [];
for (const [n, v] of Object.entries(BASE)) byId[MAT[n]] = v;
const surf = T.inst.map((i) => {
  const c = i.c.map(srgbToLinear);
  if (i.m === MAT.facade) {
    const s = i.a,
      o = s * 16,
      area = (FAC[o + 6] - FAC[o + 4]) * (FAC[o + 7] - FAC[o + 5]) * (1 - FAC[o + 3]),
      base = byId[Math.round(i.e)] ?? 0.3,
      glow = area * (i.b / 255) * FAC[o + 14] * 0.3;
    return { alb: c.map((v) => v * base * (1 - area * 0.9) * 0.7), win: [glow, glow * 0.74, glow * 0.46] };
  }
  const b = (byId[i.m] ?? 0.2) * 0.65;
  return { alb: c.map((v) => v * b), win: null };
});

/** Lamps by cell, as in the renderer but without the limit of eight. */
const cells = new Map();
L.forEach((l, i) => {
  const lo = l.p.map((v, a) => Math.floor((v - l.r - GRID.min[a]) / 8)),
    hi = l.p.map((v, a) => Math.floor((v + l.r - GRID.min[a]) / 8));
  for (let x = lo[0]; x <= hi[0]; x++)
    for (let y = lo[1]; y <= hi[1]; y++)
      for (let z = lo[2]; z <= hi[2]; z++) {
        const k = (z + 512) * 1048576 + (y + 512) * 1024 + x + 512;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(i);
      }
});

function shadowAt(tile, x, y, z, d) {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let u = x / s,
    v = z / s;
  if (y < 0) {
    const a = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1),
      b = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1);
    u = a;
    v = b;
  }
  const px = clamp(Math.floor(1 + (u * 0.5 + 0.5) * (TILE - 2)), 0, TILE - 1),
    py = clamp(Math.floor(1 + (v * 0.5 + 0.5) * (TILE - 2)), 0, TILE - 1);
  return d <= shadow[tile * TILE * TILE + py * TILE + px] / 255 + 0.03 ? 1 : 0;
}
const E = new Float64Array(6); // static rgb, powered rgb
function lampsOn(x, y, z, nx, ny, nz) {
  E.fill(0);
  const k =
      (Math.floor((z - GRID.min[2]) / 8) + 512) * 1048576 +
      (Math.floor((y - GRID.min[1]) / 8) + 512) * 1024 +
      Math.floor((x - GRID.min[0]) / 8) +
      512,
    list = cells.get(k);
  if (!list) return;
  for (const i of list) {
    const l = L[i],
      dx = l.p[0] - x,
      dy = l.p[1] - y,
      dz = l.p[2] - z,
      d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= l.r * l.r) continue;
    const d = Math.sqrt(d2) || 1e-3,
      nl = (nx * dx + ny * dy + nz * dz) / d;
    if (nl <= 0) continue;
    const q = d2 / (l.r * l.r);
    let f = ((1 - q * q) ** 2 / (d2 + 0.1)) * nl;
    if (l.dir) {
      const t = clamp((-(l.dir[0] * dx + l.dir[1] * dy + l.dir[2] * dz) / d - cosO[i]) / (cosI[i] - cosO[i]));
      f *= t * t * (3 - 2 * t);
    }
    if (f < 1e-5) continue;
    if (tileOf[i] >= 0) f *= shadowAt(tileOf[i], -dx / d, -dy / d, -dz / d, d / l.r);
    const o = l.pw ? 3 : 0;
    E[o] += col[i][0] * f;
    E[o + 1] += col[i][1] * f;
    E[o + 2] += col[i][2] * f;
  }
}

function bakeLamps(from, to) {
  for (let i = from; i < to; i++) {
    const l = L[i];
    if (!l.shadow) continue;
    const base = tileOf[i] * TILE * TILE;
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        const [dx, dy, dz] = octDir(x, y),
          s = 0.1,
          h = T.trace(l.p[0] + dx * s, l.p[1] + dy * s, l.p[2] + dz * s, dx, dy, dz, l.r);
        shadow[base + y * TILE + x] = h ? Math.min(254, Math.round(((h.t + s) / l.r) * 255)) : 255;
      }
  }
}

const GOLD = Math.PI * (3 - Math.sqrt(5));
/** Mean light arriving at every voxel of one z slice after one bounce (and a guess at the rest), how open the sky is, and where the light comes from. */
function bakeSlice(k, rays) {
  const [NX, NY] = VOL.n,
    st = VOL.size.map((s, a) => s / VOL.n[a]);
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const x = VOL.min[0] + (i + 0.5) * st[0],
        y = VOL.min[1] + (j + 0.5) * st[1],
        z = VOL.min[2] + (k + 0.5) * st[2],
        o = k * NY * NX + j * NX + i;
      if (y < 0 || T.inside(x, y, z)) {
        out.v[o] = 0;
        continue;
      }
      out.v[o] = 1;
      const N = y > 130 && Math.hypot(x, z) > 60 ? 16 : rays,
        spin = (((i * 7 + j * 13 + k * 29) % 16) / 16) * 6.283;
      let up = 0,
        open = 0;
      const S = new Float64Array(6),
        D = [0, 0, 0];
      let lum = 0;
      for (let q = 0; q < N; q++) {
        const dy = 1 - (2 * q + 1) / N,
          r = Math.sqrt(1 - dy * dy),
          a = q * GOLD + spin,
          dx = Math.cos(a) * r,
          dz = Math.sin(a) * r,
          h = T.trace(x, y, z, dx, dy, dz, 140);
        if (dy > 0) {
          up += dy;
          if (!h) open += dy;
        }
        if (!h) continue;
        const s = surf[h.id],
          hx = x + dx * h.t,
          hy = y + dy * h.t,
          hz = z + dz * h.t;
        lampsOn(hx + h.nx * 0.05, hy + h.ny * 0.05, hz + h.nz * 0.05, h.nx, h.ny, h.nz);
        let w = 0;
        for (let c = 0; c < 3; c++) {
          let a0 = E[c] * s.alb[c],
            b0 = E[c + 3] * s.alb[c];
          if (s.win && h.vertical) {
            a0 += s.win[c] * 0.16;
            b0 += s.win[c] * 0.84;
          }
          a0 = Math.min(a0, 4);
          b0 = Math.min(b0, 4);
          S[c] += a0;
          S[c + 3] += b0;
          w += a0 + b0;
        }
        D[0] += dx * w;
        D[1] += dy * w;
        D[2] += dz * w;
        lum += w;
      }
      for (let c = 0; c < 3; c++) {
        out.a[o * 4 + c] = (S[c] / N) * 1.35;
        out.b[o * 3 + c] = (S[c + 3] / N) * 1.35;
        out.d[o * 3 + c] = lum > 1e-9 ? D[c] / lum : 0;
      }
      out.a[o * 4 + 3] = up ? open / up : 0;
    }
}

parentPort.on('message', (m) => {
  if (m.lamps) bakeLamps(...m.lamps);
  else bakeSlice(m.slice, m.rays);
  parentPort.postMessage('done');
});
parentPort.postMessage({ ready: true, lights: L.length, tiles: nt, prims: T.n });
