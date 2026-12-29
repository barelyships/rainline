// Glasshouse Hill: where the city grows its food, and the quietest place in it.
//
//   The roofs climb in steps towards the old conservatory (y 65), and from there four slopes of wet glass run down again, one to each side. Whatever
//   direction you leave the lantern in, you leave it sliding. Between the steps stand greenhouses with a door at both ends: do not stop, run through.
//
// The light of growing lamps behind wet glass, green in every shade, bees, tomatoes, trees that move in the rain.

import { PAL, F, ANIM } from '../kit.js';
import * as arch from '../architecture.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';
import { town, dress, lampsAtEdges } from './layout.js';
import { garden, old } from './roofs.js';

const { PI } = Math,
  HALF = PI / 2,
  ROSE = 0xffdcd6,
  HILL = 65;
const { brownstones, tenement, warehouse, flats, decoTower, castIron, infill } = arch,
  soft = { roof: 'gravel', wet: 0.45 };

const ROUTES = {
  'glasshouse-lanternway': [
    [-6, -180],
    [-24, -180],
    [-39, -180],
    [-51, -180],
    [-75, -180],
    [-87, -179],
    [-102, -172],
    [-119, -172],
    [-132, -177],
  ],
  'glasshouse-midtown': [
    [-62, -101],
    [-62, -118],
    [-62, -131],
    [-74, -141],
    [-84, -140.4],
    [-95, -140.4],
    [-113, -139.6],
    [-132, -138],
    [-146, -143],
    [-146, -158],
    [-141, -170],
  ],
  'glasshouse-gantries': [
    [-180, -60],
    [-180, -85],
    [-181, -98],
    [-182, -115],
    [-182, -128],
    [-182, -147],
    [-181, -160],
    [-180, -174],
    [-160, 65, -174],
    [-148, -177],
  ],
  'glasshouse-north': [
    [-141, -196],
    [-141, 61, -216],
    [-134, -224],
    [-124, -222],
    [-113, -220],
    [-87, -219],
    [-76, -222],
    [-51, -220],
    [-39, -217],
    [-25, -205],
    [-24, -190],
  ],
  'glasshouse-east': [
    [-24, -172],
    [-24, -157],
    [-26, -133],
    [-26, -120],
    [-30, -104],
  ],
  'glasshouse-mews': [
    [-51, -140],
    [-38, -143],
    [-28, -146],
  ],
  'glasshouse-southwest': [
    [-170, -73],
    [-155, -76],
    [-131, -86],
    [-119, -101],
    [-100, -109],
    [-86, -110],
    [-74, -110],
  ],
  'glasshouse-west': [
    [-188, -138],
    [-205, -135],
    [-218, -130],
    [-218, -119],
    [-218, -107],
    [-206, -100],
    [-194, -104],
  ],
  'glasshouse-northwest': [
    [-158, -222],
    [-170, -222],
    [-186, -214],
    [-184, -206],
    [-183, -192],
  ],
};

const HOUSES = {
  conservatory: [decoTower, [-162, -118], [-200, -156], HILL, { faces: 's', tiers: 1, crown: false, roof: 'paver', wet: 0.85, lit: 0.3 }],
  // east, down to Lanternway
  palmcourt: [flats, [-111, -84], [-197, -163], 61, { faces: 's', penthouse: false, ...soft, lit: 0.3 }],
  orchard: [warehouse, [-78, -48], [-198, -162], 58, { faces: 's', ...soft, lit: 0.24 }],
  seedhouse: [castIron, [-42, -3.4], [-194, -167], 57.5, { faces: 's', wet: 0.8, lit: 0.28 }],
  laundry: [tenement, [-42, -10], [-160, -130], 54, { faces: 's', wet: 0.7, lit: 0.3 }],
  mews: [brownstones, [-42, -8], [-123, -100], 55, { faces: 's', ...soft, lit: 0.3 }],
  // south, down to midtown
  rowhouses: [brownstones, [-76, -48], [-156, -128], 57, { faces: 's', ...soft, lit: 0.3 }],
  southgate: [decoTower, [-78, -46], [-121, -98.4], 59.5, { faces: 's', tiers: 1, crown: false, wet: 0.85, lit: 0.26 }],
  terrace: [infill, [-97, -82], [-156, -127], 59, { faces: 's', ...soft, lit: 0.3 }],
  vinery: [warehouse, [-152, -113], [-149, -123], 61.5, { faces: 's', ...soft, lit: 0.26 }],
  cloister: [flats, [-122, -84], [-120, -98.4], 58, { faces: 's', penthouse: false, ...soft, lit: 0.3 }],
  // south-west, down to the Gantries
  mushrooms: [warehouse, [-198, -167], [-150, -125], 62, { faces: 'w', ...soft, lit: 0.16 }],
  cannery: [warehouse, [-198, -166], [-118, -94], 61, { faces: 'w', wet: 0.8, lit: 0.2 }],
  beehouse: [tenement, [-196, -164], [-88, -56.5], 59.5, { faces: 's', ...soft, lit: 0.28 }],
  potting: [castIron, [-158, -126], [-92, -62], 58, { faces: 's', ...soft, lit: 0.26 }],
  compost: [warehouse, [-196, -169], [-197, -157], 60, { faces: 'w', wet: 0.6, lit: 0.14 }],
  westfarm: [warehouse, [-233, -204], [-152, -116], 60, { faces: 'w', ...soft, lit: 0.2 }],
  dairy: [tenement, [-233, -204], [-110, -78], 57, { faces: 'w', ...soft, lit: 0.26 }],
  // north
  apiary: [castIron, [-160, -122], [-238, -207], 61, { faces: 'n', ...soft, lit: 0.26 }],
  library: [decoTower, [-116, -84], [-238, -204], 62, { faces: 'n', tiers: 1, crown: false, wet: 0.85, lit: 0.26 }],
  nursery: [flats, [-78, -48], [-240, -206], 60, { faces: 'n', penthouse: false, ...soft, lit: 0.3 }],
  ferns: [tenement, [-42, -10], [-238, -201], 56, { faces: 'n', ...soft, lit: 0.28 }],
  northwest: [brownstones, [-200, -167], [-238, -203], 58, { faces: 'n', ...soft, lit: 0.26 }],
};

export function build(k) {
  const h = town(k, HOUSES, ROUTES, { through: [...SLOPES.map(outwards), ...WALKS.map(outwards)] });
  conservatory(k);
  slopes(k);
  greenhouses(k);
  verdure(k);
  vents(k);
  treeCranes(k);
  quietCorners(k, h);
  const holds = [
    ...GLASS.map(([, x, z, yaw, w, d]) => {
      const long = Math.abs(Math.sin(yaw)) > 0.5;
      return [x, z, 0, (long ? d : w) / 2, (long ? w : d) / 2];
    }),
  ];
  const taken = [
    ...holds.flatMap(([x, z, , hx, hz]) => {
      const o = [];
      for (let i = -1; i <= 1; i += 0.5) o.push([x + (hx > hz ? i * (hx - hz) : 0), z + (hz > hx ? i * (hz - hx) : 0), Math.min(hx, hz) + 0.8]);
      return o;
    }),
    ...SLOPES.flatMap(([a, b]) => [0, 0.5, 1].map((t) => [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, 3])),
    ...VENTS.map(([x, z, r]) => [x, z, r + 0.8]),
    ...CORNERS,
  ];
  for (const [name, b] of Object.entries(h))
    if (name !== 'conservatory')
      dress(k, b, ROUTES, ['seedhouse', 'laundry', 'cannery', 'library', 'southgate'].includes(name) ? old(1) : garden(1), { taken });
  for (const [y, a, b, n] of [
    [61, [-196.6, -108], [-168, -108], 4],
    [60, [-65, -238], [-65, -208], 4],
    [62, [-196.6, -141], [-184, -141], 4],
  ])
    k.at([0, y, 0], 0, () => p.pipeBridge(k, a, b, { clear: 1.06, n }));
  lampsAtEdges(
    k,
    Object.values(h).filter((b) => b.top < HILL),
    ROUTES,
    (q, x, z, o) => p.poleLamp(q, x, z, { ...o, h: 3, c: PAL.lampSoft, i: 1.4, r: 11 }),
    { every: 3 },
  );
  fut.supertall(k, {
    x: -219,
    z: -192,
    w: 21,
    d: 21,
    top: 178,
    kind: 'cells',
    seed: 41,
    lit: 0.16,
    pw: 1,
    name: 'The Honeycomb',
    base: 60,
    door: { side: 'e', gap: 6, u: -6 },
    first: 0,
    free: [[178, 1]],
  });
  fut.supertall(k, {
    x: -26,
    z: -249,
    w: 16,
    d: 16,
    top: 158,
    kind: 'taper',
    seed: 42,
    lit: 0.14,
    pw: 1,
    name: 'The Little Candle',
    base: 56,
    door: { side: 's', gap: 3 },
    first: 1,
  });
  cinema(k);
}

// ---- the top of the hill --------------------------------------------------------------------------------------------------------------------------------

function conservatory(k) {
  k.at([0, HILL, 0], 0, () => {
    life.lanternTower(k, -140, -178, { id: 'glasshouse', color: 0xe6ffd8, radius: 150, yaw: HALF, body: 0x3f5a4a });
    for (const [x, z] of [
      [-157, -195],
      [-123, -195],
      [-157, -161],
      [-123, -161],
    ])
      life.roofTree(k, x, z, { pw: 1 });
    for (const [x, z, yaw] of [
      [-131, -195, 0],
      [-149, -161, PI],
      [-157, -186, HALF],
      [-123, -170, -HALF],
    ])
      life.bench(k, x, z, { yaw });
    for (const [x, z] of [
      [-150, -188],
      [-130, -188],
      [-150, -168],
      [-130, -168],
    ]) {
      k.cyl(x, 0, z, 1.7, 0.42, { m: 'stone', c: PAL.pale });
      k.cyl(x, 0.42, z, 1.5, 0.04, { m: 'water', c: 0x1c3038, col: false });
      for (let i = 0; i < 5; i++)
        k.cyl(x + Math.sin(i * 1.3) * 0.9, 0.46, z + Math.cos(i * 1.3) * 0.9, 0.22, 0.012, { m: 'leaf', c: PAL.leaf, col: false, lod: 1 });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2;
      fut.lightBollard(k, -140 + Math.sin(a) * 8.4, -178 + Math.cos(a) * 8.4, { pw: i % 3 ? 1 : 0 });
    }
  });
}

/** Four slopes of glass over planted courts, one on each side of the hill, and beside three of them a way up for walkers. */
const SLOPES = [
  [
    [-117.6, HILL + 0.05, -184],
    [-101.6, 61.05, -184],
  ],
  [
    [-141, HILL + 0.05, -200.4],
    [-141, 61.05, -216],
  ],
  [
    [-129, HILL + 0.05, -155.6],
    [-129, 61.55, -141.6],
  ],
  [
    [-162.4, HILL + 0.05, -186],
    [-180, 60.05, -186],
  ],
];
const WALKS = [
  [
    [-118.4, HILL + 0.02, -172],
    [-103, 61.02, -172],
  ],
  [
    [-146, HILL + 0.02, -156.4],
    [-146, 61.52, -142.6],
  ],
];
/** A little longer at both ends, so that the line really crosses both parapets. */
const outwards = ([a, b]) => {
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]),
    x = ((b[0] - a[0]) / l) * 2,
    z = ((b[2] - a[2]) / l) * 2;
  return [
    [a[0] - x, a[2] - z],
    [b[0] + x, b[2] + z],
  ];
};
function slopes(k) {
  for (const [a, b] of SLOPES) fut.chute(k, a, b, { w: 5, kind: 'atrium', end: 'run', pw: 0 });
  for (const [a, b] of WALKS) fut.gangway(k, b, a, { w: 1.8 });
}

/** [roof, x, z, turned by, width, length, light, awake with the lantern?]: the ones in the middle of a route have their doors in line with it. */
const GLASS = [
  [58, -63, -180, HALF, 4.6, 15.6, 'warm', 0],
  [57.5, -31.4, -180, HALF, 4.2, 9.6, 'grow', 1],
  [61.5, -122.4, -139.4, HALF, 4.4, 9.6, 'warm', 0],
  [62, -182, -137.4, 0, 4.4, 12, 'grow', 0],
  [59.5, -180, -72.4, 0, 4.4, 12, 'warm', 1],
  [62, -100, -219.6, HALF, 4.6, 14.4, 'warm', 1],
  [61, -92, -192, HALF, 4.2, 8.4, 'grow', 1],
  [61.5, -143, -127.6, HALF, 4.2, 9.6, 'grow', 1],
  [60, -228, -134, 0, 4.2, 14.4, 'grow', 1],
  [58, -106, -102.6, HALF, 4.2, 9.6, 'warm', 1],
  [56, -34, -225, 0, 4.2, 9.6, 'warm', 1],
  [58, -150, -68, HALF, 4.2, 9.6, 'grow', 1],
];
function greenhouses(k) {
  for (const [y, x, z, yaw, w, d, glow, pw] of GLASS) k.at([0, y, 0], 0, () => life.greenhouse(k, x, z, { yaw, w, d, glow, pw }));
}

/** A farm that goes up instead of out. Its south side is one bright wall of salad, and it runs along the way to midtown. */
function verdure(k) {
  const [x0, x1, z0, z1, top] = [-113, -97, -159, -141.6, 88],
    w = x1 - x0,
    cx = (x0 + x1) / 2;
  k.box(cx, -6, (z0 + z1) / 2, w, top + 6, z1 - z0, { m: 'panel', c: PAL.white, grime: 0.5 });
  k.box(cx, top, (z0 + z1) / 2, w + 0.5, 0.5, z1 - z0 + 0.5, { m: 'paint', c: PAL.white });
  k.at([cx, 0, z1], 0, () => shelves(k, w - 0.8, 56.4, 26, true));
  k.at([x0, 0, (z0 + z1) / 2], -HALF, () => shelves(k, z1 - z0 - 0.8, 62, 20, false));
  k.at([cx, 0, z0], PI, () => shelves(k, w - 0.8, 60, 22, false));
}
/** Rows of green behind glass on a wall that faces +Z, from height y up. close: seen from an arm's length. */
function shelves(k, w, y, h, close) {
  const n = Math.round(h / 1.3);
  k.box(0, y, 0.02, w, h, 0.06, { m: 'paint', c: 0x2c3a32, col: false });
  k.solid(0, y, 0.24, w, h, 0.5, { s: 'glass' });
  k.pane(0, y, 0.5, w, h, 0.03, { o: 0.07, col: false });
  for (let i = 0; i < n; i++) {
    const q = y + 0.25 + i * (h / n);
    k.box(0, q, 0.24, w, 0.07, 0.42, { m: 'paint', c: PAL.white, col: false, lod: 1 });
    k.box(0, q + h / n - 0.14, 0.2, w - 0.2, 0.05, 0.1, {
      m: 'emit',
      c: i % 3 ? PAL.lampNeutral : ROSE,
      e: 2.1,
      pw: i % 2 && !close ? 1 : 0,
      col: false,
    });
    if (close && q < 68)
      for (let j = 0, m = Math.round(w / 0.95); j < m; j++)
        k.bush(((j + 0.5) / m - 0.5) * (w - 0.4), q + 0.26, 0.26, 0.36, {
          ry: 0.24,
          c: [PAL.leaf, PAL.leafWarm, PAL.leafDark, 0x6c4a5a, PAL.leaf][(i + (j >> 2)) % 5],
          lod: q < 63 ? 1 : 2,
        });
    else k.box(0, q + 0.08, 0.26, w - 0.3, 0.36, 0.34, { m: 'leaf', c: [PAL.leaf, PAL.leafWarm, PAL.leafDark][i % 3], col: false });
  }
  for (const s of [-1, 0, 1]) k.box(s * (w / 2 - 0.05), y, 0.5, 0.1, h, 0.08, { m: 'paint', c: PAL.white, col: false });
  for (let q = y + 5, s = -1; q < y + h; q += close ? 6 : 11, s = -s)
    k.light(s * w * 0.22, q, 1.6, PAL.lampNeutral, 1.5, 11, { pw: q > 66 ? 1 : 0, halo: 1.2 });
}

/** The compost works breathe out. Three steps of warm air lead up to the hill. */
const VENTS = [
  [-184, -168, 2.3],
  [-176, -172, 2.3],
  [-226, -124, 2.2],
];
function vents(k) {
  k.at([0, 60, 0], 0, () => {
    for (const [x, z, r] of VENTS) life.updraftVent(k, x, z, { r, h: 12, v: 13, c: PAL.lampSoft, pw: 0 });
    for (const x of [-190, -186]) for (const z of [-192, -188.4]) k.box(x, 0, z, 3, 1, 2.6, { m: 'wood', c: PAL.darkTint, wet: 0.3 });
  });
}

/** Two cranes for lifting trees, and the canal between them. */
function treeCranes(k) {
  k.at([0, 62, 0], 0, () => life.hookMast(k, -168.6, -133, { yaw: HALF, h: 8, len: 4.6 }));
  k.at([0, 61.5, 0], 0, () => life.hookMast(k, -150.6, -138, { yaw: -HALF, h: 7, len: 3.6 }));
  k.at([0, 57, 0], 0, () => life.hookMast(k, -72, -154.6, { yaw: PI, h: 7, len: 2.6 }));
}

// ---- quiet corners ------------------------------------------------------------------------------------------------------------------------------------------

const CORNERS = [
  [-140, -231, 3],
  [-92, -234, 3],
  [-56, -236, 3],
  [-20, -232, 3],
  [-186, -231, 3],
  [-212, -86, 3],
  [-52, -104, 3],
  [-30, -154, 3],
  [-104, -192, 2],
  [-52, -166, 3],
];
function quietCorners(k, h) {
  h.apiary.roof(() => {
    life.beehives(k, -141, -232, { n: 4 });
    life.beehives(k, -137.4, -230, { yaw: 0.4 });
  });
  h.library.roof(() => {
    life.readingNook(k, -92, -234.4, { yaw: 0 });
    life.noteSpot(k, 'h2', -88.8, -232.6, { yaw: 0.6 });
  }); // where you were asleep on the sofa
  h.nursery.roof(() => {
    life.teaCorner(k, -56, -236, {});
  });
  h.ferns.roof(() => {
    life.painterCorner(k, -20, -233, { yaw: 0 });
  });
  h.northwest.roof(() => {
    life.roofTree(k, -186, -231, {});
    life.sleepingCat(k, -183, -229.6, { yaw: 0.8 });
  });
  h.dairy.roof(() => {
    life.marketStall(k, -212, -86, { yaw: -HALF, goods: 'flowers' });
    life.umbrella(k, -214.6, -82, { kind: 'market' });
  });
  h.southgate.roof(() => {
    life.cafeCorner(k, -52, -104.6, { yaw: 0 });
  });
  h.laundry.roof(() => life.washing(k, -30, -154.6, { yaw: 0.1, w: 5, lines: 3, lamp: true }));
  h.orchard.roof(() => {
    life.noteSpot(k, 'h1', -52.4, -166.4, { yaw: 2.4 });
    life.raisedBed(k, -55, -165, {});
    for (let i = 0; i < 4; i++) for (const z of [-194, -190.4]) life.crateTree(k, -73 + i * 5, z, { h: 2.4, fruit: i % 2 ? 0xc8452e : 0xd98a3c });
  });
  h.palmcourt.roof(() => life.bathPlanter(k, -104.6, -192.4, { yaw: 0.4 }));
}

function cinema(k) {
  k.view('title-glasshouse', [-151.6, HILL + 0.42, -161.4], [-139.6, HILL + 5, -178.6]);
  k.view('orchard', [-73.4, 58.9, -174.4], [-60, 59.6, -181.4]);
  k.view('verdure', [-115, 63, -138.4], [-98, 62.8, -141]);
  k.view('conservatory', [-150, HILL + 1.7, -163], [-139, HILL + 4, -179]);
  k.view('glass-slope', [-119.4, HILL + 1.6, -184], [-102, 60, -184]);
  k.view('through', [-71.6, 59.6, -180], [-55, 59.4, -180]);
  k.view('over-glasshouse', [-30, 122, -92], [-140, 56, -182]);
}
