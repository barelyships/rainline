// Midtown: the ring of towers around the Spire, the crossroads of the game.
//
//   Everything slopes towards the Spire. Whichever of the six gates you come in by, the last roof before the Spire is reached by a long slide:
//   down solar panels, down the glass over somebody's atrium, down a spillway. Seen from above, the city is a bowl with a tower in the middle.
//
// Pale stone, glass, long quiet reflections and hardly anybody at home. No accent colour here, only light.

import { PAL, F } from '../kit.js';
import * as arch from '../architecture.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';
import { town, dress, lampsAtEdges } from './layout.js';
import { office, old, garden } from './roofs.js';

const HALF = Math.PI / 2;
const { decoTower, glassTower, brutalist, hotel, corner, flats, castIron, warehouse } = arch,
  flat = { tiers: 1, crown: false },
  stone = { ...flat, wet: 0.85 };

/** Main streets: from every gate to the nearest entry of the Spire, and around it. */
const ROUTES = {
  'midtown-southwest': [
    [-24, 109],
    [-15, 101],
    [0, 99],
    [4, 82],
    [3, 68],
    [0, 51],
  ],
  'midtown-southeast': [
    [46, 109],
    [41, 95],
    [38, 80],
    [26, 62],
    [10, 61],
    [0, 51],
  ],
  'midtown-west': [
    [-108, 62],
    [-90, 62],
    [-77, 65],
    [-62, 66.2],
    [-39, 65.6],
    [-24, 63.5],
    [-8, 62],
    [0, 51],
  ],
  'midtown-west-spire': [
    [-98, 60],
    [-96, 50],
    [-96, 38],
    [-88, 28],
    [-75, 29],
    [-62, 19],
    [-62, 2],
    [-51, 0],
  ],
  'midtown-northwest': [
    [-62, -90],
    [-61, -74],
    [-61, -63],
    [-61, -23],
    [-61, -9],
    [-51, 0],
  ],
  'midtown-north': [
    [-60, -89],
    [-52, -80],
    [-40, -74],
    [-22, -62.5],
    [-6, -60.5],
    [0, -51],
  ],
  'midtown-northeast': [
    [62, -90],
    [52, -80],
    [40, -74],
    [22, -64],
    [6, -61],
    [0, -51],
  ],
  'midtown-northeast-spire': [
    [63, -90],
    [63, -73],
    [63, -61],
    [63, -23],
    [62, -9],
    [51, 0],
  ],
  'midtown-east': [
    [109, 62],
    [87, 63],
    [75, 66],
    [56, 66],
    [44, 66],
    [24, 62.5],
    [10, 61],
    [0, 51],
  ],
  'midtown-east-spire': [
    [108, 60],
    [96, 50],
    [96, 39],
    [86, 31],
    [74, 31],
    [62, 19],
    [62, 2],
    [51, 0],
  ],
  'midtown-garden': [
    [-96, 38],
    [-95, 15],
    [-94, 3],
    [-93, -21],
    [-93, -34],
    [-83, -44],
    [-71, -44],
  ],
  'midtown-station': [
    [96, 38],
    [96, 23],
    [95, 11],
    [94, -11],
    [94, -26],
    [85, -38],
    [73, -40],
  ],
};

const HOUSES = {
  // south
  westcorner: [corner, [-40, -9], [93, 112], 50, { faces: 's', dome: false, lit: 0.24, wet: 0.85 }],
  arcade: [castIron, [-4, 16], [78, 108], 53, { faces: 's', lit: 0.2, wet: 0.7, party: '' }],
  bank: [decoTower, [34, 60], [92, 112], 54, { ...stone, faces: 's', lit: 0.2 }],
  exchange: [decoTower, [-14, 14], [49, 71.5], 52, { ...stone, faces: 'n', lit: 0.18, wet: 1, roof: 'paver' }],
  glassworks: [glassTower, [-42, -20], [57, 87], 57, { faces: 'w', plant: false, lit: 0.26, wet: 0.9 }],
  crown: [decoTower, [20, 47], [55, 85], 57, { ...stone, faces: 'e', lit: 0.2 }],
  // east
  ledger: [brutalist, [53, 78], [52, 83], 58, { faces: 's', lit: 0.2, wet: 0.7 }],
  eastgate: [hotel, [84, 110], [48, 76], 54, { faces: 'e', sign: null, blade: 'nHotel', lit: 0.3, wet: 0.7 }],
  customs: [castIron, [83, 109], [20, 42], 57, { faces: 'n', lit: 0.22, wet: 0.8 }],
  tribune: [decoTower, [50, 77], [17, 45], 59, { ...stone, faces: 'e', lit: 0.22 }],
  eaststep: [decoTower, [49, 74], [-14, 10], 54, { ...stone, faces: 'w', lit: 0.18, wet: 1, roof: 'paver' }],
  terminus: [flats, [81, 107], [-14, 14], 60, { faces: 'w', penthouse: false, lit: 0.24, wet: 0.8 }],
  meridian: [glassTower, [50, 76], [-64, -20], 57.5, { faces: 'w', plant: false, lit: 0.26, wet: 0.95 }],
  archive: [warehouse, [82, 108], [-52, -22], 61, { faces: 'e', lit: 0.14, wet: 0.7 }],
  // north
  northwest: [hotel, [-78, -49], [-92, -72], 60, { faces: 'n', sign: null, blade: 'park', lit: 0.3, wet: 0.7 }],
  almanac: [decoTower, [-43, -19], [-88, -56], 62.5, { ...stone, faces: 'w', lit: 0.2 }],
  northstep: [decoTower, [-13, 13], [-71, -49], 56, { ...stone, faces: 's', lit: 0.18, wet: 1, roof: 'paver' }],
  observer: [castIron, [19, 43], [-87, -56], 60, { faces: 'e', lit: 0.22, wet: 0.75 }],
  northeast: [flats, [49, 78], [-92, -70], 58, { faces: 'n', penthouse: false, lit: 0.26, wet: 0.8 }],
  // west
  westgate: [decoTower, [-110, -86], [48, 76], 58, { ...stone, faces: 'w', lit: 0.22 }],
  printers: [warehouse, [-80, -60], [56, 84], 60, { faces: 's', lit: 0.16, wet: 0.8 }],
  surveyor: [brutalist, [-110, -84], [12, 42], 61, { faces: 'w', lit: 0.22, wet: 0.7 }],
  courier: [flats, [-78, -49.5], [16, 50], 59, { faces: 'w', penthouse: false, lit: 0.24, wet: 0.8 }],
  weststep: [decoTower, [-73, -49], [-14, 10], 54, { ...stone, faces: 'e', lit: 0.18, wet: 1, roof: 'paver' }],
  hidden: [arch.brownstones, [-108, -79], [-24, 6], 58, { faces: 'w', lit: 0.2, wet: 0.5, roof: 'gravel' }],
  lithograph: [castIron, [-106, -80], [-58, -30], 61.5, { faces: 'n', lit: 0.2, wet: 0.75 }],
  longacre: [glassTower, [-74, -49], [-66, -20], 57.5, { faces: 'w', plant: false, lit: 0.24, wet: 0.95 }],
};
const PLAZAS = ['exchange', 'eaststep', 'northstep', 'weststep']; // the four roofs at the foot of the Spire stay open and wet: nothing there but a mirror
const OLD = ['arcade', 'customs', 'printers', 'observer', 'lithograph', 'archive'];

export function build(k) {
  const h = town(k, HOUSES, ROUTES);
  slides(k);
  canyon(k);
  bridges(k);
  plazas(k, h);
  hiddenGarden(k, h.hidden);
  towers(k);
  h.crown.roof(() => crownRoof(k));
  h.glassworks.roof(() => afterTheCanyon(k));
  h.meridian.roof(() => longRoof(k, 63, -42));
  h.longacre.roof(() => longRoof(k, -61, -42));
  h.terminus.roof(() => terminus(k));
  const taken = {
    crown: [[42, 60, 5]],
    meridian: [[63, -42, 7]],
    longacre: [[-61, -42, 7]],
    terminus: [[103, 9, 4]],
    surveyor: [],
    glassworks: [[-23, 74, 3]],
  };
  for (const [name, b] of Object.entries(h))
    if (!PLAZAS.includes(name) && name !== 'hidden')
      dress(k, b, ROUTES, OLD.includes(name) ? old(0) : office(0), {
        taken: [
          ...CHUTES.flatMap(([a, c]) => [0, 0.25, 0.5, 0.75, 1].map((t) => [a[0] + (c[0] - a[0]) * t, a[2] + (c[2] - a[2]) * t, 3])),
          ...(taken[name] ?? []),
        ],
      });
  lampsAtEdges(k, Object.values(h), ROUTES, (q, x, z, o) => p.poleLamp(q, x, z, { ...o, h: 3.2, c: PAL.lampNeutral, i: 1.5, r: 11 }), { every: 2 });
  cinema(k);
}

// ---- the bowl ---------------------------------------------------------------------------------------------------------------------------

/** [from, to, kind]: heights are roof heights plus a hand's breadth. */
const CHUTES = [
  [[-22.5, 57.06, 63.6], [-6.5, 52.06, 62.2], 'atrium'],
  [[62, 59.06, 19.5], [62, 54.06, 2.5], 'pv'],
  [[-62, 59.06, 18.5], [-62, 54.06, 1.5], 'atrium'],
  [[-21, 62.56, -62.6], [-3.5, 56.06, -60.4], 'spillway'],
  [[21.5, 60.06, -64], [6, 56.06, -61], 'pv'],
  [[22.5, 57.06, 62.6], [7, 52.06, 61.4], 'pv'],
  [[62.6, 57.56, -22], [62, 54.06, -8.6], 'spillway'],
  [[-61, 57.56, -22], [-61, 54.06, -8.6], 'pv'],
];
function slides(k) {
  for (const [a, b, kind] of CHUTES) fut.chute(k, a, b, { w: 4.2, kind, end: 'run' });
}

/** Between the printers and the glassworks the street is eighteen metres wide. Two wind breaks stand in it, one on either hand. */
function canyon(k) {
  k.at([0, 59.4, 0], 0, () => {
    fut.wallrunPanel(k, -54.6, 68.5, { yaw: Math.PI, w: 10.6, h: 4.4, y: 0, kind: 'baffle', back: 0.7 });
    fut.wallrunPanel(k, -47.4, 63.6, { yaw: 0, w: 10.6, h: 4.4, y: -0.6, kind: 'baffle', back: 0.7 });
  });
  for (const [x, z] of [
    [-58, 69.6],
    [-51.4, 69.6],
    [-50.8, 62.5],
    [-44, 62.5],
  ]) {
    k.cyl(x, -6, z, 0.34, 69.4, { m: 'panel', c: PAL.pale, lod: 0, f: F.NOWALLRUN });
    k.cyl(x, 63.4, z, 0.12, 1.6, { m: 'emit', c: PAL.lampNeutral, e: 1.2, col: false });
  }
  fut.skyBridge(k, [-60.4, 60.02, 78], [-41.6, 57.02, 78], { w: 3 }); // and for everybody else there is a bridge, with a spine to slide down
}
function bridges(k) {
  fut.skyBridge(k, [16.4, 53.02, 99], [33.6, 54.02, 99], { w: 3.2 });
  fut.gangway(k, [47, 57.02, 75], [53, 58.02, 75], {});
}

/** Benches, bollards, and room for a reflection three hundred metres tall. */
function plazas(k, h) {
  const seats = {
    exchange: [
      [-11, 55, HALF],
      [11, 55, -HALF],
    ],
    northstep: [
      [-10.5, -54, HALF],
      [10.5, -54, -HALF],
    ],
    eaststep: [
      [55, -11, 0],
      [70, 7, Math.PI],
    ],
    weststep: [
      [-55, -11, 0],
      [-70, 7, Math.PI],
    ],
  };
  for (const name of PLAZAS)
    h[name].roof(() => {
      for (const [x, z, yaw] of seats[name]) {
        life.bench(k, x, z, { yaw });
        fut.lightBollard(k, x + Math.cos(yaw) * 1.5, z - Math.sin(yaw) * 1.5, {});
        life.crateTree(k, x - Math.cos(yaw) * 1.9, z + Math.sin(yaw) * 1.9, { h: 2.4 });
      }
      const b = h[name];
      for (const [u, v] of [
        [0.06, 0.06],
        [0.94, 0.06],
        [0.06, 0.94],
        [0.94, 0.94],
      ])
        fut.lightBollard(k, b.x0 + (b.x1 - b.x0) * u, b.z0 + (b.z1 - b.z0) * v, {});
    });
}

// ---- roofs worth stopping for ----------------------------------------------------------------------------------------------------------------

/** After a leap like that you want somewhere to sit. */
function afterTheCanyon(k) {
  life.bench(k, -22.6, 74, { yaw: -HALF });
  life.noteSpot(k, 'm2', -23, 76.4, { yaw: -HALF });
  fut.lightBollard(k, -22.6, 71.6, {});
}

/** The tallest billboard of the south side, and a mast for the zipline from the sky lobby. */
function crownRoof(k) {
  p.billboard(k, 33.6, 82.4, 'umbrella', { yaw: 0, legs: 1.2 });
  p.mast(k, 42, 60, { h: 14 });
}

/** Forty metres of nothing but glass and water: a roof for running. */
function longRoof(k, x, z) {
  p.pipeBridge(k, [x - 5.4, z + 6], [x + 5.4, z + 6], { clear: 1.06, n: 4 });
  p.skylight(k, x - 5, z - 4, { yaw: HALF, w: 6, glow: 0.6 });
  p.skylight(k, x + 5, z - 4, { yaw: HALF, w: 6, glow: 0.6 });
  p.duct(
    k,
    [
      [x - 4, z - 11],
      [x + 4, z - 11],
    ],
    {},
  );
}

/** The stair to the ring line begins next to this roof. */
function terminus(k) {
  fut.landingPad(k, 100, 7, { r: 2.6, h: 0.4 });
  p.wallSign(k, 91, 0.2, -13.6, 'loopName', {});
}

/** Somebody has kept a garden between the towers for a very long time, and told nobody. */
function hiddenGarden(k, b) {
  b.roof(() => {
    life.roofTree(k, -103, -17, { pw: 0 });
    life.roofTree(k, -84.6, 0.4, { pw: 0 });
    life.readingNook(k, -103.6, 1.6, { yaw: 2.4 });
    life.noteSpot(k, 'm1', -100.4, -2, { yaw: 1.2 });
    life.stringLights(k, [-103, 3.6, -16], [-85.4, 3.6, 0], 0.8, {});
    life.greenhouse(k, -84.8, -18, { yaw: 0, w: 4.2, d: 7.2, glow: 'warm' });
    life.cat(k, -99, 0.8, { yaw: 2 });
  });
  dress(k, b, ROUTES, garden(0), {
    taken: [
      [-103, -17, 2.6],
      [-84.6, 0.4, 2.6],
      [-103.6, 1.6, 3],
      [-100.4, -2, 1],
      [-84.8, -18, 4.4],
    ],
  });
}

/** The new city, one tower at each corner of the bowl: far enough inside the bends of the Ring Line that a train, and whoever rides on its roof, gets past (tests/trains.test.mjs). */
function towers(k) {
  fut.supertall(k, {
    x: -92,
    z: -74,
    w: 21,
    d: 20,
    top: 214,
    kind: 'twist',
    seed: 3,
    lit: 0.12,
    pw: 0,
    name: 'The Barber Pole',
    base: 60,
    door: { side: 'e', gap: 3.5 },
    first: 0,
  });
  fut.supertall(k, {
    x: 92,
    z: -73,
    w: 21,
    d: 21,
    top: 236,
    kind: 'cells',
    seed: 4,
    lit: 0.12,
    pw: 0,
    name: 'Meridian House',
    base: 58,
    door: { side: 'w', gap: 3.5 },
    first: 0,
    free: [[68.7, 2]],
  });
  fut.supertall(k, {
    x: 91,
    z: 92,
    w: 21,
    d: 21,
    top: 198,
    kind: 'hollow',
    seed: 6,
    lit: 0.12,
    pw: 0,
    name: 'The Wind Harp',
    base: 54,
    door: { side: 'n', gap: 6.5 },
    first: 1,
  });
  fut.supertall(k, {
    x: -95,
    z: 96,
    w: 20,
    d: 20,
    top: 224,
    kind: 'bundle',
    seed: 7,
    lit: 0.12,
    pw: 0,
    name: 'The Candelabra',
    base: 58,
    door: { side: 'n', gap: 12 },
    first: 1,
    swing: -1,
    breeze: -1,
  });
  life.zipline(k, [81.6, 90.3, 84], [8, 52, 66], {}); // out of the sky lobby, over the crown, down to the Exchange
}

function cinema(k) {
  k.view('title-midtown', [-6.4, 52.44, 67.6], [2.4, 66, 30]);
  k.view('exchange', [-9, 53.7, 69], [3, 74, 20]);
  k.view('canyon', [-61.5, 61.7, 66.4], [-45, 60.6, 65.4]);
  k.view('meridian', [63, 59.2, -60], [60, 58, -20]);
  k.view('hidden-garden', [-90.6, 59.7, -3.4], [-103, 59.6, -13]);
  k.view('over-midtown', [-150, 150, 150], [0, 70, 0]);
}
