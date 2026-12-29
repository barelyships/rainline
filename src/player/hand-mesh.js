// The runner's hands, sculpted in code. A hand is a signed distance field: bones with flesh around them, melted together where skin would be.
// Once at load the field is polygonised with surface nets, and every vertex learns which bones move it and where on the hand it sits.
// Pure JS. Everything here is a RIGHT hand; hands.js mirrors the left one.
//
// Rest pose, in metres: wrist joint at the origin, fingers towards -Z, back of the hand +Y, thumb towards -X.
// The rest pose is half relaxed, so no joint ever bends far from it and the mesh stays smooth in a fist and in a flat hand.

import { clamp, smoothstep, DEG, qRot, qEuler, qLook, vadd, vmul } from '../core/m.js';

const MM = 0.001;
/** Knuckle position (mm), fan angle towards the thumb, lengths of the three bones up to the finger tip, radius at knuckle, mid, joint, mid, joint, mid, tip. */
const FINGERS = [
  { at: [-26.5, 1.5, -88], fan: 7, len: [41, 24.5, 21.5], r: [10.6, 8.9, 9.2, 7.8, 8.0, 7.7, 6.0] },
  { at: [-7.2, 4, -91.5], fan: 1.2, len: [45, 28.5, 22.5], r: [10.9, 9.2, 9.5, 8.0, 8.2, 7.9, 6.2] },
  { at: [11.4, 2.2, -87], fan: -5.5, len: [42, 26.5, 22], r: [10.3, 8.7, 9.0, 7.6, 7.8, 7.5, 5.8] },
  { at: [27.6, -2.6, -77], fan: -14, len: [33, 20, 19.5], r: [9.4, 7.6, 7.8, 6.6, 6.7, 6.5, 5.1] },
];
const REST_CURL = [14, 20, 10]; // degrees of bend at the three joints of each finger
/** The thumb is a finger that starts at the wrist and faces sideways: direction of each bone and of its nail side. */
const THUMB = {
  at: [-17, -8, -21],
  len: [45, 32, 27],
  r: [13.5, 12.4, 11.0, 9.5, 10.3, 9.9, 7.2],
  dirs: [
    [-0.6, -0.3, -0.74],
    [-0.4, -0.21, -0.89],
    [-0.25, -0.13, -0.96],
  ],
  nail: [-0.66, 0.74, 0.12],
};
/** Flesh of the palm as tapered rods: from, to, radius at both ends, how softly it melts into the rest (all mm). */
const FLESH = [
  [[-10, 0, -20], [-25.8, 1.2, -84], 12, 11.4, 14],
  [[-3, 1.6, -19], [-7.1, 3.6, -88], 12, 11.8, 12],
  [[5, 1, -19], [11.2, 1.8, -83], 12, 11.2, 12],
  [[12, -1.5, -20], [27, -3, -73], 11.5, 10.4, 12], // metacarpals
  [[-13, -11, -24], [-33, -18, -52], 11, 12.5, 14],
  [[17, -9, -20], [24, -9.5, -54], 11, 11, 14],
  [[-24, -6, -78], [23, -9, -68], 9, 8.5, 12], // ball of the thumb, edge of the hand, pad under the fingers
  [[-20, 0, -44], [-31, 0, -62], 8.5, 8, 14],
  [[-20, -6, -60], [-39, -14, -66], 6.5, 4.6, 12], // muscle and web between thumb and first finger
];
const PALM_END = -0.113; // nothing of the palm reaches further than this

// ---- skeleton -------------------------------------------------------------------------------------------------------

export const BONES = 33;
/** Each finger owns six bones from THUMB_BONE + 6 * finger (0 = thumb): for every joint a helper that turns half as far, then the bone itself. */
export const BONE = { arm: 0, wrist: 1, palm: 2, thumb: 3 };
/** Rest frame of every joint: position, rotation (the bone points along local -Z, the nail side is +Y) and length. Thumb first, then index to little. */
export const chains = [
  chain(THUMB, (i) => qLook(vmul(THUMB.dirs[i], -1), THUMB.nail)),
  ...FINGERS.map((f) => chain(f, (i) => qEuler(f.fan * DEG, -REST_CURL.slice(0, i + 1).reduce((a, b) => a + b) * DEG))),
];
function chain(f, turn) {
  let p = vmul(f.at, MM);
  const joints = f.len.map((l, i) => {
    const j = { p, q: turn(i), len: l * MM };
    p = vadd(p, qRot(j.q, [0, 0, -j.len]));
    return j;
  });
  return { joints, r: f.r.map((r) => r * MM) };
}

// ---- the field ------------------------------------------------------------------------------------------------------
// Flat arrays and no allocation: this runs a hundred thousand times.

const melt = (a, b, k) => {
  const h = k - Math.abs(a - b);
  return h > 0 ? (a < b ? a : b) - (h * h) / (4 * k) : a < b ? a : b;
};
const SEG = 13,
  STEPS = 48;
const seg = new Float64Array(5 * 3 * SEG),
  thick = new Float64Array(5 * (STEPS + 1)),
  reach = new Float64Array(5),
  ball = new Float64Array(5 * 4);
const rods = new Float64Array([...FLESH.flatMap(([a, b, ra, rb, k]) => rod(vmul(a, MM), vmul(b, MM), ra * MM, rb * MM, k * MM)), ...webs()]);
chains.forEach(layOut);

function rod(a, b, ra, rb, k) {
  const d = b.map((v, i) => v - a[i]);
  return [...a, ...d, 1 / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), ra, rb - ra, k];
}
/** Skin between neighbouring fingers, just past the knuckles. */
function webs() {
  const on = (c, t) => vadd(c.joints[0].p, qRot(c.joints[0].q, [0, 0, -c.joints[0].len * t])),
    mid = (f, t) => vmul(vadd(on(chains[f], t), on(chains[f + 1], t)), 0.5);
  return [1, 2, 3].flatMap((f) => rod(mid(f, 0), vadd(mid(f, 0.44), [0, -0.001, 0]), 0.0085, 0.0043, 0.006));
}
/** Where a position given in joints (0 knuckle, 1, 2, 3 tip) lies along the finger, in metres. */
export function alongAt(f, j) {
  const { joints, r } = chains[f],
    i = Math.min(2, Math.floor(j)),
    L = joints.map((q, k) => q.len - (k === 2 ? r[6] : 0));
  return L.slice(0, i).reduce((a, b) => a + b, 0) + L[i] * (j - i);
}
function layOut({ joints, r }, f) {
  joints.forEach((j, i) =>
    seg.set([...j.p, ...qRot(j.q, [0, 0, -1]), j.len - (i === 2 ? r[6] : 0), ...qRot(j.q, [0, 1, 0]), ...qRot(j.q, [1, 0, 0])], (f * 3 + i) * SEG),
  );
  const len = (reach[f] = alongAt(f, 3)),
    a = joints[0].p,
    b = vadd(joints[2].p, qRot(joints[2].q, [0, 0, -joints[2].len])),
    c = vmul(vadd(a, b), 0.5);
  ball.set([...c, Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) + r[0]], f * 4);
  for (let i = 0; i <= STEPS; i++) {
    // thickness along the finger, eased between the listed values
    const s = (i / STEPS) * len;
    let k = 0;
    while (k < 5 && s > alongAt(f, (k + 1) / 2)) k++;
    const from = alongAt(f, k / 2),
      to = alongAt(f, (k + 1) / 2);
    thick[f * (STEPS + 1) + i] = r[k] + (r[k + 1] - r[k]) * smoothstep(from, to, s);
  }
}

/** What the last call to finger() learnt about its point: metres along the finger, offset to the side and towards the nail. */
let onS = 0,
  onX = 0,
  onY = 0;
function finger(f, x, y, z) {
  let best = 1e9,
    k = 0,
    t = 0;
  for (let i = 0; i < 3; i++) {
    const o = (f * 3 + i) * SEG,
      qx = x - seg[o],
      qy = y - seg[o + 1],
      qz = z - seg[o + 2],
      a = qx * seg[o + 3] + qy * seg[o + 4] + qz * seg[o + 5],
      len = seg[o + 6],
      h = a < 0 ? 0 : a > len ? len : a;
    const ex = qx - seg[o + 3] * h,
      ey = qy - seg[o + 4] * h,
      ez = qz - seg[o + 5] * h,
      d = ex * ex + ey * ey + ez * ez;
    if (d < best) {
      best = d;
      k = i;
      t = i === 0 && a < 0 ? a : i === 2 && a > len ? a : h;
    } // before the knuckle and past the tip, keep counting
  }
  const o = (f * 3 + k) * SEG,
    h = t < 0 ? 0 : t > seg[o + 6] ? seg[o + 6] : t,
    qx = x - seg[o] - seg[o + 3] * h,
    qy = y - seg[o + 1] - seg[o + 4] * h,
    qz = z - seg[o + 2] - seg[o + 5] * h;
  let s = t;
  for (let i = 0; i < k; i++) s += seg[(f * 3 + i) * SEG + 6];
  onS = s;
  onY = qx * seg[o + 7] + qy * seg[o + 8] + qz * seg[o + 9];
  onX = qx * seg[o + 10] + qy * seg[o + 11] + qz * seg[o + 12];
  const g = s <= 0 ? 0 : (s / reach[f]) * STEPS,
    i = g >= STEPS ? STEPS - 1 : g | 0,
    at = f * (STEPS + 1) + i,
    r = thick[at] + (thick[at + 1] - thick[at]) * (g - i);
  // fingers are a little flatter than round, most of all under the nail
  const flat = onY > 0 ? 1.09 + (k === 2 ? 0.17 * (h / seg[o + 6]) : 0) : 1.02;
  return Math.sqrt(best + (flat * flat - 1) * onY * onY) - r;
}
function palm(x, y, z) {
  if (z < PALM_END - 0.012) return PALM_END - z;
  // wrist and forearm: a flattened tube
  const back = clamp((z + 0.03) / 0.09),
    wide = Math.abs(x + 0.001) - 0.0105 - 0.0015 * back,
    wx = wide > 0 ? wide : 0,
    wy = y + 0.0015,
    wz = z < -0.018 ? -0.018 - z : 0;
  let d = Math.sqrt(wx * wx + wy * wy + wz * wz) - 0.0166 - 0.0036 * back;
  for (let o = 0; o < rods.length; o += 10) {
    const qx = x - rods[o],
      qy = y - rods[o + 1],
      qz = z - rods[o + 2],
      a = (qx * rods[o + 3] + qy * rods[o + 4] + qz * rods[o + 5]) * rods[o + 6],
      h = a < 0 ? 0 : a > 1 ? 1 : a;
    const ex = qx - rods[o + 3] * h,
      ey = qy - rods[o + 4] * h,
      ez = qz - rods[o + 5] * h;
    d = melt(d, Math.sqrt(ex * ex + ey * ey + ez * ez) - rods[o + 7] - rods[o + 8] * h, o === 0 ? 0.02 : rods[o + 9]);
  }
  return d;
}
/** Is finger f close enough to matter to a point whose distance is already d? */
function matters(f, x, y, z, d) {
  const o = f * 4,
    ex = x - ball[o],
    ey = y - ball[o + 1],
    ez = z - ball[o + 2],
    m = d + 0.012 + ball[o + 3];
  return m > 0 && ex * ex + ey * ey + ez * ez < m * m;
}
/** The whole hand. Fingers hardly stick to each other, but grow softly out of the palm. */
function hand(x, y, z) {
  const p = palm(x, y, z);
  let four = 1;
  for (let f = 1; f < 5; f++) if (matters(f, x, y, z, four < p ? four : p)) four = melt(four, finger(f, x, y, z), 0.0022);
  const d = melt(p, four, 0.008);
  return matters(0, x, y, z, d) ? melt(d, finger(0, x, y, z), 0.011) : d;
}

// ---- polygons -------------------------------------------------------------------------------------------------------

/** Naive surface nets on a box grid. Blocks that are certainly inside or outside are skipped: the field is a distance, nearly. */
export function surfaceNets(f, lo, hi, cell) {
  const [nx, ny, nz] = lo.map((a, i) => Math.ceil((hi[i] - a) / cell[i]) + 1),
    V = new Float32Array(nx * ny * nz),
    B = 4,
    far = Math.hypot(...cell) * B * 0.62;
  for (let k0 = 0; k0 < nz; k0 += B)
    for (let j0 = 0; j0 < ny; j0 += B)
      for (let i0 = 0; i0 < nx; i0 += B) {
        const i1 = Math.min(nx, i0 + B),
          j1 = Math.min(ny, j0 + B),
          k1 = Math.min(nz, k0 + B),
          mid = f(lo[0] + (i0 + 1.5) * cell[0], lo[1] + (j0 + 1.5) * cell[1], lo[2] + (k0 + 1.5) * cell[2]),
          skip = Math.abs(mid) > far;
        for (let k = k0; k < k1; k++)
          for (let j = j0; j < j1; j++)
            for (let i = i0; i < i1; i++) V[(k * ny + j) * nx + i] = skip ? mid : f(lo[0] + i * cell[0], lo[1] + j * cell[1], lo[2] + k * cell[2]);
      }
  const id = new Int32Array(V.length).fill(-1),
    pos = [],
    idx = [],
    X = nx,
    Z = nx * ny,
    C = [0, 1, X, X + 1, Z, Z + 1, Z + X, Z + X + 1];
  // one quad for every grid edge that crosses the surface; it joins the four cells around that edge
  const quad = (o, e, u, v) => {
    if (V[o] < 0 === V[o + e] < 0) return;
    const a = id[o - u - v],
      b = id[o - v],
      c = id[o],
      d = id[o - u];
    if (V[o] < 0) idx.push(a, b, c, a, c, d);
    else idx.push(a, c, b, a, d, c);
  };
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const o = (k * ny + j) * nx + i;
        let inside = 0;
        for (let c = 0; c < 8; c++) if (V[o + C[c]] < 0) inside |= 1 << c;
        if (inside === 0 || inside === 255) continue;
        let x = 0,
          y = 0,
          z = 0,
          m = 0;
        for (let c = 0; c < 8; c++)
          for (let a = 1; a < 8; a <<= 1) {
            const e = c | a;
            if (e === c || ((inside >> c) & 1) === ((inside >> e) & 1)) continue;
            const p = V[o + C[c]],
              t = p / (p - V[o + C[e]]);
            x += (c & 1) + (a === 1 ? t : 0);
            y += ((c >> 1) & 1) + (a === 2 ? t : 0);
            z += (c >> 2) + (a === 4 ? t : 0);
            m++;
          }
        id[o] = pos.length / 3;
        pos.push(lo[0] + (i + x / m) * cell[0], lo[1] + (j + y / m) * cell[1], lo[2] + (k + z / m) * cell[2]);
        if (j && k) quad(o, 1, X, Z);
        if (i && k) quad(o, X, Z, 1);
        if (i && j) quad(o, Z, 1, X);
      }
  return { position: new Float32Array(pos), index: new Uint16Array(idx) };
}

/** Pulls vertices exactly onto the surface and reads normals from the field, which is far smoother than averaging triangles. */
function settle(pos, f) {
  const nor = new Float32Array(pos.length),
    e = 0.0006;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i],
      y = pos[i + 1],
      z = pos[i + 2],
      a = f(x + e, y - e, z - e),
      b = f(x - e, y - e, z + e),
      c = f(x - e, y + e, z - e),
      d = f(x + e, y + e, z + e);
    let nx = a - b - c + d,
      ny = c + d - a - b,
      nz = b + d - a - c;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1,
      off = (a + b + c + d) / 4 / Math.max(l / (4 * e), 0.5);
    nx /= l;
    ny /= l;
    nz /= l;
    pos[i] = x - nx * off;
    pos[i + 1] = y - ny * off;
    pos[i + 2] = z - nz * off;
    nor[i] = nx;
    nor[i + 1] = ny;
    nor[i + 2] = nz;
  }
  return nor;
}

// ---- the finished hand ----------------------------------------------------------------------------------------------

/**
 * The bare right hand as flat arrays:
 *   position, normal, index, skinIndex, skinWeight (four bones each)
 *   place: joints along the finger (0 knuckle, 1, 2, 3 where the tip starts to curve; below 0 on the palm), sine and cosine of the angle around it (0 = nail side), light that gets there
 *   cloth: metres around the hand (0 = middle of its back), metres away from the wrist, metres along the finger, which finger
 */
export function sculptHand(cell = [3.1, 3.1, 4]) {
  const { position: P, index } = surfaceNets(
      hand,
      [-0.078, -0.06, -0.206],
      [0.056, 0.032, 0.062],
      cell.map((c) => c * MM),
    ),
    N = settle(P, hand),
    n = P.length / 3;
  const out = {
    position: P,
    normal: N,
    index,
    skinIndex: new Uint8Array(n * 4),
    skinWeight: new Float32Array(n * 4),
    place: new Float32Array(n * 4),
    cloth: new Float32Array(n * 4),
  };
  const near = new Float64Array(5),
    S = new Float64Array(5),
    W = new Float64Array(BONES);
  for (let i = 0; i < n; i++) {
    const x = P[i * 3],
      y = P[i * 3 + 1],
      z = P[i * 3 + 2],
      o = i * 4;
    let f = 0,
      side = 0,
      up = 0;
    for (let g = 0; g < 5; g++) {
      near[g] = finger(g, x, y, z);
      S[g] = onS;
      if (near[g] <= near[f]) {
        f = g;
        side = onX;
        up = onY;
      }
    }
    bind(W, near, S, z);
    strongest(W, out.skinIndex, out.skinWeight, o);
    const l = Math.sqrt(side * side + up * up) || 1,
      [u, v] = unroll(f, S[f], Math.atan2(side, up), x, y, z);
    out.place[o] = jointsAlong(f, S[f]);
    out.place[o + 1] = side / l;
    out.place[o + 2] = up / l;
    out.place[o + 3] = daylight(x, y, z, N[i * 3], N[i * 3 + 1], N[i * 3 + 2]);
    out.cloth[o] = u;
    out.cloth[o + 1] = v;
    out.cloth[o + 2] = S[f];
    out.cloth[o + 3] = f;
  }
  return out;
}

function jointsAlong(f, s) {
  const a = seg[f * 3 * SEG + 6],
    b = seg[(f * 3 + 1) * SEG + 6],
    c = seg[(f * 3 + 2) * SEG + 6];
  return s < a ? s / a : s < a + b ? 1 + (s - a) / b : 2 + (s - a - b) / c;
}

/** How strongly each bone pulls at a vertex. Joints blend over a few millimetres through their half-turned helper, so knuckles keep their volume. */
function bind(W, near, S, z) {
  W.fill(0);
  const thumb = 1 - smoothstep(0, 0.017, near[0]); // the ball of the thumb drags the palm along, softly
  let closest = 1,
    sum = 0,
    palmW = 0;
  for (let f = 2; f < 5; f++) if (near[f] < near[closest]) closest = f;
  const share = (f) => (f ? Math.max(0, 1 - (near[f] - near[closest]) / 0.0035) : 0);
  for (let f = 1; f < 5; f++) sum += share(f);
  for (let f = 0; f < 5; f++) {
    const w = f ? (share(f) / sum) * (1 - thumb) : thumb;
    if (!w) continue;
    const zone = f ? ZONES : THUMB_ZONES,
      first = BONE.thumb + f * 6;
    let at = 0,
      left = w; // what is left for the bones from here on
    for (let i = 0; i < 3; i++) {
      const [a, b] = halves((S[f] - at + zone[i]) / (2 * zone[i]));
      at += seg[(f * 3 + i) * SEG + 6];
      if (i === 0) palmW += left * (1 - a);
      else W[first + i * 2 - 1] += left * (1 - a);
      W[first + i * 2] += left * (a - b);
      left *= b;
    }
    W[first + 5] += left;
  }
  const [a, b] = halves((z + 0.016) / 0.032); // the palm turns against the forearm around the wrist
  W[BONE.palm] = palmW * (1 - a);
  W[BONE.wrist] = palmW * (a - b);
  W[BONE.arm] = palmW * b;
}
const ZONES = [0.0125, 0.0068, 0.0055],
  THUMB_ZONES = [0.022, 0.009, 0.0075];
const halves = (u) => [smoothstep(0, 0.5, u), smoothstep(0.5, 1, u)];

function strongest(W, si, sw, o) {
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    let b = 0;
    for (let i = 1; i < BONES; i++) if (W[i] > W[b]) b = i;
    si[o + k] = b;
    sw[o + k] = W[b];
    sum += W[b];
    W[b] = 0;
  }
  for (let k = 0; k < 4; k++) sw[o + k] /= sum;
}

/** Glove coordinates in metres: around the hand and away from the wrist. Continuous from the cuff to the fingers, like the rows of a knitted tube. */
function unroll(f, s, angle, x, y, z) {
  const t = clamp(-z / 0.08),
    flat = 0.01 + 0.017 * t,
    r = 0.0185 - 0.006 * t,
    over = Math.abs(x) - flat,
    side = x < 0 ? -1 : 1;
  const u = side * (over > 0 ? flat + r * Math.max(0, Math.atan2(over, y + 0.002)) : y > 0 ? Math.abs(x) : 2 * flat + Math.PI * r - Math.abs(x)),
    v = -z;
  const {
      joints: [{ p }],
      r: fr,
    } = chains[f],
    w = f ? smoothstep(0.001, 0.017, s) : smoothstep(0.016, 0.045, s);
  return [u + (p[0] + fr[2] * angle - u) * w, v + (s + Math.sqrt(p[0] * p[0] + p[2] * p[2]) - v) * w];
}

/** Walks from `from` along the unit vector `dir` to the skin (at most 8 cm): of the whole hand, or of finger f alone. */
export function toSkin(from, dir, f = -1) {
  let t = 0;
  for (let i = 0; i < 24; i++) {
    const x = from[0] + dir[0] * t,
      y = from[1] + dir[1] * t,
      z = from[2] + dir[2] * t,
      d = f < 0 ? hand(x, y, z) : finger(f, x, y, z);
    t += d * 0.92;
    if (d < 2e-5 || t > 0.08) break;
  }
  return from.map((v, i) => v + dir[i] * t);
}
/** Direction away from the skin near a point. */
export function skinNormal([x, y, z]) {
  const e = 0.0015,
    d = [hand(x + e, y, z) - hand(x - e, y, z), hand(x, y + e, z) - hand(x, y - e, z), hand(x, y, z + e) - hand(x, y, z - e)],
    l = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1;
  return d.map((v) => v / l);
}
/** Bones and weights for something lying on the skin at a point: {i: [4 bones], w: [4 weights]}. */
export function bonesAt([x, y, z]) {
  const near = new Float64Array(5),
    S = new Float64Array(5),
    W = new Float64Array(BONES),
    i = [0, 0, 0, 0],
    w = [0, 0, 0, 0];
  for (let f = 0; f < 5; f++) {
    near[f] = finger(f, x, y, z);
    S[f] = onS;
  }
  bind(W, near, S, z);
  strongest(W, i, w, 0);
  return { i, w };
}
/** A point beside finger f: j joints along it, `angle` around it (0 = nail side), `lift` metres above the skin. */
export function onFinger(f, j, angle, lift) {
  let s = alongAt(f, j),
    i = 0;
  while (i < 2 && s > seg[(f * 3 + i) * SEG + 6]) s -= seg[(f * 3 + i++) * SEG + 6];
  const o = (f * 3 + i) * SEG,
    c = Math.cos(angle),
    n = Math.sin(angle),
    out = [0, 1, 2].map((a) => seg[o + 7 + a] * c + seg[o + 10 + a] * n),
    p = [0, 1, 2].map((a) => seg[o + a] + seg[o + 3 + a] * s + out[a] * 0.02);
  return toSkin(
    p,
    out.map((v) => -v),
    j > 0.3 ? f : -1,
  ).map((v, a) => v + out[a] * lift);
}

/** Light that gets past the neighbours to a spot, probed along the normal. */
function daylight(x, y, z, nx, ny, nz) {
  let o = 0;
  for (let k = 0; k < 3; k++) {
    const d = PROBE[k];
    o += (1 / 3) * clamp(1 - hand(x + nx * d, y + ny * d, z + nz * d) / d);
  }
  return 1 - o;
}
const PROBE = [0.003, 0.008, 0.018];

// ---- gloves ---------------------------------------------------------------------------------------------------------

/** thick: metres of cloth on top of the skin. cut: where it ends on the thumb and on each finger, in joints from the knuckle (null = fingertips covered). */
export const GLOVES = { knit: { thick: 0.0017, cut: [1.62, 0.56, 0.54, 0.54, 0.56] }, leather: { thick: 0.001, cut: null } };
/** Metres along each finger where the glove ends. */
export const gloveEnds = (glove) => chains.map((_, f) => (glove.cut ? alongAt(f, glove.cut[f]) : 9));

/** Puts a glove on the bare hand: the same mesh pushed out by the thickness of the cloth. */
export function pullOn(bare, glove) {
  const position = bare.position.slice(),
    ends = gloveEnds(glove);
  for (let i = 0; i < position.length / 3; i++) {
    const k = glove.thick * smoothstep(0, 0.002, ends[bare.cloth[i * 4 + 3]] - bare.cloth[i * 4 + 2]);
    for (let a = 0; a < 3; a++) position[i * 3 + a] += bare.normal[i * 3 + a] * k;
  }
  return { ...bare, position };
}
