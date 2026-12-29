// Wren's glove: the device on the back of the right hand. A lens in a knurled brass ring, three small lamps that count the charges, copper
// lines along two fingers, and the harness that holds it all. Everything is laid onto the same field the hand was sculpted from, so it fits,
// and follows the same bones, so it moves. Pure JS, right hand only.

import { clamp, lerp, lin, TAU, DEG, vadd, vmul, vsub, vnorm, vcross, vdot } from '../core/m.js';
import { BONE, GLOVES, toSkin, skinNormal, bonesAt, onFinger } from './hand-mesh.js';

/** What parts are made of: colour, roughness, metalness. */
const FINISH = {
  brass: [lin(0xb98a3e), 0.36, 1],
  worn: [lin(0xdcbb7c), 0.22, 1],
  copper: [lin(0xc4703f), 0.3, 1],
  enamel: [lin(0x12110d), 0.32, 0],
  strap: [lin(0x6b4526), 0.6, 0],
};
export const GLOW = { none: 0, lens: 1, lamp: 2 }; // lamp + n is the n-th charge
const LEATHER = GLOVES.leather.thick;
const RIGID = { i: [BONE.palm, 0, 0, 0], w: [1, 0, 0, 0] };

class Parts {
  constructor() {
    this.position = [];
    this.normal = [];
    this.color = [];
    this.finish = [];
    this.skinIndex = [];
    this.skinWeight = [];
    this.index = [];
  }
  point(p, n, finish, glow, edge, bones) {
    const [c, rough, metal] = FINISH[finish];
    this.position.push(...p);
    this.normal.push(...n);
    this.color.push(...c);
    this.finish.push(rough, metal, glow, edge);
    this.skinIndex.push(...bones.i);
    this.skinWeight.push(...bones.w);
  }
  quads(first, rows, cols, flip) {
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = first + j * (cols + 1) + i,
          b = a + cols + 1;
        if (flip) this.index.push(a, b, a + 1, a + 1, b, b + 1);
        else this.index.push(a, a + 1, b, a + 1, b + 1, b);
      }
  }
  /** Rows of points. Normals come from the neighbours; the outside is where cross(along the row, to the next row) points, or the other side with flip. */
  sheet(rows, finish, o = {}) {
    const R = rows.length - 1,
      C = rows[0].length - 1,
      first = this.position.length / 3,
      closed = vdot(vsub(rows[0][0], rows[0][C]), vsub(rows[0][0], rows[0][C])) < 1e-10;
    const near = (j, i) => rows[clamp(j, 0, R)][closed ? (i + C) % C : clamp(i, 0, C)];
    for (let j = 0; j <= R; j++)
      for (let i = 0; i <= C; i++) {
        const n = vmul(vnorm(vcross(vsub(near(j, i + 1), near(j, i - 1)), vsub(near(j + 1, i), near(j - 1, i)))), o.flip ? -1 : 1);
        this.point(rows[j][i], n, finish, 0, o.edge ?? 0, o.bones ? o.bones[i] : RIGID);
      }
    this.quads(first, R, C, o.flip);
  }
  /** Turned on a lathe, sizes in mm in the space of `at` = {x, y, z}: profile [[radius, height, finish, grip?] ...]. Every step is a band of its own, so edges stay crisp; grip = number of ridges. */
  lathe(at, profile, seg, o = {}) {
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, h0] = profile[k],
        [r1, h1, finish, grip] = profile[k + 1],
        cols = grip ? grip * 4 : seg,
        first = this.position.length / 3,
        l = Math.hypot(r1 - r0, h1 - h0),
        out = (h1 - h0) / l,
        up = (r0 - r1) / l;
      for (let j = 0; j < 2; j++)
        for (let i = 0; i <= cols; i++) {
          const a = (i / cols) * TAU,
            c = Math.cos(a),
            s = Math.sin(a),
            r = j ? r1 : r0,
            tooth = grip ? Math.cos(a * grip) : 0,
            lean = grip ? 0.9 * Math.sin(a * grip) : 0,
            [q, w] = o.ball ? o.ball(r) : [out, up];
          this.point(
            frame(at.x + (r + 0.2 * tooth) * c, at.y + (j ? h1 : h0), at.z + (r + 0.2 * tooth) * s),
            vnorm(turn(q * c - lean * -s, w, q * s - lean * c)),
            finish,
            o.glow ?? 0,
            0,
            RIGID,
          );
        }
      this.quads(first, 1, cols, true);
    }
  }
  /** Tube along points on the skin, bending with whatever lies below. */
  tube(points, r, finish, seg = 6) {
    const n = points.length - 1,
      held = points.map((p) => bonesAt(p)),
      first = this.position.length / 3;
    points.forEach((p, i) => {
      const d = vnorm(vsub(points[Math.min(n, i + 1)], points[Math.max(0, i - 1)])),
        x = vnorm(vcross(d, SPOT.n)),
        y = vcross(x, d);
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * TAU,
          v = x.map((q, c) => q * Math.cos(a) + y[c] * Math.sin(a));
        this.point(vadd(p, vmul(v, r)), v, finish, 0, 0, held[i]);
      }
    });
    this.quads(first, n, seg, true);
  }
}

/** Middle of the device: a point on the glove, the way out of the hand, and the way to the fingers. */
const SPOT = (() => {
  const skin = toSkin([-0.0025, 0.05, -0.048], [0, -1, 0]),
    n = vnorm(vadd(skinNormal(skin), [0, 1.5, 0])),
    ahead = vnorm(vsub([0, 0, -1], vmul(n, vdot([0, 0, -1], n))));
  return { p: vadd(skin, vmul(n, LEATHER + 0.0006)), n, ahead, right: vcross(ahead, n) };
})();
/** Device space (right, up, towards the wrist) -> hand space: directions, and points in mm. */
const turn = (x, y, z) => [0, 1, 2].map((i) => SPOT.right[i] * x + SPOT.n[i] * y - SPOT.ahead[i] * z);
const frame = (x, y, z) => vadd(SPOT.p, vmul(turn(x, y, z), 0.001));
const around = (r, deg, y = 0) => ({ x: r * Math.sin(deg * DEG), y, z: -r * Math.cos(deg * DEG) }); // 0 degrees points to the fingers
/** A spot on the glove straight below a point of the device plane, `lift` mm above the leather. */
const lay = (x, z, lift) => {
  const [px, , pz] = frame(x, 0, z),
    s = toSkin([px, 0.045, pz], [0, -1, 0]);
  return vadd(s, vmul(skinNormal(s), LEATHER + lift * 0.001));
};

/** Where the lens is, and its axes (right, out, towards the wrist), in hand space. */
export const LENS = { p: frame(0, 6.4, 0), out: SPOT.n, right: SPOT.right, back: vmul(SPOT.ahead, -1), r: 0.0121 };

export function forgeGear() {
  const metal = new Parts(),
    glass = new Parts(),
    O = { x: 0, y: 0, z: 0 };
  harness(metal);
  // the ring: a flange with screws, a knurled grip, a polished lip, black enamel around the glass
  metal.lathe(
    O,
    [
      [20.2, -1.6],
      [20.2, 1.5, 'brass'],
      [19.6, 2.1, 'worn'],
      [16.9, 2.1, 'brass'],
    ],
    48,
  );
  metal.lathe(
    O,
    [
      [16.2, 2.1],
      [17.0, 2.7, 'worn'],
      [17.0, 6.6, 'brass', 42],
      [16.4, 7.4, 'worn'],
      [15.4, 8.0, 'worn'],
      [13.6, 8.0, 'brass'],
      [12.9, 7.4, 'worn'],
      [12.5, 6.7, 'enamel'],
      [11.9, 6.5, 'enamel'],
    ],
    48,
  );
  for (const a of [38, 142, 218, 322]) screw(metal, around(18.4, a, 2.1), a);
  dome(glass, O, 12.1, 6.4, 3.9, 6, 32, GLOW.lens);
  // three lamps on the wrist side, on a strip of brass, where the wearer sees them
  const strip = (r, lift) =>
    Array.from({ length: 17 }, (_, i) => {
      const p = around(r, 180 - lerp(-46, 46, i / 16));
      return lay(p.x, p.z, lift);
    });
  metal.sheet([strip(27.4, 0), strip(27.4, 1.2), strip(27.0, 1.6)], 'worn');
  metal.sheet([strip(27.0, 1.6), strip(19, 1.6)], 'brass');
  [33, 0, -33].forEach((a, i) => {
    const at = around(23.3, 180 + a),
      s = lay(at.x, at.z, 1.0);
    at.y = vdot(vsub(s, SPOT.p), SPOT.n) * 1000;
    metal.lathe(
      at,
      [
        [3.5, 0],
        [3.5, 1.6, 'brass'],
        [3.1, 2.1, 'worn'],
        [2.5, 2.1, 'worn'],
        [2.4, 1.4, 'enamel'],
      ],
      18,
    );
    dome(glass, at, 2.45, 1.5, 1.7, 4, 14, GLOW.lamp + i);
  });
  for (const [f, a] of [
    [1, -24],
    [2, 16],
  ])
    line(metal, f, a);
  return { metal, glass };
}

/** A cap of glass: radius of its rim, height of the rim, height of the cap. */
function dome(g, at, r, y, h, rings, seg, glow) {
  const R = (r * r + h * h) / (2 * h),
    t = Math.asin(r / R),
    profile = Array.from({ length: rings + 1 }, (_, i) => {
      const a = t * (1 - i / rings);
      return [R * Math.sin(a), y + h - R * (1 - Math.cos(a)), 'enamel'];
    });
  g.lathe(at, profile, seg, { glow, ball: (q) => [q / R, Math.sqrt(1 - (q / R) ** 2)] });
}

function screw(g, at, deg) {
  g.lathe(
    at,
    [
      [1.55, 0],
      [1.55, 0.5, 'brass'],
      [1.2, 0.85, 'worn'],
      [0.01, 0.85, 'worn'],
    ],
    12,
  );
  const s = Math.sin(deg * 1.7),
    c = Math.cos(deg * 1.7),
    slot = (l, w) => frame(at.x + l * c - w * s, at.y + 0.88, at.z + l * s + w * c);
  g.sheet(
    [
      [slot(-1.2, 0.2), slot(1.2, 0.2)],
      [slot(-1.2, -0.2), slot(1.2, -0.2)],
    ],
    'enamel',
  );
}

/** A copper line: terminal on the ring, over the knuckle, along the finger to a band around its tip, held by small clips. */
function line(g, f, angle) {
  const at = around(20.8, angle),
    LIFT = LEATHER + 0.0009;
  g.lathe(
    at,
    [
      [1.9, -1.2],
      [1.9, 1.7, 'brass'],
      [1.5, 2.2, 'worn'],
      [0.01, 2.2, 'worn'],
    ],
    6,
  );
  const from = frame(at.x, 1.0, at.z),
    knuckle = onFinger(f, 0.2, 0, LIFT);
  let path = [];
  for (let i = 0; i <= 8; i++) path.push(from.map((v, k) => lerp(v, knuckle[k], i / 8)));
  for (let i = 1; i <= 22; i++) path.push(onFinger(f, lerp(0.2, 2.42, i / 22), 0, LIFT));
  for (let pass = 0; pass < 10; pass++) path = path.map((p, i) => (i && i < 14 ? p.map((v, k) => (path[i - 1][k] + 2 * v + path[i + 1][k]) / 4) : p)); // a wire has no corners
  path = path.map((p, i) => {
    const s = toSkin([p[0], p[1] + 0.02, p[2]], [0, -1, 0]);
    return i && i < 14 ? [p[0], Math.max(p[1], s[1] + LIFT), p[2]] : p;
  });
  g.tube(path, 0.0009, 'copper');
  band(g, f, 0.55, 0.0024, 1.5, ['brass', 'worn']);
  band(g, f, 1.5, 0.0024, 1.5, ['brass', 'worn']);
  band(g, f, 2.45, 0.0046, Math.PI, ['copper', 'copper']);
}
/** A band around a finger, open towards the palm when `span` is less than pi. */
function band(g, f, j, width, span, [flat, bevel]) {
  const n = 18,
    angles = Array.from({ length: n + 1 }, (_, i) => lerp(-span, span, i / n)),
    bones = angles.map((a) => bonesAt(onFinger(f, j, a, 0))),
    rim = [
      [-0.5, 0.2],
      [-0.5, 0.85],
      [-0.36, 1.1],
      [0.36, 1.1],
      [0.5, 0.85],
      [0.5, 0.2],
    ];
  const rows = rim.map(([a, h]) => angles.map((w) => onFinger(f, j + (a * width) / 0.03, w, LEATHER + 0.0008 * h)));
  for (let k = 0; k < 5; k++) g.sheet([rows[k], rows[k + 1]], k === 2 ? flat : bevel, { bones });
}

/** Leather: a round patch under the ring and a strap that runs from it around both sides of the hand, with a buckle towards the thumb. */
function harness(g) {
  const circle = (r, lift) =>
      Array.from({ length: 33 }, (_, i) => {
        const a = (i / 32) * TAU;
        return lay(r * Math.cos(a), r * Math.sin(a), lift);
      }),
    patch = [circle(24.8, 0), circle(24.8, 1.0), circle(24.0, 1.6), circle(17, 1.7)],
    held = patch[0].map((p) => bonesAt(p));
  g.sheet([patch[0], patch[1], patch[2]], 'strap', { bones: held, edge: 1, flip: true });
  g.sheet([patch[2], patch[3]], 'strap', { bones: held, flip: true });
  const wrap = (z, a, lift) => {
    const dir = [Math.sin(a), Math.cos(a), 0],
      c = [0, -0.004, frame(0, 0, z + 2)[2]],
      s = toSkin(vadd(c, vmul(dir, 0.06)), vmul(dir, -1));
    return vadd(s, vmul(skinNormal(s), LEATHER + lift * 0.001));
  };
  const W = 6.4,
    rim = [
      [-W, 0],
      [-W, 1.1],
      [-W + 0.8, 1.7],
      [W - 0.8, 1.7],
      [W, 1.1],
      [W, 0],
    ];
  for (const s of [-1, 1]) {
    const angles = Array.from({ length: 19 }, (_, i) => s * lerp(0.42, 2.6, i / 18)),
      rows = rim.map(([z, h]) => angles.map((a) => wrap(z, a, h))),
      bones = angles.map((a) => bonesAt(wrap(0, a, 0)));
    for (let k = 0; k < 5; k++) g.sheet([rows[k], rows[k + 1]], 'strap', { flip: s > 0, bones, edge: k === 2 ? 0 : 1 });
  }
  // buckle: a small brass frame lying on the strap
  const bar = (z0, a0, z1, a1) =>
    g.tube(
      [0, 1, 2, 3].map((i) => wrap(lerp(z0, z1, i / 3), -lerp(a0, a1, i / 3), 2.5)),
      0.00095,
      'worn',
    );
  bar(-7.4, 0.92, 7.4, 0.92);
  bar(-7.4, 1.18, 7.4, 1.18);
  bar(-7.4, 0.92, -7.4, 1.18);
  bar(7.4, 0.92, 7.4, 1.18);
  bar(0.6, 0.9, 0.6, 1.2);
}
