// The Cisterns: the machines that keep the city above water, and the water they keep.
//
//   In the middle lies the Reservoir (y 58), sixty-six metres square and a hand deep: the largest mirror in the game, with the lantern on an island.
//   The aqueduct (y 68) crosses the east side on stone arches. Pump shafts lift you up to it, and two overflows bring you down again: a short one
//   straight into the Reservoir, and a long one over the end of the aqueduct.
//
// Cool white light, pale stone, glazed brick, and a sound like breathing. Keep it empty: the reflections are the furniture.

import { PAL, F, ANIM } from '../kit.js';
import * as arch from '../architecture.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';
import { town, dress, lampsAtEdges } from './layout.js';
import { works, office } from './roofs.js';

const { PI, sin, cos } = Math,
  HALF = PI / 2,
  COOL = PAL.lampCool,
  TEAL = 0x5f8f8c,
  STONE = 0xe6dfd0;
const { warehouse, pumpHouse, flats, brutalist, castIron } = arch;
const basin = {
  faces: 's',
  wall: 'walltile',
  color: 0xd4d8d2,
  style: 'arch',
  lit: 0.12,
  roof: 'water',
  roofColor: 0x16262e,
  wet: 0,
  parapet: 0.62,
  coping: 'stone',
  trim: STONE,
}; // a building with a lake for a roof
const glazed = { wall: 'walltile', color: 0xdadcd4 };

const ROUTES = {
  'cisterns-saltmarket': [
    [109, 160],
    [126, 158],
    [132, 152.8],
    [133, 140],
    [143, 130],
    [158, 130],
    [161, 122],
    [159, 108],
    [160, 92],
    [176, 88],
    [190, 86],
    [201, 85],
  ],
  'cisterns-midtown': [
    [118, 62],
    [136, 65],
    [153, 72],
    [159, 84],
    [176, 88],
  ],
  'cisterns-lanternway': [
    [180, -47],
    [181, -30],
    [194, -18],
    [198, 6],
    [193, 24],
    [196, 42],
    [202, 58],
    [205, 75],
  ],
  'cisterns-aqueduct': [
    [210, 86],
    [234, 90],
    [256, 92],
    [265, 96],
  ],
  'cisterns-south': [
    [204, 94],
    [204, 114],
    [203, 127],
    [198, 146],
    [195, 160],
    [180, 166],
  ],
  'cisterns-filterbeds': [
    [207, 138],
    [226, 140],
    [242, 146],
    [258, 160],
  ],
  'cisterns-north': [
    [136, 50],
    [134, 38],
    [134, 10],
    [135, 0],
    [134, -15],
    [132, -30],
    [146, -38],
    [168, -40],
  ],
  'cisterns-lab': [
    [136, 32],
    [154, 30],
    [168, 32],
    [180, 36],
  ],
  'cisterns-east': [
    [268, 64],
    [266, 46],
    [264, 14],
    [262, -4],
    [250, -22],
  ],
};

const HOUSES = {
  intake: [pumpHouse, [107, 144], [152.5, 167.5], 48, { faces: 's', stacks: 0, monitor: false, wet: 0.8, ...glazed }],
  valvehouse: [warehouse, [118, 148], [112, 146], 52, { faces: 'w', wet: 0.85 }],
  waterboard: [flats, [116.4, 146], [50, 76], 54, { faces: 'w', penthouse: false, wet: 0.8 }],
  settling: [null, [118, 146], [82, 106], 55.4, { ...basin, name: 'settling' }],
  pumphall: [pumpHouse, [152, 166], [56, 112], 53, { faces: 'e', stacks: 0, monitor: false, wet: 0.9, ...glazed }],
  weir: [castIron, [154, 172], [118, 146], 51, { faces: 's', wet: 0.8 }],
  reservoir: [null, [172, 238], [52, 118], 58, { ...basin, name: 'reservoir' }],
  engine: [pumpHouse, [178, 216], [124, 150], 55, { faces: 's', stacks: 3, stackH: 22, monitor: false, wet: 0.85, ...glazed }],
  filterbeds: [null, [222, 262], [124, 170], 50, { ...basin, name: 'filterbeds' }],
  southworks: [warehouse, [172, 214], [156, 176], 50, { faces: 's', wet: 0.8 }],
  laboratory: [flats, [120, 148], [18, 44], 57, { faces: 'e', penthouse: false, wet: 0.8 }],
  gasholder: [warehouse, [154, 171], [14, 46], 58, { faces: 's', wet: 0.8 }],
  cascade: [null, [177, 211], [20, 46], 61, { ...basin, name: 'cascade' }],
  stationhouse: [arch.decoTower, [122, 148], [-18, 12], 59, { faces: 'w', tiers: 1, crown: false, wet: 0.9 }],
  boosters: [pumpHouse, [184, 214], [-22, 14], 59.5, { faces: 'e', stacks: 2, stackH: 20, monitor: false, wet: 0.8, ...glazed }],
  lockhouse: [brutalist, [118, 150], [-47, -24], 60, { faces: 's', wet: 0.7 }],
  northlock: [warehouse, [160, 200], [-49.4, -28], 56, { faces: 'n', wet: 0.85 }],
  eastpumps: [pumpHouse, [252, 288], [56, 110], 61, { faces: 'e', stacks: 0, monitor: false, wet: 0.85, ...glazed }],
  farpumps: [warehouse, [250, 286], [10, 50], 60, { faces: 'e', wet: 0.8 }],
  breakwater: [flats, [236, 284], [-44, 4], 58, { faces: 'n', penthouse: false, wet: 0.8 }],
};

export function build(k) {
  const h = town(k, HOUSES, ROUTES);
  reservoir(k);
  aqueduct(k);
  overflows(k);
  shafts(k);
  basins(k);
  gasholder(k);
  pumpTowers(k);
  for (const name of ['valvehouse', 'weir', 'southworks', 'farpumps', 'boosters', 'northlock'])
    dress(k, h[name], ROUTES, works(1), {
      taken: SHAFTS.map(([x, , z, r]) => [x, z, r + 1.4]).concat([
        [190, -14, 3],
        [207, -14, 3],
      ]),
    });
  for (const name of ['waterboard', 'laboratory', 'stationhouse', 'lockhouse', 'breakwater']) dress(k, h[name], ROUTES, office(1));
  valves(k);
  for (const [y, a, b, n] of [
    [53, [152.6, 98], [165.4, 98], 4],
    [59.5, [184.6, 0], [213.4, 0], 5],
    [57, [121, 28], [147, 28], 4],
    [52, [119, 126], [147, 126], 4],
  ])
    k.at([0, y, 0], 0, () => p.pipeBridge(k, a, b, { clear: 1.06, n, r: 0.13 }));
  lampsAtEdges(
    k,
    Object.values(h).filter((b) => !/reservoir|settling|filterbeds|cascade/.test(b.name)),
    ROUTES,
    (q, x, z, o) => p.poleLamp(q, x, z, { ...o, h: 3.3, c: COOL, i: 1.6, r: 12 }),
    { every: 3 },
  );
  fut.supertall(k, {
    x: 272,
    z: 146,
    w: 20,
    d: 20,
    top: 196,
    kind: 'taper',
    seed: 21,
    lit: 0.1,
    pw: 1,
    name: 'The Plumb Line',
    base: 50,
    door: { side: 'w', gap: 0 },
    first: 0,
  });
  cinema(k);
}

// ---- the Reservoir --------------------------------------------------------------------------------------------------------------------------------------

function reservoir(k) {
  k.at([0, 58, 0], 0, () => {
    // the island
    k.cyl(205, -0.1, 85, 9.4, 0.34, { m: 'stone', c: STONE, wet: 0.9 });
    k.cyl(205, 0.24, 85, 8.6, 0.1, { m: 'paver', c: PAL.pale, wet: 0.9 });
    life.lanternTower(k, 205, 85, { id: 'cisterns', color: 0xdfeaff, radius: 150, yaw: -HALF, body: 0x4a5f62 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * PI * 2 + 0.26;
      lowLamp(k, 205 + sin(a) * 9, 0.24, 85 + cos(a) * 9, i % 3 ? 1 : 0);
    }
    // dry feet, for those who care: round stones from every side
    for (const [ax, az, bx, bz, gap] of [
      [174, 88, 194, 86.4, 6],
      [203, 54, 205, 74, -1],
      [204, 116, 205, 96, 3],
      [236, 90, 216, 86, 4],
    ]) {
      const n = Math.round(Math.hypot(bx - ax, bz - az) / 2.7);
      for (let i = 0; i <= n; i++) {
        if (i === gap) continue; // here come those who shoot out of The Long Drink and slide round the lantern
        const t = i / n;
        k.cyl(ax + (bx - ax) * t, -0.05, az + (bz - az) * t, 0.86, 0.3, { m: 'stone', c: STONE, wet: 0.8 });
        if (i % 3 === 1) lowLamp(k, ax + (bx - ax) * t + ((bz - az) / n) * 0.7, 0, az + (bz - az) * t - ((bx - ax) / n) * 0.7, i % 2);
      }
    }
    life.bench(k, 178, 56.4, { yaw: 0.8 });
    life.noteSpot(k, 'c1', 180, 55.2, { yaw: 0.6 });
    life.rowBoat(k, 226, 104, { yaw: 0.7, y: 0 });
    life.umbrella(k, 179.4, 58, { kind: 'market', c: TEAL });
    for (const [x, z] of [
      [186, 104],
      [222, 66],
      [190, 66],
    ])
      reeds(k, x, z);
    p.floodMast(k, 173.6, 116.4, { yaw: 2.36, h: 7, n: 2, c: COOL, i: 5, r: 26, pw: 1 });
    p.floodMast(k, 236.4, 53.6, { yaw: -0.8, h: 7, n: 2, c: COOL, i: 5, r: 26, pw: 1 });
  });
}
const lowLamp = (k, x, y, z, pw = 0) => {
  k.cyl(x, y, z, 0.07, 0.5, { m: 'paint', c: PAL.dark, col: false, lod: 1 });
  k.cyl(x, y + 0.5, z, 0.1, 0.12, { m: 'emit', c: COOL, e: 6, pw, col: false });
  k.light(x, y + 0.62, z, COOL, 0.3, 5.5, { pw, halo: 0.7, shadow: false });
};
/** Something green that found the water by itself. */
function reeds(k, x, z) {
  k.cyl(x, -0.02, z, 1.5, 0.1, { m: 'gravel', c: 0x6b6a5c, col: false });
  for (let i = 0; i < 14; i++) {
    const a = k.rand() * 6.28,
      r = k.rand() * 1.3,
      h = k.rand.range(0.8, 1.7);
    k.beam([x + sin(a) * r, 0, z + cos(a) * r], [x + sin(a) * r * 1.2, h, z + cos(a) * r * 1.2], 0.03, 0.012, {
      m: 'leaf',
      c: PAL.leafWarm,
      an: ANIM.sway,
      lod: 1,
    });
  }
}

function basins(k) {
  k.at([0, 55.4, 0], 0, () => {
    for (const x of [125, 132, 139]) {
      k.box(x, 0, 94, 0.5, 0.4, 20, { m: 'stone', c: STONE, wet: 0.6 });
    }
    for (const z of [85, 103]) for (const x of [121.5, 142.5]) lowLamp(k, x, 0, z, 1);
  });
  k.at([0, 50, 0], 0, () => {
    // the filter beds: long walls to balance on, gravel in every other bed
    for (const x of [232, 242, 252]) k.box(x, 0, 147, 0.8, 0.44, 43, { m: 'stone', c: STONE, wet: 0.6 });
    k.box(242, 0, 150, 39, 0.44, 0.8, { m: 'stone', c: STONE, wet: 0.6 });
    for (const [x, z] of [
      [227, 160],
      [257, 136],
    ])
      k.box(x, 0.01, z, 8.6, 0.05, 18, { m: 'gravel', c: 0x8c8a80, wet: 0.6, col: false });
    for (const [x, z] of [
      [232, 130],
      [252, 130],
      [232, 164],
      [252, 164],
      [242, 150],
    ])
      lowLamp(k, x, 0.44, z, 1);
    reeds(k, 226, 130);
    life.gulls(k, [242, 0.44, 134], [242, 0.44, 142], { n: 5, yaw: HALF });
    life.fishermansCorner(k, 257.6, 166.4, {});
  });
  k.at([0, 61, 0], 0, () => {
    for (let i = 0; i < 5; i++) k.box(181 + i * 6.5, 0, 33, 0.6, 0.36, 24.4, { m: 'stone', c: STONE, wet: 0.6 });
    lowLamp(k, 187.5, 0.36, 24, 0);
    lowLamp(k, 200.5, 0.36, 42, 1);
  });
  fut.chute(k, [194, 61.1, 45.6], [199, 58.05, 58], { w: 4, kind: 'spillway', end: 'run', pw: 1 }); // the cascade empties itself into the Reservoir
}

// ---- the aqueduct -------------------------------------------------------------------------------------------------------------------------------------------

const AX = 245,
  TOP = 68,
  Z0 = -24,
  Z1 = 122,
  BAY = 14.6;

/** Ten stone arches, sixty metres tall, built after the flood by people who had read about Rome. */
function aqueduct(k) {
  const stone = (o) => ({ m: 'stone', c: STONE, grime: 0.8, ...o }),
    n = 10;
  for (let i = 0; i <= n; i++) {
    const z = Z0 + i * BAY;
    k.box(AX, -6, z, 4.4, TOP - 1.6 + 6, 3, stone({ lod: 0 }));
    k.box(AX, 51.6, z, 5, 0.6, 3.6, stone({ col: false, lod: 1 }));
    k.box(AX, 22, z, 5, 0.8, 3.6, stone({ col: false, lod: 1 }));
    if (i === n) break;
    for (const [y, r] of [
      [52.6, (BAY - 3) / 2],
      [16.6, (BAY - 3) / 2],
    ])
      for (let j = 0; j < 7; j++) {
        const a = ((j + 0.5) / 7) * PI;
        k.box(
          AX,
          y + sin(a) * (r + 0.5) - 0.8,
          z + BAY / 2 + cos(a) * (r + 0.5),
          4.2,
          1.6,
          (r * PI) / 7 + 0.7,
          stone({ pitch: a - HALF, f: F.NOWALLRUN, lod: y < 30 ? 1 : 0 }),
        );
      } // voussoirs
    for (const s of [-1, 1])
      k.at([AX + s * 2.6, 54.6, z], s * HALF, () => {
        if (i % 2) {
          k.light(0, 0, 0.6, COOL, 2.4, 15, { dir: [0, 1, -0.2], cone: 120, pw: i % 4 === 1 ? 0 : 1 });
          k.box(0, -0.4, 0.2, 0.5, 0.25, 0.4, { m: 'emit', c: COOL, e: 5, pw: i % 4 === 1 ? 0 : 1, col: false, lod: 1 });
        }
      });
  }
  const mid = (Z0 + Z1) / 2,
    len = Z1 - Z0 + 3;
  k.box(AX, TOP - 1.7, mid, 4.6, 1.7, len, stone({ s: 'water' }));
  k.box(AX, TOP - 0.5, mid, 5.2, 0.3, len + 0.3, stone({ col: false }));
  k.box(AX, TOP, mid, 3.4, 0.03, len, { m: 'water', c: 0x1c3038, col: false });
  for (const s of [-1, 1])
    for (const [a, b] of s > 0
      ? [
          [Z0 - 1.5, 84],
          [90, 99],
          [105, Z1 + 1.5],
        ]
      : [
          [Z0 - 1.5, 81.5],
          [88.5, Z1 + 1.5],
        ])
      k.box(AX + s * 2.05, TOP, (a + b) / 2, 0.7, 0.5, b - a, stone({ wet: 0.5 })); // openings where the overflow leaves and where the shafts throw you in
  for (let z = Z0 + 6; z < Z1; z += 12) lowLamp(k, AX - 2.05, TOP + 0.5, z, z % 24 < 12 ? 0 : 1);
}

/** Two ways down, both of them wet. */
function overflows(k) {
  fut.chute(k, [242.6, TOP + 0.05, 85], [226, 58.05, 85], { w: 4.6, kind: 'spillway', end: 'run' }); // into the Reservoir, and halfway across it
  fut.chute(k, [AX, TOP + 0.04, Z1 + 1.6], [AX - 0.5, 50.1, 164], { w: 4.4, kind: 'spillway', end: 'run' }); // over the end: forty metres
}

/** [x, roof, z, radius, height]: the breath of the pumps comes up here, strong enough to stand on. */
const SHAFTS = [
  [258, 61, 87, 2.4, 13],
  [258, 61, 102, 2.4, 13],
  [160, 53, 64, 2.3, 12],
  [207, 55, 143, 2.3, 11],
  [242, 58, -30, 2.3, 16],
];
function shafts(k) {
  for (const [x, y, z, r, h] of SHAFTS)
    k.at([0, y, 0], 0, () => {
      life.updraftVent(k, x, z, { r, h, v: 14, c: COOL, pw: 0 });
      for (const a of [0.8, 2.4, 4, 5.6]) p.barrier(k, x + sin(a) * (r + 1.6), z + cos(a) * (r + 1.6), { yaw: a, w: 1.2, lamp: false });
    });
}

/** A gas tank from another age, five storeys of rivets. You can run round it. */
function gasholder(k) {
  k.at([0, 58, 0], 0, () => {
    const [x, z, r] = [162.4, 37, 5.2];
    k.cyl(x, 0, z, r, 7.4, { m: 'paint', c: TEAL, grime: 1 });
    k.cyl(x, 7.4, z, r - 0.15, 0.3, { m: 'galv', c: PAL.none, wet: 0.8 });
    for (const y of [1.4, 4, 6.8]) k.cyl(x, y, z, r + 0.05, 0.14, { m: 'rust', c: PAL.none, col: false, lod: 1 });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2;
      k.pipe([x + sin(a) * (r + 0.55), 0, z + cos(a) * (r + 0.55)], [x + sin(a) * (r + 0.55), 11, z + cos(a) * (r + 0.55)], 0.12, {
        m: 'rust',
        c: PAL.none,
        f: F.NOWALLRUN | F.THIN,
      });
      const b = ((i + 1) / 10) * PI * 2;
      for (const y of [8.4, 10.9])
        k.beam([x + sin(a) * (r + 0.55), y, z + cos(a) * (r + 0.55)], [x + sin(b) * (r + 0.55), y, z + cos(b) * (r + 0.55)], 0.12, 0.16, {
          m: 'rust',
          c: PAL.none,
        });
    }
    k.anchor(x, 10.6, z + r + 0.6, 'hook');
    k.ring(x, 10.4, z + r + 0.75, 0.3, { m: 'runner', c: PAL.vermilion, t: 0.05 });
    p.wallLamp(k, 0, 0, 0, { i: 0 });
  });
}

/** Two great slow fans over the boosters. They have never stopped, not even that night. */
function pumpTowers(k) {
  for (const [x, z] of [
    [190, -14],
    [207, -14],
  ])
    k.at([x, 59.5, z], 0, () => {
      k.cyl(0, 0, 0, 2.9, 9, { m: 'walltile', c: 0xdadcd4, grime: 0.8 });
      k.cyl(0, 9, 0, 3.3, 0.5, { m: 'stone', c: STONE });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * PI * 2;
        k.beam([sin(a) * 3, 9.5, cos(a) * 3], [sin(a) * 3, 12, cos(a) * 3], 0.2, 0.2, { m: 'galv', c: PAL.none, col: true, f: F.NOWALLRUN });
      }
      k.cyl(0, 12, 0, 3.6, 0.36, { m: 'galv', c: PAL.none, wet: 0.7 });
      for (let i = 0; i < 3; i++)
        k.box(0, 10.6, 0, 5.6, 0.08, 0.9, { m: 'paint', c: TEAL, yaw: (i * PI) / 3, an: ANIM.spinYSlow, sd: 0.4, col: false });
      k.light(0, 9.9, 0, COOL, 1.6, 12, { pw: 1, halo: 1.6 });
      k.cyl(0, 9.52, 0, 1.1, 0.08, { m: 'emit', c: COOL, e: 3, pw: 1, col: false });
    });
}

/** Valves as tall as people, one at every pump house. */
function valves(k) {
  for (const [x, y, z, yaw] of [
    [137, 48, 164.6, PI],
    [164.4, 53, 78, -HALF],
    [180.6, 55, 128, HALF],
    [285.4, 61, 74, -HALF],
    [285.4, 61, 92, -HALF],
    [211, 59.5, 10, -HALF],
  ])
    k.at([x, y, z], yaw, () => {
      k.cyl(0, 0, 0, 0.5, 1.2, { m: 'paint', c: TEAL, grime: 1 });
      k.cyl(0, 1.2, 0, 0.7, 0.16, { m: 'galv', c: PAL.sootTint });
      k.pipe([-2.2, 0.55, 0], [2.2, 0.55, 0], 0.42, { m: 'paint', c: TEAL, grime: 1 });
      k.pipe([0, 1.3, 0], [0, 1.7, 0.2], 0.08, { m: 'galv', c: PAL.none, col: false });
      k.ring(0, 1.8, 0.3, 0.95, { m: 'paint', c: PAL.oxblood, t: 0.06 });
      for (let i = 0; i < 3; i++) k.box(0, 1.76, 0.3, 1.8, 0.08, 0.06, { m: 'paint', c: PAL.oxblood, roll: (i * PI) / 3, col: false, lod: 1 });
    });
  k.at([0, 50, 0], 0, () => life.noteSpot(k, 'c2', 176, 172.6, { yaw: 2.4 }));
}

function cinema(k) {
  k.view('title-cisterns', [233.4, 58.36, 112.4], [194, 63.4, 79]);
  k.view('reservoir', [175, 59.7, 57], [208, 62, 88]);
  k.view('aqueduct', [AX, 69.7, 70], [AX, 67.4, 110]);
  k.view('overflow', [AX, 69.6, 117], [AX, 60, 140]);
  k.view('stones', [205.4, 59.7, 112], [205, 62, 88]);
  k.view('over-cisterns', [300, 128, 190], [196, 52, 70]);
}
