// The Spire: an office tower of 1931 that every century since has carried on upwards, limestone first, then bronze, then glass.
//
//   y  52   the old roof. Four gates, a planted terrace all the way round, and stepped buttresses that anyone can climb
//   y  90   as far as you get while the lanterns are dark. Everything above sleeps (gate: 'spire') and its walls are too smooth to hold
//   y 130   up the wind shaft, a slot of light in the south face
//   y 170   from lamp kite to lamp kite around the outside, in the storm
//   y 205   down (!) the glass spiral, at speed, into the last big vent
//   y 236   into the cloud: no city, no storm, only a ramp and the next lamp
//   y 326   Wren's terrace
//
// One seam of light runs up the middle of every face. It comes on with the fifth lantern.

import { PAL, MAT, FACADE, F, ANIM } from '../kit.js';
import { qLook, vlen, vlerp, vsub } from '../../core/m.js';
import * as p from '../props.js';
import * as life from '../props-life.js';
import * as fut from '../future.js';

const { PI, sin, cos, round } = Math,
  HALF = PI / 2,
  DEG = PI / 180;
const SMOOTH = F.NOTETHER | F.NOWALLRUN | F.NOGRAB,
  STONE = 0xf6ecda,
  DARK = 0xb9ad98,
  BRONZE = 0xb27c48; // galvanised steel with a warm tint is the best bronze we have

/** [half its width, foot, roof]. */
const BASE = [43, -6, 52],
  GARDEN = [32, 52, 71],
  ATTIC = [27, 71, 90],
  WIND = [21, 90, 130],
  STORM = [15.5, 130, 170],
  NECK = [11.5, 170, 205],
  SHAFT = [7.5, 205, 326];

export function build(k) {
  body(k);
  gardens(k);
  windShaft(k);
  kites(k);
  spiral(k);
  cloudWalk(k);
  terrace(k);
  routes(k);
}

/** Runs fn once for each face: +Z points out of the wall, x runs along it, y is still the height above the water. */
const faces = (k, r, fn, which = [0, 1, 2, 3]) => {
  for (const q of which) k.at([sin(q * HALF) * r, 0, cos(q * HALF) * r], q * HALF, () => fn(q));
};

// ---- the tower --------------------------------------------------------------------------------------------------------------------------

function body(k) {
  k.roofs.push({ x: 0, z: 0, w: BASE[0] * 2, d: BASE[0] * 2, yaw: 0, top: BASE[2], name: 'spire-terrace', district: k.district });
  // where the wind begins. One roof for each side, so that the swift leads round the tower and not through it
  for (const [x, z, w, d] of [
    [0, 24, 54, 6],
    [24, 0, 6, 42],
    [0, -24, 54, 6],
    [-24, 0, 6, 42],
  ])
    k.roofs.push({ x, z, w, d, yaw: 0, top: ATTIC[2], name: `spire-shoulder ${x} ${z}`, district: k.district });
  tier(k, BASE, { style: 'sash', lit: 0.13, piers: 9, deep: 0.5, flags: 0 });
  tier(k, GARDEN, { style: 'slot', lit: 0.16, piers: 7, deep: 0.16, flags: 0 });
  tier(k, ATTIC, { style: 'slot', lit: 0.16, piers: 6, deep: 0.16, flags: 0 });
  tier(k, WIND, { style: 'slot', lit: 0.2, piers: 6, deep: 0.6, notch: true });
  tier(k, STORM, { style: 'slot', lit: 0.24, piers: 5, deep: 0.55 });
  tier(k, NECK, { style: 'curtain', lit: 0.3, piers: 4, deep: 0.5, wall: 'galv', c: 0x5d4836 });
  tier(k, SHAFT, { style: 'curtain', lit: 0.4, piers: 3, deep: 0.45, wall: 'galv', c: 0x5d4836 });
  lobby(k);
  // floodlights on every setback, washing the wall above: one on each face burns always, a stronger one waits for the lanterns
  for (const [r, , y] of [BASE, GARDEN, ATTIC, WIND, STORM, NECK])
    faces(k, r, (q) => {
      const wash = (x, i, pw) => {
        k.box(x, y, -1, 0.7, 0.3, 0.36, { m: 'paint', c: PAL.black, col: false, lod: 1 });
        k.box(x, y + 0.3, -1, 0.56, 0.02, 0.24, { m: 'emit', c: PAL.lampSoft, e: 8, pw, col: false, lod: 1 });
        k.light(x, y + 0.6, -1, PAL.lampNeutral, i, 30, { pw, dir: [0, 1, -0.3], cone: 88, air: 0.12 });
      };
      wash(q % 2 ? r * 0.42 : -r * 0.42, 6, 0);
      wash(q % 2 ? -r * 0.5 : r * 0.5, 11, 1);
    });
}

/** One storey-group of the tower: walls, piers that run past the setback, the seam of light, a walkable roof. notch: leaves out the wind shaft. */
function tier(k, [r, y0, y1], { style, lit, piers, deep, wall = 'stone', c = DARK, flags = SMOOTH, notch = false }) {
  const h = y1 - y0,
    m = { m: 'facade', a: FACADE[style], e: MAT[wall], c, b: round(lit * 255), f: flags },
    trim = (o) => ({ m: wall === 'galv' ? 'galv' : 'stone', c: wall === 'galv' ? BRONZE : STONE, col: false, ...o });
  if (!notch) k.box(0, y0, 0, r * 2, h, r * 2, m);
  else {
    k.box(0, y0, (NOTCH.back - r) / 2, r * 2, h, r + NOTCH.back, m);
    for (const s of [-1, 1]) k.box((s * (r + NOTCH.half)) / 2, y0, (r + NOTCH.back) / 2, r - NOTCH.half, h, r - NOTCH.back, m);
  }
  const roof = (x, z, w, d) => {
    k.box(x, y1 - 0.02, z, w, 0.05, d, { m: 'paver', c: PAL.bone, wet: 0.95, col: false });
  };
  if (!notch) roof(0, 0, r * 2 - 0.1, r * 2 - 0.1);
  else {
    roof(0, (NOTCH.back - r) / 2, r * 2 - 0.1, r + NOTCH.back - 0.1);
    for (const s of [-1, 1]) roof((s * (r + NOTCH.half)) / 2, (r + NOTCH.back) / 2, r - NOTCH.half - 0.1, r - NOTCH.back);
  }
  faces(k, r, (q) => {
    const open = notch && q === 0,
      gap = (r * 2 - 1.6) / piers;
    for (let i = 0; i <= piers; i++) {
      const x = -r + 0.8 + i * gap,
        big = i === 0 || i === piers || i % 2 === 0;
      if (open && Math.abs(x) < NOTCH.half + 0.4) continue;
      k.box(x, y0, deep / 2 - 0.1, big ? 1.5 : 0.8, h + (big ? 1.5 : 0.4), deep + 0.2, trim({ grime: 0.5 }));
      if (big) k.box(x, y1 + 1.5, deep / 2 - 0.1, 1.05, 0.7, deep + 0.05, trim({ lod: 1 }));
    }
    const side = (fn) => {
      if (open) for (const s of [-1, 1]) fn((s * (r + NOTCH.half)) / 2, r - NOTCH.half);
      else fn(0, r * 2);
    };
    side((x, w) => {
      k.box(x, y1 - 1.1, deep * 0.3, w, 0.5, deep * 0.7, trim({ lod: 0 }));
      k.box(x, y1 - 2.2, deep * 0.25, w, 0.22, deep * 0.5, trim({ lod: 1 }));
    });
    if (y1 < 300) side((x, w) => k.box(x, y1, -0.2, w - 5, 0.46, 0.4, trim({ col: true, f: 0, grime: 0.7 }))); // a kerb; the corners stay open
    if (!open) {
      k.box(0, y0 + 0.5, deep + 0.05, 0.9, h - 1, 0.12, { m: 'paint', c: 0x2a2520, col: false });
      k.box(0, y0 + 0.5, deep + 0.12, 0.34, h - 1, 0.06, { m: 'emit', c: PAL.lampSoft, e: 2.2, pw: 1, col: false });
    }
  });
}

/** Down at the water the doors are thirty metres tall, and somebody still lights the hall behind them. */
function lobby(k) {
  faces(k, BASE[0], (q) => {
    for (const x of [-17.4, -8.7, 8.7, 17.4]) {
      k.box(x, 2, 0.12, 3.4, 24, 0.2, { m: 'emit', c: PAL.lampWarm, e: 0.5, pw: q % 2, col: false });
      for (let i = -1; i < 2; i++) k.box(x + i * 1.1, 2, 0.26, 0.16, 24, 0.14, { m: 'galv', c: BRONZE, col: false, lod: 1 });
      for (const y of [8, 14, 20]) k.box(x, y, 0.26, 3.4, 0.2, 0.16, { m: 'galv', c: BRONZE, col: false, lod: 1 });
    }
    for (const x of [-13, 13]) k.light(x, 6, 3, PAL.lampWarm, 2.6, 16, { pw: q % 2 });
  });
}

// ---- 52 to 90: terraces, buttresses, eagles ------------------------------------------------------------------------------------------------------

function gardens(k) {
  buttress(k, GARDEN, 5);
  buttress(k, ATTIC, 5);
  for (const [r, , y] of [GARDEN, ATTIC])
    for (const [a, b] of [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ])
      eagle(k, a * (r + 0.7), y, b * (r + 0.7), Math.atan2(a, b));
  k.at([0, 52, 0], 0, () => {
    for (const [x, z, yaw] of [
      [-37.4, 20, HALF],
      [-37.4, -14, HALF],
      [37.4, -20, -HALF],
      [16, -37.4, 0],
      [-20, 37.4, PI],
    ]) {
      life.bench(k, x, z, { yaw });
      fut.lightBollard(k, x + 1.6 * Math.abs(cos(yaw)), z + 1.6 * Math.abs(sin(yaw)), {});
    }
    for (let i = 0; i < 4; i++)
      k.at([0, 0, 0], i * HALF, () => {
        for (const x of [-24, -15, 15, 24]) if (i !== 0 || x < 0) life.crateTree(k, x, 34, { h: 2.6 });
        life.raisedBed(k, -19.5, 34.4, {});
      });
    p.pipes(k, [-41, 26], [-33, 26], { y: 0.6 });
  });
  k.at([0, 71, 0], 0, () => {
    life.noteSpot(k, 'p1', -29.4, 6, { kind: 'post', yaw: HALF });
    for (const [x, z] of [
      [-29.6, -8],
      [29.6, -14],
      [8, -29.6],
      [-14, 29.6],
    ])
      life.crateTree(k, x, z, { h: 2.2 });
  });
}

/** Stone steps for giants against two opposite faces: each is as high as a person can climb, and together they are the tower's shoulders. */
function buttress(k, [r, y0, y1], n) {
  const rise = (y1 - y0 - 1) / n;
  faces(
    k,
    r,
    () => {
      for (let i = 0; i < n; i++) {
        const x = r - 5 - i * 4.1,
          top = y0 + rise * (i + 1);
        k.box(x, y0, 1.5, 4.12, top - y0, 3.0, { m: 'stone', c: STONE, grime: 0.6, f: F.NOWALLRUN });
        k.box(x, top, 1.5, 4.12, 0.03, 3.02, { m: 'paver', c: PAL.bone, wet: 0.8, col: false });
        k.box(x, top - 0.5, 3.03, 4.12, 0.16, 0.06, { m: 'emit', c: PAL.lampSoft, e: 0.8, pw: i % 2, col: false });
        k.box(x + 2, y0, 2.9, 0.5, top - y0 + 0.5, 0.4, { m: 'stone', c: STONE, col: false, lod: 1 });
      }
    },
    [1, 3],
  );
}

/** A bronze eagle of 1931 leaning out over the corner. The ring in its beak has held the glove before. */
function eagle(k, x, y, z, yaw) {
  const b = (o) => ({ m: 'galv', c: BRONZE, col: false, ...o });
  k.at([x, y, z], yaw, () => {
    k.box(0, 0, -1.4, 1.5, 1.6, 1.9, { m: 'stone', c: STONE });
    k.box(0, 1.5, -1.1, 1.1, 1.7, 1.5, b({ pitch: 0.35 }));
    k.box(0, 2.7, -0.35, 0.8, 0.85, 1.2, b({ pitch: 0.2 }));
    k.at([0, 3.1, 0.35], [sin(1.25), 0, 0, cos(1.25)], () => k.cone(0, 0, 0, 0.3, 0.7, b())); // the beak
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++)
        k.box(
          s * (0.75 + i * 0.34),
          1.1 + i * 0.5,
          -1.4 - i * 0.24,
          0.3,
          2.2 - i * 0.24,
          1.1,
          b({ roll: -s * (0.12 + i * 0.07), lod: i > 1 ? 1 : 0 }),
        );
    for (const s of [-1, 1]) k.sphere(s * 0.38, 3.05, 0.1, 0.07, { m: 'emit', c: PAL.lampWarm, e: 6 });
    k.ring(0, 2.5, 0.75, 0.34, { m: 'runner', c: PAL.vermilion, t: 0.05 });
    k.anchor(0, 2.5, 0.75, 'hook');
    k.light(0, 2.7, 1.4, PAL.lampWarm, 0.8, 9, { halo: 0.9 });
  });
}

// ---- 90 to 130: the wind shaft ----------------------------------------------------------------------------------------------------------------------

const NOTCH = { half: 6, back: 11 }; // the slot in the south face: half its width, and where its back wall stands

function windShaft(k) {
  const [r, y0, y1] = WIND,
    z = NOTCH.back;
  k.at([0, y0, 0], 0, () => {
    // three lifts that stopped between floors, still lit, behind bronze lattice
    for (const [i, x] of [-3.7, 0, 3.7].entries()) {
      k.box(x, 0, z + 0.1, 2.9, y1 - y0, 0.2, { m: 'paint', c: 0x1c1916, col: false });
      for (const [y, h] of [
        [
          [5, 22],
          [13, 30],
          [2.4, 26],
        ][i][0],
        [
          [5, 22],
          [13, 30],
          [2.4, 26],
        ][i][1],
      ].map((q) => [q, 3.4])) {
        k.box(x, y, z + 0.24, 2.2, h, 0.12, { m: 'emit', c: PAL.lampWarm, e: 0.9, pw: 1, col: false });
        k.box(x, y - 0.3, z + 0.3, 2.5, 0.3, 0.3, { m: 'galv', c: BRONZE, col: false });
        k.box(x, y + h, z + 0.3, 2.5, 0.4, 0.3, { m: 'galv', c: BRONZE, col: false });
        k.light(x, y + 1.7, z + 1.4, PAL.lampWarm, 1.5, 12, { pw: 1, halo: 1.6 });
      }
      for (let j = -2; j <= 2; j++) k.box(x + j * 0.6, 0, z + 0.44, 0.09, y1 - y0, 0.08, { m: 'galv', c: BRONZE, col: false, lod: 1 });
    }
    for (let y = 4; y < y1 - y0; y += 4) k.box(0, y, z + 0.5, NOTCH.half * 2, 0.14, 0.12, { m: 'galv', c: BRONZE, col: false, lod: 1 });
    for (const s of [-1, 1])
      k.box(s * (NOTCH.half - 0.08), 0.5, r - 0.6, 0.1, y1 - y0 - 1, 0.24, { m: 'emit', c: PAL.lampSoft, e: 1.7, pw: 1, col: false });
    life.updraftVent(k, 0, 16.4, { r: 3.9, h: 43, v: 17, gate: 'spire', pw: 1 });
  });
}

// ---- 130 to 170: the storm -----------------------------------------------------------------------------------------------------------------------------

/** Glass leaves on bronze stalks, one at each corner, each with a lamp kite in front of it. Clockwise and up. */
const LEAVES = [
  { at: [20.6, 144, -23], kite: [20.4, 148.4, -13.4] },
  { at: [-23, 158, -20.6], kite: [-13.4, 162.4, -20.4] },
  { at: [-20.6, 171, 23], kite: [-20.4, 175.6, 13.4] },
];

function kites(k) {
  for (const {
    at: [x, y, z],
    kite,
  } of LEAVES) {
    leaf(k, x, y, z, 5.2);
    const l = Math.hypot(x, z),
      a = [x * 0.62, y - 7, z * 0.62];
    k.pipe(a, [x, y - 0.4, z], 0.28, { m: 'galv', c: BRONZE, f: SMOOTH });
    k.pipe([(x / l) * 15, y - 0.5, (z / l) * 15], [x, y - 0.4, z], 0.16, { m: 'galv', c: BRONZE, f: SMOOTH });
    life.buoy(k, ...kite, { gate: 'spire', pw: 1, i: 1.1, moor: [x, y, z] });
  }
}

/** A round landing of glass with a lit rim. */
function leaf(k, x, y, z, r, { pw = 1 } = {}) {
  k.cyl(x, y - 0.3, z, r, 0.3, { m: 'glass', c: 0x20303c, s: 'glass', f: F.NOWALLRUN });
  k.cyl(x, y - 0.36, z, r + 0.14, 0.24, { m: 'panel', c: PAL.white, col: false });
  k.cyl(x, y - 0.5, z, r * 0.7, 0.2, { m: 'galv', c: BRONZE, col: false, lod: 1 });
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * PI * 2;
    k.box(x + sin(a) * (r + 0.02), y - 0.02, z + cos(a) * (r + 0.02), 0.9, 0.05, 0.1, {
      m: 'emit',
      c: PAL.lampSoft,
      e: 1.6,
      pw,
      yaw: a,
      col: false,
      lod: 1,
    });
  }
  k.light(x, y + 0.7, z, PAL.lampSoft, 0.9, 11, { pw });
}

// ---- 170 to 236: up, and down again -----------------------------------------------------------------------------------------------------------------------

const RING = 18.6,
  TURN = { from: 52, to: 232, y0: 204.9, y1: 189.8 };
const round3 = (deg, y, r = RING) => [sin(deg * DEG) * r, y, cos(deg * DEG) * r]; // 0 is south, 90 is east

/** Half way round the tower on wet glass, with nothing under you but the city. */
function spiral(k) {
  k.at([0, 170, 0], 0, () => life.updraftVent(k, 0, 13.55, { r: 1.75, h: 39, v: 16, gate: 'spire', pw: 1 }));
  const n = 18,
    y = (t) => TURN.y0 + (TURN.y1 - TURN.y0) * t,
    deg = (t) => TURN.from + (TURN.to - TURN.from) * t;
  k.box(12.6, 204.7, 12.6, 7.4, 0.3, 7.4, { m: 'paver', c: PAL.bone, wet: 0.9, f: F.NOWALLRUN }); // the doorstep
  for (let i = 0; i < n; i++) {
    const t0 = (i - 0.06) / n,
      t1 = (i + 1.06) / n,
      a = round3(deg(t0), y(t0)),
      b = round3(deg(t1), y(t1)),
      glass = { m: 'glass', c: 0x24384a, wet: 1, f: F.SLIDE | SMOOTH, s: 'glass' };
    k.ramp(a, b, 4.2, 0.2, glass);
    for (const s of [-1, 1]) {
      // glass on both sides, too high to vault: nobody leaves the slide by accident
      const A = round3(deg(t0), y(t0), RING + s * 2.15),
        B = round3(deg(t1), y(t1), RING + s * 2.15),
        h = 1.6,
        d = vsub(B, A),
        m = vlerp(A, B, 0.5),
        top = (q) => [q[0], q[1] + h, q[2]];
      k.pane(m[0], m[1], m[2], 0.08, h, vlen(d), { q: qLook(d), o: 0.1, c: 0xcfe6f2, f: SMOOTH });
      k.beam(top(A), top(B), 0.12, 0.08, { m: 'emit', c: PAL.lampSoft, e: s > 0 ? 2 : 1.2, pw: 1, col: false });
      k.beam(A, top(A), 0.07, 0.07, { m: 'galv', c: BRONZE, col: false, lod: 1 });
    }
    if (i % 3 === 1) {
      const q = round3(deg((t0 + t1) / 2), y((t0 + t1) / 2));
      k.pipe([q[0] * 0.6, q[1] - 5, q[2] * 0.6], [q[0], q[1] - 0.3, q[2]], 0.18, { m: 'galv', c: BRONZE, col: false });
      k.light(q[0], q[1] + 1.2, q[2], PAL.lampSoft, 0.8, 10, { pw: 1 });
    }
  }
  const [x, , z] = round3(TURN.to + 17, 0);
  leaf(k, x, TURN.y1 - 0.1, z, 5.6);
  k.pipe([x * 0.62, 181, z * 0.62], [x, 189, z], 0.3, { m: 'galv', c: BRONZE, f: SMOOTH });
  k.at([x, TURN.y1 - 0.1, z], 0, () => life.updraftVent(k, 0, 0, { r: 3.1, h: 51, v: 19, gate: 'spire', pw: 1 }));
}

// ---- 236 to 326: the cloud -----------------------------------------------------------------------------------------------------------------------------------

/** One and a half turns of ramp around the shaft, a lamp at every corner. In here there is nothing else to see. */
function cloudWalk(k) {
  const c = 9.9,
    w = 3.4,
    rise = 6,
    corners = [
      [-c, -c],
      [c, -c],
      [c, c],
      [-c, c],
    ],
    look = { m: 'membrane', c: PAL.pale, wet: 0.8, f: SMOOTH };
  k.box(-14.2, 235.7, -7.6, 6.6, 0.3, 9, look); // where the vent sets you down
  for (let i = 0; i <= 6; i++) {
    const [x, z] = corners[i % 4],
      y = 236 + i * rise;
    k.box(x, y - 0.3, z, w, 0.3, w, look);
    const ox = Math.sign(x) * (w / 2 - 0.2),
      oz = Math.sign(z) * (w / 2 - 0.2);
    k.at([x, y, z], 0, () => {
      life.stormLamp(k, ox, 0, oz, { i: 0.5, r: 8 });
      k.sphere(ox, 0.22, oz, 0.09, { m: 'emit', c: PAL.lampWarm, e: 14 });
      k.light(ox, 0.5, oz, PAL.lampWarm, 1.2, 10, { halo: 3, shadow: false });
    });
    if (i === 6) break;
    const [X, Z] = corners[(i + 1) % 4],
      l = Math.hypot(X - x, Z - z),
      dx = (((X - x) / l) * w) / 2,
      dz = (((Z - z) / l) * w) / 2,
      a = [x + dx, y, z + dz],
      b = [X - dx, y + rise, Z - dz];
    k.ramp(a, b, w, 0.26, look);
    const n = [Math.sign(x + X), Math.sign(z + Z)].map((v, j) => (Math.abs([x + X, z + Z][j]) > 1 ? v * (w / 2 - 0.06) : 0));
    k.ramp([a[0] + n[0], a[1] + 0.32, a[2] + n[1]], [b[0] + n[0], b[1] + 0.32, b[2] + n[1]], 0.12, 0.42, { ...look, m: 'galv', c: BRONZE }); // a kerb, not a railing: the view would be free, if there were one
    k.at([(a[0] + b[0]) / 2 + n[0], y + rise / 2 + 0.36, (a[2] + b[2]) / 2 + n[1]], 0, () => {
      k.sphere(0, 0.08, 0, 0.07, { m: 'emit', c: PAL.lampWarm, e: 12 });
      k.light(0, 0.3, 0, PAL.lampWarm, 0.7, 7, { halo: 2.2, shadow: false });
    });
  }
  leaf(k, 15.6, 272, 15.6, 4.9, { pw: 0 });
  k.at([15.9, 272, 15.9], 0, () => life.updraftVent(k, 0, 0, { r: 2.7, h: 60, v: 20, gate: 'spire', pw: 0 }));
  k.at([0, 266, 0], 0, () => life.noteSpot(k, 'p2', 10.6, -8.8, { yaw: -HALF }));
}

/** Above the rain. The table, the chairs and Wren herself are placed by render/finale.js at the mark 'wren'. */
function terrace(k) {
  const y = 326,
    r = 9;
  for (let i = 0; i < 5; i++)
    k.box(0, y - 2.2 - i * 2.4, 0, (r - i * 0.32) * 2, 2.45, (r - i * 0.32) * 2, {
      m: i % 2 ? 'galv' : 'stone',
      c: i % 2 ? BRONZE : STONE,
      f: SMOOTH,
      col: i < 2,
    }); // the crown opens like a flower
  k.box(0, y - 0.2, 0, r * 2, 0.2, r * 2, { m: 'paver', c: 0xa89a82, wet: 0, grime: 0.3 });
  // a low wall, open where the wind sets you down (south-east) and where the cable starts (south)
  const wall = (x, w) => k.box(x, y, -0.25, w, 0.5, 0.5, { m: 'stone', c: STONE }),
    post = (x) => {
      k.box(x, y, -0.5, 0.9, 1.5, 0.9, { m: 'stone', c: STONE });
      k.sphere(x, y + 1.75, -0.5, 0.3, { m: 'galv', c: BRONZE });
    };
  faces(k, r, (q) => {
    if (q === 0) {
      wall(-6.6, 4.8);
      wall(1.8, 4);
      post(-8.5);
      post(4);
    } else if (q === 1) {
      wall(3, 12);
      post(-3);
      post(8.5);
    } else {
      wall(0, r * 2);
      if (q === 2) post(-8.5);
    }
  });
  k.view('wren', [3.4, y, 0], [13, y, 0]);
  k.at([0, y, 0], 0, () => {
    life.canopy(k, -5.6, -4.4, { yaw: HALF, w: 4, d: 3, kind: 'canvas', c: 0xb9a98a, lamps: 1, i: 0.5 });
    k.at([0, 0.05, 0], 0, () => {
      life.armchair(k, -6.2, -5.2, { yaw: 1.1, blanket: 0x6b8793 });
      life.books(k, -5, -5.8, 0, { n: 7 });
    });
    life.raisedBed(k, -6.6, 2.4, { yaw: HALF, crop: 'salad' });
    life.pots(k, -7.6, 5.2, { yaw: HALF, n: 6 });
    life.roofTree(k, -4.6, 6, { lamp: false });
    life.bathPlanter(k, 1.6, -7.4, {});
    life.crateTree(k, 6.8, -7.2, { fruit: 0xd98a3c });
    life.bunting(k, [-7.4, 2.7, -3], [-4.6, 3.4, 5.6], 0.5);
    life.bunting(k, [-4.4, 3.4, 6.2], [4.6, 1.6, 8.4], 0.4);
    life.waterButt(k, -7.9, -1.4, {});
    life.cat(k, 1.4, -5.9, { yaw: 0.6, y: 0, pose: 'loaf', c: 0xc9b79a });
    k.box(-2.2, 0, 7.5, 2.4, 1, 1.7, { m: 'wood', c: PAL.none });
    k.wedge(-2.2, 0, 5.2, 2.4, 1, 2.9, { yaw: PI, m: 'wood', c: PAL.none });
    // home, whenever you like: down through the cloud and over everything you lit, to the roof where it began
    life.zipline(k, [-2.2, 1, 8.1], [8.6, 48 - y, 259], { h: 3.1, sag: 30 });
  });
}

// ---- for bots and cameras -------------------------------------------------------------------------------------------------------------------------------------

function routes(k) {
  k.path('spire-steps', [
    [0, 52, 41],
    [34, 52, 38],
    [34, 55.6, 27],
    [33.4, 70, 10.6],
    [29.6, 71, 6],
    [29.4, 71, 24],
    [28.6, 74.6, 22],
    [28.4, 89, 5.6],
    [24, 90, 0],
  ]);
  k.view('spire-south', [2, 53.7, 60], [0, 96, 0]);
  k.view('spire-far', [30, 60, 170], [0, 130, 0]);
  k.view('wind-shaft', [2.6, 91.8, 26], [-1, 112, 11]);
  k.view('spiral', [17, 206.4, 17], [21, 196, -6]);
  k.view('storm', [18.2, 131.7, 18], [20, 146, -14]);
  k.view('cloud-walk', [-13.6, 237.7, -5.6], [0, 240, -10]);
  k.view('terrace', [-6.6, 328, 3], [6, 326.6, -0.4]);
  k.view('title-spire', [-42, 61.4, 73], [0, 104, 0]);
}
