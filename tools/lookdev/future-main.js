// Preview of the new city (src/world/future.js). --area picks the stage: all (default), or the name of one kind of tower.
import { Kit, PAL } from '../../src/world/kit.js';
import { rng } from '../../src/core/rng.js';
import * as P from '../../src/world/props.js';
import * as N from '../../src/world/future.js';
import * as A from '../../src/world/architecture.js';
import { preview } from './preview.js';

const kit = new Kit('future'),
  stage = new URLSearchParams(location.search).get('area') || 'all';
kit.district = 'preview';

/** Old New York all around, so that the new towers are seen in the company they will keep. */
function oldCity(k, clear = 60, seed = 11) {
  const r = rng(seed);
  for (let i = 0; i < 260; i++) {
    const a = r() * 6.283,
      d = clear + Math.pow(r(), 0.8) * 460,
      w = r.range(15, 32),
      dd = r.range(15, 32),
      top = 28 + Math.pow(r(), 2.4) * 70;
    k.box(Math.cos(a) * d, -6, Math.sin(a) * d, w, top + 6, dd, {
      m: 'facade',
      c: r.pick([PAL.none, PAL.warmTint, PAL.sootTint, PAL.sand]),
      a: r.pick([0, 0, 1, 2, 4, 5, 10, 13]),
      e: r.pick([2, 2, 3, 5, 4, 1]),
      b: r.int(35, 85),
      yaw: r.chance(0.25) ? r() * 1.5 : 0,
      col: false,
    });
  }
  k.box(0, -1, 0, 3000, 1, 3000, { m: 'water', c: 0x16262e, col: false });
}

if (N.TOWERS.includes(stage)) {
  N.supertall(kit, { kind: stage, x: 0, z: 0, top: 200, seed: 1 });
  oldCity(kit);
  towerViews('', 0, 0, 200);
}
/** Views of one tower: from a roof below, on its terrace, at the crown and from the air beside it. */
function towerViews(name, x, z, top) {
  const at = (n, p, q) => kit.view(name + n, [p[0] + x, p[1], p[2] + z], [q[0] + x, q[1], q[2] + z]);
  at('foot', [34, 54, 56], [0, 100, 0]);
  at('lobby', [10.6, 92, 13], [-8, 92.6, 9.4]);
  at('crown', [44, top - 6, 62], [0, top + 3, 0]);
  at('mid', [26, 112, 38], [2, 106, 8]);
  at('face', [6, 60, 24], [-6, 62, 12]);
}
if (stage === 'towers') {
  N.TOWERS.forEach((kind, i) => {
    const x = (i - 2.5) * 62,
      z = -40 + Math.abs(i - 2.5) * 10,
      top = [205, 218, 190, 214, 208, 226][i];
    N.supertall(kit, { kind, x, z, top, seed: i + 1 });
    towerViews(kind + '-', x, z, top);
  });
  oldCity(kit, 170);
  kit.view('row', [0, 58, 205], [0, 112, 0]);
  kit.view('left', [-165, 62, 90], [-90, 128, -20]);
  kit.view('right', [172, 62, 80], [80, 128, -20]);
}
if (stage === 'far') {
  const r = rng(5);
  for (let i = 0; i < 40; i++) {
    const a = -Math.PI / 2 + (r() - 0.5) * 2.2,
      d = 330 + r() * 420;
    N.supertallFar(kit, {
      kind: N.TOWERS[i % 6],
      x: Math.cos(a) * d,
      z: Math.sin(a) * d,
      w: r.range(20, 27),
      d: r.range(20, 27),
      top: r.range(150, 245),
      yaw: r() * 1.5,
    });
  }
  N.TOWERS.forEach((kind, i) => {
    N.supertallFar(kit, { kind, x: (i - 2.5) * 58, z: -40, top: [205, 218, 190, 214, 208, 226][i] });
  });
  oldCity(kit, 150);
  kit.view('row', [0, 58, 205], [0, 112, 0]);
  kit.view('north', [0, 60, 300], [0, 105, 0]);
}
/** A piece of old New York with lived-in roofs, in the real layout: blocks on both sides of the canals under the ring line. */
function oldRoofs(k, x0, x1, z0, z1, seed, skip = () => false) {
  const r = rng(seed);
  for (let x = x0 + 13; x < x1 - 8; x += 26)
    for (let z = z0 + 13; z < z1 - 8; z += 26) {
      if (skip(x, z)) continue;
      const top = r.range(42, 72),
        b = k.building({
          x: x + r.range(-1, 1),
          z: z + r.range(-1, 1),
          w: r.range(19, 23),
          d: r.range(19, 23),
          top,
          style: r.pick(['sash', 'pair', 'loft', 'hotel', 'arch']),
          wall: r.pick(['brick', 'brick', 'brickpaint', 'stone', 'stucco']),
          color: r.pick([PAL.none, PAL.warmTint, PAL.sootTint, PAL.sand]),
          lit: 0.28,
          roof: r.pick(['tar', 'gravel']),
          wet: 0.7,
        });
      b.on(() => {
        P.bulkhead(k, -b.w * 0.25, b.d * 0.12, { yaw: r.int(0, 3) * 1.57, lit: r.chance(0.6) });
        if (r.chance(0.6)) P.waterTower(k, b.w * 0.24, -b.d * 0.2, { yaw: r() * 3 });
        else P.airHandler(k, b.w * 0.15, -b.d * 0.2, { yaw: r.int(0, 1) * 1.57 });
        P.vent(k, 2, 4, 'turbine');
        P.condenser(k, 4.5, 5.5);
        P.chimney(k, -b.w * 0.3, -b.d * 0.3);
        if (r.chance(0.4)) P.poleLamp(k, b.w * 0.36, b.d * 0.36, { yaw: r() * 6 });
      });
    }
}
if (stage === 'ring') {
  N.ringLine(kit);
  oldRoofs(kit, 116, 220, -45, 150, 3);
  oldRoofs(kit, -92, 92, 118, 230, 4);
  oldRoofs(kit, 40, 110, -60, 112, 5, (x, z) => x > 76 && z > 78);
  oldRoofs(kit, -110, 40, 40, 112, 6, (x, z) => x < -76 && z > 78);
  N.supertall(kit, { kind: 'twist', x: 20, z: 20, top: 220, seed: 3 });
  N.supertall(kit, { kind: 'taper', x: 62, z: -78, top: 210, seed: 2 });
  N.supertall(kit, { kind: 'hollow', x: 160, z: -80, top: 205, seed: 5 });
  oldCity(kit, 240);
  kit.view('station', [152, 72, 34], [112, 92, 2]);
  kit.view('platform', [116.4, 94.7, 16], [114.6, 95.2, -10]);
  kit.view('deck', [113, 93.7, 50], [112.8, 93.4, 0]);
  kit.view('bend', [58, 74, 113], [100, 93, 98]);
  kit.view('under', [60, 62, 128], [20, 92, 113]);
  kit.view('stair', [104, 70, 40], [113, 78, 18]);
  kit.view('walk', [87, 93.2, 111.6], [106, 92, 101]);
  kit.view('air', [170, 130, 150], [90, 88, 60]);
}
if (stage === 'moves') {
  // six test sites side by side: a high roof in the south, a lower one in the north, and one thing that joins them
  const site = (i, name, fn, hi = 52, lo = 44) => {
    const X = (i - 2.5) * 46;
    kit.building({
      x: X,
      z: 14,
      w: 30,
      d: 26,
      top: hi,
      wall: i % 2 ? 'brick' : 'brickpaint',
      color: [PAL.none, PAL.bone, PAL.sootTint][i % 3],
      style: ['sash', 'loft', 'pair'][i % 3],
      lit: 0.3,
      wet: 0.8,
      gaps: [{ side: 'n', at: 0, w: 12 }],
    });
    kit.building({
      x: X,
      z: -48,
      w: 30,
      d: 26,
      top: lo,
      wall: 'brick',
      color: PAL.warmTint,
      style: 'sash',
      lit: 0.3,
      wet: 0.8,
      gaps: [{ side: 's', at: 0, w: 12 }],
    });
    kit.at([X, 0, 0], 0, () => {
      P.bulkhead(kit, 0, 0, {});
      fn();
    });
    kit.view(name, [X - 3.4, hi + 1.9, 7], [X + 1, lo + 3, -40]);
    kit.view(name + '-side', [X - 17, hi - 1, -8], [X + 2, (hi + lo) / 2 + 1, -19]);
    kit.view(name + '-on', [X, hi + 1.2, -1], [X, lo, -40]);
    kit.view(name + '-back', [X + 5, lo + 1.7, -44], [X - 1, hi, 0]);
  };
  site(0, 'pv', () => N.chute(kit, [0, 53.2, 0], [0, 44.05, -40], { kind: 'pv' }));
  site(1, 'atrium', () => N.chute(kit, [0, 52.3, 2], [0, 44.05, -40], { kind: 'atrium', w: 4.4 }));
  site(2, 'spillway', () => N.chute(kit, [0, 53, 2], [0, 44.8, -32], { kind: 'spillway', end: 'lip' }));
  site(3, 'tube', () => N.skyBridge(kit, [0, 52, 1.2], [0, 48.4, -35.2]), 52, 48.4);
  site(4, 'deck', () => N.skyBridge(kit, [0, 52, 1.2], [0, 49, -35.2], { enclosed: false }), 52, 49);
  site(
    5,
    'panels',
    () => {
      N.wallrunPanel(kit, 5, -4.4, { w: 9, h: 3.4, yaw: -Math.PI / 2, y: 50.6, back: 1.4, kind: 'screen' });
      N.wallrunPanel(kit, -5, -17, { w: 12, h: 3.6, yaw: Math.PI / 2, y: 50, back: 1.4, kind: 'baffle' });
      N.wallrunPanel(kit, 5, -28, { w: 11, h: 3.4, yaw: -Math.PI / 2, y: 49.4, back: 1.4, kind: 'barrier' });
    },
    52,
    49,
  );
  oldCity(kit, 175);
}
if (stage === 'parts') {
  // one wide old roof as a showroom, grafts on four roofs behind it
  const A = kit.building({ x: 0, z: 0, w: 52, d: 30, top: 48, wall: 'brick', roof: 'tar', wet: 0.8 });
  A.on(() => {
    N.pvCanopy(kit, -19, -4);
    N.windTurbine(kit, -12.5, -6);
    N.heatPump(kit, -8, -7, { n: 3 });
    N.batteryCabinets(kit, -2.5, -8, { n: 4 });
    N.droneCradle(kit, 2.4, -6.5);
    N.landingPad(kit, 8, -6);
    N.antennaMast(kit, 14.5, -9);
    N.railRobot(kit, [16, 0.98, -14.8], [25, 0.98, -14.8], { t: 0.45 });
    for (let q = 0; q < 5; q++) N.lightBollard(kit, -16 + q * 4, 2.5);
    N.carbonRail(kit, [4, 0, 0], [12, 0, 0]);
    N.carbonRail(kit, [14, 0, 0], [22, 0, 0], { glass: true });
    P.bulkhead(kit, 20, 8, {});
    P.waterTower(kit, -20, 9);
    const v = (n, p, q) => kit.view(n, p, q);
    v('canopy', [-16, 1.66, 2.6], [-19.4, 1.7, -4]);
    v('turbine', [-9.6, 1.66, -1.4], [-12.6, 2.8, -6]);
    v('pumps', [-6.6, 1.66, -3], [-7.6, 0.6, -7]);
    v('cabinets', [-1, 1.66, -4.2], [-3, 1.1, -8]);
    v('cradle', [3.6, 1.66, -4], [2.3, 0.9, -6.6]);
    v('pad', [6, 2.1, 0.8], [8.4, 0.4, -6]);
    v('mast', [12, 1.66, -1], [14.6, 5.4, -9]);
    v('robot', [21.8, 1.9, -12.6], [20, 1.25, -14.9]);
    v('rails', [2, 1.66, 4], [14, 0.7, -0.6]);
    v('showroom', [-24, 4.2, 11], [8, 0.4, -8]);
  });
  N.GRAFTS.forEach((kind, i) => {
    const x = (i - 1.5) * 32,
      B = kit.building({
        x,
        z: -42,
        w: 26,
        d: 22,
        top: 46,
        wall: ['brick', 'brickpaint', 'brick', 'stucco'][i],
        color: [PAL.none, PAL.bone, PAL.warmTint, PAL.sand][i],
        lit: 0.3,
        wet: 0.85,
      });
    N.graft(kit, B, { kind, at: [0, 0], yaw: 0 });
    B.on(() => {
      P.bulkhead(kit, -9.6, -7, {});
      P.vent(kit, 9, 7, 'turbine');
    });
    kit.view(kind, [x + 7.6, 48.3, -31.8], [x - 1, 47.8, -43]);
    kit.view(kind + '-near', [x + 1.4, 47.7, -34.5], [x - 1.4, 48.1, -44]);
    kit.view(kind + '-air', [x + 14, 58, -26], [x - 1, 47, -43]);
  });
  N.floodGate(kit, 46, -10, { yaw: 0.35 });
  N.pumpIntake(kit, 8, 15, { top: 46 });
  kit.view('gate', [38, 14, 14], [46, 6, -10]);
  kit.view('pumps-low', [20, 6, 32], [8, 5, 15]);
  oldCity(kit, 95);
}
/** The composed scene, in the city's real coordinates: tenements south of the canal, the ring line over it, the new towers of midtown behind. */
function scene(k) {
  const r = rng(21),
    T = (kind, x, z, top, o = {}) => N.supertall(k, { kind, x, z, top, seed: x + z, ...o });
  T('taper', -46, 58, 216);
  T('twist', 30, 34, 232, { w: 26, d: 26 });
  T('hollow', 84, -12, 208, { yaw: 0.0 });
  T('cells', -14, -44, 198);
  T('bundle', -86, -8, 218);
  T('blades', 62, -66, 224);
  T('taper', -30, -78, 186, { w: 21, d: 21 });
  N.ringLine(k);
  // the old city: what stands between the towers, and the roofs in front that the player knows
  const OLD = ['tenement', 'corner', 'warehouse', 'castIron', 'hotel', 'flats'];
  for (const [x, z, top, i] of [
    [-78, 74, 58, 1],
    [-6, 88, 56, 0],
    [24, 88, 62, 3],
    [64, 84, 66, 2],
    [70, 42, 60, 4],
    [-84, 34, 64, 0],
    [0, 6, 70, 2],
    [-52, -34, 66, 5],
    [28, -18, 74, 1],
  ])
    A[OLD[i]](k, { x, z, top, seed: x * 3 + z, hero: false });
  const house = (name, x, z, top, o = {}) => A[name](k, { x, z, top, seed: x * 7 + z, ...o });
  const a = house('tenement', -22, 196, 53, { w: 20, d: 22 }),
    b = house('warehouse', 12, 196, 50, { w: 30, d: 24 }),
    c = house('corner', -26, 158, 45, { w: 24, d: 24 }),
    d = house('tenement', 8, 146, 44, { w: 20, d: 30 }),
    e = house('castIron', 38, 152, 52),
    f = house('hotel', 70, 164, 60),
    g = house('warehouse', -62, 150, 48),
    h = house('tenement', -58, 188, 56);
  for (const [i, q] of [a, b, c, d, e, f, g, h].entries())
    q.on(() => {
      P.bulkhead(k, -q.w * 0.3, q.d * 0.3, { yaw: r.int(0, 3) * 1.57 });
      if (i !== 1 && i !== 3) P.waterTower(k, q.w * 0.27, q.d * 0.22, { yaw: r() * 3 });
      P.vent(k, -q.w * 0.1, -q.d * 0.32, 'turbine');
      P.vent(k, q.w * 0.2, -q.d * 0.1, 'cap', 1.2);
    });
  b.on(() => {
    N.heatPump(k, -10, 3, { n: 3, yaw: 0.02 });
    N.windTurbine(k, 11.5, -7);
    P.pipes(k, [-12, -6], [-2, -6], { y: 0.62, runner: true });
    N.droneCradle(k, 8.5, 2);
    P.skylight(k, 0, 6, { w: 5 });
    P.poleLamp(k, -13, 9, { yaw: 2 });
  });
  N.graft(k, e, { kind: 'penthouse', at: [0, -5], yaw: Math.PI });
  N.graft(k, g, { kind: 'farm', at: [2, -4], yaw: 0 });
  N.graft(k, c, { kind: 'battery', at: [5, -6], yaw: Math.PI / 2 });
  N.chute(k, [12, 50.4, 184], [9, 44.05, 146], { w: 4.4 }); // from the warehouse roof over the alley to the tenement
  N.skyBridge(k, [27.2, 50, 192], [62, 60, 168], { w: 3.2 });
  a.on(() => N.wallrunPanel(k, 10.4, -14, { w: 14, h: 4, yaw: Math.PI / 2, y: -2.2, kind: 'screen', sign: 'departures', back: 0.4 }));
  for (let i = 0; i < 26; i++) {
    const q = -Math.PI / 2 + (r() - 0.5) * 2.4,
      m = 300 + r() * 420;
    N.supertallFar(k, {
      kind: r.pick(N.TOWERS),
      x: Math.cos(q) * m,
      z: Math.sin(q) * m + 40,
      w: r.range(20, 27),
      d: r.range(20, 27),
      top: r.range(150, 240),
      yaw: r() * 1.5,
    });
  }
  oldCity(k, 250, 13);
  k.view('roof', [-4, 51.75, 200], [-1, 76, 100]);
  k.view('chute', [12.6, 52.1, 185.6], [8, 48, 140]);
  k.view('track', [-22, 93.7, 114.7], [30, 97, 113]);
  k.view('bend', [66, 74, 122], [104, 95, 84]);
  k.view('alley', [-8, 46.6, 172], [6, 62, 120]);
  k.view('skyline', [0, 60, 300], [0, 108, 0]);
  k.view('street', [26, 9, 126], [-30, 78, 108]);
  k.view('station', [152, 72, 34], [112, 92, 2]);
  k.view('platform', [116.4, 94.7, 16], [114.6, 95.2, -10]);
  k.view('tower', [66, 62, 160], [30, 118, 34]);
}
if (stage === 'all') scene(kit);
await preview(kit);
