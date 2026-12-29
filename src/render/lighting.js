// Lamps and bounced light.
//
// Direct light: every lamp is evaluated per pixel with inverse-square falloff. Lamps never move, so a coarse 3D grid lists the few that
// matter in each 8 m cell, and each lamp owns a small baked map of how far its light travels in every direction (soft shadows).
// Indirect light: a 5 m volume holds what bounces off walls and out of windows, plus how much sky each spot can see.
//
// Both are baked offline by `npm run bake` into world/baked.bin. If the city changed since, quick approximations stand in.
import * as THREE from 'three';
import { srgbToLinear, clamp } from '../core/m.js';
import { VOL, GRID, TILE, ATLAS, encodeLight, lampWeight } from '../world/light-layout.js';
import { SIGNS } from '../world/signs.js';
import { LAYERS, TILE as METRES, PROPS } from './forge.js';
import { facadeUniform } from './facades.js';

const GAIN = 6; // turns the kit's "1 = a good wall lamp" into irradiance at one metre

export class Lighting {
  constructor(kit, baked) {
    this.lights = kit.lights;
    this.data = lightTexture(this.lights, baked);
    this.grid = gridTexture(this.lights);
    this.shadow = shadowTexture(this.lights, baked);
    this.volume = null; // set by bakeQuick() or from the baked file
    if (baked) this.volume = volumeTexture(baked.volA, baked.volB, baked.volD);
  }
}

/** Signs, materials and facades as three rows of vec4; see table() in common.js. Lives in the lamp texture because textures are scarce. */
function tables(d, W, y) {
  const put = (x, row, v) => d.set(v, ((y + row) * W + x) * 4);
  for (const q of Object.values(SIGNS)) {
    put(q.id, 0, [q.x, q.y, q.w, q.h]);
    put(q.id, 1, [q.frames ?? 1, q.cut ? 1 : 0, q.kind === 'led' ? 1 : 0, 0]);
  }
  LAYERS.forEach((n, i) => put(i, 2, [METRES[n], PROPS[n].metal, PROPS[n].porous, PROPS[n].bump]));
  put(64, 2, facadeUniform());
}

/** Four texels per lamp: position + radius | colour + powered | direction + outer cone | shadow tile, inner cone */
function lightTexture(lights, baked) {
  const W = 512,
    rows = Math.max(1, Math.ceil(lights.length / 128)),
    H = rows + 3,
    d = new Float32Array(W * H * 4);
  let tile = 0;
  tables(d, W, rows);
  lights.forEach((l, i) => {
    const c = l.c.map(srgbToLinear),
      k = l.i * GAIN,
      half = ((l.cone / 2) * Math.PI) / 180,
      has = baked && l.shadow;
    d.set(
      [
        ...l.p,
        l.r,
        c[0] * k,
        c[1] * k,
        c[2] * k,
        l.pw ? 1 : 0,
        ...(l.dir ?? [0, -1, 0]),
        l.dir ? Math.cos(half) : -2,
        has ? tile : -1,
        l.dir ? Math.cos(half * 0.55) : -1.9,
        l.air,
        0,
      ],
      i * 16,
    );
    if (l.shadow) tile++;
  });
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  t.userData = { tableY: rows };
  return t;
}

/** Eight lamp numbers per cell, strongest first, 0 = none. Two RGBA16UI texels side by side in x. */
function gridTexture(lights) {
  const [nx, ny, nz] = GRID.n,
    S = GRID.cell,
    M = GRID.min,
    best = new Float32Array(nx * ny * nz * 8),
    ids = new Uint16Array(nx * ny * nz * 8);
  lights.forEach((l, i) => {
    const lo = [0, 1, 2].map((a) => clamp(Math.floor((l.p[a] - l.r - M[a]) / S), 0, GRID.n[a] - 1)),
      hi = [0, 1, 2].map((a) => clamp(Math.floor((l.p[a] + l.r - M[a]) / S), 0, GRID.n[a] - 1));
    for (let z = lo[2]; z <= hi[2]; z++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let x = lo[0]; x <= hi[0]; x++) {
          let w = lampWeight(l, M[0] + x * S, M[1] + y * S, M[2] + z * S),
            id = i + 1;
          if (!w) continue;
          const o = (z * ny * nx + y * nx + x) * 8;
          for (let k = 0; k < 8; k++)
            if (w > best[o + k]) {
              [w, best[o + k]] = [best[o + k], w];
              [id, ids[o + k]] = [ids[o + k], id];
            }
        }
  });
  const t = new THREE.Data3DTexture(ids, nx * 2, ny, nz);
  t.format = THREE.RGBAIntegerFormat;
  t.type = THREE.UnsignedShortType;
  t.internalFormat = 'RGBA16UI';
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.unpackAlignment = 2;
  t.needsUpdate = true;
  return t;
}

/** Unpacks 8-bit distances into (mean, mean square) so the shader can filter them: soft shadow edges for one lookup. */
function shadowTexture(lights, baked) {
  const n = baked ? lights.filter((l) => l.shadow).length : 0,
    per = (ATLAS / TILE) | 0,
    H = Math.max(1, Math.ceil(n / per)) * TILE,
    out = new Uint16Array(ATLAS * H * 2),
    half = THREE.DataUtils.toHalfFloat;
  if (baked)
    for (let i = 0; i < n; i++) {
      const src = baked.shadow.subarray(i * TILE * TILE, (i + 1) * TILE * TILE),
        ox = (i % per) * TILE,
        oy = Math.floor(i / per) * TILE;
      for (let y = 0; y < TILE; y++)
        for (let x = 0; x < TILE; x++) {
          let m = 0,
            m2 = 0,
            w = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const v = src[clamp(y + dy, 0, TILE - 1) * TILE + clamp(x + dx, 0, TILE - 1)] / 255,
                k = (dx ? 1 : 2) * (dy ? 1 : 2);
              m += v * k;
              m2 += v * v * k;
              w += k;
            }
          const o = ((oy + y) * ATLAS + ox + x) * 2;
          out[o] = half(m / w);
          out[o + 1] = half(m2 / w);
        }
    }
  const t = new THREE.DataTexture(out, ATLAS, H, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  t.userData = { height: H };
  return t;
}

/** Stacks blocks of the volume in y, slice by slice. */
export function volumeTexture(...blocks) {
  const [nx, ny, nz] = VOL.n,
    slice = nx * ny * 4,
    n = blocks.length,
    out = new Uint8Array(slice * nz * n);
  for (let z = 0; z < nz; z++) blocks.forEach((b, k) => out.set(b.subarray(z * slice, (z + 1) * slice), (z * n + k) * slice));
  const t = new THREE.Data3DTexture(out, nx, ny * n, nz);
  t.format = THREE.RGBAFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  t.userData = { direction: blocks[2] };
  return t;
}

/**
 * Stand-in for the offline bake while the city is being edited: sky visibility from a top-down height map and a soft halo of
 * "bounce" around every lamp. field.at(x, z) -> height. direct = true also folds in direct light, for the lowest quality setting.
 */
export async function bakeQuick(kit, field, tick = async () => {}, direct = false) {
  const [NX, NY, NZ] = VOL.n,
    step = VOL.size.map((s, i) => s / VOL.n[i]),
    at = (i, a) => VOL.min[a] + (i + 0.5) * step[a],
    N = NX * NY * NZ;
  const E = [new Float32Array(N * 3), new Float32Array(N * 3)],
    D = new Float32Array(N * 4),
    sky = new Uint8Array(N);
  const DIRS = 8,
    DIST = [4, 9, 16, 26, 40, 60];
  for (let k = 0; k < NZ; k++) {
    for (let i = 0; i < NX; i++) {
      const x = at(i, 0),
        z = at(k, 2),
        H = [],
        here = field.at(x, z);
      for (let a = 0; a < DIRS; a++) {
        const c = Math.cos(((a + 0.5) * Math.PI) / 4),
          s = Math.sin(((a + 0.5) * Math.PI) / 4);
        H.push(DIST.map((r) => field.at(x + c * r, z + s * r)));
      }
      for (let j = 0; j < NY; j++) {
        const y = at(j, 1);
        let v = 0;
        for (let a = 0; a < DIRS; a++) {
          let t = 0;
          for (let q = 0; q < DIST.length; q++) t = Math.max(t, (H[a][q] - y) / DIST[q]);
          v += 1 - t / Math.sqrt(1 + t * t);
        }
        sky[k * NY * NX + j * NX + i] = clamp((v / DIRS) * (here > y + 2 ? 0.45 : 1)) * 255;
      }
    }
    if (k % 12 === 0) await tick((k / NZ) * 0.4);
  }
  let n = 0;
  for (const l of kit.lights) {
    const T = E[l.pw ? 1 : 0],
      c = l.c.map(srgbToLinear),
      r = l.r * 1.25;
    const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor((l.p[a] - r - VOL.min[a]) / step[a]))),
      hi = [0, 1, 2].map((a) => Math.min(VOL.n[a] - 1, Math.ceil((l.p[a] + r - VOL.min[a]) / step[a])));
    for (let k = lo[2]; k <= hi[2]; k++)
      for (let j = lo[1]; j <= hi[1]; j++)
        for (let i = lo[0]; i <= hi[0]; i++) {
          const dx = at(i, 0) - l.p[0],
            dy = at(j, 1) - l.p[1],
            dz = at(k, 2) - l.p[2],
            d = Math.hypot(dx, dy, dz);
          if (d >= r) continue;
          let vis = 1;
          for (let s = 1; s <= 4; s++) {
            const t = s / 5;
            if (field.at(l.p[0] + dx * t, l.p[2] + dz * t) > l.p[1] + dy * t + 1.6) vis *= 0.45;
          }
          let w = (((1 - (d / r) ** 4) ** 2 * l.i * (0.12 + 0.88 * (l.air ?? 1)) * vis * GAIN) / (d * d + 22)) * (direct ? 1 : 0.32); // a floodlight that is kept out of the mist must not come back into it as bounce
          if (l.dir) {
            const cs = (dx * l.dir[0] + dy * l.dir[1] + dz * l.dir[2]) / Math.max(d, 0.01);
            w *= direct ? clamp((cs - Math.cos((l.cone * Math.PI) / 360)) * 4) : 0.55 + 0.45 * cs;
          }
          const o = k * NY * NX + j * NX + i,
            lum = ((c[0] + c[1] + c[2]) * w) / Math.max(d, 0.5);
          for (let a = 0; a < 3; a++) T[o * 3 + a] += c[a] * w;
          D[o * 4] -= dx * lum;
          D[o * 4 + 1] -= dy * lum;
          D[o * 4 + 2] -= dz * lum;
          D[o * 4 + 3] += lum * Math.max(d, 0.5);
        }
    if (++n % 40 === 0) await tick(0.4 + (0.6 * n) / kit.lights.length);
  }
  const A = new Uint8Array(N * 4),
    B = new Uint8Array(N * 4),
    Q = new Uint8Array(N * 4);
  for (let o = 0; o < N; o++) {
    for (let a = 0; a < 3; a++) {
      A[o * 4 + a] = encodeLight(E[0][o * 3 + a]);
      B[o * 4 + a] = encodeLight(E[1][o * 3 + a]);
      Q[o * 4 + a] = clamp((D[o * 4 + a] / Math.max(D[o * 4 + 3], 1e-6)) * 0.5 + 0.5) * 255;
    }
    A[o * 4 + 3] = sky[o];
    B[o * 4 + 3] = 255;
    Q[o * 4 + 3] = 255;
  }
  return volumeTexture(A, B, Q);
}
