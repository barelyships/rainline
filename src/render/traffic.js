// What the traffic looks like: the maglev, the drones and the boats, with their lamps, their spray and their wakes.
//
// `world` holds solid things; it is drawn with the city and once more, upside down, in the puddles. `air` holds what glows or lets light through and
// is blended over the finished scene. Every shape is built here from a few curves when the game starts and drawn with one instanced call; per frame,
// JS only writes where things are. Where they are is a pure function of time (game/traffic.js), so this file keeps no state of its own.
import * as THREE from 'three';
import { G, U, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_LAMPS } from './common.js';
import { TRAIN } from '../game/traffic.js';
import { clamp, lerp, lin, smoothstep, TAU } from '../core/m.js';

const { cos, sin, abs, max, min, sqrt, pow, floor, PI } = Math;

// ---- shapes ----------------------------------------------------------------------------------------------------------------------

// Materials of the vehicle shader. Every vertex names one, with up to three numbers that mean something to it.
const PAINT = 0; // painted shell. a: roughness, b: metal, c: metres to the line of light along the flank
const LIGHT = 1; // a: strength, b: how it behaves (STEADY, NOSE)
const CABIN = 2; // anything lit by the lamps inside. a: gloss
const PERSON = 3; // a: which seat, b: which part
const TEXT = 4; // lamps of a display. a, b: place on it, c: row of the text texture
const FOLDS = 5; // the bellows between two cars. a: 0 at this car, 1 half way to the next
const GLASS = 6; // dark glass one cannot look through
const STEADY = 0,
  NOSE = 1;
const COAT = 0,
  LEGS = 1,
  SKIN = 2,
  HAIR = 3;

/** A mesh under construction: a pen with a colour and a material that adds skins, tubes, boxes and balls. */
class Model {
  constructor() {
    this.v = [];
    this.i = [];
    this.mirror = 1;
    this.paint(0xffffff);
  }
  /** What everything from here on is made of. */
  paint(color, mat = PAINT, a = 0.4, b = 0, c = 9) {
    this.color = lin(color);
    this.mat = [mat, a, b, c];
    return this;
  }
  /** Runs fn(1), then fn(-1) with left and right swapped. */
  both(fn) {
    fn(1);
    this.mirror = -1;
    fn(-1);
    this.mirror = 1;
    return this;
  }
  /** p: place, n: normal, ao: how much light gets there, m: replaces the numbers of the material. */
  point(p, n, ao = 1, m = null) {
    const s = this.mirror,
      k = m ?? this.mat;
    this.v.push(p[0] * s, p[1], p[2], n[0] * s, n[1], n[2], ...this.color, ao, this.mat[0], k[1], k[2], k[3]);
    return this.v.length / 14 - 1;
  }
  face(a, b, c, d) {
    this.i.push(a, b, c);
    if (d !== undefined) this.i.push(a, c, d);
  }
  /**
   * A smooth skin over rows of points: rows[r][k] = [x, y, z]. out: 1 or -1, which side is the outside; around: every row is a closed ring.
   * ao(r, k) and mat(r, k) may vary from point to point.
   */
  skin(rows, { out = 1, around = false, ao = () => 1, mat = () => null } = {}) {
    const R = rows.length,
      K = rows[0].length,
      id = [];
    const at = (r, k) => rows[clamp(r, 0, R - 1)][around ? (k + K) % K : clamp(k, 0, K - 1)];
    for (let r = 0; r < R; r++)
      for (let k = 0; k < K; k++) {
        let n = [0, 1, 0];
        for (const e of [1, 2, 3]) {
          // where a row shrinks to a point its neighbours know better which way is out
          const a = at(r + e, k),
            b = at(r - e, k),
            c = at(r, k + e),
            d = at(r, k - e),
            u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
            v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
          const x = u[1] * v[2] - u[2] * v[1],
            y = u[2] * v[0] - u[0] * v[2],
            z = u[0] * v[1] - u[1] * v[0],
            l = Math.hypot(x, y, z);
          if (l > 1e-7) {
            n = [(x / l) * out, (y / l) * out, (z / l) * out];
            break;
          }
        }
        id.push(this.point(rows[r][k], n, ao(r, k), mat(r, k)));
      }
    for (let r = 0; r + 1 < R; r++)
      for (let k = 0; k < (around ? K : K - 1); k++) {
        const q = (k + 1) % K;
        this.face(id[r * K + k], id[r * K + q], id[(r + 1) * K + q], id[(r + 1) * K + k]);
      }
    return this;
  }
  /** Box standing on (x, y, z), turned by yaw and then tipped forwards by pitch. ao: light at its foot. */
  box(x, y, z, w, h, d, { yaw = 0, pitch = 0, ao = 1 } = {}) {
    const cy = cos(yaw),
      sy = sin(yaw),
      cp = cos(pitch),
      sp = sin(pitch),
      place = (a, b, c) => {
        const v = b * cp - c * sp,
          u = b * sp + c * cp;
        return [a * cy + u * sy, v, -a * sy + u * cy];
      };
    for (const [n, u, v] of [
      [
        [1, 0, 0],
        [0, 0, -1],
        [0, 1, 0],
      ],
      [
        [-1, 0, 0],
        [0, 0, 1],
        [0, 1, 0],
      ],
      [
        [0, 1, 0],
        [1, 0, 0],
        [0, 0, -1],
      ],
      [
        [0, -1, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
      ],
      [
        [0, 0, -1],
        [-1, 0, 0],
        [0, 1, 0],
      ],
    ]) {
      const q = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([a, b]) => {
        const p = [0, 1, 2].map((i) => n[i] + u[i] * a + v[i] * b),
          o = place((p[0] * w) / 2, (p[1] * h) / 2 + h / 2, (p[2] * d) / 2);
        return this.point([x + o[0], y + o[1], z + o[2]], place(...n), p[1] < 0 ? ao : 1);
      });
      this.face(...q);
    }
    return this;
  }
  /** Round bar through a list of points. */
  tube(pts, r, sides = 6, ao) {
    return this.skin(
      pts.map((p, i) => {
        const a = pts[max(0, i - 1)],
          b = pts[min(pts.length - 1, i + 1)],
          d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
          l = Math.hypot(...d) || 1,
          t = d.map((c) => c / l),
          s = abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        let u = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]];
        const m = Math.hypot(...u);
        u = u.map((c) => c / m);
        const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]],
          R = r.length ? r[i] : r;
        return Array.from({ length: sides }, (_, k) => {
          const g = (k / sides) * TAU;
          return [0, 1, 2].map((c) => p[c] + (u[c] * cos(g) + v[c] * sin(g)) * R);
        });
      }),
      { around: true, out: -1, ao },
    );
  }
  /** Ellipsoid around (x, y, z), or the part of it between two heights, from -1 (south pole) to 1. */
  ball(x, y, z, rx, ry, rz, { sides = 8, rings = 5, from = -1, to = 1, ao } = {}) {
    return this.skin(
      Array.from({ length: rings + 1 }, (_, i) => {
        const e = lerp(Math.asin(from), Math.asin(to), i / rings);
        return Array.from({ length: sides }, (_, k) => {
          const g = (k / sides) * TAU;
          return [x + cos(g) * cos(e) * rx, y + sin(e) * ry, z + sin(g) * cos(e) * rz];
        });
      }),
      { around: true, ao },
    );
  }
  /** -> geometry whose triangles all face the way their normals point. */
  geometry() {
    const { v, i } = this,
      g = new THREE.InstancedBufferGeometry(),
      b = new THREE.InterleavedBuffer(new Float32Array(v), 14);
    for (let t = 0; t < i.length; t += 3) {
      const [a, c, d] = [i[t] * 14, i[t + 1] * 14, i[t + 2] * 14],
        ux = v[c] - v[a],
        uy = v[c + 1] - v[a + 1],
        uz = v[c + 2] - v[a + 2],
        wx = v[d] - v[a],
        wy = v[d + 1] - v[a + 1],
        wz = v[d + 2] - v[a + 2];
      if (
        (uy * wz - uz * wy) * (v[a + 3] + v[c + 3] + v[d + 3]) +
          (uz * wx - ux * wz) * (v[a + 4] + v[c + 4] + v[d + 4]) +
          (ux * wy - uy * wx) * (v[a + 5] + v[c + 5] + v[d + 5]) <
        0
      )
        [i[t + 1], i[t + 2]] = [i[t + 2], i[t + 1]];
    }
    for (const [name, size, at] of [
      ['position', 3, 0],
      ['normal', 3, 3],
      ['aC', 4, 6],
      ['aM', 4, 10],
    ])
      g.setAttribute(name, new THREE.InterleavedBufferAttribute(b, size, at));
    g.setIndex(i);
    return g;
  }
}

// ---- the maglev ------------------------------------------------------------------------------------------------------------------------
// Local axes: +z is ahead, +x is left, y = 0 is the track deck. White composite below, one line of light, and above it glass all the way over.

const HALF = 9.15,
  JOINT = TRAIN.pitch / 2,
  WIDE = TRAIN.width / 2,
  SILL = 1.52,
  FLOOR = TRAIN.floor;
/** Half the outline of the glass, from the sill to the middle of the roof: [share of the width, share of the height]. */
const VAULT = [
  [1, 0],
  [0.998, 0.12],
  [0.99, 0.25],
  [0.975, 0.38],
  [0.948, 0.51],
  [0.902, 0.64],
  [0.83, 0.765],
  [0.73, 0.86],
  [0.6, 0.93],
  [0.45, 0.968],
  [0.3, 0.987],
  [0.15, 0.997],
  [0, 1],
];
/** Half the outline of the shell below it: [share of the width, height]. */
const BELLY = [
  [0.86, 0.16],
  [0.935, 0.24],
  [0.965, 0.4],
  [0.98, 0.6],
  [0.993, 0.85],
  [1, 1.12],
  [1, 1.34],
  [1, SILL],
];
const SEAM = 0.6,
  LINE = 1.385; // where the dark skirt ends, and the line of light

/** Outline of the car at z: width, sill, roof and foot. nosed: the front car runs out into a point. */
function hull(z, nosed) {
  const t = nosed ? clamp((z - 2.9) / 6.6) : 0,
    e = nosed && z > 0 ? 1 : clamp((HALF - abs(z)) / 0.5),
    tuck = (1 - e) * (1 - e);
  const sill = SILL - 0.42 * t * t;
  return {
    w: WIDE * sqrt(max(0, 1 - pow(t, 2.7))) * (1 - 0.055 * tuck),
    sill,
    roof: sill + (TRAIN.roof - SILL) * pow(max(0, 1 - pow(t, 1.75)), 0.92) - 0.07 * tuck,
    foot: 0.16 + 0.34 * t * t * t,
  };
}
const glassAt = (z, nosed, k, lift = 0) => {
  const h = hull(z, nosed),
    [a, b] = VAULT[k];
  return [(h.w + lift) * a, h.sill + (h.roof + lift - h.sill) * b, z];
};
const shellAt = (z, nosed, x, y, lift = 0) => {
  const h = hull(z, nosed);
  return [(h.w + lift) * x, h.foot + ((y - 0.16) / (SILL - 0.16)) * (h.sill - h.foot), z];
};
/** Half the inside width of a straight car at height y. */
const wallAt = (y) => {
  const b = clamp((y - SILL) / (TRAIN.roof - SILL));
  let k = 0;
  while (k < VAULT.length - 2 && VAULT[k + 1][1] < b) k++;
  const [a0, b0] = VAULT[k],
    [a1, b1] = VAULT[k + 1];
  return WIDE * lerp(a0, a1, clamp((b - b0) / (b1 - b0)));
};

/** Stations along the car: closer together where the shape changes. */
function stations(nosed) {
  const z = [-HALF, -HALF + 0.06, -HALF + 0.17, -HALF + 0.32, -HALF + 0.5];
  for (let q = -7.6; q < (nosed ? 2.9 : 8); q += 1.75) z.push(q);
  if (nosed) for (let i = 0; i <= 18; i++) z.push(2.9 + 6.6 * sin(((i / 18) * PI) / 2));
  else for (const q of [0.5, 0.32, 0.17, 0.06, 0]) z.push(HALF - q);
  return z;
}

const OUT = { out: -1 }; // rows that run along z and climb: this way they face outwards on the left side
const WHITE = 0xe4e1da,
  GRAPHITE = 0x1c1f23,
  CHAMPAGNE = 0xb9a184,
  WARM = 0xffd9ae,
  COOL = 0xf4f7ff;

/** One car. nosed: the first or, turned round, the last. */
function carModel(nosed, people) {
  const m = new Model(),
    S = stations(nosed),
    doors = nosed ? [1.2, -4.6] : [4.6, -4.6],
    ribs = nosed
      ? [-8.75, -7.05, -5.42, -3.78, -2.08, -0.4, 0.38, 2.02, 3.55, 4.95, 6.2, 7.3, 8.2]
      : [-8.75, -7.05, -5.42, -3.78, -1.89, 0, 1.89, 3.78, 5.42, 7.05, 8.75];
  m.both(() => {
    // shell: skirt, side, the line of light sunk into it, sill
    const band = (from, to, sink = 0) => {
      const pts = BELLY.filter(([, y]) => y > from + 1e-6 && y < to - 1e-6),
        mix = (y) => {
          let i = 0;
          while (i < BELLY.length - 2 && BELLY[i + 1][1] < y) i++;
          const [a, b] = [BELLY[i], BELLY[i + 1]];
          return [lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1])), y];
        };
      const line = [mix(from), ...pts, mix(to)];
      return S.map((z) => line.map(([x, y]) => shellAt(z, nosed, x, y, -sink)));
    };
    const glow = (rows) => ({ out: -1, mat: (r, k) => [0, 0.3, 0, abs(rows[r][k][1] - shellAt(S[r], nosed, 1, LINE)[1])] });
    m.paint(GRAPHITE, PAINT, 0.55);
    m.skin(band(0.16, SEAM, 0.015), { out: -1 });
    m.paint(WHITE);
    let rows = band(SEAM, LINE - 0.028);
    m.skin(rows, glow(rows));
    rows = band(LINE + 0.028, SILL);
    m.skin(rows, glow(rows));
    m.paint(COOL, LIGHT, 5.5, NOSE);
    m.skin(band(LINE - 0.028, LINE + 0.028, 0.012), { out: -1 });
    m.paint(GRAPHITE, PAINT, 0.6);
    m.skin(S.map((z) => [shellAt(z, nosed, 0.86, 0.16), shellAt(z, nosed, 0, 0.16)]));
    // hoops of the roof, outside and inside, and two stringers that run the length of it
    m.paint(CHAMPAGNE, PAINT, 0.32, 0.9);
    for (const z of ribs) {
      const a = 0.035,
        hoop = (q, lift) => VAULT.map((_, k) => glassAt(q, nosed, k, lift));
      m.skin([hoop(z - a, 0), hoop(z - a, 0.03), hoop(z + a, 0.03), hoop(z + a, 0)], { out: -1 });
      m.skin([hoop(z - a, -0.05), hoop(z + a, -0.05)]);
    }
    for (const k of [8]) {
      const line = S.filter((z) => !nosed || z < 8.2),
        at = (z, d, lift) => {
          const p = glassAt(z, nosed, k, lift);
          p[0] += d;
          return p;
        };
      m.skin(
        line.map((z) => [at(z, 0.03, 0.028), at(z, -0.03, 0.028)]),
        { out: -1 },
      );
      m.skin(line.map((z) => [at(z, 0.03, -0.045), at(z, -0.03, -0.045)]));
    }
    // doors: two leaves in a dark frame, a line of light in the threshold
    for (const d of doors) {
      const strip = (z0, z1, y0, y1, lift) => {
        const Y = [y0, lerp(y0, y1, 0.33), lerp(y0, y1, 0.66), y1];
        return [z0, z1].map((z) => Y.map((y) => [wallAt(y) + lift, y, z]));
      };
      m.paint(GRAPHITE, PAINT, 0.4);
      for (const e of [-0.78, 0.78]) m.skin(strip(d + e - 0.022, d + e + 0.022, FLOOR - 0.03, 3.14, 0.012), OUT);
      m.skin(strip(d - 0.8, d + 0.8, 3.1, 3.18, 0.012), OUT);
      m.skin(strip(d - 0.008, d + 0.008, FLOOR, 3.1, 0.008), OUT);
      m.paint(CHAMPAGNE, PAINT, 0.3, 0.9);
      for (const e of [-0.7, 0.7]) m.skin(strip(d + e - 0.03, d + e + 0.03, SILL, 3.1, 0.006), OUT);
      m.skin(strip(d - 0.72, d + 0.72, FLOOR - 0.06, FLOOR, 0.02), OUT);
      m.paint(COOL, LIGHT, 2.4, STEADY);
      m.skin(strip(d - 0.5, d + 0.5, 3.125, 3.15, 0.016), OUT);
    }
    interior(m, S, nosed, doors);
  });
  // floor, and the bulkhead with the way through to the next car
  const F = S.filter((z) => !nosed || z < 7.6);
  m.paint(0x4a4c50, CABIN, 0.25);
  m.skin(
    F.map((z) => {
      const w = hull(z, nosed).w - 0.09;
      return [w, 0.42, 0.42, -0.42, -0.42, -w].map((x) => [x, FLOOR, z]);
    }),
    { out: -1, ao: (r, k) => (k === 0 || k === 5 ? 0.5 : 0.95) },
  );
  for (const e of nosed ? [-1] : [-1, 1]) {
    const z = e * (HALF - 0.12),
      gate = [
        [0.52, 0],
        [0.52, 0.62],
        [0.44, 0.7],
        [0, 0.72],
      ];
    m.paint(0xd8cfc0, CABIN, 0.2);
    for (const side of [0.12, -0.02])
      m.both(() =>
        m.skin(
          [
            gate.map(([x, y]) => [x, FLOOR + y * 3.1, z + e * side]),
            [
              [0, 0],
              [0.45, 0.3],
              [0.8, 0.7],
              [1, 1],
            ].map(([a, b], i) => {
              const y = lerp(FLOOR, 4.42, b);
              return i < 3 ? [wallAt(y) * 0.97 - 0.05, y, z + e * side] : [0, y, z + e * side];
            }),
          ],
          { out: side > 0 ? e : -e },
        ),
      );
    m.paint(COOL, LIGHT, 1.6, STEADY);
    m.both(() => m.box(0.545, FLOOR, z - e * 0.03, 0.02, 1.95, 0.02));
    // the bellows, half of them: the other half comes with the next car
    m.paint(0x26282b, FOLDS);
    const ring = [...Array(13).keys()].map((i) => {
      const a = (i / 12) * PI;
      return [1.36 * Math.sign(cos(a)) * pow(abs(cos(a)), 0.55), 0.55 + 3.72 * pow(sin(a), 0.42)];
    });
    m.skin(
      [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 1.03].map((w, i) =>
        ring.map(([x, y]) => {
          const s = i % 2 ? 1 : 0.955;
          return [x * s, 0.55 + (y - 0.55) * s, e * (HALF - 0.06 + (JOINT - HALF + 0.06) * w)];
        }),
      ),
      { out: -e, mat: (r) => [0, [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 1.03][r], 0, 0], ao: (r) => (r % 2 ? 1 : 0.35) },
    );
  }
  const solid = m.i.length;
  passengers(m, nosed, people);
  return { model: m, solid, doors };
}

/** Everything inside, for one side of the car: lining, seats, poles, the two lines of lamps, the display above the windows. */
function interior(m, S, nosed, doors) {
  const inner = S.filter((z) => z > -HALF + 0.1 && (nosed ? z < 8.3 : z < HALF - 0.1));
  m.paint(0xa98f70, CABIN, 0.3);
  m.skin(
    inner.map((z) => {
      const h = hull(z, nosed);
      return [
        [h.w - 0.09, FLOOR, z],
        [h.w - 0.07, h.sill - 0.02, z],
      ];
    }),
    { ao: (r, k) => 0.45 + 0.55 * k },
  );
  m.paint(0xd8d2c6, CABIN, 0.3);
  m.skin(
    inner.map((z) => {
      const h = hull(z, nosed);
      return [
        [h.w - 0.18, h.sill, z],
        [h.w - 0.01, h.sill + 0.005, z],
      ];
    }),
    { out: 1 },
  );
  m.skin(
    inner.map((z) => {
      const h = hull(z, nosed);
      return [
        [h.w - 0.18, h.sill - 0.05, z],
        [h.w - 0.18, h.sill, z],
      ];
    }),
    { ao: () => 0.8 },
  );
  // lamps: a slim blade with light above and below, hung from the hoops
  const reach = nosed ? 5.6 : 8.7;
  m.paint(0xcfc8bc, PAINT, 0.4, 0.2);
  m.box(0.92, 3.29, (reach - 8.7) / 2, 0.15, 0.035, reach + 8.7);
  m.paint(WARM, LIGHT, 3.1, STEADY);
  m.box(0.92, 3.262, (reach - 8.7) / 2, 0.1, 0.026, reach + 8.68);
  m.paint(WARM, LIGHT, 1.1, STEADY);
  m.box(0.92, 3.326, (reach - 8.7) / 2, 0.08, 0.012, reach + 8.68);
  m.paint(CHAMPAGNE, CABIN, 0.6);
  for (const z of nosed ? [-7.05, -3.78, -0.4, 3.55] : [-7.05, -3.78, 0, 3.78, 7.05])
    m.tube(
      [
        [0.92, 3.32, z],
        [0.92, 4.45, z],
      ],
      0.012,
      5,
    );
  for (const d of doors)
    for (const e of [-0.95, 0.95])
      m.tube(
        [
          [1.0, FLOOR, d + e],
          [1.0, 3.28, d + e],
        ],
        0.018,
        6,
      );
  // seats in fours, two and two facing each other
  for (const [z, face] of seats(nosed)) for (const x of [0.67, 1.19]) seat(m, x, z, face);
  // display
  const c = nosed ? -1.7 : 0;
  m.paint(0x07080a, PAINT, 0.25);
  m.box(1.36, 3.0, c, 0.05, 0.31, 2.66);
  m.paint(0xffffff, TEXT);
  for (const s of [1, -1]) {
    const x = 1.36 + s * 0.0265,
      u = (z) => (this_side(m) * s > 0 ? 0.5 - (z - c) / 2.56 : 0.5 + (z - c) / 2.56);
    m.face(
      ...[
        [c - 1.28, 3.04],
        [c + 1.28, 3.04],
        [c + 1.28, 3.28],
        [c - 1.28, 3.28],
      ].map(([z, y]) => m.point([x, y, z], [s, 0, 0], 1, [0, u(z), (3.28 - y) / 0.24, 0])),
    );
  }
}
const this_side = (m) => m.mirror;

/** Rows of seats: [z, which way they face]. */
const seats = (nosed) =>
  nosed
    ? [
        [-8.1, 1],
        [-6.2, -1],
        [-3.25, 1],
        [-1.4, -1],
        [2.75, 1],
        [3.9, 1],
      ]
    : [
        [-8.1, 1],
        [-6.2, -1],
        [-3.25, 1],
        [-1.95, -1],
        [-0.62, 1],
        [0.62, -1],
        [1.95, 1],
        [3.25, -1],
        [6.2, 1],
        [8.1, -1],
      ];

function seat(m, x, z, f) {
  m.paint(0x3d5a57, CABIN, 0.15);
  m.box(x, FLOOR + 0.4, z + f * 0.02, 0.46, 0.09, 0.46, { ao: 0.5 });
  m.paint(0x355350, CABIN, 0.15);
  m.box(x, FLOOR + 0.47, z - f * 0.235, 0.45, 0.62, 0.08, { pitch: -f * 0.2 });
  m.paint(0x9b7a52, CABIN, 0.25);
  m.box(x, FLOOR + 1.05, z - f * 0.36, 0.3, 0.17, 0.075, { pitch: -f * 0.2 });
  m.paint(0xc9c3b8, CABIN, 0.4);
  m.box(x, FLOOR, z - f * 0.05, 0.07, 0.4, 0.3, { ao: 0.4 });
}

/** Somebody sitting (or standing) at (x, z), facing f * z. who numbers the place, so that the shader can leave it empty. */
function person(m, x, z, f, who, standing = false) {
  const y = FLOOR + (standing ? 0.36 : 0),
    part = (p, c) => m.paint(0xffffff, PERSON, who, p, c ?? 0),
    at = (dx, dy, dz) => [x + dx * f, y + dy, z + dz * f],
    h = standing ? 0.02 : 0;
  part(LEGS);
  for (const s of [-1, 1])
    m.tube(
      standing
        ? [at(s * 0.09, 0.62, 0), at(s * 0.1, 0.1, 0.01), at(s * 0.1, -0.33, 0)]
        : [at(s * 0.09, 0.56, -0.05), at(s * 0.11, 0.55, 0.36), at(s * 0.115, 0.28, 0.42), at(s * 0.115, 0.05, 0.4)],
      [0.085, 0.07, 0.055, 0.05].slice(0, standing ? 3 : 4),
      6,
    );
  part(COAT);
  m.skin(
    [
      [0.5, 0.155, 0.115, -0.05],
      [0.64, 0.165, 0.125, -0.07],
      [0.84, 0.185, 0.13, -0.09],
      [0.98, 0.2, 0.11, -0.1],
      [1.05, 0.12, 0.075, -0.1],
      [1.1, 0.055, 0.055, -0.09],
    ].map(([b, rx, rz, o]) =>
      Array.from({ length: 8 }, (_, k) => {
        const g = (k / 8) * TAU;
        return at(cos(g) * rx, b, o * (1 - h * 20) + sin(g) * rz);
      }),
    ),
    { around: true, out: f > 0 ? 1 : 1 },
  );
  for (const s of [-1, 1])
    m.tube(
      standing && s > 0
        ? [at(0.19, 0.99, -0.02), at(0.26, 1.08, 0.12), at(0.24, 1.3, 0.2)]
        : [at(s * 0.2, 0.99, -0.09), at(s * 0.24, 0.76, -0.02), at(s * 0.12, 0.64, 0.2)],
      [0.055, 0.048, 0.04],
      5,
    );
  part(SKIN);
  m.ball(...at(0, 1.21, -0.055), 0.074, 0.108, 0.09, { sides: 8, rings: 5 });
  m.ball(...at(standing ? 0.24 : 0.1, standing ? 1.34 : 0.65, standing ? 0.21 : 0.24), 0.035, 0.035, 0.04, { sides: 5, rings: 3 });
  part(HAIR);
  m.ball(...at(0, 1.235, -0.075), 0.083, 0.105, 0.092, { sides: 8, rings: 3, from: -0.15 });
}

function passengers(m, nosed) {
  let who = 1;
  for (const [z, f] of seats(nosed)) for (const x of [0.67, 1.19, -0.67, -1.19]) person(m, x, z + f * 0.02, f, who++);
  for (const [x, z, f] of nosed
    ? [
        [0.55, -4.3, 1],
        [-0.6, 1.1, -1],
        [0.1, 5.4, 1],
      ]
    : [
        [0.62, 4.4, -1],
        [-0.5, 4.9, 1],
        [0.5, -4.7, 1],
        [-0.66, -4.2, -1],
      ])
    person(m, x, z, f, who++, true);
}

// ---- shaders -----------------------------------------------------------------------------------------------------------------------------

/** Vertex attributes and the way from a vehicle's own space into the world. iA of a train: speed, front door, which end (1 first, -1 last), rear door. */
const PLACE = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform mat4 viewMatrix, projectionMatrix;
in vec3 position; in vec3 normal; in vec4 aC; in vec4 aM; // colour, light | material and its numbers
in vec4 iP; in vec4 iQ; in vec4 iA; in vec4 iB;           // place, seed | turn | what it is doing | joints
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
out vec3 vW; out vec3 vL; out vec3 vN; out vec4 vC; out vec3 vM; flat out int vId; flat out vec4 vI; flat out vec4 vQ; flat out vec4 vEye;
const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);
/** The eye of whoever is drawing: the camera, or its mirror image below the floor (then w = 1). */
vec4 eye() { vec3 e = -(transpose(mat3(viewMatrix)) * viewMatrix[3].xyz); return vec4(e, distance(e, uCam) > 0.02 ? 1.0 : 0.0); }
`;

const VEHICLE_VERT = /* glsl */ `${PLACE}${GLSL_WORLD}
const vec3 COATS[8] = vec3[8](vec3(0.030, 0.040, 0.070), vec3(0.090, 0.070, 0.055), vec3(0.150, 0.145, 0.135), vec3(0.230, 0.165, 0.090), vec3(0.120, 0.026, 0.022), vec3(0.035, 0.070, 0.055), vec3(0.340, 0.320, 0.290), vec3(0.020, 0.021, 0.024));
const vec3 SKINS[4] = vec3[4](vec3(0.55, 0.36, 0.26), vec3(0.38, 0.22, 0.14), vec3(0.20, 0.105, 0.065), vec3(0.085, 0.046, 0.030));
const vec3 HAIRS[4] = vec3[4](vec3(0.014, 0.011, 0.010), vec3(0.050, 0.028, 0.016), vec3(0.170, 0.105, 0.050), vec3(0.330, 0.320, 0.310));
void main() {
  vId = int(aM.x + 0.5); vM = aM.yzw; vC = aC; vI = iA; vQ = iQ; vEye = eye(); vec3 p = position, n = normal;
  if (vId == ${FOLDS}) { // the folds between two cars follow the bend: each end brings half of them
    bool front = p.z > 0.0; float w = aM.y, a = (front ? iB.x : iB.z) * w, c = cos(a), s = sin(a);
    p = vec3(p.x * c + (front ? iB.y : iB.w) * w, p.y, p.z - p.x * s); n = vec3(n.x * c + n.z * s, n.y, n.z * c - n.x * s);
  } else if (vId == ${PERSON}) {
    vec2 h = hash22(vec2(aM.y * 1.37 + 3.1, iP.w * 61.7)); if (h.x > 0.40) { gl_Position = GONE; return; }
    float g = fract(h.y * 7.13); int part = int(aM.z + 0.5); vM.x = 0.12;
    vC.rgb = part == ${COAT} ? (g > 0.955 ? vec3(0.62, 0.36, 0.03) : COATS[int(h.y * 7.99)]) : part == ${LEGS} ? COATS[int(fract(h.y * 3.7) * 3.0)] * 0.8 : part == ${SKIN} ? SKINS[int(fract(h.y * 5.3) * 3.99)] : HAIRS[int(fract(h.y * 11.1) * 3.99)];
  }
  vL = p; vN = n; vW = qrot(iQ, p) + iP.xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

/** Doors that slide into the wall: where the leaves have been there is nothing left to draw. */
const DOORS = /* glsl */ `
uniform vec4 uDoors; // z of the front and of the rear doors, half the width of the opening, 0
bool doorway() { return vL.x < -1.3 && vL.y > 1.0 && vL.y < 3.1 && (abs(vL.z - uDoors.x) < vI.y * uDoors.z || abs(vL.z - uDoors.y) < vI.w * uDoors.z); }
`;

/** Light inside a vehicle, in its own space: two lines of lamps, and what pale walls and ceiling throw back. */
const CABIN_LIGHT = /* glsl */ `
uniform vec3 uCabin; uniform vec2 uLamps; // colour and strength | how far to the sides and how high up they hang
vec3 cabin(vec3 p, vec3 n) {
  float e = 0.15 + 0.09 * n.y; vec2 a = vec2(uLamps.x, uLamps.y) - p.xy, b = vec2(-uLamps.x, uLamps.y) - p.xy; float da = length(a) + 0.12, db = length(b) + 0.12;
  e += 0.55 * (max(dot(n.xy, a / da) * 0.88 + 0.12, 0.0) / da + max(dot(n.xy, b / db) * 0.88 + 0.12, 0.0) / db);
  return uCabin * e;
}
`;

const VEHICLE_FRAG = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 vW; in vec3 vL; in vec3 vN; in vec4 vC; in vec3 vM; flat in int vId; flat in vec4 vI; flat in vec4 vQ; flat in vec4 vEye; out vec4 fragColor;
uniform sampler2D uText;
${GLSL_WORLD}${GLSL_LAMPS}${DOORS}${CABIN_LIGHT}
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  // derivatives have to be taken before anything branches
  vec2 q = vec2(vL.z, vL.y + abs(vL.x) * 0.8) * 2.1; float bead = texture(uNoise, q).a, bz = texture(uNoise, q + vec2(0.012, 0.0)).a - bead, by = texture(uNoise, q + vec2(0.0, 0.012)).a - bead;
  float run = texture(uNoise, vec2(vL.z * 0.9, vL.y * 0.11 + uTime * 0.05)).g, dust = texture(uNoise, vec2(vL.z * 0.13, vL.y * 0.31)).r; vec4 smooth_ = texture(uText, vec2(vM.x, 0.0)); float grain = length(fwidth(vM.xy * vec2(96.0, 9.0)));
  if (vEye.w > 0.5 && vW.y < uReflK.y + 0.01) discard;
  if (doorway()) discard;
  vec3 toC = vEye.xyz - vW; float dist = length(toC); vec3 V = toC / dist, Nl = normalize(vN), N = qrot(vQ, Nl), col;
  if (vId == ${LIGHT}) {
    col = vC.rgb * vM.x; if (vM.y > 0.5) { float tip = smoothstep(6.0, 9.2, vL.z); col = vI.z < -0.5 ? mix(col, vec3(1.0, 0.045, 0.02) * 7.0, smoothstep(5.0, 7.4, vL.z)) : col * (1.0 + 2.6 * tip * step(0.5, vI.z)); }
  } else if (vId == ${CABIN} || vId == ${PERSON}) {
    vec3 e = cabin(vL, Nl), Vl = qrot(vec4(-vQ.xyz, vQ.w), V); float shine = pow(saturate(1.0 - dot(Nl, Vl)), 4.0) * vM.x;
    col = vC.rgb * e * vC.a + uCabin * shine * 0.25;
  } else if (vId == ${TEXT}) {
    vec2 d = vM.xy * vec2(96.0, 9.0), c = floor(d); int row = int(mod(floor(uTime / 4.5), 3.0));
    float on = texelFetch(uText, ivec2(int(c.x), row * 9 + int(c.y)), 0).r, dot_ = 1.0 - smoothstep(0.28, 0.46, length(d - c - 0.5));
    col = vec3(1.0, 0.62, 0.24) * on * mix(dot_ * 4.2, 1.5, smoothstep(0.35, 0.9, grain)) + vec3(0.006);
  } else {
    float open = step(topHeight(vW.xz), vW.y + 0.45), wet = uWet * mix(0.12, 1.0, open), near = 1.0 - smoothstep(10.0, 34.0, dist), rough = vM.x, metal = vM.y; vec3 alb = vC.rgb * vC.a;
    if (vId == ${FOLDS}) { rough = 0.7; metal = 0.0; } else if (vId == ${GLASS}) { rough = 0.06; metal = 0.0; alb = vec3(0.008); }
    else alb *= 1.0 - 0.16 * dust * saturate(1.4 - vL.y);
    float drops = smoothstep(0.34, 0.10, bead); // a round bead of water on the paint
    N = normalize(N + qrot(vQ, vec3(0.0, by, bz)) * wet * near * 3.2 * drops + qrot(vQ, vec3(0.0, 0.0, run - 0.5)) * wet * near * 0.25);
    alb *= mix(1.0, 0.8, wet); rough = mix(rough, rough * 0.4, wet);
    vec4 baked = bakedLightOn(vW + N * 0.8, N); vec3 spec = vec3(0.0), diff = ambient(N) * mix(0.25, 1.0, baked.a) + baked.rgb + waveLight(vW) * 0.3 + movingLight(vW, N);
#if LAMPS > 0
    diff += lamps(vW, N, N, V, max(rough, 0.15), power(vW), spec);
#endif
    diff += uSunCol * saturate(dot(N, uSunDir));
    float nv = saturate(dot(N, V)); vec3 F0 = mix(vec3(0.045), alb, metal), F = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - nv, 5.0);
    col = alb * (1.0 - metal * 0.85) * diff + textureLod(uEnv, reflect(-V, N), rough * 6.0).rgb * F * (1.0 - rough * 0.6) + spec * F * 0.6;
    if (vId == ${PAINT}) col += vC.rgb * (vI.z < -0.5 ? mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.05, 0.02), smoothstep(5.0, 7.4, vL.z)) : vec3(0.95, 0.97, 1.0)) * (0.55 * exp(-vM.z * 13.0) + 0.05 * exp(-vM.z * 2.6)); // the shell next to the line of light
  }
  fragColor = vec4(sane(applyFog(col, vW)), 1.0);
}`;

const GLASS_VERT = /* glsl */ `${PLACE}
void main() {
  vId = int(aM.x + 0.5); vM = aM.yzw; vC = aC; vI = iA; vQ = iQ; vEye = eye(); vL = position; vN = normal; vW = qrot(iQ, position) + iP.xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
/** Panes with rain on them. vM: metres along the car and around it, share of the height. Standing still, water beads and trickles; at speed it is combed back. */
const GLASS_FRAG = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 vW; in vec3 vL; in vec3 vN; in vec4 vC; in vec3 vM; flat in int vId; flat in vec4 vI; flat in vec4 vQ; flat in vec4 vEye; out vec4 fragColor;
${GLSL_WORLD}${GLSL_LAMPS}${DOORS}${CABIN_LIGHT}
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec2 u = vM.xy; float fast = smoothstep(3.0, 16.0, vI.x);
  vec4 sit = texture(uWater, vec3(u * 1.7, 1.0)), fly = texture(uWater, vec3(u.x * 0.17 + uTime * 1.35, u.y * 1.9, 1.0)), fine = texture(uWater, vec3(u.x * 0.31 + uTime * 2.1, u.y * 3.7 + 0.4, 1.0));
  float run = texture(uNoise, vec2(u.x * 1.25, u.y * 0.07 + uTime * 0.03)).g, haze = texture(uNoise, u * vec2(0.21, 0.6)).r, patchy = texture(uNoise, u * 0.11 + 0.2).r;
  if (doorway()) discard;
  vec3 toC = uCam - vW; float dist = length(toC); vec3 V = toC / dist, N = qrot(vQ, normalize(vN)); if (!gl_FrontFacing) N = -N;
  float open = step(topHeight(vW.xz), vW.y + 0.45), wet = uWet * open;
  // how much of this spot is under water, and which way its surface leans
  float beads = sit.a * step(sit.b, 0.25 + 0.5 * patchy), trail = smoothstep(0.66, 0.76, run), streaks = max(fly.a * step(fly.b, 0.42 * patchy + 0.12), 0.6 * fine.a * step(fine.b, 0.30 * patchy));
  float water = wet * mix(max(beads, trail * 0.7), streaks, fast); vec2 lean = mix(mix(sit.rg * 2.0 - 1.0, vec2((run - 0.7) * 3.0, 0.0), trail * (1.0 - beads)), fly.rg * 2.0 - 1.0, fast);
  vec3 Nw = normalize(N + qrot(vQ, vec3(0.0, lean.y * sign(-vN.x + 1e-4) * 0.0 + lean.y, lean.x)) * water * 0.55);
  float nv = saturate(dot(Nw, V)), F = 0.045 + 0.955 * pow(1.0 - nv, 5.0); vec3 mirror = textureLod(uEnv, reflect(-V, Nw), 0.7).rgb;
  // damp settles on the lower edge of the panes, and every drop is a lens that shows the lamps of the cabin upside down
  float mist = saturate(1.0 - (vM.z + (haze - 0.5) * 0.35) / 0.34) * 0.30 * step(0.0, vM.z) * uWet, lens = 0.10 + 0.95 * smoothstep(0.15, 0.95, -lean.y);
  vec3 c = mirror * F * 1.1 + uCabin * (mist * 0.20 + water * lens * 0.17) + lampsAir(vW + N * 0.3, power(vW)) * water * 0.05;
  float a = saturate(0.06 + F * 0.8 + mist * 0.8 + water * 0.34);
  float f = 1.0 - exp(-fogDepth(uCam, -V, dist)); c = mix(c, fogColor(-V) * a, f);
  fragColor = vec4(sane(c), saturate(a));
}`;

/** Light in wet air around a glowing line from A to B. The quad is laid around the line as the eye sees it. */
const GLOW_VERT = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform mat4 viewMatrix, projectionMatrix; in vec3 position; in vec4 iA; in vec4 iB; in vec4 iC; // end, radius | end, strength | colour
${GLSL_WORLD}
out vec3 vW; flat out vec4 vA; flat out vec3 vB; flat out vec3 vC;
void main() {
  vec3 a = iA.xyz, b = iB.xyz, m = (a + b) * 0.5, to = m - uCam; float d = length(to); vec3 f = to / d, along = b - a; along -= f * dot(along, f); float l = length(along); vec3 x = l > 1e-3 ? along / l : normalize(cross(f, vec3(0.0, 1.0, 0.0))), y = cross(f, x);
  vW = m + x * position.x * (l * 0.5 + iA.w) + y * position.y * iA.w - f * min(iA.w * 0.5, d * 0.5); vA = iA; vB = iB.xyz;
  vC = iC.rgb * iB.w * (0.35 + 0.65 * saturate(uRain + uFog.x * 120.0)) * exp(-fogDepth(uCam, f, d) * 0.8);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const GLOW_FRAG = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 vW; flat in vec4 vA; flat in vec3 vB; flat in vec3 vC; out vec4 fragColor;
void main() {
  // nearest distance between the ray through this pixel and the line
  vec3 d = normalize(vW - uCam), u = vB - vA.xyz, w = uCam - vA.xyz; float b = dot(d, u), c = dot(u, u), e = dot(d, w), g = dot(u, w), den = max(c - b * b, 1e-3), s = saturate((g - b * e) / den), t = max(0.0, s * b - e);
  float h = length(w + d * t - u * s) / vA.w; if (h > 1.0) discard; float k = 1.0 - h * h;
  fragColor = vec4(vC * (0.045 / (h * h * 9.0 + 0.16) + 0.03) * k * k, 0.0);
}`;

// ---- drawing many of one kind ---------------------------------------------------------------------------------------------------------------

const PREMULTIPLIED = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
}; // alpha 0 adds light, alpha 1 covers what is behind

function program(vert, frag, uniforms, o = {}) {
  const { uRefl, uSigns, ...shared } = G; // never the picture this may be drawn into
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, ...uniforms },
    vertexShader: vert,
    fragmentShader: frag,
    defines: { LAMPS: 4 },
    ...o,
  });
}

/** Up to `max` copies of a shape. Per copy four vec4 named by `names`; write them with put() between begin() and end(). */
class Fleet {
  constructor(geometry, material, max, names, group, order = 0) {
    const stride = names.length * 4;
    this.max = max;
    this.n = 0;
    this.stride = stride;
    this.f = new Float32Array(max * stride);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.f, stride);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    names.forEach((n, i) => geometry.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    const m = (this.mesh = new THREE.Mesh(geometry, material));
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.renderOrder = order;
    group.add(m);
  }
  begin() {
    this.n = 0;
    return this;
  }
  /** Starts the next copy and returns where its numbers go. */
  next() {
    return this.stride * this.n++;
  }
  end() {
    this.mesh.visible = this.n > 0;
    this.mesh.geometry.instanceCount = this.n;
    if (this.n) this.buffer.needsUpdate = true;
  }
}

const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

// ---- displays -----------------------------------------------------------------------------------------------------------------------------------

/** The usual five by seven dots. Each letter is five columns, the lowest bit on top. */
const DOTS = {
  A: '7E1111117E',
  C: '3E41414122',
  D: '7F4141221C',
  E: '7F49494941',
  G: '3E41495A7A',
  H: '7F0808087F',
  I: '00417F4100',
  L: '7F40404040',
  M: '7F020C027F',
  N: '7F0408107F',
  O: '3E4141413E',
  R: '7F09192946',
  S: '4649494931',
  T: '01017F0101',
  W: '3F4038403F',
  X: '6314081463',
  Y: '0708700807',
  '-': '0808080808',
  '>': '0041221408',
};
function textTexture(rows, w = 96) {
  const d = new Uint8Array(w * rows.length * 9);
  rows.forEach((text, r) => {
    const x0 = floor((w - text.length * 6 + 1) / 2);
    [...text].forEach((ch, i) => {
      const g = DOTS[ch];
      if (g)
        for (let c = 0; c < 5; c++) {
          const bits = parseInt(g.slice(c * 2, c * 2 + 2), 16);
          for (let y = 0; y < 7; y++) if ((bits >> y) & 1) d[(r * 9 + y + 1) * w + x0 + i * 6 + c] = 255;
        }
    });
  });
  const t = new THREE.DataTexture(d, w, rows.length * 9, THREE.RedFormat);
  t.unpackAlignment = 1;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

// ---- the view -----------------------------------------------------------------------------------------------------------------------------------------

const CABIN_COLOUR = lin(0xffd3a0, 1.05),
  TRAIN_LIGHT = lin(0xffeed6);

export class TrafficView {
  constructor(traffic, kit) {
    this.traffic = traffic;
    this.now = traffic.pose();
    this.world = new THREE.Group();
    this.air = new THREE.Group();
    this.world.matrixAutoUpdate = this.air.matrixAutoUpdate = false;
    const text = U(textTexture(['RING LINE', 'NEXT > CISTERNS', 'MIND THE WEATHER']));
    const inside = { uText: text, uCabin: U(new THREE.Vector3(...CABIN_COLOUR)), uLamps: U(new THREE.Vector2(0.92, 3.25)) };
    this.cars = [true, false].map((nosed) => {
      const { model, solid, doors } = carModel(nosed),
        uniforms = { ...inside, uDoors: U(new THREE.Vector4(doors[0], doors[1], 0.72, 0)) },
        max = nosed ? 4 : 6,
        names = ['iP', 'iQ', 'iA', 'iB'];
      const body = new Fleet(model.geometry(), program(VEHICLE_VERT, VEHICLE_FRAG, uniforms), max, names, this.world),
        panes = new Fleet(
          paneModel(nosed).geometry(),
          program(GLASS_VERT, GLASS_FRAG, uniforms, { ...PREMULTIPLIED, side: THREE.DoubleSide }),
          max,
          names,
          this.air,
          62,
        );
      return { nosed, solid, all: model.i.length, body, panes };
    });
    this.glows = new Fleet(
      quad(),
      program(GLOW_VERT, GLOW_FRAG, {}, { ...PREMULTIPLIED, side: THREE.DoubleSide }),
      24,
      ['iA', 'iB', 'iC'],
      this.air,
      71,
    );
  }

  /** t: the moment to show, in seconds of game time; it may lie between two steps of the simulation. cam: {x, y, z}. */
  update(t, dt, cam) {
    const { now } = this;
    this.traffic.at(t, now);
    this._trains(now.trains, cam);
  }

  _trains(trains, cam) {
    const { cars, glows } = this;
    let near = 1e9;
    for (const c of cars) {
      c.body.begin();
      c.panes.begin();
    }
    glows.begin();
    for (const { id, cars: row, speed, doors } of trains) {
      row.forEach(({ p, q, dir, n }, i) => {
        const kind = cars[n === 0 || n === TRAIN.cars - 1 ? 0 : 1],
          last = n === TRAIN.cars - 1,
          d = Math.hypot(p[0] - cam.x, p[1] - cam.y, p[2] - cam.z);
        near = min(near, d);
        for (const fleet of [kind.body, kind.panes]) {
          const o = fleet.next(),
            f = fleet.f;
          f[o] = p[0];
          f[o + 1] = p[1];
          f[o + 2] = p[2];
          f[o + 3] = id * 0.37 + n * 0.11 + 0.05;
          if (last) {
            f[o + 4] = -q[2];
            f[o + 5] = q[3];
            f[o + 6] = q[0];
            f[o + 7] = -q[1];
          } else {
            f[o + 4] = q[0];
            f[o + 5] = q[1];
            f[o + 6] = q[2];
            f[o + 7] = q[3];
          } // the last car is a first car turned round: q times half a turn about y
          f[o + 8] = speed;
          f[o + 9] = f[o + 11] = 0;
          f[o + 10] = n === 0 ? 1 : last ? -1 : 0;
          f[o + 12] = f[o + 13] = f[o + 14] = f[o + 15] = 0;
          joint(row[i - 1], row[i], f, o + (last ? 14 : 12), last);
          joint(row[i + 1], row[i], f, o + 14, false);
          if (doors > 0 && !last && n !== 0)
            for (const [k, z] of [
              [9, 4.6],
              [11, -4.6],
            ])
              if (abs(p[2] + dir[2] * z) < 19.5) f[o + k] = doors; // only where there is a platform
        }
        const o = glows.next(),
          f = glows.f;
        for (let k = 0; k < 3; k++) {
          f[o + k] = p[k] - dir[k] * 8.6 + (k === 1 ? 2.5 : 0);
          f[o + 4 + k] = p[k] + dir[k] * 8.6 + (k === 1 ? 2.5 : 0);
          f[o + 8 + k] = TRAIN_LIGHT[k];
        }
        f[o + 3] = 9;
        f[o + 7] = 0.2;
        f[o + 11] = 0;
      });
      // the lamp that sweeps over the city: a line from the first car to the last
      const a = row[0],
        b = row[TRAIN.cars - 1];
      G.uMoveA.value[id].set(a.p[0], a.p[1] + 5, a.p[2], 42);
      G.uMoveB.value[id].set(b.p[0], b.p[1] + 5, b.p[2], 14);
      G.uMoveC.value[id].set(...TRAIN_LIGHT);
    }
    for (const c of cars) {
      c.body.mesh.geometry.setDrawRange(0, near < 150 ? c.all : c.solid);
      c.body.end();
      c.panes.end();
    }
    glows.end();
  }
}

/** Half the angle between a car and its neighbour, and how far the joint lies to the side: what the bellows have to bridge. Both in the car's own space. */
function joint(other, car, f, o, turned) {
  if (!other) return;
  const s = turned ? -1 : 1,
    dx = car.dir[0],
    dz = car.dir[2],
    ex = other.dir[0],
    ez = other.dir[2];
  f[o] = Math.asin(clamp(ex * dz - ez * dx, -1, 1)) / 2;
  const mx = (other.p[0] - car.p[0]) / 2,
    mz = (other.p[2] - car.p[2]) / 2;
  f[o + 1] = s * (mx * dz - mz * dx);
}

/** The glass of a car: one skin from sill to sill, cut out of the same curves as the shell. */
function paneModel(nosed) {
  const m = new Model(),
    S = stations(nosed),
    rows = S.map((z) => VAULT.map((_, k) => glassAt(z, nosed, k)));
  m.paint(0xffffff, 0);
  m.both(() =>
    m.skin(rows, {
      out: -1,
      mat: (r, k) => {
        let l = 0;
        for (let j = 1; j <= k; j++) {
          const a = rows[r][j - 1],
            b = rows[r][j];
          l += Math.hypot(b[0] - a[0], b[1] - a[1]);
        }
        return [0, S[r], l, VAULT[k][1]];
      },
    }),
  );
  return m;
}
