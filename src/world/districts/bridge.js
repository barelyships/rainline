// The Old Bridge: a hundred and eighty years old, closed since the third year of the rain, and still the longest straight line in town.
//
// Three storeys of it: two roadways with everything that was standing on them that night, a wooden promenade above and between them, and the cables. The cables
// are as wide as a kerb and go up to the towers at the angle of a steep staircase; from the top of the far one a gutter leads back to the Cisterns.
import { PAL, F } from '../kit.js';
import { qLook, vadd, vlen, vlerp, vsub } from '../../core/m.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';

const { PI, sin, cos, abs, max } = Math,
  HALF = PI / 2,
  S = 0,
  E = HALF,
  N = PI,
  W = -HALF;
const Z = 240,
  X0 = 97,
  X1 = 441,
  MID = (X0 + X1) / 2,
  WEST = 186,
  EAST = 352,
  BAY = 4.3,
  SADDLE = 92,
  STONE = 0xd9cdb8;
const stone = (o) => ({ m: 'stone', c: STONE, grime: 0.9, ...o }),
  iron = (o) => ({ m: 'rust', c: 0xb9a596, ...o }),
  wire = (o) => ({ m: 'paint', c: 0x5a544c, col: false, ...o });

/** Height of the roadway and of the cable above it. */
const road = (x) => 45 + 3.6 * (1 - ((x - MID) / (MID - X0)) ** 2),
  WALKWAY = 3.1;
function cable(x) {
  if (x < WEST) {
    const t = (x - X0 - 4) / (WEST - X0 - 4);
    return 49 + (SADDLE - 49) * t - 5 * 4 * t * (1 - t);
  }
  if (x > EAST) {
    const t = (X1 - 4 - x) / (X1 - 4 - EAST);
    return 49 + (SADDLE - 49) * t - 5 * 4 * t * (1 - t);
  }
  const u = (x - (WEST + EAST) / 2) / ((EAST - WEST) / 2);
  return 55.6 + (SADDLE - 55.6) * u * u;
}
/** Where the floor has fallen into the harbour: [from, to] along the bridge. */
const GAPS = {
  north: [
    [238, 248],
    [312, 320],
  ],
  south: [[262, 281]],
  walk: [[270, 277]],
};
const whole = (list, a, b) => !list.some(([f, t]) => b > f && a < t);

export function build(k) {
  deck(k);
  tower(k, WEST, 0);
  tower(k, EAST, 1);
  cables(k);
  anchorages(k);
  traffic(k);
  camp(k);
  k.path('bridge', [
    [84, 45, 240],
    [99, road(99), 240 + 6],
    [130, road(130), 246],
    [170, road(170), 246],
    [225, road(225), 246],
    [255, road(255), 246],
  ]);
  k.view('title-bridge', [120, 50.6, 251.4], [230, 62, 238]);
  k.view('bridge', [150, road(150) + WALKWAY + 1.7, 240], [186, 60, 240]);
  k.view('bridge-top', [347, 92.4, 243], [180, 70, 236]);
  k.view('over-bridge', [130, 96, 292], [262, 56, 238]);
}

function deck(k) {
  const n = Math.round((X1 - X0) / (BAY * 2)),
    at = (i) => X0 + ((X1 - X0) * i) / n;
  for (let i = 0; i < n; i++) {
    const a = at(i),
      b = at(i + 1),
      ya = road(a),
      yb = road(b),
      m = (a + b) / 2;
    for (const [side, list] of [
      [-1, GAPS.north],
      [1, GAPS.south],
    ]) {
      if (whole(list, a, b)) {
        k.ramp([a, ya, Z + side * 6.2], [b, yb, Z + side * 6.2], 6.9, 0.35, { m: 'tar', c: 0xb0aca6, wet: 0.9 });
        k.box(m, (ya + yb) / 2 + 0.004, Z + side * 6.2, (b - a) * 0.4, 0.01, 0.14, { m: 'paint', c: 0xc9c2ac, col: false, lod: 1 });
      } else
        for (const e of [0.2, 0.6])
          k.beam([a, ya - 0.5, Z + side * (3 + e * 9)], [b, yb - 0.5, Z + side * (3 + e * 9)], 0.22, 0.4, iron({ col: true })); // only the girders are left: narrow, but they hold
    }
    if (whole(GAPS.walk, a, b)) k.ramp([a, ya + WALKWAY, Z], [b, yb + WALKWAY, Z], 4.4, 0.16, { m: 'wood', c: PAL.woodDark, wet: 0.8 });
    k.box(a, ya - 1.5, Z, 0.4, 1.1, 20.6, iron({ col: false }));
    k.beam([a, ya - 1.5, Z - 9], [b, yb - 1.5, Z + 9], 0.12, 0.12, iron({ lod: 1 }));
  }
  const m = Math.round((X1 - X0) / BAY),
    px = (i) => X0 + ((X1 - X0) * i) / m;
  for (const z of [-9.9, 9.9, -2.45, 2.45])
    for (let i = 0; i < m; i++) {
      // the stiffening trusses. The outer ones are railings as well
      const a = px(i),
        b = px(i + 1),
        ya = road(a),
        yb = road(b),
        outer = abs(z) > 5,
        h = outer ? 3.3 : WALKWAY + 1.05,
        foot = outer ? 0 : 0;
      k.beam([a, ya + foot, Z + z], [a, ya + h, Z + z], 0.13, 0.13, iron({ lod: outer ? 0 : 1, col: outer, f: F.NOWALLRUN | F.THIN }));
      k.beam([a, ya + h, Z + z], [b, yb + h, Z + z], outer ? 0.24 : 0.09, outer ? 0.2 : 0.07, iron({ col: outer, f: F.NOWALLRUN | F.THIN }));
      if (outer) {
        k.beam(i % 2 ? [a, ya + 0.2, Z + z] : [a, ya + h, Z + z], i % 2 ? [b, yb + h, Z + z] : [b, yb + 0.2, Z + z], 0.09, 0.09, iron({ lod: 1 }));
        k.beam([a, ya + 1.05, Z + z], [b, yb + 1.05, Z + z], 0.08, 0.08, iron());
        k.solid((a + b) / 2, (ya + yb) / 2, Z + z, b - a, 1.1, 0.08, { f: F.THIN | F.NOWALLRUN, s: 'metal' });
      } else k.beam([a, ya + WALKWAY + 0.5, Z + z], [b, yb + WALKWAY + 0.5, Z + z], 0.04, 0.04, iron({ lod: 2 }));
    }
  for (let x = X0 + 9; x < X1; x += 17.2)
    if (whole(GAPS.walk, x - 1, x + 1) && abs(x - WEST) > 6 && abs(x - EAST) > 6) {
      // gas lamps, converted twice
      const y = road(x) + WALKWAY,
        s = Math.round(x) % 2 ? 1 : -1;
      k.cyl(x, y, Z + s * 2.2, 0.06, 3, { m: 'paint', c: 0x24302a, f: F.THIN | F.NOWALLRUN });
      k.cyl(x, y + 3, Z + s * 2.2, 0.16, 0.36, { m: 'emit', c: 0xffc27a, e: 3.4, col: false });
      k.light(x, y + 3.1, Z + s * 2.2, 0xffbd78, 2.6, 16, { halo: 1.5 });
    }
}

/** A tower: four piers, three pointed arches, and a roof with a view that used to cost a permit. */
function tower(k, x, i) {
  const piers = [
      [-10.9, 3.2],
      [-3.85, 2.3],
      [3.85, 2.3],
      [10.9, 3.2],
    ],
    spring = 66,
    apex = 75;
  k.box(x, -6, Z, 13, 20, 30, stone({ m: 'concrete', c: 0xb9b2a4 }));
  for (const [z, w] of piers) {
    k.box(x, 14, Z + z, 7, apex - 14, w, stone());
    for (const y of [57.5, 66, 74.5]) k.box(x, y, Z + z, 7.9, 0.4, w + 0.5, stone({ wet: 0.5 }));
    for (const s of [-1, 1]) k.box(x + s * 3.8, 14, Z + z, 0.7, apex - 14, w * 0.5, stone({ lod: 1 }));
  }
  for (const [c, half] of [
    [-7.15, 2.15],
    [0, 2.7],
    [7.15, 2.15],
  ])
    for (const s of [-1, 1])
      for (let j = 0; j < 6; j++) {
        // each half of a pointed arch is a piece of a circle around the foot of the other half
        const a = (((j + 0.5) / 6) * PI) / 3,
          r = half * 2,
          px = c - s * half + s * r * cos(a),
          py = spring + r * sin(a) * ((apex - spring) / (r * sin(PI / 3))) * 0.96;
        k.box(x, py - 0.8, Z + px + s * 0.35, 7, 1.7, 1.5, stone({ pitch: s * -a, f: F.NOWALLRUN, lod: 1 }));
        k.box(x, py, Z + px + s * (0.9 + j * 0.1), 6.6, apex + 0.6 - py, 1.4, stone({ f: F.NOWALLRUN }));
      }
  k.box(x, apex, Z, 7.4, 11, 25, stone());
  for (const s of [-1, 1])
    for (const z of [-8, 0, 8]) k.box(x + s * 3.75, apex + 2, Z + z, 0.2, 6.4, 4.4, stone({ c: 0xc4b8a2, col: false, lod: 1 }));
  k.box(x, apex + 11, Z, 8, 0.9, 27, stone({ wet: 0.5 }));
  k.box(x, apex + 11.9, Z, 7.4, 1.4, 26.2, stone());
  k.box(x, apex + 13.3, Z, 8.2, 0.5, 27.6, stone({ wet: 0.8 })); // 88.8: the roof
  const Y = apex + 13.8;
  for (const [a, b] of [
    [-13.4, -10.6],
    [-8, -4],
    [4, 8],
    [10.6, 13.4],
  ])
    for (const s of [-1, 1]) k.box(x + s * 3.85, Y, Z + (a + b) / 2, 0.4, 0.75, b - a, stone());
  k.cyl(x, Y, Z + 11.6, 0.07, 9, iron({ f: F.THIN | F.NOWALLRUN }));
  k.sphere(x, Y + 9.1, Z + 11.6, 0.26, { m: 'emit', c: 0xff2a1a, e: 7 });
  life.bench(k, x - 2.4, Z - 9.4, { yaw: E });
  if (i === 0) k.at([0, Y, 0], 0, () => life.noteSpot(k, 'b1', x + 1.8, Z - 9, { yaw: W }));
  // floodlights at the feet, warm from below
  for (const s of [-1, 1])
    for (const z of [-10.9, 10.9]) {
      const at = [x + s * 8, road(x) + 0.2, Z + z * 0.86],
        to = [-s * 0.35, 1, 0];
      p.flood(k, at, to, { i: 0 });
      k.light(...at, PAL.lampWarm, 46, 58, { dir: to, cone: 78, halo: 1.2, air: 0.1 });
    } // little of it may hang in the mist, or there is no bridge to see
  const face = i ? -1 : 1,
    foot = road(x) + WALKWAY,
    H = apex + 13.95 - foot;
  k.at([x + face * 4.3, foot, Z + 3.85], face * HALF, () => {
    // one long ladder from the promenade to the roof
    k.solid(0, 0, 0, 0.72, H, 0.07, { f: F.CLIMB | F.NOWALLRUN, s: 'metal' });
    for (const s of [-1, 1]) k.box(s * 0.27, 0, 0, 0.055, H, 0.055, { m: 'runner', c: PAL.vermilion, col: false });
    for (let j = 1; j < H / 0.42; j++) k.box(0, j * 0.42, 0, 0.5, 0.032, 0.032, { m: 'runner', c: PAL.vermilion, col: false, lod: 1 });
    for (let j = 1; j < H / 6; j++)
      for (const s of [-1, 1]) k.box(s * 0.27, j * 6, -0.3, 0.04, 0.04, 0.6, { m: 'galv', c: PAL.none, col: false, lod: 1 });
  });
}

function cables(k) {
  const n = 74,
    at = (i) => X0 + 4 + ((X1 - X0 - 8) * i) / n;
  for (const z of [-9.9, -2.45, 2.45, 9.9]) {
    const inner = abs(z) < 5;
    for (let i = 0; i < n; i++) {
      const a = [at(i), cable(at(i)), Z + z],
        b = [at(i + 1), cable(at(i + 1)), Z + z],
        c = vlerp(a, b, 0.5),
        L = vlen(vsub(b, a));
      k.pipe(a, b, inner ? 0.42 : 0.3, wire({ c: 0x8a8274 }));
      if (inner) {
        k.solid(c[0], c[1] + 0.36, c[2], 0.86, 0.08, L + 0.06, { q: qLook(vsub(b, a)), s: 'metal', f: F.NOWALLRUN });
        for (const s of [-1, 1]) k.beam(vadd(a, [0, 1.35, s * 0.55]), vadd(b, [0, 1.35, s * 0.55]), 0.025, 0.025, wire({ lod: 1 }));
      }
      // the necklace: one lamp on every other piece, and the light of every sixth is real
      if (!inner && i % 2 === 0) {
        k.sphere(a[0], a[1] + 0.52, a[2], 0.15, { m: 'emit', c: 0xffe6c0, e: 7 });
        if (i % 6 === 0) k.light(a[0], a[1] + 0.8, a[2], PAL.lampSoft, 1.4, 14, { halo: 1.3, shadow: false });
      }
    }
    for (let x = X0 + 8; x < X1 - 6; x += BAY) {
      const y = cable(x),
        f = road(x) + (inner ? WALKWAY + 1 : 3.3);
      if (y - f > 0.8 && abs(x - WEST) > 5 && abs(x - EAST) > 5) k.beam([x, f, Z + z], [x, y, Z + z], 0.055, 0.055, wire({ lod: inner ? 1 : 0 }));
    }
    for (const T of [WEST, EAST])
      for (const s of [-1, 1])
        for (let j = 1; j < 9; j++) {
          const x = T + s * (6 + j * 6.4);
          if (x < X0 + 5 || x > X1 - 5) continue;
          k.beam(
            [T + s * 3.6, SADDLE - 4 - j * 0.35, Z + z],
            [x, road(x) + (inner ? WALKWAY + 1 : 3.3), Z + z],
            0.05,
            0.05,
            wire({ lod: inner ? 1 : 0 }),
          );
        } // the fan that makes it look like a harp
  }
}

/** Both ends stand on blocks of stone the size of a cathedral. The far one is as far as the city goes. */
function anchorages(k) {
  k.box(100.5, -6, Z, 15, 50.6, 25, stone({ m: 'stone' }));
  k.box(100.5, 44.6, Z, 16, 0.4, 26, stone({ wet: 0.7 }));
  k.at([0, 45, 0], 0, () => {
    p.barrier(k, 95.4, 233, { yaw: E, w: 2.4 });
    p.barrier(k, 95.4, 247, { yaw: E, w: 2.4 });
  });
  fut.gangway(k, [89.6, 45.06, 238.6], [94.4, 45.06, 238.6], { w: 2.6 });
  k.box(457, -6, Z, 34, 50.8, 36, stone());
  k.box(457, 44.8, Z, 35, 0.4, 37, stone({ wet: 0.8 }));
  for (const z of [-11, 0, 11]) for (const s of [-1, 1]) k.box(457 + s * 17.1, 10, Z + z, 0.3, 24, 6.4, stone({ c: 0x8f8676, col: false, lod: 1 }));
  k.at([0, 45.2, 0], 0, () => {
    // the harbour light, a tollhouse where somebody still makes tea, and a stop for a bus that still comes
    k.cyl(466, 0, Z - 10, 3.1, 1, stone());
    k.cyl(466, 1, Z - 10, 2.3, 13, { m: 'brickpaint', c: 0xe6e2d8, grime: 0.8 });
    for (const y of [4, 9]) k.cyl(466, y, Z - 10, 2.34, 1.6, { m: 'brickpaint', c: 0xa8402f, col: false });
    k.cyl(466, 14, Z - 10, 3.2, 0.3, iron({ wet: 0.5 }));
    k.cyl(466, 14.3, Z - 10, 1.5, 2.6, { m: 'emit', c: 0xffe6b8, e: 2.2 });
    k.cone(466, 16.9, Z - 10, 2, 1.4, iron());
    k.light(466, 15.6, Z - 10, 0xffe0b0, 9, 34, { halo: 3 });
    k.at([466, 0, Z - 10], W, () => {
      k.solid(0, 1, 2.4, 0.72, 13.2, 0.1, { f: F.CLIMB | F.NOWALLRUN, s: 'metal' });
      for (const s of [-1, 1]) k.box(s * 0.27, 1, 2.4, 0.055, 13.2, 0.055, { m: 'runner', c: PAL.vermilion, col: false });
      for (let j = 1; j < 32; j++) k.box(0, 1 + j * 0.42, 2.4, 0.5, 0.032, 0.032, { m: 'runner', c: PAL.vermilion, col: false, lod: 1 });
    });
    p.bulkhead(k, 462, Z + 11, { yaw: N, w: 6, d: 5, h: 3.2, wall: 'brick', door: PAL.teal });
    life.cafeCorner(k, 454, Z + 11.4, { yaw: N });
    life.bench(k, 471, Z + 1.5, { yaw: E });
    life.fishermansCorner(k, 471.6, Z + 7, { wall: 0.4 });
    life.noteSpot(k, 'b2', 470.6, Z + 3.6, { yaw: E });
    life.gulls(k, [471.8, 0, Z - 2], [471.8, 0, Z - 6], { n: 4, yaw: E });
    for (const [x, z] of [
      [444, -14],
      [444, 14],
      [471, -15],
      [471, 15],
    ])
      p.poleLamp(k, x, Z + z, { h: 3.6, c: PAL.sodium, i: 2.4, r: 16 });
    life.stringLights(k, [450, 3.6, Z + 6], [466, 3.6, Z + 6], 0.8, { lampEvery: 5 });
  });
}

// ---- what was on it that night --------------------------------------------------------------------------------------------------------------

/** A car that has not moved in eleven years. Somebody may live in it. The roof is 1.42 m high: hop on, hop off. */
function car(k, x, side, lane, { c = 0x6d7f8a, lit = false, flip = 0 } = {}) {
  const y = road(x),
    z = Z + side * 6.2 + lane;
  k.at([x, y, z], HALF * (flip ? -1 : 1) + k.rand.range(-0.09, 0.09), () => {
    // +z is the front
    const paint = (o) => ({ m: 'paint', c, grime: 1, wet: 0.6, ...o });
    k.box(0, 0.34, 0, 1.78, 0.56, 4.3, paint());
    k.box(0, 0.9, -0.25, 1.56, 0.5, 2.1, { m: 'glass', c: 0x10161a });
    k.box(0, 1.38, -0.25, 1.46, 0.05, 1.8, paint({ s: 'metal' }));
    k.box(0, 0.88, 1.5, 1.6, 0.06, 1.1, paint({ col: false, lod: 1 }));
    for (const s of [-1, 1])
      for (const q of [-1.35, 1.35]) k.cyl(s * 0.8, 0.02, q, 0.31, 0.2, { m: 'rubber', c: PAL.none, col: false, lod: 1, roll: HALF });
    k.box(0, 0.5, 2.16, 1.5, 0.12, 0.04, { m: 'emit', c: lit ? 0xffd9a0 : 0x20242a, e: lit ? 2 : 0, col: false, lod: 1 });
    k.box(0, 0.62, -2.16, 1.5, 0.1, 0.04, { m: 'emit', c: 0xb02018, e: lit ? 1.4 : 0.05, col: false, lod: 1 });
    if (lit) {
      k.light(0, 1.1, -0.3, PAL.lampWarm, 0.7, 6, { shadow: false });
      k.box(0, 0.92, -0.25, 1.58, 0.36, 1.7, { m: 'emit', c: 0xffc27a, e: 0.5, col: false, lod: 1 });
    } else if (k.rand.chance(0.4)) k.bush(k.rand.range(-0.4, 0.4), 1.4, -0.4, 0.42, { ry: 0.2, c: PAL.leafDark, lod: 1 });
  });
}
function bus(k, x, side) {
  const y = road(x),
    z = Z + side * 7.2;
  k.at([x, y, z], HALF, () => {
    k.box(0, 0.35, 0, 2.5, 2.75, 11.4, { m: 'paint', c: 0xc0452e, grime: 1, wet: 0.7 });
    k.box(0, 1.5, 0, 2.54, 0.95, 10.4, { m: 'emit', c: 0xffc98a, e: 0.42, col: false });
    for (let i = -4; i <= 4; i++) k.box(0, 1.5, i * 1.28, 2.56, 0.95, 0.1, { m: 'paint', c: 0x3a1c16, col: false, lod: 1 });
    for (const s of [-1, 1])
      for (const q of [-3.6, 3.4]) k.cyl(s * 1.14, 0, q, 0.46, 0.26, { m: 'rubber', c: PAL.none, col: false, roll: HALF, lod: 1 });
    k.light(0, 1.9, 0, PAL.lampWarm, 1.2, 9, { shadow: false });
  });
}
function traffic(k) {
  const paints = [0x6d7f8a, 0xa8402f, 0xd6c7a4, 0x3f6f70, 0x46566b, 0xc7a24a, 0x8b8f92, 0x55794a],
    r = k.rand;
  // the south side is a hopping line: roofs, one after the other, a hop apart at full speed. The north side is a mess
  for (let i = 0, x = 116; x < 420; x += r.range(8.6, 10.4), i++) {
    if (abs(x - WEST) < 7 || abs(x - EAST) < 7 || !whole(GAPS.south, x - 4, x + 4)) continue;
    if (i === 6 || i === 21) {
      bus(k, x, 1);
      x += 5;
    } else car(k, x, 1, i % 2 ? 1.7 : -1.5, { c: r.pick(paints), lit: r.chance(0.22) });
  }
  for (let x = 112; x < 424; x += r.range(11, 21)) {
    if (abs(x - WEST) < 7 || abs(x - EAST) < 7 || !whole(GAPS.north, x - 4, x + 4)) continue;
    car(k, x, -1, r.range(-1.9, 1.9), { c: r.pick(paints), lit: r.chance(0.2), flip: 1 });
  }
}
/** The people who stayed: a kitchen, a line of washing, and the best view of the weather. */
function camp(k) {
  const y = road(214);
  k.at([0, y, 0], 0, () => {
    life.noodleStall(k, 214, Z - 8, { yaw: S, c: 0x5f7596 });
    life.trestleTable(k, 209, Z - 5.6, { yaw: 0.2 });
    life.bench(k, 209, Z - 4.4, { yaw: N });
    life.washLine(k, [200, 2.4, Z - 9.6], [207, 2.4, Z - 9.6], { fill: 0.8 });
    life.barbecue(k, 219, Z - 5.4, {});
    life.stringLights(k, [198, 3.2, Z - 9.7], [222, 3.4, Z - 2.7], 1, { lampEvery: 5 });
    life.bicycle(k, 222, Z - 4, { yaw: 1.2 });
    life.cat(k, 211.6, Z - 5, { yaw: 2 });
  });
  for (const x of [134, 300, 392]) life.gulls(k, [x, road(x) + 3.45, Z - 9.9], [x + 6, road(x + 6) + 3.45, Z - 9.9], { n: 4, yaw: N });
  k.at([0, road(330), 0], 0, () => {
    life.fishermansCorner(k, 330, Z - 9, { yaw: N, wall: 1.05 });
    life.stormLamp(k, 328.4, 0, Z - 8.4, { i: 0.7 });
  });
}
