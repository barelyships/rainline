// A small ray tracer over the kit's instances: oriented boxes, cylinders and ellipsoids in a binned BVH. Used only by the offline light bake.
import { MAT } from '../../src/world/kit.js';

const SKIP = new Set([MAT.emit, MAT.sign, MAT.leaf, MAT.cloth, MAT.water]); // things that glow or let light through

export class Tracer {
  constructor(kit) {
    const list = kit.inst.filter(
      (i) =>
        !SKIP.has(i.m) &&
        i.lod < 2 &&
        Math.max(...i.k) > 0.25 &&
        [...i.k].sort((a, b) => a - b)[1] > 0.07 &&
        i.s !== 'quad' &&
        i.s !== 'ring' &&
        i.s !== 'bush',
    );
    const n = (this.n = list.length);
    this.inst = list;
    this.P = new Float64Array(n * 16);
    this.kind = new Uint8Array(n); // centre 3, half 3, rotation rows 9
    const lo = new Float32Array(n * 3),
      hi = new Float32Array(n * 3),
      mid = new Float32Array(n * 3);
    list.forEach((i, j) => {
      const [x, y, z, w] = i.q,
        h = i.k.map((v) => v / 2),
        o = j * 16,
        R = [
          1 - 2 * (y * y + z * z),
          2 * (x * y - z * w),
          2 * (x * z + y * w),
          2 * (x * y + z * w),
          1 - 2 * (x * x + z * z),
          2 * (y * z - x * w),
          2 * (x * z - y * w),
          2 * (y * z + x * w),
          1 - 2 * (x * x + y * y),
        ];
      if (i.s === 'cone') {
        h[0] *= 0.72;
        h[2] *= 0.72;
      }
      this.P.set([...i.p, ...h, R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]], o); // rows of the inverse rotation
      this.kind[j] = i.s === 'cyl' || i.s === 'cone' ? 1 : i.s === 'sphere' ? 2 : 0;
      for (let a = 0; a < 3; a++) {
        const e = Math.abs(R[a * 3]) * h[0] + Math.abs(R[a * 3 + 1]) * h[1] + Math.abs(R[a * 3 + 2]) * h[2];
        lo[j * 3 + a] = i.p[a] - e;
        hi[j * 3 + a] = i.p[a] + e;
        mid[j * 3 + a] = i.p[a];
      }
    });
    this._build(lo, hi, mid);
    this.hit = { t: 0, id: -1, nx: 0, ny: 0, nz: 0 };
    this.stack = new Int32Array(96);
  }

  _build(lo, hi, mid) {
    const n = this.n,
      idx = (this.idx = Int32Array.from({ length: n }, (_, i) => i)),
      box = [],
      meta = []; // node: 6 floats, [first|left, count]
    const bounds = (a, b, L, H) => {
      const r = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = a; i < b; i++)
        for (let k = 0; k < 3; k++) {
          r[k] = Math.min(r[k], L[idx[i] * 3 + k]);
          r[k + 3] = Math.max(r[k + 3], H[idx[i] * 3 + k]);
        }
      return r;
    };
    const area = (r) => {
      const x = r[3] - r[0],
        y = r[4] - r[1],
        z = r[5] - r[2];
      return x * y + y * z + z * x;
    };
    const make = (a, b) => {
      const id = meta.length;
      meta.push([a, b - a]);
      const r = bounds(a, b, lo, hi);
      box.push(r);
      if (b - a <= 4) return id;
      const c = bounds(a, b, mid, mid);
      let best = { cost: Infinity };
      for (let ax = 0; ax < 3; ax++) {
        const s = c[ax + 3] - c[ax];
        if (s < 1e-4) continue;
        const N = 12,
          cnt = new Array(N).fill(0),
          bb = Array.from({ length: N }, () => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]),
          of = (i) => Math.min(N - 1, Math.floor(((mid[i * 3 + ax] - c[ax]) / s) * N));
        for (let i = a; i < b; i++) {
          const q = of(idx[i]);
          cnt[q]++;
          for (let k = 0; k < 3; k++) {
            bb[q][k] = Math.min(bb[q][k], lo[idx[i] * 3 + k]);
            bb[q][k + 3] = Math.max(bb[q][k + 3], hi[idx[i] * 3 + k]);
          }
        }
        const grow = (p, q) => {
            for (let k = 0; k < 3; k++) {
              p[k] = Math.min(p[k], q[k]);
              p[k + 3] = Math.max(p[k + 3], q[k + 3]);
            }
          },
          right = [];
        let R = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9],
          m = 0;
        for (let q = N - 1; q > 0; q--) {
          grow(R, bb[q]);
          m += cnt[q];
          right[q] = m ? area(R) * m : 0;
        }
        let L = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
        m = 0;
        for (let q = 0; q < N - 1; q++) {
          grow(L, bb[q]);
          m += cnt[q];
          if (!m || m === b - a) continue;
          const cost = area(L) * m + right[q + 1];
          if (cost < best.cost) best = { cost, ax, q, s, base: c[ax], N };
        }
      }
      if (best.cost === Infinity) return id;
      let i = a,
        j = b - 1;
      while (i <= j) {
        if (Math.min(best.N - 1, Math.floor(((mid[idx[i] * 3 + best.ax] - best.base) / best.s) * best.N)) <= best.q) i++;
        else {
          const t = idx[i];
          idx[i] = idx[j];
          idx[j--] = t;
        }
      }
      const l = make(a, i),
        r2 = make(i, b);
      meta[id] = [l, -r2];
      return id;
    };
    make(0, n);
    this.box = new Float32Array(box.flat());
    this.meta = new Int32Array(meta.flat());
  }

  /** Nearest hit along a unit direction within max metres. Returns this.hit (reused) or null. any: stop at the first hit found. */
  trace(ox, oy, oz, dx, dy, dz, max, any = false) {
    const ix = 1 / (dx || 1e-12),
      iy = 1 / (dy || 1e-12),
      iz = 1 / (dz || 1e-12),
      { box, meta, idx, stack, hit } = this;
    let sp = 0,
      best = max;
    hit.id = -1;
    stack[sp++] = 0;
    while (sp) {
      const nd = stack[--sp],
        b = nd * 6;
      let t0 = (box[b] - ox) * ix,
        t1 = (box[b + 3] - ox) * ix,
        lo = Math.min(t0, t1),
        hi = Math.max(t0, t1);
      t0 = (box[b + 1] - oy) * iy;
      t1 = (box[b + 4] - oy) * iy;
      lo = Math.max(lo, Math.min(t0, t1));
      hi = Math.min(hi, Math.max(t0, t1));
      t0 = (box[b + 2] - oz) * iz;
      t1 = (box[b + 5] - oz) * iz;
      lo = Math.max(lo, Math.min(t0, t1));
      hi = Math.min(hi, Math.max(t0, t1));
      if (hi < Math.max(lo, 0) || lo > best) continue;
      const a = meta[nd * 2],
        c = meta[nd * 2 + 1];
      if (c < 0 || (c === 0 && nd === 0 && a !== 0)) {
        stack[sp++] = a;
        stack[sp++] = -c;
        continue;
      }
      for (let i = a; i < a + c; i++) {
        const t = this._prim(idx[i], ox, oy, oz, dx, dy, dz, best);
        if (t < best) {
          best = t;
          hit.id = idx[i];
          if (any) {
            hit.t = t;
            return hit;
          }
        }
      }
    }
    if (hit.id < 0) return null;
    hit.t = best;
    this._normal(hit, ox + dx * best, oy + dy * best, oz + dz * best);
    return hit;
  }

  _prim(j, ox, oy, oz, dx, dy, dz, best) {
    const P = this.P,
      o = j * 16,
      x = ox - P[o],
      y = oy - P[o + 1],
      z = oz - P[o + 2],
      hx = P[o + 3],
      hy = P[o + 4],
      hz = P[o + 5];
    const lx = P[o + 6] * x + P[o + 7] * y + P[o + 8] * z,
      ly = P[o + 9] * x + P[o + 10] * y + P[o + 11] * z,
      lz = P[o + 12] * x + P[o + 13] * y + P[o + 14] * z;
    const ux = P[o + 6] * dx + P[o + 7] * dy + P[o + 8] * dz,
      uy = P[o + 9] * dx + P[o + 10] * dy + P[o + 11] * dz,
      uz = P[o + 12] * dx + P[o + 13] * dy + P[o + 14] * dz;
    if (this.kind[j] === 0) {
      const ax = 1 / (ux || 1e-12),
        ay = 1 / (uy || 1e-12),
        az = 1 / (uz || 1e-12),
        a = (-hx - lx) * ax,
        b = (hx - lx) * ax,
        c = (-hy - ly) * ay,
        d = (hy - ly) * ay,
        e = (-hz - lz) * az,
        f = (hz - lz) * az;
      const lo = Math.max(Math.min(a, b), Math.min(c, d), Math.min(e, f)),
        hi = Math.min(Math.max(a, b), Math.max(c, d), Math.max(e, f));
      return hi < lo || hi < 1e-4 ? Infinity : lo > 1e-4 ? lo : Infinity; // a ray starting inside a solid leaves it
    }
    const qx = lx / hx,
      qz = lz / hz,
      vx = ux / hx,
      vz = uz / hz,
      sph = this.kind[j] === 2,
      qy = sph ? ly / hy : 0,
      vy = sph ? uy / hy : 0;
    const A = vx * vx + vz * vz + vy * vy,
      B = qx * vx + qz * vz + qy * vy,
      C = qx * qx + qz * qz + qy * qy - 1,
      D = B * B - A * C;
    let t = Infinity;
    if (D > 0 && A > 1e-12) {
      const r = (-B - Math.sqrt(D)) / A;
      if (r > 1e-4 && (sph || Math.abs(ly + uy * r) <= hy)) t = r;
    }
    if (!sph && Math.abs(uy) > 1e-9) {
      const r = ((ly > 0 ? hy : -hy) - ly) / uy;
      if (r > 1e-4 && r < t) {
        const px = qx + vx * r,
          pz = qz + vz * r;
        if (px * px + pz * pz <= 1) t = r;
      }
    }
    return t < best ? t : Infinity;
  }

  _normal(hit, x, y, z) {
    const P = this.P,
      o = hit.id * 16,
      a = x - P[o],
      b = y - P[o + 1],
      c = z - P[o + 2];
    const lx = (P[o + 6] * a + P[o + 7] * b + P[o + 8] * c) / P[o + 3],
      ly = (P[o + 9] * a + P[o + 10] * b + P[o + 11] * c) / P[o + 4],
      lz = (P[o + 12] * a + P[o + 13] * b + P[o + 14] * c) / P[o + 5];
    let nx = 0,
      ny = 0,
      nz = 0;
    if (this.kind[hit.id] === 0) {
      const ax = Math.abs(lx),
        ay = Math.abs(ly),
        az = Math.abs(lz);
      if (ax > ay && ax > az) nx = Math.sign(lx);
      else if (ay > az) ny = Math.sign(ly);
      else nz = Math.sign(lz);
    } else if (this.kind[hit.id] === 1 && Math.abs(ly) > 0.999) ny = Math.sign(ly);
    else {
      const l = Math.hypot(lx, this.kind[hit.id] === 2 ? ly : 0, lz) || 1;
      nx = lx / l;
      ny = this.kind[hit.id] === 2 ? ly / l : 0;
      nz = lz / l;
    }
    hit.nx = P[o + 6] * nx + P[o + 9] * ny + P[o + 12] * nz;
    hit.ny = P[o + 7] * nx + P[o + 10] * ny + P[o + 13] * nz;
    hit.nz = P[o + 8] * nx + P[o + 11] * ny + P[o + 14] * nz;
    hit.vertical = this.kind[hit.id] === 0 && ny === 0; // side of a box: may have windows
  }

  /** Is this point inside something solid? */
  inside(x, y, z) {
    const { box, meta, idx, stack, P } = this;
    let sp = 0;
    stack[sp++] = 0;
    while (sp) {
      const nd = stack[--sp],
        b = nd * 6;
      if (x < box[b] || y < box[b + 1] || z < box[b + 2] || x > box[b + 3] || y > box[b + 4] || z > box[b + 5]) continue;
      const a = meta[nd * 2],
        c = meta[nd * 2 + 1];
      if (c < 0) {
        stack[sp++] = a;
        stack[sp++] = -c;
        continue;
      }
      for (let i = a; i < a + c; i++) {
        const o = idx[i] * 16,
          u = x - P[o],
          v = y - P[o + 1],
          w = z - P[o + 2];
        if (
          Math.abs(P[o + 6] * u + P[o + 7] * v + P[o + 8] * w) < P[o + 3] &&
          Math.abs(P[o + 9] * u + P[o + 10] * v + P[o + 11] * w) < P[o + 4] &&
          Math.abs(P[o + 12] * u + P[o + 13] * v + P[o + 14] * w) < P[o + 5]
        )
          return true;
      }
    }
    return false;
  }
}
