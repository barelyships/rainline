// `npm run bake`: ray-traces lamp shadows and one bounce of light for the whole city and writes src/world/baked.bin.
// Takes a minute or two on a normal machine. Only needed after the city or its lamps changed; the game notices a stale file and falls back.
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Kit } from '../src/world/kit.js';
import { VOL, TILE, encodeLight, worldHash } from '../src/world/light-layout.js';
import { clamp } from '../src/core/m.js';
import { args, at } from './lib.mjs';

const a = args(),
  world = path.resolve(a.world ?? at('src/world/city.js')),
  rays = Number(a.rays ?? 56),
  t0 = Date.now(),
  secs = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';
const kit = new Kit();
(await import(pathToFileURL(world).href)).build(kit);
const [NX, NY, NZ] = VOL.n,
  N = NX * NY * NZ,
  tiles = kit.lights.filter((l) => l.shadow).length,
  sab = (b) => new SharedArrayBuffer(Math.max(8, b));
const mem = { shadow: sab(tiles * TILE * TILE), a: sab(N * 16), b: sab(N * 12), d: sab(N * 12), valid: sab(N) };
const threads = Number(a.threads ?? Math.max(1, Math.min(8, availableParallelism())));
const pool = await Promise.all(
  Array.from(
    { length: threads },
    () =>
      new Promise((res, rej) => {
        const w = new Worker(new URL('./bake/worker.mjs', import.meta.url), { workerData: { world, ...mem } });
        w.once('message', () => res(w));
        w.once('error', rej);
      }),
  ),
);
const run = (jobs) =>
  Promise.all(
    pool.map(
      (w) =>
        new Promise((res, rej) => {
          w.removeAllListeners('message');
          w.once('error', rej);
          const next = () => {
            const j = jobs.shift();
            if (!j) return res();
            w.postMessage(j);
          };
          w.on('message', next);
          next();
        }),
    ),
  );
await run(Array.from({ length: Math.ceil(kit.lights.length / 8) }, (_, i) => ({ lamps: [i * 8, Math.min(kit.lights.length, i * 8 + 8)] })));
console.log(`${kit.lights.length} lamps, ${tiles} shadow maps: ${secs()}`);
await run(Array.from({ length: NZ }, (_, k) => ({ slice: k, rays })));
console.log(`bounce light, ${rays} rays per voxel: ${secs()}`);
for (const w of pool) await w.terminate();

// push light into voxels that are inside walls (or interpolation would drag darkness onto every facade), then soften the noise
const A = new Float32Array(mem.a),
  B = new Float32Array(mem.b),
  D = new Float32Array(mem.d),
  V = new Uint8Array(mem.valid);
const gather = (test, mix) => {
  const A2 = A.slice(),
    B2 = B.slice(),
    D2 = D.slice(),
    V2 = V.slice();
  for (let k = 0; k < NZ; k++)
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const o = k * NY * NX + j * NX + i;
        if (!test(V[o])) continue;
        let w = 0;
        const s = new Float64Array(10);
        for (const [x, y, z, g] of NEAR) {
          const X = i + x,
            Y = j + y,
            Z = k + z;
          if (X < 0 || Y < 0 || Z < 0 || X >= NX || Y >= NY || Z >= NZ) continue;
          const q = Z * NY * NX + Y * NX + X;
          if (!V[q]) continue;
          w += g;
          for (let c = 0; c < 4; c++) s[c] += A[q * 4 + c] * g;
          for (let c = 0; c < 3; c++) {
            s[4 + c] += B[q * 3 + c] * g;
            s[7 + c] += D[q * 3 + c] * g;
          }
        }
        if (!w) continue;
        const m = V[o] ? mix : 1;
        for (let c = 0; c < 4; c++) A2[o * 4 + c] += (s[c] / w - A2[o * 4 + c]) * m;
        for (let c = 0; c < 3; c++) {
          B2[o * 3 + c] += (s[4 + c] / w - B2[o * 3 + c]) * m;
          D2[o * 3 + c] += (s[7 + c] / w - D2[o * 3 + c]) * m;
        }
        V2[o] = 1;
      }
  A.set(A2);
  B.set(B2);
  D.set(D2);
  V.set(V2);
};
const NEAR = [];
for (let z = -1; z <= 1; z++)
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) NEAR.push([x, y, z, [1, 0.6, 0.35, 0.2][Math.abs(x) + Math.abs(y) + Math.abs(z)]]);
gather((v) => v, 0.55);
gather((v) => !v, 1);
gather((v) => !v, 1);
gather((v) => !v, 1);

const volA = new Uint8Array(N * 4),
  volB = new Uint8Array(N * 3),
  volD = new Uint8Array(N * 3);
for (let o = 0; o < N; o++) {
  for (let c = 0; c < 3; c++) {
    volA[o * 4 + c] = encodeLight(A[o * 4 + c]);
    volB[o * 3 + c] = encodeLight(B[o * 3 + c]);
    volD[o * 3 + c] = Math.round((clamp(D[o * 3 + c] * 0.5 + 0.5) * 255) / 8) * 8;
  }
  volA[o * 4 + 3] = clamp(A[o * 4 + 3]) * 255;
}
// planar order compresses far better than interleaved
const planes = (src, n) => {
  const r = new Uint8Array(src.length);
  for (let c = 0; c < n; c++)
    for (let o = 0, p = c * N, prev = 0; o < N; o++) {
      const v = src[o * n + c];
      r[p + o] = v - prev;
      prev = v;
    }
  return r;
};
const head = new Uint32Array([0x524c4c31, worldHash(kit), tiles, N]),
  raw = Buffer.concat([
    Buffer.from(head.buffer),
    Buffer.from(new Uint8Array(mem.shadow, 0, tiles * TILE * TILE)),
    Buffer.from(planes(volA, 4)),
    Buffer.from(planes(volB, 3)),
    Buffer.from(planes(volD, 3)),
  ]);
const gz = gzipSync(raw, { level: 9 }),
  out = a.out ?? at('src/world/baked.bin');
await writeFile(out, gz);
console.log(`${out}: ${(gz.length / 1e6).toFixed(2)} MB (raw ${(raw.length / 1e6).toFixed(1)} MB), ${secs()}`);
