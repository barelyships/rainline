// Saltmarket: the Lower East Side that stayed. The game starts here, on Wren's roof.
//
//                 N  midtown, the Spire
//      NW gate          [LANTERN HOUSE]   bank · pier house · NE gate
//   ---- Canal ----------- (kite) -------------- sky bridge ------------
//      West row   | S |   tin market      drying loft
//                 | a |   net house | flats
//      West row   | l |   tenement  | infill | court        supertall
//      doves      | t |   WREN'S HOUSE
//
// Salt Street runs north under strings of bulbs, straight at the Spire. The first line follows its east side and asks for every move once, in the
// order in which they are easiest to learn: run, vault, jump, slide, wallrun, long slide, tether, climb. The west side is the quiet way: no jump
// there is wider than five metres. Everything further out is for whoever looks around.

import { PAL, F, ANIM } from '../kit.js';
import * as arch from '../architecture.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';
import { house } from './layout.js';

const { PI } = Math,
  HALF = PI / 2;
const N = PI,
  S = 0,
  E = HALF,
  W = -HALF; // the way things face

export function build(k) {
  const salt = saltStreet(k);
  firstLine(k, salt);
  westRow(k);
  eastBlocks(k);
  westBlocks(k);
  canalSide(k);
  backdrop(k);
  water(k);
  routes(k);
}

// ---- the first line ---------------------------------------------------------------------------------------------------------------

/** The houses along the first line, from Wren's roof in the south to the lantern in the north. */
function saltStreet(k) {
  return {
    wren: house(k, arch.tenement, [-4, 24], [252, 274], 48, {
      faces: 'n',
      seed: 11,
      lit: 0.22,
      roof: 'tar',
      wet: 0.95,
      name: 'wrens-house',
      open: {
        n: [
          [15, 12.4],
          [0, 0.1],
        ],
        w: [262, 5],
      },
    }),
    tenement: house(k, arch.tenement, [8.5, 26.5], [231, 248.2], 46.6, {
      faces: 'w',
      seed: 4,
      lit: 0.24,
      roof: 'tar',
      wet: 0.75,
      name: 'tenement',
      open: { s: [15, 11], n: [15, 5], e: [240, 5] },
    }),
    net: house(k, arch.castIron, [8.5, 20.5], [206, 225], 45, {
      faces: 'w',
      seed: 7,
      lit: 0.2,
      roof: 'tar',
      wet: 0.95,
      name: 'net-house',
      open: { s: [14.5, 11], n: [14.5, 11] },
    }),
    flats: house(k, arch.flats, [21, 39], [186, 226], 53.5, {
      faces: 's',
      seed: 3,
      lit: 0.22,
      wet: 0.6,
      name: 'flats',
      penthouse: false,
      open: { w: [217, 6], e: [200, 6], s: [30, 6] },
    }),
    tin: house(k, null, [8.5, 20.5], [177.5, 195.4], 39.2, {
      faces: 'w',
      wall: 'brickpaint',
      color: 0x8f7a6a,
      style: 'loft',
      lit: 0.4,
      parapet: 0,
      roof: 'tar',
      wet: 0.9,
      name: 'tin-market',
    }),
    porch: house(k, arch.tenement, [-4, 21], [154.5, 160], 46.4, {
      faces: 's',
      seed: 21,
      lit: 0.3,
      party: '',
      roof: 'paver',
      wet: 0.8,
      name: 'lantern-porch',
      open: { s: [13, 17] },
    }),
    lantern: house(k, arch.warehouse, [-4, 21], [137, 154.5], 50, {
      faces: 'n',
      seed: 5,
      lit: 0.12,
      roof: 'tar',
      wet: 0.85,
      name: 'lantern-house',
      open: { s: [12, 16], w: [146, 6], e: [146, 6], n: [0, 6] },
    }),
  };
}

function firstLine(k, { wren, tenement, net, flats, tin, porch, lantern }) {
  wren.roof(() => wrensRoof(k));
  tenement.roof(() => laundryRoof(k));
  net.roof(() => netLoft(k));
  k.at([0, 44.9, 0], 0, () => departures(k));
  tinMarket(k, tin);
  flats.roof(() => bootsRoof(k));
  flats.wall('w', 215.4, 47.6, () => p.wallSign(k, 0, 0, 0, 'ghostTonic', {})); // painted on the bricks before the flood, and still true
  flats.wall('w', 190.4, 47.4, () => p.wallSign(k, 0, 0, 0, 'ghostUmbrella', { scale: 0.62 }));
  lampKite(k);
  porch.roof(() => climbHere(k));
  lantern.roof(() => lanternRoof(k));
}

/** Home. A dry corner, a kettle, and the whole way ahead of you laid out in lamps. */
function wrensRoof(k) {
  life.wrensPerch(k, 15, 267, { yaw: N, note: 'letter' });
  k.spawn('start', 15, 0.02, 265.7, 0.05);

  // the ledge: low enough to vault without thinking, red where it counts
  k.box(15, 0, 252.2, 12.4, 0.5, 0.36, { m: 'brick', c: PAL.warmTint, grime: 0.7 });
  k.box(15, 0.5, 252.2, 12.5, 0.06, 0.46, { m: 'stone', c: PAL.pale, col: false });
  k.box(15, 0.56, 252.2, 3.4, 0.025, 0.47, { m: 'runner', c: PAL.vermilion, col: false });
  p.poleLamp(k, 19.6, 253.4, { h: 3.1, c: PAL.lampWarm, i: 1.6, r: 12, yaw: -2.4 });

  // what frames the view: the tank on the left, bulbs overhead, and their reflection in the big puddle
  p.waterTower(k, 2.6, 257.6, { yaw: 0.35, r: 2.1 });
  life.stringLights(k, [4.4, 3.9, 257.4], [22.4, 3.5, 257.9], 0.9, { i: 0.36 });
  life.stringLights(k, [13, 2.8, 265.2], [4.2, 4.1, 258.8], 0.5, { i: 0.3 });
  p.drain(k, 13.4, 255.6);

  // stairs, washing, a skylight over somebody's kitchen
  p.bulkhead(k, 21, 270.6, { yaw: W, lamp: PAL.lampWarm });
  p.dish(k, 22.4, 266.6, { r: 0.5, yaw: 0.6 });
  p.skylight(k, 7.2, 263.6, { yaw: E, glow: 0.7, c: PAL.lampWarm });
  life.washing(k, 0.6, 266.4, { yaw: E, w: 4.4, c: 0x5b7a83 });
  p.chimney(k, 22.7, 258.2, { yaw: E });
  p.chimney(k, -2.6, 272.3, { h: 1.9, pots: 3 });
  p.condenser(k, 9.4, 271.2, { yaw: 0.1 });
  p.condenser(k, 7.4, 271.5, { yaw: 0 });
  p.duct(k, [
    [5.6, 271.4],
    [1.4, 271.4],
    [1.4, 269.6],
  ]);
  p.vent(k, 5.4, 268.4, 'turbine');
  p.vent(k, 10.4, 260.2, 'goose');
  p.vent(k, 21.4, 262.6, 'mushroom');
  p.vent(k, -1.8, 254.4, 'cap');
  p.aerial(k, 11.6, 272.6, 3.4);
  p.conduits(k, [
    [19, 270],
    [18.6, 262.4],
    [22, 262.2],
  ]);
  life.waterButt(k, 18.9, 271.6, { pipe: 2.6 });
  life.crateTree(k, 11.2, 268.2, { h: 2.1 });
  life.pots(k, 19.2, 267.6, { yaw: W, n: 5 });
  life.noteSpot(k, 's1', 18.7, 254.9, { yaw: 0.5 });
  life.gulls(k, [-3.8, 0.98, 256], [-3.8, 0.98, 259], { n: 3, yaw: W });
  life.hopscotch(k, 3.4, 271.6, { yaw: HALF });
}

/** Washing on the left, a water tower to run past on the right, a duct across the way. */
function laundryRoof(k) {
  p.waterTower(k, 22.6, 235.4, { yaw: 0.2, r: 2.2 });
  p.bulkhead(k, 23.4, 244.9, { yaw: W, door: PAL.teal, lamp: PAL.lampWarm });
  p.duct(
    k,
    [
      [10.9, 240.4],
      [21.6, 240.4],
    ],
    { w: 0.8, h: 0.55 },
  ); // the first thing to vault that is not a wall
  life.washing(k, 10.9, 236.4, { yaw: E, w: 3.8, c: 0x7d6a58, lamp: true });
  p.chimney(k, 9.7, 246.2, { yaw: E, w: 1.7 });
  p.airHandler(k, 20.4, 247, { w: 2.6, h: 1.3, d: 1.4, tint: PAL.sage });
  p.crates(k, 18.6, 238.2, { yaw: 0.4, n: 2 });
  p.vent(k, 10.2, 233.2, 'cap');
  p.vent(k, 18.7, 233.6, 'mushroom');
  p.vent(k, 13.2, 243.7, 'stub');
  p.aerial(k, 25.4, 240.2, 2.8);
  p.conduits(k, [
    [21.6, 241.6],
    [12.6, 241.6],
    [12.6, 244.8],
  ]);
  life.pots(k, 25.6, 247.3, { n: 4, w: 1.2 });
  life.bicycle(k, 20.6, 243.2, { yaw: 0.9 });
  life.sleepingCat(k, 18.9, 244.9, { yaw: W });

  // the red board: three metres of runway that the roof does not have
  life.plank(k, [15, 0.02, 233], [15, 0.02, 228.7], { w: 1.15 });
  p.poleLamp(k, 17.6, 231.9, { h: 3, c: PAL.lampWarm, i: 1.5, r: 11, yaw: 2.6 });
}

/** Where the nets are mended. A bundle of services lies across the roof at hip height, and the light is on the other side. */
function netLoft(k) {
  p.pipeBridge(k, [8.9, 214.2], [20.3, 214.2], { clear: 1.06, n: 4, r: 0.1 });
  p.ductRun(
    k,
    [
      [9, 1.98, 214.2],
      [20.2, 1.98, 214.2],
    ],
    { w: 0.95, h: 0.72 },
  ); // too much to vault: this one wants a slide
  p.wallLamp(k, 14.5, 1.7, 213.6, { c: PAL.lampWarm, i: 0, halo: 0 });
  k.at([14.5, 0, 213.68], N, () => {
    k.box(0, 1.12, 0.02, 7.4, 0.05, 0.06, { m: 'emit', c: PAL.lampSoft, e: 7, col: false });
    for (const x of [-2.4, 2.4]) k.light(x, 1.1, 0.3, PAL.lampSoft, 1.1, 10, { dir: [0, -0.8, 1], cone: 150 });
  });
  p.condenserRack(k, 10.1, 221.4, { yaw: E, cols: 2, rows: 1 });
  p.exhaustHood(k, 10, 217.2, { yaw: E, h: 1.8, steam: 0.7 });
  p.vent(k, 18.9, 217.4, 'turbine');
  p.vent(k, 19.4, 222.6, 'cap');
  p.cableDrum(k, 18.9, 210.6, { yaw: 0.6, flat: true });
  p.barrels(k, 9.9, 210.8, { n: 3 });
  p.crates(k, 9.8, 208.2, { yaw: 0.2, n: 3 });
  netsToDry(k, 11.2, 223.6);
}

/** Fishing nets hung over a rail. */
function netsToDry(k, x, z) {
  k.pipe([x - 1.8, 0, z], [x - 1.8, 1.9, z], 0.04, { m: 'wood', c: PAL.none, f: F.THIN });
  k.pipe([x + 1.8, 0, z], [x + 1.8, 1.9, z], 0.04, { m: 'wood', c: PAL.none, f: F.THIN });
  k.pipe([x - 2, 1.86, z], [x + 2, 1.86, z], 0.035, { m: 'wood', c: PAL.none, col: false });
  for (let i = 0; i < 4; i++)
    k.quad(x - 1.3 + i * 0.86, 0.25, z + (i % 2) * 0.05, 0.9, 1.6, {
      m: 'cloth',
      c: [0x4e6660, 0x5c5a49, 0x44595f, 0x625746][i],
      an: ANIM.flutter,
      lod: 1,
    });
  k.detail(2, () => {
    for (let i = 0; i < 9; i++) k.sphere(x - 1.7 + i * 0.42, 0.22 + k.rand() * 0.05, z + 0.03, 0.05, { m: 'wood', c: PAL.vermilion });
  });
}

/** The ferry board, twelve metres long and lit all night. It hangs over the gap, and it holds. */
function departures(k) {
  fut.wallrunPanel(k, 20.42, 200.6, { yaw: W, w: 12.4, h: 3.7, y: 0.1, kind: 'screen', sign: 'departures', back: 0.45 });
  p.catwalk(k, [10, 0.08, 206.3], [10, -0.62, 195.1], { w: 1.1, rails: 'l' }); // for those who would rather walk
}

/** A market hall under a tin roof that starts at your feet and ends in the air. Light from the stalls below shines through strips of glass. */
function tinMarket(k, hall) {
  const low = hall.top,
    ridge = 44.2,
    foot = 179.5,
    head = 192.4,
    cx = 14.5,
    wide = 12,
    rise = ridge - low,
    run = head - foot,
    tilt = Math.atan2(rise, run);
  k.box(cx, low - 0.1, (head + hall.z1) / 2, wide, rise + 0.1, hall.z1 - head, { m: 'brickpaint', c: 0x8f7a6a, grime: 0.8 }); // the end wall, wide enough to land on
  k.box(cx, ridge, (head + hall.z1) / 2, wide + 0.1, 0.05, hall.z1 - head + 0.1, { m: 'galv', c: PAL.none, wet: 0.8, col: false });
  k.wedge(cx, low, (head + foot) / 2, wide, rise, run, { yaw: PI, m: 'corrugated', c: 0xb9c3c4, wet: 0.7, grime: 0.7, turn: true, f: F.SLIDE });
  k.at([cx, (low + ridge) / 2, (head + foot) / 2], [Math.sin(-tilt / 2), 0, 0, Math.cos(-tilt / 2)], () => {
    // lying on the slope, local -Z downhill
    const long = Math.hypot(rise, run);
    for (const x of [-4.1, 0, 4.1])
      for (let i = 0; i < 4; i++) {
        const z = (i - 1.5) * long * 0.22;
        k.box(x, 0.002, z, 0.92, 0.035, long * 0.2, { m: 'paint', c: PAL.dark, col: false, lod: 1 });
        k.box(x, 0.012, z, 0.8, 0.035, long * 0.19, { m: 'emit', c: i === 2 && !x ? PAL.tube : PAL.lampWarm, e: 0.75 + 0.35 * k.rand(), col: false });
      }
    for (const x of [-2.05, 2.05]) k.light(x, 0.7, 0, PAL.lampWarm, 0.6, 7, { shadow: false });
    k.light(0, 0.7, -long * 0.32, PAL.lampWarm, 0.6, 7, { shadow: false });
    k.light(0, 0.7, long * 0.32, PAL.lampWarm, 0.6, 7, { shadow: false });
    for (const s of [-1, 1]) k.box(s * (wide / 2 - 0.12), 0, 0, 0.3, 0.12, long, { m: 'galv', c: PAL.sootTint, col: false, lod: 1 });
  });
  hall.roof(() => {
    k.box(cx, -0.3, hall.z0 - 0.06, wide, 0.3, 0.14, { m: 'runner', c: PAL.vermilion, col: false }); // the lip
    p.poleLamp(k, 9.2, 178.4, { h: 3, c: PAL.lampWarm, i: 1.5, r: 11, yaw: 0.8 });
    life.noteSpot(k, 's2', 19.6, 178.5, { kind: 'post', yaw: -0.5 });
  });
  hall.wall('w', 186, 34, () => p.bladeSign(k, 3.2, -0.2, 0, 'nFish', { scale: 0.8 }));
  k.at([0, ridge, 0], 0, () => {
    p.vent(k, 9.6, 194, 'turbine', 1.1);
    p.vent(k, 19.6, 193.6, 'turbine', 1.1);
  });
}

/** Everybody was buying umbrellas. */
function bootsRoof(k) {
  p.billboard(k, 30, 222.4, 'boots', { yaw: S, legs: 3.4 });
  p.waterTower(k, 34.6, 212.6, { kind: 'steel', yaw: 0.5 });
  p.machineRoom(k, 26, 205.4, { yaw: W, door: PAL.oxblood });
  p.airHandler(k, 34.4, 204.6, { yaw: E });
  p.airHandler(k, 34.4, 193.4, { yaw: E, tint: PAL.pale });
  p.pipeBridge(k, [22.2, 213.4], [30.6, 213.4], { clear: 1.06, n: 3 });
  p.skylight(k, 28.8, 195.4, { yaw: 0, glow: 0.5 });
  p.mast(k, 24.6, 191, { h: 13 });
  p.vent(k, 23.4, 199.4, 'mushroom');
  p.vent(k, 31.6, 200, 'goose');
  p.vent(k, 27, 188.4, 'cap');
  p.radioMast(k, 37, 188.2, {});
  fut.droneCradle(k, 23, 218.6, {});
  life.greenhouse(k, 33.6, 199, { yaw: E, w: 3, d: 3.6, glow: 'grow' });
}

/** A lamp that somebody tied to a balloon, exactly where you need one. */
function lampKite(k) {
  life.buoy(k, 14.4, 50.6, 163.8, { moor: [19.6, 46.5, 158.9] });
}

/** The porch of the lantern house: whoever arrives here looks at a wall with red on top. */
function climbHere(k) {
  k.box(13.4, 3.36, 154.62, 5.4, 0.22, 0.14, { m: 'runner', c: PAL.vermilion, col: false });
  for (const x of [9.8, 17]) k.at([x, 0, 154.5], S, () => p.wallLamp(k, 0, 2.3, 0.02, { c: PAL.lampWarm, i: 1.2, r: 9 }));
  life.bench(k, 2.2, 155.7, { yaw: S });
  life.pots(k, 5, 155.4, { n: 6 });
  p.vent(k, 19.9, 156, 'goose');
  life.waterButt(k, -2.6, 155.4, { pipe: 3 });
  life.gulls(k, [-3.4, 0.95, 159.8], [2.4, 0.95, 159.8], { n: 3, yaw: S });
}

/** The dead lantern, and everything its keeper needed. */
function lanternRoof(k) {
  life.lanternTower(k, 8, 146.6, { id: 'saltmarket', color: 0xffb066, radius: 135 });
  p.bulkhead(k, 18.4, 140.6, { yaw: W, door: PAL.navy, pw: 1 });
  p.chimney(k, -2.4, 139, { yaw: E, pots: 3 });
  p.airHandler(k, 0.2, 152.4, { w: 3, h: 1.3, d: 1.5 });
  p.skylight(k, 0.4, 145.4, { yaw: E, glow: 0 });
  life.workshop(k, 13.6, 139.6, { yaw: S });
  p.barrels(k, 18.9, 151.7, { n: 3 });
  p.crates(k, 17.2, 152.2, { yaw: 0.3, n: 2 });
  life.cat(k, 12.6, 152.8, { yaw: 0.4 });
}

// ---- the west side of Salt Street -------------------------------------------------------------------------------------------------

/** The quiet way north: small steps, a roof garden, a gangway over the canal. */
function westRow(k) {
  const doves = house(k, arch.brownstones, [-30, -5.2], [253, 275], 51.6, {
    faces: 'n',
    seed: 8,
    lit: 0.2,
    wet: 0.7,
    name: 'dove-house',
    open: { e: [264, 7], n: [-12, 6] },
  });
  doves.roof(() => {
    life.dovecote(k, -18.4, 263.4);
    life.bench(k, -15.6, 262, { yaw: N });
    p.waterTower(k, -25, 268.6, { kind: 'steel', yaw: 0.2 });
    p.bulkhead(k, -9.4, 271.2, { yaw: N, lamp: PAL.lampSoft });
    life.raisedBed(k, -20.4, 270, {});
    life.raisedBed(k, -20.4, 271.8, { crop: 'salad' });
    p.vent(k, -8, 257, 'cap');
    p.aerial(k, -13.6, 268.4, 3);
    p.skylight(k, -26, 258, { yaw: E, pw: 1 });
    life.stringLights(k, [-9.4, 2.9, 269.6], [-18.4, 3, 263.6], 0.5, {});
  });

  const tea = house(k, arch.tenement, [-27, -8.5], [229, 249], 47, {
    faces: 'e',
    seed: 15,
    lit: 0.22,
    roof: 'gravel',
    wet: 0.6,
    name: 'tea-house',
    open: { s: [-12, 6], n: [-15, 6], w: [240, 5] },
  });
  tea.roof(() => {
    life.teaCorner(k, -13.2, 234.2, { yaw: 0.3 });
    p.waterTower(k, -22.6, 234.4, { yaw: 0.6, r: 1.9 });
    p.bulkhead(k, -23.6, 245.4, { yaw: E, door: PAL.ochre });
    p.chimney(k, -18.6, 247.4);
    p.chimney(k, -9.6, 241, { yaw: E, h: 1.2, pots: 0 });
    p.pipes(k, [-25.8, 239.6], [-12.4, 239.6], { y: 0.62, n: 3 });
    life.trellis(k, -17.4, 232.4, { yaw: 0 });
    life.crateTree(k, -10.4, 231, {});
    p.airHandler(k, -16.2, 243.6, { w: 3.2, h: 1.3, d: 1.6 });
    p.vent(k, -20.4, 243, 'turbine');
  });
  tea.wall('e', 236, 30, () => p.bladeSign(k, 0, 6.6, 0, 'nTea', {}));

  const iron = house(k, arch.castIron, [-25, -8.5], [203, 225], 49.6, {
    faces: 'e',
    seed: 2,
    lit: 0.2,
    wet: 0.9,
    name: 'iron-house',
    open: { s: [-15, 7], n: [-15, 7], w: [212, 5] },
  });
  iron.roof(() => {
    // Mrs. Adeyemi lives opposite
    life.noteSpot(k, 's3', -9.7, 216.4, { yaw: E });
    life.foldingChair(k, -10, 214.6, { yaw: E });
    life.gulls(k, [-8.65, 0.97, 209], [-8.65, 0.97, 213], { n: 4, yaw: E });
    p.waterTower(k, -21, 208.4, { yaw: 0.1, r: 2.3 });
    p.bulkhead(k, -21.8, 220.8, { yaw: E, door: PAL.navy, pw: 1 });
    p.skylight(k, -14.6, 214, { yaw: E, glow: 0.8, c: PAL.lampWarm });
    p.condenserRack(k, -23.9, 214.6, { yaw: E, cols: 3, rows: 2 });
    p.pipeBridge(k, [-20, 211.6], [-10, 211.6], { clear: 1.06, n: 3 });
    p.vent(k, -11, 222.4, 'goose');
    p.vent(k, -17.6, 205.4, 'cap');
    p.aerial(k, -10.2, 205, 3.1);
  });
  iron.wall('e', 209, 26, () => p.bladeSign(k, 0, 8, 0, 'nLaundry', { scale: 0.75, pw: 1 }));

  const lofts = house(k, arch.tenement, [-29, -8.5], [178, 199], 45.5, {
    faces: 'e',
    seed: 33,
    lit: 0.24,
    wet: 0.85,
    name: 'canal-lofts',
    open: { s: [-15, 8], n: [-14, 8], w: [188, 5] },
  });
  lofts.roof(() => {
    life.greenhouse(k, -24, 187.2, { w: 4.2, d: 7.2, pw: 0 });
    p.bulkhead(k, -11.2, 196, { yaw: W, lamp: PAL.lampSoft });
    p.airHandler(k, -18.4, 190.6, { yaw: E, w: 3.2 });
    p.chimney(k, -10, 188, { yaw: E });
    life.beehives(k, -18.6, 181.4, {});
    life.raisedBed(k, -18.4, 185.6, { yaw: E });
    p.vent(k, -11.4, 183, 'mushroom');
    p.vent(k, -26.8, 195.6, 'cap');
    p.duct(k, [
      [-26, 193.6],
      [-20, 193.6],
    ]);
    p.poleLamp(k, -16.6, 179.4, { h: 3.1, c: PAL.lampWarm, i: 1.5, r: 11, yaw: 2.6 });
  });
  fut.gangway(k, [-14, 45.52, 178.6], [-14, 48.02, 159.6], { w: 1.7 }); // 19 metres over the canal, for people with shopping
}

// ---- north of the canal ------------------------------------------------------------------------------------------------------------

/** The houses along the canal and the way on into midtown. */
function canalSide(k) {
  const letters = house(k, arch.tenement, [-31, -8.5], [137, 160], 48, {
    faces: 's',
    seed: 41,
    lit: 0.24,
    wet: 0.9,
    name: 'letter-house',
    open: { s: [-14, 5], e: [147, 8], n: [-18, 8], w: [148, 5] },
  });
  letters.roof(() => {
    p.roofSign(k, -22.2, 158.3, 'roofSaltmarket', { yaw: S, w: 16.4, pw: 1 }); // from the start you see it dark; later you see it burn
    p.waterTower(k, -26.4, 142, { yaw: 0.8, r: 2.2 });
    p.bulkhead(k, -25.6, 151, { yaw: E, pw: 1 });
    p.skylight(k, -18, 149.4, { yaw: 0, pw: 1 });
    p.airHandler(k, -12, 152.4, { yaw: E, w: 3.4 });
    p.chimney(k, -10, 139.6, { yaw: E, h: 1.2, pots: 0 });
    life.chessTable(k, -13.4, 141.6, { yaw: 0.2 });
    p.duct(k, [
      [-22, 145.4],
      [-13.4, 145.4],
    ]);
    p.vent(k, -16, 155, 'turbine');
    p.vent(k, -29.4, 146.6, 'goose');
  });

  const gate = house(k, arch.corner, [-34, -10], [115.6, 133], 50, {
    faces: 'n',
    seed: 6,
    lit: 0.26,
    wet: 0.85,
    name: 'northwest-corner',
    dome: false,
    open: { s: [-18, 9], n: [-22, 9], w: [124, 5], e: [122, 6] },
  });
  gate.roof(() => {
    p.waterTower(k, -30, 129, { kind: 'twin', yaw: 0.1 });
    p.machineRoom(k, -14, 129.4, { yaw: S, w: 4.6, d: 3.6, pw: 1 });
    p.coolingTower(k, -30.4, 120.4, { w: 3.2, d: 3.2, h: 2.9 });
    p.airHandler(k, -16, 120, { yaw: E, w: 3.4, h: 1.3 });
    p.vent(k, -25, 126, 'turbine');
    p.poleLamp(k, -26.4, 117.2, { h: 3.2, c: PAL.lampSoft, i: 1.6, r: 11, yaw: 2.8, pw: 1 });
    p.pipes(k, [-28, 125], [-18.6, 125], { y: 0.6, n: 2 });
  });

  const pier = house(k, arch.hotel, [24.6, 45], [136, 158], 51.6, {
    faces: 's',
    seed: 9,
    lit: 0.26,
    wet: 0.7,
    name: 'pier-house',
    sign: null,
    blade: 'nHotel',
    open: { w: [147, 8], e: [148, 6], n: [40, 6] },
  });
  pier.roof(() => {
    p.billboard(k, 34.6, 155.6, 'ferry', { yaw: S, legs: 2.8, pw: 1 });
    p.waterTower(k, 41, 140.6, { yaw: 0.4, r: 2.4 });
    p.bulkhead(k, 28.4, 140, { yaw: E, pw: 1 });
    p.airHandler(k, 33.6, 148.4, {});
    p.vent(k, 28, 151, 'mushroom');
    p.vent(k, 39.6, 151.6, 'goose');
    p.pipeBridge(k, [30.4, 143.8], [38, 143.8], { n: 3 });
    life.cafeCorner(k, 41.6, 150.6, { yaw: W });
  });

  const northeast = house(k, arch.decoTower, [36, 58], [115.6, 132], 54, {
    faces: 'n',
    seed: 13,
    lit: 0.22,
    wet: 0.8,
    crown: false,
    tiers: 1,
    name: 'northeast-corner',
    open: { s: [41, 8], n: [46, 9], e: [124, 6] },
  });
  northeast.roof(() => {
    p.machineRoom(k, 53.6, 128, { yaw: W, w: 5, pw: 1 });
    fut.pvCanopy(k, 51, 119.6, { yaw: 0.1, pw: 1 });
    fut.heatPump(k, 41, 122, { yaw: E, n: 3 });
    p.vent(k, 38, 128.6, 'turbine');
    fut.antennaMast(k, 38.4, 118.4, { h: 10, pw: 1 });
    p.poleLamp(k, 43.4, 117, { h: 3.2, c: PAL.lampSoft, i: 1.5, r: 11, yaw: -2.9, pw: 1 });
  });
}

// ---- east of the first line ----------------------------------------------------------------------------------------------------------

function eastBlocks(k) {
  const narrow = house(k, arch.infill, [30, 39.4], [229.4, 249], 44.4, {
    faces: 's',
    seed: 12,
    lit: 0.3,
    wet: 0.6,
    name: 'narrow-house',
    open: { w: [240, 7], e: [240, 7], n: [35, 5] },
  });
  narrow.roof(() => {
    life.readingNook(k, 34.6, 246, { yaw: N });
    life.trellis(k, 31, 233.6, { yaw: E });
    p.chimney(k, 38.4, 234, { yaw: E, h: 1.9 });
    p.vent(k, 33.8, 232, 'cap');
  });

  // half a basketball court, wide open and always wet: the best mirror of the supertall
  const court = house(k, arch.warehouse, [43, 66], [226, 251], 41.4, {
    faces: 's',
    seed: 14,
    lit: 0.12,
    wet: 1,
    name: 'court',
    open: { w: [240, 8], n: [52, 8], e: [238, 8] },
  });
  court.roof(() => {
    life.court(k, 55.6, 230.2, { yaw: S });
    p.bulkhead(k, 46, 247.6, { yaw: N, door: PAL.vermilion });
    p.floodMast(k, 64, 247.4, { yaw: N + 0.5, h: 6.4, n: 2, i: 5, r: 24, c: PAL.lampNeutral });
    life.bench(k, 49, 236, { yaw: E });
    life.bench(k, 49, 239, { yaw: E });
    p.fence(k, [43.4, 250.6], [65.6, 250.6], { h: 3 });
    p.vent(k, 45, 229, 'turbine', 1.2);
    life.vendingMachine(k, 46.4, 243.4, { yaw: E });
    p.airHandler(k, 61.4, 229, { w: 3.6 });
  });

  const loft = house(k, arch.warehouse, [43, 67], [186, 222], 46, {
    faces: 'n',
    seed: 17,
    lit: 0.18,
    wet: 0.8,
    name: 'drying-loft',
    open: { s: [52, 8], w: [204, 9], n: [58, 6], e: [204, 8] },
  });
  loft.roof(() => {
    p.waterTower(k, 48, 190.6, { yaw: 0.5, r: 2.5 });
    p.waterTower(k, 47.4, 218, { yaw: 0.2, r: 1.8 });
    p.bulkhead(k, 63.6, 218.6, { yaw: W, pw: 1 });
    p.bigPipe(k, [50, 212], [64, 212], {});
    p.pipeBridge(k, [51.6, 197], [65, 197], { n: 4 });
    p.ventShaft(k, 60.6, 191.4, { pw: 1 });
    life.washing(k, 57, 217, { w: 5 });
    p.airHandler(k, 62, 205.6, { yaw: E });
    p.skylight(k, 55.4, 206.6, { yaw: E, pw: 1 });
    p.vent(k, 53, 192.8, 'mushroom');
    p.poleLamp(k, 55.6, 187.6, { h: 3.2, c: PAL.lampSoft, i: 1.6, r: 11, yaw: 2.8, pw: 1 });
  });
  fut.chute(k, [38.6, 53.55, 201], [53.4, 46.05, 201], { w: 4.4, kind: 'pv', end: 'run' }); // from the flats over the alley: solar panels, very wet
  fut.skyBridge(k, [58, 46.02, 186.4], [58, 48.5, 158.6], { w: 3, pw: 1 });

  fut.supertall(k, {
    x: 81,
    z: 206,
    w: 21,
    d: 21,
    top: 186,
    kind: 'taper',
    seed: 2,
    lit: 0.12,
    pw: 1,
    name: 'Halyard House',
    base: 46,
    door: { side: 'w', gap: 3.5 },
    first: 0,
    free: [[90, 2]],
  });
  k.at([0, 46, 0], 0, () => life.noteSpot(k, 's4', 65.4, 209.4, { kind: 'post', yaw: E }));

  const bank = house(k, arch.brownstones, [48.5, 67.4], [137, 159], 48.5, {
    faces: 's',
    seed: 19,
    lit: 0.22,
    wet: 0.7,
    name: 'canal-bank',
    open: { w: [148, 6], s: [58, 5], e: [160, 7], n: [52, 6] },
  });
  bank.roof(() => {
    p.waterTower(k, 62.4, 142, { kind: 'cedar', yaw: 0.9, r: 2 });
    p.bulkhead(k, 52, 140.4, { yaw: S, pw: 1 });
    life.barbecue(k, 53, 154.6, { yaw: 0.4 });
    life.canopy(k, 51.6, 150.6, { yaw: E, kind: 'awning', pw: 1 });
    p.duct(k, [
      [57.4, 147],
      [65.6, 147],
    ]);
    p.vent(k, 65.8, 153, 'goose');
  });

  const eastgate = house(k, arch.flats, [71.2, 102.6], [152, 167], 48, {
    faces: 's',
    seed: 23,
    lit: 0.24,
    wet: 0.85,
    penthouse: false,
    name: 'east-gate',
    open: { w: [160, 8], e: [160, 9], n: [84, 6] },
  });
  eastgate.roof(() => {
    p.waterTower(k, 96.6, 156, { kind: 'steel', yaw: 0.4 });
    p.condenserRack(k, 82, 155.2, { cols: 4, rows: 2 });
    p.airHandler(k, 87.8, 163.4, { w: 4 });
    p.pipeBridge(k, [78.6, 153], [78.6, 166], { n: 3 });
    p.vent(k, 91.4, 154.6, 'turbine');
    p.poleLamp(k, 100.8, 163.4, { h: 3.2, c: PAL.lampCool, i: 1.6, r: 12, yaw: W, pw: 1 });
    fut.lightBollard(k, 74, 153, { pw: 1 });
  });

  const dye = house(k, arch.tenement, [70, 91], [229, 251], 45, {
    faces: 's',
    seed: 27,
    lit: 0.22,
    wet: 0.7,
    name: 'dye-works',
    open: { w: [240, 8], n: [80, 7] },
  });
  dye.roof(() => {
    p.boiler(k, 84.4, 233.4, {});
    p.waterTower(k, 86, 246, { yaw: 0.2 });
    p.bulkhead(k, 74, 247.6, { yaw: N, pw: 1 });
    life.washing(k, 77, 236, { yaw: 0.2, w: 5, lamp: false });
    p.pipes(k, [72, 243], [82, 243], { y: 0.6 });
    p.vent(k, 72.4, 232, 'cap');
  });
}

// ---- west of the street ----------------------------------------------------------------------------------------------------------------

function westBlocks(k) {
  const garden = house(k, arch.brownstones, [-52, -31], [227, 250], 43, {
    faces: 's',
    seed: 29,
    lit: 0.24,
    wet: 0.7,
    name: 'garden-row',
    open: { e: [240, 7], n: [-40, 7], w: [238, 6] },
  });
  garden.roof(() => {
    life.roofTree(k, -46.4, 243.6, {});
    life.raisedBed(k, -36, 244.6, { yaw: E });
    life.raisedBed(k, -34, 244.6, { yaw: E, crop: 'beans' });
    life.bathPlanter(k, -48.8, 232.4, { yaw: 0.3 });
    life.bistroTable(k, -45.6, 247, {});
    life.foldingChair(k, -44.6, 247.6, { yaw: -2 });
    p.bulkhead(k, -35, 230.4, { yaw: S });
    life.stringLights(k, [-35.8, 2.9, 232.2], [-46.4, 3.4, 243.2], 0.6, {});
    p.chimney(k, -50.6, 247.8, { yaw: E });
    p.vent(k, -40, 246.8, 'goose');
  });

  const paint = house(k, arch.castIron, [-49, -29], [202, 223], 47, {
    faces: 's',
    seed: 31,
    lit: 0.2,
    wet: 0.85,
    name: 'paint-loft',
    open: { e: [212, 6], s: [-40, 7], n: [-40, 7], w: [212, 6] },
  });
  paint.roof(() => {
    life.painterCorner(k, -33.4, 219.6, { yaw: E });
    p.waterTower(k, -44.4, 206.8, { yaw: 0.3, r: 2.1 });
    p.skylight(k, -39, 213.8, { yaw: 0, w: 5, pw: 1 });
    p.bulkhead(k, -45.4, 219.4, { yaw: E, pw: 1 });
    p.ductRun(
      k,
      [
        [-47.6, 1.4, 211],
        [-31, 1.4, 211],
      ],
      { h: 0.62 },
    );
    p.vent(k, -31.4, 205, 'turbine');
    p.airHandler(k, -33.6, 206.4, { w: 3.4, h: 1.3 });
  });

  const ropes = house(k, arch.warehouse, [-55, -33], [177.6, 198], 50.6, {
    faces: 'n',
    seed: 35,
    lit: 0.16,
    wet: 0.75,
    name: 'rope-works',
    open: { s: [-41, 7], e: [188, 6], n: [-46, 8], w: [187, 6] },
  });
  ropes.roof(() => {
    p.waterTower(k, -50.6, 193, { yaw: 0.7, r: 2.4 });
    p.bulkhead(k, -36, 194.6, { yaw: W, pw: 1 });
    p.machineRoom(k, -39, 182, { yaw: S, w: 5, pw: 1 });
    life.hookMast(k, -46, 178.6, { yaw: N, h: 5.4, len: 2.4 });
    p.cableDrum(k, -45, 189.6, {});
    p.cableDrum(k, -46.4, 187.6, { yaw: 1 });
    p.pipes(k, [-53, 185], [-43.4, 185], { y: 0.6, n: 3 });
    p.vent(k, -52, 180, 'cap');
  });

  const salting = house(k, arch.warehouse, [-66.4, -36], [137, 160], 46, {
    faces: 's',
    seed: 37,
    lit: 0.15,
    wet: 0.95,
    name: 'salting-house',
    open: { s: [-46, 9], e: [148, 6], w: [160, 7], n: [-50, 7] },
  });
  salting.roof(() => {
    p.waterTower(k, -41, 142, { kind: 'twin', yaw: 0.2 });
    p.bulkhead(k, -62.6, 141, { yaw: E, pw: 1 });
    p.skylight(k, -52, 150, { w: 6, pw: 1 });
    p.skylight(k, -52, 144.6, { w: 6, pw: 1 });
    life.rowBoat(k, -59.4, 156, { yaw: 0.8 });
    life.boatOnTrestles(k, -42.4, 155, { yaw: 1.2 });
    p.pipeBridge(k, [-57.6, 139], [-57.6, 158], { n: 3 });
    p.vent(k, -46, 147.6, 'turbine');
  });

  const westgate = house(k, arch.warehouse, [-102.6, -71], [152, 167], 50, {
    faces: 's',
    seed: 39,
    lit: 0.16,
    wet: 0.8,
    name: 'west-gate',
    open: { e: [160, 8], w: [160, 9], n: [-84, 6] },
  });
  westgate.roof(() => {
    p.waterTower(k, -95, 163, { yaw: 0.5 });
    p.airHandler(k, -87, 155, {});
    p.pipeBridge(k, [-80, 153], [-80, 166], { n: 4 });
    p.crates(k, -76, 164.4, { n: 3 });
    p.beams(k, -89, 163.6, {});
    p.poleLamp(k, -100.6, 156.8, { h: 3.3, c: PAL.sodium, i: 2, r: 13, yaw: E, pw: 1 });
    p.vent(k, -76, 154.4, 'cap');
  });

  const smoke = house(k, arch.pumpHouse, [-91, -58], [226.4, 246], 42, {
    faces: 'n',
    seed: 43,
    lit: 0.2,
    wet: 0.8,
    stacks: 1,
    stackH: 20,
    name: 'smoke-house',
    open: { e: [238, 7], n: [-74, 8] },
  });
  smoke.roof(() => {
    p.vent(k, -62, 229, 'turbine');
    p.bulkhead(k, -61.6, 243, { yaw: E, pw: 1 });
  });

  fut.supertall(k, {
    x: -77,
    z: 206,
    w: 20,
    d: 20,
    top: 204,
    kind: 'blades',
    seed: 5,
    lit: 0.12,
    pw: 1,
    name: 'The Two Sisters',
    base: 42,
    door: { side: 's', gap: 10.4 },
    first: 3,
  });
}

// ---- edges and water -------------------------------------------------------------------------------------------------------------------

/** The south side, behind the start: taller houses that close the street. Nobody gets here, so they stay simple. */
function backdrop(k) {
  const rows = [
    [-90, -64, 58],
    [-62, -34, 62],
    [28, 46, 64],
    [48, 72, 58],
    [74, 92, 66],
  ];
  rows.forEach(([x0, x1, top], i) =>
    house(k, [arch.tenement, arch.flats, arch.hotel, arch.tenement, arch.brutalist][i], [x0, x1], [262, 286], top, {
      faces: 'n',
      seed: 60 + i,
      hero: false,
      lit: 0.26,
      ...(i === 2 ? { sign: null } : {}),
    }),
  );
  house(k, arch.tenement, [-32, 24], [277.4, 288], 60, { faces: 'n', seed: 71, hero: false, lit: 0.3 });
}

/** Down at the water: landing stages with a lamp each, and bulbs across the street. They are what the street reflects. */
function water(k) {
  for (const [x, z, yaw] of [
    [8.5, 240, W],
    [-8.5, 220, E],
    [8.5, 186, W],
    [-8.5, 188, E],
    [0, 160, S],
    [34, 158, S],
    [-22, 160, S],
  ])
    k.at([0, 0, 0], 0, () => life.mooring(k, x, z, { yaw, ladder: 8, boats: z % 20 ? 1 : 2 }));
  for (const [z, a, b, pw] of [
    [246, 46.2, 46.4, 0],
    [237, 45.6, 45.6, 1],
    [222, 47, 44.2, 0],
    [208, 47.4, 44.4, 1],
    [196, 44.6, 43.6, 0],
    [183, 44.2, 39, 1],
  ])
    life.stringLights(k, [-8.6, a, z], [8.6, b, z - 0.8], 1.3, { pw, i: 0.34, lampEvery: 5 });
}

// ---- for bots, the title and the camera ------------------------------------------------------------------------------------------------

function routes(k) {
  k.path('first-light', [
    [15, 48, 264],
    [15, 46.6, 246],
    [15, 46.6, 234],
    [15, 45, 222],
    [15.6, 45, 211],
    [18.7, 45, 207],
    [17, 44.2, 194],
    [14.5, 39.2, 178.6],
    [14, 46.4, 157.6],
    [13, 50, 152.4],
    [8, 55.5, 150],
  ]);
  k.path('salt-street-west', [
    [2, 48, 262],
    [-11, 47, 246],
    [-14, 47, 231],
    [-14, 49.6, 222],
    [-14, 49.6, 205],
    [-14, 45.5, 196],
    [-14, 45.5, 180],
    [-14, 48, 158],
    [-12, 48, 147],
    [-1, 50, 147],
  ]);
  k.path('saltmarket-midtown-w', [
    [-1, 50, 148],
    [-12, 48, 146],
    [-18, 48, 139],
    [-18, 50, 130],
    [-22, 50, 117],
  ]);
  k.path('saltmarket-midtown-e', [
    [17, 50, 146],
    [27, 51.6, 147],
    [39, 51.6, 138],
    [41, 54, 129],
    [46, 54, 117],
  ]);
  k.path('saltmarket-gantries', [
    [-1, 50, 148],
    [-12, 48, 147],
    [-28.6, 48, 149],
    [-39, 46, 149],
    [-63, 46, 158],
    [-74, 50, 160],
    [-101, 50, 160],
  ]);
  k.path('saltmarket-cisterns', [
    [17, 50, 146],
    [27, 51.6, 147],
    [43, 51.6, 147.4],
    [51, 48.5, 147.6],
    [66, 48.5, 158],
    [73, 48, 160],
    [101, 48, 160],
  ]);
  k.view('start', [15, 49.68, 265.4], [10.4, 52.4, 215]);
  k.view('title-saltmarket', [12.2, 48.42, 263.4], [9.4, 50.6, 215]);
  k.view('salt-street', [0.4, 49.4, 251.6], [0.2, 41, 215]);
  k.view('water-level', [-2.6, 2.4, 244], [1.2, 7.4, 200]);
  k.view('departures', [15.4, 46.7, 209.6], [18.2, 46, 195]);
  k.view('lantern', [14.6, 40.9, 180.4], [9.6, 50.4, 155]);
  k.view('court', [47, 42.9, 249], [66, 52, 215]);
  k.view('over-saltmarket', [58, 96, 284], [2, 44, 190]);
}
