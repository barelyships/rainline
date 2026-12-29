// Lanternway: Times Square, thirty metres further up.
//
//   Broadwater runs through the middle from north to south, twenty-eight metres wide, with the Palace and its lantern on the east bank. Three screens
//   hang over the water, one after the other, left, right, left: whoever trusts them gets across. Everybody else takes the cable from the north.
//
// Red and warm white. Real signs in real colours with dark brick between them, and flat black roofs in front, so that everything is there twice.

import { PAL, F, ANIM } from '../kit.js';
import * as arch from '../architecture.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';
import { town, dress, lampsAtEdges } from './layout.js';
import { old, office } from './roofs.js';

const { PI, sin, cos } = Math,
  HALF = PI / 2,
  N = PI,
  S = 0,
  E = HALF,
  W = -HALF;
const { hotel, theatre, corner, castIron, decoTower, flats, tenement, hkTower, glassTower } = arch,
  plain = { tiers: 1, crown: false };

const ROUTES = {
  'lanternway-glasshouse': [
    [6, -180],
    [27, -180],
    [39, -178],
    [55, -177],
    [71, -176],
    [90, -176],
    [122, -176],
    [134, -177],
  ],
  'lanternway-midtown': [
    [62, -101],
    [61, -116],
    [58, -129],
    [63, -140],
    [75, -140],
    [82, -149],
    [82, -161],
    [84, -174],
    [91, -176],
  ],
  'lanternway-cisterns': [
    [180, -60],
    [177, -80],
    [170, -91],
    [166, -113],
    [166, -125],
    [157, -138],
    [145, -142],
    [138, -151],
    [138, -163],
    [139, -171],
  ],
  'lanternway-north': [
    [146, -184],
    [138, -194],
    [133, -205],
    [126, -222],
    [120, -226],
  ],
  'lanternway-northwest': [
    [84, -176],
    [82, -188],
    [80, -200],
    [74, -216],
    [62, -219],
    [44, -220],
    [30, -216],
    [18, -204],
    [16, -190],
    [22, -181],
  ],
  'lanternway-west': [
    [20, -172],
    [20, -157],
    [24, -142],
    [38, -140],
    [58, -140],
  ],
  'lanternway-northeast': [
    [128, -220],
    [144, -221],
    [155, -222],
    [180, -222],
    [190, -220],
    [206, -208],
    [210, -194],
    [212, -178],
  ],
  'lanternway-east': [
    [148, -178],
    [172, -178],
    [196, -177],
    [208, -176],
    [210, -160],
    [204, -148],
    [200, -128],
    [191.4, -126],
    [180, -128],
  ],
};

const HOUSES = {
  // the west bank
  gatehotel: [hotel, [3.4, 30], [-194, -166], 58, { faces: 's', sign: null, blade: 'nHotel', lit: 0.34, wet: 0.8 }],
  orpheum: [castIron, [36, 62], [-194, -160], 57, { faces: 's', lit: 0.26, wet: 0.95 }],
  chronicle: [corner, [68, 92], [-190, -158], 60, { faces: 'e', dome: false, lit: 0.28, wet: 1 }],
  newsroom: [decoTower, [72, 95], [-152, -124], 57, { ...plain, faces: 'e', lit: 0.26, wet: 1 }],
  savings: [castIron, [35, 66], [-154, -126], 60, { faces: 's', lit: 0.24, wet: 0.8 }],
  belvedere: [hotel, [6, 30], [-160, -128], 61, { faces: 'w', sign: null, blade: 'park', lit: 0.34, wet: 0.7 }],
  southgate: [decoTower, [46, 78], [-119, -98.4], 58, { ...plain, faces: 's', lit: 0.26, wet: 0.95 }],
  mission: [tenement, [6, 38], [-121, -100], 55, { faces: 's', lit: 0.3, wet: 0.7 }],
  printworks: [tenement, [6, 34], [-230, -200], 61, { faces: 'n', lit: 0.28, wet: 0.8 }],
  ballroom: [castIron, [40, 66], [-236, -201], 60, { faces: 'n', lit: 0.26, wet: 0.9 }],
  observatory: [decoTower, [72, 94], [-236, -196], 63, { ...plain, faces: 'e', lit: 0.26, wet: 0.8 }],
  // the east bank
  palace: [decoTower, [120, 158], [-196, -160], 62, { ...plain, faces: 'w', lit: 0.3, wet: 1, name: 'palace' }],
  arcade: [flats, [118, 148], [-154, -128], 59, { faces: 'w', penthouse: false, lit: 0.34, wet: 0.95 }],
  emporium: [castIron, [154, 184], [-152, -122], 61, { faces: 's', lit: 0.3, wet: 0.8 }],
  garment: [tenement, [152, 182], [-116, -88], 59, { faces: 'e', lit: 0.32, wet: 0.8 }],
  eastgate: [hotel, [164, 197], [-82, -56.5], 56, { faces: 's', sign: null, blade: 'nHotel', lit: 0.34, wet: 0.8 }],
  dumpling: [hkTower, [120, 146], [-96, -66], 57, { faces: 'w', wings: 3, huts: 1, lit: 0.4 }],
  majestic: [theatre, [118, 144], [-123, -101], 52, { faces: 'w', blade: 'nJazz', poster: 'petrichor', lit: 0.3 }],
  sunset: [flats, [190, 218], [-150, -112], 62, { faces: 'e', penthouse: false, lit: 0.34, wet: 0.8 }],
  rialto: [hotel, [164, 198], [-196, -160], 60, { faces: 's', sign: null, blade: 'nBar', lit: 0.34, wet: 0.9 }],
  grand: [decoTower, [204, 233], [-196, -158], 64, { ...plain, faces: 'e', lit: 0.3, wet: 0.8 }],
  skylark: [flats, [116, 147], [-234, -202], 60, { faces: 'n', penthouse: false, lit: 0.34, wet: 0.9 }],
  tribune: [castIron, [152, 183], [-240, -204], 63, { faces: 'n', lit: 0.3, wet: 0.8 }],
  winter: [tenement, [189, 220], [-240, -202], 60, { faces: 'n', lit: 0.34, wet: 0.8 }],
};

export function build(k) {
  const h = town(k, HOUSES, ROUTES, { through: SLIDES });
  broadwater(k);
  lowMarket(k);
  palace(k, h.palace);
  signs(k, h);
  bigO(k, h.newsroom);
  slides(k);
  cables(k);
  vignettes(k, h);
  const taken = {
    palace: [
      [139, -177, 7],
      [124, -178, 5],
    ],
    newsroom: [[84, -138, 11]],
    chronicle: [[80, -168, 5]],
    southgate: [[62, -108, 7]],
    arcade: [[132, -141, 8]],
    orpheum: [[49, -177, 6]],
    skylark: [[132, -218, 5]],
  };
  for (const [name, b] of Object.entries(h))
    if (name !== 'palace' && name !== 'majestic')
      dress(
        k,
        b,
        ROUTES,
        ['orpheum', 'savings', 'printworks', 'ballroom', 'garment', 'winter', 'tribune', 'mission'].includes(name) ? old(1) : office(1),
        {
          taken: [
            ...(taken[name] ?? []),
            ...SLIDES.flatMap(([a, c]) => [0, 0.33, 0.66, 1].map((t) => [a[0] + (c[0] - a[0]) * t, a[2] + (c[2] - a[2]) * t, 3])),
          ],
        },
      );
  for (const [y, a, b, n] of [
    [60, [36, -140], [36, -128], 0],
    [61, [168, -150], [168, -124], 4],
    [59, [153, -102], [181, -102], 4],
    [63, [168, -238], [168, -206], 4],
    [60, [41, -211], [65, -211], 4],
  ])
    if (n) k.at([0, y, 0], 0, () => p.pipeBridge(k, a, b, { clear: 1.06, n }));
  lampsAtEdges(k, Object.values(h), ROUTES, (q, x, z, o) => p.poleLamp(q, x, z, { ...o, h: 3.2, c: PAL.lampWarm, i: 1.5, r: 11 }), { every: 3 });
  fut.supertall(k, {
    x: 224,
    z: -124,
    w: 19,
    d: 19,
    top: 206,
    kind: 'cells',
    seed: 31,
    lit: 0.14,
    pw: 1,
    name: 'Bellflower Court',
    base: 62,
    door: { side: 'w', gap: 0 },
    first: 0,
  });
  fut.supertall(k, {
    x: 220,
    z: -80,
    w: 22,
    d: 22,
    top: 182,
    kind: 'twist',
    seed: 32,
    lit: 0.14,
    pw: 1,
    name: 'The Corkscrew',
    base: 56,
    door: { side: 'w', gap: 12 },
    first: 0,
    free: [[90, 0]],
  });
  cinema(k);
}

// ---- over the water --------------------------------------------------------------------------------------------------------------------------------------

/** Three screens on masts in the middle of the street. The weather, the ferries, and the weather again. */
function broadwater(k) {
  k.at([0, 59.4, 0], 0, () => {
    for (const [x, z, yaw, sign, y] of [
      [97.4, -173.2, N, 'forecast', 0.2],
      [105.6, -178.6, S, 'departures', 0.1],
      [113.8, -173.2, N, 'forecast', 0.4],
    ])
      fut.wallrunPanel(k, x, z, { yaw, w: 9.8, h: 4.5, y, kind: 'screen', sign, back: 0.7 });
  });
  for (const [x, z] of [
    [94, -172],
    [100.8, -172],
    [102.4, -179.8],
    [108.8, -179.8],
    [110.4, -172],
    [117.2, -172],
  ]) {
    k.cyl(x, 55, z, 0.3, 10, { m: 'panel', c: PAL.dark, f: F.NOWALLRUN });
    k.cyl(x, 65, z, 0.14, 2.4, { m: 'emit', c: PAL.lampSoft, e: 1.4, col: false });
  }
  for (const z of [-172, -179.8]) {
    // they stand on trusses from house to house, so that the canyon below stays open
    for (const y of [53.9, 55.1]) k.beam([93.6, y, z], [121.4, y, z], 0.3, 0.26, { m: 'panel', c: PAL.dark, col: y > 55, f: F.NOWALLRUN });
    for (let i = 0; i < 14; i++)
      k.beam([94 + i * 2, i % 2 ? 53.9 : 55.1, z], [96 + i * 2, i % 2 ? 55.1 : 53.9, z], 0.1, 0.1, { m: 'panel', c: PAL.dark, lod: 1 });
  }
  for (const [x, z, yaw] of [
    [95.2, -146, E],
    [117.8, -140, W],
    [92.2, -180, E],
    [119.8, -168, W],
    [118, -112, W],
  ])
    life.mooring(k, x, z, { yaw, ladder: 8, boats: 2 });
  for (const [z, a, b, pw] of [
    [-150, 55, 57, 0],
    [-134, 58, 59.5, 1],
    [-160, 57, 58, 1],
    [-200, 60, 58, 0],
    [-214, 61, 58, 1],
  ])
    life.stringLights(k, [94, a, z], [118, b, z - 1], 1.8, { pw, i: 0.34, lampEvery: 6 });
}

/** Where the gutter through Broadwater ends: a market on a deck between the houses, twenty metres below the roofs. The people here never look up when somebody lands. */
function lowMarket(k) {
  const Y = 36,
    x0 = 101,
    x1 = 115,
    z0 = -256,
    z1 = -219,
    mx = (x0 + x1) / 2,
    mz = (z0 + z1) / 2;
  k.box(mx, Y - 0.3, mz, x1 - x0, 0.3, z1 - z0, { m: 'wood', c: PAL.woodDark, wet: 0.95 });
  k.box(mx, Y - 0.75, mz, x1 - x0 - 1, 0.45, z1 - z0 - 1, { m: 'rust', c: PAL.none, col: false });
  for (let z = z0 + 3; z < z1; z += 7.6)
    for (const [x, w] of [
      [x0, 94.4],
      [x1, 119.4],
    ]) {
      k.beam([x, Y - 0.4, z], [w, Y + 11, z], 0.05, 0.05, { m: 'galv', c: PAL.none, lod: 1 });
      k.cyl(x, -6, z, 0.3, Y + 5.6, { m: 'rust', c: PAL.none, f: F.NOWALLRUN });
    } // hung from the walls, and just to be sure on legs as well
  for (const [a, b] of [
    [z0, -246],
    [-243, -230],
    [-227, z1],
  ])
    for (const x of [x0 + 0.1, x1 - 0.1])
      p.rail(
        k,
        [
          [x, Y, a],
          [x, Y, b],
        ],
        { m: 'rust' },
      );
  k.at([0, Y, 0], 0, () => {
    life.noodleStall(k, 103.2, -249, { yaw: E, neon: true });
    life.marketStall(k, 103, -240.6, { yaw: E, goods: 'fruit' });
    life.marketStall(k, 103, -235.4, { yaw: E, goods: 'fish', c: 0x8a5e50 });
    life.cafeCorner(k, 112.4, -238, { yaw: W });
    life.marketStall(k, 113, -230.6, { yaw: W, goods: 'fruit', c: 0x5f7596 });
    life.vendingMachine(k, 101.9, -229.4, { yaw: E });
    life.bicycle(k, 114.2, -226, { yaw: 0.1, c: 0xa8402f });
    life.cat(k, 104.6, -245, { yaw: 1.2, pose: 'sit' });
    p.crates(k, 114, -234, { n: 3, yaw: 0.3 });
    for (const z of [-224, -230.5, -237, -243.5, -250]) {
      life.stringLights(k, [x0, 4.6, z], [x1, 4.6, z - 0.6], 0.7, { every: 0.8, lampEvery: 5, pw: 0 });
      if (z < -226) for (const x of [104.6, 111.4]) life.paperLantern(k, x, 3.4, z + 2.8, { r: 0.24, c: x < 108 ? 0xff5a26 : 0xffb35a, i: 0.36 });
    }
    life.updraftVent(k, 112.2, -252, { r: 1.9, h: 25, v: 15, pw: 0 });
    life.noteSpot(k, 'l3', 104.4, -253.6, { yaw: E }); // and this is how you get back up
    fut.wallrunPanel(k, 107, z0 - 0.4, { w: 9, h: 4.4, y: 0.3, kind: 'screen', sign: 'departures' });
  });
  k.at([116, Y, -228.5], W, () => {
    const h = 24.6;
    k.solid(0, 0, 0.1, 0.72, h, 0.12, { f: F.CLIMB | F.NOWALLRUN, s: 'metal' });
    k.pipe([0, 0, 0.1], [0, h, 0.1], 0.08, { m: 'runner', c: PAL.vermilion, col: false });
    for (let y = 0.6; y < h; y += 1.6) k.box(0, y, 0.06, 0.26, 0.06, 0.14, { m: 'galv', c: PAL.none, col: false, lod: 1 });
  }); // or up the wall, for those who do not trust the wind
  k.view('low-market', [106.4, Y + 1.7, -221], [107, Y + 2.4, -240]);
}

/** The lantern keeper of Lanternway had the best seat in the house. */
function palace(k, b) {
  b.roof(() => {
    life.lanternTower(k, 139, -177, { id: 'lanternway', color: 0xff8a5a, radius: 150, yaw: W, body: 0x5a3a36 });
    p.roofSign(k, 121.4, -188.2, 'roofHalcyon', { yaw: W, w: 13, pw: 1 });
    p.roofSign(k, 121.4, -166.4, 'roofHalcyon', { yaw: W, w: 10, pw: 1 });
    p.bulkhead(k, 154.6, -192, { yaw: W, pw: 1 });
    p.machineRoom(k, 153.6, -164, { yaw: W, pw: 1 });
    p.airHandler(k, 128, -192.6, { w: 3.6 });
    p.skylight(k, 148, -168, { yaw: E, pw: 1 });
    p.vent(k, 131, -164, 'turbine');
    p.vent(k, 150, -185, 'goose');
    life.bench(k, 128.6, -169, { yaw: W });
  });
  b.wall('w', -178, 9, () => {
    k.box(0, 0, 2.4, 22, 3.2, 4.8, { m: 'paint', c: 0x3a2c28, wet: 0.5 });
    k.box(0, 0.1, 4.86, 21, 3, 0.1, { m: 'emit', c: 0xffe0b8, e: 0.9, pw: 1, col: false });
    for (const y of [-0.05, 3.2]) k.box(0, y, 2.4, 22.2, 0.08, 4.9, { m: 'emit', c: 0xffb070, e: 2, pw: 1, col: false });
    k.light(0, -0.6, 3, PAL.lampWarm, 3, 16, { pw: 1 });
  }); // the old marquee, still holding its breath
  for (const u of [-190, -166]) b.wall('w', u, 26, () => p.bladeSign(k, 0, 0, 0, 'park', { scale: 2.1, pw: 1 }));
}

// ---- signs ------------------------------------------------------------------------------------------------------------------------------------------------

/** What hangs where. Two thirds of it waits for the lantern. */
function signs(k, h) {
  // screens and billboards on the roofs, each with a wet roof in front of it
  h.chronicle.roof(() => {
    p.billboard(k, 80, -160.4, 'cloudStreet', { yaw: S, w: 9, h: 19.9, legs: 2.4 });
  }); // seen from the newsroom, and from half the city
  h.savings.roof(() => p.billboard(k, 50.4, -151.4, 'swim', { yaw: S, legs: 2.6, pw: 1 }));
  h.southgate.roof(() => p.billboard(k, 62, -117, 'pluvia', { yaw: S, legs: 3.2, pw: 1 }));
  h.orpheum.roof(() => p.billboard(k, 38, -186.6, 'watch', { yaw: E, legs: 2.4, pw: 1 }));
  h.arcade.roof(() => p.billboard(k, 146, -141, 'umbrella', { yaw: W, w: 5, h: 11, legs: 1.6 }));
  h.emporium.roof(() => p.billboard(k, 169, -150.6, 'dryseason', { yaw: S, legs: 2.6, pw: 1, back: 'forecast' }));
  h.skylark.roof(() => p.billboard(k, 131, -232.4, 'herons', { yaw: S, legs: 2.8, pw: 1 }));
  h.rialto.roof(() => p.billboard(k, 181, -194.4, 'cracker', { yaw: S, legs: 2.4, pw: 1 }));
  h.grand.roof(() => p.billboard(k, 206, -178, 'tea', { yaw: W, legs: 2.6, pw: 1 }));
  h.sunset.roof(() => p.billboard(k, 192, -140, 'lamps', { yaw: W, w: 11, legs: 2.6, pw: 1 }));
  // neon and channel letters down the fronts
  const on = (name, side, u, y, sign, o = {}) => h[name].wall(side, u, y, () => (o.flat ? p.wallSign : p.bladeSign)(k, 0, 0, 0, sign, o));
  for (const [name, side, u, y, sign, o] of [
    ['chronicle', 'e', -184, 30, 'nMoon', { scale: 1.8 }],
    ['chronicle', 'e', -164, 22, 'nBar', { scale: 1.5, pw: 1 }],
    ['chronicle', 'e', -176, 40, 'bank', { flat: true, scale: 1.4, pw: 1 }],
    ['newsroom', 'e', -146, 34, 'nNoodles', { scale: 1.9 }],
    ['newsroom', 'e', -130, 24, 'nPharmacy', { scale: 2.2 }],
    ['newsroom', 'e', -138, 44, 'grocer', { flat: true, scale: 1.4, pw: 1 }],
    ['observatory', 'e', -204, 26, 'nTea', { scale: 2.2, pw: 1 }],
    ['observatory', 'e', -222, 38, 'baths', { scale: 2, pw: 1 }],
    ['arcade', 'w', -150, 26, 'nLaundry', { scale: 1.4, pw: 1 }],
    ['arcade', 'w', -134, 38, 'nMoon', { scale: 1.6, pw: 1 }],
    ['skylark', 'w', -210, 30, 'nSwift', { scale: 1.8, pw: 1 }],
    ['skylark', 'w', -226, 20, 'nFish', { scale: 1.5 }],
    ['majestic', 'w', -104, 16, 'nNoodles', { scale: 1.4, pw: 1 }],
    ['orpheum', 's', 49, 45, 'petrichor', { flat: true, scale: 0.9 }],
    ['savings', 's', 42, 43, 'eel', { flat: true, scale: 0.95, pw: 1 }],
    ['savings', 'e', -140, 42, 'nArrow', { scale: 1.6 }],
    ['belvedere', 'e', -140, 44, 'halcyon', { flat: true, scale: 0.95, pw: 1 }],
    ['emporium', 's', 160, 44, 'nRepair', { scale: 1.6, pw: 1 }],
    ['garment', 'e', -100, 40, 'nLaundry', { scale: 1.3, pw: 1 }],
    ['eastgate', 'w', -70, 40, 'nTea', { scale: 1.8, pw: 1 }],
    ['rialto', 'w', -170, 42, 'ghostStorage', { flat: true, pw: 1 }],
    ['palace', 's', 139, 47, 'ghostTonic', { flat: true, pw: 1 }],
  ])
    on(name, side, u, y, sign, o);
}

/** All that is left of the old ORPHEUM letters is one O, four metres across. It has been jumped through ever since. */
function bigO(k, b) {
  b.roof(() => {
    const y = 2.7,
      r = 2.05;
    k.ring(84.4, y, -150.6, r, { m: 'emit', c: 0xff4a3a, e: 3.4, t: 0.055 });
    k.ring(84.4, y, -150.72, r, { m: 'paint', c: PAL.black, t: 0.09 });
    k.light(84.4, y, -149.4, 0xff5a44, 1.6, 12, { halo: 2.6, shadow: false });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2;
      k.solid(84.4 + cos(a) * r, y + sin(a) * r - 0.14, -150.7, 0.5, 0.28, 0.28, { s: 'metal', f: F.NOWALLRUN | F.NOGRAB });
    }
    for (const s of [-1, 1])
      k.beam([84.4 + s * 1.5, 0, -151.3], [84.4 + s * 1.7, y - 0.8, -150.8], 0.12, 0.12, {
        m: 'rust',
        c: PAL.none,
        col: true,
        f: F.THIN | F.NOWALLRUN,
      });
    k.wedge(84.4, 0, -147.4, 2.2, 0.62, 3, { yaw: 0, m: 'ply', c: PAL.none });
    k.box(84.4, 0.6, -148.8, 2.2, 0.03, 0.3, { m: 'runner', c: PAL.vermilion, col: false });
  });
}

// ---- ways down and ways across ----------------------------------------------------------------------------------------------------------------------------------

const SLIDES = [
  [[131, 62.06, -160.6], [131, 59.06, -146], 'atrium'],
  [[205, 64.06, -186], [190, 60.06, -185], 'pv'],
  [[190, 62.06, -136], [176, 61.02, -134], 'pv'],
  [[159, 61.06, -140], [142, 59.06, -143], 'atrium'],
  [[27, 61.06, -157], [27, 58.06, -172], 'pv'],
];
function slides(k) {
  for (const [a, b, kind] of SLIDES) fut.chute(k, a, b, { w: 4.2, kind, end: 'run', pw: 1 });
}

/** Two cables across Broadwater: from the observatory to the skylark, and back again further south. */
function cables(k) {
  life.zipline(k, [90.6, 63, -210], [121.6, 60, -216], {});
  life.zipline(k, [121.4, 59, -144], [90.4, 57, -134], { h: 2.9 });
  k.at([0, 60, 0], 0, () => life.hookMast(k, 90.4, -161, { yaw: E, h: 5.4, len: 2.6 }));
  life.buoy(k, 107, 66, -190, { moor: [120.4, 62, -190], pw: 0 });
}

function vignettes(k, h) {
  h.southgate.roof(() => {
    life.noodleStall(k, 72.6, -104.6, { yaw: W, neon: true });
    life.noteSpot(k, 'l1', 74.6, -110.6, { yaw: W });
    for (const z of [-106, -104.6, -103.2]) life.stool(k, 70.6, z, {});
  });
  h.ballroom.roof(() => {
    p.wallSign(k, 0, 0, 0, 'floor9', { lamps: false });
    k.at([62.6, 0, -234.4], S, () => {
      p.scaffold(k, 0, 0, { bays: 1, levels: 1, net: false });
      k.at([0, 2.1, 0.3], 0, () => p.wallSign(k, 0, 0, 0, 'nSwift', { scale: 1.1 }));
    });
    life.noteSpot(k, 'l2', 58.6, -232.6, { yaw: 0.4 });
  });
  h.arcade.roof(() => {
    life.cafeCorner(k, 122.4, -150.6, { yaw: 0 });
    life.bistroTable(k, 126, -147, {});
    life.stringLights(k, [120, 3, -148], [128, 3, -152], 0.4, { pw: 1 });
  });
  h.tribune.roof(() => {
    life.radioHut(k, 178.6, -235, { yaw: 0 });
    life.sleepingCat(k, 175, -236, { yaw: 0.4 });
  });
  h.garment.roof(() => life.washing(k, 160, -96, { yaw: 0.2, w: 5.2, lines: 3 }));
  h.winter.roof(() => {
    life.umbrella(k, 212, -210, { kind: 'market' });
    life.chessTable(k, 212, -214.6, {});
  });
  h.dumpling.roof(() => life.marketStall(k, 133, -79, { yaw: 0, goods: 'fish' }));
  k.at([0, 0, 0], 0, () => {
    for (const [x, z] of [
      [106, -156],
      [108, -204],
    ])
      k.sphere(x, 1.4, z, 0.12, { m: 'emit', c: PAL.lampWarm, e: 6, an: ANIM.bob });
  });
}

function cinema(k) {
  k.view('title-lanternway', [82, 57.4, -126.6], [81, 64.6, -160]);
  k.view('broadwater', [91.4, 61.7, -175.8], [118, 61, -176.2]);
  k.view('canyon-lanternway', [106, 44, -128], [106, 34, -190]);
  k.view('palace', [130, 63.7, -164], [139, 67.4, -178]);
  k.view('southgate', [62, 59.7, -100], [60, 63.4, -118]);
  k.view('lanternway-water', [104, 2.2, -126], [106, 12, -190]);
  k.view('over-lanternway', [30, 130, -92], [130, 50, -190]);
}
