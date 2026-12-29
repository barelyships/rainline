// The top of the Spire: a table, a kettle, two chairs, Wren, and a sea of clouds with the sun coming up over it.
// Solid things live in `world`, clouds and shadows in `air`, like every other effect. Everything is placed around one point on the terrace.
import * as THREE from 'three';
import { G, U, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD } from './common.js';
import { objectMaterial } from './object-material.js';
import { Mould, loft, wire } from './swift.js';
import { TRI } from './sky.js';
import { rng } from '../core/rng.js';
import { clamp, damp, lerp, smoothstep, wrapPi, TAU } from '../core/m.js';

const { sin, cos, PI } = Math,
  H = PI / 2;
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d),
  ball = (r, a = 18, b = 12) => new THREE.SphereGeometry(r, a, b),
  rod = (r0, r1, h, n = 14) => new THREE.CylinderGeometry(r1, r0, h, n);
const turned = (pts, n = 28) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)),
    n,
  );

// attribute look: roughness, metalness, light of its own, thinness (how much sun comes through)
const WOOD = [0.7, 0, 0, 0],
  IRON = [0.45, 0.8, 0, 0],
  ENAMEL = [0.22, 0, 0, 0],
  BRASS = [0.3, 1, 0, 0],
  CLOTH = [0.9, 0, 0, 0.5],
  COAT = [0.42, 0, 0, 0.55],
  SKIN = [0.6, 0, 0, 0.35],
  HAIR = [0.55, 0, 0, 0.8];

// ---- the things on the terrace. Local frame: the table stands at the origin, the sun comes up along +Z ----------------------------

/** Folding garden chair, facing +Z: two crossed iron frames, wooden slats. */
function chair(m, x, z, yaw, tone) {
  const c = new Mould(),
    iron = { color: 0x2c3230, look: IRON },
    slat = { color: tone, look: WOOD };
  for (const s of [-1, 1]) {
    c.add(
      wire(
        [
          [s * 0.205, 0.0, 0.205],
          [s * 0.205, 0.46, -0.13],
          [s * 0.205, 0.62, -0.2],
          [s * 0.205, 0.86, -0.245],
        ],
        0.0095,
        7,
      ),
      iron,
    );
    c.add(
      wire(
        [
          [s * 0.185, 0.0, -0.235],
          [s * 0.185, 0.45, 0.185],
        ],
        0.0095,
        7,
      ),
      iron,
    );
  }
  for (const [y, q, w] of [
    [0.075, 0.15, 0.205],
    [0.1, -0.142, 0.185],
    [0.455, 0.186, 0.185],
  ])
    c.add(rod(0.0075, 0.0075, w * 2, 7), { ...iron, at: [0, y, q], turn: [0, 0, H] });
  for (let i = 0; i < 6; i++) c.add(box(0.43, 0.016, 0.052), { ...slat, at: [0, 0.468, 0.175 - i * 0.064] });
  for (const [y, q] of [
    [0.8, -0.226],
    [0.7, -0.207],
  ])
    c.add(box(0.43, 0.062, 0.015), { ...slat, at: [0, y, q], turn: [-0.19, 0, 0] });
  put(m, c, x, 0, z, yaw);
}
function put(m, part, x, y, z, yaw = 0) {
  const g = part.build();
  g.rotateY(yaw).translate(x, y, z);
  const base = m.p.length / 3;
  for (const [k, a] of [
    ['p', 'position'],
    ['n', 'normal'],
    ['c', 'color'],
    ['k', 'look'],
  ])
    for (const v of g.attributes[a].array) m[k].push(v);
  for (let i = 0; i < g.attributes.position.count; i++) m.b.push(0);
  for (const i of g.index.array) m.i.push(base + i);
}

function mug(m, x, y, z, c, yaw) {
  const t = new Mould(),
    o = { color: c, look: ENAMEL };
  t.add(
    turned([
      [0, 0.003],
      [0.034, 0.003],
      [0.039, 0.01],
      [0.04, 0.078],
      [0.042, 0.082],
      [0.0375, 0.08],
      [0.036, 0.066],
    ]),
    o,
  );
  t.add(rod(0.0365, 0.0365, 0.002, 24), { color: 0x4a1f08, look: [0.08, 0, 0, 0], at: [0, 0.066, 0] });
  t.add(
    wire(
      [
        [0.038, 0.064, 0],
        [0.062, 0.06, 0],
        [0.066, 0.04, 0],
        [0.056, 0.022, 0],
        [0.038, 0.02, 0],
      ],
      0.005,
      7,
    ),
    o,
  );
  t.add(
    turned([
      [0.0405, 0.08],
      [0.0425, 0.082],
      [0.0415, 0.0845],
    ]),
    { color: 0x23313a, look: ENAMEL },
  );
  put(m, t, x, y, z, yaw);
}

function furniture() {
  const m = new Mould(),
    iron = { color: 0x343b39, look: IRON },
    T = 0.72;
  // table: enamel top, one leg, three feet
  m.add(
    turned(
      [
        [0, T - 0.026],
        [0.335, T - 0.026],
        [0.352, T - 0.018],
        [0.352, T - 0.004],
        [0.345, T],
        [0, T],
      ],
      44,
    ),
    { color: 0x8fa394, look: [0.28, 0, 0, 0] },
  );
  m.add(rod(0.021, 0.019, T - 0.05), { ...iron, at: [0, T / 2, 0] });
  m.add(
    turned([
      [0.05, T - 0.075],
      [0.09, T - 0.028],
      [0, T - 0.026],
    ]),
    iron,
  );
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    m.add(
      wire(
        [
          [0, 0.21, 0],
          [sin(a) * 0.1, 0.16, cos(a) * 0.1],
          [sin(a) * 0.2, 0.05, cos(a) * 0.2],
          [sin(a) * 0.29, 0.012, cos(a) * 0.29],
        ],
        0.012,
        8,
      ),
      iron,
    );
  }
  // a brass spirit stove with a small flame, and the kettle on it
  const kx = -0.02,
    kz = 0.1,
    S = T + 0.075,
    teal = { color: 0x2f6a6c, look: ENAMEL };
  m.add(
    turned([
      [0, T + 0.001],
      [0.05, T + 0.001],
      [0.052, T + 0.028],
      [0.022, T + 0.036],
      [0.018, T + 0.046],
      [0, T + 0.046],
    ]),
    { color: 0xc79a4b, look: BRASS, at: [kx, 0, kz] },
  );
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    m.add(
      wire(
        [
          [kx + sin(a) * 0.052, T, kz + cos(a) * 0.052],
          [kx + sin(a) * 0.058, S - 0.008, kz + cos(a) * 0.058],
          [kx + sin(a) * 0.028, S, kz + cos(a) * 0.028],
        ],
        0.0035,
        6,
      ),
      { color: 0xc79a4b, look: BRASS },
    );
  }
  m.add(new THREE.ConeGeometry(0.012, 0.026, 10), { color: 0xff8a3a, look: [1, 0, 2.2, 0], at: [kx, T + 0.058, kz] });
  m.add(
    turned(
      [
        [0, S],
        [0.07, S],
        [0.092, S + 0.014],
        [0.1, S + 0.045],
        [0.093, S + 0.085],
        [0.066, S + 0.116],
        [0.046, S + 0.124],
      ],
      36,
    ),
    { ...teal, at: [kx, 0, kz] },
  );
  m.add(
    turned(
      [
        [0.048, S + 0.122],
        [0.044, S + 0.132],
        [0.016, S + 0.141],
        [0.007, S + 0.146],
        [0.011, S + 0.156],
        [0.009, S + 0.164],
        [0, S + 0.166],
      ],
      24,
    ),
    { ...teal, at: [kx, 0, kz] },
  );
  m.add(
    wire(
      [
        [kx + 0.085, S + 0.04, kz],
        [kx + 0.118, S + 0.058, kz],
        [kx + 0.133, S + 0.09, kz],
        [kx + 0.152, S + 0.113, kz],
      ],
      [0.021, 0.016, 0.012, 0.01],
      10,
    ),
    teal,
  );
  m.add(
    wire(
      [
        [kx - 0.074, S + 0.098, kz],
        [kx - 0.082, S + 0.17, kz],
        [kx - 0.04, S + 0.212, kz],
        [kx + 0.04, S + 0.212, kz],
        [kx + 0.082, S + 0.17, kz],
        [kx + 0.074, S + 0.098, kz],
      ],
      0.0042,
      7,
    ),
    { color: 0x23272a, look: IRON },
  );
  m.add(rod(0.0095, 0.0095, 0.085, 12), { color: 0x7a4a26, look: WOOD, at: [kx, S + 0.214, kz], turn: [0, 0, H] });
  mug(m, 0.19, T, -0.1, 0xe4ddcb, 0.9);
  m.add(
    turned([
      [0, T + 0.002],
      [0.05, T + 0.002],
      [0.075, T + 0.01],
      [0.077, T + 0.013],
      [0.05, T + 0.005],
      [0, T + 0.005],
    ]),
    { color: 0xe4ddcb, look: ENAMEL, at: [-0.2, 0, -0.13] },
  );
  for (const [x, z, a] of [
    [-0.215, -0.135, 0.3],
    [-0.185, -0.12, 1.2],
  ])
    m.add(rod(0.021, 0.021, 0.008, 16), { color: 0xb9854a, look: WOOD, at: [x, T + 0.011 + a * 0.004, z], turn: [0.06, 0, 0.05] });
  chair(m, -0.72, -0.1, 0.16, 0x9a7148);
  chair(m, 0.74, -0.1, -0.2, 0x9a7148);
  // coat rack: a pole with four hooks, a sou'wester, and one hook free
  const rx = -1.62,
    rz = -0.42,
    wood = { color: 0x6a4327, look: WOOD };
  m.add(rod(0.021, 0.017, 1.7, 12), { ...wood, at: [rx, 0.86, rz] });
  m.add(ball(0.03), { ...wood, at: [rx, 1.735, rz] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4,
      s = sin(a),
      c = cos(a);
    m.add(
      wire(
        [
          [rx, 0.24, rz],
          [rx + s * 0.13, 0.17, rz + c * 0.13],
          [rx + s * 0.24, 0.02, rz + c * 0.24],
        ],
        0.013,
        7,
      ),
      wood,
    );
    m.add(
      wire(
        [
          [rx, 1.52, rz],
          [rx + s * 0.07, 1.5, rz + c * 0.07],
          [rx + s * 0.13, 1.56, rz + c * 0.13],
          [rx + s * 0.125, 1.635, rz + c * 0.125],
        ],
        0.009,
        7,
      ),
      wood,
    );
  }
  {
    const a = 0.4 + H,
      s = sin(a),
      c = cos(a);
    m.add(
      turned(
        [
          [0, 0.105],
          [0.055, 0.098],
          [0.088, 0.068],
          [0.098, 0.015],
          [0.135, -0.018],
          [0.175, -0.052],
          [0.172, -0.055],
          [0.095, 0.004],
        ],
        30,
      ),
      { color: 0xd9a51d, look: COAT, at: [rx + s * 0.13, 1.6, rz + c * 0.13], turn: [0.22, 0.5, 0.16], scale: [0.92, 1, 1.12] },
    );
  }
  // umbrella, rolled up, leaning on the rack
  {
    const u = new Mould(),
      n = 16,
      row = (y, r, k) =>
        Array.from({ length: n }, (_, i) => {
          const a = (-i / n) * TAU,
            q = r * (1 + k * sin(a * 4 + y * 5));
          return [cos(a) * q, y, sin(a) * q];
        });
    u.add(
      loft([row(0.07, 0.008, 0), row(0.1, 0.017, 0.1), row(0.35, 0.026, 0.22), row(0.62, 0.032, 0.25), row(0.71, 0.02, 0.2), row(0.73, 0.01, 0)]),
      { color: 0x5d2320, look: CLOTH },
    );
    u.add(rod(0.006, 0.006, 0.92, 8), { color: 0x2b2b2b, look: IRON, at: [0, 0.46, 0] });
    u.add(rod(0.003, 0.006, 0.07, 8), { color: 0xc79a4b, look: BRASS, at: [0, 0.035, 0] });
    u.add(
      wire(
        [
          [0, 0.76, 0],
          [0, 0.93, 0],
          [0.012, 0.975, 0],
          [0.042, 0.99, 0],
          [0.07, 0.972, 0],
          [0.078, 0.935, 0],
        ],
        0.0095,
        9,
      ),
      { color: 0x8a5a30, look: WOOD },
    );
    const g = u.build();
    g.rotateZ(0.2).rotateY(0.9);
    const w = new Mould();
    w.p = [...g.attributes.position.array];
    w.n = [...g.attributes.normal.array];
    w.c = [...g.attributes.color.array];
    w.k = [...g.attributes.look.array];
    w.b = Array(g.attributes.position.count).fill(0);
    w.i = [...g.index.array];
    put(m, w, rx + 0.17, 0.0, rz + 0.12);
  }
  return m.build();
}

// ---- Wren ------------------------------------------------------------------------------------------------------------------------

const NECK = [0, 1.045, -0.005]; // where the head turns

/** An old woman in a raincoat, sitting, seen from behind. Bones: 1 = the body, which breathes, 2 = the head. */
function wrenGeometry() {
  const m = new Mould(),
    r = rng('wren'),
    n = 40,
    YELLOW = 0xdca31a,
    body = { color: YELLOW, look: COAT, bone: 1 };
  // coat: rings from the hem to the collar, with folds that grow downwards
  const ring = (y, w, d, z, fold, k = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = (-i / n) * TAU,
        c = cos(a),
        s = sin(a),
        sq = 1 / Math.pow(Math.abs(c) ** 2.5 + Math.abs(s) ** 2.5, 0.4),
        f = 1 + fold * (0.6 * sin(a * 7 + y * 9 + k) + 0.4 * sin(a * 13 - y * 14));
      return [c * w * sq * f, y, z + s * d * sq * f];
    });
  const crease = (v, nn, c) => {
    const k = 0.9 + 0.1 * sin(v.x * 61 + v.y * 23) * sin(v.y * 47 - v.z * 31);
    for (let a = 0; a < 3; a++) c[a] *= k;
  };
  m.add(
    loft([
      ring(0.3, 0.262, 0.225, 0.015, 0.06),
      ring(0.4, 0.252, 0.215, 0.01, 0.05),
      ring(0.5, 0.228, 0.185, 0.0, 0.036, 1),
      ring(0.6, 0.206, 0.158, -0.012, 0.03, 1),
      ring(0.7, 0.197, 0.142, -0.018, 0.024, 2),
      ring(0.8, 0.2, 0.136, -0.016, 0.018, 2),
      ring(0.88, 0.203, 0.128, -0.01, 0.012, 3),
      ring(0.935, 0.19, 0.115, -0.006, 0.01),
      ring(0.975, 0.15, 0.098, -0.004, 0.008),
      ring(1.005, 0.1, 0.082, -0.002, 0.006),
      ring(1.02, 0.074, 0.07, 0, 0),
    ]),
    { ...body, shade: crease },
  );
  // sleeves, elbows on her lap, both hands around a mug
  for (const s of [-1, 1]) {
    m.add(
      wire(
        [
          [s * 0.15, 0.945, -0.006],
          [s * 0.198, 0.9, -0.004],
          [s * 0.232, 0.8, 0.004],
          [s * 0.246, 0.69, 0.04],
          [s * 0.226, 0.655, 0.105],
          [s * 0.16, 0.69, 0.19],
          [s * 0.085, 0.722, 0.245],
        ],
        [0.058, 0.07, 0.064, 0.06, 0.06, 0.052, 0.05],
        14,
      ),
      { ...body, shade: crease },
    );
    m.add(ball(0.03), { color: 0xc99a7c, look: SKIN, bone: 1, at: [s * 0.045, 0.735, 0.268], scale: [1, 1.15, 0.9] });
  }
  {
    const t = new Mould();
    mug(t, 0, 0, 0, 0x3f6a72, 0);
    const g = t.build().translate(0, 0.7, 0.275),
      base = m.p.length / 3;
    m.p.push(...g.attributes.position.array);
    m.n.push(...g.attributes.normal.array);
    m.c.push(...g.attributes.color.array);
    m.k.push(...g.attributes.look.array);
    for (let i = 0; i < g.attributes.position.count; i++) m.b.push(1);
    for (const i of g.index.array) m.i.push(base + i);
  }
  // the hood lies on her back, a soft roll that ends in a point
  {
    const rows = [],
      N = 22;
    for (let i = 0; i <= N; i++) {
      const u = i / N,
        a = lerp(-0.3, PI + 0.3, u),
        back = Math.max(0, sin(a)),
        R = 0.026 + 0.03 * back + 0.004 * sin(a * 9),
        cx = cos(a) * (0.088 + 0.016 * back),
        cz = -0.004 - back * 0.098,
        cy = 1.012 - 0.03 * back;
      rows.push(
        Array.from({ length: 12 }, (_, k) => {
          const b = (-k / 12) * TAU,
            out = cos(b) * R * (1 + 0.45 * back),
            up = sin(b) * R * (1 + 0.55 * back) - Math.max(0, -sin(b)) * 0.055 * back ** 3;
          return [cx + cos(a) * out, cy + up, cz - sin(a) * out];
        }),
      );
    }
    m.add(loft(rows), { ...body, shade: crease });
  }
  // legs in dark trousers, rubber boots side by side
  for (const s of [-1, 1]) {
    m.add(
      wire(
        [
          [s * 0.095, 0.5, -0.04],
          [s * 0.098, 0.515, 0.16],
          [s * 0.098, 0.505, 0.36],
          [s * 0.095, 0.4, 0.42],
          [s * 0.092, 0.22, 0.4],
        ],
        [0.085, 0.078, 0.066, 0.06, 0.055],
        12,
      ),
      { color: 0x2b3440, look: CLOTH },
    );
    m.add(
      loft(
        [
          [0.235, 0.064, 0.064, 0.398],
          [0.2, 0.061, 0.062, 0.398],
          [0.1, 0.051, 0.058, 0.4],
          [0.055, 0.05, 0.085, 0.425],
          [0.012, 0.05, 0.112, 0.448],
          [0, 0.048, 0.108, 0.448],
        ].map(([y, w, d, z]) =>
          Array.from({ length: 18 }, (_, i) => {
            const a = (-i / 18) * TAU;
            return [s * 0.09 + cos(a) * w, y, z + sin(a) * d];
          }),
        ),
      ),
      { color: 0x24443a, look: [0.35, 0, 0, 0] },
    );
  }
  // head: a simple, quiet shape; the light behind it does the rest
  const hd = { bone: 2 },
    skin = { ...hd, color: 0xc99a7c, look: SKIN },
    O = (x, y, z) => [x, y - NECK[1], z - NECK[2]];
  m.add(rod(0.047, 0.042, 0.1, 18), { ...skin, at: O(0, 1.045, -0.004), turn: [0.18, 0, 0] });
  m.add(ball(0.076, 28, 20), { ...skin, at: O(0, 1.165, 0.014), scale: [0.93, 1.22, 1.06] });
  m.add(ball(0.05, 20, 14), { ...skin, at: O(0, 1.108, 0.046), scale: [0.92, 0.8, 0.95] });
  m.add(
    loft(
      [
        [1.186, 0.0045, 0.006, 0.09],
        [1.162, 0.0085, 0.01, 0.098],
        [1.146, 0.0125, 0.013, 0.101],
        [1.139, 0.0095, 0.009, 0.095],
      ].map(([y, w, d, z]) =>
        Array.from({ length: 10 }, (_, i) => {
          const a = (-i / 10) * TAU;
          return O(cos(a) * w, y, z + sin(a) * d);
        }),
      ),
    ),
    skin,
  );
  for (const s of [-1, 1]) m.add(ball(0.017, 12, 10), { ...skin, at: O(s * 0.071, 1.148, 0.002), scale: [0.45, 1.25, 0.8] });
  // hair, combed back into a bun, with the strands that never obey
  const grey = (v, _, c) => {
    const t = 0.72 + 0.34 * sin(Math.atan2(v.x, v.z + 0.12) * 34 + v.y * 40) ** 2;
    for (let a = 0; a < 3; a++) c[a] *= t;
  };
  m.add(ball(0.0825, 36, 26), { ...hd, color: 0xb9b4ac, look: HAIR, at: O(0, 1.173, 0.004), scale: [0.965, 1.17, 1.02], shade: grey });
  {
    const cap = O(0, 1.187, -0.012);
    m.add(ball(0.081, 30, 20), { ...hd, color: 0xbdb8b0, look: HAIR, at: cap, scale: [1.0, 1.1, 1.0], shade: grey });
  }
  {
    const rows = [],
      N = 60;
    for (let i = 0; i <= N; i++) {
      const u = i / N,
        a = u * TAU * 2.6,
        R = lerp(0.031, 0.006, u),
        h = lerp(0, 0.03, u);
      rows.push([cos(a) * R, sin(a) * R, -h]);
    }
    m.add(
      wire(
        rows,
        rows.map((_, i) => lerp(0.0165, 0.01, i / N)),
        9,
      ),
      { ...hd, color: 0xc4bfb7, look: HAIR, at: O(0, 1.226, -0.082), turn: [0.42, 0, 0], shade: grey },
    );
  }
  m.add(rod(0.0022, 0.0022, 0.15, 6), { ...hd, color: 0xc79a4b, look: BRASS, at: O(0.004, 1.228, -0.098), turn: [0.3, 0, 1.15] });
  m.add(ball(0.0055, 10, 8), { ...hd, color: 0xb8402c, look: ENAMEL, at: O(0.072, 1.259, -0.108) });
  for (let i = 0; i < 26; i++) {
    const nape = i < 12,
      a = nape ? PI + r.range(-0.9, 0.9) : r() * TAU,
      s = sin(a),
      c = cos(a),
      y0 = nape ? r.range(1.085, 1.115) : 1.226 + c * 0.02,
      L = r.range(0.025, 0.06),
      pts = nape
        ? [
            [s * 0.066, y0 + 0.012, c * 0.07],
            [s * 0.078, y0 - 0.004, c * 0.084],
            [s * (0.08 + L * 0.3) + r.range(-0.01, 0.01), y0 - L * 0.8, c * 0.088],
          ]
        : [
            [s * 0.034, y0, -0.09],
            [s * (0.046 + L * 0.4), y0 + L * 0.35 * c, -0.098 - L * 0.4],
            [s * (0.05 + L * 0.7), y0 + L * 0.5 * c + r.range(-0.01, 0.01), -0.1 - L * 0.7],
          ];
    m.add(
      wire(
        pts.map((p) => O(...p)),
        [0.0009, 0.0007, 0.0003],
        3,
      ),
      { ...hd, color: 0xd8d3ca, look: [0.5, 0, 0, 1] },
    );
  }
  return m.build();
}

/** Lit by the sky and, from behind, by the sun: thin things glow, edges burn. */
function sunlit(o = {}) {
  return objectMaterial({
    vertexColors: true,
    wet: 0,
    side: THREE.DoubleSide,
    vertHead: 'in vec4 look; out vec4 vLook;' + (o.vertHead ?? ''),
    vert: 'vLook = look;' + (o.vert ?? ''),
    fragHead: 'in vec4 vLook;',
    bones: o.bones,
    frag: 'rough = vLook.x; metal = vLook.y; emi += alb * vLook.z;' + (o.frag ?? ''),
    final: /* glsl */ `
  float facing = saturate(dot(V, -uSunDir) * 0.5 + 0.5), rim = pow(1.0 - nv, 3.2) * saturate(dot(N, uSunDir) + 0.55);
  vec3 HV = normalize(V + uSunDir); float e = 2.0 / max(pow(rough, 4.0), 0.004);
  col += uSunCol * (mix(vec3(0.7), alb, 0.55) * rim * (0.25 + 1.1 * vLook.w) * facing + alb * vLook.w * 0.16 * pow(facing, 3.0) + mix(vec3(0.04), alb, metal) * pow(saturate(dot(N, HV)), e) * (e + 2.0) * 0.06 * saturate(dot(N, uSunDir) * 4.0));`,
  });
}

// ---- shadows: with the sun five degrees up they are eleven times as long as things are tall ---------------------------------------------

/** The same mesh again, pressed flat onto the terrace along the light. Its depth depends only on the pixel, so where it overlaps itself it darkens only once. */
function shadowOf(geometry, source, floor, bones) {
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...G,
      uFloor: floor,
      uM: U(new THREE.Matrix4()),
      uInvVP: U(new THREE.Matrix4()),
      uVP: U(new THREE.Matrix4()),
      ...(bones ? { uBones: source.material.uniforms.uBones } : {}),
    },
    defines: bones ? { BONES: bones } : {},
    transparent: true,
    depthWrite: true,
    depthFunc: THREE.LessDepth,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 position; uniform mat4 viewMatrix, projectionMatrix, uM; uniform vec4 uFloor; out vec3 vW;
#ifdef BONES
in vec4 skinIndex; uniform mat4 uBones[BONES];
#endif
void main() {
  vec4 p = vec4(position, 1.0);
#ifdef BONES
  p = uBones[int(skinIndex.x)] * p;
#endif
  vec3 w = (uM * p).xyz; w -= uSunDir * (w.y - uFloor.y) / max(uSunDir.y, 0.03); vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 vW; out vec4 fragColor; uniform vec4 uFloor; uniform mat4 uInvVP, uVP;
void main() {
  vec4 q = uInvVP * vec4(gl_FragCoord.xy / uRes * 2.0 - 1.0, 1.0, 1.0); vec3 d = q.xyz / q.w - uCam; float t = (uFloor.y + 0.012 - uCam.y) / d.y; if (t <= 0.0) discard; vec4 c = uVP * vec4(uCam + d * t, 1.0); gl_FragDepth = c.z / c.w * 0.5 + 0.5;
  float away = length(vW.xz - uFloor.xz), k = smoothstep(uFloor.w, uFloor.w * 0.35, away) * uSkyP.z; fragColor = vec4(mix(vec3(1.0), vec3(0.40, 0.50, 0.68), k), 1.0);
}`,
  });
  const x = new THREE.Mesh(geometry, m);
  x.frustumCulled = false;
  x.matrixAutoUpdate = false;
  x.renderOrder = 53;
  x.onBeforeRender = (_, __, cam) => {
    const u = m.uniforms;
    u.uM.value.copy(source.matrixWorld);
    u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    u.uInvVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    m.uniformsNeedUpdate = true;
  };
  return x;
}

// ---- the sea of clouds -------------------------------------------------------------------------------------------------------------------

/** A field of billows, traced per pixel: the ray walks down to it, soaks in a little, and the light comes in flat over the tops. */
function cloudSea() {
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G, uInvVP: U(new THREE.Matrix4()), uVP: U(new THREE.Matrix4()) },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `${GLSL_HEAD}
in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec2 vUv; out vec4 fragColor; uniform mat4 uInvVP, uVP;
${GLSL_WORLD}
const float LOW = 14.0, HIGH = 30.0;
/** Height of the cloud tops. Billows: smooth noise folded at its middle has round tops and sharp creases. */
float tops(vec2 p, float lod) {
  p += vec2(uTime * 1.6, uTime * 0.7); vec2 a = textureLod(uNoise, p * 0.00071, lod - 2.2).rg, b = textureLod(uNoise, p * 0.0043 + 0.37 + (a - 0.5) * 0.09, lod).rg;
  float swell = smoothstep(0.22, 0.88, a.r); return uCloud.y - 10.0 + 22.0 * swell * swell + 15.0 * abs(a.g * 2.0 - 1.0) * (0.45 + swell) + 6.0 * abs(b.r * 2.0 - 1.0) + 1.8 * b.g;
}
void main() {
  if (uSkyP.z < 0.01) discard; vec4 q = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 d = normalize(q.xyz / q.w - uCam); float top = uCloud.y + HIGH; if (d.y > -0.0015 && uCam.y > top) discard;
  float t = uCam.y > top ? (top - uCam.y) / d.y : 0.0, far = 7000.0, end = d.y < -0.0015 ? min(far, (uCloud.y - LOW - uCam.y) / d.y) : (uCam.y > top ? 0.0 : 260.0); if (t >= far) discard;
  float slope = max(0.10, -d.y), jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), lod = 0.0, gap = 0.0; vec3 p = uCam + d * t; bool hit = false;
  for (int i = 0; i < 22; i++) { lod = log2(max(t, 60.0) * 0.0045); p = uCam + d * t; gap = p.y - tops(p.xz, lod); if (gap < 0.0) { hit = true; break; } t += max(gap * 0.62 / slope, 0.35 + t * 0.012) * (0.90 + 0.2 * jit); if (t > end) break; }
  if (!hit && t < far && d.y < -0.0015) hit = true; if (!hit) discard; t = min(t, far); p = uCam + d * t;
  // step back to the surface, then look at its shape
  lod = log2(max(t, 60.0) * 0.0045); float back = clamp(-gap / slope * 0.5, 0.0, t * 0.02 + 3.0); t -= back; p -= d * back; float e = 1.4 + t * 0.006, h = tops(p.xz, lod), hx = tops(p.xz + vec2(e, 0.0), lod), hz = tops(p.xz + vec2(0.0, e), lod); vec3 N = normalize(vec3(h - hx, e * 0.9, h - hz));
  // the sun is low: every hill throws a long soft shadow, and the light that grazes a top bleeds through it
  float occ = 0.0; for (int i = 0; i < 5; i++) { float s = 9.0 * pow(2.1, float(i)) * (0.8 + 0.4 * jit); vec3 r = p + uSunDir * s; occ = max(occ, (tops(r.xz, lod + 0.7) - r.y - 1.0) / (3.0 + s * 0.055)); }
  float sun = exp(-max(occ, 0.0) * 1.15), nl = dot(N, uSunDir), wrap = saturate(nl * 0.62 + 0.38), rel = saturate((h - uCloud.y + LOW) / (LOW + HIGH)), toward = saturate(dot(d, uSunDir)), az = saturate(dot(normalize(d.xz), normalize(uSunDir.xz)) * 0.5 + 0.5);
  float grain = 0.90 + 0.20 * textureLod(uNoise, p.xz * 0.019 + uTime * 0.0006, max(lod + 1.6, 0.0)).g;
  vec3 shade = mix(vec3(0.115, 0.135, 0.270), vec3(0.300, 0.300, 0.440), rel) * (0.75 + 0.35 * N.y), warm = uSunCol * vec3(0.30, 0.36, 0.50);
  vec3 c = shade * grain + warm * sun * wrap * (0.55 + 0.75 * rel) * grain + uSunCol * vec3(0.20, 0.17, 0.15) * sun * pow(toward, 5.0) * (0.35 + rel) * pow(1.0 - saturate(dot(N, -d)), 1.5);
  c += vec3(0.50, 0.24, 0.16) * 0.22 * pow(az, 3.0) * (1.0 - sun) * rel; // glow handed on from cloud to cloud
  // far away it melts into the light on the horizon
  vec3 haze = sky(normalize(vec3(d.x, 0.012, d.z)), 2.0); float f = 1.0 - exp(-pow(t / 2600.0, 1.25)); c = mix(c, haze, f);
  float soft = uCam.y > top ? 1.0 : smoothstep(0.0, 26.0, t); vec4 clip = uVP * vec4(p, 1.0); gl_FragDepth = min(clip.z / clip.w * 0.5 + 0.5, 0.99999); float a = uSkyP.z * mix(0.85, 1.0, soft) * (1.0 - smoothstep(0.90, 1.0, t / far) * smoothstep(-0.02, 0.0, d.y)); fragColor = vec4(c * a, a);
}`,
  });
  const x = new THREE.Mesh(TRI, m);
  x.frustumCulled = false;
  x.matrixAutoUpdate = false;
  x.renderOrder = 52;
  x.onBeforeRender = (_, __, cam) => {
    const u = m.uniforms;
    u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    u.uInvVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    m.uniformsNeedUpdate = true;
  };
  return x;
}

/** Real swifts, a long way off, hunting over the clouds. */
function flock() {
  const n = 17,
    g = new THREE.InstancedBufferGeometry(),
    r = rng('flock');
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.32, 0, 0, -0.34, 1, 0, -0.42, 0, 0, 0.32, 0, 0, -0.34, -1, 0, -0.42], 3));
  g.setAttribute(
    'aR',
    new THREE.InstancedBufferAttribute(
      Float32Array.from({ length: n * 4 }, () => r()),
      4,
    ),
  );
  g.instanceCount = n;
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G, uAt: U(new THREE.Vector3()) },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 position; in vec4 aR; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uAt; out float vA;
void main() {
  float t = uTime * (0.10 + 0.05 * aR.x) + aR.y * 6.28, R = 34.0 + 46.0 * aR.z; vec3 c = uAt + normalize(vec3(uSunDir.x, 0.0, uSunDir.z)) * 150.0 + vec3(0.0, 9.0 + 16.0 * aR.w + sin(t * 2.3 + aR.x * 9.0) * 5.0, 0.0);
  vec3 o = vec3(cos(t) * R, 0.0, sin(t) * R * 0.7), f = normalize(vec3(-sin(t), 0.12 * cos(t * 2.3), cos(t) * 0.7)), s = normalize(vec3(f.z, 0.0, -f.x)); float beat = sin(uTime * 34.0 + aR.x * 40.0) * smoothstep(-0.2, 0.5, sin(uTime * 1.7 + aR.w * 30.0)), up = abs(position.x) * (0.16 + 0.55 * beat);
  vec3 w = c + o + (s * position.x * 0.9 + vec3(0.0, up, 0.0) + s * 0.0 + f * position.z) * 0.62 + vec3(0.0, -0.45 * position.x * s.y, 0.0); vA = uSkyP.z; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: `${GLSL_HEAD}in float vA; out vec4 fragColor; void main() { fragColor = vec4(0.055, 0.045, 0.060, 0.85 * vA); }`,
  });
  const x = new THREE.Mesh(g, m);
  x.frustumCulled = false;
  x.matrixAutoUpdate = false;
  x.renderOrder = 54;
  return x;
}

// ---- all together ------------------------------------------------------------------------------------------------------------------------------

export class Finale {
  /**
   * p: [x, y, z], the spot on the terrace where the table stands. yaw: which way the chairs look (0 = +Z); null = towards the sunrise, wherever that is.
   * reach: metres of level floor behind the table, for the long shadows.
   */
  constructor(p, yaw = null, reach = 7) {
    Object.assign(this, { p, yaw, reach, seen: -1, turn: 0, tilt: 0, breath: 0, e: new THREE.Euler(0, 0, 0, 'YXZ') });
    this.world = new THREE.Group();
    this.air = new THREE.Group();
    this.set = new THREE.Group();
    this.set.position.set(...p);
    this.world.add(this.set);
    const things = new THREE.Mesh(furniture(), sunlit()),
      wren = (this.wren = new THREE.Mesh(wrenGeometry(), sunlit({ bones: 3 })));
    wren.position.set(-0.72, 0.0, -0.1);
    wren.rotation.y = 0.16;
    for (const x of [things, wren]) {
      x.frustumCulled = false;
      this.set.add(x);
    }
    this.bones = wren.material.uniforms.uBones.value;
    this.floor = U(new THREE.Vector4(p[0], p[1], p[2], reach));
    this.shades = [shadowOf(things.geometry, things, this.floor, 0), shadowOf(wren.geometry, wren, this.floor, 3)];
    this.sea = cloudSea();
    this.birds = flock();
    this.birds.material.uniforms.uAt.value.set(...p);
    this.air.add(...this.shades, this.sea, this.birds);
    /** Where the swift comes to rest: the back of the empty chair. */
    this.perch = { p: [0, 0, 0], face: [0, 0, -1] };
    this._place(yaw ?? 0);
    /** For whoever draws steam: the spout, her mug, and yours. */
    this.steam = [
      { at: [0.135, 0.915, 0.1], r: 0.016, h: 0.55, i: 0.9 },
      { at: [-0.66, 0.79, 0.19], r: 0.022, h: 0.26, i: 0.45 },
      { at: [0.19, 0.8, -0.1], r: 0.022, h: 0.26, i: 0.45 },
    ].map((s) => ({ p: this.point(s.at), r: s.r, h: s.h, i: s.i, at: s.at }));
  }
  /** A place in the scene's own frame, in the world. */
  point([x, y, z], out = [0, 0, 0]) {
    const c = cos(this.set.rotation.y),
      s = sin(this.set.rotation.y);
    out[0] = this.p[0] + x * c + z * s;
    out[1] = this.p[1] + y;
    out[2] = this.p[2] - x * s + z * c;
    return out;
  }
  _place(yaw) {
    this.set.rotation.y = yaw;
    this.set.updateMatrixWorld(true);
    const e = -0.2,
      bx = 0.74 - 0.245 * sin(e),
      bz = -0.1 - 0.245 * cos(e);
    this.point([bx, 0.866, bz], this.perch.p);
    this.perch.face[0] = -sin(yaw + e);
    this.perch.face[2] = -cos(yaw + e);
    for (const s of this.steam ?? []) this.point(s.at, s.p);
  }

  /** eye: where the player's eyes are. above 0..1: how far the clouds are below. */
  update(dt, now, { eye, above }) {
    const near = Math.hypot(eye.x - this.p[0], eye.y - this.p[1], eye.z - this.p[2]);
    this.world.visible = near < 260;
    for (const s of this.shades) s.visible = above > 0.2 && near < 120;
    this.sea.visible = above > 0.01;
    this.birds.visible = above > 0.3;
    if (!this.world.visible) return;
    if (this.yaw === null && above > 0.01) this._place(Math.atan2(G.uSunDir.value.x, G.uSunDir.value.z));
    // she hears you, takes her time, looks round, and goes back to the sunrise
    if (near < 8 && above > 0.5) this.seen = this.seen < 0 ? 0 : this.seen + dt;
    else if (near > 14) this.seen = -1;
    const t = this.seen,
      w = this.wren,
      yaw = this.set.rotation.y + w.rotation.y,
      head = this.point([-0.72, 1.15, -0.1], (this._head ??= [0, 0, 0])),
      dx = eye.x - head[0],
      dz = eye.z - head[2],
      glance =
        t < 0
          ? 0
          : smoothstep(1.4, 1.9, t) * (1 - smoothstep(7.5, 8.2, t)) + 0.55 * smoothstep(15, 15.5, t % 24) * (1 - smoothstep(18.5, 19, t % 24));
    const to = clamp(wrapPi(Math.atan2(dx, dz) - yaw), -1.22, 1.22) * glance;
    this.turn = damp(this.turn, to, 1.7, dt);
    this.tilt = damp(this.tilt, 0.1 * glance + 0.03 * sin(now * 0.21), 1.4, dt);
    this.breath += (dt * TAU) / 5.2;
    const b = sin(this.breath),
      B = this.bones;
    B[0].identity();
    B[1].makeScale(1 + 0.004 * b, 1 + 0.0045 * b, 1 + 0.012 * b);
    this.e.set(0.07 + 0.012 * b, this.turn, -this.tilt * Math.sign(this.turn || 1) * 0.7);
    B[2].makeRotationFromEuler(this.e);
    B[2].setPosition(NECK[0], NECK[1] + 0.0045 * b, NECK[2]);
  }
}
