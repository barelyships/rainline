// Everything in the city that moves by itself: the two trains of the Ring Line, the drones above the roofs, the boats in the flooded avenues.
//
// Nothing here is simulated step by step. Every vehicle follows a closed path on a fixed timetable, so where it is depends on the time and on
// nothing else: any moment can be asked for, in any order, and bots, replays, the trailer camera and the game all see the same city.
//
// Paths are found, not written down. Boats look for open water between the buildings, drones for air above them, both in what the kit has built,
// so the traffic fits whatever the city looks like. Boats and drones all share one long lap time, and their starting points are picked so that
// no two of them ever meet: what holds for one lap holds for ever.
import { clamp, lerp, smoothstep, TAU } from '../core/m.js';
import { rng } from '../core/rng.js';
import { MAT } from '../world/kit.js';
import { ringPath } from '../world/future.js';

/** Measures of a train in metres, shared with the renderer. Heights count from the track deck; the floor is level with the platform. stop: seconds at the station. */
export const TRAIN = { cars: 5, pitch: 19, width: 3.2, floor: 1, roof: 4.6, stop: 6 };
/** Length and half the width of the hulls. */
export const HULLS = { taxi: [7.6, 1.25], ferry: [17, 2.6], barge: [20, 2.8] };
/** How far below a lifter its ring hangs, and below a courier its parcel. */
export const RING_DROP = 2.1,
  PARCEL_DROP = 0.36;

const LAP = 240; // seconds: every boat and drone is back where it was after this time
const EDGE = 292; // the playable city reaches from -EDGE to EDGE
const REACH = 12; // metres: water wider than twice this is simply wide

const len2 = (x, z) => Math.sqrt(x * x + z * z),
  len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const fract = (x) => x - Math.floor(x);
const vec = () => [0, 0, 0];

// ---- motion ---------------------------------------------------------------------------------------------------------------

const B = new Float64Array(12);
/** Uniform cubic B-spline weights of four neighbours: for the value, its first and its second derivative. */
function weigh(u) {
  const v = 1 - u;
  B[0] = (v * v * v) / 6;
  B[1] = (3 * u * u * u - 6 * u * u + 4) / 6;
  B[2] = (3 * v * v * v - 6 * v * v + 4) / 6;
  B[3] = (u * u * u) / 6;
  B[4] = (-v * v) / 2;
  B[5] = (3 * u * u - 4 * u) / 2;
  B[6] = (4 * v - 3 * v * v) / 2;
  B[7] = (u * u) / 2;
  B[8] = v;
  B[9] = 3 * u - 2;
  B[10] = 3 * v - 2;
  B[11] = u;
}

/**
 * A motion that repeats: samples of `width` numbers at equal time steps, joined by a B-spline. Speed and acceleration have no jumps, which is what
 * makes things that bank and nod with their acceleration look alive. climb: how much the first number gains per lap, for distances along a track.
 */
class Loop {
  constructor(period, width, data, climb = 0) {
    this.period = period;
    this.width = width;
    this.data = data;
    this.n = data.length / width;
    this.climb = climb;
  }
  /** Writes [values, velocities, accelerations] into out, `width` numbers each. */
  at(t, out) {
    const { n, width: w, data, climb, period } = this,
      x = fract(t / period) * n,
      i = Math.min(n - 1, Math.floor(x)),
      r = n / period,
      r2 = r * r;
    const h = (i > 0 ? i - 1 : n - 1) * w,
      j = i * w,
      l = (i + 1 < n ? i + 1 : i + 1 - n) * w,
      m = (i + 2 < n ? i + 2 : i + 2 - n) * w;
    weigh(x - i);
    for (let k = 0; k < w; k++) {
      let a = data[h + k],
        b = data[j + k],
        c = data[l + k],
        d = data[m + k];
      if (climb && k === 0) {
        if (i === 0) a -= climb;
        if (i + 1 >= n) c += climb;
        if (i + 2 >= n) d += climb;
      }
      out[k] = a * B[0] + b * B[1] + c * B[2] + d * B[3];
      out[w + k] = (a * B[4] + b * B[5] + c * B[6] + d * B[7]) * r;
      out[2 * w + k] = (a * B[8] + b * B[9] + c * B[10] + d * B[11]) * r2;
    }
    return out;
  }
}

/**
 * Drives once around a closed path: as fast as `limit` allows, braking and pulling away no harder than `grip`.
 * ds[i]: metres from step i to the next, limit[i]: top speed there, halts: [[step, seconds]]. Returns the lap time T, the arrival time at every step,
 * and a function that gives the distance covered (in steps, with fractions) at m equal moments, counted from the arrival at step 0.
 */
function drive(ds, limit, grip, halts = []) {
  const n = ds.length,
    v2 = Float64Array.from(limit, (v) => v * v),
    rest = new Float64Array(n),
    at = new Float64Array(n + 1);
  for (const [i, s] of halts) {
    v2[i] = 0;
    rest[i] = s;
  }
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < n; i++) {
      const j = i + 1 < n ? i + 1 : 0;
      v2[j] = Math.min(v2[j], v2[i] + 2 * grip(i) * ds[i]);
    }
    for (let i = n - 1; i >= 0; i--) {
      const j = i + 1 < n ? i + 1 : 0;
      v2[i] = Math.min(v2[i], v2[j] + 2 * grip(i) * ds[i]);
    }
  }
  for (let i = 0; i < n; i++) at[i + 1] = at[i] + rest[i] + (2 * ds[i]) / (Math.sqrt(v2[i]) + Math.sqrt(v2[(i + 1) % n]));
  const T = at[n];
  return {
    T,
    at,
    steps(m) {
      const out = new Float64Array(m);
      for (let k = 0, i = 0; k < m; k++) {
        const t = (k * T) / m;
        while (i < n - 1 && at[i + 1] <= t) i++;
        const u = Math.max(0, t - at[i] - rest[i]),
          a = (v2[(i + 1) % n] - v2[i]) / (2 * ds[i]);
        out[k] = i + clamp((Math.sqrt(v2[i]) * u + (a * u * u) / 2) / ds[i]);
      }
      return out;
    },
  };
}

// ---- the Ring Line --------------------------------------------------------------------------------------------------------------

/** The centre line of the track as a table: x, z and direction every 20 cm, from the station onwards. Reading it makes no garbage. */
class Track {
  constructor({ length, at }) {
    const n = (this.n = 4096),
      t = (this.table = new Float64Array((n + 1) * 4));
    this.length = length;
    this.y = at(0).p[1];
    for (let i = 0; i <= n; i++) {
      const { p, dir } = at(((i % n) * length) / n);
      t.set([p[0], p[2], dir[0], dir[2]], i * 4);
    }
  }
  /** out = [x, z, dx, dz] at s metres from the station. */
  at(s, out) {
    const u = fract(s / this.length) * this.n,
      i = Math.floor(u),
      f = u - i,
      t = this.table,
      o = i * 4;
    for (let k = 0; k < 4; k++) out[k] = t[o + k] + (t[o + 4 + k] - t[o + k]) * f;
    return out;
  }
}

/** Distance over time for one lap. t = 0 is the middle of the stop at the station. */
function trainTimes(track) {
  const n = 2048,
    ds = track.length / n,
    a = [0, 0, 0, 0],
    b = [0, 0, 0, 0],
    ease = 1.2,
    limit = new Float64Array(n);
  // slow in the corners: the middle of the train has to be out of the bend before it may pull away
  for (let i = 0; i < n; i++) {
    track.at(i * ds - 10, a);
    track.at(i * ds + 10, b);
    limit[i] = a[2] * b[2] + a[3] * b[3] > 0.99999 ? 34 : 16;
  }
  const { T, steps } = drive(new Float64Array(n).fill(ds), limit, (i) => (Math.min(i, n - i) * ds < 62 ? 2.8 : 7), [[0, TRAIN.stop + ease]]);
  // a moving average rounds off every change of pace. The halt is longer by the width of the window, so that it stands still for its full time
  const m = 2048,
    raw = steps(m),
    w = Math.round((ease / T) * m),
    out = new Float64Array(m),
    shift = Math.round(((TRAIN.stop + ease) / 2 / T) * m) + (w >> 1);
  const at = (k) => raw[((k % m) + m) % m] * ds + Math.floor(k / m) * track.length;
  let sum = 0;
  for (let k = shift - w; k < shift; k++) sum += at(k);
  for (let k = 0; k < m; k++) {
    sum += at(k + shift) - at(k + shift - w);
    out[k] = sum / w;
  }
  return new Loop(T, 1, out, track.length);
}

/** Tether points of a car: two on the lower edges, two on the shoulders of the roof. */
const GRIPS = [
  [1.62, 0.32, 4.6],
  [-1.62, 0.32, -4.6],
  [1.18, 4.5, -4.6],
  [-1.18, 4.5, 4.6],
];
const BOGIE = 5.2; // a car sits on the track at two points this far from its middle

// ---- what stands where ----------------------------------------------------------------------------------------------------------

/** Half the size of a rotated box along x, y and z. */
function bounds([x, y, z, w], hx, hy, hz, out) {
  out[0] = Math.abs(1 - 2 * (y * y + z * z)) * hx + Math.abs(2 * (x * y - z * w)) * hy + Math.abs(2 * (x * z + y * w)) * hz;
  out[1] = Math.abs(2 * (x * y + z * w)) * hx + Math.abs(1 - 2 * (x * x + z * z)) * hy + Math.abs(2 * (y * z - x * w)) * hz;
  out[2] = Math.abs(2 * (x * z - y * w)) * hx + Math.abs(2 * (y * z + x * w)) * hy + Math.abs(1 - 2 * (x * x + y * y)) * hz;
  return out;
}

/** A map of the city in square cells: how high the tallest thing in each cell is, and how many metres of open water there are around its middle. */
class Plan {
  constructor(kit, track) {
    const cell = (this.cell = 3),
      n = (this.n = Math.ceil((2 * EDGE) / cell)),
      top = (this.top = new Float32Array(n * n)),
      room = (this.room = new Float32Array(n * n).fill(REACH)),
      e = vec();
    this.search = { cost: new Float64Array(n * n), came: new Int32Array(n * n), shut: new Uint8Array(n * n), heap: [], key: [] };
    for (const { p, q, k, m, lod } of kit.inst) {
      if (lod === 2 || m === MAT.water || Math.max(k[0], k[1], k[2]) < 0.5) continue;
      let [hx, ey, hz] = bounds(q, k[0] / 2, k[1] / 2, k[2] / 2, e);
      const ex = hx,
        ez = hz,
        high = p[1] + ey,
        grow = p[1] - ey < 3.5 && high > 0.2 ? REACH : cell / 2;
      let c = 1,
        s = 0;
      if (q[0] * q[0] + q[2] * q[2] < 5e-4) {
        c = 1 - 2 * q[1] * q[1];
        s = 2 * q[1] * q[3];
        hx = k[0] / 2;
        hz = k[2] / 2;
      } // upright things exactly, leaning ones by their bounding box
      const i0 = this.i(p[0] - ex - grow),
        i1 = this.i(p[0] + ex + grow),
        j0 = this.i(p[2] - ez - grow),
        j1 = this.i(p[2] + ez + grow);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const o = j * n + i,
            x = this.mid(i) - p[0],
            z = this.mid(j) - p[2],
            dx = Math.abs(x * c - z * s) - hx,
            dz = Math.abs(x * s + z * c) - hz;
          if (dx < cell / 2 && dz < cell / 2 && high > top[o]) top[o] = high;
          if (grow === REACH) {
            const d = dx > 0 && dz > 0 ? len2(dx, dz) : Math.max(dx, dz);
            if (d < room[o]) room[o] = d;
          }
        }
    }
    for (let i = 0; i < n; i++) room[i] = room[n * n - 1 - i] = room[i * n] = room[i * n + n - 1] = -1;
    this.near = this.spread(top);
    this.around = this.spread(this.near); // the tallest thing within one cell, and within two
    this.rail = new Uint8Array(n * n); // 1 within 9 m of the track
    for (let k = 0; k < track.n; k += 8) {
      const x = track.table[k * 4],
        z = track.table[k * 4 + 1];
      for (let j = this.i(z - 9); j <= this.i(z + 9); j++)
        for (let i = this.i(x - 9); i <= this.i(x + 9); i++) if ((this.mid(i) - x) ** 2 + (this.mid(j) - z) ** 2 < 81) this.rail[j * n + i] = 1;
    }
  }
  i(x) {
    return clamp(Math.floor((x + EDGE) / this.cell), 0, this.n - 1);
  }
  mid(i) {
    return (i + 0.5) * this.cell - EDGE;
  }
  index(x, z) {
    return this.i(z) * this.n + this.i(x);
  }
  /** Every cell becomes the highest of itself and its neighbours. */
  spread(a) {
    const { n } = this,
      wide = new Float32Array(n * n),
      out = new Float32Array(n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const o = j * n + i;
        wide[o] = Math.max(a[o], i ? a[o - 1] : 0, i < n - 1 ? a[o + 1] : 0);
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const o = j * n + i;
        out[o] = Math.max(wide[o], j ? wide[o - n] : 0, j < n - 1 ? wide[o + n] : 0);
      }
    return out;
  }
  /** Height of the tallest thing within about 4 m. */
  height(x, z) {
    return this.near[this.index(x, z)];
  }
  /** Metres from here to the next wall in the water, negative inside of it, never more than REACH. */
  bank(x, z) {
    const { n, room, cell } = this,
      u = clamp((x + EDGE) / cell - 0.5, 0, n - 1.001),
      v = clamp((z + EDGE) / cell - 0.5, 0, n - 1.001),
      i = Math.floor(u),
      j = Math.floor(v),
      o = j * n + i;
    return lerp(lerp(room[o], room[o + 1], u - i), lerp(room[o + n], room[o + n + 1], u - i), v - j);
  }
  /** Marks the largest stretch of water that is all connected and at least `need` metres wide on both sides of its middle. */
  sea(need) {
    const { n, room } = this,
      mark = new Int32Array(n * n),
      stack = [];
    let id = 0,
      best = 0,
      size = 0;
    for (let s = 0; s < n * n; s++)
      if (!mark[s] && room[s] >= need) {
        let count = 0;
        mark[s] = ++id;
        stack.push(s);
        while (stack.length) {
          const o = stack.pop();
          count++;
          for (const q of [o - 1, o + 1, o - n, o + n])
            if (!mark[q] && room[q] >= need) {
              mark[q] = id;
              stack.push(q);
            }
        }
        if (count > size) {
          size = count;
          best = id;
        }
      }
    return mark.map((m) => (m && m === best ? 1 : 0));
  }
  /**
   * A cheap way from one place to another (A*). price(cell): cost of a metre there, Infinity where there is no way. eager: what a metre is likely to
   * cost; the higher, the sooner it is happy with what it has found. Returns [x, z] points, or null.
   */
  route(ax, az, bx, bz, price, eager) {
    const { n, cell } = this,
      from = this.index(ax, az),
      to = this.index(bx, bz),
      ti = to % n,
      tj = (to / n) | 0,
      { cost, came, shut, heap, key } = this.search;
    cost.fill(Infinity);
    came.fill(-1);
    shut.fill(0);
    heap.length = key.length = 0;
    cost[from] = 0;
    heap.push(from);
    key.push(0);
    while (heap.length) {
      const o = heap[0],
        last = heap.pop(),
        lk = key.pop(),
        m = heap.length,
        i = o % n,
        j = (o / n) | 0;
      if (o === to) break;
      if (m) {
        let c = 0;
        for (;;) {
          let q = 2 * c + 1;
          if (q >= m) break;
          if (q + 1 < m && key[q + 1] < key[q]) q++;
          if (key[q] >= lk) break;
          heap[c] = heap[q];
          key[c] = key[q];
          c = q;
        }
        heap[c] = last;
        key[c] = lk;
      }
      if (shut[o]) continue;
      shut[o] = 1; // every cell once: good enough, and never slow
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const I = i + di,
            J = j + dj;
          if ((!di && !dj) || I < 0 || J < 0 || I >= n || J >= n) continue;
          const q = J * n + I;
          if (shut[q]) continue;
          const c = cost[o] + price(q) * cell * (di && dj ? Math.SQRT2 : 1);
          if (!(c < cost[q])) continue;
          const dx = Math.abs(I - ti),
            dz = Math.abs(J - tj),
            f = c + eager * cell * (Math.max(dx, dz) + 0.414 * Math.min(dx, dz));
          cost[q] = c;
          came[q] = o;
          let h = heap.length;
          heap.push(q);
          key.push(f);
          while (h) {
            const u = (h - 1) >> 1;
            if (key[u] <= f) break;
            heap[h] = heap[u];
            key[h] = key[u];
            h = u;
          }
          heap[h] = q;
          key[h] = f;
        }
    }
    if (came[to] < 0) return null;
    const way = [];
    for (let o = to; o >= 0; o = came[o]) way.push([this.mid(o % n), this.mid((o / n) | 0)]);
    return way.reverse();
  }
}

/** Finds clear patches of roof. Colliders know about everything one can bump into. */
class Roofs {
  constructor(kit) {
    this.list = kit.roofs.filter(
      (r) => r.top > 38 && r.top < 88 && Math.abs(r.x) < EDGE - 14 && Math.abs(r.z) < EDGE - 14 && Math.min(r.w, r.d) > 11,
    );
    this.cells = new Map();
    const e = vec();
    for (const { k, p, q, h, r, hh } of kit.colliders) {
      const [hx, hy, hz] = k === 'box' ? h : [r, hh, r];
      if (Math.max(hx, hz) > 9) continue; // whole buildings
      const [ex, ey, ez] = bounds(q, hx, hy, hz, e),
        box = [p[0] - ex, p[0] + ex, p[1] - ey, p[1] + ey, p[2] - ez, p[2] + ez];
      for (let i = Math.floor(box[0] / 8); i <= Math.floor(box[1] / 8); i++)
        for (let j = Math.floor(box[4] / 8); j <= Math.floor(box[5] / 8); j++) {
          const key = i * 4096 + j,
            l = this.cells.get(key);
          if (l) l.push(box);
          else this.cells.set(key, [box]);
        }
    }
  }
  /** Is there nothing within r metres, up to 4 m high? */
  free(x, y, z, r) {
    for (let i = Math.floor((x - r) / 8); i <= Math.floor((x + r) / 8); i++)
      for (let j = Math.floor((z - r) / 8); j <= Math.floor((z + r) / 8); j++) {
        for (const b of this.cells.get(i * 4096 + j) ?? [])
          if (b[0] < x + r && b[1] > x - r && b[4] < z + r && b[5] > z - r && b[3] > y + 0.05 && b[2] < y + 4) return false;
      }
    return true;
  }
  /** A place on this roof, near its edge: parcels are handed over at the side, not in the middle. null when the roof is full. */
  spot(roof, rand, r = 1.1) {
    const c = Math.cos(roof.yaw),
      s = Math.sin(roof.yaw);
    for (let tries = 0; tries < 24; tries++) {
      const side = rand.chance(0.5),
        u = rand.range(-0.42, 0.42),
        v = rand.sign() * 0.5,
        lx = (side ? v : u) * (roof.w - 5),
        lz = (side ? u : v) * (roof.d - 5),
        x = roof.x + c * lx + s * lz,
        z = roof.z - s * lx + c * lz;
      if (this.free(x, roof.top, z, r)) return { x, y: roof.top, z, yaw: roof.yaw + (side ? Math.PI / 2 : 0) };
    }
    return null;
  }
}

// ---- lines ------------------------------------------------------------------------------------------------------------------------

/** Cuts the corners off a line of [x, z] points, a few times over. closed: the last point joins the first. */
function round(line, times, closed) {
  for (; times > 0; times--) {
    const out = closed ? [] : [line[0]],
      n = line.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = line[i],
        b = line[(i + 1) % n];
      out.push([lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)], [lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)]);
    }
    if (!closed) out.push(line[n - 1]);
    line = out;
  }
  return line;
}

/** Points of a line at equal steps of about ds metres, from the first point to the last, or back to the first for a closed one. */
function even(line, ds, closed) {
  const pts = closed ? [...line, line[0]] : line,
    at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + len2(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = at.at(-1),
    n = Math.max(1, Math.round(L / ds)),
    out = [];
  for (let k = 0, i = 0; k < (closed ? n : n + 1); k++) {
    const s = (k * L) / n;
    while (i < pts.length - 2 && at[i + 1] < s) i++;
    const u = clamp((s - at[i]) / Math.max(1e-6, at[i + 1] - at[i]));
    out.push([lerp(pts[i][0], pts[i + 1][0], u), lerp(pts[i][1], pts[i + 1][1], u)]);
  }
  return out;
}

// ---- boats --------------------------------------------------------------------------------------------------------------------------

/** Boat lines: each circles a point (x, z) at about r metres. */
const LINES = [
  { x: 0, z: 0, r: 150 },
  { x: 0, z: 205, r: 62 },
  { x: 140, z: -178, r: 62 },
  { x: 205, z: 75, r: 66 },
  { x: -200, z: 75, r: 66 },
  { x: -140, z: -178, r: 62 },
  { x: 0, z: 5, r: 76 },
];
const TAXIS = 10;

/**
 * A closed way for boats around (x, z), or null where the water is too narrow for this kind. It is found on the map first, then pulled tight like a
 * rubber band while the walls push back, and in the end the whole hull has to fit through every bend.
 */
function waterway(plan, { x, z, r }, kind) {
  const [long, beam] = HULLS[kind],
    { room, cell, n } = plan,
    need = beam + 0.7,
    wide = kind === 'taxi' ? 3 : 1.4; // taxis leave room for oncoming ones
  const sea = ((plan.seas ??= {})[kind] ??= plan.sea(need)),
    price = (o) => (sea[o] ? 1 + 9 / (room[o] - need + 1) : Infinity),
    hubs = [],
    way = [];
  for (let k = 0; k < 6; k++) {
    // the widest water near six points of a circle
    const cx = x + Math.cos((k * TAU) / 6 + 0.4) * r,
      cz = z + Math.sin((k * TAU) / 6 + 0.4) * r;
    let best = -1,
      score = 0;
    for (let dz = -24; dz <= 24; dz += cell)
      for (let dx = -24; dx <= 24; dx += cell) {
        const o = plan.index(cx + dx, cz + dz),
          s = Math.min(room[o], need * 3) - (Math.abs(dx) + Math.abs(dz)) * 0.05;
        if (sea[o] && s > score) {
          best = o;
          score = s;
        }
      }
    if (best >= 0) hubs.push([plan.mid(best % n), plan.mid((best / n) | 0)]);
  }
  if (hubs.length < 4) return null;
  for (let i = 0; i < hubs.length; i++) {
    const leg = plan.route(...hubs[i], ...hubs[(i + 1) % hubs.length], price, 2.2);
    if (!leg) return null;
    way.push(...leg.slice(0, -1));
  }
  // hubs lie wherever there was room, so the way may run up a side street and back: cut every detour that returns to where it left
  const back = (cell * 1.6) ** 2;
  for (let i = 0; i < way.length; i++)
    for (let j = Math.min(way.length - 1, i + 80); j > i + 2; j--)
      if ((way[i][0] - way[j][0]) ** 2 + (way[i][1] - way[j][1]) ** 2 < back) {
        way.splice(i + 1, j - i);
        break;
      }
  if (way.length < 40) return null;
  const line = settle(plan, keepRight(settle(plan, even(round(way, 1, true), 3, true), need, wide, 30), plan, need, wide), need, 0, 12),
    N = line.length;
  for (let i = 0; i < N; i++) {
    const p = line[i],
      a = line[(i + N - 1) % N],
      b = line[(i + 1) % N],
      l = len2(b[0] - a[0], b[1] - a[1]) || 1,
      ux = (b[0] - a[0]) / l,
      uz = (b[1] - a[1]) / l;
    for (const f of [-0.5, 0, 0.5])
      for (const w of [-beam, beam]) if (plan.bank(p[0] + ux * long * f + uz * w, p[1] + uz * long * f - ux * w) < 0.1) return null;
  }
  return line;
}

/** Pulls a closed line straight while the walls push it back to `need` metres, and, less firmly, `wide` metres further out. */
function settle(plan, line, need, wide, passes) {
  const n = line.length;
  for (let pass = 0; pass < passes; pass++)
    for (let i = 0; i < n; i++) {
      const p = line[i],
        a = line[(i + n - 1) % n],
        b = line[(i + 1) % n];
      let x = p[0] + ((a[0] + b[0]) / 2 - p[0]) * 0.6,
        z = p[1] + ((a[1] + b[1]) / 2 - p[1]) * 0.6;
      const c = plan.bank(x, z);
      if (c < need + wide) {
        const gx = plan.bank(x + 1, z) - plan.bank(x - 1, z),
          gz = plan.bank(x, z + 1) - plan.bank(x, z - 1),
          l = Math.max(0.5, len2(gx, gz)),
          push = (c < need ? need - c + 0.1 : Math.min(0.3, (need + wide - c) * 0.15)) / l;
        x += gx * push;
        z += gz * push;
      }
      p[0] = x;
      p[1] = z;
    }
  return line;
}

/** Moves a closed line to the right of its direction, as far as the banks allow, so that oncoming boats can pass. */
function keepRight(line, plan, need, keep) {
  const n = line.length;
  return line.map(([x, z], i) => {
    const a = line[(i + n - 2) % n],
      b = line[(i + 2) % n],
      l = len2(b[0] - a[0], b[1] - a[1]) || 1,
      nx = -(b[1] - a[1]) / l,
      nz = (b[0] - a[0]) / l;
    let d = keep;
    while (d > 0 && plan.bank(x + nx * d, z + nz * d) < need) d -= 0.4;
    return [x + nx * Math.max(0, d), z + nz * Math.max(0, d)];
  });
}

/** One lap along a closed line of points, slower in the bends. */
function cruise(line) {
  const n = line.length,
    ds = new Float64Array(n),
    limit = new Float64Array(n),
    m = 480,
    data = new Float32Array(m * 2);
  for (let i = 0; i < n; i++) {
    const a = line[(i + n - 1) % n],
      p = line[i],
      b = line[(i + 1) % n],
      ux = p[0] - a[0],
      uz = p[1] - a[1],
      vx = b[0] - p[0],
      vz = b[1] - p[1],
      l = len2(vx, vz);
    ds[i] = l;
    limit[i] = clamp(Math.sqrt((0.5 * l) / Math.max(1e-3, Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)))), 4, 9);
  }
  const at = drive(ds, limit, () => 0.7).steps(m);
  for (let k = 0; k < m; k++) {
    const i = Math.floor(at[k]),
      u = at[k] - i,
      a = line[i % n],
      b = line[(i + 1) % n];
    data[k * 2] = lerp(a[0], b[0], u);
    data[k * 2 + 1] = lerp(a[1], b[1], u);
  }
  return new Loop(LAP, 2, data);
}

// ---- drones --------------------------------------------------------------------------------------------------------------------------

const SAMPLES = 600,
  FIELDS = 6; // a drone's lap: x, y, z, heading x, heading z, docked, every 0.4 s
const UNDER_TRACK = 85,
  OVER_TRACK = 103,
  CEILING = 138; // the band between the first two belongs to the trains

/**
 * Plans a flight through a ring of places: { x, y, z, kind: 'dock' | 'hover' | 'via', wait }. A drone lands on a dock, stands still in the air at a
 * hover point and flies through a via. Returns the Loop and when each rest begins, or null when the tour does not fit into a lap.
 */
function flight(plan, nodes, speed, height) {
  const step = 2.5,
    x = [],
    z = [],
    y = [],
    floor = [],
    rests = [],
    n = nodes.length;
  const legs = nodes.map((a, i) => {
    const b = nodes[(i + 1) % n],
      far = len2(b.x - a.x, b.z - a.z);
    let need = height - 7;
    for (let s = 0; s <= far; s += 3) need = Math.max(need, plan.height(lerp(a.x, b.x, s / far), lerp(a.z, b.z, s / far)));
    return { a, b, far, H: need + 7 };
  });
  const high = legs.some((l) => l.H > UNDER_TRACK); // all of it below the trains, or all of it above
  for (const { a, b, far, H: over } of legs) {
    // straight over the roofs if that is not too high, otherwise around whatever is in the way
    let H = high ? Math.max(OVER_TRACK, over) : over,
      way = [
        [a.x, a.z],
        [b.x, b.z],
      ];
    if (H > CEILING) {
      H = Math.max(OVER_TRACK + 5, height);
      const found = plan.route(a.x, a.z, b.x, b.z, (o) => (plan.near[o] > H - 6 ? Infinity : plan.around[o] > H - 6 ? 5 : 1), 1.1);
      if (!found) return null;
      way = round([way[0], ...found.slice(1, -1), way[1]], 2, false);
    }
    const pts = even(way, step, false),
      run = Math.min(46, far * 0.45);
    if (a.kind !== 'via') rests.push({ at: x.length, node: a });
    // climb out, cruise, sink; never lower than 3 m above what is below, and whoever flies high is high before it crosses the track
    for (let k = 0; k < pts.length - 1; k++) {
      const h = plan.height(...pts[k]),
        d = k * step,
        e = (pts.length - 1 - k) * step,
        up = a.kind === 'via' ? H : lerp(a.y + 5, H, smoothstep(0, run, d)),
        down = b.kind === 'via' ? H : lerp(b.y + 5, H, smoothstep(0, run, e));
      x.push(pts[k][0]);
      z.push(pts[k][1]);
      floor.push(high && plan.rail[plan.index(...pts[k])] ? OVER_TRACK : h > H - 6 ? 0 : h + 3);
      y.push(Math.max(floor.at(-1) + 1, Math.min(up, down)));
    }
  }
  const m = x.length,
    steep = 1.2 * step;
  for (let lap = 0; lap < 2; lap++) {
    for (let k = 0; k < m; k++) y[k] = Math.max(y[k], y[(k + m - 1) % m] - steep);
    for (let k = m - 1; k >= 0; k--) y[k] = Math.max(y[k], y[(k + 1) % m] - steep);
  }
  for (let pass = 0; pass < 6; pass++) for (let k = 0; k < m; k++) y[k] = Math.max((y[(k + m - 1) % m] + 2 * y[k] + y[(k + 1) % m]) / 4, floor[k]);
  // one line in space with a speed limit at every point: straight down to each resting place, and up again
  const line = [],
    halts = [];
  for (let k = 0; k < m; k++) {
    const rest = rests.find((r) => r.at === k);
    let calmly = speed;
    for (const { at } of rests) {
      const d = Math.min((k - at + m) % m, (at - k + m) % m) * step;
      calmly = Math.min(calmly, 2 + 0.5 * d);
    }
    if (!rest) {
      line.push([x[k], y[k], z[k], calmly]);
      continue;
    }
    const { node } = rest,
      drop = Math.max(1, Math.round(y[k] - node.y));
    for (let j = 0; j < drop; j++) line.push([x[k], lerp(y[k], node.y, j / drop), z[k], Math.min(2.4, 0.5 + 0.45 * (drop - j))]);
    halts.push([line.length, node.wait, node.kind === 'dock']);
    for (let j = 0; j < drop; j++) line.push([x[k], lerp(node.y, y[k], j / drop), z[k], Math.min(2.8, 0.8 + 0.5 * j)]);
  }
  const N = line.length,
    ds = new Float64Array(N),
    limit = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = line[(i + N - 1) % N],
      p = line[i],
      b = line[(i + 1) % N],
      ux = p[0] - a[0],
      uy = p[1] - a[1],
      uz = p[2] - a[2],
      vx = b[0] - p[0],
      vy = b[1] - p[1],
      vz = b[2] - p[2],
      lu = Math.max(1e-3, len3(ux, uy, uz)),
      lv = Math.max(1e-3, len3(vx, vy, vz));
    const bend = Math.acos(clamp((ux * vx + uy * vy + uz * vz) / (lu * lv), -1, 1));
    ds[i] = lv;
    limit[i] = Math.min(p[3], Math.max(0.9, Math.sqrt((2.6 * Math.min(lu, lv)) / Math.max(1e-3, bend))));
  }
  // the rests take up the slack, so that a tour lasts exactly one lap; a flight without rests is stretched a little instead
  let run = drive(ds, limit, () => 2.4, halts);
  const spare = LAP - run.T,
    rest = halts.reduce((s, h) => s + h[1], 0);
  if (halts.length) {
    if (spare < -rest * 0.5) return null;
    run = drive(
      ds,
      limit,
      () => 2.4,
      halts.map(([i, s]) => [i, s * (1 + spare / rest)]),
    );
  }
  const at = run.steps(SAMPLES),
    data = new Float32Array(SAMPLES * FIELDS),
    dir = new Float64Array(SAMPLES),
    fast = new Uint8Array(SAMPLES),
    docks = halts.filter((h) => h[2]).map((h) => h[0]);
  for (let k = 0; k < SAMPLES; k++) {
    const i = Math.floor(at[k]),
      u = at[k] - i,
      a = line[i % N],
      b = line[(i + 1) % N];
    for (let c = 0; c < 3; c++) data[k * FIELDS + c] = lerp(a[c], b[c], u);
    data[k * FIELDS + 5] = docks.some((d) => Math.abs(at[k] - d) < 0.02) ? 1 : 0;
  }
  // it looks where it goes; standing still it keeps its heading, and turns to the new one just before it leaves
  for (let k = 0; k < SAMPLES; k++) {
    const a = ((k + 1) % SAMPLES) * FIELDS,
      b = ((k + SAMPLES - 1) % SAMPLES) * FIELDS,
      dx = data[a] - data[b],
      dz = data[a + 2] - data[b + 2];
    dir[k] = Math.atan2(dx, dz);
    fast[k] = len2(dx, dz) > (2.8 * LAP) / SAMPLES ? 1 : 0;
  }
  const start = Math.max(0, fast.indexOf(1));
  for (let j = 0, last = dir[start]; j < SAMPLES; j++) {
    const k = (start + j) % SAMPLES;
    let a = dir[k];
    if (fast[k]) last = a;
    else {
      let f = 1;
      while (f < 9 && !fast[(k + f) % SAMPLES]) f++;
      const next = dir[(k + f) % SAMPLES],
        d = Math.atan2(Math.sin(next - last), Math.cos(next - last));
      a = f < 9 ? last + d * smoothstep(9, 0, f) : last;
    }
    data[k * FIELDS + 3] = Math.sin(a);
    data[k * FIELDS + 4] = Math.cos(a);
  }
  return { loop: new Loop(LAP, FIELDS, data), rests: halts.map(([i]) => run.at[i]) };
}

/** The point 2.6 m inside a roof's edge in direction (dx, dz) from its middle. */
function edge(r, dx, dz) {
  const c = Math.cos(r.yaw),
    s = Math.sin(r.yaw),
    lx = Math.abs(c * dx - s * dz),
    lz = Math.abs(s * dx + c * dz),
    k = Math.min((r.w / 2 - 2.6) / Math.max(lx, 1e-3), (r.d / 2 - 2.6) / Math.max(lz, 1e-3));
  return [r.x + dx * k, r.z + dz * k];
}

/** There and back again, as often as fits into a lap, with a pause at each end long enough to be caught. */
function shuttle(a, b, gap) {
  const cross = gap / 7 + 3,
    T = LAP / Math.max(1, Math.floor(LAP / (2 * (cross + 5)))) / 2,
    data = new Float32Array(SAMPLES * FIELDS),
    yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
  for (let k = 0; k < SAMPLES; k++) {
    const t = ((k * LAP) / SAMPLES) % (2 * T),
      back = t > T,
      x = clamp(((back ? t - T : t) - (T - cross) / 2) / cross),
      e = x * x * x * (x * (6 * x - 15) + 10),
      u = back ? 1 - e : e; // starts and ends without a jolt
    data.set(
      [lerp(a[0], b[0], u), lerp(a[1], b[1], u) + 2.2 * Math.sin(Math.PI * u), lerp(a[2], b[2], u), Math.sin(yaw), Math.cos(yaw), 0],
      k * FIELDS,
    );
  }
  return new Loop(LAP, FIELDS, data);
}

// ---- keeping apart -------------------------------------------------------------------------------------------------------------------------

const SLOTS = 960; // a lap in quarter seconds

/**
 * Gives every loop a starting time so that they keep their distance for the whole lap. gap(a, i, b, j): metres of free space between a at its i-th
 * sample and b at its j-th; speed: how fast two of them can close in on each other. A phase that is already set is only the first guess.
 */
function schedule(items, gap, speed, rand, tries) {
  const done = [],
    o = new Float64Array(18),
    step = (speed * LAP) / SLOTS;
  for (const it of items) {
    const w = it.loop.width,
      z = w === 2 ? 1 : 2,
      path = new Float32Array(SLOTS * 5),
      me = { kind: it.kind, path, shift: 0 };
    let best = -Infinity;
    for (let k = 0; k < SLOTS; k++) {
      it.loop.at((k * LAP) / SLOTS, o);
      const v = len2(o[w], o[w + z]) || 1;
      path.set([o[0], z === 2 ? o[1] : 0, o[z], o[w] / v, o[w + z] / v], k * 5);
    }
    const first = Math.floor(((it.phase ?? rand() * LAP) / LAP) * SLOTS);
    for (let t = 0; t < tries && best < 0; t++) {
      const shift = (first + Math.round(t * SLOTS * 0.618)) % SLOTS;
      let worst = 50;
      for (const other of done)
        for (let k = 0; k < SLOTS && worst > best;) {
          // far apart now means far apart for a while
          const free = gap(me, ((k + shift) % SLOTS) * 5, other, ((k + other.shift) % SLOTS) * 5);
          if (free < worst) worst = free;
          k += Math.max(1, Math.floor(free / step));
        }
      if (worst > best) {
        best = worst;
        me.shift = shift;
      }
    }
    it.phase = (me.shift * LAP) / SLOTS;
    done.push(me);
  }
}

/** Hulls are long and narrow: passing close by is fine, following close behind is not. */
function boatGap(a, i, b, j) {
  const p = a.path,
    q = b.path,
    dx = q[j] - p[i],
    dz = q[j + 2] - p[i + 2],
    ux = p[i + 3],
    uz = p[i + 4],
    c = Math.abs(ux * q[j + 3] + uz * q[j + 4]),
    s = Math.sqrt(Math.max(0, 1 - c * c)),
    [la, ba] = HULLS[a.kind],
    [lb, bb] = HULLS[b.kind];
  return Math.max(Math.abs(dx * ux + dz * uz) - (la + c * lb) / 2 - s * bb - 3, Math.abs(dx * uz - dz * ux) - ba - (s * lb) / 2 - c * bb - 0.5);
}
const droneGap = (a, i, b, j) => {
  const p = a.path,
    q = b.path;
  return len3(p[i] - q[j], p[i + 1] - q[j + 1], p[i + 2] - q[j + 2]) - (a.kind === 'lifter' || b.kind === 'lifter' ? 6.5 : 3.2);
};

// ---- traffic ---------------------------------------------------------------------------------------------------------------------------------

const O = new Float64Array(18),
  P = [0, 0, 0, 0],
  Q = [0, 0, 0, 0]; // scratch

export class Traffic {
  /** kit: the finished city. Moving anchors are added to kit.anchors here, so build this before the player. */
  constructor(kit, bus = null) {
    this.bus = bus;
    this.t = 0;
    this.track = new Track(ringPath());
    this.times = trainTimes(this.track);
    this.lapTime = this.times.period;
    const rand = rng('traffic'),
      plan = new Plan(kit, this.track),
      roofs = new Roofs(kit);
    this.cradles = [];
    this._boats = this._launch(plan, rand);
    this._drones = [...this._lifters(plan, roofs, rand), ...this._couriers(plan, roofs, rand), ...this._lanes(plan, rand)];
    schedule(this._drones, droneGap, 28, rand, 12);
    Object.assign(this, this.pose());
    this.anchors = [];
    this.movers = [];
    this._heard = [false, false];
    for (const train of this.trains)
      for (const car of train.cars) {
        for (const at of GRIPS) this.anchors.push({ p: vec(), kind: 'train', moving: true, v: vec(), car, at });
        this.movers.push({ p: vec(), q: car.q, h: [TRAIN.width / 2 - 0.35, TRAIN.roof / 2, TRAIN.pitch / 2 - 0.05], v: car.v, spin: 0, car });
      }
    for (const drone of this.drones) if (drone.kind === 'lifter') this.anchors.push({ p: vec(), kind: 'drone', moving: true, v: drone.v, drone });
    kit.anchors.push(...this.anchors);
    this.step(0);
  }

  // ---- asking for a moment --------------------------------------------------------------------------------------------------------

  /** A set of vehicles to be filled in by at(). The game has one (trains, drones, boats), and whoever draws the moments in between has another. */
  pose() {
    return {
      trains: [0, 1].map((id) => ({
        id,
        p: vec(),
        dir: vec(),
        s: 0,
        speed: 0,
        doors: 0,
        cars: Array.from({ length: TRAIN.cars }, (_, n) => ({ n, p: vec(), q: [0, 0, 0, 1], v: vec(), dir: vec(), spin: 0 })),
      })),
      drones: this._drones.map(({ kind, lamp, seed, parcel }, id) => ({
        id,
        kind,
        lamp,
        seed,
        p: vec(),
        q: [0, 0, 0, 1],
        v: vec(),
        dir: vec(),
        speed: 0,
        docked: 0,
        beam: [0, -1, 0],
        cargo: { on: parcel, p: vec(), yaw: 0, rope: 0 },
      })),
      boats: this._boats.map(({ kind, seed }, id) => ({ id, kind, seed, p: vec(), v: vec(), dir: vec(), yaw: 0, speed: 0, turn: 0 })),
    };
  }

  /** Puts every vehicle of `set` where it is at time t (seconds). */
  at(t, set) {
    for (const train of set.trains) this._train(t, train);
    for (const drone of set.drones) this._drone(t, drone);
    for (const boat of set.boats) this._boat(t, boat);
    return set;
  }

  /** Moves the game's own set to time t, with everything the player can hold on to. player: {x, y, z}, only needed for the 'train' event. */
  step(t, player = null) {
    this.t = t;
    this.at(t, this);
    for (const { p, v, at, car, drone } of this.anchors) {
      if (car) {
        turn(car.q, at[0], at[1], at[2], p);
        v[0] = car.v[0] + car.spin * p[2];
        v[2] = car.v[2] - car.spin * p[0];
      } else turn(drone.q, 0, -RING_DROP, 0, p);
      const o = (car ?? drone).p;
      p[0] += o[0];
      p[1] += o[1];
      p[2] += o[2];
    }
    for (const m of this.movers) {
      const { p, q, spin } = m.car;
      turn(q, 0, TRAIN.roof / 2, 0, m.p);
      m.p[0] += p[0];
      m.p[1] += p[1];
      m.p[2] += p[2];
      m.spin = spin;
    }
    if (player)
      for (const train of this.trains) {
        const dist = this.distance(train, player),
          { id } = train;
        if (dist < 60 && !this._heard[id]) {
          this._heard[id] = true;
          this.bus?.emit('train', { id, dist });
        } else if (dist > 75) this._heard[id] = false;
      }
  }

  /** What can be heard from `at` ({x, y, z}): both trains, each at the car that is nearest, and the closest drone. Plain numbers, see audio/traffic.js. */
  sounds(at) {
    const far = (p) => len3(p[0] - at.x, p[1] - at.y, p[2] - at.z),
      first = (list) => list.reduce((a, b) => (far(b.p) < far(a.p) ? b : a)),
      flying = this.drones.filter((d) => d.docked < 0.5 && far(d.p) < 40);
    return {
      trains: this.trains.map((t) => {
        const car = first(t.cars);
        return { p: [...car.p], v: [...car.v], near: this.distance(t, at) };
      }),
      drone: flying.length ? (({ p, v }) => ({ p: [...p], v: [...v] }))(first(flying)) : null,
    };
  }

  /** Metres from a point to the side of a train. */
  distance(train, { x, y, z }) {
    let best = Infinity;
    for (const { p, dir } of train.cars) {
      const dx = x - p[0],
        dy = y - p[1] - TRAIN.roof / 2,
        dz = z - p[2],
        s = clamp(dx * dir[0] + dz * dir[2], -TRAIN.pitch / 2, TRAIN.pitch / 2);
      best = Math.min(best, len3(dx - dir[0] * s, dy, dz - dir[2] * s));
    }
    return Math.max(0, best - TRAIN.width / 2);
  }

  /** Where boat `id` was at time t, for its wake: out = [x, z]. */
  trail(id, t, out) {
    const { loop, phase } = this._boats[id];
    loop.at(t + phase, O);
    out[0] = O[0];
    out[1] = O[1];
    return out;
  }

  _train(t, train) {
    const T = this.lapTime,
      L = this.track.length,
      clock = t + (train.id * T) / 2;
    this.times.at(clock, O);
    const s = (train.s = fract(O[0] / L) * L),
      speed = (train.speed = O[1] < 1e-3 ? 0 : O[1]),
      rest = Math.abs(fract(clock / T + 0.5) - 0.5) * T; // seconds from the middle of the stop
    train.doors = smoothstep(TRAIN.stop / 2 - 0.3, TRAIN.stop / 2 - 1.2, rest);
    for (const car of train.cars) {
      const c = s + (2 - car.n) * TRAIN.pitch,
        { p, q, v, dir } = car,
        f = this.track.at(c + BOGIE, P),
        r = this.track.at(c - BOGIE, Q);
      let dx = f[0] - r[0],
        dz = f[1] - r[1];
      const l = len2(dx, dz);
      dx /= l;
      dz /= l;
      p[0] = (f[0] + r[0]) / 2;
      p[2] = (f[1] + r[1]) / 2;
      dir[0] = dx;
      dir[2] = dz;
      v[0] = (speed * (f[2] + r[2])) / 2;
      v[2] = (speed * (f[3] + r[3])) / 2;
      car.spin = (speed * (dz * (f[2] - r[2]) - dx * (f[3] - r[3]))) / l;
      // it leans into the bend, the more the faster it goes, easing in and out over the length of a car
      const a = this.track.at(c + 13, P),
        b = this.track.at(c - 13, Q),
        bend = Math.asin(clamp(a[2] * b[3] - a[3] * b[2], -1, 1)) / 26,
        lean = -clamp((bend * speed * speed) / 9.81, -1, 1) * 0.075;
      p[1] = this.track.y + Math.abs(lean) * 1.5; // and lifts a little, or its lower edge would touch the rail
      const yaw = Math.atan2(dx, dz) / 2,
        sy = Math.sin(yaw),
        cy = Math.cos(yaw),
        sr = Math.sin(lean / 2),
        cr = Math.cos(lean / 2);
      q[0] = sy * sr;
      q[1] = sy * cr;
      q[2] = cy * sr;
      q[3] = cy * cr;
    }
    const mid = train.cars[2];
    for (let i = 0; i < 3; i++) {
      train.p[i] = mid.p[i];
      train.dir[i] = mid.dir[i];
    }
  }

  _drone(t, drone) {
    const { loop, phase, sway, errand } = this._drones[drone.id],
      o = loop.at(t + phase, O),
      { p, q, v, dir, beam, cargo } = drone,
      docked = clamp(o[5]),
      fly = 1 - docked,
      w = sway * fly,
      k = t + drone.seed * 90;
    // small corrections all the time: nothing holds perfectly still in wind and rain
    const s1 = Math.sin(k * 1.31),
      s2 = Math.sin(k * 1.77 + 1),
      s3 = Math.sin(k * 1.13 + 2);
    p[0] = o[0] + w * s1;
    p[1] = o[1] + w * 0.7 * s2;
    p[2] = o[2] + w * s3;
    v[0] = o[6];
    v[1] = o[7];
    v[2] = o[8];
    drone.speed = len3(o[6], o[7], o[8]);
    drone.docked = docked;
    // rotors only push along their axis: leaning is the only way to speed up, to brake, to turn and to hold against the air
    let ux = o[12] + 0.19 * o[6],
      uz = o[14] + 0.19 * o[8];
    const most = fly * Math.min(1, 5.4 / (len2(ux, uz) + 1e-6));
    ux = ux * most + w * 5 * s2;
    uz = uz * most + w * 5 * s1;
    const uy = 9.81 + clamp(o[13], -3, 3),
      l = len3(ux, uy, uz),
      hl = len2(o[3], o[4]) || 1,
      hx = (dir[0] = o[3] / hl),
      hz = (dir[2] = o[4] / hl);
    basis(q, hx, hz, ux / l, uy / l, uz / l);
    if (drone.lamp) {
      const a = 0.36 * Math.sin(k * 0.43),
        b = 0.3 + 0.2 * Math.sin(k * 0.31 + 2),
        n = 1 / len3(a, b, 1);
      beam[0] = (hx * b + hz * a) * n;
      beam[1] = -n;
      beam[2] = (hz * b - hx * a) * n;
    } // it looks for the right door
    if (cargo.on !== false) {
      turn(q, 0, -PARCEL_DROP, 0, cargo.p);
      cargo.p[0] += p[0];
      cargo.p[1] += p[1];
      cargo.p[2] += p[2];
      cargo.yaw = Math.atan2(hx, hz);
      cargo.rope = 0;
      if (errand) {
        // let down on a line at the goal, and left there until this drone picks up the next one at home
        const since = fract((t + phase - errand.from) / LAP) * LAP,
          down = smoothstep(0, errand.drop / 0.9, since),
          up = smoothstep(errand.drop / 0.9 + 0.8, errand.drop / 0.9 + 2.4, since);
        if (since < errand.away) {
          cargo.rope = errand.drop * down * (1 - up);
          cargo.p[1] = lerp(cargo.p[1], errand.p[1], down);
          if (down === 1) {
            cargo.p[0] = errand.p[0];
            cargo.p[2] = errand.p[2];
            cargo.yaw = errand.yaw;
          }
        }
      }
    }
  }

  _boat(t, boat) {
    const { loop, phase, seed } = this._boats[boat.id],
      o = loop.at(t + phase, O),
      { p, v, dir } = boat,
      speed = (boat.speed = len2(o[2], o[3]) || 1e-3);
    p[0] = o[0];
    p[1] = 0.05 * Math.sin(t * 0.9 + seed * 40);
    p[2] = o[1];
    v[0] = o[2];
    v[2] = o[3];
    dir[0] = o[2] / speed;
    dir[2] = o[3] / speed;
    boat.yaw = Math.atan2(dir[0], dir[2]);
    boat.turn = (o[3] * o[4] - o[2] * o[5]) / (speed * speed);
  }

  // ---- planning ---------------------------------------------------------------------------------------------------------------------

  _launch(plan, rand) {
    const out = [],
      add = (kind, way, phase) => out.push({ kind, loop: cruise(way), seed: rand(), phase: fract(phase) * LAP });
    const tries = (line) => [1, 0.86, 1.14].map((k) => ({ ...line, r: line.r * k }));
    // the big ones first: each takes the first line that is wide enough for it all the way round
    const open = LINES.flatMap(tries);
    for (const kind of ['ferry', 'barge', 'ferry'])
      while (open.length) {
        const way = waterway(plan, open.shift(), kind);
        if (way) {
          add(kind, way, rand());
          break;
        }
      }
    const lines = [];
    for (const line of LINES)
      for (const l of tries(line)) {
        const way = waterway(plan, l, 'taxi');
        if (way) {
          lines.push({ way, taxis: 0 });
          break;
        }
      }
    if (lines.length)
      for (let i = 0; i < TAXIS; i++) lines.reduce((a, b) => (b.way.length / (b.taxis + 1) > a.way.length / (a.taxis + 1) ? b : a)).taxis++; // the longer the line, the more of them
    for (const { way, taxis } of lines) for (let i = 0; i < taxis; i++) add('taxi', way, (i + rand() * 0.2) / taxis);
    schedule(out, boatGap, 14, rand, 60);
    return out;
  }

  /** Lifters go back and forth across the widest gaps between roofs of about the same height: a ride for whoever catches the ring below them. */
  _lifters(plan, { list }, rand) {
    const pairs = [],
      out = [];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i],
          b = list[j],
          dx = b.x - a.x,
          dz = b.z - a.z;
        if (Math.abs(dx) > 78 || Math.abs(dz) > 78 || Math.abs(a.top - b.top) > 13) continue;
        const d = len2(dx, dz);
        if (d < 28) continue;
        const p = edge(a, dx / d, dz / d),
          q = edge(b, -dx / d, -dz / d),
          gap = len2(q[0] - p[0], q[1] - p[1]);
        if (gap < 17 || gap > 58) continue;
        pairs.push({ p: [p[0], a.top + 8.6, p[1]], q: [q[0], b.top + 8.6, q[1]], gap, score: gap - Math.abs(a.top - b.top) + 8 * rand() });
      }
    pairs.sort((a, b) => b.score - a.score);
    for (const { p, q, gap } of pairs) {
      if (out.length >= 12) break;
      const x = (p[0] + q[0]) / 2,
        z = (p[2] + q[2]) / 2;
      if (out.some((l) => len2(l.x - x, l.z - z) < 62)) continue;
      let clear = true;
      for (let u = 0; u <= 1 && clear; u += 0.05) {
        const lx = lerp(p[0], q[0], u),
          y = lerp(p[1], q[1], u),
          lz = lerp(p[2], q[2], u);
        clear = plan.height(lx, lz) < y - 3.6 && (y < UNDER_TRACK || !plan.rail[plan.index(lx, lz)]);
      }
      if (clear) out.push({ kind: 'lifter', loop: shuttle(p, q, gap), seed: rand(), sway: 0.09, lamp: false, parcel: false, x, z });
    }
    return out;
  }

  /** Couriers: each has a cradle of its own, lets a parcel down on another roof, and comes home a different way. */
  _couriers(plan, roofs, rand) {
    const out = [],
      pool = [...roofs.list];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rand.int(0, i);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (const roof of pool) {
      if (out.length >= 26) break;
      if (this.cradles.some(({ p }) => len2(p[0] - roof.x, p[2] - roof.z) < 34)) continue;
      const home = roofs.spot(roof, rand);
      if (!home || plan.rail[plan.index(home.x, home.z)]) continue;
      const goals = pool.filter((r) => {
        const d = len2(r.x - home.x, r.z - home.z);
        return d > 55 && d < 210;
      });
      for (let tries = 0; tries < 4 && goals.length; tries++) {
        const goal = roofs.spot(rand.pick(goals), rand, 0.8);
        if (!goal || plan.rail[plan.index(goal.x, goal.z)]) continue;
        const a = rand() * TAU,
          r = rand.range(40, 90),
          far = EDGE - 20,
          via = {
            x: clamp((home.x + goal.x) / 2 + Math.cos(a) * r, -far, far),
            z: clamp((home.z + goal.z) / 2 + Math.sin(a) * r, -far, far),
            kind: 'via',
          };
        if (plan.around[plan.index(via.x, via.z)] > CEILING - 8) continue;
        const above = rand.range(2.8, 4.4),
          tour = flight(
            plan,
            [{ ...home, y: home.y + 0.42, kind: 'dock', wait: 21 }, { ...goal, y: goal.y + above, kind: 'hover', wait: 8 }, via],
            rand.range(9, 13),
            rand.range(58, 76),
          );
        if (!tour) continue;
        const from = tour.rests[1] + 1.2,
          look = tour.loop.at(from, O);
        this.cradles.push({ p: [home.x, home.y, home.z], yaw: home.yaw });
        out.push({
          kind: 'courier',
          loop: tour.loop,
          seed: rand(),
          sway: 0.05,
          lamp: rand.chance(0.35),
          parcel: true,
          errand: {
            from,
            away: LAP - from + 9,
            drop: above - PARCEL_DROP - 0.17,
            p: [goal.x, goal.y + 0.17, goal.z],
            yaw: Math.atan2(look[3], look[4]),
          },
        });
        break;
      }
    }
    return out;
  }

  /** Two lanes high above the city, where everything that has further to go strings itself out. */
  _lanes(plan, rand) {
    const out = [];
    for (const [r, height, count, turn] of [
      [88, 110, 8, 1],
      [186, 121, 9, -1],
    ]) {
      const hubs = Array.from({ length: 7 }, (_, k) => {
        const a = (turn * k * TAU) / 7 + 0.3,
          q = r * (1 + 0.16 * Math.sin(k * 2.4));
        return { x: Math.cos(a) * q, z: Math.sin(a) * q, kind: 'via' };
      }).filter((h) => plan.around[plan.index(h.x, h.z)] < height - 6);
      const tour = hubs.length > 3 && flight(plan, hubs, 13, height);
      if (!tour) continue;
      for (let i = 0, at = rand() * LAP; i < count; i++, at += rand.chance(0.35) ? rand.range(26, 44) : rand.range(3.5, 9))
        out.push({ kind: 'courier', loop: tour.loop, seed: rand(), sway: 0.05, lamp: false, parcel: rand.chance(0.7), phase: at });
    }
    return out;
  }
}

// ---- rotations without garbage ----------------------------------------------------------------------------------------------------------------

/** out = q * (a, b, c) */
function turn(q, a, b, c, out) {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3],
    tx = 2 * (y * c - z * b),
    ty = 2 * (z * a - x * c),
    tz = 2 * (x * b - y * a);
  out[0] = a + w * tx + y * tz - z * ty;
  out[1] = b + w * ty + z * tx - x * tz;
  out[2] = c + w * tz + x * ty - y * tx;
}

/** Quaternion whose +Y is exactly `up` and whose +Z looks towards the heading (hx, hz) as far as that allows. Both are unit vectors. */
function basis(q, hx, hz, ux, uy, uz) {
  let rx = uy * hz,
    ry = uz * hx - ux * hz,
    rz = -uy * hx;
  const l = len3(rx, ry, rz) || 1;
  rx /= l;
  ry /= l;
  rz /= l;
  const zx = ry * uz - rz * uy,
    zy = rz * ux - rx * uz,
    zz = rx * uy - ry * ux,
    t = rx + uy + zz;
  if (t > 0) {
    const s = 0.5 / Math.sqrt(t + 1);
    q[0] = (uz - zy) * s;
    q[1] = (zx - rz) * s;
    q[2] = (ry - ux) * s;
    q[3] = 0.25 / s;
  } else if (rx > uy && rx > zz) {
    const s = 2 * Math.sqrt(1 + rx - uy - zz);
    q[0] = 0.25 * s;
    q[1] = (ux + ry) / s;
    q[2] = (zx + rz) / s;
    q[3] = (uz - zy) / s;
  } else if (uy > zz) {
    const s = 2 * Math.sqrt(1 + uy - rx - zz);
    q[0] = (ux + ry) / s;
    q[1] = 0.25 * s;
    q[2] = (zy + uz) / s;
    q[3] = (zx - rz) / s;
  } else {
    const s = 2 * Math.sqrt(1 + zz - rx - uy);
    q[0] = (zx + rz) / s;
    q[1] = (zy + uz) / s;
    q[2] = 0.25 * s;
    q[3] = (ry - ux) / s;
  }
}
