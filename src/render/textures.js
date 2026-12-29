// Every texture in the game is computed at start-up; nothing is downloaded.
import * as THREE from 'three';
import { rng } from '../core/rng.js';

function tex(data, w, h, o = {}) {
  const t = new THREE.DataTexture(data, w, h, o.format ?? THREE.RGBAFormat, o.type ?? THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = o.anisotropy ?? 1;
  t.needsUpdate = true;
  return t;
}

/** Tileable value-noise fbm, `period` lattice cells across the texture. */
function fbmField(n, period, octaves, seed) {
  const out = new Float32Array(n * n);
  let amp = 1,
    sum = 0;
  for (let o = 0, p = period; o < octaves; o++, p *= 2, amp *= 0.5) {
    const r = rng(seed + o * 101),
      lat = Float32Array.from({ length: p * p }, () => r());
    sum += amp;
    for (let y = 0; y < n; y++) {
      const fy = (y / n) * p,
        y0 = Math.floor(fy),
        v = fy - y0,
        sv = v * v * v * (v * (v * 6 - 15) + 10),
        r0 = (y0 % p) * p,
        r1 = ((y0 + 1) % p) * p;
      for (let x = 0; x < n; x++) {
        const fx = (x / n) * p,
          x0 = Math.floor(fx),
          u = fx - x0,
          su = u * u * u * (u * (u * 6 - 15) + 10),
          c0 = x0 % p,
          c1 = (x0 + 1) % p;
        const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * su,
          b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * su;
        out[y * n + x] += (a + (b - a) * sv) * amp;
      }
    }
  }
  let lo = 1e9,
    hi = -1e9;
  for (const v of out) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}

/** RGBA noise: r = broad fbm, g = finer fbm, b = white noise, a = cell distance (0 at cell centres). */
export function noiseTexture(n = 256) {
  const a = fbmField(n, 4, 5, 11),
    b = fbmField(n, 16, 4, 77),
    r = rng(5),
    cells = 16;
  const pts = Array.from({ length: cells * cells }, () => [r(), r()]);
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        cx = (x / n) * cells,
        cy = (y / n) * cells,
        ix = Math.floor(cx),
        iy = Math.floor(cy);
      let best = 9;
      for (let oy = -1; oy <= 1; oy++)
        for (let ox = -1; ox <= 1; ox++) {
          const gx = ix + ox,
            gy = iy + oy,
            p = pts[((gy + cells) % cells) * cells + ((gx + cells) % cells)];
          best = Math.min(best, Math.hypot(gx + p[0] - cx, gy + p[1] - cy));
        }
      d[i * 4] = a[i] * 255;
      d[i * 4 + 1] = b[i] * 255;
      d[i * 4 + 2] = r() * 256;
      d[i * 4 + 3] = Math.min(1, best) * 255;
    }
  return tex(d, n, n, { anisotropy: 4 });
}

/**
 * Ripple lookup for raindrops hitting water. Each drop is a disc: r = height falloff (1 at the centre), gb = direction away from the
 * centre, a = a random phase per drop. The shader turns this into expanding rings by comparing the phase with time.
 */
function ripplePixels(n) {
  const r = rng(23),
    d = new Float32Array(n * n * 4),
    drops = [];
  for (let tries = 0; tries < 9000 && drops.length < 90; tries++) {
    const R = r.range(0.045, 0.1),
      x = r(),
      y = r();
    const clash = drops.some((q) => {
      let dx = Math.abs(q.x - x),
        dy = Math.abs(q.y - y);
      dx = Math.min(dx, 1 - dx);
      dy = Math.min(dy, 1 - dy);
      return Math.hypot(dx, dy) < (q.R + R) * 0.98;
    });
    if (!clash) drops.push({ x, y, R, w: r() });
  }
  const out = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    d[i * 4 + 1] = d[i * 4 + 2] = 0.5;
  }
  for (const q of drops) {
    const m = Math.ceil(q.R * n) + 1,
      cx = Math.floor(q.x * n),
      cy = Math.floor(q.y * n);
    for (let oy = -m; oy <= m; oy++)
      for (let ox = -m; ox <= m; ox++) {
        const px = (cx + ox) / n - q.x,
          py = (cy + oy) / n - q.y,
          l = Math.hypot(px, py);
        if (l > q.R) continue;
        const i = ((((cy + oy) % n) + n) % n) * n + ((((cx + ox) % n) + n) % n),
          k = 1 - l / q.R;
        d[i * 4] = k;
        d[i * 4 + 1] = (l > 1e-5 ? px / l : 0) * 0.5 + 0.5;
        d[i * 4 + 2] = (l > 1e-5 ? py / l : 0) * 0.5 + 0.5;
        d[i * 4 + 3] = q.w;
      }
  }
  for (let i = 0; i < d.length; i++) out[i] = d[i] * 255;
  return out;
}

/** Hailstones lying on the ground. rg = dome normal, b = order in which stones appear as cover grows, a = stone or gap. */
function hailPixels(n) {
  const r = rng(41),
    out = new Uint8Array(n * n * 4),
    stones = [];
  for (let i = 0; i < n * n; i++) {
    out[i * 4] = out[i * 4 + 1] = 128;
    out[i * 4 + 2] = 255;
  }
  for (let tries = 0; tries < 60000 && stones.length < 2600; tries++) {
    const R = r.range(3.2, 6.4),
      x = r() * n,
      y = r() * n;
    if (
      stones.some((q) => {
        let dx = Math.abs(q[0] - x),
          dy = Math.abs(q[1] - y);
        dx = Math.min(dx, n - dx);
        dy = Math.min(dy, n - dy);
        return dx * dx + dy * dy < (q[2] + R) ** 2 * 0.9;
      })
    )
      continue;
    stones.push([x, y, R]);
    const rank = r() * 235,
      m = Math.ceil(R);
    for (let oy = -m; oy <= m; oy++)
      for (let ox = -m; ox <= m; ox++) {
        const px = Math.floor(x) + ox,
          py = Math.floor(y) + oy,
          dx = (px + 0.5 - x) / R,
          dy = (py + 0.5 - y) / R,
          l = dx * dx + dy * dy;
        if (l > 1) continue;
        const i = ((((py % n) + n) % n) * n + (((px % n) + n) % n)) * 4;
        out[i] = 128 + dx * 120;
        out[i + 1] = 128 + dy * 120;
        out[i + 2] = rank;
        out[i + 3] = 255 * Math.min(1, (1 - l) * 2.2);
      }
  }
  return out;
}

/** Both of the above as one array texture. */
export function waterTexture(n = 512) {
  const d = new Uint8Array(n * n * 8);
  d.set(ripplePixels(n), 0);
  d.set(hailPixels(n), n * n * 4);
  const t = new THREE.DataArrayTexture(d, n, n, 2);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
