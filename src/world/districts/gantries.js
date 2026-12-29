// The Gantries: a tower that has been going up for eleven years, on top of the warehouses it was meant to replace.
//
//   The building site is a yard on stilts (y 62). West of it stands the bare frame: floors to run through at 63, 67, 71 and 74, a deck at 78 with the
//   lantern on it, and above that the crane. You get up there by the site stair, by the hook, or floor by floor. You get down again by the rubble
//   chute: fifty metres of wet steel that end in the air, facing midtown.
//
// Sodium light, tin, tarpaulin and mud. Hail sounds best here.

import { PAL, F, ANIM } from '../kit.js';
import * as arch from '../architecture.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';
import { ladder } from '../balconies.js';
import { town, dress, lampsAtEdges } from './layout.js';
import { works, old } from './roofs.js';

const { PI } = Math,
  HALF = PI / 2,
  YARD = 62,
  DECK = 78;
const { warehouse, tenement, pumpHouse, castIron, frame, flats } = arch,
  slab = { parapet: 0, wall: 'concrete', color: 0xb9b6ae, style: 'blank', roof: 'concrete', roofColor: 0xaaa79f, wet: 0.95, lit: 0 };

const ROUTES = {
  'gantries-saltmarket': [
    [-110, 160],
    [-137, 159],
    [-137, 142],
    [-144, 131],
    [-157, 131],
    [-166, 126],
    [-168, 112],
    [-175, 86],
    [-181, 86],
  ],
  'gantries-midtown': [
    [-118, 62],
    [-139, 64],
    [-151, 76],
    [-170, 84],
    [-181, 86],
  ],
  'gantries-glasshouse': [
    [-181, -47],
    [-181, -27],
    [-182, -14],
    [-182, 11],
    [-181, 24],
    [-178, 54],
    [-176, 68],
    [-178, 84],
  ],
  'gantries-floor': [
    [-180, 86],
    [-190, 63.3, 88],
    [-204, 63.3, 92],
    [-220, 63.3, 90],
    [-238, 59, 88],
    [-252, 59, 84],
  ],
  'gantries-west': [
    [-250, 86],
    [-250, 70],
    [-252, 54],
    [-256, 30],
    [-250, 22],
    [-236, 16],
    [-216, 14],
    [-207, 8],
    [-195, 4],
    [-184, 0],
  ],
  'gantries-sheds': [
    [-166, 124],
    [-182, 138],
    [-196, 138],
    [-220, 138],
    [-234, 132],
    [-250, 122],
    [-250, 106],
    [-250, 59, 97],
    [-247.2, 59, 89], // up the ladder in the opening
    [-247, 94],
    [-250, 92],
  ],
  'gantries-signal': [
    [-138, 64],
    [-132, 54],
    [-131, 38],
    [-131, 14],
    [-131, 2],
    [-136, -28],
    [-148, -30],
    [-168, -36],
  ],
};

const HOUSES = {
  freight: [warehouse, [-144, -107], [152.5, 167.5], 50, { faces: 's', wet: 0.85 }],
  sawmill: [warehouse, [-148, -119], [118, 146.5], 54, { faces: 'e', wet: 0.7 }],
  weighhouse: [castIron, [-142, -116.4], [50, 78], 58, { faces: 'e', wet: 0.8, open: { w: [68, 9] } }],
  foundry: [pumpHouse, [-188, -154], [122, 148], 56, { faces: 's', stacks: 2, stackH: 26, monitor: false, wet: 0.8 }],
  yard: [null, [-182, -148], [62, 116], YARD, { ...slab, name: 'yard' }],
  tower: [frame, [-222, -188], [70, 100], DECK, { faces: 's', open: 4, core: -1, rails: 'n' }],
  twin: [frame, [-264, -236], [64, 100], 70, { faces: 's', open: 3, core: -1, rails: '' }],
  cooperage: [tenement, [-222, -194], [124, 152], 58, { faces: 's', wet: 0.7 }],
  gasworks: [warehouse, [-264, -228], [106, 146], 54, { faces: 'w', wet: 0.85 }],
  ropewalk: [warehouse, [-270, -242], [16, 58], 60, { faces: 'w', wet: 0.7 }],
  smithy: [castIron, [-236, -204], [2, 34], 58, { faces: 'n', wet: 0.8 }],
  paintshop: [warehouse, [-194, -164], [20, 56], 62.5, { faces: 'e', wet: 0.75 }],
  carbarn: [warehouse, [-198, -166], [-18, 14], 61, { faces: 'e', wet: 0.9 }],
  north: [tenement, [-196, -164], [-49.5, -24], 60, { faces: 'n', wet: 0.7 }],
  chandlery: [tenement, [-144, -118], [8, 44], 60, { faces: 'e', wet: 0.7 }],
  signal: [flats, [-150, -118], [-42, 2], 62, { faces: 'n', penthouse: false, wet: 0.8 }],
  sheds: [warehouse, [-240, -206], [-42, -8], 55, { faces: 'n', wet: 0.8, hero: false }],
  tannery: [warehouse, [-288, -252], [-40, 6], 52, { faces: 'w', hero: false }],
  coldstore: [arch.brutalist, [-290, -272], [70, 140], 66, { faces: 'w', hero: false, lit: 0.1 }],
};

export function build(k) {
  const h = town(k, HOUSES, ROUTES);
  yard(k);
  siteStair(k);
  chute(k);
  deck(k);
  cranes(k);
  openFloor(k);
  twinFrame(k);
  shaftway(k, [-192, 85], 63.2, DECK);
  shaftway(k, [-247, 90.4], 58.9, 70);
  h.weighhouse.roof(() => p.poleLamp(k, -140.6, 74, { h: 3.4, c: PAL.sodium, i: 2, r: 13, yaw: HALF }));
  h.foundry.roof(() => sheets(k));
  for (const name of [
    'freight',
    'sawmill',
    'weighhouse',
    'cooperage',
    'gasworks',
    'ropewalk',
    'smithy',
    'paintshop',
    'carbarn',
    'north',
    'chandlery',
    'signal',
  ])
    dress(k, h[name], ROUTES, ['cooperage', 'north', 'chandlery'].includes(name) ? old(1) : works(1), { taken: [[-137, 68, 6]] });
  slideUnders(k);
  lampsAtEdges(
    k,
    Object.values(h).filter((b) => b.top < 64 && !b.name.includes('yard')),
    ROUTES,
    (q, x, z, o) => p.poleLamp(q, x, z, { ...o, h: 3.3, c: PAL.sodium, i: 1.8, r: 12 }),
    { every: 3 },
  );
  fut.supertall(k, {
    x: -276,
    z: 158,
    w: 22,
    d: 22,
    top: 172,
    kind: 'bundle',
    seed: 11,
    lit: 0.1,
    pw: 1,
    name: 'The Organ Pipes',
    base: 62,
    door: { side: 'n', gap: 6.5, y: 72, u: -8 },
    first: 0,
  });
  cinema(k);
}

// ---- the yard ---------------------------------------------------------------------------------------------------------------------------------

function yard(k) {
  k.at([0, YARD, 0], 0, () => {
    p.hoarding(k, [-149.4, 113], [-149.4, 98], { h: 3.2 });
    p.hoarding(k, [-181.6, 115.6], [-171.6, 115.6], { h: 2.6 });
    p.fence(k, [-164.4, 115.6], [-149.6, 115.6], { feet: true });
    // stacked by whoever stopped for the day, eleven years ago or yesterday
    p.beams(k, -160.6, 90.6, { yaw: 0.1, layers: 2 });
    p.rebar(k, -158, 100, { yaw: HALF });
    p.pallet(k, -164.6, 104, { load: 'bricks', yaw: 0.2 });
    p.pallet(k, -162.4, 104.4, { load: 'bags' });
    p.pallet(k, -172.4, 75, { load: 'blocks', yaw: 0.4 });
    p.skip(k, -152.4, 87.6, { yaw: HALF });
    p.barrels(k, -178.6, 110.4, { n: 4 });
    p.formwork(k, -158, 70.4, { yaw: 0, w: 9 });
    p.starterBars(k, -164, 80, {});
    p.starterBars(k, -158, 80, {});
    p.cableDrum(k, -174.4, 96.6, { flat: true });
    p.crates(k, -179.8, 98.8, { n: 3 });
    p.pipes(k, [-179, 104], [-171, 104], { y: 0.6, n: 3 });
    p.workLight(k, -154, 78, { yaw: -1.2, c: PAL.lampSoft });
    p.workLight(k, -178.4, 80.4, { yaw: 1.4, c: PAL.lampSoft });
    p.floodMast(k, -150.6, 95, { yaw: -HALF, h: 8, n: 4, c: PAL.sodium, i: 8, r: 28 });
    p.floodMast(k, -165.4, 64.4, { yaw: 0, h: 7, n: 3, c: PAL.sodium, i: 6, r: 24, pw: 1 });
    p.scaffold(k, -175, 63.6, { yaw: 0, bays: 4, levels: 2 });
    container(k, -156, 109, 0x3f6d7d, { open: true });
    life.noteSpot(k, 'g1', -153.6, 105.8, { yaw: 0.4 }); // the crane driver's hut: the kettle is still warm
    k.at([0, 0.02, 0], 0, () => {
      life.radio(k, -157.4, 1.05, 109.3, { yaw: 2.6 });
      life.kettle(k, -156.6, 1.05, 109.4, {});
    });
  });
  for (const [x, z] of [
    [-164, 119],
    [-171.4, 119],
    [-178.8, 119],
  ])
    silo(k, x, z);
}

/** Cement silo: round, smooth, and wide enough to run round sideways. */
function silo(k, x, z) {
  k.cyl(x, -6, z, 2.4, 74, { m: 'panel', c: PAL.pale, grime: 0.9 });
  k.cone(x, 68, z, 2.4, 1.6, { m: 'galv', c: PAL.none });
  k.cyl(x, 58, z, 2.46, 1.1, { m: 'runner', c: PAL.vermilion, col: false, lod: 1 });
  for (const y of [54, 62.4, 66.6]) k.cyl(x, y, z, 2.5, 0.16, { m: 'galv', c: PAL.sootTint, col: false, lod: 1 });
}

/** A shipping container, 6 x 2.4 m and 2.6 m high: somebody's office, or a step. */
function container(k, x, z, c, { yaw = 0, open = false, y = 0 } = {}) {
  k.at([x, y, z], yaw, () => {
    if (!open) k.box(0, 0, 0, 6, 2.6, 2.4, { m: 'corrugated', c, grime: 0.8, wet: 0.5 });
    else {
      k.box(0, 0, 0, 6, 0.12, 2.4, { m: 'ply', c: PAL.none });
      k.box(0, 2.48, 0, 6, 0.12, 2.4, { m: 'corrugated', c, wet: 0.6 });
      k.box(0, 0.12, 1.16, 6, 2.36, 0.08, { m: 'corrugated', c });
      for (const s of [-1, 1]) k.box(s * 2.96, 0.12, 0, 0.08, 2.36, 2.4, { m: 'corrugated', c });
      k.box(0, 0.12, 0.72, 5.4, 0.93, 0.7, { m: 'ply', c: PAL.none });
      life.pendant(k, 0.4, 2.46, 0, { drop: 0.3 });
    }
    for (const s of [-1, 1]) k.box(s * 2.97, 0, 0, 0.12, 2.62, 2.46, { m: 'paint', c, col: false, lod: 1 });
    k.box(0, 2.54, 0, 6.06, 0.1, 2.46, { m: 'paint', c, col: false, lod: 1 });
    k.box(0, 0, 0, 6.06, 0.14, 2.46, { m: 'paint', c: PAL.dark, col: false, lod: 1 });
  });
}

/** Four flights between the yard and the deck, in a cage of scaffold tubes. */
function siteStair(k) {
  const X = [-184.2, -186.1],
    z0 = 71.4,
    z1 = 79.2,
    rise = (DECK - YARD) / 4;
  k.box(-183.6, YARD - 0.16, z0 - 1, 5.2, 0.16, 2.2, { m: 'grate', c: PAL.none });
  for (let i = 0; i < 4; i++) {
    const x = X[i % 2],
      y = YARD + i * rise,
      up = i % 2 ? [z1, z0] : [z0, z1];
    p.stairs(k, [x, y, up[0]], [x, y + rise, up[1]], { w: 1.6, rails: i % 2 ? 'l' : 'l' });
    k.box(-185.2, y + rise - 0.1, up[1] + (i % 2 ? -1 : 1), 4.2, 0.1, 2.2, { m: 'grate', c: PAL.none });
    k.light(-185.2, y + rise + 2.1, up[1] + (i % 2 ? -1 : 1), PAL.sodium, 0.7, 8, { halo: 0.9, pw: i % 2 });
    k.box(-185.2, y + rise + 2.2, up[1] + (i % 2 ? -1 : 1), 0.24, 0.12, 0.24, { m: 'emit', c: PAL.sodium, e: 9, pw: i % 2, col: false });
  }
  for (const x of [-187.2, -183])
    for (const z of [z0 - 2.1, z1 + 2.1]) k.pipe([x, YARD - 4, z], [x, DECK + 2.4, z], 0.05, { m: 'galv', c: PAL.none, f: F.THIN | F.NOWALLRUN });
  k.quad(-182.9, YARD, (z0 + z1) / 2, z1 - z0 + 4, 9, { m: 'cloth', c: 0x6f8f86, an: ANIM.flutter, yaw: HALF });
}

/** An opening through all the floors of a bare frame, with one long red ladder in it: the way up for whoever is inside. [x, z]: its middle. */
function shaftway(k, [x, z], from, to) {
  const W = 1,
    D = 1.25; // half its size
  /** Cuts every slab in this place into the four pieces around the opening. The first one keeps its place in the list: others may count on that. */
  const cut = (list, half, keep) => {
    for (const s of [...list]) {
      const h = half(s);
      if (
        !h ||
        h[1] > 0.2 ||
        Math.abs(s.q[3]) < 0.999 ||
        s.p[1] < from + 1 ||
        s.p[1] > to + 0.2 ||
        Math.abs(s.p[0] - x) > h[0] - W ||
        Math.abs(s.p[2] - z) > h[2] - D
      )
        continue;
      const [x0, x1, z0, z1] = [s.p[0] - h[0], s.p[0] + h[0], s.p[2] - h[2], s.p[2] + h[2]],
        piece = (a, b, c, d, o) => keep(s, [(a + b) / 2, s.p[1], (c + d) / 2], [(b - a) / 2, h[1], (d - c) / 2], o),
        top = s.p[1] > to - 0.4;
      list.push(
        piece(x + W, x1, z0, z1),
        piece(x - W, x + W, z0, z - D),
        piece(x - W, x + W, z + D, z1, top ? {} : { f: (s.f ?? 0) | F.NOGRAB }), // the ladder leads past the floors in between
      );
      Object.assign(s, piece(x0, x - W, z0, z1));
    }
  };
  cut(
    k.colliders,
    (c) => c.h?.length === 3 && c.h,
    (c, p, h, o) => ({ ...c, p, h, ...o }),
  );
  cut(
    k.inst,
    (i) => i.s === 'box' && i.k.map((v) => v / 2),
    (i, p, h) => ({ ...i, p, k: h.map((v) => v * 2) }),
  );
  ladder(k, [x, from, z + D - 0.05], [x, to, z + D - 0.05], [1, 0, 0]);
  for (let y = from + 3.7; y < to + 0.1; y += 3.7)
    for (const [dx, dz, w, d] of [
      [0, -D - 0.06, 2 * W + 0.24, 0.12],
      [-W - 0.06, 0, 0.12, 2 * D],
      [W + 0.06, 0, 0.12, 2 * D],
    ])
      k.box(x + dx, y, z + dz, w, 0.05, d, { m: 'runner', c: PAL.vermilion, col: false });
  for (const y of [from, to]) {
    k.beam([x - W - 0.5, y, z + D], [x - W - 0.5, y + 1.7, z + D], 0.05, 0.05, { m: 'paint', c: PAL.yellow });
    k.box(x - W - 0.5, y + 1.7, z + D, 0.3, 0.16, 0.12, { m: 'emit', c: PAL.sodium, e: 9, col: false });
    k.light(x - W - 0.4, y + 1.7, z + D - 0.3, PAL.sodium, 1.4, 11, { halo: 1.1 });
  }
}

/** Where the rubble used to go. Now it is the fastest way to midtown. */
function chute(k) {
  const a = [-187.8, DECK + 0.06, 93],
    b = [-143.4, 60, 68.4];
  fut.chute(k, a, b, { w: 4.6, kind: 'spillway', end: 'lip', pw: 0 });
  for (const t of [0.3, 0.5, 0.7]) {
    const x = a[0] + (b[0] - a[0]) * t,
      z = a[2] + (b[2] - a[2]) * t,
      y = a[1] + (b[1] - a[1]) * t - 0.9;
    if (y > YARD + 1)
      for (const s of [-1.6, 1.6])
        k.pipe([x + s * 0.48, YARD, z + s * 0.87], [x + s * 0.48, y, z + s * 0.87], 0.09, { m: 'rust', c: PAL.none, f: F.NOWALLRUN });
  }
}

// ---- the tower ------------------------------------------------------------------------------------------------------------------------------------

/** The topmost slab: the lantern, a crane driver's staircase made of containers, and a lot of sky. */
function deck(k) {
  k.at([0, DECK, 0], 0, () => {
    life.lanternTower(k, -203, 83, { id: 'gantries', color: 0xffa648, radius: 150, yaw: HALF, body: 0x5c4a34 });
    container(k, -194, 97.6, 0x9a5a34);
    container(k, -200.2, 97.6, 0x4c6b78);
    container(k, -200.2, 97.6, 0x8c7a3c, { y: 2.6 });
    container(k, -206.4, 97.6, 0x4c6b78);
    container(k, -206.4, 97.6, 0x7a3a30, { y: 2.6 });
    container(k, -206.4, 97.6, 0x5c7464, { y: 5.2 });
    p.pallet(k, -191, 75.4, { load: 'tarp' });
    p.rebar(k, -196, 73.4, {});
    p.barrels(k, -219.6, 91.4, { n: 3 });
    p.workLight(k, -190, 81, { yaw: -HALF, c: PAL.sodium, pw: 1 });
    p.barrier(k, -189, 88.6, { yaw: HALF });
    p.barrier(k, -189, 97.4, { yaw: HALF });
    p.cableDrum(k, -212.6, 75, { yaw: 1 });
    life.noteSpot(k, 'g2', -220.4, 96.6, { yaw: 1 });
    p.formwork(k, -210.4, 71.6, { yaw: 0, w: 6 });
  });
}

/** Two cranes nobody ever took down. Walk the jib of the first one to its end; the second one is holding a beam for you. */
function cranes(k) {
  k.at([0, YARD, 0], 0, () =>
    p.towerCrane(k, -166, 109, { yaw: Math.atan2(-44, -13), h: 26.6, jib: 48, back: 12, trolley: 0.62, drop: 4.4, load: null, pw: 0 }),
  );
  k.at([0, 70, 0], 0, () =>
    p.towerCrane(k, -258, 96, { yaw: Math.atan2(34, -8), h: 20, jib: 34, back: 10, trolley: 0.66, drop: 9, load: 'beams', pw: 1 }),
  );
}

/** Running through a building that is not there yet: columns, sheeting, a bundle of pipes at hip height. */
function openFloor(k) {
  k.at([0, 63.2, 0], 0, () => {
    p.pipeBridge(k, [-200, 84.6], [-200, 98.8], { clear: 1.06, n: 5 });
    p.duct(
      k,
      [
        [-211, 85.4],
        [-211, 97.6],
      ],
      { w: 0.9 },
    );
    p.pallet(k, -193, 78, { load: 'blocks' });
    p.workLight(k, -207.4, 96.8, { yaw: 2.6, c: PAL.sodium });
    p.crates(k, -216, 77, { n: 3 });
  });
  fut.gangway(k, [-222.4, 66.94, 78], [-235.6, 66.34, 78], { w: 1.5 });
}
function twinFrame(k) {
  k.at([0, 70, 0], 0, () => {
    life.canopy(k, -242, 69, { yaw: 0, kind: 'canvas', pw: 1 });
    life.foldingChair(k, -242.6, 69.4, {});
    p.beams(k, -246, 80, { yaw: 0.3 });
    p.starterBars(k, -240, 88, {});
    p.starterBars(k, -246, 88, {});
    p.floodMast(k, -238, 97.6, { yaw: PI + 0.6, h: 6.4, n: 3, c: PAL.sodium, i: 6, r: 24, pw: 1 });
  });
  k.at([0, 58.9, 0], 0, () => {
    p.pipeBridge(k, [-243, 78], [-243, 97], { clear: 1.06, n: 4 });
  });
}

/** Corrugated sheets over the hole in the foundry's roof: loud, wet and steep. */
function sheets(k) {
  k.wedge(-175.4, 0, 135, 13, 3.6, 11, { yaw: HALF, m: 'corrugated', c: 0xa8a49a, wet: 0.7, grime: 0.9, turn: true, f: F.SLIDE });
  k.box(-181.4, 0, 135, 1.4, 3.6, 13, { m: 'corrugated', c: 0x8d8a82, grime: 1 });
  for (const z of [131, 139]) k.box(-175.4, 1.86, z, 9.6, 0.03, 0.8, { m: 'emit', c: PAL.sodium, e: 0.6, col: false, roll: -Math.atan2(3.6, 11) });
  k.light(-172, 3, 135, PAL.sodium, 0.8, 9, { pw: 1 });
}

/** Something to slide under on every main street. */
function slideUnders(k) {
  for (const [y, a, b, n] of [
    [54, [-146.6, 137.6], [-128, 137.6], 4],
    [62.5, [-192.6, 38], [-166, 38], 5],
    [61, [-196.6, -2], [-168, -2], 4],
    [60, [-142.6, 26], [-119.6, 26], 4],
    [60, [-268, 40], [-244, 40], 4],
  ])
    k.at([0, y, 0], 0, () => p.pipeBridge(k, a, b, { clear: 1.06, n }));
}

function cinema(k) {
  k.view('title-gantries', [-190.4, 79.9, 94.4], [-150, 65.4, 72]);
  k.view('gantries-yard', [-152, 63.7, 94], [-180, 71, 92]);
  k.view('gantries-floor', [-190, 64.9, 91.6], [-210, 64.4, 91]);
  k.view('gantries-jib', [-170.6, 90.3, 107.6], [-212, 86, 95]);
  k.view('gantries-chute', [-189.4, 79.7, 94], [-150, 63, 72]);
  k.view('over-gantries', [-118, 126, 172], [-206, 66, 74]);
}
