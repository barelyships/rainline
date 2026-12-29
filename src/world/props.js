// What stands on roofs: tanks, plant, pipework, steelwork, building sites, lamps and signs.
//
// Each function builds one object in the kit's current frame, on y = 0 at (x, z), its front towards local +Z.
// They are obstacles first. The comment above each says what a runner can do with it, in the terms of docs/ARCHITECTURE.md:
//   step (below 0.43 m), vault (0.45 to 1.35 m high, up to 1.4 m deep), slide under (1.05 m clear), climb (up to 4 m), wallrun (2.5 m tall).
//
// House rules:
//   What crosses the space a body moves through either collides or is not there. No ghost bars, no invisible walls.
//   One plain collider per body; trim never snags.
//   Silhouettes are always drawn, joints and handles only up close: near().
//   Every lamp takes pw: 1 to wait for its district's lantern.
import { PAL, F, ANIM } from './kit.js';
import { qLook, vadd, vsub, vlen, vlerp, lerp } from '../core/m.js';
import { rng } from '../core/rng.js';
import * as signs from './signs.js';

const { PI, sin, cos, abs, max, min, round, floor, sqrt, hypot, atan2 } = Math,
  HALF = PI / 2,
  HALF_Q = Math.SQRT1_2;
/** Poles and struts stop a body, but nobody pulls up on them or runs along them. Railings can be grabbed. */
const POST = F.THIN | F.NOWALLRUN | F.NOGRAB,
  RAIL = F.THIN | F.NOWALLRUN;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
/** A quarter turn that lays local Y along -X, along +Z, or points local +Z up. */
const ON_X = [0, 0, HALF_Q, HALF_Q],
  ON_Z = [HALF_Q, 0, 0, HALF_Q],
  FACE_UP = [-HALF_Q, 0, 0, HALF_Q];

// ---- finishes: functions, because the kit writes into the options it is given ---------------------------------------------------------

const finish = (m, c) => (o) => ({ m, c, ...o });
const rust = finish('rust', PAL.none),
  iron = finish('rust', PAL.sootTint),
  galv = finish('galv', PAL.none),
  dull = finish('galv', PAL.darkTint);
const timber = finish('wood', PAL.darkTint),
  grating = finish('grate', PAL.none),
  rubber = finish('rubber', PAL.none),
  jacket = finish('canvas', PAL.pale);
const cast = finish('concrete', PAL.grey),
  tar = finish('tar', PAL.none),
  black = finish('paint', PAL.black),
  copper = finish('paint', 0x9a5a38);
const paint = (c, o) => ({ m: 'paint', c, ...o }),
  glow = (c, e, o) => ({ m: 'emit', c, e, ...o });

// ---- shapes without colliders ---------------------------------------------------------------------------------------------------------

const part = (k, x, y, z, w, h, d, o) => k.box(x, y, z, w, h, d, { col: false, ...o });
const disc = (k, x, y, z, r, h, o) => k.cyl(x, y, z, r, h, { col: false, ...o });
const rod = (k, a, b, r, o) => k.pipe(a, b, r, { col: false, ...o });
/** Builds in a frame on the ground at (x, z). lod 1: gone beyond 190 m, 0: part of the skyline. */
const stand = (k, x, z, yaw, fn, lod = 1) => k.at([x, 0, z], yaw, () => k.detail(lod, fn));
/** The same between two points [x, z]: origin in the middle, local +Z towards b. fn gets the length. */
const between = (k, a, b, fn, lod = 1) =>
  stand(k, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, atan2(b[0] - a[0], b[1] - a[1]), () => fn(hypot(b[0] - a[0], b[1] - a[1])), lod);
const near = (k, fn) => k.detail(2, fn);
/** fn(offset, i) for n things spread evenly over a length, centred on 0. */
const spread = (n, len, fn) => {
  for (let i = 0; i < n; i++) fn(n > 1 ? (i / (n - 1) - 0.5) * len : 0, i);
};
const jitter = (k, a) => (k.rand() - 0.5) * 2 * a;

// ---- parts that many things share -----------------------------------------------------------------------------------------------------

/** Rolled steel section from a to b, h deep and w wide. From afar only its web is drawn. o.col makes it solid. */
function ibeam(k, a, b, h, w, o = {}) {
  k.at(vlerp(a, b, 0.5), qLook(vsub(b, a)), () => {
    const L = vlen(vsub(b, a)),
      t = max(0.014, h * 0.08);
    part(k, 0, -h / 2, 0, w * 0.3, h, L, o);
    near(k, () => {
      for (const s of [-1, 1]) part(k, 0, (s * (h - t)) / 2 - t / 2, 0, w, t, L, o);
    });
    if (o.col) k.solid(0, -h / 2, 0, w, h, L, { f: o.f, s: 'metal' });
  });
}

/** Pipe through several points with a ball in every bend. */
function run(k, pts, r, o = {}) {
  for (let i = 1; i < pts.length; i++) {
    k.pipe(pts[i - 1], pts[i], r, { ...o });
    if (i + 1 < pts.length) k.sphere(...pts[i], r * 1.03, { ...o, col: false });
  }
}

/** Bolted joint around a pipe that runs in direction d. */
function flange(k, p, d, r, o) {
  const h = d.map((v) => v * 0.022);
  rod(k, vsub(p, h), vadd(p, h), r, iron(o));
}

/** Handwheel facing local +Z, its stem reaching back to the pipe behind. */
function wheel(k, x, y, z, r = 0.13, { c = PAL.red, yaw = 0 } = {}) {
  k.at([x, y, z], yaw, () =>
    near(k, () => {
      rod(k, [0, 0, -r], [0, 0, 0.02], 0.014, galv());
      k.ring(0, 0, 0, r, paint(c, { t: 0.03 }));
      for (const a of [0, 1, 2]) part(k, 0, -0.009, 0, r * 1.9, 0.018, 0.012, paint(c, { roll: (a * PI) / 3 }));
    }),
  );
}

/** Rubber block under anything that must not stand in the wet. */
const block = (k, x, z, w, h, d) => part(k, x, 0, z, w, h, d, rubber({ lod: 2 }));

/** What to stand on under a shallow conical roof: a flat rim wide enough to pull up onto, then low steps that stay inside the cone. */
function capSolid(k, y, r, h, s = 'metal') {
  const at = (R, top) => k.colliders.push({ k: 'cyl', p: k.wp(0, y + top - 0.1, 0), q: [0, 0, 0, 1], r: R, hh: 0.1, f: F.NOWALLRUN, s });
  at(r, 0.06);
  for (let R = r - 0.8; R > 0.25; R -= 0.5) at(R, h * (1 - R / r));
}

/** Tube handrail along points on the walking surface. Vault it, grab it, or let it keep you on the catwalk. */
export function rail(k, pts, { h = 1.05, m = 'galv', c = PAL.none, toe = true, every = 1.6 } = {}) {
  const up = (p, y) => [p[0], p[1] + y, p[2]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      d = vsub(b, a),
      L = vlen(d),
      n = max(1, round(L / every)),
      mid = vlerp(a, b, 0.5);
    rod(k, up(a, h), up(b, h), 0.022, { m, c });
    near(k, () => {
      rod(k, up(a, h * 0.53), up(b, h * 0.53), 0.016, { m, c });
      if (toe) k.beam(up(a, 0.07), up(b, 0.07), 0.012, 0.12, { m, c });
      for (let j = i > 1 ? 1 : 0; j <= n; j++) {
        const p = vlerp(a, b, j / n);
        rod(k, p, up(p, h), 0.02, { m, c });
      }
    });
    k.solid(...mid, 0.06, h, L, { q: qLook(d), f: RAIL, s: 'metal' });
  }
}

/** Steel ladder on local +Z of something, from y0 to the landing at y1. It is climbed like a wall, up to 4 m. solid: false where a wall behind it collides anyway. */
export function ladder(k, x, z, y0, y1, { horns = 0.9, solid = true } = {}) {
  for (const s of [-0.22, 0.22]) k.beam([x + s, y0, z], [x + s, y1 + horns, z], 0.05, 0.016, iron({ lod: 1 }));
  if (solid) k.solid(x, y0, z, 0.48, y1 - y0, 0.06, { f: F.THIN | F.NOGRAB, s: 'metal' });
  near(k, () => {
    for (let y = y0 + 0.3; y < y1 + 0.05; y += 0.3) rod(k, [x - 0.22, y, z], [x + 0.22, y, z], 0.011, iron());
    for (let y = y0 + 0.9; y < y1; y += 1.8) for (const s of [-0.22, 0.22]) k.beam([x + s, y, z], [x + s, y, z - 0.14], 0.03, 0.01, iron());
  });
}

/**
 * Four leaning columns with struts and crossed rods, h tall; a and b are the half widths at the feet and at the top.
 * All bracing starts above head height, so the way through underneath stays clear.
 */
function trestle(k, a, b, h, { s = 0.2, clear = 2.1 } = {}) {
  const at = ([i, j], y) => {
      const e = lerp(a, b, y / h);
      return [i * e, y, j * e];
    },
    tall = h - clear,
    n = max(1, round(tall / 2));
  const rows = tall > 0.7 ? Array.from({ length: n + 1 }, (_, i) => clear + ((tall - 0.1) * i) / n) : [h - 0.1];
  CORNERS.forEach((p, i) => {
    const q = CORNERS[(i + 1) % 4];
    k.box(p[0] * a, 0, p[1] * a, 0.6, 0.14, 0.6, cast({ lod: 1 }));
    near(k, () => part(k, p[0] * a, 0.14, p[1] * a, 0.4, 0.025, 0.4, iron()));
    ibeam(k, at(p, 0.14), at(p, h), s, s * 0.95, iron({ col: true, f: POST }));
    for (const y of rows) k.beam(at(p, y), at(q, y), 0.07, 0.13, iron({ lod: 1, col: true, f: POST }));
    near(k, () => {
      for (let r = 1; r < rows.length; r++)
        for (const [u, v] of [
          [p, q],
          [q, p],
        ])
          rod(k, at(u, rows[r - 1]), at(v, rows[r]), 0.013, iron());
    });
  });
}

// ---- water ----------------------------------------------------------------------------------------------------------------------------

/** The four ways a roof keeps its water, each built around its own centre. legs: height of the frame, the deck lies 0.22 m above it. */
const TANK = {
  cedar(k, { r = 2, h = 3.6, legs = 3.4, tint = PAL.none }) {
    const y = legs + 0.22,
      side = r * 2 + 0.3,
      deep = side + 0.65,
      z = 0.32,
      b = r * 0.68,
      top = y + h,
      cap = r * 0.4;
    trestle(k, r * 0.74, b, legs - 0.26);
    for (const s of [-1, 1]) ibeam(k, [-side / 2, legs - 0.14, s * b], [side / 2, legs - 0.14, s * b], 0.24, 0.16, iron());
    spread(7, side - 0.2, (u) => part(k, u, legs - 0.02, z, 0.09, 0.18, deep, timber({ turn: true, lod: 1 })));
    k.box(0, legs + 0.16, z, side, 0.06, deep, timber({ wet: 0.3 }));
    k.cyl(0, y, 0, r, h, { m: 'stave', c: tint, grime: 0.7 });
    near(k, () => {
      // hoops sit closer where the water pushes harder; their lugs climb round the tank
      for (let i = 0, q = 0.12; q < h - 0.1; i++, q += 0.2 + i * 0.03) {
        const a = 0.9 + i * 0.33;
        disc(k, 0, y + q, 0, r + 0.018, 0.026, iron());
        part(k, sin(a) * (r + 0.03), y + q - 0.035, cos(a) * (r + 0.03), 0.16, 0.09, 0.05, iron({ yaw: a }));
      }
    });
    disc(k, 0, top, 0, r + 0.1, 0.07, timber());
    k.cone(0, top + 0.05, 0, r + 0.18, cap, { m: 'shingle', c: PAL.none });
    capSolid(k, top, r + 0.1, cap, 'wood');
    disc(k, 0, top + cap - 0.06, 0, 0.13, 0.22, galv({ lod: 1 }));
    k.cone(0, top + cap + 0.16, 0, 0.22, 0.12, galv({ lod: 1 }));
    near(k, () => spokes(8, (c, s) => k.beam([0, top + cap + 0.05, 0], [s * (r + 0.17), top + 0.07, c * (r + 0.17)], 0.09, 0.025, timber())));
    risers(k, r, legs - 0.02);
    ladder(k, side / 2 - 0.5, z + deep / 2 + 0.09, 0, y);
    ladder(k, 0, r + 0.13, y, top + 0.1, { solid: false, horns: 0.5 });
  },

  steel(k, { r = 2.1, h = 3.3, legs = 3.3, tint = 0x8fa398 }) {
    const y = legs + 0.21,
      e = r + 0.85,
      b = r * 0.72,
      top = y + h,
      skin = (o) => paint(tint, { grime: 1, ...o }),
      look = { m: 'rust', c: PAL.sootTint };
    trestle(k, r * 0.78, b, legs - 0.3, { s: 0.24 });
    for (const s of [-1, 1]) {
      ibeam(k, [-e, legs - 0.16, s * b], [e, legs - 0.16, s * b], 0.28, 0.18, iron());
      ibeam(k, [s * b, legs + 0.07, -e], [s * b, legs + 0.07, e], 0.18, 0.14, iron({ lod: 1 }));
    }
    k.box(0, y - 0.05, 0, e * 2, 0.05, e * 2, grating());
    k.cyl(0, y, 0, r, h, skin());
    disc(k, 0, y, 0, r + 0.008, h * 0.17, rust());
    disc(k, 0, top - 0.02, 0, r + 0.06, 0.08, rust());
    k.cone(0, top + 0.05, 0, r + 0.02, 0.5, skin({ wet: 0.2 }));
    capSolid(k, top, r, 0.5);
    near(k, () => {
      // lapped plates: three courses, joints staggered like brick
      for (const q of [0.17, 0.45, 0.73]) disc(k, 0, y + h * q, 0, r + 0.014, 0.09, skin());
      for (let i = 0; i < 15; i++) {
        const c = i % 3,
          a = (floor(i / 3) + c * 0.5) * (PI / 2.5);
        part(k, sin(a) * r, y + h * (0.17 + 0.28 * c), cos(a) * r, 0.1, h * 0.28, 0.03, skin({ yaw: a }));
      }
      disc(k, r * 0.45, top + 0.28, 0.3, 0.3, 0.14, rust());
      part(k, r * 0.45, top + 0.42, 0.3, 0.2, 0.05, 0.04, iron()); // manhole
    });
    gauge(k, -r * 0.5, y, r * 0.866 + 0.06, h, -PI / 6);
    risers(k, r, legs - 0.02, rust);
    ladder(k, e - 0.5, e + 0.09, 0, y);
    ladder(k, 0, r + 0.13, y, top + 0.1, { solid: false, horns: 0.5 });
    rail(
      k,
      [
        [e - 0.9, y, e],
        [-e, y, e],
        [-e, y, -e],
        [e, y, -e],
        [e, y, e],
      ],
      look,
    );
  },

  concrete(k, { r = 2.3, h = 2.1, legs = 1.1, tint = PAL.sootTint }) {
    const w = r * 2,
      d = r * 1.6,
      f = d / 2,
      wall = (o) => ({ m: 'panel', c: tint, grime: 1, ...o }),
      top = legs + h;
    for (const i of [-1, 0, 1]) for (const j of [-1, 1]) k.box(i * (w / 2 - 0.35), 0, j * (f - 0.35), 0.44, legs, 0.44, cast({ grime: 1, f: POST }));
    k.box(0, legs, 0, w, h, d, wall());
    k.box(0, top, 0, w + 0.24, 0.14, d + 0.24, cast({ grime: 1, wet: 0.8 }));
    part(k, 0, legs, 0, w + 0.1, 0.2, d + 0.1, cast({ grime: 1 }));
    near(k, () => {
      for (const s of [-0.24, 0.24]) {
        // two hatches, one of them never quite shuts
        part(k, s * w, top + 0.14, -d * 0.1, 0.8, 0.09, 0.8, rust({ wet: 0.4, roll: s > 0 ? 0.05 : 0 }));
        part(k, s * w, top + 0.23, d * 0.02, 0.16, 0.04, 0.03, iron());
      }
      run(
        k,
        [
          [w * 0.36, 0, f + 0.12],
          [w * 0.36, top - 0.3, f + 0.12],
          [w * 0.36, top - 0.3, f - 0.1],
        ],
        0.045,
        galv({ col: false }),
      );
      run(
        k,
        [
          [w * 0.42, 0.25, f + 0.1],
          [w * 0.42, legs + 0.5, f + 0.1],
          [w * 0.42, legs + 0.5, f - 0.1],
        ],
        0.06,
        rust({ col: false }),
      );
      part(k, w * 0.42, 0.02, f + 0.2, 0.5, 0.08, 0.5, cast());
      run(
        k,
        [
          [-w * 0.2, 0, -f - 0.1],
          [-w * 0.2, legs + 0.9, -f - 0.1],
          [-w * 0.2, legs + 0.9, -f + 0.1],
        ],
        0.08,
        rust({ col: false }),
      );
    });
    wheel(k, w * 0.36, 1.05, f + 0.24, 0.1);
    wheel(k, -w * 0.2, 1, -f - 0.24, 0.12, { yaw: PI });
    gauge(k, w * 0.1, legs, f + 0.03, h);
    ladder(k, -w * 0.32, f + 0.16, 0.2, top + 0.1, { solid: false, horns: 0.6 });
  },

  twin(k, { r = 0.86, h = 1.75, legs = 0.4, tint = PAL.none }) {
    const y = legs + 0.05,
      w = r * 4.5,
      feed = (pts) => run(k, pts, 0.03, rust({ col: false }));
    for (const j of [-0.6, 0.6]) {
      part(k, 0, legs - 0.16, j * r, w, 0.16, 0.14, timber());
      for (const i of [-1.9, 0, 1.9]) part(k, i * r, 0, j * r, 0.3, legs - 0.16, 0.3, cast());
    }
    k.box(0, legs, 0, w, 0.05, r * 2.2, timber({ turn: true, wet: 0.3 }));
    k.solid(0, 0, 0, w, legs, r * 2, { s: 'wood' });
    for (const s of [-1, 1])
      k.at([s * r * 1.1, y, 0], 0, () => {
        k.cyl(0, 0, 0, r, h, { m: 'corrugated', c: tint, turn: true, grime: 0.8 });
        k.cone(0, h, 0, r + 0.05, 0.3, galv({ wet: 0.2 }));
        capSolid(k, h, r, 0.28);
        near(k, () => {
          for (const q of [0, h * 0.5, h - 0.05]) disc(k, 0, q, 0, r + 0.012, 0.05, dull());
          disc(k, 0, h + 0.24, 0, 0.2, 0.09, galv());
          feed([
            [0, 0.16, r - 0.02],
            [0, 0.16, r + 0.2],
            [-s * r * 0.55, 0.16, r + 0.2],
          ]);
        });
        wheel(k, 0, 0.3, r + 0.21, 0.07);
      });
    near(k, () => {
      feed([
        [-r * 0.55, y + 0.16, r + 0.2],
        [r * 0.55, y + 0.16, r + 0.2],
      ]);
      feed([
        [0, y + 0.16, r + 0.2],
        [0, 0, r + 0.2],
      ]);
    });
  },
};

/** fn(cos, sin, i) for n directions round the clock. */
function spokes(n, fn, from = 0) {
  for (let i = 0; i < n; i++) {
    const a = from + (i * 2 * PI) / n;
    fn(cos(a), sin(a), i);
  }
}

/** Pipes between a tank on legs and the roof: the lagged riser in the middle, an overflow, and a drain with its wheel. */
function risers(k, r, h, skin = jacket) {
  k.pipe([0, 0, 0], [0, h, 0], 0.17, skin({ lod: 1 }));
  disc(k, 0, 0, 0, 0.3, 0.12, cast({ lod: 1 }));
  run(
    k,
    [
      [-r * 0.52, h, 0],
      [-r * 0.52, 0.5, 0],
      [-r * 0.52 - 0.16, 0.36, 0],
    ],
    0.05,
    rust({ lod: 1, f: POST }),
  );
  near(k, () => {
    for (let y = 0.7; y < h; y += 0.9) disc(k, 0, y, 0, 0.176, 0.035, galv());
    run(
      k,
      [
        [0, 1.05, 0],
        [0, 1.05, 0.34],
        [0, 0, 0.34],
      ],
      0.032,
      rust({ col: false }),
    );
  });
  wheel(k, 0, 1.05, 0.46, 0.1);
}

/** Painted depth board, the kind with a float behind it. */
function gauge(k, x, y, z, h, yaw = 0) {
  k.at([x, y, z], yaw, () =>
    near(k, () => {
      part(k, 0, h * 0.06, 0, 0.27, h * 0.88, 0.02, paint(PAL.dark));
      signBox(k, 'waterMarks', 0, h * 0.07, 0.018, 0.22, h * 0.86, 0.02);
    }),
  );
}

/**
 * Rooftop water tank, the city's signature. kind 'cedar': staves and hoops on a steel frame; 'steel': riveted plate, painted and rusting, with a
 * gallery round it; 'concrete': a squat box on piers; 'twin': two corrugated tanks on a low stand. Options: r, h (of the tank), legs, tint, yaw.
 *   Tall ones: run through underneath, climb the ladder at the corner to the deck (3.6 m), then the tank itself; its roof is a lookout.
 *   A tank of r >= 2 can be wallrun. Concrete: slide under it (1.1 m) or climb it (3.3 m). Twin: climb it (2.3 m).
 */
export function waterTower(k, x, z, { kind = 'cedar', yaw = 0.3, ...o } = {}) {
  k.at([x, 0, z], yaw, () => TANK[kind](k, o));
}

// ---- air: conditioning, ducts, vents --------------------------------------------------------------------------------------------------

/** Upward-blowing fan in a round housing, y = what it sits on. A low step (0.16 m). */
export function fan(k, x, y, z, r, { c = PAL.darkTint, h = 0.16 } = {}) {
  const top = y + h;
  k.cyl(x, y, z, r, h, { m: 'galv', c, f: F.NOWALLRUN | F.NOGRAB });
  disc(k, x, top + 0.001, z, r * 0.94, 0.004, black({ grime: 0 }));
  near(k, () => {
    // blades over the dark well, under a guard of thin spokes
    for (const a of [0, HALF]) part(k, x, top + 0.008, z, r * 1.74, 0.012, r * 0.34, galv({ c: 0x83888c, yaw: a, an: ANIM.spinY, sd: 0.31 }));
    disc(k, x, top + 0.01, z, r * 0.2, 0.035, black());
    for (let i = 0; i < 6; i++) part(k, x, top + 0.05, z, r * 1.98, 0.007, 0.007, galv({ yaw: (i * PI) / 6 }));
    k.ring(x, top + 0.052, z, r * 0.3, galv({ pitch: HALF, t: 0.01 }));
    disc(k, x, top - 0.012, z, r * 1.03, 0.02, { m: 'galv', c });
    if (r > 0.6)
      spokes(12, (p, q, i) => {
        // big ones get a second hoop, as a ring of short bars
        const a = ((i + 1) * PI) / 6;
        k.beam([x + p * r * 0.66, top + 0.054, z + q * r * 0.66], [x + cos(a) * r * 0.66, top + 0.054, z + sin(a) * r * 0.66], 0.01, 0.01, galv());
      });
  });
}

/** The same fan standing up, blowing towards local +Z: split units, wall fans. */
function fanFace(k, x, y, z, r, c = PAL.none) {
  const moulded = (o) => paint(c, o);
  rod(k, [x, y, z - 0.02], [x, y, z + 0.004], r, black({ lod: 1, grime: 0 }));
  near(k, () => {
    for (const a of [0, HALF]) part(k, x, y - r * 0.17, z + 0.006, r * 1.7, r * 0.34, 0.01, galv({ c: 0x83888c, roll: a, an: ANIM.spinZ, sd: 0.4 }));
    k.ring(x, y, z + 0.012, r, moulded({ t: 0.06 }));
    k.ring(x, y, z + 0.035, r * 0.42, moulded({ t: 0.01 }));
    for (let i = 0; i < 4; i++) part(k, x, y - 0.004, z + 0.035, r * 2, 0.008, 0.008, moulded({ roll: (i * PI) / 4 }));
  });
}

/** Grey switch box on a post, with a flexible whip to the machine behind it (-Z). */
function isolator(k, x, z, y = 0.95) {
  near(k, () => {
    part(k, x, 0, z, 0.05, y + 0.3, 0.03, galv());
    part(k, x, y, z + 0.07, 0.24, 0.34, 0.12, paint(PAL.grey, { grime: 0.8 }));
    part(k, x + 0.13, y + 0.14, z + 0.08, 0.03, 0.12, 0.04, paint(PAL.red));
    run(
      k,
      [
        [x, y, z + 0.07],
        [x, 0.16, z + 0.05],
        [x, 0.16, z - 0.35],
      ],
      0.02,
      rubber({ col: false }),
    );
  });
}

/** Big packaged air handler on a steel base: intake hood and coils at one end, access doors, two fans on top. 1.75 m: climb it, run along its back. */
export function airHandler(k, x, z, { yaw = 0, w = 4.2, h = 1.75, d = 2.1, tint = PAL.bone } = {}) {
  stand(k, x, z, yaw, () => {
    const skin = (o) => paint(tint, { grime: 0.8, ...o }),
      f = d / 2,
      b = 0.22,
      H = h - b,
      cut = [-w / 2, -w * 0.14, w * 0.18, w / 2];
    for (const s of [-1, 1]) part(k, 0, 0.06, s * (f - 0.12), w, b - 0.06, 0.14, iron());
    k.solid(0, 0, 0, w, b, d - 0.06, { s: 'metal' });
    k.box(0, b, 0, w, H, d, skin());
    part(k, 0, h, 0, w + 0.08, 0.045, d + 0.08, skin({ wet: 0.6 }));
    for (const s of [-1, 1])
      part(k, (cut[0] + cut[1]) / 2, b + 0.16, s * (f + 0.004), cut[1] - cut[0] - 0.16, H - 0.3, 0.02, { m: 'louvre', c: tint });
    for (const o of [-0.29, 0.02]) fan(k, w * o, h + 0.045, 0, d * 0.34);
    k.at([-w / 2, h - 0.62, 0], -HALF, () => {
      // intake hood on the end wall
      k.wedge(0, 0.06, 0.26, d * 0.84, 0.44, 0.52, skin({ col: false }));
      part(k, 0, 0.03, 0.25, d * 0.8, 0.03, 0.46, dull({ m: 'grate' }));
    });
    near(k, () => {
      for (const s of [-1, 1]) {
        spread(4, w - 0.4, (u) => block(k, u, s * (f - 0.12), 0.24, 0.06, 0.24));
        for (const c of cut) part(k, max(-w / 2 + 0.03, min(w / 2 - 0.03, c)), b, s * (f + 0.006), 0.06, H, 0.025, dull());
        for (let i = 1; i < 3; i++) {
          // doors: a proud panel, two handles, two hinges
          const c = (cut[i] + cut[i + 1]) / 2,
            l = cut[i + 1] - cut[i] - 0.2;
          part(k, c, b + 0.12, s * (f + 0.012), l, H - 0.22, 0.035, skin());
          for (const q of [0.3, 0.72]) {
            part(k, c + l * 0.42, b + H * q, s * (f + 0.045), 0.035, 0.15, 0.035, black());
            part(k, c - l / 2, b + H * q, s * (f + 0.03), 0.05, 0.09, 0.02, galv());
          }
        }
      }
      signBox(k, 'highVoltage', w * 0.02, b + 0.95, f + 0.034, 0.16, 0.22, 0.006);
      run(
        k,
        [
          [w / 2 - 0.3, 0.3, f + 0.16],
          [w / 2 + 0.2, 0.3, f + 0.16],
          [w / 2 + 0.2, 0.3, -f * 0.4],
          [w / 2 - 0.02, 0.3, -f * 0.4],
        ],
        0.028,
        paint(0xc79a3a, { col: false }),
      ); // gas
      disc(k, w / 2 + 0.2, 0.24, 0, 0.1, 0.09, paint(PAL.grey));
      run(
        k,
        [
          [w * 0.1, b, f + 0.05],
          [w * 0.1, 0.08, f + 0.05],
          [w * 0.1, 0.08, f + 0.6],
        ],
        0.02,
        galv({ col: false }),
      );
    });
    k.at([w / 2 + 0.3, 0, -f * 0.5], HALF, () => isolator(k, 0, 0));
  });
}

/** Condensing unit, about 1.15 m: vault it. */
export function condenser(k, x, z, { yaw = 0, s = 1, tint = PAL.bone } = {}) {
  stand(k, x, z, yaw, () => {
    const w = 1.02 * s,
      h = 0.86 * s,
      b = 0.12,
      f = w / 2,
      skin = (o) => paint(tint, { grime: 0.8, ...o });
    k.solid(0, 0, 0, w, b, w, { s: 'metal' });
    k.box(0, b, 0, w - 0.03, h, w - 0.03, { m: 'grate', c: 0x7b8084, grime: 0.9 });
    part(k, 0, b, 0, w - 0.07, h, w - 0.07, black({ grime: 0 }));
    part(k, 0, b + h, 0, w + 0.03, 0.06, w + 0.03, skin({ wet: 0.5 }));
    fan(k, 0, b + h + 0.06, 0, w * 0.41, { c: tint, h: 0.1 });
    near(k, () => {
      for (const o of [-0.36, 0.36]) part(k, o * w, 0, 0, 0.12, 0.08, w * 1.05, timber({ turn: true }));
      part(k, 0, 0.08, 0, w, 0.05, w, skin());
      for (const [i, j] of CORNERS) part(k, i * (f - 0.025), b, j * (f - 0.025), 0.07, h, 0.07, skin());
      for (const y of [0.33, 0.66]) part(k, 0, b + h * y, 0, w - 0.012, 0.018, w - 0.012, skin()); // guard wires
      part(k, f * 0.45, b, f - 0.01, w * 0.5, h, 0.03, skin());
      part(k, f * 0.45, b + h * 0.62, f + 0.008, w * 0.34, 0.1, 0.01, dull()); // service panel, rating plate
      for (const [u, r, m] of [
        [f * 0.45, 0.032, rubber],
        [f * 0.72, 0.012, copper],
      ])
        run(
          k,
          [
            [u, 0.3, f],
            [u, 0.3, f + 0.14],
            [u, 0.06, f + 0.14],
            [u - 0.5, 0.06, f + 0.3],
          ],
          r,
          m({ col: false }),
        );
    });
    k.at([-f - 0.22, 0, -f * 0.4], -HALF, () => isolator(k, 0, 0, 0.8 * s));
  });
}

/**
 * Outdoor half of a split air conditioner, the unit Hong Kong is built of. (x, y, z) = middle of its underside, its back 0.16 m behind.
 * brackets: it hangs on the wall behind it. On a facade it is a step for hands and feet.
 */
export function splitUnit(k, x, y, z, { yaw = 0, s = 1, tint = PAL.bone, brackets = false, solid = true } = {}) {
  k.at([x, y, z], yaw, () => {
    const w = 0.86 * s,
      h = 0.62 * s,
      d = 0.32 * s,
      skin = (o) => paint(tint, { grime: 1, lod: 1, ...o });
    k.box(0, 0.03, 0, w, h, d, skin({ f: F.NOWALLRUN, col: solid }));
    fanFace(k, -w * 0.17, 0.03 + h * 0.5, d / 2 + 0.006, h * 0.4, tint);
    near(k, () => {
      part(k, 0, h + 0.03, 0, w + 0.02, 0.02, d + 0.03, skin());
      part(k, w * 0.37, 0.06, d / 2 + 0.004, w * 0.2, h * 0.88, 0.012, skin());
      part(k, w / 2 + 0.03, 0.1, -d * 0.2, 0.06, 0.26, 0.12, skin());
      rod(k, [w / 2 + 0.03, 0.12, -d * 0.2], [w / 2 + 0.03, -0.3, -d * 0.4], 0.02, jacket());
      for (const q of [-0.3, 0.3]) part(k, w * q, 0, 0, 0.05, 0.04, d + 0.06, black());
      if (brackets)
        for (const q of [-0.32, 0.32]) {
          k.beam([w * q, -0.02, -d / 2 - 0.03], [w * q, -0.02, d / 2], 0.035, 0.035, iron());
          k.beam([w * q, -0.34, -d / 2 - 0.03], [w * q, -0.02, d * 0.35], 0.025, 0.025, iron());
        }
    });
  });
}

/** Rack of split units, cols x rows, now and then a gap. Two rows make a 1.6 m wall to climb, three make 2.4 m. */
export function condenserRack(k, x, z, { yaw = 0, cols = 3, rows = 2, tint = PAL.bone } = {}) {
  stand(k, x, z, yaw, () => {
    const B = 0.98,
      R = 0.78,
      w = cols * B + 0.08,
      d = 0.46,
      e = d * 0.42,
      H = rows * R + 0.05;
    for (let r = 0; r < rows; r++) {
      for (const s of [-1, 1]) k.beam([-w / 2, 0.14 + r * R, s * e], [w / 2, 0.14 + r * R, s * e], 0.045, 0.045, iron());
      for (let c = 0; c < cols; c++)
        if (rows * cols < 4 || k.rand() > 0.1) {
          splitUnit(k, (c - (cols - 1) / 2) * B + jitter(k, 0.02), 0.165 + r * R, jitter(k, 0.02), {
            tint: k.rand() < 0.3 ? PAL.pale : tint,
            solid: false,
          });
        }
    }
    for (let c = 0; c <= cols; c++)
      for (const s of [-1, 1]) part(k, (c - cols / 2) * B, 0.05, s * e, 0.045, H, 0.045, iron({ lod: c % cols ? 2 : 1 }));
    k.solid(0, 0, 0, w, H - 0.02, d, { s: 'metal' });
    near(k, () => {
      spread(2, w - 0.2, (u) => part(k, u, 0, 0, 0.24, 0.05, d + 0.2, timber({ turn: true })));
      part(k, w / 2 + 0.09, 0, -e * 0.5, 0.12, H * 0.9, 0.08, paint(PAL.white, { grime: 1 })); // trunking
      k.cable([-w / 2, 0.5, -d / 2], [w / 2, 0.75, -d / 2], 0.18, rubber({ n: 4, t: 0.025 }));
    });
  });
}

/** What carries a duct or a pipe whose underside is u above the roof: a strut on rubber blocks, or a portal where a runner has to fit under. */
function hanger(k, z, w, u) {
  const e = w / 2 + 0.09;
  if (u < 0.12) return;
  if (u < 1)
    near(k, () => {
      part(k, 0, u - 0.045, z, w + 0.24, 0.045, 0.045, galv());
      for (const s of [-1, 1]) {
        part(k, s * e, 0.05, z, 0.045, u + 0.12, 0.045, galv());
        block(k, s * e, z, 0.3, 0.07, 0.2);
      }
    });
  else {
    k.box(0, u - 0.09, z, w + 0.3, 0.09, 0.09, iron({ f: POST }));
    for (const s of [-1, 1]) {
      k.box(s * e, 0, z, 0.08, u, 0.08, iron({ f: POST }));
      near(k, () => {
        part(k, s * e, 0, z, 0.3, 0.045, 0.3, iron());
        if (u > 1.8) k.beam([s * e, u - 0.45, z], [s * (e - 0.32), u - 0.08, z], 0.04, 0.04, iron());
      });
    }
  }
}

/**
 * Sheet-metal duct through 3D points (the centre line, right angles only), w wide and h deep. Feet under low stretches, portals under high ones.
 *   Low: vault it. Underside at 1.05 m: slide under. Above 2.1 m: run under, tether to it, or run along the top.
 */
export function ductRun(k, pts, { w = 0.8, h = 0.6, tint = PAL.none, ends = true } = {}) {
  const flat = (d) => abs(d[1]) < 0.01,
    skin = (o) => ({ m: 'galv', c: tint, wet: 0.3, turn: true, ...o }),
    turnBy = (p, q) => (flat(p) && flat(q) ? w : h) / 2;
  for (let i = 0, n = pts.length - 1; i < n; i++)
    k.detail(1, () => {
      const a = pts[i],
        d = vsub(pts[i + 1], a),
        L = vlen(d),
        prev = i ? vsub(a, pts[i - 1]) : null,
        next = i + 1 < n ? vsub(pts[i + 2], pts[i + 1]) : null;
      // each stretch fills the corner at its end and the next one starts behind it, so that no two faces share a plane
      const from = prev ? turnBy(prev, d) : 0,
        to = L + (next ? turnBy(next, d) : 0),
        len = to - from,
        up = flat(d) ? [0, 1, 0] : prev && flat(prev) ? prev : (next ?? [0, 0, 1]);
      k.at(a, qLook(d, up), () => {
        const rib = (z) => part(k, 0, -h / 2 - 0.03, z, w + 0.06, h + 0.06, 0.03, dull({ lod: 2 })),
          cap = (z) => part(k, 0, -h / 2 + 0.03, z, w - 0.06, h - 0.06, 0.02, skin());
        k.box(0, -h / 2, (from + to) / 2, w, h, len, skin());
        const m = max(1, round(len / 1.4));
        for (let j = prev ? 1 : 0; j <= m - (next ? 1 : 0); j++) rib(from + (len * j) / m);
        if (next) {
          rib(L - turnBy(next, d));
          rib(to);
        }
        if (ends && !prev) cap(from - 0.012);
        if (ends && !next) cap(to + 0.012);
      });
      if (flat(d))
        between(k, [a[0], a[2]], [pts[i + 1][0], pts[i + 1][2]], () => spread(max(2, round(L / 2.6)), L - 0.9, (z) => hanger(k, z, w, a[1] - h / 2)));
    });
}

/** Duct along floor points [x, z], y = height of its underside. At the default height: vault it (0.95 m). */
export function duct(k, pts, { y = 0.35, w = 0.8, h = 0.6, tint = PAL.none } = {}) {
  ductRun(
    k,
    pts.map(([x, z]) => [x, y + h / 2, z]),
    { w, h, tint },
  );
}

/** Skirt that keeps the rain out where something goes through the roof. */
function curb(k, w, d, h = 0.3) {
  k.box(0, 0, 0, w, h, d, dull({ wet: 0.3 }));
  near(k, () => part(k, 0, 0, 0, w + 0.24, 0.035, d + 0.24, tar()));
}

/**
 * Exhaust or intake hood: a sheet-metal neck out of the roof that turns over and opens downwards, towards local +Z. h = its top: 1.9 m is a climb,
 * 1.35 m or less a vault. steam > 0: somebody is cooking.
 */
export function exhaustHood(k, x, z, { yaw = 0, w = 1.2, h = 1.9, d = 0.8, tint = PAL.none, steam = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    const skin = (o) => ({ m: 'galv', c: tint, wet: 0.3, grime: 0.9, ...o }),
      t = min(0.66, h * 0.42),
      c = t * 0.55,
      nd = d * 0.8,
      out = d * 0.95,
      z1 = nd / 2 + out,
      y = h - t;
    k.at([0, 0, -out / 2], 0, () => {
      curb(k, w + 0.12, nd + 0.12, 0.22);
      k.box(0, 0.22, 0, w, y - 0.22, nd, skin());
      k.solid(0, y, out / 2, w, t, nd + out, { s: 'metal' });
      part(k, 0, y, out / 2, w, t - c, nd + out, skin());
      part(k, 0, h - c, out / 2, w, c, nd + out - c * 2, skin()); // the arch, its shoulders cut off
      k.wedge(0, h - c, -nd / 2 + c / 2, w, c, c, skin({ yaw: PI, col: false }));
      k.wedge(0, h - c, z1 - c / 2, w, c, c, skin({ col: false }));
      part(k, 0, y - 0.18, z1 - 0.29, w, 0.18, 0.58, skin());
      part(k, 0, y - 0.192, z1 - 0.29, w - 0.06, 0.02, 0.52, iron({ m: 'grate' })); // mouth with its bird screen
      near(k, () => {
        for (const q of [0.26, y - 0.05]) part(k, 0, q, 0, w + 0.05, 0.04, nd + 0.05, dull());
        part(k, 0, y - 0.02, nd / 2 + out * 0.4, w + 0.05, t + 0.045, 0.035, dull());
        for (const s of [-1, 1]) k.beam([s * w * 0.42, 0.24, nd / 2 + 0.02], [s * w * 0.42, y - 0.16, z1 - 0.56], 0.035, 0.035, galv());
      });
      if (steam) k.steamVent(0, y - 0.3, z1 - 0.3, 0.4, 3.5, steam);
    });
  });
}

/** Small things that poke out of a roof. Round ones slip past a shoulder, the wide ones are vaults. s scales them. */
const VENT = {
  /** pipe with a rain hat, 0.95 m */
  cap(k, s) {
    k.cyl(0, 0, 0, 0.13 * s, 0.78 * s, galv({ f: POST }));
    k.cone(0, 0.86 * s, 0, 0.27 * s, 0.13 * s, galv());
    near(k, () => {
      k.cone(0, 0, 0, 0.3 * s, 0.42 * s, dull());
      disc(k, 0, 0.5 * s, 0, 0.143 * s, 0.03, dull());
      disc(k, 0, 0.845 * s, 0, 0.27 * s, 0.018, galv());
      spokes(3, (c, q) => part(k, c * 0.12 * s, 0.72 * s, q * 0.12 * s, 0.025, 0.17 * s, 0.025, galv()));
    });
  },
  /** swan-neck pipe, 0.9 m */
  goose(k, s) {
    const r = 0.075 * s;
    run(
      k,
      [
        [0, 0],
        [0, 0.72],
        [0.1, 0.86],
        [0.26, 0.86],
        [0.36, 0.72],
        [0.36, 0.56],
      ].map(([u, y]) => [u * s, y * s, 0]),
      r,
      rust({ f: POST }),
    );
    near(k, () => {
      k.cone(0, 0, 0, 0.24 * s, 0.24 * s, dull());
      rod(k, [0.36 * s, 0.53 * s, 0], [0.36 * s, 0.575 * s, 0], r * 1.25, dull());
    });
  },
  /** spinning ball, 0.95 m */
  turbine(k, s) {
    k.cyl(0, 0, 0, 0.17 * s, 0.5 * s, galv({ f: POST }));
    k.sphere(0, 0.72 * s, 0, 0.25 * s, black({ ry: 0.21 * s }));
    disc(k, 0, 0.93 * s, 0, 0.13 * s, 0.035, galv());
    near(k, () => {
      // fins are flattened spheres through the axis
      k.cone(0, 0, 0, 0.32 * s, 0.3 * s, dull());
      disc(k, 0, 0.47 * s, 0, 0.21 * s, 0.05, galv());
      for (let i = 0; i < 9; i++)
        k.sphere(
          0,
          0.72 * s,
          0,
          0.285 * s,
          galv({ ry: 0.225 * s, rz: 0.012, q: [0, sin((i * PI) / 18), 0, cos((i * PI) / 18)], an: ANIM.spinY, sd: 0.5 }),
        );
    });
  },
  /** spun aluminium dome on a curb, 0.85 m: a vault, or a stepping stone */
  mushroom(k, s) {
    curb(k, 0.7 * s, 0.7 * s);
    disc(k, 0, 0.3, 0, 0.26 * s, 0.22 * s, dull());
    k.sphere(0, 0.52 * s + 0.1, 0, 0.5 * s, galv({ ry: 0.22 * s }));
    disc(k, 0, 0.44 * s + 0.1, 0, 0.51 * s, 0.09, galv());
    k.solid(0, 0.3, 0, 0.72 * s, 0.4 * s, 0.72 * s, { s: 'metal' });
    near(k, () => {
      disc(k, 0, 0.74 * s + 0.09, 0, 0.09 * s, 0.05, dull());
      spokes(3, (c, q) => part(k, c * 0.5 * s, 0.4 * s + 0.09, q * 0.5 * s, 0.05, 0.12, 0.05, dull()), 0.5);
    });
  },
  /** louvred box with a hipped lid, 1.05 m: a vault */
  louvre(k, s) {
    const w = 0.95 * s,
      h = 0.6 * s,
      top = 0.25 + h;
    curb(k, w + 0.08, w + 0.08, 0.25);
    k.box(0, 0.25, 0, w, h, w, { m: 'louvre', c: PAL.pale, grime: 0.9 });
    part(k, 0, top, 0, w + 0.16, 0.05, w + 0.16, galv({ wet: 0.5 }));
    part(k, 0, top + 0.05, 0, w * 0.62, 0.06, w * 0.62, galv({ wet: 0.4 }));
    near(k, () => {
      for (const [i, j] of CORNERS) part(k, i * w * 0.49, 0.25, j * w * 0.49, 0.06, h, 0.06, galv());
    });
  },
  /** plumbing stack in a lead sleeve, 0.45 m */
  stub(k, s) {
    k.cyl(0, 0, 0, 0.065 * s, 0.45 * s, rust({ f: POST }));
    near(k, () => {
      k.cone(0, 0, 0, 0.2 * s, 0.22 * s, dull());
      disc(k, 0, 0.36 * s, 0, 0.082 * s, 0.09 * s, rust());
    });
  },
};
/** Roof vent, kind: 'cap' 'goose' 'turbine' 'mushroom' 'louvre' 'stub'. */
export function vent(k, x, z, kind = 'cap', s = 1) {
  stand(k, x, z, kind === 'louvre' ? 0 : k.rand() * 6.28, () => VENT[kind](k, s));
}

// ---- pipes, power, metering -----------------------------------------------------------------------------------------------------------

/**
 * Lagged and bare pipes side by side from a to b ([x, z]), y = height of their centre line. Both ends bend down into the roof.
 * Low: vault them. y = 1.25 leaves 1.05 m to slide under; above 2.3 they are overhead and portals carry them. runner paints the first one red.
 */
export function pipes(k, a, b, { y = 0.5, r = 0.11, n = 2, runner = false, ends = true } = {}) {
  between(k, a, b, (len) => {
    const gap = r * 2.9,
      w = (n - 1) * gap + r * 2;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * gap,
        R = i % 3 === 2 ? r * 0.7 : r,
        h = len / 2 - (i % 2) * r * 3,
        look = i === 0 && runner ? { m: 'runner', c: PAL.red } : i % 2 ? galv() : jacket();
      run(
        k,
        ends
          ? [
              [x, 0, -h],
              [x, y, -h],
              [x, y, h],
              [x, 0, h],
            ]
          : [
              [x, y, -len / 2],
              [x, y, len / 2],
            ],
        R,
        look,
      );
      near(k, () => {
        if (ends) for (const s of [-1, 1]) k.cone(x, 0, s * h, R * 2.4, R * 2.2, dull());
        spread(max(1, round(len / 4)), len - 2.4, (z) =>
          i % 2 ? flange(k, [x, y, z + i * 0.4], [0, 0, 1], R * 1.5) : rod(k, [x, y, z - 0.03], [x, y, z + 0.03], R * 1.06, dull()),
        );
      });
    }
    spread(max(2, round(len / 2.8)), len - 1.2, (z) => hanger(k, z, w, y - r));
    if (len > 3) wheel(k, -w / 2 - 0.12, y, len * 0.23, 0.11, { yaw: -HALF });
  });
}

/** Pipe bridge from a to b ([x, z]): services on portals with `clear` metres under them. 1.05: slide. 2.1: run. Striped where a head could meet it. */
export function pipeBridge(k, a, b, { clear = 1.05, n = 4, r = 0.1, tape = clear < 1.8 } = {}) {
  pipes(k, a, b, { y: clear + 0.09 + r, r, n });
  if (tape)
    between(k, a, b, (len) => {
      for (const s of [-1, 1]) stripes(k, s * (((n - 1) * r * 2.9) / 2 + r + 0.16), clear - 0.01, 0, len - 1.1, 0.11, HALF);
    });
}

/** Striped board, len long and h high, facing local +Z before yaw. */
function stripes(k, x, y, z, len, h, yaw = 0, c = PAL.yellow, c2 = PAL.black) {
  const n = max(2, round(len / (h * 2.4)));
  k.at([x, y, z], yaw, () => {
    part(k, 0, 0, 0, len, h, 0.02, paint(c, { grime: 0.6 }));
    near(k, () => spread(n, len * (1 - 1 / n), (u) => part(k, u, 0.004, 0, h * 0.9, h - 0.008, 0.026, paint(c2))));
  });
}

/** Water main on concrete cradles, 0.95 m high: vault it, or balance along the top. ends: 'dive' bends into the roof, 'flange' is blanked off. */
export function bigPipe(k, a, b, { r = 0.38, y = r + 0.18, ends = 'dive', skin = 'paint', c = 0x7f9a93, valve = true } = {}) {
  between(k, a, b, (len) => {
    const h = len / 2,
      look = (o) => ({ m: skin, c, grime: 0.9, ...o }),
      joints = max(2, round(len / 3)),
      hoop = (z, R, t, o) => rod(k, [0, y, z - t], [0, y, z + t], R, iron(o)),
      vz = len * 0.16;
    run(
      k,
      ends === 'dive'
        ? [
            [0, 0, -h],
            [0, y, -h],
            [0, y, h],
            [0, 0, h],
          ]
        : [
            [0, y, -h],
            [0, y, h],
          ],
      r,
      look(),
    );
    for (const s of [-1, 1])
      if (ends === 'dive')
        near(k, () => {
          part(k, 0, 0, s * h, r * 3, 0.06, r * 3, cast());
          disc(k, 0, 0.06, s * h, r * 1.2, 0.05, iron());
        });
      else hoop(s * (h + 0.025), r * 1.22, 0.025);
    spread(joints, len * 0.62, (z) => {
      for (const s of [-0.028, 0.028]) hoop(z + s, r * 1.2, 0.022);
    });
    near(k, () => {
      spread(joints, len * 0.62, (z) =>
        spokes(8, (p, q) => rod(k, [p * r * 1.1, y + q * r * 1.1, z - 0.085], [p * r * 1.1, y + q * r * 1.1, z + 0.085], 0.014, rust()), 0.2),
      ); // bolts
      spread(max(2, round(len / 2.6)), len - 1.4, (z) => {
        part(k, 0, 0, z, r * 2.3, y - r * 0.55, 0.32, cast());
        hoop(z, r * 1.03, 0.035);
      });
      if (valve) {
        hoop(vz, r * 1.1, 0.17);
        part(k, 0, y + r * 0.8, vz, 0.24, 0.34, 0.24, iron());
        disc(k, 0, y + r * 0.8 + 0.34, vz, 0.12, 0.03, iron());
      }
    });
    if (valve) k.at([0, y + r + 0.42, vz], FACE_UP, () => wheel(k, 0, 0, 0, 0.24));
  });
}

/** Bundle of conduits lying on the roof along points [x, z]. Too low to trip anyone. */
export function conduits(k, pts, { n = 3, r = 0.022, y = 0.11 } = {}) {
  near(k, () => {
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * r * 3.8; // shifted sideways, square to the average direction at each corner
      run(
        k,
        pts.map(([x, z], j) => {
          const p = pts[max(0, j - 1)],
            q = pts[min(pts.length - 1, j + 1)],
            a = atan2(q[0] - p[0], q[1] - p[1]);
          return [x + cos(a) * o, y, z - sin(a) * o];
        }),
        r,
        (i % 3 === 1 ? rubber : galv)({ col: false }),
      );
    }
    for (let i = 1; i < pts.length; i++)
      between(
        k,
        pts[i - 1],
        pts[i],
        (L) =>
          spread(max(1, round(L / 1.6)), L - 0.8, (z) => {
            block(k, 0, z, n * r * 3.4 + 0.12, y - r, 0.1);
            part(k, 0, y + r * 0.7, z, n * r * 3.4, 0.012, 0.03, galv());
          }),
        2,
      );
  });
}

/** Cable ladder along points [x, z] with a few fat cables in it. y = 0.3: step over it. y >= 2.1: overhead on posts, a line to tether to. */
export function cableTray(k, pts, { y = 0.3, w = 0.4 } = {}) {
  const cables = [
    [-0.36, 0.034, PAL.black],
    [-0.1, 0.026, PAL.black],
    [0.12, 0.03, 0xa86a34],
    [0.38, 0.02, PAL.black],
  ]; // offset, radius, sheath
  for (let i = 1; i < pts.length; i++)
    between(k, pts[i - 1], pts[i], (L) => {
      for (const s of [-1, 1]) part(k, (s * w) / 2, y, 0, 0.018, 0.1, L + w, galv());
      k.solid(0, y, 0, w, 0.1, L + w, { f: y > 0.43 ? RAIL : POST, s: 'metal' });
      near(k, () => {
        spread(max(2, round(L / 0.36)), L, (z) => part(k, 0, y + 0.012, z, w, 0.018, 0.03, galv()));
        cables.forEach(([o, r, c], j) => rod(k, [o * w, y + 0.03 + r, -L / 2], [o * w + (j - 1.5) * 0.02, y + 0.03 + r, L / 2], r, paint(c)));
      });
      spread(max(2, round(L / 3)), L - 0.6, (z) => hanger(k, z, w, y));
    });
}

/** Row of electrical cabinets on a steel plinth, 1.85 m: a wall to climb or to hide behind. Conduits leave through the floor at the back. */
export function cabinets(k, x, z, { yaw = 0, n = 3, tint = 0x9aa3a0, live = true, pw = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    const W = 0.78,
      h = 1.7,
      d = 0.52,
      f = d / 2,
      w = n * W,
      skin = (o) => paint(tint, { grime: 0.9, ...o });
    k.box(0, 0, 0, w + 0.06, 0.12, d + 0.06, iron());
    k.box(0, 0.12, 0, w, h, d, skin());
    part(k, 0, 0.12 + h, 0.02, w + 0.1, 0.045, d + 0.16, skin({ wet: 0.5 }));
    near(k, () => {
      spread(n, w - W, (u, i) => {
        part(k, u, 0.17, f + 0.008, W - 0.05, h - 0.1, 0.03, skin());
        part(k, u + W * 0.36, 0.95, f + 0.035, 0.035, 0.2, 0.035, black());
        part(k, u, i % 2 ? 0.3 : 1.42, f + 0.02, W * 0.55, 0.24, 0.02, { m: 'louvre', c: tint });
        if (i !== 1) signBox(k, 'highVoltage', u - W * 0.1, 0.98, f + 0.026, 0.19, 0.256, 0.006);
        for (const y of [0.4, 1.5]) part(k, u - W * 0.45, y, f + 0.03, 0.03, 0.1, 0.03, galv());
      });
      if (live) {
        // two pilot lamps and a meter on the second door
        const u = W * (n > 1 ? 1.5 - n / 2 : 0);
        part(k, u + 0.14, 1.23, f + 0.024, 0.13, 0.13, 0.012, paint(PAL.dark));
        k.sphere(u - 0.1, 1.3, f + 0.03, 0.013, glow(0x58ff7a, 5, { pw }));
        k.sphere(u, 1.3, f + 0.03, 0.013, glow(PAL.amber, 5, { pw }));
      }
      spread(n * 2, w - 0.5, (u) =>
        run(
          k,
          [
            [u, 0.4, -f - 0.05],
            [u, 0.1, -f - 0.05],
            [u, 0.1, -f - 0.5],
          ],
          0.024,
          galv({ col: false }),
        ),
      );
    });
  });
}

/** Oil transformer with cooling fins and three porcelain bushings, in a low bund. 1.6 m to the lid: climb it if you dare. */
export function transformer(k, x, z, { yaw = 0, s = 1, tint = 0x7c8880 } = {}) {
  stand(k, x, z, yaw, () => {
    const w = 1.5 * s,
      h = 1.25 * s,
      d = 0.9 * s,
      b = 0.18,
      f = d / 2,
      top = b + 0.17 + h,
      skin = (o) => paint(tint, { grime: 1, ...o });
    k.box(0, 0, 0, w + 1.5, b, d + 1.5, cast({ wet: 0.8 }));
    for (const j of [-0.3, 0.3]) part(k, 0, b, j * d, w * 0.9, 0.12, 0.12, iron());
    k.box(0, b + 0.12, 0, w, h, d, skin());
    part(k, 0, b + 0.12 + h, 0, w + 0.1, 0.05, d + 0.1, skin({ wet: 0.5 }));
    for (const j of [-1, 1]) k.box(0, b + 0.3, j * (f + 0.17), w * 0.82, h * 0.74, 0.26, { m: 'corrugated', c: tint, grime: 1, f: F.NOGRAB });
    rod(k, [-w * 0.42, top + 0.52, -d * 0.18], [w * 0.42, top + 0.52, -d * 0.18], 0.17 * s, skin()); // oil conservator
    near(k, () => {
      for (const j of [-1, 1])
        for (const y of [b + 0.36, b + 0.22 + h * 0.72]) rod(k, [-w * 0.4, y, j * (f + 0.17)], [w * 0.4, y, j * (f + 0.17)], 0.05, skin());
      for (const u of [-0.3, 0.3]) part(k, u * w, top, -d * 0.18, 0.08, 0.4, 0.12, iron());
      part(k, w / 2 + 0.14, b + 0.12, 0, 0.28, h * 0.62, 0.5, skin());
      spread(3, w * 0.62, (u) => {
        disc(k, u, top, d * 0.26, 0.045, 0.42, paint(0x6b4032));
        for (let i = 0; i < 5; i++) disc(k, u, top + 0.04 + i * 0.065, d * 0.26, 0.075 - i * 0.006, 0.03, paint(0x7a4a38));
        disc(k, u, top + 0.42, d * 0.26, 0.016, 0.07, copper());
        k.cable([u, top + 0.47, d * 0.26], [w / 2 + 0.14, b + 0.1 + h * 0.62, u * 0.25], -0.1, rubber({ n: 4, t: 0.02 }));
      });
      signBox(k, 'highVoltage', w * 0.28, b + 0.5, f + 0.31, 0.2, 0.27, 0.008);
    });
  });
}

/** Gas or water meters on a wall that faces local +Z, (x, z) on the wall, hanging from a manifold at y. Drawn only: nothing to catch a sleeve on. */
export function meters(k, x, z, { n = 4, y = 1.75, kind = 'gas', yaw = 0 } = {}) {
  const gas = kind === 'gas',
    pipe = (pts, r) =>
      run(
        k,
        pts.map(([u, v]) => [u, v, 0.09]),
        r,
        gas ? paint(0xc79a3a, { col: false, grime: 0.8 }) : copper({ col: false }),
      ),
    w = n * 0.42,
    body = (o) => paint(gas ? PAL.grey : 0x4a6f8c, { grime: 0.9, ...o });
  k.at([x, 0, z], yaw, () =>
    near(k, () => {
      pipe(
        [
          [-w / 2 - 0.35, 0],
          [-w / 2 - 0.35, y],
          [w / 2, y],
        ],
        0.034,
      );
      wheel(k, -w / 2 - 0.35, 0.75, 0.2, 0.08, { c: gas ? PAL.yellow : PAL.blue });
      spread(n, w - 0.42, (u) => {
        pipe(
          [
            [u - 0.09, y],
            [u - 0.09, y - 0.3],
          ],
          0.018,
        );
        pipe(
          [
            [u + 0.09, y - 0.34],
            [u + 0.09, y - 0.16],
            [u + 0.21, y - 0.16],
            [u + 0.21, 0.1],
          ],
          0.016,
        );
        part(k, u, y - 0.03, 0.03, 0.05, 0.06, 0.08, galv());
        if (gas) {
          part(k, u, y - 0.66, 0.12, 0.27, 0.36, 0.2, body());
          part(k, u, y - 0.5, 0.224, 0.17, 0.09, 0.012, paint(PAL.white));
          disc(k, u, y - 0.72, 0.12, 0.08, 0.06, body());
        } else {
          rod(k, [u, y - 0.36, 0.05], [u, y - 0.36, 0.2], 0.1, body());
          rod(k, [u, y - 0.36, 0.2], [u, y - 0.36, 0.206], 0.08, paint(PAL.white));
        }
      });
    }),
  );
}

// ---- heavy plant ----------------------------------------------------------------------------------------------------------------------

/**
 * Induced-draught cooling tower, 3.3 m to the deck: climb it, the deck has room to walk round the fan stack. Steam rises from it (steam: how much);
 * draft > 0 turns that into an updraft of so many m/s.
 */
export function coolingTower(k, x, z, { yaw = 0, w = 3.8, h = 3.3, d = 3.8, tint = 0xa9b3ac, steam = 1, draft = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    const b = 0.42,
      low = h * 0.46,
      r = min(w, d) * 0.29,
      f = d / 2,
      e = w / 2 + 0.24,
      skin = (o) => ({ m: 'corrugated', c: tint, grime: 1, ...o }),
      mains = paint(PAL.pale, { grime: 0.9, f: POST });
    for (const s of [-1, 1]) part(k, 0, 0, s * (f - 0.4), w - 0.3, 0.16, 0.24, iron());
    k.solid(0, 0, 0, w - 0.1, 0.2, d - 0.1, { s: 'metal' });
    k.box(0, 0.16, 0, w, b - 0.16, d, cast({ wet: 0.6 }));
    part(k, 0, b, 0, w - 0.24, low - b, d - 0.24, black());
    k.solid(0, b, 0, w, low - b, d, { s: 'metal' });
    [
      [0, 1, w],
      [1, 0, d],
      [0, -1, w],
      [-1, 0, d],
    ].forEach(([i, j, l], q) =>
      k.at([i * (w / 2 - 0.1), b, j * (f - 0.1)], q * HALF, () =>
        near(k, () => {
          // slanted intake blades, dark behind
          for (let v = 0; v < 6; v++) part(k, 0, 0.05 + (v * (low - b)) / 6, 0.02, l - 0.1, 0.02, 0.24, paint(tint, { pitch: 0.7, grime: 0.6 }));
        }),
      ),
    );
    for (const [i, j] of CORNERS) part(k, i * (w / 2 - 0.07), b, j * (f - 0.07), 0.14, low - b, 0.14, galv());
    k.box(0, low, 0, w, h - low, d, skin());
    part(k, 0, h, 0, w + 0.1, 0.05, d + 0.1, galv({ wet: 0.7 }));
    part(k, 0, low - 0.03, 0, w + 0.06, 0.08, d + 0.06, galv());
    k.cyl(0, h, 0, r + 0.05, 0.62, skin({ f: F.NOWALLRUN }));
    fan(k, 0, h + 0.62, 0, r, { h: 0.12 });
    near(k, () => {
      disc(k, 0, h + 0.3, 0, r + 0.075, 0.05, galv());
      part(k, r + 0.42, h + 0.05, 0, 0.44, 0.34, 0.3, paint(PAL.teal, { grime: 0.9 }));
      rod(k, [0, h + 0.2, 0], [r + 0.3, h + 0.2, 0], 0.03, iron());
    }); // motor
    run(
      k,
      [
        [e, 0, -d * 0.24],
        [e, h + 0.24, -d * 0.24],
        [w / 2 - 0.4, h + 0.24, -d * 0.24],
        [w / 2 - 0.4, h, -d * 0.24],
      ],
      0.13,
      mains,
    );
    run(
      k,
      [
        [e, 0, d * 0.2],
        [e, 0.62, d * 0.2],
        [w / 2 - 0.1, 0.62, d * 0.2],
      ],
      0.15,
      mains,
    );
    flange(k, [e, 1.5, -d * 0.24], [0, 1, 0], 0.19);
    flange(k, [e, 0.3, d * 0.2], [0, 1, 0], 0.21);
    part(k, e, 1.02, -d * 0.24, 0.3, 0.2, 0.3, iron({ lod: 2 }));
    wheel(k, e, 1.12, -d * 0.24 + 0.3, 0.16);
    ladder(k, -w * 0.3, f + 0.16, 0, h, { solid: false, horns: 0.6 });
    if (steam) k.steamVent(0, h + 0.8, 0, r, 9, steam);
    if (draft) k.updraft(0, h + 0.6, 0, r + 0.3, 14, draft);
  });
}

/** Riveted boiler that nobody ever carried down again, 1.75 m to the crown: climb it, there is a flat strip to run along. */
export function boiler(k, x, z, { yaw = 0, len = 3.6, r = 0.76, tint = PAL.none, stack = true } = {}) {
  stand(k, x, z, yaw, () => {
    const y = 0.24 + r,
      h = len / 2,
      top = y + r,
      hot = -h * 0.45,
      shell = (o) => rust({ c: tint, grime: 1, ...o }),
      end = (u, a, b, R, o) => rod(k, [0, u, a], [0, u, b], R, o);
    k.pipe([-h, y, 0], [h, y, 0], r, shell());
    for (const s of [-1, 1]) k.sphere(s * h, y, 0, 0.2, shell({ ry: r * 0.98, rz: r * 0.98 }));
    for (const u of [-0.3, 0.3]) k.box(u * len, 0, 0, 0.3, y - r * 0.5, r * 1.7, cast());
    k.solid(0, y - 0.1, 0, len + 0.2, r + 0.1, r * 0.9, { s: 'metal' }); // the strip
    if (stack) {
      k.cyl(h * 0.62, top - 0.12, 0, 0.17, 1.2, iron({ f: POST }));
      k.cone(h * 0.62, top + 1.2, 0, 0.3, 0.14, iron());
    }
    near(k, () => {
      for (const u of [-0.98, -0.34, 0.34, 0.98]) rod(k, [u * h - 0.06, y, 0], [u * h + 0.06, y, 0], r + 0.014, rust({ c: PAL.darkTint })); // lapped rings and stay bolts
      for (const s of [-1, 1])
        spokes(12, (c, q) =>
          rod(k, [s * (h + 0.05), y + q * r * 0.86, c * r * 0.86], [s * (h + 0.13), y + q * r * 0.86, c * r * 0.86], 0.02, iron()),
        );
      k.at([h + 0.16, y, 0], HALF, () => {
        // firebox door and pressure gauge, on the end that faces +X
        end(-r * 0.24, 0, 0.06, r * 0.42, iron());
        part(k, 0, -r * 0.24 - 0.03, 0.06, r * 0.98, 0.06, 0.03, rust());
        k.ring(0, -r * 0.24, 0.1, 0.09, iron({ t: 0.03 }));
        part(k, r * 0.42, -r * 0.24 - 0.09, 0.03, 0.08, 0.18, 0.05, iron());
        end(r * 0.5, 0, 0.07, 0.11, copper());
        end(r * 0.5, 0.07, 0.076, 0.092, paint(PAL.white));
        part(k, 0.02, r * 0.5 - 0.01, 0.077, 0.075, 0.01, 0.003, black({ roll: 0.7 }));
      });
      run(
        k,
        [
          [hot, top, 0],
          [hot, top + 0.35, 0],
          [hot, top + 0.35, -r - 0.2],
          [hot, 0, -r - 0.2],
        ],
        0.06,
        rust({ col: false }),
      );
      disc(k, hot, top - 0.02, 0, 0.13, 0.06, iron());
      disc(k, hot, top + 0.14, 0, 0.1, 0.12, iron());
      disc(k, 0, top - 0.03, 0, 0.26, 0.09, iron());
      for (const u of [-0.06, 0.06]) disc(k, h * 0.2 + u, top - 0.02, 0, 0.03, 0.26, copper()); // steam dome, safety valves
    });
    wheel(k, hot, top + 0.2, 0.14, 0.12);
    wheel(k, hot, 1, -r - 0.32, 0.1, { yaw: PI });
  });
}

/**
 * Mouth of a ventilation shaft: a big turbine turning slowly over a lit well, under bars that hold a runner. 1.2 m: vault up onto it.
 * draft > 0 blows you up at so many m/s. The light from below is what you see it by, so it wants no other lamp.
 */
export function ventShaft(
  k,
  x,
  z,
  { yaw = 0, w = 3.6, h = 1.2, wall = 'concrete', tint = PAL.pale, c = PAL.lampWarm, i = 0.8, draft = 0, steam = 0.5, pw = 0 } = {},
) {
  stand(k, x, z, yaw, () => {
    const r = w / 2 - 0.32,
      e = w / 2 - 0.15,
      y = h - 0.42,
      rim = (o) => ({ m: wall, c: tint, grime: 0.9, ...o });
    k.box(0, 0, 0, w, y, w, rim()); // the well is a shallow tray on a solid block: light, blades, bars
    for (const s of [-1, 1]) {
      k.box(0, y, s * e, w, 0.42, 0.3, rim({ wet: 0.5 }));
      k.box(s * e, y, 0, 0.3, 0.42, w - 0.6, rim({ wet: 0.5 }));
    }
    disc(k, 0, y + 0.005, 0, r, 0.01, glow(c, i * 0.6, { pw }));
    disc(k, 0, y + 0.02, 0, r * 0.24, 0.2, iron());
    for (const q of [0, 1, 2]) part(k, 0, y + 0.12, 0, r * 1.94, 0.03, r * 0.3, black({ yaw: (q * PI) / 3, an: ANIM.spinYSlow, sd: 0.2 }));
    for (const [a, b] of CORNERS) part(k, a * r * 0.86, y + 0.02, b * r * 0.86, r * 0.47, 0.34, r * 0.47, dull({ yaw: PI / 4 })); // square hole made round
    k.solid(0, h - 0.14, 0, w - 0.4, 0.14, w - 0.4, { s: 'grate' });
    near(k, () => {
      spread(9, r * 1.76, (u) => part(k, u, h - 0.05, 0, 0.022, 0.05, 2 * sqrt(r * r - u * u) + 0.2, iron()));
      for (const u of [-0.45, 0.45]) part(k, 0, h - 0.06, u * r, r * 2, 0.045, 0.03, iron());
    });
    for (const q of [0, 1, 2, 3])
      k.at([0, 0, 0], q * HALF, () => part(k, 0, 0.2, w / 2, w * 0.6, h * 0.42, 0.05, { m: 'louvre', c: PAL.grey, grime: 1 }));
    k.light(0, h + 0.2, 0, c, i, 8, { dir: [0, 1, 0], cone: 250, shadow: false, pw });
    if (steam) k.steamVent(0, h, 0, r * 0.7, 7, steam);
    if (draft) k.updraft(0, h - 0.1, 0, r, 15, draft);
  });
}

// ---- huts, stacks and openings --------------------------------------------------------------------------------------------------------

/** Steel door in its frame on a wall that faces local +Z; (x, y) = middle of the threshold. */
function door(k, x, y, z, { c = PAL.oxblood, w = 0.98, h = 2.08 } = {}) {
  part(k, x, y, z + 0.005, w + 0.2, h + 0.12, 0.09, iron());
  part(k, x, y + 0.02, z + 0.03, w, h, 0.07, paint(c, { grime: 0.8 }));
  near(k, () => {
    // hinges, lever, kick plate, closer
    for (const q of [0.12, 0.5, 0.86])
      rod(k, [x - w / 2 - 0.012, y + h * q, z + 0.07], [x - w / 2 - 0.012, y + h * q + 0.12, z + 0.07], 0.014, dull());
    part(k, x + w * 0.4, y + 0.98, z + 0.068, 0.05, 0.2, 0.012, dull());
    part(k, x + w * 0.35, y + 1.07, z + 0.1, 0.15, 0.022, 0.022, galv());
    part(k, x, y + 0.1, z + 0.067, w * 0.88, 0.24, 0.01, galv({ grime: 0.9 }));
    part(k, x - w * 0.18, y + h - 0.1, z + 0.09, 0.3, 0.07, 0.06, dull());
  });
}

/**
 * Stair hut: the way up to every roof, 3.05 m, so it can be climbed. Steel door under a caged lamp, a small barred window, a rain pipe, an iron ladder
 * on its left side. lit: false leaves lamp and window dead.
 */
export function bulkhead(
  k,
  x,
  z,
  { yaw = 0, w = 3.4, h = 2.9, d = 3.2, wall = 'brick', tint = PAL.none, door: dc = PAL.oxblood, lamp = PAL.lampWarm, lit = true, pw = 0 } = {},
) {
  k.at([x, 0, z], yaw, () => {
    const f = d / 2,
      dx = -w * 0.14,
      wx = w * 0.31,
      px = w / 2 + 0.07,
      trim = (o) => ({ m: 'stone', c: PAL.sootTint, ...o });
    k.box(0, 0, 0, w, h, d, { m: wall, c: tint, grime: 0.85 });
    k.box(0, h, 0, w + 0.26, 0.13, d + 0.26, trim({ wet: 0.4 }));
    k.detail(1, () => {
      part(k, 0, h + 0.13, 0, w + 0.06, 0.02, d + 0.06, tar({ wet: 0.7 }));
      part(k, 0, 0, 0, w + 0.05, 0.16, d + 0.05, tar()); // roofing, turned up at the foot of the walls
      door(k, dx, 0.12, f, { c: dc });
      k.box(dx, 0, f + 0.4, 1.3, 0.12, 0.8, cast({ wet: 0.4 }));
      part(k, wx, 1.32, f + 0.005, 0.66, 0.78, 0.07, trim());
      part(k, wx, 1.27, f + 0.05, 0.78, 0.06, 0.16, trim());
      part(k, wx, 1.39, f + 0.03, 0.52, 0.64, 0.04, lit ? glow(PAL.lampWarm, 0.24, { pw }) : { m: 'glass', c: PAL.dark });
      run(
        k,
        [
          [px, h - 0.1, f - 0.4],
          [px, 0.24, f - 0.4],
          [px, 0.1, f - 0.2],
        ],
        0.045,
        galv({ col: false }),
      );
    });
    near(k, () => {
      for (let i = 0; i < 5; i++) rod(k, [wx - 0.2 + i * 0.1, 1.36, f + 0.07], [wx - 0.2 + i * 0.1, 2.06, f + 0.07], 0.009, iron());
      part(k, wx, 1.7, f + 0.052, 0.52, 0.03, 0.012, iron());
      signBox(k, 'roofAccess', dx + 0.86, 1.55, f + 0.016, 0.34, 0.255, 0.012);
      rod(k, [dx, 2.5, f + 0.02], [dx, h, f + 0.02], 0.012, galv());
      part(k, px, h - 0.16, f - 0.4, 0.16, 0.16, 0.16, galv());
      for (const y of [0.8, 2]) part(k, px - 0.03, y, f - 0.4, 0.08, 0.03, 0.13, dull());
      part(k, 0, h - 0.52, -f - 0.01, 0.5, 0.36, 0.04, { m: 'louvre', c: PAL.pale });
    });
    k.at([-w / 2, 0, -f * 0.35], -HALF, () => ladder(k, 0, 0.16, 0.3, h + 0.13, { solid: false, horns: 0.7 }));
    wallLamp(k, dx, 2.44, f + 0.02, { c: lamp, i: lit ? 1.1 : 0, pw });
  });
}

/** Lift machine room: a taller hut with louvres, a stair to its door and a lifting beam at the back. 3.95 m, the highest wall that can still be climbed; the long sides are wallruns. */
export function machineRoom(
  k,
  x,
  z,
  { yaw = 0, w = 5.4, h = 3.8, d = 4.2, wall = 'stucco', tint = PAL.sand, door: dc = PAL.navy, lamp = PAL.lampNeutral, lit = true, pw = 0 } = {},
) {
  k.at([x, 0, z], yaw, () => {
    const f = d / 2,
      dx = w * 0.24,
      y = 0.76,
      bx = -w * 0.1,
      look = { m: 'rust', c: PAL.sootTint };
    k.box(0, 0, 0, w, h, d, { m: wall, c: tint, grime: 1 });
    k.box(0, h, 0, w + 0.24, 0.14, d + 0.24, cast({ c: PAL.sootTint, wet: 0.5 }));
    k.detail(1, () => {
      part(k, 0, h + 0.14, 0, w + 0.04, 0.02, d + 0.04, { m: 'gravel', c: PAL.none, wet: 0.6 });
      door(k, dx, y, f, { c: dc });
      k.box(dx, y - 0.06, f + 0.55, 1.3, 0.06, 1.1, grating());
      for (const u of [-0.6, 0.6]) k.box(dx + u, 0, f + 1.02, 0.08, y - 0.06, 0.08, iron({ f: POST }));
      stairs(k, [dx - 1.7, 0, f + 0.55], [dx - 0.65, y, f + 0.55], { w: 0.9, rails: 'r' });
      rail(
        k,
        [
          [dx + 0.65, y, f + 0.05],
          [dx + 0.65, y, f + 1.1],
          [dx - 0.65, y, f + 1.1],
        ],
        look,
      );
      part(k, -w * 0.25, 1.5, f + 0.012, 1.3, 1.5, 0.06, { m: 'louvre', c: PAL.pale, grime: 0.9 });
      part(k, -w * 0.25, 1.44, f + 0.03, 1.44, 0.06, 0.12, cast());
      ibeam(k, [bx, h - 0.4, -f - 1.1], [bx, h - 0.4, 0], 0.26, 0.15, iron({ col: true, f: F.NOWALLRUN }));
      run(
        k,
        [
          [-w / 2 - 0.08, h - 0.2, f - 0.5],
          [-w / 2 - 0.08, 0.1, f - 0.5],
        ],
        0.05,
        galv({ col: false }),
      );
    });
    near(k, () => {
      k.at([w / 2, 1.9, -d * 0.1], HALF, () => {
        part(k, 0, -0.42, 0, 0.95, 0.95, 0.09, dull());
        fanFace(k, 0, 0.05, 0.05, 0.36, PAL.grey);
      });
      rod(k, [bx, h - 0.55, -f - 0.95], [bx, h - 1.15, -f - 0.95], 0.012, iron());
      k.ring(bx, h - 1.24, -f - 0.95, 0.09, iron({ t: 0.05 }));
      signBox(k, 'highVoltage', dx - 0.86, y + 1.35, f + 0.012, 0.3, 0.4, 0.012);
      run(
        k,
        [
          [dx, y + 2.46, f + 0.02],
          [dx, h - 0.3, f + 0.02],
          [dx - w * 0.3, h - 0.3, f + 0.02],
        ],
        0.013,
        galv({ col: false }),
      );
    });
    k.at([-w / 2, 0, -f * 0.3], -HALF, () => ladder(k, 0, 0.16, 0.3, h + 0.14, { solid: false, horns: 0.7 }));
    wallLamp(k, dx, y + 2.36, f + 0.02, { c: lamp, i: lit ? 0.9 : 0, pw });
  });
}

/** Brick stack with a corbelled head and clay pots, 2.2 m: a climb. h = 0.8 with pots: 0 makes a vault. The pots are as solid as the rest. */
export function chimney(k, x, z, { yaw = 0, w = 1.5, d = 0.8, h = 2.2, wall = 'brick', tint = PAL.warmTint, pots = 2 } = {}) {
  stand(k, x, z, yaw, () => {
    const brick = (o) => ({ m: wall, c: tint, grime: 1, ...o }),
      clay = (o) => ({ m: 'stucco', c: PAL.terracotta, grime: 0.9, ...o });
    k.box(0, 0, 0, w, h, d, brick());
    [0.07, 0.13].forEach((e, i) => part(k, 0, h - 0.32 + i * 0.15, 0, w + e * 2, 0.17, d + e * 2, brick()));
    k.box(0, h, 0, w + 0.2, 0.1, d + 0.2, { m: 'stone', c: PAL.sootTint, wet: 0.3 });
    if (pots) k.solid(0, h + 0.1, 0, w * 0.86, 0.5, 0.36, { s: 'tile', f: F.NOWALLRUN });
    spread(pots, w * 0.8 * (1 - 1 / max(1, pots)), (p, i) => {
      const t = 0.42 + ((i * 7) % 3) * 0.07;
      disc(k, p, h + 0.1, 0, 0.14, t, clay());
      near(k, () => {
        disc(k, p, h + 0.1, 0, 0.18, 0.07, clay());
        disc(k, p, h + 0.06 + t, 0, 0.17, 0.06, clay());
        disc(k, p, h + 0.121 + t, 0, 0.12, 0.004, black());
      });
    });
    near(k, () => {
      part(k, 0, 0, 0, w + 0.05, 0.24, d + 0.05, dull());
      part(k, 0, 0, 0, w + 0.3, 0.04, d + 0.3, tar());
      part(k, 0, h + 0.1, 0, w * 0.94, 0.05, d * 0.8, cast()); // lead apron, mortar cap
      for (const y of [0.45, 0.72]) part(k, 0, h * y, 0, w + 0.014, 0.05, d + 0.014, iron());
    });
  });
}

/** Ridge skylight on a curb, lit by the rooms below; no two panes are equally clean, one or two have been boarded up. 0.95 m: vault up onto it, the glass holds. */
export function skylight(k, x, z, { yaw = 0, w = 4, d = 2, glow: e = 0.5, c = PAL.lampSoft, pw = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    const b = 0.42,
      t = d * 0.27,
      L = hypot(t, d / 2),
      a = atan2(t, d / 2),
      n = max(2, round(w / 0.75)),
      W = (w - 0.12) / n,
      bar = (o) => paint(PAL.dark, { grime: 0.4, ...o });
    const glass = (q) =>
      e <= 0 || q < 0.1
        ? { m: 'glass', c: PAL.dark }
        : q < 0.16
          ? { m: 'ply', c: PAL.darkTint, wet: 0.3 }
          : glow(c, e * (0.14 + 0.5 * q * q), { pw });
    k.box(0, 0, 0, w, b, d, cast({ c: PAL.pale, grime: 0.9 }));
    part(k, 0, b - 0.06, 0, w + 0.08, 0.07, d + 0.08, dull());
    for (const s of [-1, 1])
      k.at([0, b + t / 2, (s * d) / 4], [sin((s * a) / 2), 0, 0, cos(a / 2)], () => {
        k.solid(0, -0.02, 0, w - 0.08, 0.03, L, { s: 'glass' });
        for (let i = 0; i < n; i++)
          for (const v of [-1, 1]) part(k, (i - (n - 1) / 2) * W, -0.02, v * L * 0.25, W - 0.02, 0.03, L * 0.48, glass(k.rand()));
        for (let i = 0; i <= n; i++) part(k, (i - n / 2) * W, -0.02, 0, 0.045, 0.06, L, bar({ lod: i % n ? 2 : 1 }));
        part(k, 0, -0.015, 0, w - 0.1, 0.05, 0.035, bar());
      });
    part(k, 0, b + t - 0.02, 0, w, 0.07, 0.13, bar());
    for (const s of [-1, 1])
      for (const [y, q] of [
        [0, 0.8],
        [0.33, 0.48],
        [0.66, 0.16],
      ])
        part(k, s * (w / 2 - 0.05), b + t * y, 0, 0.05, t * 0.34, d * q, dull()); // gable ends
    if (e > 0) k.light(0, b + t + 0.3, 0, c, e, 8, { dir: [0, 1, 0], cone: 260, shadow: false, pw }); // upwards and sideways, never back onto its own glass
  });
}

/** Roof hatch with its lid up and light coming out, or shut. The curb (0.38 m) is a step, the open lid a small wall to stay clear of. */
export function hatch(k, x, z, { yaw = 0, open = true, c = PAL.lampWarm, i = 0.5, pw = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    const w = 0.96,
      lid = (o) => paint(PAL.pale, { grime: 0.9, ...o });
    k.box(0, 0, 0, w, 0.36, w, dull());
    part(k, 0, 0.33, 0, w + 0.08, 0.05, w + 0.08, galv());
    if (!open) {
      k.box(0, 0.38, 0, w + 0.1, 0.05, w + 0.1, lid({ wet: 0.5 }));
      near(k, () => {
        part(k, 0, 0.43, 0.3, 0.2, 0.05, 0.04, black());
        part(k, 0, 0.4, 0.54, 0.12, 0.05, 0.03, iron());
      });
      return;
    }
    part(k, 0, 0.375, 0, w - 0.1, 0.012, w - 0.1, glow(c, i * 0.7, { pw }));
    k.box(0, 0.38, -w / 2 - 0.03, w + 0.1, 0.95, 0.06, lid({ pitch: -0.12, f: F.NOWALLRUN }));
    near(k, () => {
      // stays, handrails, insulation inside the lid
      for (const s of [-1, 1]) {
        rod(k, [s * 0.4, 0.4, 0.05], [s * 0.42, 1.02, -0.5], 0.012, galv());
        rod(k, [s * 0.18, 0.2, 0.4], [s * 0.18, 1.15, 0.4], 0.016, galv());
      }
      part(k, 0, 0.6, -0.42, 0.5, 0.5, 0.02, { m: 'canvas', c: PAL.grey, pitch: -0.12 });
    });
    k.light(0, 0.75, 0.1, c, i, 6, { dir: [0, 1, 0.1], cone: 150, halo: 0.8, pw });
  });
}

/** Cast-iron roof drain under its dome. Water stands round it, and so does the light. */
export function drain(k, x, z) {
  stand(k, x, z, 0, () =>
    near(k, () => {
      disc(k, 0, 0, 0, 0.24, 0.032, iron());
      k.sphere(0, 0.04, 0, 0.13, iron({ ry: 0.09 }));
      for (const a of [0, 1, 2]) k.ring(0, 0.04, 0, 0.13, iron({ yaw: (a * PI) / 3, t: 0.02 }));
    }),
  );
}

/** Rain pipe down a wall that faces local +Z, from a scupper at y1 to y0: hopper head, brackets, an elbow at the foot. Drawn only. */
export function downpipe(k, x, z, y0, y1, { m = 'galv', c = PAL.none, r = 0.055 } = {}) {
  k.detail(1, () => {
    part(k, x, y1 - 0.34, z + 0.13, 0.36, 0.34, 0.24, { m, c, grime: 0.9 });
    part(k, x, y1 - 0.44, z + 0.11, 0.22, 0.12, 0.18, { m, c });
    run(
      k,
      [
        [x, y1 - 0.4, z + 0.1],
        [x, y0 + 0.2, z + 0.1],
        [x, y0 + 0.08, z + 0.26],
      ],
      r,
      { m, c, col: false },
    );
    near(k, () => {
      part(k, x, y1 - 0.02, z + 0.02, 0.3, 0.16, 0.1, black()); // the mouth of the scupper
      for (let y = y0 + 0.8; y < y1 - 0.7; y += 1.9) {
        part(k, x, y, z + 0.06, 0.18, 0.045, 0.14, { m, c });
        disc(k, x, y + 0.9, z + 0.1, r * 1.2, 0.08, { m, c });
      }
    });
  });
}

// ---- stairs, platforms, catwalks ------------------------------------------------------------------------------------------------------

/** Steel stair from the foot a to the head b, w wide. It collides as a ramp, so it never breaks a stride; stay under 42 degrees. rails: 'l' and 'r' as you climb. */
export function stairs(k, a, b, { w = 1, rails = 'lr', c = PAL.sootTint } = {}) {
  const d = vsub(b, a),
    L = hypot(d[0], d[2]),
    n = max(2, round(d[1] / 0.19)),
    rise = d[1] / n,
    go = L / n;
  k.at(a, atan2(d[0], d[2]), () =>
    k.detail(1, () => {
      // +Z climbs
      for (const s of [-1, 1]) k.beam([(s * w) / 2, rise * 0.4, -go * 0.5], [(s * w) / 2, d[1] - rise * 0.4, L - go * 0.4], 0.045, 0.24, rust({ c }));
      k.ramp([0, 0, -go], [0, d[1], L - go], w - 0.04, 0.03, iron({ m: 'grate' }));
      near(k, () => {
        for (let i = 0; i < n; i++) part(k, 0, rise * (i + 1) - 0.035, go * (i + 0.45), w - 0.05, 0.035, go * 1.12, grating({ wet: 0.2 }));
      });
      for (const [side, s] of [
        ['l', 1],
        ['r', -1],
      ])
        if (rails.includes(side))
          rail(
            k,
            [
              [(s * w) / 2, rise, 0],
              [(s * w) / 2, d[1], L - go * 0.5],
            ],
            { m: 'rust', c, toe: false },
          );
    }),
  );
}

/** Grating floor on steel legs, its surface at h. rails: sides with a handrail out of 'nesw' (n is local -Z). h up to 2.4: jump and pull up. 1.3: slide under. */
export function platform(k, x, z, { yaw = 0, w = 3, d = 2.4, h = 2.3, rails = 'new', c = PAL.sootTint } = {}) {
  stand(k, x, z, yaw, () => {
    const a = w / 2,
      b = d / 2,
      look = (o) => rust({ c, ...o }),
      cols = max(2, round(w / 3) + 1),
      side = {
        n: [
          [-a, h, -b],
          [a, h, -b],
        ],
        e: [
          [a, h, -b],
          [a, h, b],
        ],
        s: [
          [a, h, b],
          [-a, h, b],
        ],
        w: [
          [-a, h, b],
          [-a, h, -b],
        ],
      };
    k.box(0, h - 0.05, 0, w, 0.05, d, grating({ wet: 0.3 }));
    for (const s of [-1, 1]) {
      part(k, 0, h - 0.21, s * (b - 0.04), w, 0.18, 0.08, look());
      part(k, s * (a - 0.04), h - 0.21, 0, 0.08, 0.18, d, look());
    }
    spread(cols, w - 0.16, (u) => {
      for (const v of [0.08 - b, b - 0.08]) {
        k.box(u, 0, v, 0.1, h - 0.2, 0.1, look({ f: POST }));
        near(k, () => {
          part(k, u, 0, v, 0.28, 0.045, 0.28, look());
          if (h > 2.2) for (const q of [-1, 1]) if (abs(u + q * 0.4) < a) k.beam([u, h - 0.6, v], [u + q * 0.38, h - 0.2, v], 0.045, 0.045, look());
        });
      }
    });
    near(k, () => spread(max(1, round(w / 1.1)), w * 0.8, (u) => part(k, u, h - 0.17, 0, 0.05, 0.12, d, look())));
    for (const s of rails) rail(k, side[s], { m: 'rust', c });
  });
}

/** Catwalk between two roofs, from a to b ([x, y, z], y = walking surface), on a pair of shallow trusses. rails: 'l', 'r', 'lr' or ''. Run over it, tether to it from below. */
export function catwalk(k, a, b, { w = 1.1, rails = 'lr', c = PAL.sootTint } = {}) {
  const d = vsub(b, a),
    L = vlen(d),
    n = max(2, round(L / 1.5)),
    look = (o) => rust({ c, ...o }),
    truss = L > 7,
    D = 0.6;
  k.at(a, qLook(d), () => {
    k.box(0, -0.05, L / 2, w, 0.05, L, grating({ wet: 0.3 }));
    for (const s of [-1, 1]) part(k, (s * w) / 2, -0.17, L / 2, 0.06, 0.17, L, look());
    if (truss) {
      k.solid(0, -D, L / 2, w, D - 0.05, L * 0.88, { s: 'metal', f: F.NOWALLRUN });
      const at = (i) => L * (0.06 + (0.88 * i) / n);
      for (const s of [-w / 2, w / 2]) {
        k.beam([s, -D, at(0)], [s, -D, at(n)], 0.06, 0.06, look());
        k.detail(1, () => {
          for (let i = 0; i < n; i++) k.beam([s, i % 2 ? -D : -0.1, at(i)], [s, i % 2 ? -0.1 : -D, at(i + 1)], 0.035, 0.035, look());
        });
      }
    }
    near(k, () => {
      for (const e of [0.12, L - 0.12]) part(k, 0, -0.2, e, w + 0.34, 0.03, 0.24, look());
      for (let i = 1; i < n; i++) part(k, 0, -0.13, (L * i) / n, w, 0.07, 0.05, look());
    });
    for (const [side, s] of [
      ['l', 1],
      ['r', -1],
    ])
      if (rails.includes(side))
        rail(
          k,
          [
            [(s * w) / 2, 0, 0],
            [(s * w) / 2, 0, L],
          ],
          { m: 'rust', c },
        );
  });
}

/** Iron fire escape down a wall that faces local +Z, floors from the roof downwards, a gooseneck ladder over the parapet. Land on it, drop from floor to floor. */
export function fireEscape(k, x, z, { floors = 5, floorH = 3.35, w = 4.2, d = 1.1 } = {}) {
  const e = w / 2,
    look = { m: 'rust', c: PAL.sootTint, h: 0.95, toe: false, every: 2.1 };
  for (let i = 1; i <= floors; i++)
    k.at([x, -i * floorH + 0.6, z], 0, () => {
      const s = i % 2 ? 1 : -1,
        a = [s * w * 0.3, 0, d * 0.55],
        b = [-s * w * 0.24, -floorH, d * 0.55];
      k.box(0, -0.04, d / 2, w, 0.05, d, iron({ m: 'grate', wet: 0.2 }));
      part(k, 0, -0.1, d, w, 0.12, 0.05, iron());
      rail(
        k,
        [
          [-e, 0.01, 0.05],
          [-e, 0.01, d],
          [e, 0.01, d],
          [e, 0.01, 0.05],
        ],
        look,
      );
      k.detail(1, () => {
        for (const q of [-0.42, 0.42]) k.beam([q * w, -0.08, d], [q * w, -0.85, 0.02], 0.045, 0.045, iron());
        if (i < floors)
          for (const o of [-0.26, 0.26]) {
            k.beam(vadd(a, [0, 0, o]), vadd(b, [0, 0, o]), 0.03, 0.15, iron());
            near(k, () => rod(k, vadd(a, [0, 0.85, o]), vadd(b, [0, 0.85, o]), 0.014, iron()));
          }
      });
      near(k, () => {
        spread(13, w * 0.92, (u) => k.beam([u, 0.02, d], [u, 0.94, d], 0.014, 0.014, iron()));
        for (const q of [-0.42, 0, 0.42]) part(k, q * w, -0.09, d / 2, 0.05, 0.05, d, iron());
        if (i < floors) for (let j = 1; j < 14; j++) part(k, ...vlerp(a, b, j / 14), 0.21, 0.02, 0.5, iron());
      });
    });
  k.at([x - w * 0.34, 0, z + 0.1], 0, () =>
    k.detail(1, () => {
      for (const s of [-0.2, 0.2])
        run(
          k,
          [
            [s, -floorH + 0.6, 0],
            [s, 1.7, 0],
            [s, 1.9, -0.25],
            [s, 1.7, -0.5],
            [s, 0, -0.55],
          ],
          0.018,
          iron({ col: false }),
        );
      near(k, () => {
        for (let y = -floorH + 0.9; y < 1.7; y += 0.32) rod(k, [-0.2, y, 0], [0.2, y, 0], 0.011, iron());
      });
    }),
  );
}

// ---- masts, aerials, dishes -----------------------------------------------------------------------------------------------------------

/** Obstruction light: a red jar on a foot, slowly blinking. It carries no k.light, because baked lamps cannot blink. */
function beacon(k, x, y, z, s = 1) {
  disc(k, x, y, z, 0.05 * s, 0.05 * s, black());
  disc(k, x, y + 0.05 * s, z, 0.062 * s, 0.13 * s, glow(0xff2a1a, 9, { an: ANIM.blink, lod: 0 }));
  disc(k, x, y + 0.18 * s, z, 0.05 * s, 0.02 * s, black());
}

/** Yagi aerial along local X at (0, y, 0): boom, elements, a folded dipole. */
function yagi(k, y, l = 1.7, w = 0.56) {
  const n = round(l / 0.21);
  k.beam([-l / 2, y, 0], [l / 2, y, 0], 0.022, 0.022, galv());
  near(k, () => {
    spread(n, l * 0.96, (u, i) => {
      const q = w * (1 - (i / n) * 0.55);
      rod(k, [u, y + 0.012, -q], [u, y + 0.012, q], 0.005, galv());
    });
    part(k, -l * 0.3, y - 0.06, 0, 0.07, 0.06, 0.05, black());
  });
}

/** Television aerial, or two on one pole, on a tripod foot. Thin enough to brush past. */
export function aerial(k, x, z, h = 3.2, { n = 2 } = {}) {
  stand(k, x, z, k.rand() * 6.28, () => {
    rod(k, [0, 0, 0], [0, h, 0], 0.021, galv());
    yagi(k, h - 0.22);
    if (n > 1) k.at([0, 0, 0], 1.1, () => yagi(k, h - 0.85, 1.1, 0.34));
    near(k, () => {
      spokes(3, (c, s) => {
        rod(k, [c * 0.5, 0, s * 0.5], [0, 0.95, 0], 0.013, galv());
        part(k, c * 0.5, 0, s * 0.5, 0.18, 0.07, 0.18, cast());
      });
      run(
        k,
        [
          [0.03, h - 0.3, 0.02],
          [0.035, 1.6, 0.03],
          [0.1, 0.05, 0.12],
          [1.3, 0.04, 0.5],
        ],
        0.007,
        rubber({ col: false }),
      );
    });
  });
}

/** Satellite dish of radius r on a short pole, looking along local +Z and up by tilt. Small ones you brush past; one of r > 0.8 is a thing to run round. */
export function dish(k, x, z, { r = 0.55, yaw = 0, tilt = 0.55, tint = PAL.pale, y = r + 0.5 } = {}) {
  stand(k, x, z, yaw, () => {
    const back = -r * 0.3,
      skin = (o) => paint(tint, { grime: 0.8, ...o });
    k.pipe([0, 0, back], [0, y, back], 0.03 + r * 0.03, galv({ f: POST }));
    k.at([0, y, 0], [-sin(tilt / 2), 0, 0, cos(tilt / 2)], () => {
      k.sphere(0, 0, 0, r, skin({ rz: r * 0.2 }));
      rod(k, [0, 0, 0], [0, 0, r * 0.17], r * 0.985, skin());
      k.ring(0, 0, r * 0.17, r * 0.95, skin({ t: 0.05 }));
      if (r > 0.8) k.solid(0, -r * 0.7, 0, r * 1.4, r * 1.4, r * 0.3, { f: F.NOWALLRUN | F.NOGRAB, s: 'metal' });
      near(k, () => {
        // feed arms and the receiver in the focus
        for (const a of [-HALF, 0.55, 2.59]) rod(k, [cos(a) * r * 0.86, sin(a) * r * 0.86, r * 0.17], [0, 0, r * 0.98], 0.007 + r * 0.004, galv());
        rod(k, [0, 0, r * 0.86], [0, 0, r * 1.08], 0.03 + r * 0.02, paint(PAL.grey));
      });
    });
    near(k, () => {
      part(k, 0, 0, back, 0.3 + r * 0.4, 0.05, 0.3 + r * 0.4, galv());
      part(k, 0, y - 0.1, -r * 0.2, 0.12 + r * 0.1, 0.2, 0.14 + r * 0.1, dull());
      run(
        k,
        [
          [0.03, y - 0.15, back],
          [0.05, 0.05, back],
          [0.5, 0.04, -r - 0.4],
        ],
        0.008,
        rubber({ col: false }),
      );
    });
  });
}

/** A family of dishes on one ballasted frame, all looking at the same piece of sky: n small ones beside a big one of radius r. */
export function dishCluster(k, x, z, { yaw = 0, n = 3, r = 1.15 } = {}) {
  stand(k, x, z, yaw, () => {
    for (const s of [-1, 1]) {
      part(k, 0, 0.1, s * 0.62, 3.9, 0.08, 0.08, galv());
      part(k, s * 1.6, 0.02, 0, 0.08, 0.08, 1.5, galv());
    }
    near(k, () => {
      for (const [i, j] of CORNERS) for (const q of [0, 0.42]) part(k, i * (1.75 - q), 0.18, j * 0.62, 0.39, 0.19, 0.19, cast({ grime: 0.8 }));
    }); // ballast: nobody drills through a dry roof
    dish(k, -0.75, 0, { r, y: r + 0.35 });
    for (let i = 0; i < n; i++)
      dish(k, 0.75 + (i % 2) * 0.72, (i - (n - 1) / 2) * 0.62, {
        r: 0.34 + (i % 3) * 0.09,
        yaw: (i - 1) * 0.12,
        y: 0.95 + (i % 2) * 0.45,
        tint: i % 3 ? PAL.pale : PAL.grey,
      });
    cabinets(k, 0.4, -1.15, { yaw: PI, n: 1, tint: PAL.pale });
  });
}

/** Lattice between two square ends: chords, then rungs and zigzag diagonals on the faces in `sides`. a, b: centres; s, h: width and depth; bay: length of one panel. */
function lattice(k, a, b, s, { h = s, bay = s, chord = 0.1, web = 0.05, look = iron, sides = [0, 1, 2, 3], rungLod = 2, webLod = 1 } = {}) {
  k.at(a, qLook(vsub(b, a)), () => {
    const L = vlen(vsub(b, a)),
      n = max(1, round(L / bay)),
      at = (c, z) => [(CORNERS[c % 4][0] * s) / 2, (CORNERS[c % 4][1] * h) / 2, z];
    for (let c = 0; c < 4; c++) {
      const [u, v] = at(c, 0);
      part(k, u, v - chord / 2, L / 2, chord, chord, L, look());
    }
    for (const c of sides)
      for (let i = 0; i < n; i++) {
        const z = (L * i) / n,
          q = i % 2;
        k.beam(at(c + q, z), at(c + 1 - q, z + L / n), web, web, look({ lod: webLod }));
        k.beam(at(c, z), at(c + 1, z), web, web, look({ lod: rungLod }));
      }
  });
}

/**
 * Guyed lattice mast with a blinking red lamp, drum aerials and whips: the thing you steer by at night. h 10 to 24 m. Tether to the mast and swing round it.
 * reach: how far out the guys are anchored.
 */
export function mast(k, x, z, { yaw = 0, h = 15, reach = h * 0.42, drums = 2 } = {}) {
  stand(
    k,
    x,
    z,
    yaw,
    () => {
      const s = 0.42,
        e = s / 2,
        look = (o) => dull(o),
        levels = h > 13 ? [0.5, 0.94] : [0.9],
        whips = [0.45, 0.62, 0.8];
      k.box(0, 0, 0, 0.9, 0.22, 0.9, cast({ lod: 1 }));
      lattice(k, [0, 0.22, 0], [0, h, 0], s, { bay: 0.62, chord: 0.05, web: 0.022, look, webLod: 2 });
      k.solid(0, 0.2, 0, s, h - 0.2, s, { f: POST, s: 'metal' });
      spokes(
        4,
        (c, q) => {
          // guys on four sides, each anchor holding every level
          k.box(c * reach, 0, q * reach, 0.7, 0.3, 0.7, cast({ lod: 1 }));
          near(k, () => k.ring(c * reach, 0.36, q * reach, 0.07, iron({ yaw: -atan2(q, c), t: 0.05 })));
          for (const v of levels) k.beam([c * reach, 0.36, q * reach], [c * e, h * v, q * e], 0.016, 0.016, iron({ lod: 1 }));
        },
        PI / 4,
      );
      rod(k, [0, h, 0], [0, h + 1.9, 0], 0.025, galv());
      beacon(k, 0.12, h, 0.12, 1.5);
      near(k, () => {
        for (const v of whips) {
          rod(k, [e, h * v, 0.1], [e + 0.42, h * v, 0.1], 0.016, galv());
          rod(k, [e + 0.42, h * v - 0.3, 0.1], [e + 0.42, h * v + 1.15, 0.1], 0.012, paint(PAL.pale));
        }
      });
      for (let i = 0; i < drums; i++)
        k.at([0, h * (0.66 + i * 0.13), 0], 0.7 + i * 2.2, () =>
          k.detail(1, () => {
            const R = 0.36 - i * 0.07;
            rod(k, [0, 0, e + 0.08], [0, 0, e + 0.4], R, paint(PAL.pale));
            rod(k, [0, 0, e + 0.4], [0, 0, e + 0.405], R - 0.03, jacket({ c: PAL.white }));
          }),
        );
      ladder(k, 0, e + 0.05, 0.3, h * 0.94, { solid: false, horns: 0 });
    },
    0,
  );
}

/** Phone mast on a ballasted frame: a 5 m pole with three panel aerials, radio boxes and a bundle of cable. Swing round it. */
export function radioMast(k, x, z, { yaw = 0, h = 5 } = {}) {
  stand(k, x, z, yaw, () => {
    k.pipe([0, 0, 0], [0, h, 0], 0.057, galv({ f: POST }));
    for (const a of [-1, 1]) part(k, 0, 0.05, 0, 2.1, 0.08, 0.1, galv({ yaw: (a * PI) / 4 }));
    near(k, () => {
      spokes(
        4,
        (c, s) => {
          part(k, c * 0.86, 0.13, s * 0.86, 0.39, 0.19, 0.39, cast({ grime: 0.8 }));
          rod(k, [c * 0.9, 0.12, s * 0.9], [0, 1.5, 0], 0.018, galv());
        },
        PI / 4,
      );
      run(
        k,
        [
          [0.07, h - 2.4, 0.05],
          [0.07, 0.12, 0.05],
          [0.9, 0.08, 0.3],
          [1.7, 0.08, 0.3],
        ],
        0.028,
        rubber({ col: false }),
      );
    });
    for (const a of [0, 1, 2])
      k.at([0, h - 1.75, 0], (a * 2 * PI) / 3, () => {
        part(k, 0, 0, 0.34, 0.29, 1.65, 0.12, paint(PAL.white, { grime: 0.7 }));
        near(k, () => {
          for (const y of [0.3, 1.35]) part(k, 0, y, 0.16, 0.05, 0.05, 0.3, dull());
          part(k, 0, -0.62, 0.17, 0.3, 0.46, 0.14, paint(PAL.pale));
          rod(k, [0.06, -0.2, 0.18], [0.06, 0, 0.34], 0.012, rubber());
        });
      });
    beacon(k, 0, h, 0);
  });
}

/** Copper lightning rod on a parapet or a cap, (x, y, z) = its foot, with its strap running off along local -X. */
export function lightningRod(k, x, y, z, { h = 1.1, yaw = 0, strap = 2 } = {}) {
  k.at([x, y, z], yaw, () =>
    near(k, () => {
      rod(k, [0, 0, 0], [0, h, 0], 0.009, copper());
      k.cone(0, h, 0, 0.012, 0.1, copper());
      disc(k, 0, 0, 0, 0.05, 0.05, copper());
      part(k, -strap / 2, 0.004, 0, strap, 0.008, 0.025, copper());
    }),
  );
}

// ---- building sites -------------------------------------------------------------------------------------------------------------------

/**
 * Tube scaffold along local X, open towards +Z: bays of 2.4 m, a planked deck every 2 m, netting behind. Run along a deck, or climb from inside: every
 * deck but the top one has a hole, at alternating ends, so jump, grab, pull up, repeat. bamboo: poles and green net, the way Hong Kong does it.
 * lamp: how many of the lower decks have a bulb hanging over them.
 */
export function scaffold(
  k,
  x,
  z,
  { yaw = 0, bays = 3, levels = 3, d = 1.3, net = true, bamboo = false, netTint = bamboo ? 0x6b8871 : 0x8fa6b4, lamp = 0, pw = 0 } = {},
) {
  stand(k, x, z, yaw, () => {
    const B = 2.4,
      w = bays * B,
      e = w / 2,
      f = d / 2,
      r = bamboo ? 0.042 : 0.026,
      wob = (a) => (bamboo ? jitter(k, a) : 0),
      WOOD = [PAL.none, PAL.darkTint, PAL.warmTint];
    const tube = (o) => (bamboo ? { m: 'wood', c: 0xe8cf8e, turn: true, ...o } : galv(o)),
      along = (y, z0, over, o) => rod(k, [-e - over, y + wob(0.04), z0], [e + over, y + wob(0.04), z0], r, tube(o));
    for (let i = 0; i <= bays; i++)
      for (const v of [-f, f]) {
        const u = -e + i * B;
        k.pipe([u, 0, v], [u + wob(0.12), levels * 2 + 1.1 + wob(0.7), v], r, tube({ f: POST }));
        near(k, () => {
          part(k, u, 0, v, 0.5, 0.045, 0.24, timber());
          disc(k, u, 0.045, v, 0.075, 0.01, iron());
        });
      }
    for (let l = 1; l <= levels; l++) {
      const y = l * 2,
        hole = l === levels || bays < 2 ? -1 : l % 2 ? bays - 1 : 0,
        brace = -e + (l % bays) * B;
      for (let i = 0; i < bays; i++) {
        const u = -e + (i + 0.5) * B;
        if (net) k.quad(u, y - 1.95, -f - 0.08, B + 0.02, 2, { m: 'cloth', c: netTint, an: ANIM.flutter });
        if (i === hole) continue;
        k.solid(u, y - 0.05, 0, B, 0.05, d, { s: 'wood' });
        for (let p = 0; p < 4; p++)
          part(
            k,
            u + jitter(k, 0.05),
            y - 0.05 + (p % 2) * 0.006,
            (p - 1.5) * (d / 4),
            B + 0.06,
            0.044,
            d / 4 - 0.015,
            timber({ wet: 0.5, c: WOOD[(p + i + l) % 3] }),
          );
      }
      for (const v of [-f, f]) along(y - 0.09, v, 0.25);
      along(y + 1, -f, 0.15);
      along(y + 0.5, -f, 0.15, { lod: 2 });
      near(k, () => {
        for (let i = 0; i <= bays; i++) rod(k, [-e + i * B, y - 0.12, -f - 0.15], [-e + i * B, y - 0.12, f + 0.15], r, tube());
        part(k, 0, y, -f + 0.03, w, 0.17, 0.03, timber({ c: PAL.none }));
      });
      k.beam([brace, y - 1.9, -f - 0.04], [brace + B, y - 0.1, -f - 0.04], r * 1.6, r * 1.6, tube());
      k.solid(0, y, -f, w, 1.05, 0.08, { f: RAIL, s: net ? 'cloth' : 'metal' });
      if (l <= lamp) hangingBulb(k, w * 0.2, y - 0.14, 0, { pw });
    }
  });
}

/** Bulb in a yellow wire cage hanging from (x, y, z): the light every site is wired with. */
function hangingBulb(k, x, y, z, { c = PAL.lampWarm, i = 0.5, r = 6, pw = 0 } = {}) {
  disc(k, x, y - 0.14, z, 0.022, 0.14, rubber());
  k.sphere(x, y - 0.19, z, 0.042, glow(c, 12, { pw }));
  near(k, () => {
    for (const a of [0, HALF]) k.ring(x, y - 0.19, z, 0.068, paint(PAL.yellow, { yaw: a, t: 0.008 }));
  });
  k.light(x, y - 0.26, z, c, i, r, { halo: 0.7, pw });
}

/**
 * Tower crane, its jib along local +Z. h: height of its walkway above the base; jib, back: length of the two arms; trolley: 0..1 along the jib; drop: rope
 * from there to the hook. Tether to the mast, the jib, the hook (an anchor) or the load, run the jib on its grating out to the tip, jump off the counterweights.
 * load: 'beams' or 'pallet' hangs a platform on the hook, null leaves it bare. lit: tubes along the jib, as cranes wear them at night.
 */
export function towerCrane(
  k,
  x,
  z,
  { yaw = 0, h = 30, jib = 34, back = 12, trolley = 0.6, drop = 11, load = 'beams', lit = true, tint = 0xc98a2b, pw = 0 } = {},
) {
  stand(
    k,
    x,
    z,
    yaw,
    () => {
      const steel = (o) => paint(tint, { grime: 0.8, ...o }),
        look = { m: 'paint', c: tint },
        s = 1.7,
        J = 1.3,
        D = 1.2,
        apex = h + 6.2,
        turn = h - D - 0.7,
        g = 1.62,
        gy = turn - 1.84;
      const deck = (z0, z1, w) => k.box(0, h - 0.05, (z0 + z1) / 2, w, 0.05, abs(z1 - z0), grating({ wet: 0.2 }));
      // foundation, mast, and a gallery under the slewing ring
      k.box(0, 0, 0, 3.6, 0.7, 3.6, cast({ wet: 0.6 }));
      near(k, () => {
        for (const [i, j] of CORNERS) part(k, (i * s) / 2, 0.7, (j * s) / 2, 0.6, 0.06, 0.6, iron());
      });
      lattice(k, [0, 0.7, 0], [0, turn, 0], s, { bay: 1.75, chord: 0.16, web: 0.075, look: steel, webLod: 0 });
      k.solid(0, 0.7, 0, s + 0.1, turn - 0.7, s + 0.1, { s: 'metal' });
      k.box(0, gy - 0.06, 0, g * 2, 0.06, g * 2, grating());
      for (const q of [-1, 1])
        rail(
          k,
          [
            [-q * g, gy, -q * g],
            [q * g, gy, -q * g],
            [q * g, gy, q * g],
          ],
          look,
        );
      disc(k, 0, turn, 0, 1.15, 0.3, iron());
      k.box(0, turn + 0.3, 0, 1.9, 0.4, 2.3, steel());
      // jib: a box truss with the walkway on top, the chords left showing at both sides of it
      lattice(k, [0, h - D / 2 - 0.02, -0.9], [0, h - D / 2 - 0.02, jib], J, {
        h: D,
        bay: 1.7,
        chord: 0.12,
        web: 0.06,
        look: steel,
        sides: [1, 3],
        webLod: 0,
      });
      deck(-0.9, jib, J - 0.1);
      k.solid(0, h - D, (jib - 0.9) / 2, J + 0.1, D, jib + 0.9, { s: 'metal', f: F.NOWALLRUN });
      // counter-jib with winch and counterweights
      for (const q of [-1, 1]) {
        ibeam(k, [q * 0.8, h - 0.17, -0.9], [q * 0.8, h - 0.17, -back], 0.34, 0.18, steel());
        rail(
          k,
          [
            [q * 0.86, h, -1.6],
            [q * 0.86, h, -back],
          ],
          { ...look, every: 2 },
        );
      }
      deck(-0.9, -back, 1.5);
      k.solid(0, h - 0.34, -(back + 0.9) / 2, 1.7, 0.34, back - 0.9, { s: 'metal' });
      for (let i = 0; i < 4; i++) k.box(0, h - 2.5, 0.5 - back + i * 0.52, 1.2, 2.1, 0.46, cast({ grime: 1 }));
      k.box(0.35, h, 3.4 - back, 0.8, 0.95, 1.3, paint(PAL.slate, { grime: 0.9 }));
      rod(k, [-0.6, h + 0.42, 1.5 - back], [0.6, h + 0.42, 1.5 - back], 0.34, iron());
      // tower head and pendants; its middle stays open to run through
      for (const [i, j] of CORNERS) k.beam([i * 0.72, h - 0.1, j * 0.85], [i * 0.2, apex, j * 0.12], 0.14, 0.14, steel({ col: true, f: POST }));
      for (const q of [0.42, 0.7])
        for (const j of [-1, 1]) {
          const u = lerp(0.72, 0.2, q),
            v = j * lerp(0.85, 0.12, q);
          k.beam([-u, h + 6.2 * q, v], [u, h + 6.2 * q, v], 0.08, 0.08, steel());
        }
      part(k, 0, apex - 0.1, 0, 0.62, 0.42, 0.5, steel());
      for (const q of [-1, 1])
        for (const [u, v] of [
          [0.62, jib * 0.5],
          [0.62, jib * 0.88],
          [0.76, 1 - back],
        ])
          k.beam([q * 0.18, apex + 0.1, 0], [q * u, h, v], 0.05, 0.05, iron());
      k.at([-1.6, h - 2.3, 0.75], 0, () => craneCab(k, steel, pw));
      if (lit) {
        // tubes on both sides to draw the jib in the sky, and a few low lamps on stanchions to run by
        for (let v = 3; v < jib - 1; v += 5.4)
          for (const q of [-1, 1]) part(k, q * (J / 2 + 0.05), h - 0.28, v, 0.05, 0.05, 1.5, glow(PAL.lampCool, 4.5, { pw }));
        for (let v = 5.7; v < jib - 1; v += 10.8) {
          rod(k, [-J / 2, h, v], [-J / 2, h + 0.95, v], 0.02, steel({ lod: 1 }));
          deckLamp(k, -J / 2, h + 0.95, v, pw);
        }
      }
      k.at([0, 0, trolley * jib], 0, () => craneHook(k, h - D, drop, J, load));
      for (const p of [
        [0, apex + 0.32, 0],
        [0, h, jib - 0.3],
        [0, h + 1.05, 0.2 - back],
      ])
        beacon(k, ...p, 1.6);
    },
    0,
  );
}

/** Shielded walkway lamp on top of a stanchion, shining across the deck towards +X. */
function deckLamp(k, x, y, z, pw) {
  part(k, x, y, z, 0.12, 0.05, 0.2, black({ lod: 1 }));
  part(k, x + 0.02, y - 0.03, z, 0.08, 0.03, 0.15, glow(PAL.lampSoft, 8, { pw }));
  k.light(x + 0.08, y - 0.08, z, PAL.lampSoft, 0.4, 6.5, { dir: [0.35, -1, 0], cone: 165, halo: 0.6, shadow: false, pw });
}

/** The driver's box: somebody has left the light on. */
function craneCab(k, steel, pw) {
  k.box(0, 0, 0, 1.3, 2.1, 1.8, { m: 'glass', c: PAL.dark, s: 'metal' });
  part(k, 0, -0.02, 0, 1.36, 0.5, 1.86, steel());
  part(k, 0, 2.06, 0, 1.44, 0.1, 1.96, steel());
  part(k, 0, 0, -0.92, 1.36, 2.1, 0.06, steel());
  for (const [i, j] of CORNERS) part(k, i * 0.64, 0.4, j * 0.9, 0.08, 1.7, 0.08, steel());
  near(k, () => {
    part(k, 0, 1, 0.91, 1.3, 0.05, 0.04, steel());
    part(k, 0.3, 0.5, 0.905, 0.05, 1.5, 0.03, black());
  });
  part(k, 0, 0.5, 0.9, 1.2, 1.56, 0.012, glow(PAL.lampWarm, 0.1, { pw }));
  for (const q of [-1, 1]) part(k, q * 0.65, 0.5, 0, 0.012, 1.56, 1.7, glow(PAL.lampWarm, 0.07, { pw }));
  part(k, 0, 1.98, 0.75, 0.5, 0.05, 0.1, glow(PAL.lampWarm, 7, { pw }));
  k.light(0, 1.4, 1, PAL.lampWarm, 0.5, 8, { dir: [0, -0.3, 1], cone: 160, pw, halo: 0.6 });
}

/** Trolley, ropes and hook block, y = underside of the jib. The hook is a tether anchor. */
function craneHook(k, y, drop, J, load) {
  const b = y - 0.5 - drop;
  part(k, 0, y - 0.32, 0, J + 0.3, 0.2, 1.5, iron());
  for (const q of [-1, 1]) {
    rod(k, [q * 0.22, y - 0.3, 0.3 * q], [q * 0.16, b + 0.3, 0.05 * q], 0.016, iron());
    part(k, 0, y - 0.12, q * 0.55, J + 0.2, 0.16, 0.16, iron({ lod: 2 }));
  }
  k.box(0, b - 0.3, 0, 0.42, 0.62, 0.24, paint(PAL.yellow, { grime: 0.9, f: POST }));
  near(k, () => {
    stripes(k, 0, b - 0.22, 0.13, 0.42, 0.14);
    rod(k, [-0.23, b + 0.12, 0], [0.23, b + 0.12, 0], 0.2, iron());
  });
  rod(k, [0, b - 0.5, 0], [0, b - 0.25, 0], 0.035, iron());
  k.ring(0, b - 0.62, 0, 0.13, iron({ t: 0.06 }));
  k.anchor(0, b - 0.1, 0, 'hook');
  if (load) hangLoad(k, b - 0.7, load);
}

/** Something to land on under a hook at y, its top 1.6 m below: a bundle of steel 5.4 m long, or a pallet of blocks. */
function hangLoad(k, y, kind) {
  const steel = kind === 'beams',
    [w, d, t] = steel ? [5.4, 0.9, 0.62] : [1.5, 1.3, 0.8],
    top = y - 1.6;
  k.solid(0, top - t, 0, w, t, d, { s: steel ? 'metal' : 'concrete' });
  if (steel)
    for (const r of [0, 1])
      for (const c of [-1, 0, 1])
        ibeam(
          k,
          [r * 0.1 - w / 2, top - t + 0.15 + r * 0.31, c * 0.29],
          [w / 2 - c * 0.12, top - t + 0.15 + r * 0.31, c * 0.29],
          0.3,
          0.26,
          r ? paint(0x8a4a38, { grime: 1 }) : rust(),
        );
  else {
    part(k, 0, top - t, 0, w, 0.14, d, timber());
    part(k, 0, top - t + 0.14, 0, w - 0.1, t - 0.14, d - 0.08, { m: 'panel', c: PAL.pale });
  }
  for (const s of [-1, 1]) {
    for (const j of [-1, 1]) k.beam([0, y + 0.05, 0], [s * w * 0.3, top, j * d * 0.45], 0.022, 0.022, iron());
    near(k, () => part(k, s * w * 0.3, top - t - 0.01, 0, 0.03, t + 0.03, d + 0.03, iron()));
  }
}

/** Rack-and-pinion site hoist against a wall behind it (-Z): lattice mast tied back every 6 m, a mesh cage parked at height `at`. Run through the cage, or stand on its roof (at + 2.5). */
export function hoist(k, x, z, { yaw = 0, h = 20, at = 0.3, lamp = PAL.lampCool, tint = 0xb8542c, pw = 0 } = {}) {
  stand(
    k,
    x,
    z,
    yaw,
    () => {
      const s = 0.65,
        W = 1.5,
        L = 3,
        H = 2.45,
        e = W / 2,
        frame = (o) => paint(tint, { grime: 0.9, ...o });
      k.box(0.5, 0, 0, 3.4, 0.2, 3.6, cast({ wet: 0.6 }));
      lattice(k, [0, 0.2, 0], [0, h, 0], s, { bay: 0.75, chord: 0.08, web: 0.03, look: dull, webLod: 2 });
      k.solid(0, 0.2, 0, s, h - 0.2, s, { f: F.NOWALLRUN, s: 'metal' });
      part(k, 0, 0.2, s / 2 + 0.02, 0.07, h - 0.4, 0.06, iron({ lod: 1 }));
      for (let y = min(5, h - 1); y < h; y += 6)
        for (const q of [-1, 1]) k.beam([(q * s) / 2, y, -s / 2], [q * 0.75, y, -1.75], 0.06, 0.06, dull({ lod: 1 })); // rack, ties
      k.at([s / 2 + e + 0.16, at, 0], 0, () => {
        k.box(0, -0.12, 0, W, 0.12, L, frame());
        k.box(0, H, 0, W, 0.08, L, frame({ wet: 0.4 }));
        for (const q of [-1, 1]) k.box(q * (e - 0.02), 0, 0, 0.04, H, L, dull({ m: 'grate' }));
        for (const [i, j] of CORNERS) part(k, i * (e - 0.04), 0, j * (L / 2 - 0.04), 0.08, H, 0.08, frame());
        near(k, () => {
          for (const q of [-1, 1]) for (const y of [1.05, H - 0.1]) part(k, q * e, y, 0, 0.05, 0.07, L, frame());
          part(k, 0.12 - e, 1.1, L * 0.3, 0.12, 0.4, 0.26, paint(PAL.grey));
        });
        part(k, 0, H - 0.07, 0, 0.12, 0.05, 1.1, glow(lamp, 7, { pw }));
        k.light(0, H - 0.3, 0, lamp, 0.7, 7, { pw });
        const p = (i, j) => [i * e, H + 0.08, (j * L) / 2];
        rail(k, [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], { m: 'paint', c: tint, h: 1 });
        part(k, 0.3 - e, H + 0.08, 0, 0.5, 0.5, 0.7, frame());
      });
      beacon(k, 0, h, 0, 1.2);
    },
    0,
  );
}

/** Steel beams stacked on timbers, a sling still round them. One layer (0.48 m) or two (0.86 m): vault, or run along them. */
export function beams(k, x, z, { yaw = 0, len = 5.5, layers = 2, n = 3 } = {}) {
  stand(k, x, z, yaw, () => {
    const p = 0.32,
      w = n * p,
      H = 0.1 + layers * 0.38;
    for (let l = 0; l < layers; l++) {
      const y = 0.1 + l * 0.38,
        m = n - (l && n > 2 && l === layers - 1 ? 1 : 0);
      near(k, () => {
        for (const s of [-0.32, 0.32]) part(k, s * len, y - 0.1, 0, 0.1, 0.1, w + 0.2, timber({ turn: true }));
      });
      for (let i = 0; i < m; i++) {
        const o = jitter(k, 0.14),
          v = (i - (n - 1) / 2) * p;
        ibeam(k, [o - len / 2, y + 0.14, v], [o + len / 2, y + 0.14, v], 0.28, 0.26, l % 2 ? paint(0x8a4a38, { grime: 1 }) : rust());
      }
    }
    k.solid(0, 0, 0, len, H - 0.1, w, { s: 'metal' });
    near(k, () => k.cable([len * 0.2, H - 0.08, w * 0.2], [len * 0.34, 0.03, w * 0.5 + 0.5], 0.1, iron({ n: 4, t: 0.022 })));
  });
}

/** Reinforcing bars in tied bundles on blocks, 0.25 m: run over them. */
export function rebar(k, x, z, { yaw = 0, len = 6, n = 16 } = {}) {
  stand(k, x, z, yaw, () => {
    for (let i = 0; i < n; i++) {
      // sunflower spacing keeps the bundle round and never regular
      const a = i * 2.4,
        q = sqrt(i / n) * 0.13,
        o = jitter(k, 0.35),
        at = (s) => [o + (s * len) / 2, 0.17 + sin(a) * q * 0.7, cos(a) * q * 1.4];
      rod(k, at(-1), at(1), 0.012, rust({ lod: i % 3 ? 2 : 1 }));
    }
    near(k, () => {
      spread(3, len * 0.8, (u) => part(k, u, 0, 0, 0.12, 0.07, 0.6, timber({ turn: true })));
      spread(4, len * 0.7, (u) => k.ring(u, 0.17, 0, 0.155, iron({ yaw: HALF, t: 0.012 })));
    });
    k.solid(0, 0, 0, len, 0.24, 0.36, { s: 'metal' });
  });
}

/** Bars sticking up out of a slab, each with its orange cap: a column to be, 1.1 m. Vault it, or go round. */
export function starterBars(k, x, z, { w = 0.5, h = 1.05 } = {}) {
  stand(k, x, z, 0, () => {
    const e = w / 2;
    k.box(0, 0, 0, w + 0.16, 0.08, w + 0.16, cast());
    k.solid(0, 0.08, 0, w, h, w, { s: 'metal', f: F.NOWALLRUN });
    for (const [i, j] of [...CORNERS, [0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const t = h + jitter(k, 0.08);
      rod(k, [i * e, 0, j * e], [i * e, t, j * e], 0.012, rust());
      near(k, () => disc(k, i * e, t - 0.03, j * e, 0.03, 0.035, paint(0xd8622a)));
    }
    near(k, () => {
      for (const y of [0.3, 0.6])
        for (const s of [-e, e]) {
          rod(k, [-e, y, s], [e, y, s], 0.007, rust());
          rod(k, [s, y, -e], [s, y, e], 0.007, rust());
        }
    });
  });
}

/** Wall shutter waiting for concrete: ply face towards +Z, steel walers and raking props behind. 2.7 m: wallrun the face, or climb it. */
export function formwork(k, x, z, { yaw = 0, w = 6, h = 2.7 } = {}) {
  stand(k, x, z, yaw, () => {
    const n = max(1, round(w / 2.4)),
      W = w / n;
    k.solid(0, 0, 0, w, h, 0.12, { s: 'wood' });
    for (let i = 0; i < n; i++)
      part(k, (i - (n - 1) / 2) * W, 0, 0.035, W - 0.012, h, 0.05, { m: 'ply', c: i % 2 ? PAL.warmTint : PAL.none, grime: 0.8, turn: i % 2 === 1 });
    for (const q of [0.14, 0.5, 0.84]) part(k, 0, h * q, -0.13, w, 0.2, 0.09, iron());
    near(k, () => {
      spread(round(w / 0.6) + 1, w - 0.08, (u) => part(k, u, 0, -0.035, 0.06, h, 0.09, timber({ c: 0xe0b060 })));
      spread(n * 2, w - W / 2, (u) => {
        for (const q of [0.14, 0.84]) rod(k, [u, h * q + 0.1, -0.25], [u, h * q + 0.1, 0.085], 0.014, rust());
      });
    });
    spread(n + 1, w - 0.5, (u) => {
      k.beam([u, 0.06, -1.5], [u, h * 0.86, -0.2], 0.07, 0.07, galv({ col: true, f: POST }));
      near(k, () => {
        k.beam([u, 0.05, -1.5], [u, 0.05, -0.1], 0.06, 0.06, galv());
        part(k, u, 0, -1.55, 0.3, 0.05, 0.3, timber());
      });
    });
  });
}

const DRUMS = [0x2f5a7a, 0x7a3a26, 0x3d4a44, 0xa88a3a, 0x55585c];
/** Oil drums, 0.88 m, standing in a huddle, with more than three one of them on its side: vault them. */
export function barrels(k, x, z, { yaw = 0, n = 3, lying = n > 3, seed = 0 } = {}) {
  const r = 0.29,
    h = 0.88,
    spots = [
      [0, 0],
      [0.61, 0.03],
      [0.29, 0.54],
      [-0.32, 0.52],
      [0.92, 0.56],
      [-0.6, -0.01],
    ];
  const drum = (i) => {
    const skin = (o) => (i % 4 === 1 ? rust({ c: PAL.warmTint, ...o }) : paint(DRUMS[(i * 2 + seed) % 5], { grime: 1, ...o }));
    k.cyl(0, 0, 0, r, h, skin());
    near(k, () => {
      for (const y of [0, 0.29, 0.58, h - 0.025]) disc(k, 0, y, 0, r + 0.011, 0.025, skin());
      disc(k, 0, h + 0.001, 0, r - 0.02, 0.003, paint(PAL.dark, { wet: 0.8 }));
      disc(k, 0.17, h, 0.05, 0.035, 0.018, galv());
      disc(k, -0.18, h, -0.04, 0.018, 0.014, galv());
    });
  };
  stand(k, x, z, yaw, () => {
    for (let i = 0; i < min(n, 6); i++) k.at([spots[i][0], 0, spots[i][1]], k.rand() * 6, () => drum(i + seed));
    if (lying) k.at([-0.5, r, 1.15], ON_X, () => drum(n + seed));
  });
}

/** Cable drum. Standing on its rim, 1.2 m: vault it. flat: a table, 0.68 m, and somebody has probably had tea on it. */
export function cableDrum(k, x, z, { yaw = 0, r = 0.6, w = 0.68, flat = false, cable = 0 } = {}) {
  const sheath = (o) => (cable ? paint(cable, o) : rubber(o)),
    reel = () => {
      // axis along local Y
      disc(k, 0, 0, 0, r * 0.74, w, sheath());
      for (const y of [0, w - 0.06]) disc(k, 0, y, 0, r, 0.06, timber({ c: PAL.none }));
      near(k, () => {
        for (let i = 0; i < 6; i++) disc(k, 0, 0.09 + (i * (w - 0.18)) / 5.6, 0, r * 0.755, 0.03, sheath(cable ? { c: 0x3a2018 } : { c: PAL.grey }));
        for (const y of [-0.006, w - 0.006]) {
          disc(k, 0, y, 0, 0.12, 0.014, iron());
          disc(k, 0, y - 0.002, 0, 0.045, 0.018, black());
          spokes(4, (c, s) => disc(k, c * r * 0.55, y, s * r * 0.55, 0.022, 0.014, iron()), 0.6);
        }
      });
    };
  stand(k, x, z, yaw, () => {
    if (flat) {
      reel();
      k.solid(0, 0, 0, r * 1.5, w, r * 1.5, { s: 'wood' });
      return;
    }
    k.at([w / 2, r, 0], ON_X, reel);
    k.solid(0, 0, 0, w, r * 2, r * 1.5, { s: 'wood' });
    near(k, () => {
      for (const s of [-1, 1]) k.wedge(0, 0, s * r * 0.62, w + 0.1, 0.13, 0.22, timber({ col: false, yaw: s > 0 ? PI : 0 }));
    }); // chocks
  });
}

/** Builder's skip full of somebody's old kitchen, 1.2 m to the rim: vault up onto the rubble. */
export function skip(k, x, z, { yaw = 0, tint = 0xa5822c } = {}) {
  stand(k, x, z, yaw, () => {
    const w = 3.6,
      h = 1.2,
      d = 1.7,
      m = 2,
      e = (w - m) / 2,
      f = d / 2,
      skin = (o) => paint(tint, { grime: 1, ...o }),
      bits = [
        ['brick', PAL.none],
        ['ply', PAL.none],
        ['concrete', PAL.pale],
        ['walltile', PAL.white],
        ['wood', PAL.none],
        ['stucco', PAL.pale],
      ];
    k.solid(0, 0, 0, w, h, d, { s: 'concrete' });
    part(k, 0, 0.06, 0, m, h - 0.06, d, skin());
    for (const s of [-1, 1]) k.wedge((s * (m + e)) / 2, 0.06, 0, d, h - 0.06, e, skin({ col: false, q: [HALF_Q, 0, s * HALF_Q, 0] })); // sloping ends, wedges upside down
    for (const s of [-1, 1]) {
      part(k, 0, h - 0.05, s * f, w + 0.06, 0.09, 0.09, rust());
      part(k, (s * w) / 2, h - 0.05, 0, 0.09, 0.09, d, rust());
    }
    part(k, 0, h - 0.2, 0, w - 0.16, 0.14, d - 0.1, { m: 'gravel', c: PAL.warmTint, wet: 0.4 });
    near(k, () => {
      for (const s of [-1, 1]) {
        spread(3, m - 0.1, (u) => part(k, u, 0.06, s * f, 0.09, h - 0.1, 0.06, skin()));
        for (const q of [-1, 1]) rod(k, [q * m * 0.42, h * 0.62, s * f], [q * m * 0.42, h * 0.62, s * (f + 0.13)], 0.045, iron());
        part(k, s * m * 0.36, 0, 0, 0.12, 0.07, d, iron());
      }
      for (let i = 0; i < 18; i++) {
        const [mt, c] = bits[i % 6];
        part(
          k,
          jitter(k, w * 0.42),
          h - 0.16 + k.rand() * 0.14,
          jitter(k, d * 0.36),
          0.2 + k.rand() * 0.7,
          0.05 + k.rand() * 0.14,
          0.15 + k.rand() * 0.4,
          { m: mt, c, yaw: k.rand() * 6, pitch: jitter(k, 0.45), roll: jitter(k, 0.35) },
        );
      }
    });
  });
}

const STRAP = 0x8f8242;
/** What comes up on a pallet: 'blocks', 'bricks', 'bags' of cement, or a 'tarp' tied down over who knows what; 'none' is the bare pallet. h = 0.85 gives a vault of 1 m. */
export function pallet(k, x, z, { yaw = 0, load = 'tarp', h = 0.85, tint = 0x5f7180 } = {}) {
  stand(k, x, z, yaw, () => {
    const w = 1.2,
      d = 1,
      b = 0.144,
      top = b + h,
      cloth = (o) => ({ m: 'canvas', c: tint, grime: 0.5, ...o });
    near(k, () => {
      for (const u of [-0.55, 0, 0.55]) part(k, u, 0, 0, 0.09, 0.1, d, timber({ turn: true }));
      for (let i = 0; i < 6; i++) part(k, 0, 0.1, (i - 2.5) * 0.172, w, 0.022, 0.13, timber({ c: PAL.none }));
    });
    k.solid(0, 0, 0, w, load === 'none' ? b : top, d, { s: load === 'none' ? 'wood' : load === 'tarp' ? 'cloth' : 'concrete' });
    if (load === 'bags')
      for (let r = 0; r * 0.13 < h - 0.05; r++)
        for (let i = 0; i < 4; i++) {
          part(
            k,
            (i % 2 ? 0.29 : -0.29) + jitter(k, 0.03),
            b + r * 0.13,
            (i < 2 ? 0.24 : -0.24) + jitter(k, 0.02),
            r % 2 ? 0.54 : 0.56,
            0.135,
            0.46,
            cloth({ c: 0xc9b79a, yaw: jitter(k, 0.06), lod: r < 2 || r * 0.13 > h - 0.32 ? 1 : 2 }),
          );
        }
    if (load === 'bricks' || load === 'blocks') {
      part(k, 0, b, 0, w - 0.06, h, d - 0.06, {
        m: load === 'bricks' ? 'brick' : 'panel',
        c: load === 'bricks' ? PAL.warmTint : PAL.pale,
        grime: 0.6,
        wet: 0.3,
      });
      near(k, () => {
        for (const u of [-0.3, 0.3]) part(k, u, b - 0.002, 0, 0.025, h + 0.008, d - 0.045, galv());
        part(k, 0.1, top, -0.12, 0.6, 0.06, 0.4, jacket({ yaw: 0.2 }));
      });
    }
    if (load === 'tarp') {
      // a lumpy box whose skirts flare out where the rope lets go
      part(k, 0, b + 0.08, 0, w + 0.02, h - 0.08, d + 0.02, cloth({ wet: 0.3 }));
      part(k, 0.12, top - 0.02, 0.05, w * 0.6, 0.1, d * 0.7, cloth({ wet: 0.5, roll: 0.05 }));
      for (const s of [-1, 1]) {
        part(k, 0, b - 0.05, s * (d / 2 + 0.05), w + 0.13, h * 0.52, 0.03, cloth({ pitch: -s * 0.17 }));
        part(k, s * (w / 2 + 0.05), b - 0.05, 0, 0.03, h * 0.52, d + 0.13, cloth({ roll: s * 0.17 }));
      }
      near(k, () => {
        for (const u of [-0.32, 0.3]) part(k, u, b + 0.02, 0, 0.012, h + 0.072, d + 0.07, paint(STRAP));
        part(k, 0, b + 0.02, 0.1, w + 0.07, h + 0.068, 0.012, paint(STRAP));
        for (const s of [-1, 1]) part(k, s * 0.35, top + 0.02, s * 0.22, 0.22, 0.065, 0.105, { m: 'brick', c: PAL.none, yaw: s * 0.4 });
      });
    }
  });
}

/** Stack of ply crates on a pallet, 0.44 m each: two are a vault, three a climb. tarp: the top one is covered. */
export function crates(k, x, z, { yaw = 0, n = 3, tarp = false } = {}) {
  stand(k, x, z, yaw, () => {
    const h = 0.44,
      bat = (o) => timber({ c: PAL.warmTint, ...o }),
      cloth = (o) => ({ m: 'canvas', c: 0x7d8468, ...o }),
      top = 0.14 + n * h;
    part(k, 0, 0, 0, 1.2, 0.14, 1, timber());
    for (let i = 0; i < n; i++)
      k.at([jitter(k, 0.05), 0.14 + i * h, jitter(k, 0.05)], jitter(k, 0.1), () => {
        const s = 1.05 - i * 0.1,
          d = s * 0.85;
        k.box(0, 0, 0, s, h, d, { m: 'ply', c: i % 2 ? PAL.warmTint : PAL.none, grime: 0.8, wet: 0.2 });
        near(k, () => {
          for (const j of [-1, 1]) for (const v of [0.012, h - 0.08]) part(k, 0, v, (j * d) / 2, s + 0.02, 0.07, 0.035, bat());
          for (const [a, b] of CORNERS) part(k, a * (s / 2 - 0.03), 0.01, (b * d) / 2, 0.075, h - 0.02, 0.045, bat({ turn: true }));
          part(k, s * 0.2, h * 0.3, d / 2 + 0.006, 0.2, 0.14, 0.01, paint(PAL.bone));
        });
      });
    if (tarp) {
      part(k, 0, top - 0.42, 0, 1.12, 0.46, 1, cloth({ wet: 0.4 }));
      for (const j of [-1, 1]) part(k, 0, top - 0.62, j * 0.54, 1.2, 0.4, 0.03, cloth({ pitch: -j * 0.2 }));
      near(k, () => part(k, 0.2, top - 0.5, 0, 0.012, 0.55, 1.1, paint(STRAP)));
    }
  });
}

// ---- fences ---------------------------------------------------------------------------------------------------------------------------

/** Mesh fence on steel posts from a to b ([x, z]). 2 m: run at it to climb over. feet: site panels on concrete blocks instead of fixed posts. barbed: three strands on top. */
export function fence(k, a, b, { h = 2, feet = false, barbed = false } = {}) {
  between(k, a, b, (L) => {
    const n = max(1, round(L / (feet ? 3 : 2.5))),
      B = L / n,
      m = feet ? 0.05 : 0,
      at = (i) => i * B - L / 2;
    k.solid(0, 0, 0, 0.05, h, L, { f: F.THIN, s: 'metal' });
    for (let i = 0; i < n; i++) {
      part(k, 0, 0.06, at(i + 0.5), 0.012, h - 0.1, B - m * 2 - 0.02, grating());
      rod(k, [0, h - 0.02, at(i) + m], [0, h - 0.02, at(i + 1) - m], 0.021, galv());
      near(k, () => {
        rod(k, [0, 0.08, at(i)], [0, 0.08, at(i + 1)], 0.014, galv());
        if (feet) {
          for (const q of [at(i) + m, at(i + 1) - m]) rod(k, [0, 0, q], [0, h, q], 0.019, galv());
          part(k, 0, h * 0.7, at(i), 0.07, 0.05, 0.16, iron());
        }
      });
    }
    for (let i = 0; i <= n; i++)
      if (feet) k.box(0, 0, at(i), 0.66, 0.15, 0.24, cast({ grime: 0.9 }));
      else {
        rod(k, [0, 0, at(i)], [0, h + 0.04, at(i)], 0.03, galv());
        near(k, () => {
          k.sphere(0, h + 0.05, at(i), 0.036, galv());
          if (barbed) k.beam([0, h, at(i)], [0.22, h + 0.34, at(i)], 0.03, 0.03, galv());
        });
      }
    if (barbed)
      near(k, () => {
        for (const q of [0.35, 0.65, 0.95]) rod(k, [0.22 * q, h + 0.34 * q, -L / 2], [0.22 * q, h + 0.34 * q, L / 2], 0.005, galv());
      });
  });
}

/** Painted ply hoarding from a to b ([x, z]); a is its left end as you look at the good side. 2.5 m: wallrun it, or climb it. lamps: red ones along the top. */
export function hoarding(k, a, b, { h = 2.5, tint = 0x6f93a6, posters = true, lamps = true, pw = 0 } = {}) {
  between(k, a, b, (L) =>
    k.at([0, 0, 0], -HALF, () => {
      // local X now runs from a to b, the good side is +Z
      const n = max(1, round(L / 1.22)),
        B = L / n;
      k.solid(0, 0, 0, L, h, 0.1, { s: 'wood' });
      part(k, 0, h, 0.01, L + 0.06, 0.05, 0.16, timber({ wet: 0.5 }));
      for (let i = 0; i < n; i++)
        part(k, (i + 0.5 - n / 2) * B, 0.04, 0.03 + jitter(k, 0.006), B - 0.012, h - 0.04, 0.03, {
          m: 'ply',
          c: k.rand() < 0.12 ? PAL.none : tint,
          grime: 1,
          turn: true,
        });
      near(k, () => {
        for (const y of [0.35, h * 0.55, h - 0.2]) part(k, 0, y, -0.03, L, 0.1, 0.05, timber());
        part(k, 0, 0.03, 0.05, L, 0.2, 0.025, timber({ c: PAL.none }));
        spread(max(2, round(L / 2.4)), L - 0.6, (u) => {
          part(k, u, 0, -0.09, 0.09, h, 0.09, timber({ turn: true }));
          k.beam([u, 0.05, -1.05], [u, h * 0.72, -0.12], 0.045, 0.09, timber());
          part(k, u, 0, -1, 0.36, 0.2, 0.36, cast());
        });
        if (posters && L > 4) {
          signBox(k, 'postersA', -L * 0.18, 0.55, 0.05, 2.6, 1.82, 0.012);
          if (L > 8) signBox(k, 'postersB', L * 0.22, 0.6, 0.05, 1.25, 1.75, 0.012);
        }
      });
      if (lamps) spread(max(2, round(L / 4)), L - 0.8, (u) => warningLamp(k, u, h + 0.05, 0.02, { pw }));
    }),
  );
}

/** Striped barrier board on two feet with a lamp, 1.05 m: vault it. */
export function barrier(k, x, z, { yaw = 0, w = 2, lamp = true, pw = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    k.solid(0, 0, 0, w, 1.04, 0.1, { f: RAIL, s: 'wood' });
    for (const [y, h] of [
      [0.8, 0.22],
      [0.38, 0.18],
    ])
      stripes(k, 0, y, 0, w, h, 0, PAL.white, PAL.red);
    for (const s of [-1, 1]) {
      part(k, s * w * 0.42, 0.05, -0.03, 0.05, 1, 0.035, galv());
      near(k, () => part(k, s * w * 0.42, 0, 0, 0.12, 0.09, 0.75, rubber()));
    }
    if (lamp) warningLamp(k, w * 0.42, 1.05, -0.01, { c: PAL.amber, blink: true, pw });
  });
}

// ---- lamps ----------------------------------------------------------------------------------------------------------------------------

/** Floodlight head at p looking along d: finned housing, lit glass, a yoke. i = 4 lights a yard, 0 leaves the light to a neighbour. */
export function flood(k, p, d, { s = 1, c = PAL.lampNeutral, i = 3, r = 16, cone = 115, halo = 1.1, pw = 0, tint = PAL.black } = {}) {
  k.at(p, qLook(d), () => {
    part(k, 0, -0.13 * s, -0.1 * s, 0.42 * s, 0.26 * s, 0.17 * s, paint(tint, { grime: 0.6 }));
    part(k, 0, -0.105 * s, -0.004, 0.36 * s, 0.21 * s, 0.02, glow(c, 11, { pw }));
    near(k, () => {
      spread(4, 0.3 * s, (u) => part(k, u, -0.11 * s, -0.21 * s, 0.014, 0.22 * s, 0.06, dull()));
      part(k, 0, 0.13 * s, 0.03 * s, 0.42 * s, 0.012, 0.1 * s, paint(tint));
      for (const q of [-1, 1]) part(k, q * 0.225 * s, -0.03, -0.1 * s, 0.014, 0.05, 0.24 * s, dull());
    });
    if (i > 0) k.light(0, 0, 0.1, c, i, r, { dir: [0, 0, 1], cone, halo, pw });
  });
}

/** Caged bulkhead lamp on a wall that faces local +Z. i: 0 leaves it dead. */
export function wallLamp(k, x, y, z, { c = PAL.lampWarm, i = 1, r = 11, halo = 1.5, pw = 0 } = {}) {
  const v = z + 0.13;
  disc(k, x, y - 0.035, v, 0.05, 0.13, glow(c, i > 0 ? 12 : 0, { pw }));
  k.detail(1, () => {
    part(k, x, y - 0.09, z + 0.025, 0.17, 0.24, 0.05, black());
    part(k, x, y + 0.13, v, 0.3, 0.018, 0.27, black({ pitch: 0.22 }));
  });
  near(k, () => {
    part(k, x, y + 0.09, z + 0.09, 0.13, 0.04, 0.13, black());
    disc(k, x, y - 0.055, v, 0.03, 0.012, black());
    for (const q of [-0.04, 0.05]) k.ring(x, y + q, v, 0.072, black({ pitch: HALF, t: 0.012 }));
    for (const [a, b] of [
      [-0.075, 0],
      [0.075, 0],
      [0, 0.075],
    ])
      k.beam([x + a, y + 0.1, v + b], [x + a, y - 0.05, v + b], 0.007, 0.007, black());
  });
  if (i > 0) k.light(x, y + 0.02, z + 0.28, c, i, r, { halo, pw });
}

/** Pole lamp with a shaded head throwing a pool of light on the roof. Slim: it slips past a shoulder, and the tether finds it. */
export function poleLamp(k, x, z, { h = 3.6, c = PAL.sodium, i = 2.4, r = 15, yaw = 0, pw = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    k.pipe([0, 0, 0], [0, h, 0], 0.038, iron({ f: POST }));
    k.box(0, 0, 0, 0.4, 0.1, 0.4, cast());
    run(
      k,
      [
        [0, h - 0.04, 0],
        [0, h + 0.14, 0.26],
        [0, h + 0.14, 0.62],
        [0, h + 0.03, 0.74],
      ],
      0.024,
      iron({ col: false }),
    );
    k.cone(0, h - 0.1, 0.74, 0.25, 0.17, black());
    disc(k, 0, h - 0.108, 0.74, 0.225, 0.01, glow(c, 0.9, { pw }));
    k.sphere(0, h - 0.11, 0.74, 0.07, glow(c, 14, { pw, ry: 0.085 }));
    near(k, () => {
      // foot plate, fuse box, the cable that feeds it
      part(k, 0, 0.1, 0, 0.2, 0.03, 0.2, iron());
      part(k, 0, 0.75, 0.05, 0.1, 0.24, 0.06, paint(PAL.grey, { grime: 0.9 }));
      run(
        k,
        [
          [0.05, 0.76, 0.04],
          [0.06, 0.05, 0.06],
          [0.5, 0.04, 0.3],
        ],
        0.011,
        rubber({ col: false }),
      );
      k.beam([0, h - 0.4, 0], [0, h + 0.12, 0.42], 0.018, 0.018, iron());
    });
    k.light(0, h - 0.2, 0.74, c, i, r, { dir: [0, -1, 0.05], cone: 150, halo: 1.7, pw });
  });
}

/** Site lamp: two halogen heads on a tripod, 2 m, low enough to dazzle. Its light goes along local +Z. */
export function workLight(k, x, z, { yaw = 0, h = 1.9, c = PAL.lampSoft, i = 2.2, r = 13, pw = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    const amber = 0xc99a2a,
      tube = (o) => paint(amber, o);
    k.pipe([0, 0.4, 0], [0, h - 0.1, 0], 0.017, tube({ f: POST }));
    rod(k, [-0.36, h - 0.1, 0], [0.36, h - 0.1, 0], 0.016, tube());
    spokes(3, (p, q) => rod(k, [p * 0.6, 0, q * 0.6], [0, 0.85, 0], 0.014, tube()), HALF);
    near(k, () => {
      disc(k, 0, 0.82, 0, 0.035, 0.09, black());
      run(
        k,
        [
          [0, h - 0.2, -0.03],
          [0.02, 0.5, -0.05],
          [0.1, 0.035, -0.3],
          [0.7, 0.035, -1.1],
        ],
        0.012,
        paint(0xc8501e, { col: false }),
      );
    });
    for (const s of [-1, 1])
      flood(k, [s * 0.27, h + 0.06, 0.02], [s * 0.12, -0.3, 1], { s: 0.86, c, i: i / 2, r, cone: 125, pw, tint: amber, halo: 0.9 });
  });
}

/** Tall floodlight mast on a ballast block, n lamps along a crossbar, light falling towards local +Z. Tether to its head. The block is a step up of 0.6 m. */
export function floodMast(k, x, z, { yaw = 0, h = 7, n = 4, c = PAL.lampCool, i = 9, r = 28, pw = 0 } = {}) {
  stand(k, x, z, yaw, () => {
    const w = n * 0.32,
      tube = (o) => dull(o);
    k.box(0, 0, 0, 1.3, 0.6, 1.3, cast({ grime: 1, wet: 0.5 }));
    k.pipe([0, 0.6, 0], [0, h, 0], 0.08, tube({ f: POST }));
    k.beam([-w, h - 0.1, 0.05], [w, h - 0.1, 0.05], 0.08, 0.08, tube({ col: true, f: POST }));
    near(k, () => {
      part(k, 0, 0.6, 0, 0.42, 0.04, 0.42, iron());
      part(k, 0, 1.2, 0.13, 0.26, 0.42, 0.16, paint(PAL.grey, { grime: 0.9 }));
      for (let y = 2; y < h - 0.6; y += 0.42) rod(k, [-0.19, y, 0], [0.19, y, 0], 0.011, galv());
      for (const s of [-1, 1]) k.beam([0, h - 0.9, 0], [s * w * 0.6, h - 0.12, 0.03], 0.035, 0.035, galv());
    });
    spread(n, w * 1.72, (u, j) =>
      flood(k, [u, h + 0.12, 0.14], [u * 0.12, -0.8, 1], { s: 1.15, c, i: j % 2 ? 0 : (i * 2) / n, r, cone: 125, pw, halo: 1.8 }),
    );
  });
}

/** Little lamp that says mind your head: red and steady on hoardings, amber and blinking on barriers. (x, y, z) = what it stands on. */
export function warningLamp(k, x, y, z, { c = 0xff3a1c, blink = false, pw = 0 } = {}) {
  disc(k, x, y + 0.1, z, 0.042, 0.085, glow(c, blink ? 8 : 5, { an: blink ? ANIM.blink : 0, pw }));
  near(k, () => {
    part(k, x, y, z, 0.1, 0.1, 0.07, paint(PAL.yellow, { grime: 0.8 }));
    disc(k, x, y + 0.185, z, 0.045, 0.012, black());
  });
  if (!blink) k.light(x, y + 0.16, z + 0.05, c, 0.12, 3, { shadow: false, halo: 0.4, pw });
}

/** String of bulbs between two points. */
export function bulbs(k, a, b, sag = 1, { every = 1.5, c = PAL.lampWarm, pw = 0 } = {}) {
  k.cable(a, b, sag, { t: 0.014, n: max(4, round(vlen(vsub(b, a)) / every)) }, ([x, y, z]) => {
    disc(k, x, y - 0.075, z, 0.017, 0.07, rubber({ lod: 2 }));
    k.sphere(x, y - 0.115, z, 0.04, glow(c, 9, { ry: 0.048, pw }));
    k.light(x, y - 0.16, z, c, 0.11, 5.5, { halo: 0.55, shadow: false, pw });
  });
}

// ---- signs ----------------------------------------------------------------------------------------------------------------------------

/** How bright the face of each kind of sign burns, and how much of it reaches the street: neon is bright to look at and lights very little. */
const BURN = { print: 0, neon: 3.2, channel: 2.2, led: 2 },
  SPILL = { print: 0, neon: 0.2, channel: 0.3, led: 0.3 };

/** Looks a sign up by name or by atlas number. Unknown ones give a plain board, so that renaming a sign never breaks a level. */
function signOf(ref) {
  const number = typeof ref === 'number',
    name = number ? signs.SIGN_LIST?.[ref] : ref;
  return { id: number ? ref : 0, kind: 'print', aspect: 2, size: [4, 2], frames: 1, glow: [0xb0a48c], lum: 0.05, ...signs.SIGNS?.[name] };
}

/** Width and height of a sign: what was asked for, else the size it was designed for, in proportion unless both are given. */
function signSize(s, w, h, scale = 1) {
  return [w ?? (h ? h * s.aspect : s.size[0] * scale), h ?? (w ? w / s.aspect : s.size[1] * scale)];
}

/** The face of a sign: a thin box with the picture on both sides. y = lower edge. */
function signBox(k, ref, x, y, z, w, h, d, o = {}) {
  const s = signOf(ref);
  part(k, x, y, z, w, h, d, { m: 'sign', c: 0xffffff, a: s.id, b: s.frames, e: BURN[s.kind], ...o });
}

/** Light thrown by a burning sign of w x h with its lower edge at y, from one to three points along its longer side. */
function signLight(k, s, x, y, z, w, h, { pw = 0, gain = 1 } = {}) {
  if (s.kind === 'print') return;
  const n = min(3, max(1, round(max(w, h) / 6))),
    area = (w * h) / n,
    wide = w > h;
  for (let j = 0; j < n; j++) {
    const q = (j + 0.5) / n - 0.5;
    k.light(
      x + (wide ? q * w : 0),
      y + h * (wide ? 0.5 : 0.5 + q),
      z,
      s.glow[j % s.glow.length],
      gain * SPILL[s.kind] * s.lum * sqrt(area),
      4.5 + 2.2 * sqrt(area),
      { pw, shadow: j === 0 },
    );
  }
}

/** Swan-neck lamps over a printed sign, looking back at it. y = its upper edge, z = its face. */
function washers(k, x, y, z, w, h, { n = max(1, round(w / 3.4)), c = PAL.lampNeutral, reach = 0.35 + h * 0.2, pw = 0, i = 0.42 * h } = {}) {
  spread(n, w * (1 - 1 / n), (u) => {
    k.beam([x + u, y - 0.1, z - 0.04], [x + u, y + 0.3, z + reach * 0.45], 0.032, 0.032, black());
    k.beam([x + u, y + 0.3, z + reach * 0.45], [x + u, y + 0.26, z + reach], 0.032, 0.032, black());
    flood(k, [x + u, y + 0.2, z + reach + 0.05], [0, -h * 0.55 - 0.2, -reach], {
      s: 0.8 + min(0.5, h * 0.06),
      c,
      i,
      r: h * 1.7 + 4,
      cone: 130,
      halo: 1,
      pw,
    });
  });
}

/**
 * Billboard on a steel frame with a catwalk in front and struts behind; (x, z) = middle of its foot, faces local +Z. sign: a name from world/signs.js.
 * Size, brightness and lamps follow the sign unless given. Climb the ladder (legs up to 4 m), run the catwalk, run through between the legs.
 * back: a second sign for those who come from behind.
 */
export function billboard(k, x, z, sign, { yaw = 0, w: w0, h: h0, legs = 3, lamps, c = PAL.lampNeutral, e, pw = 0, back = null } = {}) {
  const s = signOf(sign),
    [w, h] = signSize(s, w0, h0),
    n = max(2, round(w / 3.4)),
    top = legs + h,
    half = w / 2 - 0.25,
    y = legs - 0.45,
    edge = (o) => paint(PAL.dark, { grime: 0.8, ...o });
  k.at([x, 0, z], yaw, () => {
    spread(n + 1, half * 2, (u) => {
      ibeam(k, [u, 0, -0.24], [u, top - 0.1, -0.24], 0.24, 0.16, iron({ col: true, f: POST }));
      k.beam([u, 0.05, -2.3], [u, back ? legs - 0.1 : legs + h * 0.72, -0.36], 0.1, 0.1, iron({ col: true, f: POST }));
      k.detail(1, () => k.beam([u, y - 0.09, -0.3], [u, y - 0.09, 1], 0.07, 0.08, iron()));
      near(k, () => {
        for (const v of [-0.24, -2.3]) {
          part(k, u, 0, v, 0.46, 0.06, 0.46, cast());
          part(k, u, 0.06, v, 0.3, 0.025, 0.3, iron());
        }
      });
    });
    for (const q of [0.02, 0.36, 0.7, 0.97]) part(k, 0, legs + h * q - 0.06, -0.13, w - 0.1, 0.12, 0.07, iron({ lod: 1 }));
    k.box(0, legs, 0, w, h, 0.16, { m: 'corrugated', c: PAL.slate, grime: 1 });
    signBox(k, sign, 0, legs + 0.1, 0.09, w - 0.2, h - 0.2, 0.05, { e: e ?? BURN[s.kind], pw });
    for (const q of [legs - 0.05, top - 0.05]) part(k, 0, q, 0.06, w + 0.12, 0.12, 0.2, edge());
    for (const q of [-1, 1]) part(k, (q * w) / 2, legs, 0.06, 0.12, h, 0.2, edge());
    k.box(0, y - 0.05, 0.62, w, 0.05, 0.8, iron({ m: 'grate', wet: 0.2 }));
    rail(
      k,
      [
        [-half - 0.2, y, 1],
        [half - 0.6, y, 1],
      ],
      { m: 'rust', c: PAL.sootTint, every: 2.4, h: 0.95 },
    );
    ladder(k, half - 0.15, 1.08, 0, y, { horns: 1 });
    const count = lamps ?? (s.kind === 'print' ? max(1, round(w / 3.4)) : 0);
    if (count) washers(k, 0, top, 0.1, w, h, { n: count, c, reach: min(1.7, 0.5 + h * 0.2), pw });
    signLight(k, s, 0, legs, 0.12 + max(1, h * 0.35), w, h, { pw });
    if (back)
      k.at([0, 0, -0.52], PI, () => {
        const b = signOf(back),
          { rand } = k;
        k.rand = rng(back); // dice of its own, so that nothing else in the city moves
        k.box(0, legs, 0, w, h, 0.16, { m: 'corrugated', c: PAL.slate, grime: 1 });
        signBox(k, back, 0, legs + 0.1, 0.09, w - 0.2, h - 0.2, 0.05, { e: BURN[b.kind], pw });
        for (const q of [legs - 0.05, top - 0.05]) part(k, 0, q, 0.06, w + 0.12, 0.12, 0.2, edge());
        for (const q of [-1, 1]) part(k, (q * w) / 2, legs, 0.06, 0.12, h, 0.2, edge());
        if (b.kind === 'print') washers(k, 0, top, 0.1, w, h, { n: max(1, round(w / 3.4)), c, reach: min(1.7, 0.5 + h * 0.2), pw });
        signLight(k, b, 0, legs, 0.12 + max(1, h * 0.35), w, h, { pw });
        k.rand = rand;
      });
  });
}

/**
 * Blade sign: a cabinet standing out from a wall that faces local +Z; (x, y, z) = where its lower edge meets the wall. Readable from both ends of the
 * street. Land on its top (0.26 m wide), tether to it. gap: clear space between wall and cabinet.
 */
export function bladeSign(k, x, y, z, sign, { w: w0, h: h0, scale = 1, gap = 0.35, tint = PAL.dark, pw = 0 } = {}) {
  const s = signOf(sign),
    [w, h] = signSize(s, w0, h0, scale),
    t = 0.26,
    wall = w / 2 + gap,
    n = h > 5 ? 3 : 2,
    edge = (o) => paint(tint, { grime: 0.9, ...o });
  k.at([x, y, z + wall], HALF, () => {
    // local X now runs along the sign and the wall stands at +X
    k.solid(0, 0, 0, w, h, t, { s: 'metal' });
    part(k, 0, 0.05, 0, w - 0.1, h - 0.1, t - 0.08, edge());
    signBox(k, sign, 0, 0.09, 0, w - 0.18, h - 0.18, t - 0.05, { pw });
    k.detail(1, () => {
      for (const q of [0, h - 0.1]) part(k, 0, q, 0, w, 0.1, t, edge());
      for (const q of [-1, 1]) part(k, q * (w / 2 - 0.05), 0, 0, 0.1, h, t, edge());
      spread(n, h * 0.72, (v) => {
        part(k, w / 2 + gap / 2, h / 2 + v, 0, gap + 0.04, 0.09, 0.09, iron());
        near(k, () => part(k, wall - 0.015, h / 2 + v - 0.13, 0, 0.03, 0.34, 0.34, iron()));
      });
      for (const q of [-1, 1]) k.beam([-w * 0.3, h, 0], [wall, h + min(1.6, w * 0.7), q * 0.55], 0.018, 0.018, iron()); // stays up to the wall
    });
    near(k, () => {
      part(k, wall - 0.08, h * 0.5, 0.3, 0.14, 0.4, 0.3, paint(PAL.grey, { grime: 1 }));
      k.cable([wall - 0.08, h * 0.5, 0.3], [w / 2, h * 0.36, 0.05], 0.2, rubber({ n: 4, t: 0.02 }));
    }); // transformer
    for (const q of [-1, 1]) {
      if (s.kind === 'print') k.at([0, 0, 0], q > 0 ? 0 : PI, () => washers(k, 0, h, t / 2, w, h, { n: 1, reach: 0.5, pw, i: 0.6 }));
      else signLight(k, s, 0, 0, q * (t / 2 + 0.9), w, h, { pw, gain: 0.8 });
    }
  });
}

/**
 * Letters standing on a roof edge on their own scaffold, facing local +Z: districts are read by these. sign: 'roofHalcyon' and its kind.
 * Run along behind them between the struts, tether to the frame, stand on top.
 */
export function roofSign(k, x, z, sign, { yaw = 0, w: w0, h: h0, legs = 1.6, pw = 0 } = {}) {
  const s = signOf(sign),
    [w, h] = signSize(s, w0, h0),
    n = max(2, round(w / 2.6)),
    top = legs + h,
    W = w - 0.3;
  k.at([x, 0, z], yaw, () => {
    signBox(k, sign, 0, legs, 0, w, h, 0.07, { pw });
    k.solid(0, legs, -0.06, w, h, 0.2, { s: 'metal', f: F.NOWALLRUN });
    for (const q of [0.06, 0.5, 0.94]) part(k, 0, legs + h * q - 0.04, -0.12, w, 0.08, 0.06, iron());
    spread(n + 1, W, (u, i) => {
      k.beam([u, 0, -0.2], [u, top, -0.2], 0.09, 0.09, iron({ col: true, f: POST }));
      k.beam([u, 0.05, -1.9], [u, legs + h * 0.8, -0.24], 0.07, 0.07, iron({ lod: 1, col: true, f: POST }));
      if (i < n) k.beam([u, legs + 0.05, -0.2], [u + W / n, top - 0.05, -0.2], 0.03, 0.03, iron({ lod: 1 }));
      near(k, () => {
        for (const v of [-0.2, -1.9]) part(k, u, 0, v, 0.4, 0.06, 0.4, cast());
      });
    });
    near(k, () =>
      spread(max(2, round(w / 5)), w * 0.7, (u) => {
        part(k, u, legs + 0.1, -0.3, 0.5, 0.26, 0.16, paint(PAL.grey, { grime: 1 }));
        k.cable([u, legs + 0.1, -0.3], [u + 1.6, legs + 0.05, -0.18], 0.16, rubber({ n: 4, t: 0.02 }));
      }),
    );
    signLight(k, s, 0, legs, 1.4, w, h, { pw, gain: 1.6 });
  });
}

/**
 * Flat sign on a wall that faces local +Z; (x, y, z) = middle of its lower edge. A shallow cabinet for lit signs, a framed board with swan-neck lamps for
 * printed ones. Drawn only, so the wall behind it stays good for wallruns.
 */
export function wallSign(k, x, y, z, sign, { w: w0, h: h0, scale = 1, tint = PAL.dark, lamps = true, pw = 0 } = {}) {
  const s = signOf(sign),
    [w, h] = signSize(s, w0, h0, scale),
    print = s.kind === 'print',
    t = print ? 0.05 : 0.2,
    b = min(0.08, h * 0.08),
    edge = (o) => paint(tint, { grime: 0.9, ...o });
  k.at([x, y, z], 0, () => {
    if (!print) part(k, 0, 0, t / 2 - 0.02, w, h, t, edge());
    signBox(k, sign, 0, b * 0.6, t + 0.002, w - b * 1.2, h - b * 1.2, 0.03, { pw });
    k.detail(1, () => {
      for (const q of [0, h - b]) part(k, 0, q, t, w + 0.02, b, 0.07, edge());
      for (const q of [-1, 1]) part(k, (q * (w - b)) / 2, 0, t, b, h, 0.07, edge());
      if (print && lamps && w > 1.4) washers(k, 0, h, t, w, h, { pw, reach: 0.45 + h * 0.1, i: 0.34 * h + 0.2 });
    });
    signLight(k, s, 0, 0, t + 0.8, w, h, { pw });
  });
}
