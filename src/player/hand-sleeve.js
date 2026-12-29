// The sleeve of the raincoat. Nobody can place folds by hand, so the sleeve is sewn as a tube of stiff cloth that is too long and too wide for
// the arm, gathered into a cuff, twisted a little, and left to settle: a small cloth simulation that runs once at load.
// It settles on a stretched and on a bent arm. The shader blends between the two, so the folds travel when the elbow moves.
// Pure JS, right arm only.
//
// Arm space, in metres: wrist at the origin, elbow at +Z. +Y is the inner side of the elbow, which is where the upper arm swings to.

import { rng, noise2 } from '../core/rng.js';
import { clamp, lerp, smoothstep, TAU, DEG } from '../core/m.js';

export const FOREARM = 0.245,
  UPPER_ARM = 0.27;
export const BENDS = [22 * DEG, 98 * DEG]; // elbow angles the cloth is draped for
export const HEM = -0.012; // where the cuff ends, just past the wrist
const TOP = FOREARM + 0.17; // where the simulated part ends, half way up the upper arm
const U = 26,
  V = 40,
  FINE = 2; // threads around and along; the mesh is refined afterwards
const SPARE = 1.1,
  TWIST = 18 * DEG; // cloth per metre of arm, and how far the cuff is turned against the elbow
const CUFF_ROWS = 3,
  CUFF = [0.0385, 0.034]; // the cuff is a stiff oval band
const ROUND = 0.05; // radius of the elbow

const at = (j) => lerp(HEM, TOP, j / (V - 1)),
  STEP = ((TOP - HEM) * SPARE) / (V - 1);
/** Radius the cloth is cut to and radius of the arm inside it, at distance a from the wrist. */
const cut = (a) => 0.0385 + 0.0155 * smoothstep(0.012, 0.045, a) + 0.01 * smoothstep(0.04, 0.24, a) + 0.004 * smoothstep(0.24, 0.42, a);
const limb = (a) => lerp(0.0275, 0.0425, smoothstep(0, 0.17, a)) + 0.004 * smoothstep(0.22, 0.4, a);
/** How far the cloth at distance a follows the turning of the wrist, 1 at the cuff and 0 at the elbow. */
const follow = (a) => 1 - smoothstep(0, FOREARM, a);
/** Threads are counted from the seam under the arm. */
const angle = (i, a) => (i / U) * TAU + Math.PI + TWIST * follow(a);

// ---- cloth ----------------------------------------------------------------------------------------------------------

function drape(bend, seed = 3) {
  const N = U * V,
    X = new Float64Array(N * 3),
    O = new Float64Array(N * 3),
    rand = rng(seed),
    arc = ROUND * bend,
    from = FOREARM - ROUND * Math.tan(bend / 2);
  /** Centre line of the arm: y, z and how far it has turned. */
  const axis = (a) => {
    if (a <= from) return [0, a, 0];
    const t = Math.min(a - from, arc) / ROUND,
      on = Math.max(0, a - from - arc);
    return [ROUND * (1 - Math.cos(t)) + Math.sin(t) * on, from + ROUND * Math.sin(t) + Math.cos(t) * on, t];
  };
  const put = (j, i, r, squash = 1) => {
    const a = at(j),
      [cy, cz, t] = axis(a),
      w = angle(i, a),
      k = (j * U + i) * 3,
      c = Math.cos(w) * r * squash;
    X[k] = Math.sin(w) * r;
    X[k + 1] = cy + c * Math.cos(t);
    X[k + 2] = cz - c * Math.sin(t);
  };
  for (let j = 0; j < V; j++)
    for (let i = 0; i < U; i++) {
      // a wide spiral of soft waves gives the folds somewhere to start
      const a = at(j),
        w = angle(i, a),
        wave = Math.sin(w + (3 * TAU * a) / 0.2 + 5 * noise2(Math.cos(w) * 1.3 + 3, a * 14 + Math.sin(w) * 1.3 + seed));
      put(j, i, cut(a) * (1 + 0.12 * wave * smoothstep(0.02, 0.06, a) + 0.02 * (rand() - 0.5)));
    }
  O.set(X);
  const thread = stitchTogether(),
    [A, B, L, K] = thread,
    M = A.length;
  for (let step = 0; step < 40; step++) {
    for (let k = 0; k < N * 3; k++) {
      const v = (X[k] - O[k]) * 0.88;
      O[k] = X[k];
      X[k] += v - (k % 3 === 1 ? 0.00004 : 0);
    }
    for (let pass = 0; pass < 4; pass++) {
      for (let m = 0; m < M; m++) {
        const i = A[m],
          j = B[m],
          rest = L[m];
        let x = X[j] - X[i],
          y = X[j + 1] - X[i + 1],
          z = X[j + 2] - X[i + 2],
          k = K[m];
        const d = Math.sqrt(x * x + y * y + z * z);
        if (k < 0) {
          if (d >= rest) continue;
          k = -k;
        } // stiffness against bending only ever pushes apart
        const h = ((d - rest) / d) * 0.5 * k;
        x *= h;
        y *= h;
        z *= h;
        X[i] += x;
        X[i + 1] += y;
        X[i + 2] += z;
        X[j] -= x;
        X[j + 1] -= y;
        X[j + 2] -= z;
      }
      for (let k = CUFF_ROWS * U * 3; k < N * 3; k += 3) keepOffArm(X, O, k, bend, from, axis);
      for (let i = 0; i < U; i++) {
        for (let j = 0; j < CUFF_ROWS; j++) put(j, i, CUFF[0], CUFF[1] / CUFF[0]);
        put(V - 1, i, cut(TOP));
      }
    }
  }
  return X;
}

/** Which thread crossings hold on to which: along, around, across, and two steps on for stiffness. Built once, used for every drape. */
let threads = null;
function stitchTogether() {
  if (threads) return threads;
  const A = [],
    B = [],
    L = [],
    K = [],
    add = (j, i, dj, di, rest, k) => {
      if (j + dj < V) {
        A.push((j * U + i) * 3);
        B.push(((j + dj) * U + ((i + di + U) % U)) * 3);
        L.push(rest);
        K.push(k);
      }
    };
  for (let j = 0; j < V; j++)
    for (let i = 0; i < U; i++) {
      const w = (TAU * cut(at(j))) / U,
        d = Math.hypot(STEP, w);
      add(j, i, 0, 1, w, 1);
      add(j, i, 1, 0, STEP, 1);
      add(j, i, 1, 1, d, 0.2);
      add(j, i, 1, -1, d, 0.2);
      add(j, i, 0, 2, w * 1.97, -0.85);
      add(j, i, 2, 0, STEP * 2, -0.85);
    }
  return (threads = [Int32Array.from(A), Int32Array.from(B), Float64Array.from(L), Float64Array.from(K)]);
}

/** Cloth rests on the arm inside, and rubs against it: that is what keeps folds in place. */
function keepOffArm(X, O, k, bend, from, axis) {
  const x = X[k],
    y = X[k + 1],
    z = X[k + 2];
  let a = z,
    cy = 0,
    cz = z,
    t = 0;
  if (z > from) {
    t = clamp(Math.atan2(z - from, ROUND - y), 0, bend);
    a = from + ROUND * t;
    if (t >= bend) {
      const [py, pz] = axis(a),
        on = (y - py) * Math.sin(t) + (z - pz) * Math.cos(t);
      a += on;
      cy = py + Math.sin(t) * on;
      cz = pz + Math.cos(t) * on;
    } else {
      cy = ROUND * (1 - Math.cos(t));
      cz = from + ROUND * Math.sin(t);
    }
  }
  const c = Math.cos(t),
    s = Math.sin(t),
    h = (y - cy) * c - (z - cz) * s,
    d = Math.sqrt(x * x + h * h) || 1e-6,
    least = limb(a) + 0.003;
  if (d >= least) return;
  const g = least / d;
  X[k] = x * g;
  X[k + 1] = cy + h * g * c;
  X[k + 2] = cz - h * g * s;
  for (let q = 0; q < 3; q++) O[k + q] += (X[k + q] - O[k + q]) * 0.6;
}

// ---- mesh -----------------------------------------------------------------------------------------------------------

const FU = U * FINE + 1,
  FV = (V - 1) * FINE + 1; // one column twice, where the seam is
const spline = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
/** The coarse cloth through a smooth curve in both directions. */
function refine(X) {
  const P = new Float32Array(FU * FV * 3),
    g = (j, i, c) => X[(clamp(j, 0, V - 1) * U + ((i + U) % U)) * 3 + c],
    row = [0, 0, 0, 0];
  for (let j = 0; j < FV; j++)
    for (let i = 0; i < FU; i++)
      for (let c = 0; c < 3; c++) {
        const v = j / FINE,
          u = i / FINE,
          jj = Math.min(V - 2, v | 0),
          ii = u | 0;
        for (let r = 0; r < 4; r++)
          row[r] = spline(g(jj + r - 1, ii - 1, c), g(jj + r - 1, ii, c), g(jj + r - 1, ii + 1, c), g(jj + r - 1, ii + 2, c), u - ii);
        P[(j * FU + i) * 3 + c] = spline(...row, v - jj);
      }
  return P;
}

/**
 * The elbow in the shader: cloth up to `from` moves with the forearm, beyond `to` with the upper arm, and in between with a joint that turns half
 * as far. Twin of the GLSL in hand-look.js. Returns the weights of [half-turned, fully turned].
 */
const ELBOW = [FOREARM - 0.075, FOREARM, FOREARM + 0.075];
const elbow = (a) => {
  const p = smoothstep(ELBOW[0], ELBOW[1], a),
    q = smoothstep(ELBOW[1], ELBOW[2], a);
  return [p - q, q];
};

/** Takes the bend out of a draped sleeve again, so that bending it in the shader puts it exactly back. */
function straighten(P, N, bend, along) {
  for (let k = 0; k < P.length; k += 3) {
    const [h, f] = elbow(along(k / 3)),
      c = 1 - h - f + h * Math.cos(bend / 2) + f * Math.cos(bend),
      s = h * Math.sin(bend / 2) + f * Math.sin(bend),
      d = c * c + s * s; // blend of rotations: [c s; -s c] on (y, z)
    let y = P[k + 1],
      z = P[k + 2] - FOREARM;
    P[k + 1] = (c * y - s * z) / d;
    P[k + 2] = (s * y + c * z) / d + FOREARM;
    y = N[k + 1];
    z = N[k + 2];
    N[k + 1] = c * y - s * z;
    N[k + 2] = s * y + c * z;
  }
}

function smoothNormals(P, I) {
  const n = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3,
      b = I[t + 1] * 3,
      c = I[t + 2] * 3,
      ux = P[b] - P[a],
      uy = P[b + 1] - P[a + 1],
      uz = P[b + 2] - P[a + 2],
      vx = P[c] - P[a],
      vy = P[c + 1] - P[a + 1],
      vz = P[c + 2] - P[a + 2];
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    for (const o of [a, b, c]) {
      n[o] += x;
      n[o + 1] += y;
      n[o + 2] += z;
    }
  }
  for (let j = 0; j < FV; j++)
    for (let c = 0; c < 3; c++) {
      const a = j * FU * 3 + c,
        b = a + (FU - 1) * 3;
      n[a] = n[b] = n[a] + n[b];
    } // no edge at the seam
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.sqrt(n[i] ** 2 + n[i + 1] ** 2 + n[i + 2] ** 2) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

/** Ridges are positive, valleys negative: worn cloth is pale on the ridges and dirty in the valleys. */
function creases(P, N) {
  const out = new Float32Array(FU * FV),
    R = 2;
  for (let j = 0; j < FV; j++)
    for (let i = 0; i < FU; i++) {
      const o = (j * FU + i) * 3;
      let s = 0;
      for (const [dj, di] of [
        [0, R],
        [0, -R],
        [R, 0],
        [-R, 0],
      ]) {
        const q = (clamp(j + dj, 0, FV - 1) * FU + ((i + di + FU - 1) % (FU - 1))) * 3;
        for (let c = 0; c < 3; c++) s += (P[o + c] - P[q + c]) * N[o + c];
      }
      out[j * FU + i] = clamp(s / 0.012 - 0.12, -1, 1);
    }
  return out;
}

/**
 * The finished sleeve for the shader, everything in arm space with a straight elbow:
 *   position, normal / positionB, normalB   the cloth on a stretched and on a bent arm
 *   cloth   metres around and along the cloth, distance from the wrist along the arm, part (0 cloth, 1 lining, 2 strap, 3 metal)
 *   crease  ridge or valley, for both drapes
 */
export function sewSleeve() {
  const index = [],
    cloth = [],
    along = (i) => at(((i / FU) | 0) / FINE);
  for (let j = 0; j < FV; j++)
    for (let i = 0; i < FU; i++) {
      cloth.push((i / (FU - 1)) * TAU * 0.055, (j * STEP) / FINE, at(j / FINE), 0);
      if (j < FV - 1 && i < FU - 1) {
        const a = j * FU + i;
        index.push(a, a + FU, a + 1, a + 1, a + FU, a + FU + 1);
      }
    }
  for (let i = 0; i < FU; i++) {
    cloth.push((i / (FU - 1)) * TAU * 0.055, V * STEP + 0.16, TOP + 0.16, 0);
    if (i < FU - 1) {
      const a = (FV - 1) * FU + i;
      index.push(a, a + FU, a + 1, a + 1, a + FU, a + FU + 1);
    }
  } // on to the shoulder
  const sides = BENDS.map((bend) => {
    const P = refine(drape(bend)),
      N = smoothNormals(P, index.slice(0, (FV - 1) * (FU - 1) * 6)),
      C = creases(P, N);
    straighten(P, N, bend, along);
    const s = { P: [...P], N: [...N], C: [...C] },
      last = (FV - 1) * FU;
    for (let i = 0; i < FU; i++) {
      const o = (last + i) * 3;
      s.P.push(P[o] * 1.12, P[o + 1] * 1.12, P[o + 2] + 0.16);
      s.N.push(N[o], N[o + 1], N[o + 2]);
      s.C.push(0);
    }
    return s;
  });
  /** Extra parts are the same for both drapes. rows x cols points from f(v, u) -> [x, y, z, nx, ny, nz, around, along]. */
  const add = (rows, cols, part, f, flip) => {
    const o = cloth.length / 4;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const [x, y, z, a, b, c, u, v, crease = 0] = f(j / rows, i / cols),
          l = Math.hypot(a, b, c) || 1;
        for (const s of sides) {
          s.P.push(x, y, z);
          s.N.push(a / l, b / l, c / l);
          s.C.push(crease);
        }
        cloth.push(u, v, z, part);
        if (j < rows && i < cols) {
          const p = o + j * (cols + 1) + i,
            q = p + 1,
            r = p + cols + 1;
          if (flip) index.push(p, r, q, q, r, r + 1);
          else index.push(p, q, r, q, r + 1, r);
        }
      }
  };
  const oval = (w, grow) => [Math.sin(w) * (CUFF[0] + grow), Math.cos(w) * (CUFF[1] + grow)],
    face = (w) => [Math.sin(w) / CUFF[0], Math.cos(w) / CUFF[1]].map((v) => v * 0.036);
  // the hem turns inwards over a rounded lip; the lining disappears into the dark
  const lip = [
    [0, HEM, 1, 0],
    [-0.0006, HEM - 0.0013, 0.5, -0.8],
    [-0.002, HEM - 0.0015, -0.5, -0.8],
    [-0.0029, HEM, -1, 0],
    [-0.0034, HEM + 0.018, -1, 0],
    [-0.006, HEM + 0.06, -1, 0],
  ];
  add(5, FU - 1, 1, (v, u) => {
    const [g, z, out, fwd] = lip[Math.round(v * 5)],
      w = u * TAU + TWIST,
      [x, y] = oval(w, g),
      [a, b] = face(w);
    return [x, y, z, a * out, b * out, fwd, u * TAU * 0.04, v * 5 < 3.5 ? -0.002 : z - HEM, v * 5 < 3.5 ? 0 : -1];
  });
  // the strap around the cuff, its loose end buttoned down where the wearer can see it
  const W = 0.0115,
    MID = 0.0105,
    END = -0.62,
    TAB = 1.25,
    rim = [
      [-1, 0],
      [-1, 0.75],
      [-0.86, 1],
      [0.86, 1],
      [1, 0.75],
      [1, 0],
    ];
  const band = (from, to, lift, thick, cols, round) =>
    add(
      5,
      cols,
      2,
      (v, u) => {
        const [side, up] = rim[Math.round(v * 5)],
          w = lerp(from, to, u),
          left = (1 - u) * (to - from) * 0.04,
          width = round && left < W ? Math.sqrt(Math.max(0, 1 - (1 - left / W) ** 2)) : 1,
          g = lift + thick * up * (width > 0 ? 1 : 0),
          [x, y] = oval(w, g),
          [a, b] = face(w);
        const edge = Math.abs(side) > 0.9;
        return [
          x,
          y,
          HEM + MID + side * W * width,
          a * (edge ? 0.5 : 1),
          b * (edge ? 0.5 : 1),
          edge ? side : 0,
          w * 0.04,
          side * width * W,
          edge ? -0.3 : 0.1,
        ];
      },
      true,
    );
  band(0, TAU, 0.0002, 0.0014, 44, false);
  band(END - TAB, END, 0.0015, 0.0015, 14, true);
  // a snap button on the tab
  const w0 = END - 0.3,
    [bx, by] = oval(w0, 0.0031),
    [ba, bb] = face(w0),
    bl = Math.hypot(ba, bb),
    nx = ba / bl,
    ny = bb / bl,
    dome = [
      [0.0056, -0.0004, 1, 0.1],
      [0.0054, 0.0008, 1, 0.7],
      [0.0044, 0.0013, 0.3, 1],
      [0.0036, 0.001, -0.2, 1],
      [0.002, 0.0015, 0.2, 1],
      [0, 0.0016, 0, 1],
    ];
  add(5, 14, 3, (v, u) => {
    const [r, h, out, up] = dome[Math.round(v * 5)],
      c = Math.cos(u * TAU),
      s = Math.sin(u * TAU);
    return [bx + nx * h - ny * r * c, by + ny * h + nx * r * c, HEM + MID + r * s, nx * up - ny * out * c, ny * up + nx * out * c, out * s, u, v];
  });
  const [A, B] = sides,
    crease = new Float32Array(A.C.length * 2);
  A.C.forEach((c, i) => {
    crease[i * 2] = c;
    crease[i * 2 + 1] = B.C[i];
  });
  return {
    position: new Float32Array(A.P),
    normal: new Float32Array(A.N),
    positionB: new Float32Array(B.P),
    normalB: new Float32Array(B.N),
    cloth: new Float32Array(cloth),
    crease,
    index: new Uint16Array(index),
  };
}
