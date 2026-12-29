// One city block used to tune materials, light and weather.
import { PAL, ANIM } from './kit.js';
import { rng } from '../core/rng.js';
import * as P from './props.js';
import { SIGNS } from './signs.js';
import { supertall } from './future.js';

export function build(k) {
  const r = rng(4);
  k.district = 'lookdev';
  const A = k.building({ x: 0, z: 200, w: 34, d: 26, top: 46, wall: 'brick', roof: 'tar', wet: 0.85, gaps: [{ side: 'n', at: 3, w: 5 }] });
  A.on(() => {
    P.bulkhead(k, -11.5, 5.5, { yaw: 0.0 });
    P.waterTower(k, 11.6, -5.6, { r: 2.1, h: 3.8, legs: 3.6 });
    P.airHandler(k, 9.6, 6.6, { yaw: 0.1 });
    P.duct(
      k,
      [
        [7.2, 6.4],
        [2.6, 6.4],
        [2.6, 10.5],
      ],
      { y: 0.4 },
    );
    P.condenser(k, -7.0, 8.2, { yaw: 0.05 });
    P.condenser(k, -5.6, 8.4, { yaw: -0.04, s: 0.9 });
    P.condenser(k, 15.2, 1.2, { s: 1.1 });
    P.chimney(k, -15.2, -3.2, { yaw: 1.57 });
    P.chimney(k, 5.4, -11.4, { w: 1.1, h: 1.7, pots: 1 });
    P.pipes(k, [-14.4, -6.4], [-4.0, -6.4], { y: 0.62, runner: true });
    P.vent(k, -2.2, -9.6, 'turbine', 1.1);
    P.vent(k, 0.2, -8.2, 'cap', 1.1);
    P.vent(k, -7.2, -10.4, 'goose', 1.2);
    P.vent(k, 6.7, -2.6, 'cap', 1.4);
    P.vent(k, -3.6, 5.8, 'cap', 0.9);
    P.skylight(k, -8.6, -1.6, { w: 4.4, d: 2.2, glow: 0.5 });
    P.aerial(k, -14.0, 10.2, 3.8);
    P.aerial(k, 6.0, -10.9, 4.4);
    P.dish(k, -13.4, 1.9, { yaw: 2.6 });
    P.crates(k, 14.8, -11.0, { n: 2 });
    P.crates(k, 3.7, 11.1, { n: 3, yaw: 0.4, tarp: true });
    P.poleLamp(k, 8.2, -11.6, { yaw: -0.4 });
    P.bulbs(k, [-11.5, 3.1, 7.3], [2.4, 4.4, 11.6], 1.0);
    P.bulbs(k, [2.4, 4.4, 11.6], [9.6, 4.0, -4.2], 1.3);
    k.pipe([2.4, 0, 11.6], [2.4, 4.5, 11.6], 0.05, { m: 'rust', c: PAL.none });
    k.ramp([3, 0.05, -9.6], [3, 0.3, -17.2], 0.9, 0.07, { m: 'runner', c: PAL.red });
    k.box(3, 0.0, -11.8, 1.2, 0.05, 0.3, { m: 'wood', col: false });
  });
  const B = k.building({
    x: 2,
    z: 166,
    w: 30,
    d: 22,
    top: 43,
    wall: 'brickpaint',
    color: PAL.bone,
    style: 'loft',
    lit: 0.35,
    roof: 'gravel',
    wet: 0.7,
  });
  B.on(() => {
    P.bulkhead(k, 9, -4, { yaw: -0.2, wall: 'stucco', tint: PAL.pale, door: PAL.navy });
    P.airHandler(k, -6, -3, { yaw: 1.57 });
    P.condenser(k, -11.6, 6);
    P.condenser(k, -10.2, 6.1);
    P.chimney(k, 1, 7, {});
    P.vent(k, 4, 4, 'turbine', 1.2);
    P.waterTower(k, -11, -7, { r: 1.7, h: 3, legs: 3 });
    P.poleLamp(k, 13, 8, { yaw: 2.4 });
  });
  const T = [
    [-34, 172, 22, 26, 74, 'sash', 'brick', PAL.none, 0.32],
    [36, 170, 20, 28, 82, 'pair', 'stone', PAL.sand, 0.3],
    [-37, 206, 20, 24, 58, 'loft', 'brick', PAL.sootTint, 0.35],
    [39, 206, 22, 22, 52, 'balcony', 'stucco', PAL.sand, 0.4],
    [-13, 128, 26, 20, 62, 'office', 'panel', PAL.pale, 0.28],
    [21, 126, 20, 24, 56, 'arch', 'brick', PAL.warmTint, 0.3],
    [-48, 128, 24, 24, 96, 'curtain', 'concrete', PAL.slate, 0.3],
    [54, 128, 24, 22, 100, 'ribbon', 'walltile', PAL.pale, 0.3],
    [-22, 92, 22, 20, 78, 'hotel', 'brick', PAL.none, 0.5],
    [30, 90, 24, 22, 72, 'sash', 'stone', PAL.none, 0.35],
    [0, 240, 40, 24, 40, 'sash', 'brick', PAL.none, 0.3],
  ];
  const H = T.map(([x, z, w, d, top, style, wall, color, lit]) => k.building({ x, z, w, d, top, style, wall, color, lit }));
  for (const b of H)
    b.on(() => {
      P.waterTower(k, b.w * 0.22, -b.d * 0.18, { r: r.range(1.5, 2.1), h: r.range(2.8, 4), yaw: r() * 3 });
      P.bulkhead(k, -b.w * 0.24, b.d * 0.1, { yaw: r() * 6, lit: r.chance(0.6) });
      P.airHandler(k, b.w * 0.1, b.d * 0.27, { yaw: r.int(0, 1) * 1.57 });
    });
  H[0].on(() => P.fireEscape(k, 5.0, 13.0, { floors: 7 }));
  H[1].on(() => k.at([-10, 0, 0], -Math.PI / 2, () => P.fireEscape(k, 6, 0, { floors: 8 })));
  H[4].on(() => P.billboard(k, 4, 6, SIGNS.boots.id, { w: 14, h: 4, legs: 4, lamps: 5 }));
  H[2].on(() => k.at([6, 0, 0], Math.PI / 2, () => P.billboard(k, 0, 0, SIGNS.tea.id, { w: 7, h: 7, legs: 2.4, lamps: 3 })));
  // cornices and a few signs on walls
  for (const b of [H[0], H[1], H[5], H[9]])
    b.on(() => {
      k.box(0, -1.05, 0, b.w + 0.9, 0.5, b.d + 0.9, { m: 'stone', c: PAL.sand, grime: 0.9, col: false });
      k.box(0, -0.55, 0, b.w + 1.3, 0.22, b.d + 1.3, { m: 'stone', c: PAL.sand, grime: 0.9, col: false });
    });
  k.box(-22.4, 52, 186.0, 2.0, 9, 0.3, { m: 'paint', c: PAL.black });
  k.box(-22.4, 52.2, 186.02, 1.7, 8.6, 0.32, { m: 'sign', a: 18, e: 5, c: 0xffffff, col: false });
  k.light(-22.4, 56, 187.6, PAL.lampCool, 1.4, 14);
  k.light(-21, 56, 185, PAL.lampCool, 0.8, 9);
  // the new city behind the old one
  supertall(k, { x: -66, z: 62, w: 26, d: 26, top: 232, kind: 'taper', seed: 2, yaw: 0.25 });
  supertall(k, { x: 62, z: 44, w: 26, d: 24, top: 205, kind: 'twist', seed: 5 });
  supertall(k, { x: -26, z: 30, w: 24, d: 24, top: 250, kind: 'bundle', seed: 3, yaw: 0.5 });
  supertall(k, { x: 104, z: 92, w: 26, d: 26, top: 190, kind: 'cells', seed: 7 });
  supertall(k, { x: -118, z: 118, w: 26, d: 26, top: 215, kind: 'hollow', seed: 9, yaw: 0.3 });
  supertall(k, { x: 34, z: -20, w: 24, d: 24, top: 262, kind: 'blades', seed: 4, yaw: 0.2 });
  const U = SIGNS.umbrella,
    uw = 7,
    uh = uw / U.aspect;
  k.box(33, 57, 184.1, uw + 0.4, uh + 0.4, 0.3, { m: 'paint', c: PAL.black });
  k.box(33, 57.2, 184.28, uw, uh, 0.06, { m: 'sign', c: 0xffffff, a: U.id, b: U.frames, e: 2.4, col: false, sd: 0.1 });
  for (const y of [61, 68]) k.light(33, y, 186.5, U.glow[0], 1.5, 17);
  // the Spire
  k.at([0, 0, 0], 0.4, () => {
    for (let i = 0; i < 6; i++) {
      const s = 34 - i * 4.4,
        y = i * 54 - 4;
      k.box(0, y, 0, s, 54.2, s, { m: 'facade', c: PAL.pale, a: i % 2 ? 6 : 10, b: 40, e: 5 });
      k.box(0, y + 54, 0, s + 1.4, 1.2, s + 1.4, { m: 'stone', c: PAL.pale });
      for (const [a, b] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ])
        k.light(a * (s / 2 + 1.5), y + 55.5, b * (s / 2 + 1.5), PAL.lampNeutral, 9, 34, { dir: [-a * 0.25, 1, -b * 0.25], cone: 120 });
    }
  });
  for (let i = 0; i < 360; i++) {
    const a = r() * 6.283,
      d = 130 + Math.pow(r(), 0.7) * 520,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d;
    if (Math.abs(x) < 66 && z > 60 && z < 262) continue;
    if (Math.hypot(x, z) < 45) continue;
    const w = r.range(14, 32),
      dd = r.range(14, 32),
      top = 30 + Math.pow(r(), 2.2) * 120 * (d < 420 ? 1 : 0.8);
    k.box(x, -6, z, w, top + 6, dd, {
      m: 'facade',
      c: r.pick([PAL.none, PAL.warmTint, PAL.sootTint, PAL.sand]),
      a: r.pick([0, 0, 1, 2, 4, 5, 10, 13, 3]),
      e: r.pick([2, 2, 3, 5, 4, 1]),
      b: r.int(40, 100),
      yaw: r.chance(0.3) ? r() * 1.5 : 0,
      col: false,
    });
    if (r.chance(0.6)) k.box(x, top, z, w * 0.5, r.range(3, 9), dd * 0.5, { m: 'brick', c: PAL.sootTint, col: false });
    if (r.chance(0.4)) {
      k.box(x, top + 6, z, 0.4, 9, 0.4, { m: 'rust', c: PAL.none, col: false });
      k.sphere(x, top + 15, z, 0.35, { m: 'emit', c: 0xff2a1a, e: 8, an: ANIM.blink });
    }
    if (r.chance(0.35) && d < 330) k.at([x, top, z], 0, () => P.waterTower(k, w * 0.3, dd * 0.3, { yaw: r() * 3 }));
  }
  k.box(0, -1, 0, 3000, 1, 3000, { m: 'water', c: 0x1d3440, col: false });
  k.view('hero', [-1.2, 47.62, 210.2], [5.5, 52.2, 150]);
  k.view('puddle', [0.5, 46.32, 205.5], [3.5, 50.4, 165]);
  k.view('spire', [1.4, 46.5, 207.6], [2.2, 57.5, 140]);
  k.view('plank', [3.5, 48.0, 191.6], [1.2, 43.6, 160]);
  k.view('tower', [2.6, 47.6, 199.5], [13.5, 50.6, 193.5]);
  k.view('roof', [14.5, 49.6, 211], [-6, 46, 196]);
  k.view('future', [-2.6, 46.9, 210.6], [9.5, 60.5, 160]);
  k.view('stairs', [-3.2, 47.5, 211.2], [-12.4, 50.8, 196]);
  k.view('hut', [-4.5, 47.6, 212.4], [-11, 47.2, 205]);
}
