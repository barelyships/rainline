// Buildings with an anatomy. kit.building() makes a plain box with windows; every preset here gives it a base, a shaft and a crown and lets it age.
//
//   const b = tenement(k, { x, z, w: 17, d: 20, top: 48, yaw: 0, seed: 3, lit: 0.2 });
//
// The result is a kit.building() handle (b.on(fn), b.p(x, y, z), b.w, b.d, b.top) plus b.levels: every walkable roof and terrace as its own handle,
// the main roof first. The street front is local +Z. Options of kit.building() (gaps, parapet, roof, wet, style, wall, color, name) go to the main body.
// `hero: false` leaves out everything that only shows up close: use it for buildings the route never comes near.
//
// For players: +X and -X walls are smooth, so they are the ones to wallrun; fronts carry fire escapes, balconies and signs. Trim deeper than 0.35 m
// is solid and can be stood on, thinner trim is only drawn. Main roofs stay empty, so that levels can furnish them.

import { PAL, F, ANIM, MAT, FACADE } from './kit.js';
import { rng, strHash } from '../core/rng.js';
import { qLook } from '../core/m.js';
import { windowGrid } from '../render/facades.js';
import { SIGNS } from './signs.js';

const HALF = Math.PI / 2;
const SIDE = { s: [0, 1, 0], e: [1, 0, HALF], n: [0, -1, Math.PI], w: [-1, 0, -HALF] };

/** Brick fronts: wall material and tint, stone trim, paint of the metal cornice. */
const BRICKS = [
  ['brick', PAL.none, PAL.sand, 0x7f9280],
  ['brick', PAL.warmTint, PAL.bone, 0xa07460],
  ['brick', 0xffe2cc, PAL.pale, 0x9ca09a],
  ['brickpaint', 0xa87a68, PAL.bone, 0xb8ac90],
  ['brickpaint', 0xcbb183, PAL.bone, 0x8f7d62],
  ['brickpaint', 0xba8a72, PAL.sand, 0x73827f],
  ['brickpaint', 0x9a9b94, PAL.white, 0x6d7f78],
];
/** Narrow house fronts, in the same order: brownstone, painted, brick, limestone. */
const HOUSES = [
  ['stucco', 0xb08a75, 0xb8937c, 0x8f7660],
  ['stone', 0xc9a48e, 0xc4a08a, 0x74807a],
  ['brickpaint', 0xc9c7bd, PAL.white, 0x6b7672],
  ['brick', PAL.none, PAL.bone, 0xb5aa90],
  ['stone', PAL.none, PAL.none, 0x9aa09b],
  ['brickpaint', 0x8c9a92, PAL.bone, 0x515a5c],
  ['brick', PAL.warmTint, 0xa07a64, 0x6f7f70],
  ['stucco', 0xb9a27c, PAL.bone, 0x7d5a48],
];
const COMMON = [PAL.none, 0xe3d0c2, 0xc9bbb0, PAL.warmTint]; // cheap brick for the walls nobody was meant to see
const PAPER = [0x9db0b4, 0xa3b59a, 0xc49c93, 0xd4c69c, 0xc4b6ac, 0xb8a888, 0x8c9fa0];
const DOORS = [PAL.oxblood, PAL.navy, PAL.black, 0x2c4a3a, 0x5a4632];

// ---- toolbox --------------------------------------------------------------------------------------------------------

let fine = true; // false while a building is being made that nobody will ever see from close by
/** Like kit.detail(), and skipped altogether for such buildings. */
const detail = (k, level, fn) => {
  if (fine) k.detail(level, fn);
};

/** The same colour, darker: for recesses, where soot collects and no rain washes it off. */
const shade = (c, f) => [16, 8, 0].reduce((a, s) => a | (Math.round(((c >> s) & 255) * f) << s), 0);

/**
 * Wraps a preset. It gets its own random stream, so that changing one building never reshuffles the rest of the street, and two tools:
 *   mass(m)   a body with a walkable roof at m.at = [x, z] in the building's own frame; collected as a level
 *   here(fn)  runs fn in the building's frame: origin on the water under its centre
 */
const preset = (kind, defaults, build) =>
  Object.assign(
    (k, given = {}) => {
      const o = { w: 16, d: 18, top: 46, yaw: 0, lit: 0.2, hero: true, ...defaults, ...given },
        outer = k.rand,
        levels = [],
        c = Math.cos(o.yaw),
        s = Math.sin(o.yaw);
      fine = o.hero;
      const r = (k.rand = rng(strHash(`${kind} ${o.seed ?? `${o.x} ${o.z}`}`)));
      const mass = ({ at: [x, z] = [0, 0], ...m }) => {
        const b = k.building({ lit: o.lit, sd: r(), ...m, x: o.x + c * x + s * z, z: o.z - s * x + c * z, yaw: o.yaw });
        levels.push(b);
        return b;
      };
      try {
        const main = build(k, o, r, { mass, here: (fn) => k.at([o.x, 0, o.z], o.yaw, fn) });
        return Object.assign(main, { levels: [main, ...levels.filter((l) => l !== main)] });
      } finally {
        k.rand = outer;
        fine = true;
      }
    },
    { defaults: { w: 16, d: 18, top: 46, ...defaults } },
  );

/** Runs fn(length, side) for each wall of a w x d body: +Z points out of the wall, x runs along it from left to right, y = 0 is still the water. */
function walls(k, w, d, sides, fn) {
  for (const s of sides) {
    const [i, j, yaw] = SIDE[s];
    k.at([(i * w) / 2, 0, (j * d) / 2], yaw, () => fn(i ? d : w, s));
  }
}
const facing = (o, side) => (o.gaps ?? []).some((g) => g.side === side);
/** Upper end of a front that hides the parapet behind it. Where the parapet has a gap the front stops at the roof, so nothing blocks the way. */
const eaves = (o, rise = 0.95) => o.top + (facing(o, 's') ? -0.04 : rise);
/** The lines between window axes, both ends included. */
const axes = (g, every = 1) => Array.from({ length: Math.floor(g.n / every) + 1 }, (_, i) => (i * every - g.n / 2) * g.bay);

/** The floor line nearest to height y in a wall with windows that ends at `top`. Bands of stone belong there: anywhere else they would cut windows in half. */
const floorLine = (style, top, y) => {
  const g = windowGrid(style, 10);
  return top + g.line(Math.round((top - 1.25 - y) / g.floor));
};

/** A sheet of wall with its own windows in front of a body: another material for the street front, common brick on a party wall, a shop floor. */
function skin(k, len, y0, y1, style, wall, c, lit, { out = 0.08, inset = 0.1 } = {}) {
  k.box(0, y0, out - 0.2, len - inset, y1 - y0, 0.4, { m: 'facade', a: FACADE[style], e: MAT[wall], c, b: Math.round(lit * 255), col: false });
}
/** The same for a whole storey or more, all the way round the body. */
function sleeve(k, w, d, y0, y1, style, wall, c, lit, out = 0.1) {
  k.box(0, y0, 0, w + out * 2, y1 - y0, d + out * 2, { m: 'facade', a: FACADE[style], e: MAT[wall], c, b: Math.round(lit * 255), col: false });
}
/** Attic storey: one row of arched windows over a frieze with panels, in place of the two upper rows of the wall (grid g) behind it. */
function attic(k, g, len, top, m, c, trim, lit) {
  const a = windowGrid('arch', len),
    foot = g.line(2),
    cut = a.line(1) - 0.45; // the wall ends before the next row of arches would begin
  skin(k, len, top + cut, top - 0.05, 'arch', m, c, lit, { inset: 0.04 });
  k.box(0, top + foot, -0.12, len - 0.04, cut - foot + 0.02, 0.4, { m, c, col: false, grime: 0.5 });
  for (let j = 0; j < a.n; j++) k.box(a.x(j), top + foot + 0.45, 0.06, a.bay * 0.66, cut - foot - 0.7, 0.12, { ...trim, col: false, lod: 1 });
  course(k, len, top + foot - 0.1, 0.36, 0.24, { ...trim, col: false });
}
/** Horizontal moulding along one wall. y = its lower edge. Solid as soon as it is wide enough to stand on. */
function course(k, len, y, h, out, o) {
  k.box(0, y, out / 2 - 0.1, len + out * 2, h, out + 0.2, { col: out >= 0.35, grime: 0.7, ...o });
}
/** The same all the way round. */
function ring(k, w, d, y, h, out, o) {
  k.box(0, y, 0, w + out * 2, h, d + out * 2, { col: out >= 0.35, grime: 0.7, ...o });
}
/** Upright strips along a wall at the given positions: pilasters, piers, fins. */
function piers(k, xs, y0, y1, w, out, o) {
  for (const x of xs) k.box(x, y0, out / 2 - 0.1, w, y1 - y0, out + 0.2, { col: false, grime: 0.5, ...o });
}

/** Pressed-metal cornice: crown, soffit, consoles, frieze. y = its upper edge. */
function cornice(k, len, y, c, { out = 0.8, h = 1.7, m = 'paint', step = 1.35 } = {}) {
  const p = (f = 1) => ({ m, c: shade(c, f), grime: 0.5, col: false }),
    body = h - 0.44,
    n = Math.max(2, Math.round((len - 0.8) / step));
  course(k, len, y - 0.2, 0.2, out, { m, c, wet: 0.4 });
  course(k, len, y - 0.44, 0.25, out * 0.8, p(0.85));
  course(k, len, y - h, body, 0.1, p(0.52));
  course(k, len, y - h - 0.18, 0.2, 0.26, p());
  for (const s of [-1, 1]) k.box(s * (len / 2 - 0.14), y - h - 0.32, out * 0.42, 0.36, body + 0.34, out * 0.8, p());
  detail(k, 1, () => {
    for (let i = 1; i < n; i++) {
      const x = (i / n - 0.5) * (len - 0.5);
      k.box(x, y - 0.44 - body * 0.52, out * 0.38, 0.26, body * 0.52, out * 0.74, p());
      k.box(x, y - 0.44 - body * 0.94, out * 0.2, 0.22, body * 0.44, out * 0.4, p());
    }
  });
}
/** Cornice laid in brick: rows stepping out, with a line of small corbels under them. */
function corbels(k, len, y, m, c, { out = 0.3, h = 1.5 } = {}) {
  for (let i = 0; i < 3; i++) course(k, len, y - 0.26 * (i + 1), 0.27, out * (1 - i * 0.27), { m, c, col: false });
  const n = Math.round(len / 0.75);
  detail(k, 1, () => {
    for (let i = 0; i <= n; i++) k.box((i / n - 0.5) * (len - 0.3), y - h, out * 0.2, 0.3, h - 0.72, out * 0.6, { m, c, col: false });
  });
  course(k, len, y - h - 0.12, 0.13, 0.12, { m: 'stone', c: PAL.pale, lod: 1 });
}
/** Brick parapet that steps up in the middle, with a date stone. y = top of the ordinary parapet. */
function stepped(k, len, y, m, c, stone) {
  for (const [f, h] of [
    [0.52, 0.75],
    [0.3, 1.45],
  ]) {
    k.box(0, y, -0.16, len * f, h, 0.34, { m, c, grime: 0.7 });
    k.box(0, y + h, -0.16, len * f + 0.2, 0.1, 0.52, { m: 'stone', c: stone, col: false });
  }
  k.box(0, y + 0.35, 0.02, 1.9, 0.7, 0.14, { m: 'stone', c: stone, col: false, lod: 1 });
}
/** Triangular pediment over the middle of a front, w wide and t thick. */
function gable(k, x, y, z, w, h, t, o) {
  k.solid(x, y, z, w * 0.6, h * 0.7, t, { f: F.NOWALLRUN });
  for (const s of [-1, 1]) k.wedge(x + (s * w) / 4, y, z, t, h, w / 2, { ...o, yaw: s * HALF, col: false });
}
/** Toothed corner stones on both ends of a wall, from y0 up to y1. */
function quoins(k, len, y0, y1, c) {
  for (let y = y1 - 0.5, i = 0; y > y0; y -= 0.52, i++)
    for (const s of [-1, 1]) {
      const w = i % 2 ? 0.52 : 0.86;
      k.box(s * (len / 2 + 0.05 - w / 2), y, 0, w, 0.48, 0.16, { m: 'stone', c, col: false, lod: 1 });
    }
}
/** Real sills and hoods for the windows near the roof, where a player sees them from a few metres away. */
function surrounds(k, g, top, rows, c, r, from = 0) {
  const hood = r.int(0, 2),
    t = () => ({ m: 'stone', c, col: false });
  detail(k, 1, () => {
    for (let i = from; i < from + rows; i++)
      for (let j = 0; j < g.n; j++) {
        const x = g.x(j),
          y = top + g.head(i);
        k.box(x, top + g.sill(i) - 0.13, 0.06, g.w + 0.34, 0.12, 0.3, t());
        k.box(x, y - 0.02, 0.04, g.w + 0.36, 0.3, 0.2, t());
        if (hood) k.box(x, y + 0.28, 0.1, g.w + 0.56, 0.1, 0.36, t());
        if (hood > 1) for (const s of [-1, 1]) k.box(x + s * (g.w / 2 + 0.16), y + 0.04, 0.09, 0.14, 0.26, 0.26, { ...t(), lod: 2 });
      }
  });
}

/** Air conditioner hung out of a window on two struts. (x, y) = middle of the sill. damp = [wall material, tint]: it has been dripping down that wall for years. */
function windowUnit(k, x, y, r, damp = null) {
  const c = r.pick([PAL.bone, PAL.pale, PAL.grey, 0xb7ab8e]);
  k.box(x, y, 0.17, 0.64, 0.42, 0.52, { m: 'louvre', c, col: false, lod: 1, grime: 0.9 });
  k.box(x, y + 0.42, 0.18, 0.68, 0.03, 0.56, { m: 'paint', c, col: false, lod: 2 });
  for (const s of [-0.24, 0.24]) k.beam([x + s, y - 0.02, 0.4], [x + s, y - 0.42, 0.02], 0.03, 0.03, { m: 'rust', c: PAL.none, lod: 2 });
  if (damp)
    for (const [q, l] of [
      [0.12, 1.5],
      [0.02, 0.8],
    ])
      k.box(x + q, y - l - 0.05, 0, 0.09, l, 0.03 + l * 0.01, { m: damp[0], c: shade(damp[1], 0.55), grime: 1, col: false, lod: 2 });
}
/** Rain pipe with a hopper head, or a bundle of soil pipes. */
function downpipe(k, x, y0, y1, { n = 1, c = PAL.none, m = 'rust' } = {}) {
  for (let i = 0; i < n; i++) k.pipe([x + i * 0.2, y0, 0.13], [x + i * 0.2, y1, 0.13], 0.055, { m, c, col: false, lod: i ? 1 : 0 });
  k.box(x, y1 - 0.1, 0.15, 0.3, 0.34, 0.26, { m, c, col: false, lod: 1 });
  detail(k, 2, () => {
    for (let y = y1 - 2; y > Math.max(y0, y1 - 24); y -= 2.8) k.box(x + (n - 1) * 0.1, y, 0.08, 0.2 * n + 0.05, 0.05, 0.16, { m, c, col: false });
  });
}

/** Lamp over a door or on a bare wall. */
function lamp(k, x, y, { c = PAL.lampWarm, i = 0.9, r = 9, pw = 0, halo = 1.2 } = {}) {
  k.box(x, y, 0.16, 0.3, 0.05, 0.32, { m: 'paint', c: PAL.black, col: false, lod: 1 });
  k.sphere(x, y - 0.06, 0.18, 0.08, { m: 'emit', c, e: 12, pw });
  k.light(x, y - 0.12, 0.34, c, i, r, { pw, halo });
}
/** Floodlight on the ground washing a wall. The glare stays in the fixture; what you see is lit stone. */
function uplight(k, x, y, { z = 0.8, c = PAL.lampSoft, i = 1.6, r = 13, pw = 1, cone = 110 } = {}) {
  k.box(x, y, z, 0.42, 0.2, 0.26, { m: 'paint', c: PAL.black, col: false, lod: 1 });
  k.box(x, y + 0.2, z - 0.02, 0.32, 0.02, 0.16, { m: 'emit', c, e: 9, pw, col: false, lod: 1 });
  k.light(x, y + 0.34, z, c, i, r, { pw, dir: [0, 1, -0.32], cone });
}
/** Red warning light that blinks slowly on top of something tall. */
function beacon(k, x, y, z) {
  k.sphere(x, y, z, 0.18, { m: 'emit', c: 0xff2a1a, e: 9, an: ANIM.blink });
}

/** Pole, straight or leaning out of a wall, with or without a wet flag. */
function flagpole(k, x, y, z, h, { flag = null, lean = 0 } = {}) {
  const b = [x, y + h * Math.cos(lean), z + h * Math.sin(lean)];
  k.beam([x, y, z], b, 0.09, 0.09, { m: 'paint', c: PAL.pale });
  k.sphere(b[0], b[1] + 0.08, b[2], 0.11, { m: 'copper', c: PAL.none, lod: 1 });
  if (flag)
    k.box(x + (lean ? 0 : h * 0.15), b[1] - h * 0.36, b[2] - h * 0.12 * Math.sin(lean), lean ? 0.02 : h * 0.3, h * 0.24, lean ? h * 0.3 : 0.02, {
      m: 'cloth',
      c: flag,
      an: ANIM.flutter,
      col: false,
      lod: 1,
    });
}
/** Clock face lit from behind, on the wall. (x, y) = its centre. */
function clock(k, x, y, R, { pw = 1, hour = 2.3 } = {}) {
  const lie = [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
    hand = (a, l, w) =>
      k.box(x + Math.sin(a) * l * 0.42, y + Math.cos(a) * l * 0.42 - l / 2, 0.24, w, l, 0.03, { m: 'paint', c: PAL.black, col: false, roll: -a });
  k.cyl(x, y - 0.1, 0.06, R * 1.1, 0.2, { m: 'copper', c: PAL.none, q: lie, col: false });
  k.cyl(x, y - 0.1, 0.12, R, 0.2, { m: 'emit', c: 0xffe9c4, e: 0.75, pw, q: lie, col: false });
  hand((hour / 12) * 6.283, R * 0.62, R * 0.09);
  hand((hour % 1) * 6.283, R * 0.9, R * 0.06);
  detail(k, 1, () => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283;
      k.box(x + Math.sin(a) * R * 0.84, y + Math.cos(a) * R * 0.84 - R * 0.07, 0.235, R * 0.05, R * 0.14, 0.02, {
        m: 'paint',
        c: PAL.black,
        roll: -a,
        col: false,
      });
    }
  });
}

/** Fire escape: landings at the sills of `rows` storeys from row `from` down, joined by stairs steep but walkable, a way back up for whoever fell. x0 = left end. */
function fireEscape(k, g, x0, top, rows, from = 0) {
  const run = g.floor * 0.98,
    W = run + 1.5,
    lane = 0.62,
    s0 = x0 + 0.6,
    s1 = s0 + run,
    z1 = lane * 2 + 0.06,
    iron = (o) => ({ m: 'rust', c: PAL.darkTint, col: false, ...o });
  const grate = (a, b, y, z) => k.box((a + b) / 2, y - 0.05, z, b - a, 0.05, lane, { m: 'grate', c: PAL.none });
  for (let i = from; i < from + rows; i++) {
    const y = top + g.sill(i) - 0.16,
      end = x0 + W,
      foot = y - g.floor,
      last = i === from + rows - 1;
    grate(x0, end, y, lane / 2 + 0.03); // inner lane, for walking
    if (last) grate(x0, end, y, lane * 1.5 + 0.03);
    else {
      grate(x0, s1 - 2.15, y, lane * 1.5 + 0.03);
      grate(s1, end, y, lane * 1.5 + 0.03);
    } // outer lane, open where the stair comes up
    k.beam([x0, y + 0.95, z1], [end, y + 0.95, z1], 0.045, 0.045, iron());
    k.beam([x0, y - 0.04, z1], [end, y - 0.04, z1], 0.05, 0.12, iron({ lod: 1 }));
    detail(k, 1, () => {
      k.beam([x0, y + 0.5, z1], [end, y + 0.5, z1], 0.03, 0.03, iron());
      for (const x of [x0, end]) {
        k.beam([x, y + 0.95, 0], [x, y + 0.95, z1], 0.045, 0.045, iron());
        k.beam([x, y - 0.05, z1], [x, y + 0.95, z1], 0.05, 0.05, iron());
        k.beam([x, y - 0.06, z1 - 0.1], [x, y - 0.95, 0], 0.05, 0.05, iron());
      }
    });
    detail(k, 2, () => {
      for (let j = 1; j < 9; j++) k.beam([x0 + (j / 9) * W, y, z1], [x0 + (j / 9) * W, y + 0.95, z1], 0.02, 0.02, iron());
    });
    if (last) continue;
    const zc = lane * 1.5 + 0.06,
      L = Math.hypot(run, g.floor),
      q = qLook([run, g.floor, 0]);
    k.solid((s0 + s1) / 2 + 0.03, foot + g.floor / 2 - 0.05, zc, lane, 0.04, L, { q, s: 'grate' });
    for (const s of [-1, 1]) k.beam([s0, foot, zc + s * lane * 0.46], [s1, y, zc + s * lane * 0.46], 0.03, 0.2, iron({ lod: s < 0 ? 1 : 0 }));
    k.beam([s0, foot + 0.9, zc + lane * 0.46], [s1, y + 0.9, zc + lane * 0.46], 0.035, 0.035, iron({ lod: 1 }));
    detail(k, 2, () => {
      for (let j = 1; j < 13; j++)
        k.box(s0 + (j / 13) * run, foot + (j / 13) * g.floor - 0.03, zc, 0.24, 0.03, lane * 0.9, { m: 'grate', c: PAL.none, col: false });
    });
  }
  const y = top + g.sill(from) - 0.16,
    x = s1 + 0.35; // ladder over the edge
  for (const s of [-0.2, 0.2]) {
    k.beam([x + s, y, 0.98], [x + s, top + 1.75, 0.98], 0.045, 0.03, iron({ lod: 1 }));
    k.beam([x + s, top + 1.75, 0.98], [x + s, top + 1.1, -0.5], 0.045, 0.03, iron({ lod: 1 }));
  }
  detail(k, 2, () => {
    for (let q = y + 0.3; q < top + 1.7; q += 0.33) k.beam([x - 0.2, q, 0.98], [x + 0.2, q, 0.98], 0.025, 0.025, iron());
  });
}

/** Dark band where the water has stood, and weed just above the surface. out: a little more than whatever covers the wall down there. */
function tide(k, w, d, r, out = 0.18) {
  k.box(0, -2, 0, w + out * 2, 2.9 + r() * 0.5, d + out * 2, { m: 'concrete', c: 0x33372f, grime: 1, col: false });
  k.box(0, -2, 0, w + out * 2 + 0.06, 2.3 + r() * 0.15, d + out * 2 + 0.06, { m: 'canvas', c: 0x3a4a30, grime: 1, col: false, lod: 1 });
}
/** Ground floor that still does business above the water: lit windows, a sign board, awnings, gooseneck lamps for the water to mirror. */
function shops(k, len, c, r, { y = 6.2, lit = 0.6, awnings = true } = {}) {
  skin(k, len, -3, y, 'shop', 'paint', c, lit, { out: 0.12 });
  const g = windowGrid('shop', len),
    stripe = r.pick([PAL.oxblood, PAL.teal, PAL.olive, PAL.navy, PAL.cream]);
  course(k, len, y - 1.35, 0.7, 0.3, { m: 'paint', c, lod: 1 });
  course(k, len, y - 0.3, 0.3, 0.45, { m: 'stone', c: PAL.pale });
  for (let i = 0; i < g.n; i++)
    if (awnings && r.chance(0.6)) k.wedge(g.x(i), y - 2.2, 0.95, g.bay - 0.4, 0.85, 1.7, { m: 'canvas', c: stripe, f: F.SOFT, lod: 1 });
  const pw = r.chance(0.7) ? 1 : 0,
    n = Math.max(1, Math.round(len / 7));
  for (let i = 0; i < n; i++) {
    // one of them carries the light for all
    const x = ((i + 0.5) / n - 0.5) * len;
    k.beam([x, y - 0.35, 0.3], [x, y - 0.1, 1.15], 0.04, 0.04, { m: 'paint', c: PAL.black, lod: 1 });
    k.cone(x, y - 0.32, 1.2, 0.24, 0.22, { m: 'paint', c: PAL.black, lod: 1 });
    k.sphere(x, y - 0.34, 1.2, 0.09, { m: 'emit', c: PAL.lampSoft, e: 11, pw });
    if (i === n >> 1) k.light(x, y - 0.5, 1.25, PAL.lampSoft, 1.5, 12, { pw, halo: 1.2 });
  }
}
/** Steps from a front door down into the water, with railings and a lamp. x = middle of the door. */
function stoop(k, x, c, r, { y = 3.2 } = {}) {
  for (let i = 0; i < 5; i++) k.box(x, -1, 0.5 + i * 0.36, 1.7, y + 1 - i * 0.55, 0.38 + (i ? 0 : 0.6), { m: 'stone', c, lod: i ? 1 : 0, wet: 0.5 });
  k.box(x, y, 0.09, 1.7, 3.0, 0.22, { m: 'stone', c, col: false, lod: 1 });
  k.box(x, y, 0.16, 1.1, 2.15, 0.14, { m: 'paint', c: r.pick(DOORS), col: false, lod: 1 });
  k.box(x, y + 2.2, 0.17, 1.1, 0.45, 0.12, { m: 'emit', c: PAL.lampWarm, e: 0.7, col: false, lod: 1 });
  for (const s of [-0.82, 0.82]) k.beam([x + s, y + 0.95, 0.5], [x + s, 1.1, 2.1], 0.04, 0.06, { m: 'rust', c: PAL.sootTint, lod: 1 });
  lamp(k, x + 0.95, y + 2.5, { i: 0.7, r: 7, pw: r.chance(0.6) ? 1 : 0, halo: 1 });
}
/** Canted bay window over `rows` storeys, its uppermost window level with row `from` of the wall. */
function oriel(k, x, g, top, from, rows, wall, c, stone, lit) {
  const y1 = top + g.line(from) + 1.25,
    y0 = y1 - 1.25 - rows * g.floor + 0.3,
    h = y1 - y0,
    face = (style, X, Z, w, d, yaw) =>
      k.box(X, y0, Z, w, h, d, { m: 'facade', a: FACADE[style], e: MAT[wall], c, b: Math.round(lit * 255), yaw, col: false });
  k.at([x, 0, 0], 0, () => {
    face('pair', 0, 0.4, 1.9, 0.86, 0);
    for (const s of [-1, 1]) face('sash', s * 1.02, 0.27, 0.98, 0.5, s * 0.83);
    k.solid(0, y0, 0.4, 2.7, h, 0.8, { f: F.NOWALLRUN });
    k.box(0, y1, 0.42, 3.0, 0.16, 1.1, { m: 'copper', c: PAL.none, wet: 0.4 });
    for (let i = 0; i < 3; i++)
      k.box(0, y0 - 0.2 * (i + 1), 0.3 - i * 0.08, 2.5 - i * 0.5, 0.21, 0.8 - i * 0.2, { m: 'stone', c: stone, col: false, lod: 1 });
    detail(k, 1, () => {
      for (let i = 1; i < rows; i++) k.box(0, y1 - 1.25 - i * g.floor - 0.05, 0.42, 2.1, 0.18, 0.95, { m: 'stone', c: stone, col: false });
    });
  });
}
/**
 * Window as tall as a house: glazing bars between stone jambs, closed by a fanlight under a stone arch, lit from the hall behind it.
 * (x, y) = middle of the spring line where the arch begins, h = height below it, w = width.
 */
function archWindow(k, x, y, w, h, stone, { style = 'loft', lit = 0.9, glow = 0.26 } = {}) {
  const R = w / 2,
    lie = [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
    t = () => ({ m: 'stone', c: stone, col: false }),
    disc = (rad, z, m) => k.cyl(x, y - 0.1, z, rad, 0.2, { q: lie, col: false, ...m });
  disc(R + 0.42, 0.06, { m: 'stone', c: stone });
  disc(R, 0.1, { m: 'emit', c: PAL.lampSoft, e: glow, pw: 1 }); // both reach below the spring line, where the window hides them
  k.at([x, 0, 0.22], 0, () => skin(k, w, y - h, y, style, 'paint', 0x3b4240, lit, { inset: 0 }));
  k.box(x, y - 0.16, 0.2, w, 0.2, 0.32, { m: 'paint', c: 0x3b4240, col: false });
  for (const s of [-1, 1]) k.box(x + s * (R + 0.21), y - h - 0.2, 0.12, 0.44, h + 0.2, 0.5, t());
  k.box(x, y - h - 0.5, 0.2, w + 1.3, 0.36, 0.7, { m: 'stone', c: stone, wet: 0.4 });
  detail(k, 1, () => {
    for (const a of [-1.05, -0.52, 0, 0.52, 1.05])
      k.box(x + Math.sin(a) * R * 0.52, y + Math.cos(a) * R * 0.52 - R * 0.48, 0.21, 0.08, R * 0.96, 0.05, {
        m: 'paint',
        c: 0x3b4240,
        roll: -a,
        col: false,
      });
    k.box(x, y + R - 0.15, 0.12, 0.55, 0.85, 0.36, t());
  });
}
/** Sign standing out from a wall like a flag, seen from both ends of the street. (x, y) = its lower inner corner. */
function bladeSign(k, name, x, y, { h = null, pw = 1, out = 0.35 } = {}) {
  const s = SIGNS[name],
    H = h ?? s.size[1],
    W = H * s.aspect;
  k.at([x, y, out + W / 2], HALF, () => {
    k.box(0, -0.1, 0, W + 0.2, H + 0.2, 0.22, { m: 'paint', c: PAL.black, f: F.NOWALLRUN });
    k.box(0, 0, 0, W, H, 0.3, { m: 'sign', a: s.id, c: 0xffffff, e: 4.5 * s.lum, pw, col: false });
    for (const q of [0.15, 0.85]) k.beam([W / 2, H * q, 0], [W / 2 + out + 0.1, H * q, 0], 0.09, 0.09, { m: 'rust', c: PAL.none });
    for (const z of [-1, 1]) k.light(0, H * 0.5, z * 1.2, s.glow[0], 0.28 * s.lum, Math.max(6, H * 1.3), { pw, shadow: z > 0 });
  });
}

// ---- walls with a past -----------------------------------------------------------------------------------------------

/** What the house next door left behind when it was torn down: papered rooms, floor lines, a chimney breast black with soot, the scar of its roof. */
function ghostHouse(k, len, y1, r) {
  const W = Math.min(len - 2.4, r.range(8, 12)),
    x0 = -len / 2 + r.range(0.8, Math.max(0.9, len - W - 0.8)),
    floor = 3.1,
    rows = 5,
    split = x0 + W * r.range(0.42, 0.6);
  for (let i = 0; i < rows; i++)
    for (const [a, b] of [
      [x0, split - 0.55],
      [split + 0.55, x0 + W],
    ]) {
      if (!r.chance(0.16))
        k.box((a + b) / 2, y1 - (i + 1) * floor + 0.1, 0.02, b - a - 0.12, floor - 0.35 - (r.chance(0.3) ? r() : 0), 0.18, {
          m: 'stucco',
          c: r.pick(PAPER),
          grime: 1,
          col: false,
        });
    }
  for (let i = 0; i <= rows; i++)
    k.box(x0 + W / 2, y1 - i * floor - 0.2, 0.03, W, 0.24, 0.2, { m: i ? 'wood' : 'concrete', c: PAL.sootTint, turn: true, col: false, lod: 1 });
  k.box(split, y1 - rows * floor, 0.06, 1.0, rows * floor + 1.6, 0.22, { m: 'brick', c: 0x5e5653, grime: 1, col: false });
  const peak = [x0 + W * 0.5, y1 + r.range(1.4, 2.6), 0.08];
  k.beam([x0 - 0.2, y1, 0.08], peak, 0.16, 0.14, { m: 'tar', c: PAL.none });
  k.beam(peak, [x0 + W + 0.2, y1, 0.08], 0.16, 0.14, { m: 'tar', c: PAL.none });
  detail(k, 1, () => {
    for (let i = 0; i < rows; i++) {
      const y = y1 - i * floor,
        s = i % 2;
      k.beam([x0 + (s ? 0.3 : 2.6), y - 0.3, 0.13], [x0 + (s ? 2.6 : 0.3), y - floor + 0.1, 0.13], 0.05, 0.2, { m: 'stucco', c: PAL.bone });
    }
  });
}
/** An opening closed with whatever brick was cheap that year. */
function bricked(k, x, y, w, h, r) {
  k.box(x, y, 0.01, w, h, 0.14, { m: 'brick', c: r.pick([PAL.sootTint, PAL.none, 0xd8c0b0]), col: false, lod: 1 });
  k.box(x, y - 0.13, 0.06, w + 0.3, 0.13, 0.24, { m: 'concrete', c: PAL.pale, col: false, lod: 1 });
  k.box(x, y + h, 0.04, w + 0.3, 0.24, 0.18, { m: 'concrete', c: PAL.pale, col: false, lod: 1 });
}
/**
 * Party wall: common brick with hardly a window, plus a story to tell. feature: 'ghost', 'sign', 'windows' or 'plain'.
 * Everything on it is drawn only, so the wall stays good for wallruns.
 */
function partyWall(
  k,
  len,
  top,
  r,
  { feature = r.pick(['ghost', 'sign', 'windows', 'windows', 'plain']), lit = 0.2, sign = null, bulb = false } = {},
) {
  const [wall, c] = r.chance(0.3) ? ['brickpaint', r.pick([PAL.pale, PAL.cream, 0xa3aaa8])] : ['brick', r.pick(COMMON)];
  skin(k, len, 1, top - 0.05, 'blank', wall, c, lit);
  k.at([0, 0, 0.08], 0, () => {
    if (feature === 'ghost') ghostHouse(k, len, top - r.range(5, 11), r);
    else if (feature === 'sign') {
      const s = SIGNS[sign ?? r.pick(['ghostUmbrella', 'ghostStorage', 'ghostTonic', 'ghostCoal', 'ghostBread'])],
        f = Math.min(1.35, (len - 1.6) / s.size[0]);
      k.box(r.range(-0.5, 0.5) * (len - s.size[0] * f - 1), top - 1.6 - s.size[1] * f - r() * 2, 0.01, s.size[0] * f, s.size[1] * f, 0.12, {
        m: 'sign',
        a: s.id,
        c: 0xffffff,
        e: 0,
        col: false,
      });
    } else if (feature === 'windows') {
      const x = r.range(-0.3, 0.3) * len;
      for (let i = 0; i < 5; i++) if (r.chance(0.8)) bricked(k, x + (r.chance(0.3) ? 2.2 : 0), top - 4 - i * 3.35, 0.95, 1.6, r);
    }
    for (let i = r.int(1, 3); i > 0; i--)
      k.box(r.range(-0.4, 0.4) * len, top - r.range(3, 22), 0.0, r.range(0.8, 2.6), r.range(0.6, 2.2), 0.13, {
        m: 'brick',
        c: r.pick([PAL.none, PAL.sootTint, PAL.warmTint]),
        col: false,
        lod: 1,
      });
    downpipe(k, len / 2 - r.range(0.5, 1.2), 0.5, top + 0.3);
    if (r.chance(0.6)) k.cable([-len / 2, top - r.range(2, 5), 0.06], [len / 2 - 0.4, top - r.range(3, 9), 0.06], 0.35, { n: 5, t: 0.03 });
    detail(k, 2, () => {
      // a gas pipe that wanders up the wall, vents with soot above them
      const x = r.range(-0.42, -0.2) * len,
        y = top - r.range(5, 9),
        p = { m: 'paint', c: r.pick([PAL.ochre, PAL.grey]), col: false };
      k.pipe([x, y - 14, 0.05], [x, y, 0.05], 0.03, { ...p });
      k.pipe([x, y, 0.05], [x + 2.6, y, 0.05], 0.03, { ...p });
      k.pipe([x + 2.6, y, 0.05], [x + 2.6, y + 3, 0.05], 0.03, { ...p });
      for (let i = 0; i < 4; i++) {
        const vx = r.range(-0.4, 0.4) * len,
          vy = top - r.range(2.5, 14);
        k.box(vx, vy, 0.04, 0.36, 0.3, 0.1, { m: 'louvre', c: PAL.grey, col: false });
        k.box(vx, vy + 0.32, 0, 0.3, 0.7, 0.02, { m: wall, c: shade(c, 0.45), grime: 1, col: false });
      }
    });
    if (bulb) lamp(k, r.range(-0.35, 0.1) * len, top - r.range(3.5, 6), { i: 0.8, pw: r.chance(0.6) ? 1 : 0, c: r.pick([PAL.sodium, PAL.lampWarm]) });
  });
}
/** Something on the sky line for roofs nobody will ever stand on: a stair hut, a tank, a few boxes and a mast. */
function skylineClutter(k, w, d, top, r) {
  const t = r.range(1.3, 1.9),
    x = w * r.range(-0.3, 0.3),
    z = -d * r.range(0.05, 0.3);
  k.box(-x * 0.9, top, z, w * 0.24, 3, d * 0.22, { m: 'brick', c: PAL.warmTint });
  k.box(w * 0.3, top, d * 0.2, 2.4, 1.5, 1.8, { m: 'galv', c: PAL.none, lod: 1 });
  k.box(-w * 0.28, top, d * 0.26, 1.2, 1.1, 1.2, { m: 'louvre', c: PAL.bone, lod: 1 });
  if (r.chance(0.7)) {
    for (const [i, j] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      k.beam([x + i * t * 0.7, top, z + 4 + j * t * 0.7], [x + i * t * 0.62, top + 3, z + 4 + j * t * 0.62], 0.15, 0.15, { m: 'rust', c: PAL.none });
    k.cyl(x, top + 3, z + 4, t, t * 1.8, { m: 'stave', c: PAL.none, col: false });
    k.cone(x, top + 3 + t * 1.8, z + 4, t * 1.12, t * 0.6, { m: 'shingle', c: PAL.none });
  }
  if (r.chance(0.4)) k.beam([-x, top + 3, z], [-x, top + r.range(7, 11), z], 0.07, 0.07, { m: 'galv', c: PAL.none });
}

// ---- presets ---------------------------------------------------------------------------------------------------------

/**
 * Red-brick walk-up: stone base, fire escape on the front, blind party walls left and right, and one of three crowns: bracketed tin cornice, corbelled brick
 * with a stepped parapet, or an attic storey with arched windows. party: which sides are blind.
 */
export const tenement = preset('tenement', { w: 17, d: 20, party: 'ew' }, (k, o, r, { mass, here }) => {
  const [wall, color, stone, tin] = r.pick(BRICKS),
    { w, d, top, hero } = o,
    style = o.style ?? (w > 13 && r.chance(0.35) ? 'pair' : 'sash'),
    crown = r.pick(['tin', 'tin', 'brick', 'attic']),
    from = crown === 'attic' ? 2 : 0;
  const b = mass({ wall, color, style, trim: stone, roof: r.pick(['tar', 'tar', 'gravel']), ...o });
  here(() => {
    const base = floorLine(style, top, r.pick([4.5, 7.5, 10.5, 13.5])),
      [low, lowC] = r.pick([
        ['stone', stone],
        ['stucco', stone],
        [wall, shade(color, 0.62)],
      ]);
    sleeve(k, w, d, -5, base, style, low, lowC, o.lit * 0.8);
    ring(k, w, d, base, 0.34, 0.3, { m: 'stone', c: stone, col: false });
    tide(k, w, d, r);
    walls(k, w, d, 's', (len) => {
      const g = windowGrid(style, len),
        t = () => ({ m: 'stone', c: stone, col: false });
      if (crown === 'brick') {
        corbels(k, len, top + 0.3, wall, color, { out: 0.34, h: 1.7 });
        if (!facing(o, 's')) stepped(k, len, top + 0.97, wall, color, stone);
      } else cornice(k, len, crown === 'tin' && r.chance(0.6) ? eaves(o, 0.99) : top - 0.04, tin, { out: r.range(0.7, 0.95), h: r.range(1.5, 2.0) });
      if (crown === 'attic') attic(k, g, len, top, r.chance(0.5) ? wall : 'stone', wall === 'brick' ? color : stone, t(), o.lit);
      if (r.chance(0.4)) piers(k, axes(g, g.n % 2 ? 1 : 2), base + 0.3, top - 2.2 + g.line(from) + 1.25, 0.62, 0.16, { m: wall, c: color });
      else for (let i = r.int(2, 4), at = from + r.int(1, 2); i > 0; i--, at += r.int(3, 4)) course(k, len, top + g.line(at) + 0.12, 0.2, 0.14, t());
      if (r.chance(0.35))
        detail(k, 1, () => {
          for (let i = from; i < 7; i++)
            for (let j = 0; j < g.n; j++)
              k.box(g.x(j), top + g.sill(i) - 1.02, 0, g.w + 0.1, 0.72, 0.14, { m: wall, c: shade(color, 0.6), col: false });
        }); // darker panels under the windows
      if (hero) {
        surrounds(k, g, top, 4, stone, r, from);
        if (r.chance(0.5)) quoins(k, len, top - 15, top - 2.2 + g.line(from) + 1.25, stone);
        const W = g.floor * 0.98 + 1.5,
          x0 = r.range(-0.5, 0.5) * (len - W - 1.2) - W / 2,
          at = from + r.int(0, 2);
        fireEscape(k, g, x0, top, 6, from);
        lamp(k, x0 + 0.35, top + g.sill(at) + 2.1, { i: 0.8, r: 9, c: r.pick([PAL.lampWarm, PAL.sodium]), pw: r.chance(0.6) ? 1 : 0 });
        for (let i = 0; i < 9; i++) windowUnit(k, g.x(r.int(0, g.n - 1)) + (g.w > 1.5 ? 0.5 : 0), top + g.sill(from + r.int(1, 8)), r, [wall, color]);
      }
      stoop(k, g.x(r.int(0, g.n - 1)), stone, r);
    });
    for (const s of o.party)
      walls(k, w, d, s, (len) => partyWall(k, len, top, r, hero ? { lit: o.lit * 0.8, bulb: r.chance(0.6) } : { feature: 'plain' }));
    walls(k, w, d, 'n', (len) => {
      downpipe(k, len * 0.5 - 0.6, 0, top, { n: 2 });
      course(k, len, top - 0.3, 0.32, 0.12, { m: wall, c: color, col: false, lod: 1 });
    });
    if (!hero) skylineClutter(k, w, d, top, r);
  });
  return b;
});

/** Row of narrow houses under one flat roof: brownstone, painted and brick fronts, bay windows, party walls to hurdle every few strides. n = how many. */
export const brownstones = preset('brownstones', { w: 31, d: 15, top: 40 }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    n = o.n ?? Math.max(2, Math.round(w / 6.2)),
    b = mass({ wall: 'brick', color: r.pick(COMMON), style: 'sash', trim: PAL.bone, ...o });
  here(() => {
    tide(k, w, d, r, 0.34);
    const share = Array.from({ length: n }, () => r.range(0.88, 1.12)),
      unit = w / share.reduce((a, v) => a + v, 0);
    let x = -w / 2,
      last = -1,
      look;
    for (let i = 0; i < n; i++) {
      const wide = share[i] * unit;
      x += wide;
      do look = r.int(0, HOUSES.length - 1);
      while (look === last);
      last = look;
      k.at([x - wide / 2, 0, d / 2], 0, () => townhouse(k, wide, HOUSES[look], o, r));
      if (i === n - 1) break;
      k.box(x, top, 0, 0.3, 0.52, d - 0.7, { m: 'brick', c: PAL.warmTint, grime: 0.8 });
      k.box(x, top + 0.52, 0, 0.42, 0.07, d - 0.7, { m: 'stone', c: PAL.pale, col: false, lod: 1 });
      const z = d * r.range(-0.34, -0.12),
        h = r.range(1.9, 2.8);
      k.box(x, top, z, 0.75, h, 1.7, { m: 'brick', c: PAL.none, grime: 0.9 });
      k.box(x, top + h, z, 0.95, 0.12, 1.9, { m: 'stone', c: PAL.sootTint, col: false });
      detail(k, 1, () => {
        for (let j = -1; j < 2; j++) k.cyl(x, top + h + 0.1, z + j * 0.5, 0.13, 0.42, { m: 'stucco', c: PAL.terracotta, col: false });
      });
    }
    walls(k, w, d, 'ew', (len) => partyWall(k, len, top, r, hero ? { lit: o.lit } : { feature: 'plain' }));
  });
  return b;
});

/** One front of a row, `w` wide, standing in the wall's frame. */
function townhouse(k, w, [wall, c, stone, tin], o, r) {
  const y1 = eaves(o, r.pick([0.95, 1.1, 1.4])),
    g = windowGrid('sash', w - 0.04),
    out = r.range(0.1, 0.2),
    bay = r.chance(0.5),
    base = floorLine('sash', y1, 7.4);
  skin(k, w, base, y1, 'sash', wall, c, o.lit, { out, inset: 0.04 });
  skin(k, w, -3, base, 'sash', 'stone', stone, o.lit, { out: 0.26, inset: 0.04 });
  course(k, w - 0.8, base - 0.12, 0.26, 0.38, { m: 'stone', c: stone });
  cornice(k, w - 0.9, y1 + 0.14, tin, { out: 0.42, h: r.range(1, 1.3), step: 0.9 });
  k.at([0, 0, out], 0, () => {
    if (o.hero && !bay) surrounds(k, g, y1, 4, stone, r);
    if (bay) oriel(k, 0, g, y1, 1, r.int(3, 6), wall, c, stone, o.lit);
    if (o.hero) for (let i = 0; i < 2; i++) windowUnit(k, g.x(r.int(0, 1) * (g.n - 1)), y1 + g.sill(r.int(1, 7)), r, [wall, c]);
    if (!facing(o, 's') && r.chance(0.3)) {
      // slate mansard with a dormer
      k.wedge(0, o.top + 0.5, -0.95, w - 0.1, 2.7, 1.5, { m: 'shingle', c: 0x8d949c, yaw: 0 });
      k.box(0, o.top + 1.1, -0.75, 1.5, 1.65, 1.3, { m: 'paint', c: tin });
      gable(k, 0, o.top + 2.75, -0.72, 1.8, 0.45, 1.45, { m: 'paint', c: tin });
      k.box(0, o.top + 1.4, -0.1, 0.86, 1.1, 0.06, { m: 'emit', c: PAL.lampWarm, e: r.chance(0.5) ? 0.5 : 0.02, col: false });
      k.box(0, o.top + 1.93, -0.06, 0.9, 0.05, 0.05, { m: 'paint', c: PAL.white, col: false, lod: 1 });
      k.box(0, o.top + 1.4, -0.06, 0.05, 1.1, 0.05, { m: 'paint', c: PAL.white, col: false, lod: 1 });
    }
  });
  if (r.chance(0.55)) k.at([0, 0, 0.26], 0, () => stoop(k, -w * 0.28, stone, r));
}

/** Brick warehouse: piers, arched or steel windows, iron tie plates, a loading bay with a hoist beam that the tether can hook. */
export const warehouse = preset('warehouse', { w: 27, d: 24, top: 42, lit: 0.13, hoist: true }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    [wall, color, stone] = r.pick(BRICKS),
    style = o.style ?? r.pick(['arch', 'loft', 'arch']),
    b = mass({ wall, color, style, trim: stone, roof: r.pick(['gravel', 'tar']), ...o });
  here(() => {
    const band = floorLine(style, top, 7.6);
    tide(k, w, d, r);
    ring(k, w, d, band, 0.36, 0.2, { m: 'stone', c: stone, col: false });
    walls(k, w, d, 'sn', (len, side) => {
      const g = windowGrid(style, len);
      piers(k, axes(g, style === 'arch' ? 2 : 1), -1, top - 1.1, 0.78, 0.24, { m: wall, c: color });
      corbels(k, len, top + 0.3, wall, color);
      if (side === 'n') return;
      const bay = r.int(1, g.n - 2),
        x = g.x(bay),
        iron = r.pick([0x3d4a42, 0x4d3b32, 0x3b4248]);
      for (let i = 0; i < (hero ? 6 : 3); i++) {
        // doors one above the other, each with a sill to step on
        const y = top + g.line(i + 1);
        k.box(x, y + 0.04, 0.0, g.w + 0.14, top + g.head(i) - y + 0.06, 0.2, {
          m: r.chance(0.3) ? 'ply' : 'paint',
          c: iron,
          grime: 1,
          col: false,
          lod: 1,
        });
        k.box(x, y - 0.14, 0.34, g.w + 0.5, 0.16, 0.86, { m: 'stone', c: stone, wet: 0.4 });
      }
      if (o.hoist) {
        const y = top + 1.7;
        k.beam([x, y, -1.5], [x, y, 2.1], 0.2, 0.3, { m: 'rust', c: PAL.none, col: true });
        for (const s of [-1, 1]) k.beam([x + s * 0.8, top, -1.2], [x, y, -1.2], 0.12, 0.12, { m: 'rust', c: PAL.none });
        k.cyl(x, y - 0.55, 1.8, 0.2, 0.12, { m: 'rust', c: PAL.none, q: [0, 0, Math.SQRT1_2, Math.SQRT1_2], col: false, lod: 1 });
        k.beam([x, y - 0.5, 1.8], [x, y - 7, 1.8], 0.03, 0.03, { m: 'rubber', c: PAL.none, lod: 1 });
        k.ring(x, y - 7.2, 1.8, 0.16, { m: 'rust', c: PAL.none, lod: 1 });
        k.anchor(x, y - 0.3, 2.0);
      }
      k.box(-x * 0.3, 4.7, 1.3, len * 0.62, 0.18, 2.7, { m: 'corrugated', c: PAL.none, wet: 0.5, turn: true });
      detail(k, 1, () => {
        for (let i = -1; i < 2; i++)
          k.beam([-x * 0.3 + i * len * 0.27, 4.8, 2.5], [-x * 0.3 + i * len * 0.27, 7.3, 0.1], 0.05, 0.05, { m: 'rust', c: PAL.none });
        for (const s of [-1, 1]) k.box(-x * 0.3 + s * len * 0.15, 0.8, 0.06, 3.2, 3.5, 0.22, { m: 'corrugated', c: 0x8d9a94, col: false });
      });
      lamp(k, -x * 0.3, 4.4, { i: 1.1, r: 10, c: PAL.lampSoft });
      if (hero) lamp(k, x + g.w / 2 + 0.6, top - 2.4, { i: 1.1, c: PAL.sodium, pw: 1 });
      if (hero && style === 'arch')
        detail(k, 1, () => {
          for (let i = 0; i < 9; i++) {
            const c = r.int(0, g.n - 1),
              q = r.int(0, 6);
            if (c === bay) continue;
            for (const s of r.pick([[-1, 1], [-1], [1]]))
              k.box(g.x(c) + s * g.w * 0.25, top + g.sill(q), 0.02, g.w * 0.49, g.h, 0.1, { m: 'paint', c: iron, grime: 1, col: false });
          }
        });
    });
    walls(k, w, d, 'ew', (len, side) => {
      const g = windowGrid(style, len);
      course(k, len, top - 0.4, 0.5, 0.1, { m: wall, c: color, col: false, lod: 1 });
      downpipe(k, -len / 2 + 0.7, 0, top);
      if (hero && side === 'e') partyWall(k, len, top, r, { feature: 'sign', lit: 0.1, bulb: true });
      else
        detail(k, 1, () => {
          for (let i = 1; i < 5; i++)
            for (const x of axes(g).slice(1, -1))
              for (const a of [0.785, -0.785])
                k.box(x, top + g.line(i) - 0.1, 0.03, 0.62, 0.14, 0.08, { m: 'rust', c: PAL.none, roll: a, col: false });
        });
    });
    if (!hero) skylineClutter(k, w, d, top, r);
  });
  return b;
});

/** Loft building with a painted cast-iron front: slim columns, a small cornice at every floor, tall workshop windows. */
export const castIron = preset('castIron', { w: 19, d: 24, top: 40, lit: 0.18, party: 'ew' }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    c = r.pick([0xe0dac8, 0xccd0cb, 0xa9b8a8, 0xcbb993, 0x9fb0b4]),
    y1 = eaves(o, 0.95),
    b = mass({ wall: 'brick', color: r.pick(COMMON), style: 'sash', trim: PAL.bone, ...o });
  here(() => {
    tide(k, w, d, r);
    walls(k, w, d, 's', (len) => {
      const foot = floorLine('office', y1, 6.6),
        g = windowGrid('office', len - 0.06),
        rows = g.rows(y1 - foot),
        xs = axes(g),
        p = (f = 1) => ({ m: 'paint', c: shade(c, f) }),
        wide = g.n % 2 === 0 && r.chance(0.5),
        arches = r.chance(0.4);
      skin(k, len, foot, y1, 'office', 'paint', shade(c, r.pick([1, 0.8, 0.62])), o.lit, { out: 0.12, inset: 0.06 });
      k.at([0, 0, 0.12], 0, () => {
        const y2 = arches ? y1 + g.line(2) : y1 - 1.9; // the columns stop below the arched storey
        piers(k, wide ? axes(g, 2) : xs, foot, y2, wide ? 0.42 : 0.26, wide ? 0.28 : 0.2, p());
        piers(k, [xs[0] + 0.12, xs.at(-1) - 0.12], foot, y1 - 1.9, 0.6, 0.26, p());
        if (arches) attic(k, g, len - 1, y1, 'paint', c, p(0.85), o.lit);
        for (let i = 1; i <= rows; i++) if (!arches || i > 2) course(k, len, y1 + g.line(i) + 0.05, 0.3, 0.3, { ...p(), lod: i > 7 ? 1 : 0 });
        cornice(k, len, y1 + 0.1, c, { out: 0.95, h: arches ? 1.7 : 2.2, step: g.bay });
        if (!facing(o, 's') && r.chance(0.5)) {
          gable(k, 0, y1 + 0.1, 0.2, 4.6, 1.3, 0.5, p());
          k.box(0, y1 - 1.6, 0.16, 2.8, 0.9, 0.14, { m: 'paint', c: 0x6f6a5c, col: false, lod: 1 });
        }
        detail(k, 2, () => {
          for (let i = arches ? 2 : 0; i < 5; i++)
            for (const x of wide ? axes(g, 2) : xs)
              for (const y of [g.head(i) + 0.05, g.line(i + 1) + 0.36]) k.box(x, y1 + y, 0.13, 0.38, 0.2, 0.36, { ...p(), col: false });
        });
        if (hero) fireEscape(k, g, -g.floor * 0.49 - 0.75 + r.range(-0.25, 0.25) * len, y1, 6, arches ? 2 : 0);
      });
      shops(k, len, r.pick([PAL.dark, PAL.navy, 0x4a3b30]), r, { y: foot });
    });
    for (const s of o.party) walls(k, w, d, s, (len) => partyWall(k, len, top, r, hero ? { lit: 0.12, bulb: r.chance(0.5) } : { feature: 'plain' }));
    walls(k, w, d, 'n', (len) => downpipe(k, len / 2 - 0.5, 0, top, { n: 2 }));
    if (!hero) skylineClutter(k, w, d, top, r);
  });
  return b;
});

/**
 * Limestone tower of the thirties: piers running past every setback, dark spandrels between them, floodlit terraces, a stepped crown with a mast.
 * steps: [[roof height, how far its walls stand back from w x d], ...], highest first. Made up from tiers, inset and drop when not given.
 */
export const decoTower = preset(
  'decoTower',
  { w: 30, d: 28, top: 84, lit: 0.15, tiers: 3, inset: 3.6, drop: 12, crown: true, clock: false },
  (k, o, r, { mass, here }) => {
    const { w, d, top, hero } = o,
      stone = o.color ?? r.pick([0xfff6e6, 0xf2e6d2, 0xece8e0]),
      dark = shade(stone, 0.5);
    const steps = o.steps ?? [];
    for (let i = 0, y = top; !o.steps && i < o.tiers; i++) {
      steps.push([y, o.inset * (o.tiers - 1 - i)]);
      y = floorLine('sash', y, y - o.drop * (1 + 0.4 * i));
    }
    const main = steps.map(([y, s], i) =>
      mass({
        wall: 'stone',
        style: 'sash',
        roof: 'paver',
        wet: 0.7,
        trim: stone,
        parapetColor: stone,
        ...(i ? {} : o),
        color: dark,
        w: w - s * 2,
        d: d - s * 2,
        top: y,
        base: steps[i + 1] ? steps[i + 1][0] - 0.5 : -6,
      }),
    )[0];
    const cw = main.w * 0.42,
      cd = main.d * 0.42;
    if (o.crown)
      mass({
        wall: 'stone',
        style: 'slot',
        color: stone,
        trim: stone,
        roof: 'paver',
        lit: 0.7,
        parapet: 0.5,
        w: cw,
        d: cd,
        top: top + 5.4,
        base: top - 0.4,
      });
    here(() => {
      const t = () => ({ m: 'stone', c: stone });
      tide(k, w, d, r);
      steps.forEach(([y, s], i) =>
        walls(k, w - s * 2, d - s * 2, 'snew', (len) => {
          const g = windowGrid('sash', len),
            foot = steps[i + 1]?.[0],
            xs = axes(g),
            tall = xs.filter((_, j) => Math.min(j, g.n - j) % 2 === 0).slice(1, -1),
            low = xs.filter((x) => !tall.includes(x)).slice(1, -1);
          piers(k, tall, foot ?? -1, y + 1.7, 0.95, 0.3, t());
          detail(k, 1, () => piers(k, low, foot ?? 10, y + 0.97, 0.55, 0.14, t()));
          piers(k, [-len / 2 + 0.6, len / 2 - 0.6], foot ?? -1, y + 1.35, 1.35, 0.2, t());
          course(k, len, y - 1.15, 0.4, 0.12, { ...t(), col: false });
          if (foot === undefined) course(k, len, 10, 0.7, 0.42, t());
          detail(k, 1, () => {
            for (let j = 0; j < g.n; j++) k.box(g.x(j), y - 0.5, 0.03, 0.5, 0.5, 0.16, { ...t(), roll: HALF / 2, col: false });
          });
          if (hero && foot !== undefined && tall.length) for (const x of new Set([tall[0], tall.at(-1)])) uplight(k, x, foot + 0.05, { i: 2, r: 14 }); // in front of the piers they light
        }),
      );
      if (!o.crown) return;
      k.box(0, top + 5.4, 0, cw * 0.5, 2.2, cd * 0.5, t());
      k.box(0, top + 7.6, 0, cw * 0.26, 1.2, cd * 0.26, t());
      walls(k, cw, cd, 'snew', (len) => {
        piers(k, [-len / 2 + 0.35, len / 2 - 0.35], top, top + 6.6, 0.8, 0.22, t());
        course(k, len, top + 4.9, 0.4, 0.2, { ...t(), col: false });
        if (o.clock) clock(k, 0, top + 2.9, Math.min(1.7, len * 0.3));
      });
      k.pipe([0, top + 8.7, 0], [0, top + 18, 0], 0.09, { m: 'galv', c: PAL.none, col: false });
      k.pipe([0, top + 8.7, 0], [0, top + 12, 0], 0.2, { m: 'galv', c: PAL.none, f: F.NOWALLRUN });
      beacon(k, 0, top + 18.1, 0);
    });
    return main;
  },
);

/** Hotel of the twenties: arched stone floors below and above plain brick, a heavy cornice, a canopy over the water and its name in lights on the roof. */
export const hotel = preset('hotel', { w: 23, d: 19, top: 60, lit: 0.3, sign: 'roofHalcyon', blade: 'nHotel' }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    [wall, color, stone] = r.pick(BRICKS.slice(0, 5)),
    b = mass({ wall, color, style: 'hotel', trim: stone, ...o });
  here(() => {
    const t = () => ({ m: 'stone', c: stone });
    const low = floorLine('hotel', top, 11.3),
      high = top + windowGrid('hotel', w).line(2);
    sleeve(k, w, d, -5, low, 'arch', 'stone', stone, 0.4);
    ring(k, w, d, low, 0.5, 0.42, t());
    tide(k, w, d, r);
    sleeve(k, w, d, high, top - 0.05, 'arch', 'stone', stone, o.lit, 0.08);
    ring(k, w, d, high - 0.1, 0.36, 0.3, { ...t(), col: false });
    ring(k, w, d, top - 0.42, 0.36, 0.95, { ...t(), wet: 0.4 });
    ring(k, w, d, top - 0.7, 0.3, 0.6, { ...t(), col: false });
    walls(k, w, d, 'snew', (len, side) => {
      const g = windowGrid('hotel', len),
        n = Math.round(len / 1.1);
      detail(k, 1, () => {
        for (let i = 0; i <= n; i++) k.box((i / n - 0.5) * (len + 0.3), top - 1.1, 0.24, 0.3, 0.42, 0.62, { ...t(), col: false });
      });
      if (hero) quoins(k, len, top - 21, high - 0.2, stone);
      for (let i = 3; i < 12; i += 4) course(k, len, top + g.line(i) + 0.1, 0.24, 0.12, { ...t(), lod: 1 });
      if (hero && side === 'n') {
        fireEscape(k, windowGrid('hotel', len), -2.2, top, 7);
        downpipe(k, len / 2 - 0.7, 0, top);
      }
      if (hero && side !== 's') for (let i = 0; i < 4; i++) windowUnit(k, g.x(r.int(0, g.n - 1)) - 0.3, top + g.sill(r.int(3, 8)), r);
    });
    walls(k, w, d, 's', (len) => {
      k.box(0, 4.8, 1.7, 8, 0.55, 3.4, { m: 'paint', c: 0x3a3f3c, wet: 0.5 });
      k.box(0, 4.77, 1.7, 7.4, 0.03, 2.9, { m: 'emit', c: PAL.lampWarm, e: 1.7, pw: 1, col: false });
      k.box(0, 4.9, 3.42, 7.9, 0.3, 0.05, { m: 'copper', c: 0xffe0b0, col: false, lod: 1 });
      for (const s of [-1, 1]) k.beam([s * 3.4, 5.3, 3.1], [s * 3.4, 9, 0.1], 0.06, 0.06, { m: 'rust', c: PAL.none, lod: 1 });
      k.light(0, 4.4, 1.9, PAL.lampWarm, 2.4, 14, { pw: 1, halo: 0 });
      for (const s of [-1, 0, 1]) flagpole(k, s * 2.7, 9.6, 0.1, 4, { lean: 0.75, flag: [PAL.oxblood, PAL.cream, PAL.navy][s + 1] });
      if (o.blade) bladeSign(k, o.blade, -len / 2 + 1.1, top - 24, { h: 9 });
      if (o.sign) roofSign(k, o.sign, len - 1, top, -1.2);
    });
  });
  return b;
});

/** Letters on a steel frame, standing on a roof. In a wall's frame: `len` metres wide, z = distance behind the edge. High enough to slide under. */
function roofSign(k, name, len, top, z, { pw = 1, lift = 1.5 } = {}) {
  const s = SIGNS[name],
    W = Math.min(len, s.size[0]),
    H = W / s.aspect,
    y = top + lift,
    n = Math.max(3, Math.round(W / 2.8)),
    iron = () => ({ m: 'rust', c: PAL.none });
  k.box(0, y, z, W, H, 0.24, { m: 'sign', a: s.id, c: 0xffffff, e: 5 * s.lum, pw, col: false });
  k.solid(0, y, z, W, H, 0.24, { f: F.NOWALLRUN, s: 'metal' });
  for (let i = 0; i <= n; i++) {
    const x = (i / n - 0.5) * (W - 0.4);
    k.beam([x, top, z - 0.3], [x, y + H, z - 0.3], 0.1, 0.1, { ...iron(), col: true, f: F.NOWALLRUN });
    k.beam([x, top, z - 2.1], [x, y + H * 0.7, z - 0.3], 0.08, 0.08, { ...iron(), lod: 1 });
  }
  for (const q of [0.04, 0.96]) k.beam([-W / 2, y + H * q, z - 0.22], [W / 2, y + H * q, z - 0.22], 0.08, 0.08, iron());
  for (const x of W > 12 ? [-0.3, 0, 0.3] : [0]) k.light(x * W, y + H * 0.4, z + 1.3, s.glow[0], 0.7 * s.lum, 12, { pw });
  k.light(0, y, z - 1.6, s.glow[0], 0.4 * s.lum, 10, { pw });
}

/** Post-war flats in white glazed brick: low wide windows, balconies in staggered pairs that can be climbed from one to the next, a lit glass-block stairwell, a set-back penthouse. */
export const flats = preset('flats', { w: 33, d: 14, top: 54, lit: 0.24, penthouse: true }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    c = r.pick([0xe9e8e2, 0xdcd8cc, 0xd2d8d8]),
    rail = r.pick([0x8aa0a0, 0xb9a98a, 0x9a8f86, 0x7f8f7c]),
    b = mass({ wall: 'brickpaint', color: c, style: 'flat', roof: 'membrane', trim: PAL.pale, ...o });
  const pw = w * 0.52,
    pd = d * 0.5,
    px = -w * 0.16,
    pz = -d * 0.2;
  if (o.penthouse)
    mass({
      at: [px, pz],
      w: pw,
      d: pd,
      top: top + 3.3,
      base: top - 0.3,
      wall: 'stucco',
      color: c,
      style: 'punch',
      roof: 'membrane',
      parapet: 0,
      lit: 0.6,
    });
  here(() => {
    tide(k, w, d, r);
    if (o.penthouse) k.at([px, 0, pz], 0, () => ring(k, pw, pd, top + 3.05, 0.2, 0.7, { m: 'concrete', c: PAL.white, wet: 0.4 }));
    walls(k, w, d, 'sn', (len, side) => {
      const g = windowGrid('flat', len),
        rows = hero ? 11 : 5,
        white = () => ({ m: 'concrete', c: PAL.white });
      for (let j = 0; j * 4 + 2 < g.n; j++)
        for (let i = 0; i < rows; i++) {
          // pairs of columns, one storey apart: each balcony is a pull-up from its neighbour
          const q = (i + j) % 2,
            x = g.x(j * 4 + 1 + q),
            y = top + g.line(i + 1),
            W = g.bay,
            in_ = q ? -1 : 1;
          k.box(x, y - 0.12, 0.72, W, 0.16, 1.5, { ...white(), wet: 0.5 });
          k.box(x, y + 0.04, 1.43, W, 0.95, 0.07, { m: 'paint', c: rail, grime: 0.7, f: F.NOWALLRUN });
          k.box(x - (in_ * W) / 2, y + 0.04, 0.72, 0.07, i ? 0.95 : 2.8, 1.42, { m: 'paint', c: rail, f: F.NOWALLRUN | (i ? 0 : F.NOGRAB), lod: 1 }); // the side towards the neighbour only has a rail
          detail(k, 1, () => {
            for (const h of [0.5, 0.95])
              k.beam([x + (in_ * W) / 2, y + h, 0], [x + (in_ * W) / 2, y + h, 1.4], 0.04, 0.04, { m: 'galv', c: PAL.none });
            k.beam([x - W / 2, y + 1.02, 1.43], [x + W / 2, y + 1.02, 1.43], 0.06, 0.05, { m: 'galv', c: PAL.none });
          });
          if (i === 0) {
            k.box(x - in_ * (W / 2 - 0.62), y + 0.04, 0.32, 1.1, 1.1, 0.64, { m: 'louvre', c: PAL.bone, grime: 0.8 });
            k.solid(x - in_ * (W / 2 + 0.2), y, 0.72, 0.4, 2.8, 1.42, { f: F.NOWALLRUN | F.NOGRAB, s: 'metal' });
            continue;
          } // the last step up to the roof edge; the tall wind screen (thick, or vaults would pass through it) keeps runners from going over the end
          if (r.chance(0.3)) k.bush(x + r.range(-0.9, 0.9), y + 0.42, 1.1, r.range(0.25, 0.42), { lod: 2, c: PAL.leafDark });
          else if (r.chance(0.3)) k.box(x - in_ * 0.9, y + 0.04, 0.4, 0.6, 0.8, 0.5, { m: 'louvre', c: PAL.bone, col: false, lod: 2 });
        }
      detail(k, 1, () => {
        for (let i = 0; i < 9; i++) course(k, len, top + g.line(i) - 0.05, 0.1, 0.05, { m: 'concrete', c: PAL.white, col: false });
      });
      if (hero)
        detail(k, 2, () => {
          for (let i = 0; i < 8; i++)
            for (let j = 0; j < g.n; j++)
              if (r.chance(0.7)) k.box(g.x(j) + 0.5, top + g.sill(i) - 0.52, 0.0, 0.66, 0.4, 0.14, { m: 'louvre', c: PAL.bone, col: false });
        });
      if (side === 's') {
        shops(k, len, r.pick([0x59605f, 0x6a5a4c]), r, { y: floorLine('flat', top, 6.4), awnings: false });
        k.box(len * 0.2, 4.6, 1.5, 6, 0.22, 3, { m: 'concrete', c: PAL.white, wet: 0.6 });
        lamp(k, len * 0.2, 4.5, { c: PAL.tube, i: 1, r: 9, pw: 1 });
      }
    });
    walls(k, w, d, 'ew', (len, side) => {
      k.box(side === 'e' ? 0.8 : -0.8, 9, -0.1, 2.4, top - 11, 0.4, { m: 'facade', a: FACADE.block, e: MAT.stucco, c: PAL.pale, b: 215, col: false });
      downpipe(k, len / 2 - 0.8, 0, top, { m: 'galv' });
    });
    if (!hero) skylineClutter(k, w, d, top, r);
  });
  return b;
});

/** Glass office tower: thin fins, a dark plant floor two thirds up, a bright lobby above the water, a plant room and a line of light at the top. */
export const glassTower = preset('glassTower', { w: 27, d: 26, top: 86, lit: 0.3, plant: true }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    tint = r.pick([0x5f6a72, 0x6d6658, 0x4e5a5a]),
    b = mass({
      wall: 'concrete',
      color: tint,
      style: 'curtain',
      roof: 'membrane',
      wet: 0.8,
      parapetWall: 'galv',
      parapetColor: PAL.darkTint,
      coping: 'galv',
      trim: PAL.none,
      ...o,
    }),
    pw = w * 0.5,
    pd = d * 0.42;
  if (o.plant)
    mass({ at: [0, -d * 0.14], w: pw, d: pd, top: top + 4.6, base: top - 0.3, wall: 'galv', style: 'blank', roof: 'membrane', parapet: 0, lit: 0 });
  here(() => {
    tide(k, w, d, r);
    const g = windowGrid('curtain', w),
      band = top + g.line(6);
    if (o.plant)
      k.at([0, 0, -d * 0.14], 0, () => {
        ring(k, pw, pd, top + 0.4, 3.7, 0.06, { m: 'louvre', c: 0xa9aeb0, col: false });
        ring(k, pw, pd, top + 4.3, 0.34, 0.12, { m: 'galv', c: PAL.none, col: false });
      });
    ring(k, w, d, band, g.floor, 0.1, { m: 'louvre', c: shade(tint, 0.9), col: false });
    ring(k, w, d, band - 0.12, 0.16, 0.24, { m: 'galv', c: PAL.none, col: false });
    ring(k, w, d, band + g.floor, 0.16, 0.24, { m: 'galv', c: PAL.none, col: false });
    ring(k, w, d, top - 0.62, 0.07, 0.05, { m: 'emit', c: PAL.lampSoft, e: 0.55, pw: 1, col: false });
    const lobby = floorLine('curtain', top, 8.4);
    sleeve(k, w, d, -4, lobby, 'shop', 'paint', 0x24282b, 0.95, 0.14);
    ring(k, w, d, lobby, 0.5, 0.5, { m: 'galv', c: PAL.none });
    k.light(0, 3.5, d / 2 + 2.5, PAL.lampNeutral, 2.6, 16, { shadow: false });
    k.light(w / 2 + 2.5, 3.5, 0, PAL.lampNeutral, 1.6, 14, { shadow: false, pw: 1 });
    walls(k, w, d, 'snew', (len) => {
      const f = windowGrid('curtain', len),
        xs = axes(f, 2),
        steel = () => ({ m: 'galv', c: 0xd8dde0 });
      piers(
        k,
        xs.filter((_, i) => i % 2 === 0),
        9,
        top + 0.9,
        0.1,
        0.24,
        steel(),
      );
      detail(k, 1, () =>
        piers(
          k,
          xs.filter((_, i) => i % 2),
          9,
          top + 0.9,
          0.08,
          0.2,
          steel(),
        ),
      );
      piers(k, [-len / 2 + 0.1, len / 2 - 0.1], 9, top + 0.9, 0.34, 0.12, steel());
    });
    if (!hero) return;
    k.at([w * 0.28, top, d / 2 - 2.6], 0, () => {
      // window-cleaning crane on its rail
      k.box(0, 0, 0, 2.2, 1.5, 1.6, { m: 'paint', c: PAL.yellow, grime: 0.8 });
      k.pipe([0, 1.5, 0], [0, 3.1, 0], 0.22, { m: 'paint', c: PAL.yellow });
      k.beam([0, 3.0, -1.6], [0, 3.3, 4.2], 0.28, 0.34, { m: 'paint', c: PAL.yellow, col: true });
      for (const s of [-1, 1]) {
        k.beam([s * 0.1, 3.2, 4.1], [s * 1.2, -7.4, 3.5], 0.02, 0.02, { m: 'rubber', c: PAL.none, lod: 1 });
        k.beam([s * 1.6, 0.05, -0.5], [s * 9, 0.05, -0.5], 0.1, 0.1, { m: 'rust', c: PAL.none, lod: 1 });
      }
      k.box(0, -8.6, 3.5, 3.4, 0.1, 0.8, { m: 'galv', c: PAL.none });
      for (const z of [3.12, 3.88]) k.box(0, -8.5, z, 3.4, 1.0, 0.05, { m: 'galv', c: PAL.none, f: F.NOWALLRUN });
    });
  });
  return b;
});

/** Concrete slab of flats on legs over the water, with deep balconies and a slim lift tower joined to it by bridges every third floor. */
export const brutalist = preset('brutalist', { w: 35, d: 14, top: 66, lit: 0.22, flip: false }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    side = o.flip ? -1 : 1,
    tw = 5,
    gap = 3.4,
    W = w - tw - gap,
    sx = (-side * (w - W)) / 2,
    tx = (side * (w - tw)) / 2,
    c = o.color ?? r.pick([0xc9c6bd, 0xb9b9b4, 0xc4bcae]),
    foot = floorLine('balcony', top, 8),
    t = () => ({ m: 'concrete', c });
  const b = mass({ wall: 'concrete', style: 'balcony', roof: 'gravel', trim: c, coping: 'concrete', ...o, color: c, at: [sx, 0], w: W, base: foot });
  mass({
    at: [tx, 0],
    w: tw,
    d: 6,
    top: top + 5.6,
    wall: 'concrete',
    color: c,
    style: 'slot',
    coping: 'concrete',
    trim: c,
    roof: 'gravel',
    lit: 0.8,
  });
  here(() => {
    k.at([sx, 0, 0], 0, () => {
      const g = windowGrid('balcony', W);
      walls(k, W, d, 'sn', (len) => {
        for (const x of axes(g)) k.box(x, foot, 0.3, 0.3, top - foot + 0.4, 0.75, { ...t(), grime: 0.9, f: F.NOWALLRUN });
        course(k, len, top - 0.85, 0.9, 0.62, { ...t(), wet: 0.5 });
        detail(k, 1, () => {
          for (const x of axes(g, 2)) k.box(x + g.bay / 2, top + 0.1, 0.75, 0.3, 0.16, 0.9, { ...t(), col: false });
        }); // rain spouts
      });
      for (let i = 0; i < 4; i++)
        for (const s of [-1, 1]) k.box((i / 3 - 0.5) * (W - 3), -6, s * (d / 2 - 1.8), 1.1, foot + 6, 2.2, { ...t(), grime: 0.9 });
      k.box(0, foot - 0.4, 0, W + 0.5, 0.7, d + 0.5, t());
      k.box(0, -5, 0, W * 0.5, foot + 5, 4, { m: 'facade', a: FACADE.shop, e: MAT.concrete, c, b: 230 });
      k.light(-W * 0.2, foot - 1.8, d * 0.3, PAL.tube, 1.7, 13);
      k.light(W * 0.25, foot - 1.8, -d * 0.2, PAL.tube, 1.5, 13, { pw: 1 });
      for (const s of [-0.2, 0.25])
        k.box(s * W, foot - 0.5, s < 0 ? d * 0.3 : -d * 0.2, 1.3, 0.08, 0.16, { m: 'emit', c: PAL.tube, e: 5, pw: s < 0 ? 0 : 1, col: false });
      for (let i = 0; i < 6; i++) {
        const y = top + g.line(1 + i * 3);
        k.box((side * (W + gap)) / 2, y - 0.3, 0, gap + 0.3, 2.7, 2.2, { m: 'facade', a: FACADE.curtain, e: MAT.concrete, c, b: 200 });
        k.box((side * (W + gap)) / 2, y + 2.4, 0, gap + 0.3, 0.3, 2.6, { ...t(), wet: 0.6 });
      }
      walls(k, W, d, side > 0 ? 'w' : 'e', (len) => {
        downpipe(k, len / 2 - 0.9, foot, top, { m: 'concrete', c });
        if (hero) lamp(k, 0, top - 4, { c: PAL.sodium, pw: 1 });
      });
    });
    k.at([tx, 0, 0], 0, () => {
      tide(k, tw, 6, r);
      ring(k, tw, 6, top + 4.5, 0.9, 0.35, { ...t(), wet: 0.4 });
    });
    beacon(k, tx, top + 7.6, 0);
    k.beam([tx, top + 5.6, 0], [tx, top + 7.5, 0], 0.08, 0.08, { m: 'galv', c: PAL.none });
  });
  return b;
});

/**
 * Hong Kong tower block: faded mosaic, window cages, air conditioners, drying washing, pipes in the clefts between its wings, signs standing out over the
 * street and tin huts on the roof. huts: how many (each one is a level).
 */
export const hkTower = preset(
  'hkTower',
  { w: 20, d: 18, top: 62, lit: 0.34, wings: 3, huts: 2, signs: ['nNoodles', 'nPharmacy', 'nRepair'] },
  (k, o, r, { mass, here }) => {
    const { w, d, top, hero } = o,
      deep = 1.7,
      body = d - deep,
      c = o.color ?? r.pick([0xecd2c8, 0xcfe2d4, 0xd6e2ea, 0xf4e8c4, 0xe8e2d6]),
      cleft = 1.6,
      ww = (w - cleft * (o.wings - 1)) / o.wings;
    const b = mass({
      wall: 'walltile',
      color: shade(c, 0.9),
      style: 'flat',
      roof: 'membrane',
      trim: PAL.grey,
      coping: 'concrete',
      ...o,
      at: [0, -deep / 2],
      w,
      d: body,
    });
    for (let i = 0; i < o.huts; i++)
      mass({
        at: [(i / Math.max(1, o.huts - 1) - 0.5) * (w - 6.4), -d / 2 + 2.9],
        w: r.range(4, 5.4),
        d: r.range(3, 3.8),
        top: top + 2.45 + i * 0.35,
        base: top - 0.2,
        wall: 'corrugated',
        color: r.pick([PAL.none, 0xb9c4b4, 0xc9b29a]),
        style: 'flat',
        roof: 'corrugated',
        wet: 0.2,
        parapet: 0,
        lit: 0,
      });
    here(() => {
      tide(k, w, d, r);
      walls(k, w, d, 's', (len) => {
        for (let q = 0; q < o.wings; q++)
          k.at([(q - (o.wings - 1) / 2) * (ww + cleft), 0, 0], 0, () => {
            const g = windowGrid('flat', ww),
              f = r.pick([1, 1, 0.92]);
            k.box(0, -6, -deep / 2, ww, top + 6 + 0.3, deep, {
              m: 'facade',
              a: FACADE.flat,
              e: MAT.walltile,
              c: shade(c, f),
              b: Math.round(o.lit * 255),
            });
            k.box(0, top + 0.3, -deep / 2, ww + 0.2, 0.09, deep + 0.2, { m: 'concrete', c: PAL.grey, wet: 0.6, col: false });
            detail(k, 1, () => {
              for (let i = 0; i < 12; i++) course(k, ww, top + 0.3 + g.line(i) - 0.06, 0.12, 0.08, { m: 'concrete', c: PAL.pale, col: false });
            });
            for (let i = 0; i < (hero ? 13 : 5); i++) for (let j = 0; j < g.n; j++) windowLife(k, g.x(j), top + 0.3 + g.sill(i), g.w, g.h, r);
          });
        for (let q = 1; q < o.wings; q++)
          k.at([(q - o.wings / 2) * (ww + cleft), 0, -deep], 0, () => {
            downpipe(k, -0.45, 0, top + 0.6, { n: 3, m: 'paint', c: 0x8f8f86 });
            downpipe(k, 0.4, 0, top + 1.1, { m: 'galv' });
            detail(k, 1, () => {
              for (let i = 0; i < 10; i++)
                k.beam([-0.6, top - 1.6 - i * 2.85, 0.13], [0.6, top - 1.3 - i * 2.85, 0.13], 0.09, 0.09, { m: 'paint', c: 0x8f8f86 });
            });
          });
        if (hero)
          o.signs.forEach((name, i) =>
            bladeSign(k, name, (i / Math.max(1, o.signs.length - 1) - 0.5) * (len - 3), top - 17 - i * 8 - r() * 3, {
              h: SIGNS[name].size[1] * 1.25,
              out: 0.6,
            }),
          );
        shops(k, len, r.pick([PAL.dark, 0x5a2f2a, 0x2f4a44]), r, { y: floorLine('flat', top + 0.3, 6.4), lit: 0.8 });
      });
      walls(k, w, body, 'n', (len) =>
        k.at([0, 0, -deep / 2], 0, () => {
          // the back: every pipe of the house
          const g = windowGrid('flat', len);
          for (const x of axes(g, 2).slice(1, -1)) downpipe(k, x, 0, top + 0.5, { n: r.int(2, 4), m: 'paint', c: 0x8f8f86 });
          if (hero)
            for (let i = 0; i < 9; i++) for (let j = 0; j < g.n; j++) if (r.chance(0.35)) windowUnit(k, g.x(j) + 0.4, top + g.sill(i) - 0.5, r);
        }),
      );
      if (hero) {
        for (let i = 0; i < 3; i++) {
          const x = w * r.range(-0.4, 0.4);
          k.beam([x, top, -d / 2 + 0.6], [x, top + r.range(4, 6.5), -d / 2 + 0.6], 0.05, 0.05, { m: 'galv', c: PAL.none });
        }
        lamp(k, -w * 0.2, top + 2.2, { c: PAL.tube, i: 0.8, r: 8 });
      }
    });
    return b;
  },
);

/** What people hang out of their windows: a cage full of things, an air conditioner, washing on a pole, or nothing. (x, y) = middle of the sill. */
function windowLife(k, x, y, w, h, r) {
  const kind = r(),
    iron = () => ({ m: 'rust', c: PAL.none, col: false });
  if (kind < 0.24) {
    const W = w + 0.24,
      D = 0.55;
    k.box(x, y - 0.12, D / 2, W, 0.06, D, { m: 'galv', c: PAL.darkTint, col: false, lod: 1 });
    k.box(x, y + h + 0.08, D / 2 + 0.06, W + 0.14, 0.05, D + 0.2, { m: 'corrugated', c: r.pick([PAL.none, 0x9fb59a, 0xc4a78c]), col: false, lod: 1 });
    detail(k, 1, () => {
      for (const q of [0.02, 0.5]) k.beam([x - W / 2, y + h * q, D], [x + W / 2, y + h * q, D], 0.035, 0.035, iron());
    });
    detail(k, 2, () => {
      for (let i = 0; i <= 8; i++) k.beam([x + (i / 8 - 0.5) * W, y - 0.1, D], [x + (i / 8 - 0.5) * W, y + h + 0.1, D], 0.022, 0.022, iron());
      for (const s of [-1, 1])
        for (const z of [0.18, 0.36]) k.beam([x + (s * W) / 2, y - 0.1, z], [x + (s * W) / 2, y + h + 0.1, z], 0.022, 0.022, iron());
      k.box(x + r.range(-0.5, 0.5), y - 0.06, 0.3, r.range(0.3, 0.7), r.range(0.2, 0.5), 0.3, {
        m: r.pick(['ply', 'paint', 'canvas']),
        c: r.pick([PAL.bone, PAL.teal, PAL.oxblood, PAL.ochre]),
        col: false,
      });
    });
  } else if (kind < 0.58) windowUnit(k, x + r.pick([-0.5, 0, 0.5]), y - 0.46, r);
  else if (kind < 0.68) {
    k.beam([x - 0.7, y + 0.05, 0.1], [x - 0.7, y + 0.35, 1.7], 0.03, 0.03, { m: 'galv', c: PAL.none, lod: 2 });
    k.beam([x + 0.7, y + 0.05, 0.1], [x + 0.7, y + 0.35, 1.7], 0.03, 0.03, { m: 'galv', c: PAL.none, lod: 2 });
    for (const z of [0.7, 1.15, 1.6])
      k.box(x + r.range(-0.12, 0.12), y - 0.55, z, r.range(0.6, 1.1), 0.75, 0.02, {
        m: 'cloth',
        c: r.pick([PAL.bone, PAL.white, PAL.navy, PAL.oxblood, PAL.sage]),
        an: ANIM.flutter,
        col: false,
        lod: 1,
      });
  }
}

/** Corner building with a round corner towards +X +Z and a copper dome over it. The roof is one surface; the handle is its larger part. */
export const corner = preset('corner', { w: 24, d: 22, top: 50, lit: 0.22, dome: true }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    [wall, color, stone, tin] = r.pick(BRICKS),
    style = o.style ?? 'sash',
    bay = windowGrid(style, 1000).bay,
    R = (12 * bay) / 6.2832; // twelve windows round the full circle, so that none is cut in half
  const look = { wall, color, style, trim: stone, roof: 'tar', ...o },
    own = (s) => (o.gaps ?? []).filter((g) => s.includes(g.side)),
    cx = w / 2 - R,
    cz = d / 2 - R;
  const b = mass({ ...look, at: [-R / 2, 0], w: w - R, gaps: [...own('snw'), { side: 'e', at: 0, w: d + 1 }] });
  mass({
    ...look,
    name: undefined,
    at: [w / 2 - R / 2, -R / 2],
    w: R,
    d: d - R,
    gaps: [...own('e'), { side: 'w', at: 0, w: d }, { side: 's', at: 0, w: R * 2 }],
  });
  here(() => {
    const y = top - 0.04,
      foot = floorLine(style, top, 6.4),
      disc = (rad, at, h, m) => k.cyl(cx, at, cz, rad, h, { col: false, grime: 0.6, ...m });
    disc(R, -6, top + 5.97, { m: 'facade', a: FACADE[style], e: MAT[wall], c: color, b: Math.round(o.lit * 255), col: true, s: 'concrete' });
    disc(R - 0.01, top - 0.02, 0.04, { m: o.roof ?? 'tar', c: PAL.roof, wet: o.wet ?? 0.55 });
    disc(R + 0.85, y - 0.2, 0.2, { m: 'paint', c: tin, col: true, wet: 0.4 });
    disc(R + 0.68, y - 0.44, 0.25, { m: 'paint', c: shade(tin, 0.85) });
    disc(R + 0.1, y - 1.75, 1.32, { m: 'paint', c: shade(tin, 0.52) });
    disc(R + 0.26, y - 1.93, 0.2, { m: 'paint', c: tin });
    disc(R + 0.1, -5, foot + 5, { m: 'facade', a: FACADE.shop, e: MAT.stone, c: stone, b: 190 });
    disc(R + 0.3, foot, 0.5, { m: 'stone', c: stone });
    disc(R + 0.19, -2, 3.2, { m: 'concrete', c: 0x2a2e27, grime: 1 });
    for (let i = 0; i < 7; i++) {
      // parapet and consoles round the bend
      const a = ((i + 0.5) / 7) * HALF,
        at = (q) => [cx + Math.sin(a) * q, cz + Math.cos(a) * q],
        [px, pz] = at(R - 0.16),
        L = ((R * HALF) / 7) * 1.03,
        [bx, bz] = at(R + 0.3);
      k.box(px, top, pz, L, 0.9, 0.32, { m: wall, c: color, yaw: a, grime: 0.6 });
      k.box(px, top + 0.9, pz, L, 0.07, 0.44, { m: 'stone', c: stone, yaw: a, col: false, lod: 1 });
      k.box(bx, y - 1.1, bz, 0.26, 0.66, 0.58, { m: 'paint', c: tin, yaw: a, col: false, lod: 1 });
    }
    for (const [side, len, sx, sz] of [
      ['s', w - R, -R / 2, d / 2],
      ['e', d - R, w / 2, -R / 2],
    ])
      k.at([sx, 0, sz], SIDE[side][2], () => {
        const g = windowGrid(style, len);
        cornice(k, len, y, tin, { out: 0.85, h: 1.75 });
        shops(k, len, r.pick([PAL.dark, 0x4a3b30, 0x2f3d44]), r, { y: foot });
        if (hero) {
          surrounds(k, g, top, 4, stone, r);
          if (side === 'e') {
            fireEscape(k, g, -2.4, top, 6);
            lamp(k, 2.8, top + g.sill(1) + 2, { c: PAL.lampWarm, i: 0.8 });
          }
          for (let i = 0; i < 5; i++) windowUnit(k, g.x(r.int(0, g.n - 1)), top + g.sill(r.int(1, 8)), r);
        }
        for (let i = 2; i < 11; i += 4) course(k, len, top + g.line(i) + 0.12, 0.2, 0.14, { m: 'stone', c: stone, col: false });
      });
    walls(k, w, d, 'w', (len) => partyWall(k, len, top, r, hero ? {} : { feature: 'plain' }));
    if (o.dome) cupola(k, cx + R * 0.18, top, cz + R * 0.18, 2.3, stone);
  });
  return b;
});

/** Round lantern with a copper dome: glazed all the way round between slim columns, somebody's light left on inside. */
function cupola(k, x, y, z, R, stone) {
  const t = () => ({ m: 'stone', c: stone }),
    n = Math.round((6.2832 * (R - 0.2)) / 1.5);
  k.cyl(x, y, z, R + 0.35, 0.6, t());
  k.cyl(x, y + 0.5, z, R - 0.2, 3.6, { m: 'facade', a: FACADE.curtain, e: MAT.paint, c: PAL.dark, b: 240, f: F.NOWALLRUN, s: 'glass' });
  k.cyl(x, y + 2.85, z, R + 0.12, 0.9, { ...t(), col: false });
  k.cyl(x, y + 3.75, z, R + 0.45, 0.35, t());
  k.sphere(x, y + 4.05, z, R + 0.05, { m: 'copper', c: PAL.none, ry: R * 1.05, col: true });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.2832 - Math.PI;
    k.cyl(x + Math.cos(a) * (R + 0.02), y + 0.6, z + Math.sin(a) * (R + 0.02), 0.13, 2.3, { ...t(), col: false, lod: 1 });
  }
  k.cyl(x, y + 4 + R, z, 0.34, 0.8, { m: 'copper', c: PAL.none, col: false });
  k.cone(x, y + 4.8 + R, z, 0.42, 0.6, { m: 'copper', c: PAL.none });
  k.pipe([x, y + 5.3 + R, z], [x, y + 8 + R, z], 0.04, { m: 'galv', c: PAL.none, col: false });
  k.light(x + R + 1.2, y + 2, z + R + 1.2, PAL.lampSoft, 0.3, 8, { pw: 1, shadow: false });
}

/** Theatre: stone front with three tall windows, a marquee that lights the water, a blind brick hall and a fly tower behind it. The hall's roof is the main one. */
export const theatre = preset('theatre', { w: 25, d: 38, top: 38, lit: 0.3, blade: 'nJazz', poster: 'halcyon' }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    front = 9,
    fly = 11,
    stone = r.pick([0xf4ead8, 0xe6dccb, 0xd9cdb8]),
    [wall, color] = r.pick([
      ['brick', PAL.warmTint],
      ['brick', PAL.none],
      ['brickpaint', 0xb9a58a],
    ]),
    hall = d - front,
    hz = -front / 2;
  const b = mass({ wall, color, style: 'blank', roof: 'gravel', trim: PAL.pale, lit: 0.1, ...o, at: [0, hz], d: hall });
  mass({
    at: [0, d / 2 - front / 2],
    w,
    d: front,
    top: top + 4.2,
    wall: 'stucco',
    color: stone,
    style: 'sash',
    trim: stone,
    coping: 'stone',
    roof: 'tar',
  });
  mass({ at: [0, -d / 2 + fly / 2 + 0.6], w: w - 7, d: fly, top: top + 13, base: top - 0.3, wall, color, style: 'blank', roof: 'tar', lit: 0 });
  here(() => {
    const t = () => ({ m: 'stone', c: stone }),
      y1 = top + 4.2;
    tide(k, w, d, r, 0.3);
    walls(k, w, d, 's', (len) => {
      const M = SIGNS.marquee,
        mh = 3.1,
        mw = mh * M.aspect + 0.9,
        gap = (len - 3) / 3;
      k.box(0, 8, -0.1, len, y1 - 8.05, 0.4, { ...t(), grime: 0.8 });
      piers(
        k,
        [-1.5, -0.5, 0.5, 1.5].map((q) => q * gap),
        8,
        y1 - 1.9,
        1.3,
        0.4,
        t(),
      );
      for (const q of [-1, 0, 1]) {
        k.at([0, 0, 0.1], 0, () => archWindow(k, q * gap, y1 - 5.6, Math.min(4.4, gap - 2.2), 11.6, shade(stone, 0.9), { style: 'curtain' }));
        if (hero) uplight(k, q * gap + gap / 2, 8.5, { z: 0.9, i: 1.6, r: 15 });
      }
      cornice(k, len, y1 - 0.04, stone, { m: 'stone', out: 0.95, h: 1.9, step: 1.6 });
      course(k, len, 7.6, 0.5, 0.45, t());
      if (!facing(o, 's')) {
        k.box(0, y1, -0.35, len * 0.52, 2.1, 0.6, t());
        gable(k, 0, y1 + 2.1, -0.35, len * 0.54, 1.5, 0.7, t());
        k.box(0, y1 + 0.5, 0, len * 0.4, 1.2, 0.12, { m: 'stone', c: shade(stone, 0.55), col: false });
      }
      // the marquee: a lit box with letters on it, bulbs along its edges and underneath, doors to the foyer behind it
      k.box(0, 4.2, 2.2, mw, mh + 0.2, 4.4, { m: 'paint', c: 0x3a2c28, wet: 0.5 });
      k.box(0, 4.3, 4.42, mw - 0.9, mh, 0.1, { m: 'sign', a: M.id, c: 0xffffff, e: 2.4, pw: 1, col: false });
      for (const s of [-1, 1])
        k.at([s * (mw / 2), 4.5, 2.1], s * HALF, () => {
          k.box(0, 0, 0, 3.7, mh - 0.4, 0.08, { m: 'emit', c: 0xffe0b8, e: 0.7, pw: 1, col: false });
          detail(k, 1, () => {
            for (let i = 1; i < 6; i++) k.box(0, i * 0.45, 0.05, 3.7, 0.03, 0.03, { m: 'rubber', c: PAL.none, col: false });
          });
        });
      for (const q of [4.24, 4.2 + mh]) k.box(0, q, 2.2, mw + 0.1, 0.07, 4.5, { m: 'emit', c: 0xffc890, e: 1.6, pw: 1, col: false });
      k.box(0, 4.18, 2.2, mw - 0.6, 0.04, 3.8, { m: 'emit', c: PAL.lampWarm, e: 0.9, pw: 1, col: false });
      k.light(0, 3.9, 2.6, PAL.lampWarm, 3, 15, { pw: 1 });
      k.light(0, 6, 6.4, 0xffe6c4, 1.2, 12, { pw: 1, shadow: false });
      skin(k, len - 6, -4, 5, 'shop', 'paint', 0x4a3428, 0.95, { out: 0.2 });
      for (const s of [-1, 1]) {
        const p = SIGNS[o.poster];
        k.box(s * (len / 2 - 2.4), 1, 0.1, 2.3, 4.4, 0.26, { m: 'paint', c: PAL.black, col: false, lod: 1 });
        k.box(s * (len / 2 - 2.4), 1.1, 0.14, 2, 4.2, 0.28, { m: 'sign', a: p.id, c: 0xffffff, e: 0, col: false, lod: 1 });
        lamp(k, s * (len / 2 - 2.4), 5.9, { i: 0.4, r: 7, pw: 1 });
      }
      if (o.blade) bladeSign(k, o.blade, len / 2 - 1.2, 11, { h: 11, out: 0.5 });
    });
    k.at([0, 0, hz], 0, () =>
      walls(k, w, hall, 'ew', (len, side) => {
        const xs = Array.from({ length: 6 }, (_, i) => (i / 5 - 0.5) * (len - 1.6));
        detail(k, 1, () => piers(k, xs, -1, top - 0.8, 0.9, 0.2, { m: wall, c: color }));
        course(k, len, top - 0.8, 0.4, 0.16, { m: 'stone', c: PAL.pale, col: false });
        if (side === 'w' && hero)
          k.at([0, 0, 0.12], 0, () => {
            const s = SIGNS.ghostTonic;
            k.box(-len * 0.1, top - 8, 0, s.size[0] * 1.4, s.size[1] * 1.4, 0.12, { m: 'sign', a: s.id, c: 0xffffff, e: 0, col: false });
          });
        lamp(k, len * 0.3, 5, { c: PAL.sodium, pw: side === 'e' ? 0 : 1 });
      }),
    );
    k.at([0, 0, -d / 2 + fly / 2 + 0.6], 0, () => {
      // fly tower: louvres, tie plates, a line of vents
      ring(k, w - 7, fly, top + 11.6, 0.4, 0.14, { m: 'stone', c: PAL.pale, col: false });
      walls(k, w - 7, fly, 's', (len) => {
        k.box(0, top + 9, 0, 5, 2, 0.16, { m: 'louvre', c: PAL.grey, col: false });
        detail(k, 1, () => {
          for (let i = 0; i < 5; i++)
            for (const q of [3, 7])
              k.box((i / 4 - 0.5) * (len - 3), top + q, 0.02, 0.5, 0.5, 0.08, { m: 'rust', c: PAL.none, roll: HALF / 2, col: false });
        });
      });
    });
    walls(k, w, d, 'n', (len) => {
      // covered exit stairs in long zigzags
      const flights = 5,
        h = (top - 6) / flights,
        L = len * 0.62;
      let s = 1;
      for (let i = 0; i < flights; i++, s = -s) {
        const y = 6 + i * h,
          a = [(-s * L) / 2, y, 0.75],
          c = [(s * L) / 2, y + h, 0.75];
        k.ramp(a, c, 1.2, 0.12, { m: 'grate', c: PAL.none });
        k.box((s * (L + 1.3)) / 2, y + h - 0.1, 0.75, 1.4, 0.1, 1.4, { m: 'grate', c: PAL.none });
        k.beam([a[0], a[1] + 1, 1.36], [c[0], c[1] + 1, 1.36], 0.05, 0.05, { m: 'rust', c: PAL.none });
        k.beam([a[0], a[1] - 0.12, 1.36], [c[0], c[1] - 0.12, 1.36], 0.06, 0.24, { m: 'rust', c: PAL.none, lod: 1 });
        if (hero && i % 2) lamp(k, 0, y + h * 0.5 + 2.4, { i: 0.7, r: 8, pw: i > 2 ? 1 : 0, c: PAL.lampWarm });
      }
    });
  });
  return b;
});

/** Waterworks or power station: tall arched windows between brick piers, a glowing clerestory along the ridge, pipes as thick as a man and up to four stacks. */
export const pumpHouse = preset('pumpHouse', { w: 28, d: 18, top: 40, lit: 0.3, stacks: 2, stackH: 24, monitor: true }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    [wall, color, stone] = r.pick(BRICKS.slice(0, 4)),
    mh = 2.6,
    mw = w * 0.62,
    md = d * 0.3,
    sill = top - 18.6,
    b = mass({ wall, color, style: 'blank', roof: 'copper', roofColor: PAL.none, wet: 0.4, trim: stone, ...o, lit: 0 });
  if (o.monitor)
    mass({
      at: [0, 0],
      w: mw,
      d: md,
      top: top + mh,
      base: top - 0.2,
      wall: 'paint',
      color: 0x55625c,
      style: 'curtain',
      roof: 'copper',
      roofColor: PAL.none,
      parapet: 0,
      lit: 0.95,
    });
  here(() => {
    const t = () => ({ m: 'stone', c: stone }),
      brick = () => ({ m: wall, c: color });
    tide(k, w, d, r);
    k.box(0, sill - 1, 0, w + 0.1, top - sill + 0.95, d + 0.1, { ...brick(), col: false, grime: 0.7 });
    sleeve(k, w, d, -5, sill - 1.2, 'arch', wall, color, o.lit, 0.12);
    ring(k, w, d, sill - 1.3, 0.55, 0.45, t());
    ring(k, w, d, 8.4, 0.4, 0.28, { ...t(), col: false });
    if (o.monitor) {
      ring(k, mw, md, top + mh - 0.2, 0.16, 0.45, { m: 'copper', c: PAL.none });
      for (const x of [-0.25, 0.25]) k.light(x * mw, top + 1.5, md / 2 + 1, PAL.lampSoft, 0.8, 10, { pw: 1, shadow: false });
    }
    walls(k, w, d, hero ? 'snew' : 'sn', (len, side) => {
      const n = Math.max(1, Math.round((len - 2) / 5.2)),
        gap = (len - 1.4) / n,
        xs = Array.from({ length: n + 1 }, (_, i) => (i - n / 2) * gap);
      piers(k, xs, sill - 0.7, top - 1.2, 1.15, side === 's' || side === 'n' ? 0.42 : 0.3, brick());
      corbels(k, len, top + 0.3, wall, color, { out: 0.45 });
      for (let i = 0; i < n; i++) archWindow(k, xs[i] + gap / 2, top - 4.6, Math.min(3.6, gap - 1.9), 13.2, stone, { lit: 0.85 });
      if (side === 's' || side === 'n') {
        for (const x of [-0.25, 0.25]) k.light(x * len, top - 9, 2.4, PAL.lampSoft, 0.9, 13, { pw: 1, shadow: false }); // what falls out of those windows
        if (!facing(o, side)) {
          // a stepped gable in the middle, with the clock
          k.box(0, top + 0.9, -0.2, 8, 1.3, 0.5, brick());
          k.box(0, top + 2.2, -0.2, 5, 1.2, 0.5, brick());
          k.box(0, top + 3.4, -0.2, 5.4, 0.16, 0.7, { ...t(), col: false });
          for (const s of [-1, 1]) k.box(s * 3.35, top + 2.2, -0.2, 1.6, 0.14, 0.7, { ...t(), col: false });
          if (side === 's') clock(k, 0, top + 1.9, 1.15, { hour: 4.8 });
        }
        lamp(k, -gap, 7.6, { i: 1.1, r: 10, c: PAL.lampSoft, pw: side === 's' ? 0 : 1 });
      } else downpipe(k, len / 2 - 0.5, 0, top, { m: 'copper' });
    });
    for (let i = 0; i < 3; i++) {
      // suction pipes, as thick as a man
      const x = -w * 0.32 + i * 2.1,
        z = d / 2 + 0.95,
        y = 9.6 + i * 1.6,
        m = () => ({ m: 'paint', c: 0x5c6b68 });
      k.pipe([x, -3, z], [x, y, z], 0.55, { ...m(), grime: 1 });
      k.pipe([x, y, z], [x, y, d / 2 - 0.4], 0.55, { ...m(), col: false });
      k.sphere(x, y, z, 0.56, m());
      detail(k, 1, () => {
        for (const q of [3.4, 7.5]) k.cyl(x, q, z, 0.68, 0.16, { m: 'rust', c: PAL.none, col: false });
      });
    }
    for (let i = 0; i < o.stacks; i++) stack(k, (i - (o.stacks - 1) / 2) * 6.5, -d / 2 + 2.7, top + o.stackH, color, stone);
  });
  return b;
});

/** Round brick chimney, wide enough to run along. y1 = its top. */
function stack(k, x, z, y1, c, stone) {
  k.cyl(x, -6, z, 2.3, y1 * 0.55 + 6, { m: 'brick', c, grime: 0.8 });
  k.cyl(x, y1 * 0.55, z, 2.05, y1 * 0.45, { m: 'brick', c, grime: 0.8 });
  k.cyl(x, y1 * 0.55 - 0.3, z, 2.45, 0.5, { m: 'stone', c: stone, col: false });
  for (const [y, R, h] of [
    [y1 - 3.2, 2.2, 0.35],
    [y1 - 0.9, 2.3, 0.9],
  ])
    k.cyl(x, y, z, R, h, { m: 'stone', c: stone, col: false });
  k.cyl(x, y1, z, 1.6, 0.03, { m: 'rubber', c: PAL.darkTint, col: false });
  detail(k, 1, () => {
    for (let y = y1 * 0.6; y < y1 - 4; y += 3.4) k.cyl(x, y, z, 2.09, 0.12, { m: 'rust', c: PAL.none, col: false });
  });
  beacon(k, x + 2, y1 + 0.2, z);
}

/** Narrow house squeezed between bigger ones: one or two windows wide, a stack of bay windows, a painted front. */
export const infill = preset('infill', { w: 6, d: 15, top: 44, lit: 0.26 }, (k, o, r, { mass, here }) => {
  const { w, d, top, hero } = o,
    look = r.pick(HOUSES),
    [, , stone] = look,
    b = mass({ wall: 'brick', color: r.pick(COMMON), style: 'blank', trim: stone, ...o });
  here(() => {
    tide(k, w, d, r, 0.34);
    k.at([0, 0, d / 2], 0, () => {
      townhouse(k, w, look, o, r);
      lamp(k, 0, 6.8, { i: 0.7, r: 8, pw: 1 });
    });
    walls(k, w, d, 'n', (len) => {
      skin(k, len, 2, top - 0.05, 'sash', 'stucco', shade(look[1], 0.85), o.lit);
      if (hero) for (let i = 0; i < 4; i++) windowUnit(k, r.range(-0.3, 0.3) * len, top - 4.1 - i * 3.35 * r.int(1, 2), r);
      downpipe(k, len / 2 - 0.5, 0, top);
    });
    walls(k, w, d, 'ew', (len) => partyWall(k, len, top, r, hero ? { bulb: r.chance(0.4) } : { feature: 'plain' }));
  });
  return b;
});

/**
 * Concrete frame that nobody finished: `open` floors of slabs and columns to run through above a clad lower part, a lift core with a work lamp, guard rails
 * on the sides given in rails, orange netting, starter bars on the top deck. levels: the top deck first, then every open floor going down.
 */
export const frame = preset('frame', { w: 23, d: 19, top: 58, open: 4, storey: 3.7, lit: 0.03, rails: 'ew', core: 1 }, (k, o, r, { mass, here }) => {
  const { w, d, top, storey: H, open, hero } = o,
    slab = { wall: 'concrete', color: 0xc4c2bc, style: 'blank', parapet: 0, roof: 'concrete', roofColor: 0xb9b7b1, wet: 0.8, lit: 0 },
    decks = Array.from({ length: open }, (_, i) => mass({ ...slab, ...(i ? {} : o), parapet: 0, w, d, top: top - i * H, base: top - i * H - 0.3 }));
  const low = top - open * H;
  mass({ ...slab, w, d, top: low, style: 'punch', lit: o.lit });
  const nx = Math.max(1, Math.round((w - 1.4) / 6)),
    nz = Math.max(1, Math.round((d - 1.4) / 6)),
    X = (i) => (i / nx - 0.5) * (w - 1.4),
    Z = (j) => (j / nz - 0.5) * (d - 1.4),
    cx = o.core * (w / 2 - 3.6),
    cz = -d * 0.16,
    raw = (c = 0xc4c2bc) => ({ m: 'concrete', c, grime: 0.6 });
  here(() => {
    tide(k, w, d, r);
    k.box(cx, low, cz, 4.6, open * H + 2.6, 5.2, { ...raw(0xb5b3ad), grime: 0.9 });
    k.box(cx, top + 2.6, cz, 5, 0.25, 5.6, { ...raw(), wet: 0.6 }); // lift core, a wall worth running on
    for (let i = 0; i < open; i++) {
      const y = top - (i + 1) * H,
        h = H - 0.3;
      for (let a = 0; a <= nx; a++)
        for (let c = 0; c <= nz; c++)
          if (Math.abs(X(a) - cx) > 2.6 || Math.abs(Z(c) - cz) > 2.9) k.box(X(a), y, Z(c), 0.52, h, 0.52, { ...raw(), f: F.NOWALLRUN });
      for (let c = 0; c <= nz; c++) k.box(0, y + h - 0.34, Z(c), w - 0.6, 0.36, 0.42, { ...raw(), col: false, lod: 1 });
      k.box(cx - o.core * 2.32, y, cz, 0.1, 2.15, 1.1, { m: 'rubber', c: PAL.none, col: false, lod: 1 });
      walls(k, w, d, 'snew', (len, side) => {
        if (o.rails.includes(side)) guard(k, len, y, r);
        else if (i && r.chance(0.55))
          k.box(r.range(-0.25, 0.25) * len, y + 0.05, -0.05, len * r.range(0.25, 0.45), h - 0.3, 0.04, {
            m: 'cloth',
            c: r.pick([0xb06a3c, 0xbdb9ae, 0x9aa095]),
            an: ANIM.flutter,
            col: false,
          });
      });
      if (i % 2 === 0) {
        // work lamps on stands
        const x = -o.core * w * r.range(0.1, 0.3),
          z = d * r.range(-0.2, 0.25);
        k.beam([x, y, z], [x, y + 1.9, z], 0.05, 0.05, { m: 'paint', c: PAL.yellow });
        k.box(x, y + 1.85, z, 0.5, 0.26, 0.12, { m: 'emit', c: PAL.lampCool, e: 9, pw: i ? 1 : 0, col: false });
        k.light(x, y + 1.95, z, PAL.lampCool, 1.5, 13, { pw: i ? 1 : 0, halo: 1.6 });
      }
      if (hero)
        detail(k, 1, () => {
          // props under the fresh slab, blocks and boards lying about
          for (let q = 0; q < 6; q++) {
            const x = r.range(-0.42, 0.42) * w,
              z = r.range(-0.42, 0.42) * d;
            if (i === 0 && (Math.abs(x - cx) > 3 || Math.abs(z - cz) > 3.2))
              k.pipe([x, y, z], [x, y + h, z], 0.04, { m: 'rust', c: PAL.none, col: false });
          }
          const x = -o.core * w * r.range(0.3, 0.4),
            z = d * r.pick([-0.36, 0.36]);
          k.box(x, y, z, 1.6, 0.85, 1.1, { m: 'concrete', c: 0x9f9d98 });
          k.box(x + 2.2, y, z, 2.4, 0.3, 1.0, { m: 'ply', c: PAL.none });
        });
    }
    walls(k, w, d, o.rails, (len) => guard(k, len, top, r));
    detail(k, 1, () => {
      for (let a = 0; a <= nx; a++)
        for (let c = 0; c <= nz; c++)
          if (Math.abs(X(a) - cx) > 2.6 || Math.abs(Z(c) - cz) > 2.9)
            for (const [s, t] of [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ])
              k.beam(
                [X(a) + s * 0.17, top, Z(c) + t * 0.17],
                [X(a) + s * 0.17 + r.range(-0.05, 0.05), top + r.range(0.7, 1.1), Z(c) + t * 0.17],
                0.03,
                0.03,
                { m: 'rust', c: PAL.none },
              );
    });
    walls(k, w, d, 'n', (len) => {
      for (const x of [-0.7, 0.7])
        k.beam([-o.core * len * 0.36 + x, -2, 0.9], [-o.core * len * 0.36 + x, top + 4, 0.9], 0.1, 0.1, { m: 'paint', c: PAL.yellow });
      k.box(-o.core * len * 0.36, low - 6, 1.0, 1.7, 2.6, 1.5, { m: 'grate', c: PAL.none });
      detail(k, 1, () => {
        for (let y = low - 20; y < top + 3; y += 1.6)
          k.beam([-o.core * len * 0.36 - 0.7, y, 0.9], [-o.core * len * 0.36 + 0.7, y + 1.6, 0.9], 0.05, 0.05, { m: 'paint', c: PAL.yellow });
      });
    }); // material hoist
  });
  return decks[0];
});

/** Scaffold-tube guard rail with a toe board along one edge of a slab, with a bay missing here and there. */
function guard(k, len, y, r) {
  const n = Math.max(2, Math.round(len / 2.4)),
    gone = r.int(0, n * 2),
    post = () => ({ m: 'galv', c: PAL.none });
  for (let i = 0; i < n; i++) {
    if (i === gone) continue;
    const a = (i / n - 0.5) * (len - 0.2),
      b = ((i + 1) / n - 0.5) * (len - 0.2);
    k.beam([a, y + 1, -0.12], [b, y + 1, -0.12], 0.05, 0.05, post());
    k.beam([a, y + 0.52, -0.12], [b, y + 0.52, -0.12], 0.05, 0.05, { ...post(), lod: 1 });
    k.beam([a, y, -0.12], [a, y + 1.12, -0.12], 0.05, 0.05, { ...post(), lod: 1 });
    k.box((a + b) / 2, y, -0.14, b - a, 0.18, 0.04, { m: 'ply', c: PAL.none, col: false, lod: 1 });
    k.solid((a + b) / 2, y, -0.12, b - a, 1, 0.06, { f: F.NOWALLRUN | F.THIN, s: 'metal' });
  }
}

/** All presets by name. */
export const PRESETS = {
  tenement,
  brownstones,
  warehouse,
  castIron,
  decoTower,
  hotel,
  flats,
  glassTower,
  brutalist,
  hkTower,
  corner,
  theatre,
  pumpHouse,
  infill,
  frame,
};
