// Preview yard for props-life.js: rows of single props under string lights, each with named views (`cat` close up, `cat-far` from 8 m).
//   node tools/shot.mjs --entry tools/lookdev/life-main.js --view cat --size 960x540 --out x.png
import { Kit, PAL, FACADE, MAT } from '../../src/world/kit.js';
import { rng } from '../../src/core/rng.js';
import * as P from '../../src/world/props.js';
import * as L from '../../src/world/props-life.js';
import { preview } from './preview.js';

const TOP = 44,
  CELL = 7;

/** Enough city around the yard to have something to reflect. */
function surroundings(k) {
  const r = rng(12),
    walls = ['brick', 'brick', 'stucco', 'stone', 'panel'],
    styles = ['sash', 'pair', 'loft', 'office', 'hotel', 'punch', 'ribbon'];
  for (let i = 0; i < 130; i++) {
    const a = i * 2.39996,
      d = 62 + 21 * Math.sqrt(i),
      x = Math.cos(a) * d * 1.15,
      z = Math.sin(a) * d,
      w = r.range(16, 28),
      h = r.range(38, 62) + (r.chance(0.3) ? r.range(10, 60) : 0);
    if (Math.abs(x) < 52 && z < 104 && z > -112) continue;
    k.box(x, -6, z, w, h + 6, r.range(16, 28), {
      m: 'facade',
      c: r.pick([PAL.none, PAL.warmTint, PAL.sootTint, PAL.sand]),
      a: FACADE[r.pick(styles)],
      e: MAT[r.pick(walls)],
      b: r.int(50, 110),
      col: false,
    });
  }
  k.box(0, -1, 0, 3000, 1, 3000, { m: 'water', c: 0x16262e, col: false });
}

/** Puts one prop into a cell of the yard and names two views of it: close up, and from across the roof. */
function show(k, name, col, row, fn, { dist = 2.6, look = 0.8, side = 0.35, eye = 1.62 } = {}) {
  const x = (col - 3.5) * CELL,
    z = (row - 2.5) * CELL * 1.25;
  k.at([x, TOP, z], 0, () => {
    fn(k);
    k.view(name, [side * dist, eye, dist], [0, look, 0]);
    k.view(name + '-far', [side * 8, eye, 8], [0, look + 0.3, 0]);
  });
}

function yard(k) {
  k.building({ x: 0, z: 0, w: 64, d: 56, top: TOP, wall: 'brick', roof: 'tar', wet: 0.7, lit: 0.3 });
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 4; c++)
      k.at([(c - 1.5) * 14, TOP, (r - 2.5) * CELL * 1.25 - 2.6], 0, () =>
        L.stringLights(k, [-7, 3.5, 0], [7, 3.5, 0], 0.5, { i: 0.45, lampEvery: 7 }),
      );
  const S = (...a) => show(k, ...a);
  S('chairs', 0, 0, () => {
    L.armchair(k, -0.9, 0, { yaw: 0.4, blanket: 0x5f7f8c });
    L.foldingChair(k, 0.3, 0.2, { yaw: -0.2 });
    L.stool(k, 1.1, 0.4);
    L.bench(k, 0, -1.6);
  });
  S('tables', 1, 0, () => {
    L.bistroTable(k, -0.8, 0);
    L.trestleTable(k, 0.9, -0.3);
    L.kettle(k, 0.6, 0.76, -0.3);
    L.radio(k, 1.1, 0.76, -0.35);
    L.books(k, 1.5, 0.76, -0.2, { cover: true });
    L.rug(k, 0, 1.0);
    L.stormLamp(k, 0.3, 0.76, -0.1);
  });
  S('washing', 2, 0, () => L.washing(k, 0, 0, { w: 4.8 }), { dist: 4.2, look: 1.4 });
  S('tin', 3, 0, () => L.canopy(k, 0, 0, { kind: 'tin' }), { dist: 4.4, look: 1.5 });
  S('canvas', 4, 0, () => L.canopy(k, 0, 0, { kind: 'canvas' }), { dist: 4.4, look: 1.5 });
  S('awning', 5, 0, () => L.canopy(k, 0, 0, { kind: 'awning' }), { dist: 4.4, look: 1.5 });
  S(
    'umbrellas',
    6,
    0,
    () => {
      L.umbrella(k, 0, -0.6, { kind: 'market', c: 0xc79c50 });
      L.umbrella(k, 1.2, 0.9, { kind: 'open' });
      L.umbrella(k, -1.2, 0.8, { kind: 'closed', c: PAL.navy });
    },
    { dist: 3.6, look: 1.1 },
  );
  S(
    'pots',
    0,
    1,
    () => {
      L.pots(k, 0, 0, { n: 8, w: 2.4 });
      ['shrub', 'fern', 'blades', 'rubber', 'flowers', 'herbs'].forEach((kind, i) => L.pot(k, (i - 2.5) * 0.55, 1.1, { kind }));
    },
    { dist: 2.8, look: 0.4 },
  );
  S(
    'lamps',
    1,
    1,
    () => {
      L.stormLamp(k, -0.6, 0, 0.3);
      L.jarLamp(k, 0, 0, 0.5);
      L.paperLantern(k, 0.8, 2.2, 0);
      L.tubeLight(k, -0.9, 2.3, -0.3);
      L.bunting(k, [-3, 2.8, 0.4], [3, 2.9, 0.4], 0.5);
    },
    { look: 1.1 },
  );
  S(
    'beds',
    2,
    1,
    () => {
      L.raisedBed(k, 0, 0.9, { crop: 'salad' });
      L.raisedBed(k, -1.4, -0.7, { crop: 'tomato' });
      L.raisedBed(k, 1.4, -0.7, { crop: 'beans' });
      L.raisedBed(k, 0, 2.2, { crop: 'leeks', w: 1.8, d: 0.7 });
    },
    { dist: 4.4, look: 0.8 },
  );
  S(
    'trees',
    3,
    1,
    () => {
      L.crateTree(k, -1.7, 0.3, { fruit: 0xd98a2a });
      L.roofTree(k, 1.1, -0.6);
    },
    { dist: 5.4, look: 1.6 },
  );
  S(
    'bath',
    4,
    1,
    () => {
      L.bathPlanter(k, -0.8, 0, { yaw: 0.2 });
      L.trellis(k, 0.4, -1.9);
      L.waterButt(k, 1.3, 0);
      L.waterButt(k, 2.1, -0.3, { drum: true, can: false });
    },
    { dist: 3.4, look: 0.7 },
  );
  S(
    'cats',
    5,
    1,
    () => {
      L.cat(k, -0.45, 0, { yaw: 0.5 });
      L.cat(k, 0.15, 0, { pose: 'loaf', c: 0xa67c58, tabby: 0x7a5236, yaw: 0.3 });
      L.cat(k, 0.75, 0, { pose: 'sleep', c: 0x8f867c, tabby: 0x57504a });
      L.cat(k, -1.0, -0.2, { c: 0xa67c58, tabby: 0x7a5236, chest: PAL.white, yaw: -0.4 });
      L.gull(k, 0.2, -0.8, { yaw: 1.2 });
      L.gull(k, 0.9, -0.9, { yaw: -0.4, asleep: true });
      L.stormLamp(k, -0.2, 0, 0.75, { i: 0.4 });
    },
    { dist: 1.5, look: 0.2, eye: 0.9 },
  );
  S(
    'birds',
    6,
    1,
    () => {
      L.dovecote(k, -1.2, 0);
      L.beehives(k, 1.0, 0.2);
    },
    { dist: 3.6, look: 1.2 },
  );
  S(
    'bikes',
    0,
    2,
    () => {
      L.bicycle(k, -0.5, 0.3, { yaw: 1.2 });
      k.box(0.9, 0, -1.6, 4, 2.6, 0.25, { m: 'brickpaint', c: PAL.pale });
      L.bicycle(k, 0.9, -1.47, { hung: true, c: PAL.oxblood, basket: false });
      P.wallLamp(k, 0.9, 2.35, -1.47);
    },
    { dist: 3, look: 0.8 },
  );
  S(
    'boats',
    1,
    2,
    () => {
      L.boatOnTrestles(k, -1.2, 0, { yaw: 0.5 });
      L.rowBoat(k, 1.5, 0.2, { yaw: 0.2, c: PAL.oxblood });
    },
    { dist: 4.2, look: 0.6 },
  );
  S(
    'letters',
    2,
    2,
    () => {
      L.letterBoxes(k, 0, 0);
    },
    { dist: 2.2, look: 1.0 },
  );
  S(
    'vending',
    3,
    2,
    () => {
      L.vendingMachine(k, 0, 0);
    },
    { dist: 2.4, look: 1.0 },
  );
  S(
    'bbq',
    4,
    2,
    () => {
      L.barbecue(k, 0, 0);
      L.windChime(k, 0.9, 2.1, 0.2);
      L.stool(k, 0.9, 0.6);
    },
    { dist: 2.4, look: 0.9 },
  );
  S(
    'hop',
    5,
    2,
    () => {
      L.hopscotch(k, 0, 1.6);
      L.foldingChair(k, 1.2, -1.2, { yaw: -0.6 });
      L.jarLamp(k, 0.6, 0, 0.6);
    },
    { dist: 3.4, look: 0 },
  );
  S('greenhouse', 0, 4, () => k.at([1.5, 0, 0], 0.35, () => L.greenhouse(k, 0, 0)), { dist: 7.5, look: 1.5 });
  S('greenhouse2', 6, 4, () => k.at([0, 0, 0], -0.5, () => L.greenhouse(k, 0, 0, { w: 3, d: 3.6, glow: 'grow', c: PAL.green })), {
    dist: 5,
    look: 1.4,
  });
  S(
    'spring',
    2,
    4,
    () => {
      L.springboard(k, 0, 0, { yaw: 2.6 });
    },
    { dist: 2.8, look: 0.3 },
  );
  S('vent', 3, 4, () => L.updraftVent(k, 0, 0), { dist: 4.4, look: 0.6, eye: 2.3 });
  S(
    'hooks',
    4,
    4,
    () => {
      L.hookMast(k, -1, 0, { yaw: 0.6 });
      L.buoy(k, 1.6, 3.4, -0.5);
      L.redFrame(k, 0.6, -1.6);
    },
    { dist: 5, look: 2.6 },
  );
  S(
    'notes',
    5,
    4,
    () => {
      L.noteSpot(k, 's1', -0.8, 0.2, { kind: 'jar' });
      L.noteSpot(k, 's2', 0.1, 0.1, { kind: 'post' });
      k.box(1.3, 0, -0.3, 1.6, 2.4, 0.2, { m: 'stucco', c: PAL.sage });
      L.noteSpot(k, 's3', 1.3, -0.2, { kind: 'wall' });
    },
    { dist: 2.1, look: 0.9 },
  );
  S(
    'planks',
    5,
    5,
    () => {
      L.plank(k, [-0.8, 0.5, 1.6], [-0.8, 0.5, -2]);
      L.plank(k, [0.8, 0.5, 1.6], [0.8, 0.5, -2], { old: true });
      for (const z of [2, -2.4]) k.box(0, 0, z, 3.4, 0.5, 0.9, { m: 'brick' });
    },
    { dist: 4.6, look: 0.4, eye: 2.2 },
  );
  L.zipline(k, [-28, TOP + 3.5, 22], [22, TOP, 24.5]);
  k.box(-28, TOP, 22, 4, 3.5, 4, { m: 'brick', c: PAL.warmTint });
  k.view('zip', [-24, TOP + 5.2, 25], [-28, TOP + 5.4, 22]);
  k.view('zip-end', [16, TOP + 1.7, 20], [22, TOP + 1.6, 24.5]);
  S('court', 6, 2, () => L.court(k, 0, -1.6), { dist: 6.4, look: 1.4 });
  S(
    'chalk',
    6,
    5,
    () => {
      L.canopy(k, 0, 0, { kind: 'tin' });
      ['sun', 'boat', 'cat', 'umbrella'].forEach((what, i) => L.chalk(k, (i - 1.5) * 0.85, 0.7, { what, s: 0.75, y: 0.041 }));
      k.box(0, 0, -1.2, 3.2, 1.9, 0.12, { m: 'brickpaint', c: 0x5f7f7c });
      L.chalk(k, 0.6, -1.14, { what: 'sun', up: 0.9, s: 0.7 });
      L.chalk(k, -0.6, -1.14, { what: 'boat', up: 0.7, s: 0.8 });
    },
    { dist: 2.9, look: 0.5 },
  );
  S(
    'wall',
    1,
    5,
    () => {
      k.box(0, 0, -1.6, 7, 6.5, 0.3, { m: 'brick', c: PAL.warmTint });
      L.hookArm(k, -1.6, 4.4, -1.45);
      L.redPipe(k, [1.4, 0, -1.36], [1.4, 6.4, -1.36]);
      L.redPipe(k, [2.2, 1.6, -1.36], [3.4, 1.6, -1.36]);
      L.washLine(k, [-3.4, 3.2, -1.2], [1.2, 3.2, 1.6]);
      P.wallLamp(k, 0.2, 2.5, -1.45);
      L.pots(k, -1.4, -1.0);
      L.umbrella(k, 0.4, -1.2, { kind: 'closed' });
    },
    { dist: 6, look: 2.4 },
  );
  k.at([-10, TOP, -14], 0, () => {
    L.lanternTower(k, 0, 0, { id: 'yard' });
    k.view('lantern', [6, 1.7, 13], [0, 5, 0]);
    k.view('lantern-near', [2.6, 1.66, 6.4], [0, 5.4, 0]);
    k.view('lantern-gallery', [-1.6, 7.1, 1.9], [0.8, 6.9, -1]);
    k.view('lantern-back', [-3, 1.7, -7.5], [0, 4.4, 0]);
    k.view('lantern-far', [24, 1.7, 26], [0, 6, 0]);
  });
}

/** The composed scenes, each with room around it. */
function places(k) {
  k.building({ x: 0, z: -66, w: 66, d: 46, top: TOP, wall: 'stucco', color: PAL.sand, roof: 'tar', wet: 0.75, lit: 0.3 });
  const at = (name, col, row, fn, o = {}) =>
    k.at([(col - 1.5) * 15, TOP, -66 + (row - 1) * 14], 0, () => {
      fn();
      const d = o.d ?? 5;
      k.view(name, [o.x ?? d * 0.35, 1.66, d], [o.lx ?? 0, o.y ?? 1.2, 0]);
      k.view(name + '-far', [d * 0.6, 1.66, d * 2.2], [0, 1.6, 0]);
      k.view(name + '-in', o.eye ?? [0.9, 1.5, 1.9], o.at ?? [-0.5, 0.9, -0.8]);
    });
  at('perch', 0, 0, () => L.wrensPerch(k, 0, 0), { eye: [0.7, 1.62, 1.3], at: [-0.7, 1.0, -1.2] });
  at('tea', 1, 0, () => L.teaCorner(k, 0, 0), { d: 4.4, y: 0.9 });
  at(
    'fishing',
    2,
    0,
    () => {
      L.fishermansCorner(k, 0, 0, { yaw: Math.PI });
      k.box(0, 0, -1.7, 5, 0.9, 0.35, { m: 'brick' });
    },
    { d: 4.6, y: 0.8 },
  );
  at('painter', 3, 0, () => L.painterCorner(k, 0, 0), { d: 4, y: 1 });
  at('radio', 0, 1, () => L.radioHut(k, 0, 0), { d: 5.2, y: 1.5, eye: [0.2, 1.6, 2.4], at: [0, 1.3, -0.8] });
  at('chess', 1, 1, () => L.chessTable(k, 0, 0, { yaw: 1.2 }), { d: 3.4, y: 0.8, eye: [0.8, 1.5, 0.9], at: [0, 0.75, 0] });
  at(
    'sleeper',
    2,
    1,
    () => {
      L.sleepingCat(k, 0, 0);
      L.pots(k, 1.4, -0.3);
    },
    { d: 2.4, y: 0.5, eye: [0.5, 1.2, 1.2], at: [0, 0.45, 0] },
  );
  at('noodles', 3, 1, () => L.noodleStall(k, 0, 0, { neon: true }), { d: 4.6, y: 1.4, eye: [0.3, 1.66, 2.0], at: [-0.2, 1.1, 0] });
  at('market', 0, 2, () => L.marketStall(k, 0, 0), { d: 4, y: 1.1 });
  at('cafe', 1, 2, () => L.cafeCorner(k, 0, 0), { d: 5, y: 1.2 });
  at('workshop', 2, 2, () => L.workshop(k, 0, 0), { d: 4.8, y: 1.2 });
  at('nook', 3, 2, () => L.readingNook(k, 0, 0), { d: 4.2, y: 1 });
}

/** An evening on somebody's roof: most of the props doing what they are for. The next roof has the lantern. */
function evening(k) {
  const H = k.building({
    x: -6,
    z: 72,
    w: 34,
    d: 28,
    top: TOP,
    wall: 'brick',
    roof: 'tar',
    wet: 0.85,
    lit: 0.35,
    gaps: [{ side: 'e', at: 3, w: 4 }],
  });
  H.on(() => {
    P.bulkhead(k, -8.5, -8.6, { door: PAL.navy });
    L.bicycle(k, -6.76, -9, { yaw: Math.PI / 2, hung: true, c: 0x7e564a, basket: false });
    L.vendingMachine(k, -5.4, -11.2, { yaw: 0.02 });
    L.letterBoxes(k, -11.6, -6.3, { yaw: 0.2 });
    L.wrensPerch(k, -12.0, 3.4, { yaw: 1.25 });
    L.roofTree(k, -1.6, -6.4);
    L.washing(k, 4.6, -7.4, { yaw: 0.25, w: 5 });
    L.bistroTable(k, -3.6, -1.6);
    L.foldingChair(k, -4.4, -1.4, { yaw: 1.4 });
    L.foldingChair(k, -2.9, -2.2, { yaw: -0.8, c: PAL.cream });
    L.stringLights(k, [-6.8, 3.0, -7.1], [-1.6, 3.4, -5.2], 0.4, { i: 0 });
    L.stringLights(k, [-1.6, 3.4, -5.2], [-8.4, 2.9, 2.2], 0.7);
    L.bunting(k, [-1.4, 3.3, -5.6], [7.6, 3.1, 1.4], 0.7);
    k.pipe([7.6, 0, 1.4], [7.6, 3.2, 1.4], 0.045, { m: 'rust', c: PAL.none });
    L.raisedBed(k, 10.5, -12.4, { crop: 'tomato', w: 3 });
    L.raisedBed(k, 14.6, -9.4, { crop: 'salad', yaw: 1.57, w: 3 });
    L.bathPlanter(k, 0.6, 11.6, { yaw: 0.1 });
    L.waterButt(k, -10.7, -8.9, { pipe: 2.6 });
    L.crateTree(k, 3.2, 11.4, { fruit: 0xd98a2a });
    L.pots(k, -3.4, 12.6, { yaw: Math.PI, n: 6 });
    L.barbecue(k, 9.2, 5.8, { yaw: -2.2 });
    L.bench(k, 7.4, 8.6, { yaw: 2.8 });
    L.umbrella(k, 8.9, 8.2, { kind: 'closed', yaw: 0.6 });
    L.chessTable(k, 11.8, 1.6, { yaw: 0.4 });
    L.beehives(k, -14.6, -11.2, { yaw: 0.4, n: 2 });
    L.sleepingCat(k, -6.4, 6.6, { yaw: 1.9 });
    L.cat(k, 3.4, -13.84, { y: 0.97, yaw: 0.2 });
    L.gulls(k, [6, 0.97, 13.84], [12, 0.97, 13.84], { n: 4, yaw: Math.PI });
    L.updraftVent(k, 3.6, 3.4, { r: 1.5 });
    P.vent(k, -8.2, 11.4, 'turbine', 1.1);
    P.aerial(k, -13.6, 11.8, 3.6);
    P.chimney(k, 14.6, 11.6, { pots: 2 });
    k.view('evening', [6.6, 1.66, 7.4], [-6.2, 1.5, -4.6]);
    k.view('evening-door', [-7.4, 1.66, -2.2], [-9.6, 1.4, -9]);
    k.view('evening-lantern', [-3.4, 1.7, 9.6], [12, 5.4, -3]);
    k.view('evening-high', [13, 9, 12], [-4, 0.5, -3]);
    k.view('evening-perch', [-6.2, 1.62, 5.6], [-12, 1.1, 3.2]);
  });
  const N = k.building({
    x: 27,
    z: 69,
    w: 22,
    d: 22,
    top: TOP + 1.5,
    wall: 'stone',
    style: 'pair',
    roof: 'gravel',
    wet: 0.6,
    lit: 0.4,
    gaps: [{ side: 'w', at: 0, w: 4 }],
  });
  N.on(() => {
    L.lanternTower(k, 2.4, -2.6, { id: 'evening', yaw: -0.9 });
    P.waterTower(k, -6.6, -7, { r: 1.6, h: 2.8, legs: 3 });
    L.greenhouse(k, 5.6, 7.2, { yaw: 1.57, w: 3, d: 4.8 });
    L.gulls(k, [-10.8, 0.97, -4], [-10.8, 0.97, 2], { n: 2, yaw: -1.5 });
  });
  L.plank(k, [11.1, TOP + 0.02, 75], [16.2, TOP + 1.52, 69.4]);
  L.buoy(k, 13.6, TOP + 8.6, 58, { moor: [10.4, TOP + 0.9, 58.6] });
  L.zipline(k, [31, TOP + 1.52, 63], [2, TOP - 0.02, 82]);
  k.at([-6, 0, 86.15], 0, () => {
    L.mooring(k, 0, 0, { ladder: 14 });
    k.view('mooring', [9, 7, 15], [0, 1, 2]);
    k.view('mooring-roof', [3, TOP + 1.7, 0.3], [0, 0, 4]);
  });
}

const kit = new Kit('life');
kit.district = 'yard';
surroundings(kit);
yard(kit);
places(kit);
evening(kit);
await preview(kit);
