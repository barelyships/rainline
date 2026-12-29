// What people carried up with them when the streets went under: washing, tea, tomatoes, boats, cats. And what the runner uses: springs,
// ziplines, updrafts, tether rings, planks, and the five lanterns.
//
// Every function builds one thing in the kit's current local frame, standing on y = 0 at (x, z), its front towards local +Z.
// The comment above each says what the player can do with it. Anything not mentioned is only there to be looked at and never blocks the way;
// neither do leaves, cloth, and poles thinner than 8 cm, because nothing should stop a run dead.
import { PAL, F, ANIM } from './kit.js';
import { SIGNS } from './signs.js';
import { qAxis, qFromTo, qLook, qRot, vadd, vlen, vlerp, vmul, vnorm, vsub } from '../core/m.js';

const { sin, cos, hypot, round, max } = Math,
  HALF = Math.PI / 2,
  TAU = Math.PI * 2;
const POST = F.THIN | F.NOWALLRUN;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** Flat things lie on the roof's 2 cm skin, or on the 4 cm deck of a canopy. */
const SKIN = 0.021,
  DECK = 0.04;

/** Cloth and paint after eleven years of rain: every hue is still there, none of them shouts. */
const FADED = [0xdcd6c8, 0xaebcc6, 0x98594a, 0xb8975c, 0x6f8f84, 0x566a82, 0xcbac9c, 0x7f6c84];
/** Under a warm lamp red and yellow come forward, so what is meant to look dull red starts out nearly brown. */
const OX = 0x70463c,
  CLAY = 0x9a6c56,
  CREAM = 0xc6bda4,
  BRASS = 0xcda35c;

// ---- the kit's primitives without colliders, material and tint first ------------------------------------------------------------------

const box = (k, m, c, x, y, z, w, h, d, o) => k.box(x, y, z, w, h, d, { m, c, col: false, ...o });
const cyl = (k, m, c, x, y, z, r, h, o) => k.cyl(x, y, z, r, h, { m, c, col: false, ...o });
const cone = (k, m, c, x, y, z, r, h, o) => k.cone(x, y, z, r, h, { m, c, ...o });
const ball = (k, m, c, x, y, z, r, o) => k.sphere(x, y, z, r, { m, c, ...o });
const ring = (k, m, c, x, y, z, r, o) => k.ring(x, y, z, r, { m, c, ...o });
const quad = (k, m, c, x, y, z, w, h, o) => k.quad(x, y, z, w, h, { m, c, ...o });
const bush = (k, c, x, y, z, r, o) => k.bush(x, y, z, r, { c, ...o });
const bar = (k, m, c, a, b, tw, th = tw, o = {}) => k.beam(a, b, tw, th, { m, c, ...o });
const rod = (k, m, c, a, b, r, o) => k.pipe(a, b, r, { m, c, col: false, ...o });
/** Thin round line through several points. */
const wire = (k, m, c, pts, r, o) => {
  for (let i = 1; i < pts.length; i++) rod(k, m, c, pts[i - 1], pts[i], r, o);
};
/** Cone that grows from point a in direction d: leaves, spouts, beaks, finials. */
function spike(k, m, c, a, d, len, r, o) {
  const n = vnorm(d),
    p = vadd(a, vmul(n, len / 2));
  k.cone(p[0], p[1] - len / 2, p[2], r, len, { m, c, q: qFromTo([0, 1, 0], n), ...o });
}
/** A picture from world/signs.js, w metres wide, its middle at (x, y, z), facing local +Z. */
function sign(k, name, x, y, z, w, o) {
  const h = w / SIGNS[name].aspect;
  k.box(x, y - h / 2, z, w, h, 0.02, { m: 'sign', a: SIGNS[name].id, c: 0xffffff, col: false, ...o });
}
/** k.at() for things that are too small to matter from afar: level 1 is drawn within 190 m, level 2 within 85 m. */
const small = (k, level, p, yaw, fn) => k.detail(level, () => k.at(p, yaw, fn));
const jitter = (k, a) => (k.rand() - 0.5) * 2 * a;
const pick = (k, list) => list[Math.floor(k.rand() * list.length)];
/** Calls fn(offset, i) for n things spread evenly over a length, centred on 0. */
const spread = (n, len, fn) => {
  for (let i = 0; i < n; i++) fn(n > 1 ? (i / (n - 1) - 0.5) * len : 0, i);
};

// ---- lamps ----------------------------------------------------------------------------------------------------------------------------
// The renderer honours eight lamps per 8 m cell, so real light is precious. With i: 0 a fixture still glows but lights nothing: use that for the
// second and third lamp of a corner.

/** Enamel shade on a flex, hanging `drop` metres below (x, y, z). The lamp under every awning. */
export function pendant(k, x, y, z, { drop = 0.4, c = PAL.lampWarm, i = 0.8, r = 7.5, shade = PAL.dark, pw = 0, halo = 0.9 } = {}) {
  const b = y - drop;
  rod(k, 'rubber', PAL.none, [x, y, z], [x, b, z], 0.006, { lod: 1 });
  cyl(k, 'paint', shade, x, b - 0.05, z, 0.036, 0.08, { lod: 1 });
  cone(k, 'paint', shade, x, b - 0.15, z, 0.19, 0.14);
  cyl(k, 'emit', c, x, b - 0.156, z, 0.17, 0.006, { e: 0.9, pw }); // white enamel inside, lit by the bulb
  ball(k, 'emit', c, x, b - 0.165, z, 0.038, { e: 13, pw });
  if (i) k.light(x, b - 0.22, z, c, i, r, { dir: [0, -1, 0], cone: 168, halo, pw });
}

/** Old fluorescent batten along local X, screwed to whatever is above (x, y, z). */
export function tubeLight(k, x, y, z, { yaw = 0, len = 1.2, c = PAL.tube, i = 0.9, r = 7.5, pw = 0 } = {}) {
  k.at([x, y, z], yaw, () => {
    box(k, 'paint', PAL.pale, 0, -0.05, 0, len, 0.05, 0.09);
    rod(k, 'emit', c, [-len / 2 + 0.05, -0.075, 0], [len / 2 - 0.05, -0.075, 0], 0.013, { e: 7, pw });
    k.light(0, -0.16, 0, c, i, r, { dir: [0, -1, 0], cone: 172, halo: 0.6, pw });
  });
}

/** Candle in a jam jar, on a table or a step. */
export function jarLamp(k, x, y, z, { i = 0.12, c = 0xffb974 } = {}) {
  k.pane(x, y, z, 0.08, 0.11, 0.08, { o: 0.1, col: false });
  cyl(k, 'stucco', PAL.cream, x, y + 0.004, z, 0.025, 0.045, { lod: 2 });
  ball(k, 'emit', c, x, y + 0.072, z, 0.009, { ry: 0.02, e: 14 });
  if (i) k.light(x, y + 0.13, z, c, i, 2.8, { halo: 0.35, shadow: false });
}

/** Paraffin lantern with a wire handle. hung: (x, y, z) is the hook, otherwise the surface it stands on. */
export function stormLamp(k, x, y, z, { hung = false, c = 0xffb974, i = 0.3, r = 4.8, body = OX, pw = 0 } = {}) {
  const b = hung ? y - 0.36 : y;
  cyl(k, 'paint', body, x, b, z, 0.07, 0.06, { lod: 1 });
  cyl(k, 'paint', body, x, b + 0.06, z, 0.045, 0.025, { lod: 1 });
  ball(k, 'emit', c, x, b + 0.135, z, 0.036, { ry: 0.05, e: 2.6, pw });
  cyl(k, 'paint', body, x, b + 0.19, z, 0.05, 0.03, { lod: 1 });
  cone(k, 'paint', body, x, b + 0.22, z, 0.06, 0.05, { lod: 1 });
  k.detail(2, () => {
    for (const s of [-1, 1]) rod(k, 'galv', PAL.none, [x + s * 0.066, b + 0.03, z], [x + s * 0.06, b + 0.22, z], 0.006);
    wire(
      k,
      'galv',
      PAL.none,
      [
        [x - 0.06, b + 0.2, z],
        [x - 0.045, b + 0.31, z],
        [x, b + 0.35, z],
        [x + 0.045, b + 0.31, z],
        [x + 0.06, b + 0.2, z],
      ],
      0.003,
    );
  });
  if (i) k.light(x, b + 0.15, z, c, i, r, { halo: 0.7, pw });
}

/** Bulbs on a sagging flex between two points. Every bulb shines, but only one in `lampEvery` metres is a real light: they add up fast. */
export function stringLights(k, a, b, sag = 0.8, { every = 0.75, lampEvery = 4.5, c = PAL.lampWarm, i = 0.3, pw = 0 } = {}) {
  const len = vlen(vsub(b, a)),
    n = max(3, round(len / every)),
    step = max(1, round(lampEvery / every));
  let j = 0;
  k.cable(a, b, sag, { t: 0.014, n }, (p) => {
    cyl(k, 'rubber', PAL.none, p[0], p[1] - 0.06, p[2], 0.015, 0.06, { lod: 2 });
    ball(k, 'emit', c, p[0], p[1] - 0.085, p[2], 0.03, { e: 8, pw });
    if (i && j++ % step === step >> 1) k.light(p[0], p[1] - 0.16, p[2], c, i, 6, { halo: 0.5, shadow: false, pw });
  });
}

/** Round paper lantern with wire hoops. One of them warms a whole corner; a row of them is a theme park. */
export function paperLantern(k, x, y, z, { r = 0.19, tall = 1.15, c = 0xff5a26, i = 0.3, pw = 0 } = {}) {
  const h = r * tall,
    m = y - 0.12 - h;
  rod(k, 'rubber', PAL.none, [x, y, z], [x, m + h, z], 0.004, { lod: 2 });
  ball(k, 'emit', c, x, m, z, r, { ry: h, e: 0.5, pw });
  for (const s of [-1, 1]) cyl(k, 'paint', PAL.black, x, m + s * h * 0.93 - 0.02, z, r * 0.42, 0.04);
  k.detail(2, () => {
    for (const u of [-0.7, -0.35, 0, 0.35, 0.7]) cyl(k, 'paint', PAL.oxblood, x, m + u * h, z, r * Math.sqrt(1 - u * u) + 0.002, 0.005);
    rod(k, 'canvas', PAL.red, [x, m - h, z], [x, m - h - 0.16, z], 0.008);
  });
  if (i) k.light(x, m - h - 0.06, z, c, i, 6, { halo: 0.9, pw });
}

// ---- small things ---------------------------------------------------------------------------------------------------------------------

/** Enamel mug or tea cup on a saucer. */
function cup(k, x, y, z, c = PAL.white) {
  const o = { lod: 2 };
  cyl(k, 'paint', c, x, y, z, 0.062, 0.008, o);
  cyl(k, 'paint', c, x, y + 0.008, z, 0.036, 0.06, o);
  cyl(k, 'rubber', PAL.woodDark, x, y + 0.066, z, 0.031, 0.004, o);
  ring(k, 'paint', c, x + 0.044, y + 0.04, z, 0.018, { t: 0.02, ...o });
}

/** Kettle, on its little gas stove when stove is true. Steams. */
export function kettle(k, x, y, z, { c = PAL.teal, stove = true, yaw = 0.6 } = {}) {
  small(k, 2, [x, y, z], yaw, () => {
    const b = stove ? 0.1 : 0;
    if (stove) {
      cyl(k, 'paint', PAL.dark, 0, 0, 0, 0.085, 0.045);
      ring(k, 'emit', 0x7fa8ff, 0, 0.062, 0, 0.045, { pitch: HALF, e: 1.6, t: 0.03 });
      for (const a of [0, 1.05, 2.1]) box(k, 'galv', PAL.sootTint, 0, 0.08, 0, 0.2, 0.012, 0.012, { yaw: a });
    }
    ball(k, 'paint', c, 0, b + 0.085, 0, 0.105, { ry: 0.085 });
    cyl(k, 'paint', c, 0, b, 0, 0.09, 0.05);
    cyl(k, 'paint', c, 0, b + 0.16, 0, 0.048, 0.016);
    ball(k, 'paint', PAL.black, 0, b + 0.188, 0, 0.014);
    spike(k, 'paint', c, [0.07, b + 0.06, 0], [1, 0.95, 0], 0.17, 0.03);
    ring(k, 'paint', PAL.black, 0, b + 0.17, 0, 0.085, { t: 0.022 });
    if (stove) k.steamVent(0.17, b + 0.18, 0, 0.05, 0.9, 0.35);
  });
}

/** Table radio with a glowing dial. */
export function radio(k, x, y, z, { yaw = 0, c = PAL.warmTint } = {}) {
  small(k, 2, [x, y, z], yaw, () => {
    box(k, 'ply', c, 0, 0, 0, 0.34, 0.2, 0.12);
    box(k, 'canvas', PAL.woodDark, -0.055, 0.03, 0.061, 0.19, 0.14, 0.004);
    box(k, 'emit', PAL.lampWarm, 0.1, 0.115, 0.061, 0.1, 0.045, 0.004, { e: 1.7 });
    k.detail(2, () => {
      for (const q of [0.075, 0.125]) cyl(k, 'paint', PAL.bone, q, 0.035, 0.066, 0.016, 0.02, { pitch: HALF });
      box(k, 'rubber', PAL.none, 0.108, 0.117, 0.064, 0.004, 0.041, 0.003);
      rod(k, 'galv', PAL.none, [0.14, 0.2, -0.03], [0.32, 0.62, -0.06], 0.004);
      wire(
        k,
        'rubber',
        PAL.none,
        [
          [-0.12, 0.2, 0],
          [-0.1, 0.25, 0],
          [0.1, 0.25, 0],
          [0.12, 0.2, 0],
        ],
        0.006,
      );
    });
  });
}

/** Pile of books, nobody ever squares them up. cover: a sheet of plastic against the drips. */
export function books(k, x, y, z, { n = 6, cover = false, yaw = 0 } = {}) {
  small(k, 2, [x, y, z], yaw, () => {
    let h = 0;
    for (let i = 0; i < n; i++) {
      const t = 0.022 + k.rand() * 0.03,
        w = 0.15 + k.rand() * 0.06,
        a = jitter(k, 0.3),
        o = { yaw: a };
      box(k, 'canvas', pick(k, FADED.slice(1)), 0, h, 0, w, t, w * 1.38, o);
      box(k, 'stucco', PAL.cream, 0.004, h + 0.004, 0, w - 0.004, t - 0.008, w * 1.38 - 0.012, { ...o, lod: 2 });
      h += t;
    }
    if (cover) k.pane(0, 0, 0, 0.27, h + 0.03, 0.34, { o: 0.09, col: false });
  });
}

/** Woven rug with a border and faded bands; dry places only. y: SKIN on a bare roof, DECK under a canopy. */
export function rug(k, x, z, { yaw = 0, y = DECK, w = 1.7, d = 1.15, c = 0x64403a, bands = [0xa98a56, 0x36505a, 0xb9ae92] } = {}) {
  small(k, 1, [x, y, z], yaw, () => {
    box(k, 'canvas', c, 0, 0, 0, w, 0.012, d, { grime: 0.2 });
    const o = { lod: 1, grime: 0.2 };
    for (const s of [-1, 1]) {
      box(k, 'canvas', CREAM, s * (w / 2 + 0.03), 0, 0, 0.06, 0.006, d - 0.04, o);
      box(k, 'canvas', bands[1], s * (w / 2 - 0.16), 0.003, 0, 0.1, 0.0125, d - 0.12, o);
      box(k, 'canvas', bands[1], 0, 0.003, s * (d / 2 - 0.09), w - 0.4, 0.012, 0.05, o);
    }
    spread(5, w * 0.58, (q, i) => box(k, 'canvas', bands[i % 2 ? 0 : 2], q, 0.003, 0, i === 2 ? 0.16 : 0.05, 0.013, d - 0.34, o));
  });
}

// ---- furniture ------------------------------------------------------------------------------------------------------------------------

/** Deep old armchair. Seat 0.42 m: a step up. Vault it from behind (0.95 m). */
export function armchair(k, x, z, { yaw = 0, c = 0x7e564a, cushion = 0xb09258, blanket = 0 } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    const o = { grime: 0.45 };
    for (const [i, j] of CORNERS) cyl(k, 'wood', PAL.woodDark, i * 0.36, 0, j * 0.32, 0.025, 0.1, { lod: 2 });
    box(k, 'canvas', c, 0, 0.09, 0, 0.84, 0.22, 0.78, o);
    box(k, 'canvas', c, 0, 0.29, 0.06, 0.56, 0.15, 0.66, o);
    ball(k, 'canvas', c, 0, 0.42, 0.08, 0.27, { ry: 0.05, rz: 0.3 });
    box(k, 'canvas', c, 0, 0.28, -0.33, 0.66, 0.6, 0.17, { ...o, pitch: -0.16 });
    rod(k, 'canvas', c, [-0.33, 0.87, -0.385], [0.33, 0.87, -0.385], 0.09, o);
    for (const s of [-1, 1]) {
      box(k, 'canvas', c, s * 0.355, 0.2, 0.02, 0.15, 0.36, 0.76, o);
      rod(k, 'canvas', c, [s * 0.36, 0.56, -0.34], [s * 0.36, 0.56, 0.41], 0.088, o);
    }
    k.box(0, 0.05, 0, 0.8, 0.36, 0.72, { m: 'canvas', c, s: 'cloth' });
    k.solid(0, 0.4, -0.34, 0.8, 0.55, 0.2, { s: 'cloth' });
    if (cushion) ball(k, 'canvas', cushion, 0.12, 0.56, -0.17, 0.19, { ry: 0.17, rz: 0.06, q: [-0.12, 0, 0.09, 0.99] });
    if (blanket) {
      // thrown over the back
      const q = { pitch: -0.16, grime: 0.2 };
      box(k, 'canvas', blanket, -0.06, 0.957, -0.387, 0.5, 0.014, 0.19, { grime: 0.2 });
      box(k, 'canvas', blanket, -0.06, 0.5, -0.232, 0.5, 0.47, 0.014, q);
      box(k, 'canvas', blanket, -0.06, 0.58, -0.485, 0.5, 0.38, 0.014, { grime: 0.2 });
      for (const y of [0.53, 0.58, 0.82]) box(k, 'canvas', CREAM, -0.06, y, -0.2245 - (y - 0.735) * 0.16, 0.505, 0.022, 0.006, { ...q, lod: 1 });
    }
  });
}

/** Slatted folding chair. Seat 0.45 m. */
export function foldingChair(k, x, z, { yaw = 0, c = PAL.sage } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    const o = { m: 'galv', c: PAL.darkTint };
    for (const s of [-1, 1]) {
      k.beam([s * 0.2, 0, 0.2], [s * 0.2, 0.86, -0.24], 0.022, 0.022, o);
      k.beam([s * 0.18, 0, -0.22], [s * 0.18, 0.45, 0.17], 0.022, 0.022, { ...o, lod: 1 });
    }
    spread(4, 0.29, (q) => box(k, 'paint', c, 0, 0.44, q, 0.4, 0.016, 0.08, { wet: 0.3 }));
    for (const [y, q] of [
      [0.68, -0.15],
      [0.79, -0.205],
    ])
      box(k, 'paint', c, 0, y, q, 0.4, 0.08, 0.016, { pitch: -0.4 });
    k.solid(0, 0, 0, 0.42, 0.45, 0.42, { s: 'wood', f: POST });
  });
}

/** Round stool, 0.5 m (0.72 for a counter): hop over it. */
export function stool(k, x, z, { h = 0.5, c = OX } = {}) {
  small(k, 1, [x, 0, z], k.rand() * TAU, () => {
    cyl(k, 'paint', c, 0, h - 0.045, 0, 0.165, 0.045, { wet: 0.3 });
    k.solid(0, 0, 0, 0.3, h, 0.3, { s: 'wood', f: POST });
    for (const [i, j] of CORNERS) bar(k, 'rust', PAL.darkTint, [i * 0.13, 0, j * 0.13], [i * 0.075, h - 0.04, j * 0.075], 0.02);
    ring(k, 'rust', PAL.darkTint, 0, h * 0.36, 0, 0.135, { pitch: HALF, t: 0.012, lod: 2 });
  });
}

/** Park bench that came up from the park. Seat 0.45 m, back 0.85: vault it from either side. */
export function bench(k, x, z, { yaw = 0, w = 1.7, c = PAL.green } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    for (const s of [-1, 1]) {
      const q = s * (w / 2 - 0.16),
        o = [0.045, 0.05, { lod: 0 }];
      bar(k, 'paint', PAL.black, [q, 0, 0.22], [q, 0.43, 0.18], ...o);
      bar(k, 'paint', PAL.black, [q, 0, -0.26], [q, 0.43, -0.16], ...o);
      bar(k, 'paint', PAL.black, [q, 0.41, 0.24], [q, 0.41, -0.2], ...o);
      bar(k, 'paint', PAL.black, [q, 0.4, -0.18], [q, 0.86, -0.29], ...o);
      bar(k, 'paint', PAL.black, [q, 0.63, 0.22], [q, 0.63, -0.22], 0.035, 0.03, { lod: 1 });
      bar(k, 'paint', PAL.black, [q, 0.42, 0.2], [q, 0.63, 0.22], 0.03, 0.03, { lod: 1 });
    }
    spread(4, 0.35, (q) => box(k, 'wood', c, 0, 0.44, q, w, 0.03, 0.095, { wet: 0.4 }));
    spread(3, 0.28, (q, i) => box(k, 'wood', c, 0, 0.62 + q, -0.2 - i * 0.032, w, 0.095, 0.028, { pitch: -0.22 }));
    k.solid(0, 0, 0, w, 0.46, 0.46, { s: 'wood' });
    k.solid(0, 0.45, -0.24, w, 0.4, 0.1, { s: 'wood', f: POST });
  });
}

/** Round café table on one leg, 0.74 m: vault it. */
export function bistroTable(k, x, z, { c = PAL.sage, cups = 2, candle = true, glow = 0.12 } = {}) {
  small(k, 1, [x, 0, z], k.rand() * TAU, () => {
    cyl(k, 'paint', PAL.dark, 0, 0, 0, 0.21, 0.035);
    rod(k, 'paint', PAL.dark, [0, 0, 0], [0, 0.71, 0], 0.028);
    cyl(k, 'paint', c, 0, 0.71, 0, 0.36, 0.03, { wet: 0.35 });
    k.solid(0, 0, 0, 0.56, 0.74, 0.56, { s: 'metal', f: POST });
    k.detail(2, () => {
      for (let i = 0; i < cups; i++) cup(k, cos(i * 2.6 + 0.5) * 0.2, 0.74, sin(i * 2.6 + 0.5) * 0.2);
    });
    if (candle) jarLamp(k, 0.03, 0.74, -0.08, { i: glow });
  });
}

/** Trestle table, 0.76 m high: vault it, or step on it by way of a chair. */
export function trestleTable(k, x, z, { yaw = 0, w = 1.8, d = 0.75, c = PAL.none } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    spread(4, d * 0.77, (q) => box(k, 'wood', c, 0, 0.725, q, w, 0.035, d * 0.245, { wet: 0.3 }));
    k.solid(0, 0.3, 0, w, 0.46, d, { s: 'wood' });
    for (const s of [-1, 1]) {
      const q = s * (w / 2 - 0.24);
      for (const j of [-1, 1]) bar(k, 'wood', PAL.darkTint, [q, 0, j * d * 0.44], [q, 0.72, j * d * 0.12], 0.045, 0.06);
      bar(k, 'wood', PAL.darkTint, [q, 0.3, -d * 0.32], [q, 0.3, d * 0.32], 0.03, 0.05, { lod: 1 });
    }
  });
}

// ---- cloth ----------------------------------------------------------------------------------------------------------------------------

/** One piece of laundry pegged to a line that runs along local X; (x, y, z) is the middle of its top edge. Returns nothing, blocks nothing. */
function garment(k, kind, x, y, z, c) {
  const sd = k.rand(),
    piece = (X, Y, w, h, o) => quad(k, 'cloth', c, x + X, y - Y - h, z, w, h, { an: ANIM.flutter, sd, ...o });
  if (kind === 'shirt') {
    piece(0, 0, 0.5, 0.66);
    for (const s of [-1, 1]) piece(s * 0.315, 0, 0.17, 0.5, { roll: s * 0.16 });
    quad(k, 'canvas', PAL.dark, x, y - 0.05, z + 0.006, 0.15, 0.05, { lod: 2 });
  } else if (kind === 'trousers') {
    piece(0, 0, 0.42, 0.26);
    for (const s of [-1, 1]) piece(s * 0.11, 0.25, 0.19, 0.74, { roll: s * 0.03 });
  } else if (kind === 'dress') {
    piece(0, 0, 0.34, 0.4);
    for (const s of [-1, 0, 1]) piece(s * 0.145, 0.38, 0.2, 0.62, { roll: s * 0.13, yaw: s * 0.3 });
  } else if (kind === 'sheet')
    for (let i = 0; i < 5; i++) piece((i - 2) * 0.27, 0, 0.3, 1.35, { yaw: i % 2 ? 0.42 : -0.42 }); // pleats, so that light falls into the folds
  else if (kind === 'towel') for (const s of [-1, 1]) piece(s * 0.13, 0, 0.28, 0.82, { yaw: s * 0.3 });
  else
    for (const s of [-1, 1]) {
      piece(s * 0.075, 0, 0.09, 0.27);
      piece(s * 0.075 + 0.03, 0.24, 0.13, 0.08);
    } // socks
  k.detail(2, () => {
    for (const s of [-1, 1]) box(k, 'wood', PAL.none, x + s * WIDTH[kind] * 0.36, y - 0.045, z, 0.012, 0.07, 0.022);
  });
}
const WIDTH = { shirt: 0.86, trousers: 0.46, dress: 0.5, sheet: 1.4, towel: 0.56, socks: 0.3 };

/** Clothes line between two points, about three quarters full. Run straight through it. sheets: only bed linen, the best thing to hang a lamp behind. */
export function washLine(k, a, b, { sag = 0.12, fill = 0.75, sheets = false } = {}) {
  const d = vsub(b, a),
    len = hypot(d[0], d[2]);
  k.at(a, Math.atan2(-d[2], d[0]), () => {
    k.cable([0, 0, 0], [len, d[1], 0], sag, { t: 0.008, n: 8, c: PAL.pale });
    for (let q = 0.25; q < len - 0.3;) {
      const kind = sheets ? 'sheet' : pick(k, ['shirt', 'shirt', 'trousers', 'sheet', 'towel', 'socks', 'dress']),
        w = WIDTH[kind],
        u = (q + w / 2) / len;
      if (q + w > len - 0.2) break;
      if (k.rand() < fill)
        garment(
          k,
          kind,
          q + w / 2,
          d[1] * u - sag * 4 * u * (1 - u) + 0.01,
          0,
          kind === 'sheet' ? pick(k, [FADED[0], FADED[0], FADED[1], FADED[6]]) : pick(k, FADED),
        );
      q += w + 0.06 + k.rand() * 0.16;
    }
  });
}

/**
 * Rotary-free washing: two T-posts, a few lines, and a little tarp above because it never stops raining. Dry patch underneath.
 * Run through the washing; the tarp (2.35 m at its edges) is a soft landing.
 */
export function washing(k, x, z, { yaw = 0, w = 4.6, lines = 2, tarp = true, c = 0x6d7f8c, lamp = true } = {}) {
  k.at([x, 0, z], yaw, () => {
    const arm = (lines - 1) * 0.44 + 0.3;
    for (const s of [-1, 1]) {
      rod(k, 'galv', PAL.none, [(s * w) / 2, 0, 0], [(s * w) / 2, 2.72, 0], 0.03);
      bar(k, 'galv', PAL.none, [(s * w) / 2, 2.06, -arm / 2], [(s * w) / 2, 2.06, arm / 2], 0.04);
      cyl(k, 'concrete', PAL.grey, (s * w) / 2, 0, 0, 0.2, 0.09, { lod: 1 });
    }
    spread(lines, (lines - 1) * 0.44, (q) => washLine(k, [-w / 2, 2.06, q], [w / 2, 2.06, q], { sag: 0.1 }));
    if (!tarp) return;
    const e = arm / 2 + 0.45,
      o = { m: 'canvas', c, f: F.SOFT, wet: 0.2, grime: 0.5 };
    for (const s of [-1, 1]) {
      k.ramp([0, 2.7, 0], [0, 2.36, s * e], w + 0.7, 0.015, { ...o });
      for (const j of [-1, 1])
        rod(k, 'rubber', PAL.pale, [j * (w / 2 + 0.33), 2.36, s * e], [j * (w / 2 + 0.75), 0, s * (e + 0.35)], 0.005, { lod: 1 });
    }
    if (lamp) pendant(k, 0.3, 2.68, 0, { drop: 0.16, i: 0.55, r: 6.5 });
  });
}

/** Flags of faded cloth on a line, one every 0.3 m. */
export function bunting(k, a, b, sag = 0.6, { colors = [0x5e7d96, 0xd9d2c0, 0xa85a48, 0x6e8b70, 0xc9a552], size = 0.24, every = 0.32 } = {}) {
  const d = vsub(b, a),
    yaw = Math.atan2(-d[2], d[0]);
  let i = 0;
  k.cable(a, b, sag, { t: 0.008, c: PAL.pale, n: round(vlen(d) / every) }, (p) =>
    quad(k, 'cloth', colors[i++ % colors.length], p[0], p[1] - size * 1.15, p[2], size, size * 1.15, { yaw, an: ANIM.flutter, lod: 1 }),
  );
}

/** Umbrella. kind 'open': dropped on its side, 'closed': leaning on something behind it (-Z), 'market': a parasol on a stand, 2.4 m to its rim, dry underneath, a soft landing on top. */
export function umbrella(k, x, z, { kind = 'open', yaw = 0, c = PAL.oxblood, r = 1.45 } = {}) {
  k.at([x, 0, z], yaw, () => {
    if (kind === 'market') {
      cyl(k, 'concrete', PAL.grey, 0, 0, 0, 0.3, 0.12);
      rod(k, 'wood', PAL.warmTint, [0, 0, 0], [0, 2.9, 0], 0.026);
      cone(k, 'canvas', c, 0, 2.42, 0, r, 0.44, { wet: 0.2 });
      k.solid(0, 2.6, 0, r * 1.4, 0.14, r * 1.4, { s: 'cloth', f: F.SOFT });
      ball(k, 'wood', PAL.warmTint, 0, 2.92, 0, 0.035);
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8,
          p = [cos(a) * r, 2.425, sin(a) * r];
        rod(k, 'wood', PAL.warmTint, [0, 2.4, 0], p, 0.012, { lod: 1 });
        bar(k, 'canvas', PAL.sootTint, [0, 2.87, 0], [p[0], 2.44, p[2]], 0.012, 0.012, { lod: 2 });
      }
      k.detail(1, () => {
        for (let i = 0; i < 16; i++) {
          const a = ((i + 0.5) * TAU) / 16;
          quad(k, 'cloth', c, cos(a) * r * 0.985, 2.27, sin(a) * r * 0.985, r * 0.4, 0.16, { yaw: HALF - a, an: ANIM.sway, sd: 0.3 });
        }
      });
    } else if (kind === 'closed') {
      k.at([0, 0, 0], [-0.1, 0, 0, 0.995], () => {
        spike(k, 'canvas', c, [0, 0.72, 0], [0, -1, 0], 0.62, 0.05);
        rod(k, 'galv', PAL.none, [0, 0.02, 0], [0, 0.9, 0], 0.006);
        wire(
          k,
          'wood',
          PAL.woodDark,
          [
            [0, 0.82, 0],
            [0, 0.93, 0],
            [0.03, 0.965, 0],
            [0.065, 0.94, 0],
          ],
          0.012,
        );
      });
    } else {
      k.at([0, 0.45, 0], qAxis(1, 0, 0, 1.15), () => {
        cone(k, 'canvas', c, 0, 0.06, 0, 0.52, 0.2);
        rod(k, 'galv', PAL.none, [0, 0.3, 0], [0, -0.5, 0], 0.006);
        wire(
          k,
          'wood',
          PAL.woodDark,
          [
            [0, -0.42, 0],
            [0, -0.52, 0],
            [0.035, -0.555, 0],
            [0.07, -0.52, 0],
          ],
          0.012,
        );
        for (let i = 0; i < 8; i++) {
          const a = (i * TAU) / 8;
          bar(k, 'paint', PAL.dark, [0, 0.262, 0], [cos(a) * 0.53, 0.06, sin(a) * 0.53], 0.008, 0.008, { lod: 2 });
        }
      });
    }
  });
}

// ---- roofs over things ----------------------------------------------------------------------------------------------------------------

/** Drops gathering along an edge that runs along local X, w wide, before they let go. They catch the lamp behind them. */
function beads(k, w, y, z) {
  k.detail(2, () => {
    for (let q = -w / 2 + 0.05; q < w / 2; q += 0.05 + k.rand() * 0.22) box(k, 'glass', PAL.white, q, y - 0.022, z, 0.011, 0.02, 0.011);
  });
}

/**
 * Roof on four posts, open all round: a dry place with a lamp, and somewhere to land. It rises towards local -Z and drips off the front edge
 * at +Z, 2.35 m up: jump and pull yourself onto it. Furnish it from the same frame.
 * kind: 'tin' corrugated sheets, 'canvas' slack sailcloth, 'awning' striped shop canvas with a valance. Both cloth kinds are soft landings.
 * grab: false = its edges cannot be grabbed, for shelters that people jump about in.
 */
export function canopy(
  k,
  x,
  z,
  {
    yaw = 0,
    w = 3.6,
    d = 2.8,
    h = 2.35,
    kind = 'tin',
    c,
    c2 = PAL.cream,
    lamps = 1,
    lamp = PAL.lampWarm,
    i = 0.75,
    floor = 'wood',
    grab = true,
    pw = 0,
  } = {},
) {
  k.at([x, 0, z], yaw, () => {
    const hold = grab ? 0 : F.NOGRAB,
      rise = 0.42,
      tin = kind === 'tin',
      sag = kind === 'canvas' ? 0.13 : 0,
      o = tin ? { m: 'wood', c: PAL.woodDark } : { m: 'galv', c: PAL.none },
      t = tin ? 0.09 : 0.05;
    const at = (u) => [0, h + rise * (1 - u) - sag * 4 * u * (1 - u), (u - 0.5) * (d + 0.5)]; // u runs down the slope, back to front
    for (const s of [-1, 1]) {
      const q = s * (w / 2 - 0.06);
      for (const [j, y] of [
        [1, h - 0.02],
        [-1, h + rise - 0.06],
      ])
        k.box(q, 0, j * (d / 2 - 0.06), t, y, t, { ...o, turn: tin, col: tin, f: POST });
      bar(k, o.m, o.c, [q, h + rise - 0.13, -d / 2], [q, h - 0.05, d / 2], t * 0.7, t);
      if (tin)
        for (const [j, y] of [
          [1, h],
          [-1, h + rise],
        ])
          bar(k, o.m, o.c, [q, y - 0.45, j * (d / 2 - 0.08)], [q - s * 0.34, y - 0.1, j * (d / 2 - 0.08)], 0.045, 0.06, { lod: 1 });
    }
    for (const [y, j] of [
      [h - 0.03, d / 2 - 0.06],
      [h + rise - 0.1, -d / 2 + 0.06],
    ])
      box(k, o.m, o.c, 0, y - t, j, w + 0.16, t * 1.2, t * 0.7);
    k.detail(1, () =>
      spread(round(w / 0.9), w - 1.2, (q) => bar(k, o.m, o.c, [q, h + rise - 0.08, -d / 2 - 0.1], [q, h - 0.02, d / 2 + 0.1], t * 0.55, t * 0.6)),
    );
    if (tin) {
      const n = round(w / 0.82);
      for (let j = 0; j < n; j++) {
        const q = ((j + 0.5) / n - 0.5) * (w + 0.3),
          up = (j % 2) * 0.014 + 0.025;
        k.ramp(vadd(at(-0.03 - k.rand() * 0.02), [q, up, 0]), vadd(at(1.02), [q, up, 0]), (w + 0.3) / n + 0.09, 0.012, {
          m: 'corrugated',
          c: k.rand() < 0.35 ? 0xc79a80 : (c ?? PAL.none),
          wet: 0.2,
          grime: 0.8,
          col: false,
        });
      }
      k.ramp(vadd(at(0), [0, 0.03, 0]), vadd(at(1), [0, 0.03, 0]), 0.2, 0.05, { m: 'wood', c: PAL.darkTint, col: false });
      box(k, 'brick', PAL.sootTint, w * 0.3, h + rise + 0.03, -d * 0.4, 0.22, 0.07, 0.11, { yaw: 0.4 });
      box(k, 'rubber', PAL.none, -w * 0.22, h + rise * 0.6 + 0.04, -d * 0.1, 0.5, 0.05, 0.3, { yaw: 0.3, pitch: 0.15, lod: 1 });
      k.solid(0, h + rise / 2 - 0.02, 0, w + 0.3, 0.06, d + 0.5, { pitch: Math.atan2(rise, d + 0.5), s: 'metal', f: hold });
    } else if (kind === 'canvas') {
      for (let j = 0; j < 4; j++)
        k.ramp(at(j / 4), at((j + 1) / 4 + 0.004), w + 0.35, 0.014, { m: 'canvas', c: c ?? 0x8d9682, wet: 0.35, grime: 0.6, f: F.SOFT | hold });
      for (const s of [-1, 1])
        for (const [u, r] of [
          [0, -1],
          [1, 1],
        ]) {
          const p = at(u);
          rod(k, 'canvas', PAL.cream, [s * (w / 2 + 0.17), p[1], p[2]], [s * (w / 2 + 0.75), 0, p[2] + r * 0.6], 0.007, { lod: 1 });
        }
    } else {
      const n = round(w / 0.3) | 1,
        sw = (w + 0.3) / n;
      for (let j = 0; j < n; j++) {
        const q = [(j - (n - 1) / 2) * sw, 0, 0];
        k.ramp(vadd(at(0), q), vadd(at(1), q), sw, 0.014, { m: 'canvas', c: j % 2 ? c2 : (c ?? PAL.oxblood), wet: 0.2, grime: 0.6, col: false });
        quad(k, 'cloth', j % 2 ? c2 : (c ?? PAL.oxblood), q[0], h - 0.24, d / 2 + 0.25, sw, 0.24, { an: ANIM.sway, sd: 0.4 });
      }
      k.solid(0, h + rise / 2 - 0.05, 0, w + 0.3, 0.06, d + 0.5, { pitch: Math.atan2(rise, d + 0.5), s: 'cloth', f: F.SOFT | hold });
    }
    beads(k, w + 0.2, kind === 'awning' ? h - 0.25 : h - 0.01, d / 2 + (tin ? 0.29 : 0.25));
    if (floor) box(k, floor, floor === 'wood' ? 0xa99c8c : PAL.pale, 0, 0, 0, w - 0.1, DECK, d - 0.1, { grime: 0.7 });
    if (lamps)
      spread(lamps, w * 0.55, (q) =>
        pendant(k, q, h + rise / 2 - 0.06, 0.1, { c: lamp, i: i / Math.sqrt(lamps), pw, shade: tin ? PAL.green : PAL.dark }),
      );
  });
}

// ---- plants ---------------------------------------------------------------------------------------------------------------------------

const GREENS = [PAL.leaf, PAL.leafDark, PAL.leafWarm, 0x47704a, 0x6d8a52];

/** Potted plant. kind: 'shrub' 'fern' 'blades' 'rubber' 'flowers' 'herbs'. tin: grows in an old oil can. Leaves never block the way. */
export function pot(k, x, z, { kind = 'shrub', s = 1, y = 0, c = CLAY, bloom = 0xb8503f, tin = false } = {}) {
  small(k, 1, [x, y, z], k.rand() * TAU, () => {
    const r = 0.15 * s,
      h = (tin ? 0.32 : 0.27) * s,
      g = () => pick(k, GREENS);
    if (tin) {
      box(k, 'paint', pick(k, FADED), 0, 0, 0, r * 1.75, h, r * 1.75, { grime: 0.9 });
      box(k, 'gravel', PAL.woodDark, 0, h, 0, r * 1.6, 0.004, r * 1.6);
    } else {
      cyl(k, 'stucco', c, 0, 0, 0, r, h, { grime: 0.6 });
      cyl(k, 'stucco', c, 0, h - 0.055 * s, 0, r * 1.13, 0.06 * s);
      cyl(k, 'gravel', PAL.woodDark, 0, h + 0.005 * s, 0, r, 0.004);
    }
    if (kind === 'fern') {
      bush(k, g(), 0, h + 0.13 * s, 0, 0.2 * s, { ry: 0.12 * s });
      k.detail(1, () => {
        for (let i = 0; i < 11; i++) {
          const a = i * 2.4,
            e = 0.35 + k.rand() * 0.6;
          spike(k, 'leaf', PAL.leaf, [cos(a) * 0.05, h, sin(a) * 0.05], [cos(a), e, sin(a)], (0.36 + k.rand() * 0.14) * s, 0.028 * s);
        }
      });
    } else if (kind === 'blades')
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4,
          q = 0.02 + i * 0.008;
        spike(
          k,
          'leaf',
          i % 3 ? 0x5f7f55 : 0x93a06a,
          [cos(a) * q * s, h - 0.02, sin(a) * q * s],
          [cos(a) * 0.17, 1, sin(a) * 0.17],
          (0.36 + k.rand() * 0.3) * s,
          0.032 * s,
        );
      }
    else if (kind === 'rubber') {
      wire(
        k,
        'wood',
        PAL.woodDark,
        [
          [0, h, 0],
          [0.03 * s, h + 0.4 * s, 0],
          [0, h + 0.85 * s, 0.03],
        ],
        0.011 * s,
      );
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4,
          v = h + (0.2 + i * 0.062) * s,
          d = vnorm([cos(a), 0.75 - i * 0.02, sin(a)]),
          l = 0.12 * s;
        ball(k, 'leaf', i > 8 ? PAL.leafWarm : 0x3f6a44, d[0] * l, v + d[1] * l, d[2] * l, 0.055 * s, {
          ry: 0.13 * s,
          rz: 0.008,
          q: qFromTo([0, 1, 0], d),
        });
      }
    } else if (kind === 'flowers') {
      bush(k, g(), 0, h + 0.13 * s, 0, 0.2 * s);
      bush(k, bloom, 0, h + 0.2 * s, 0, 0.17 * s, { ry: 0.12 * s });
    } else if (kind === 'herbs') for (let i = 0; i < 3; i++) bush(k, g(), cos(i * 2.1) * r * 0.5, h + 0.06 * s, sin(i * 2.1) * r * 0.5, 0.1 * s);
    else {
      bush(k, g(), 0, h + 0.17 * s, 0, 0.22 * s);
      bush(k, g(), 0.07 * s, h + 0.33 * s, 0.04 * s, 0.15 * s);
    }
  });
}

/** A handful of mismatched pots crowding together along local X, tall ones at the back. */
export function pots(k, x, z, { yaw = 0, n = 6, w = 1.6 } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    const kinds = ['shrub', 'blades', 'flowers', 'fern', 'rubber', 'herbs', 'flowers', 'shrub'],
      from = Math.floor(k.rand() * 8);
    for (let i = 0; i < n; i++) {
      const back = i % 2 === 0;
      pot(k, ((i + 0.5) / n - 0.5) * w + jitter(k, 0.05), (back ? -0.16 : 0.17) + jitter(k, 0.05), {
        kind: kinds[(from + i) % 8],
        s: (back ? 1.25 : 0.85) + k.rand() * 0.3,
        tin: k.rand() < 0.3,
        c: pick(k, [CLAY, CLAY, 0x857062, 0x4f6f70, PAL.bone]),
        bloom: pick(k, [0xb8503f, 0xd8b04a, 0xc9c3d8, 0xc77f8c]),
      });
    }
  });
}

const SOIL = 0x5b4738;

/** Crown of leaves: n clumps of radius r on the skin of an ellipsoid (R wide, H high). */
function crown(k, x, y, z, R, H, n, r) {
  for (let i = 0; i < n; i++) {
    const u = 1 - (2 * i + 1) / n,
      a = i * 2.39996,
      q = Math.sqrt(1 - u * u) * (0.8 + k.rand() * 0.3);
    bush(k, pick(k, GREENS), x + cos(a) * q * R, y + u * H, z + sin(a) * q * R, r * (0.85 + k.rand() * 0.35), { ry: r * 0.8 });
  }
}

/** Small tree in a slatted crate, about 2.3 m. The crate (0.55 m) is a step for a vault; the leaves are air. */
export function crateTree(k, x, z, { h = 2.3, fruit = 0 } = {}) {
  k.at([x, 0, z], k.rand() * TAU, () => {
    k.box(0, 0.05, 0, 0.6, 0.47, 0.6, { m: 'gravel', c: SOIL, s: 'wood', f: F.SOFT });
    k.detail(1, () => {
      for (let i = 0; i < 4; i++)
        for (const y of [0.06, 0.22, 0.38]) k.at([0, y, 0], i * HALF, () => box(k, 'wood', PAL.none, 0, 0, 0.31, 0.66, 0.13, 0.025));
    });
    for (const [i, j] of CORNERS) box(k, 'wood', PAL.darkTint, i * 0.31, 0, j * 0.31, 0.07, 0.55, 0.07, { turn: true });
    const top = h - 0.62;
    wire(
      k,
      'wood',
      PAL.woodDark,
      [
        [0, 0.45, 0],
        [0.05, 0.45 + (top - 0.45) * 0.5, 0.02],
        [0, top, -0.02],
      ],
      0.028,
    );
    for (let i = 0; i < 3; i++)
      rod(k, 'wood', PAL.woodDark, [0.02, top * 0.8, 0], [cos(i * 2.1) * 0.32, top + 0.22, sin(i * 2.1) * 0.32], 0.014, { lod: 1 });
    crown(k, 0, top + 0.28, 0, 0.36, 0.36, 9, 0.29);
    if (fruit)
      k.detail(2, () => {
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4,
            u = 0.5 - i * 0.12;
          ball(k, 'paint', fruit, cos(a) * 0.55, top + 0.28 + u * 0.5, sin(a) * 0.55, 0.037);
        }
      });
  });
}

/** A proper tree that outgrew its box, 4 to 5 m, with a bench around it (0.45 m) and a small lamp in the roots. Climb the box, not the leaves. */
export function roofTree(k, x, z, { h = 4.6, R = 1.35, lamp = true, pw = 0, seat = true } = {}) {
  k.at([x, 0, z], k.rand() * TAU, () => {
    k.box(0, 0, 0, 1.5, 0.62, 1.5, { m: 'wood', c: PAL.woodDark, f: F.SOFT });
    box(k, 'gravel', SOIL, 0, 0.62, 0, 1.36, 0.02, 1.36, { wet: 0.3 });
    if (seat)
      for (let i = 0; i < 4; i++)
        k.at([0, 0, 0], i * HALF, () => {
          for (const q of [0.84, 0.97, 1.1]) box(k, 'wood', PAL.none, 0, 0.42, q, 2 * q + 0.1, 0.035, 0.115, { wet: 0.4 });
          for (const s of [-1, 1]) box(k, 'wood', PAL.darkTint, s * 0.75, 0, 0.98, 0.07, 0.42, 0.28, { turn: true, lod: 1 });
        });
    if (seat) k.solid(0, 0, 0, 2.3, 0.45, 2.3, { s: 'wood' });
    const t = h - 2 * R * 0.8,
      bend = [jitter(k, 0.18), jitter(k, 0.18)],
      fork = [bend[0], t * 0.72, bend[1]],
      tip = [bend[0] * 0.4, t + 0.5, bend[1] * 0.4];
    k.pipe([0, 0.55, 0], fork, 0.095, { m: 'stave', c: PAL.none, s: 'wood', f: POST });
    rod(k, 'stave', PAL.none, fork, tip, 0.06);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.1 + 0.4;
      rod(k, 'wood', PAL.woodDark, i % 2 ? fork : vlerp(fork, tip, 0.5), [cos(a) * R * 0.72, t + 0.3 + (i % 3) * 0.32, sin(a) * R * 0.72], 0.032, {
        lod: 1,
      });
    }
    crown(k, 0, h - R * 0.85, 0, R * 0.92, R * 0.74, 22, 0.56);
    crown(k, 0, h - R * 0.9, 0, R * 0.45, R * 0.35, 5, 0.6);
    k.detail(2, () => {
      for (let i = 0; i < 14; i++) {
        const a = k.rand() * TAU,
          q = 1.3 + k.rand() * 1.5;
        box(k, 'leaf', PAL.leafWarm, cos(a) * q, SKIN, sin(a) * q, 0.07, 0.004, 0.045, { yaw: a * 3 });
      }
    }); // what the wind took
    if (lamp) {
      cyl(k, 'paint', PAL.black, 0.5, 0.62, 0.42, 0.05, 0.1);
      cyl(k, 'emit', PAL.lampWarm, 0.5, 0.72, 0.42, 0.042, 0.006, { e: 7, pw });
      k.light(0.5, 0.82, 0.42, PAL.lampWarm, 0.7, 6.5, { dir: [-0.12, 1, -0.1], cone: 120, halo: 0.6, pw });
    }
  });
}

/** Vegetables in a box of scaffold boards, 0.42 m: run over it, it breaks a fall. crop: 'tomato' 'salad' 'leeks' 'beans'. */
export function raisedBed(k, x, z, { yaw = 0, w = 2.4, d = 1, crop = 'tomato' } = {}) {
  k.at([x, 0, z], yaw, () => {
    const h = 0.42,
      y = 0.37;
    for (const s of [-1, 1]) {
      box(k, 'wood', PAL.none, 0, 0, s * (d / 2 - 0.022), w, h, 0.045, { grime: 0.9 });
      box(k, 'wood', PAL.none, s * (w / 2 - 0.022), 0, 0, 0.045, h, d - 0.09, { grime: 0.9 });
    }
    for (const [i, j] of CORNERS)
      box(k, 'wood', PAL.darkTint, i * (w / 2 - 0.08), 0, j * (d / 2 - 0.08), 0.07, h + 0.03, 0.07, { turn: true, lod: 1 });
    k.box(0, 0, 0, w - 0.06, y, d - 0.06, { m: 'gravel', c: SOIL, wet: 0.35, f: F.SOFT });
    k.detail(1, () => vegetables(k, crop, w, d, y));
  });
}

function vegetables(k, crop, w, d, y) {
  const n = round(w / (crop === 'tomato' ? 0.44 : crop === 'leeks' ? 0.17 : 0.3));
  if (crop === 'tomato')
    spread(n, w - 0.5, (q, i) => {
      const j = (i % 2 ? 1 : -1) * d * 0.18;
      rod(k, 'wood', PAL.warmTint, [q, y, j], [q + jitter(k, 0.04), 1.75, j + jitter(k, 0.04)], 0.01);
      for (const [v, r] of [
        [0.32, 0.2],
        [0.62, 0.2],
        [0.92, 0.17],
        [1.16, 0.12],
      ])
        bush(k, v > 0.8 ? PAL.leaf : PAL.leafDark, q + jitter(k, 0.05), y + v, j + jitter(k, 0.05), r);
      k.detail(2, () => {
        for (let t = 0; t < 5; t++)
          ball(k, 'paint', t % 3 ? 0xc23a22 : 0xb7a040, q + cos(t * 2.4) * 0.15, y + 0.25 + t * 0.13, j + sin(t * 2.4) * 0.15, 0.032);
      });
    });
  else if (crop === 'beans')
    for (const s of [-1, 1]) {
      const q = s * w * 0.26,
        tip = [q, 2.05, 0];
      for (let i = 0; i < 5; i++) {
        const f = [q + cos(i * 1.257) * 0.36, y, sin(i * 1.257) * 0.33];
        rod(k, 'wood', PAL.warmTint, f, tip, 0.01);
        for (const u of [0.18, 0.42, 0.64]) {
          const p = vlerp(f, tip, u + jitter(k, 0.06));
          bush(k, pick(k, GREENS), p[0], p[1], p[2], 0.15);
        }
      }
    }
  else
    for (const j of crop === 'leeks' ? [-0.3, -0.1, 0.1, 0.3] : [-0.26, 0.02, 0.3])
      spread(n, w - 0.36, (q, i) => {
        const X = q + jitter(k, 0.03),
          Z = j * d + jitter(k, 0.02);
        if (crop === 'leeks')
          for (const a of [0, 2.1, 4.2])
            spike(k, 'leaf', i % 3 ? 0x6b8f66 : 0x57796b, [X, y, Z], [cos(a + i) * 0.35, 1, sin(a + i) * 0.35], 0.34 + k.rand() * 0.1, 0.016, {
              lod: 1,
            });
        else {
          const red = (i + round(j * 10)) % 3 === 0;
          bush(k, red ? 0x6e3f45 : 0x7fa057, X, y + 0.06, Z, 0.13, { ry: 0.085, lod: 1 });
        }
      });
  k.detail(2, () => box(k, 'wood', PAL.white, -w / 2 + 0.14, y, d / 2 - 0.14, 0.045, 0.16, 0.006, { yaw: 0.3, turn: true }));
}

/** Cast-iron bath on lion's feet, long since a flower bed. 0.62 m: vault it; the soil breaks a fall. */
export function bathPlanter(k, x, z, { yaw = 0, c = PAL.white, bloom = [0xb8503f, 0xc7a24a, 0x9d8fb8] } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    for (const [r, y, h] of [
      [0.3, 0.13, 0.12],
      [0.345, 0.22, 0.34],
      [0.375, 0.55, 0.045],
    ]) {
      box(k, 'paint', c, 0, y, 0, 0.86, h, r * 2, { grime: 0.8 });
      for (const s of [-1, 1]) cyl(k, 'paint', c, s * 0.43, y, 0, r, h, { grime: 0.8 });
    }
    for (const [i, j] of CORNERS) {
      ball(k, 'paint', PAL.dark, i * 0.5, 0.075, j * 0.2, 0.055, { ry: 0.075 });
    }
    box(k, 'gravel', SOIL, 0, 0.592, 0, 0.86, 0.006, 0.64);
    for (const s of [-1, 1]) cyl(k, 'gravel', SOIL, s * 0.43, 0.592, 0, 0.32, 0.006);
    wire(
      k,
      'copper',
      PAL.none,
      [
        [0.8, 0.5, 0],
        [0.8, 0.74, 0],
        [0.76, 0.78, 0],
        [0.7, 0.76, 0],
      ],
      0.014,
      { lod: 1 },
    );
    for (const s of [-1, 1]) box(k, 'copper', PAL.none, 0.8, 0.69, s * 0.07, 0.035, 0.03, 0.05, { lod: 2 });
    k.solid(0, 0, 0, 1.6, 0.6, 0.72, { s: 'foliage', f: F.SOFT });
    spread(6, 1.15, (q, i) => {
      bush(k, pick(k, GREENS), q, 0.72, jitter(k, 0.1), 0.19);
      bush(k, bloom[i % 3], q + jitter(k, 0.05), 0.8, jitter(k, 0.14), 0.15, { ry: 0.11 });
    });
  });
}

/** Lattice with something climbing up it, 2.1 m, in a trough. Reads as a hedge: run at it to climb over. bloom: 0 for ivy. */
export function trellis(k, x, z, { yaw = 0, w = 2.2, h = 2.1, bloom = 0xd8d2c8 } = {}) {
  k.at([x, 0, z], yaw, () => {
    k.box(0, 0, 0, w, 0.34, 0.36, { m: 'wood', c: PAL.woodDark, grime: 0.8 });
    box(k, 'gravel', SOIL, 0, 0.34, 0, w - 0.08, 0.01, 0.28);
    spread(round(w / 0.3), w - 0.1, (q) => box(k, 'wood', PAL.none, q, 0.2, -0.08, 0.03, h - 0.2, 0.018, { turn: true }));
    spread(round(h / 0.32), h - 0.7, (q) => box(k, 'wood', PAL.none, 0, q + h / 2 + 0.2, -0.06, w, 0.03, 0.018, { lod: 1 }));
    k.solid(0, 0.3, -0.07, w, h - 0.3, 0.12, { s: 'foliage' });
    const n = round(w * h * 6.5);
    for (let i = 0; i < n; i++) {
      const u = Math.pow(k.rand(), 1.35),
        q = jitter(k, w / 2 - 0.08) * (1 - u * 0.2);
      bush(k, pick(k, GREENS), q, 0.42 + u * (h - 0.42), jitter(k, 0.05), 0.18 + k.rand() * 0.12, { lod: i % 2 });
      if (bloom && i % 3 === 0) bush(k, bloom, q + 0.05, 0.5 + u * (h - 0.42), 0.07, 0.1, { lod: 1 });
    }
  });
}

/** Rain barrel, 0.92 m, always full: the best small mirror there is. drum: a blue plastic one. pipe: height of a downpipe that feeds it from behind (-Z). */
export function waterButt(k, x, z, { drum = false, pipe = 0, can = true } = {}) {
  small(k, 1, [x, 0, z], 0, () => {
    const r = drum ? 0.29 : 0.33,
      h = 0.92;
    for (const s of [-1, 1]) box(k, 'concrete', PAL.grey, s * 0.17, 0, 0, 0.19, 0.12, 0.5, { lod: 1 });
    k.cyl(0, 0.12, 0, r, h - 0.12, { m: drum ? 'paint' : 'stave', c: drum ? 0x3f6f9e : PAL.warmTint, grime: 0.8, s: 'wood', yaw: k.rand() * TAU });
    for (const y of drum ? [0.36, 0.64] : [0.17, 0.34, 0.68, 0.84])
      cyl(k, drum ? 'paint' : 'rust', drum ? 0x3f6f9e : PAL.none, 0, y, 0, r + 0.008, 0.04, { lod: 1 });
    ring(k, drum ? 'paint' : 'stave', drum ? 0x3f6f9e : PAL.warmTint, 0, h + 0.005, 0, r - 0.02, { pitch: HALF, t: 0.05 });
    cyl(k, 'water', 0x1d3440, 0, h - 0.004, 0, r - 0.03, 0.006);
    rod(k, 'copper', PAL.none, [0, 0.3, r - 0.01], [0, 0.3, r + 0.08], 0.014, { lod: 2 });
    if (pipe) {
      wire(
        k,
        'galv',
        PAL.none,
        [
          [0, pipe, -r - 0.1],
          [0, h + 0.42, -r - 0.1],
          [0, h + 0.16, -0.08],
        ],
        0.04,
      );
    }
    if (can) wateringCan(k, 0.42, 0, 0.42);
  });
}

function wateringCan(k, x, y, z, c = PAL.none) {
  small(k, 2, [x, y, z], k.rand() * TAU, () => {
    cyl(k, 'galv', c, 0, 0, 0, 0.1, 0.22);
    rod(k, 'galv', c, [0.08, 0.05, 0], [0.33, 0.27, 0], 0.014);
    spike(k, 'galv', c, [0.36, 0.3, 0], [-1, -0.88, 0], 0.07, 0.042);
    wire(
      k,
      'galv',
      c,
      [
        [-0.09, 0.05, 0],
        [-0.19, 0.16, 0],
        [-0.12, 0.3, 0],
        [0.04, 0.3, 0],
        [0.06, 0.22, 0],
      ],
      0.008,
      { lod: 2 },
    );
  });
}

// ---- animals --------------------------------------------------------------------------------------------------------------------------

/**
 * Somebody's cat. pose: 'sit' upright with its tail round its feet, 'loaf', 'sleep' curled up. y: what it sits on. chest: a paler bib,
 * tabby: colour of its stripes (0 for none). It never moves and it is never in the way.
 */
export function cat(k, x, z, { y = 0, yaw = 0, pose = 'sit', c = 0x26262a, chest = 0, tabby = 0 } = {}) {
  const fur = (X, Y, Z, r, o) => ball(k, 'canvas', c, X, Y, Z, r, o),
    stripe = (X, Y, Z, r, o) => tabby && ball(k, 'canvas', tabby, X, Y, Z, r, { lod: 2, ...o });
  const tail = (pts) => {
    wire(k, 'canvas', c, pts, 0.0145);
    fur(...pts.at(-1), 0.0145);
  };
  const head = (X, Y, Z, turn, nod = 0) =>
    k.at([X, Y, Z], turn, () =>
      k.at([0, 0, 0], qAxis(1, 0, 0, nod), () => {
        fur(0, 0, 0, 0.054, { ry: 0.047, rz: 0.05 });
        for (const s of [-1, 1]) ball(k, 'canvas', chest || c, s * 0.014, -0.017, 0.04, 0.019, { ry: 0.015, rz: 0.018 });
        for (const s of [-1, 1]) spike(k, 'canvas', c, [s * 0.029, 0.024, 0], [s * 0.28, 1, -0.05], 0.045, 0.018);
        for (const q of [-0.016, 0, 0.016]) stripe(q, 0.025, 0.018, 0.0045, { ry: 0.022, rz: 0.03 });
        if (pose !== 'sleep') for (const s of [-1, 1]) ball(k, 'emit', 0xc8b050, s * 0.021, 0.006, 0.044, 0.0068, { e: 0.3, lod: 2 });
      }),
    );
  small(k, 1, [x, y, z], yaw, () => {
    if (pose === 'sit') {
      fur(0, 0.095, -0.05, 0.083, { ry: 0.096, rz: 0.108 });
      fur(0, 0.19, 0, 0.06, { ry: 0.145, rz: 0.07, q: qAxis(1, 0, 0, 0.24) });
      fur(0, 0.3, 0.048, 0.041, { ry: 0.055, rz: 0.044 });
      if (chest) ball(k, 'canvas', chest, 0, 0.215, 0.054, 0.038, { ry: 0.08, rz: 0.036 });
      head(0, 0.362, 0.066, 0.22);
      for (const s of [-1, 1]) {
        rod(k, 'canvas', c, [s * 0.028, 0.17, 0.058], [s * 0.026, 0.012, 0.078], 0.016);
        ball(k, 'canvas', chest || c, s * 0.026, 0.013, 0.09, 0.018, { ry: 0.013, rz: 0.026 });
        fur(s * 0.064, 0.05, -0.02, 0.034, { ry: 0.055, rz: 0.07 });
        fur(s * 0.064, 0.016, 0.045, 0.019, { ry: 0.015, rz: 0.035 });
      }
      for (const u of [0.06, 0.12, 0.18, 0.24])
        stripe(0, u, -0.052 + u * 0.17, 0.08 - u * 0.1, { ry: 0.011, rz: 0.1 - u * 0.14, q: qAxis(1, 0, 0, 0.3) });
      tail([
        [0.02, 0.018, -0.15],
        [0.09, 0.016, -0.125],
        [0.128, 0.016, -0.04],
        [0.122, 0.016, 0.055],
        [0.075, 0.016, 0.118],
        [0.02, 0.016, 0.13],
      ]);
    } else if (pose === 'loaf') {
      fur(0, 0.078, -0.03, 0.082, { ry: 0.078, rz: 0.155 });
      fur(0, 0.09, 0.08, 0.064, { ry: 0.074, rz: 0.066 });
      for (const u of [-0.13, -0.08, -0.03, 0.02]) stripe(0, 0.084, u, 0.081, { ry: 0.076, rz: 0.009 });
      head(0, 0.168, 0.135, -0.3);
      tail([
        [0.05, 0.018, -0.15],
        [0.1, 0.016, -0.07],
        [0.1, 0.016, 0.03],
      ]);
    } else {
      // a ring of cat: spine along an arc, chin on the tail
      for (let i = 0; i < 7; i++) {
        const a = 0.75 + i * 0.72,
          r = 0.058 + 0.02 * sin((i + 0.6) * 0.42),
          X = cos(a) * 0.082,
          Z = -sin(a) * 0.082;
        ball(k, 'canvas', c, X, r * 0.86, Z, r, { ry: r * 0.88, rz: r * 1.5, q: qAxis(0, 1, 0, a) });
        if (i < 6)
          stripe(cos(a + 0.36) * 0.084, r * 0.88, -sin(a + 0.36) * 0.084, r * 1.005, { ry: r * 0.875, rz: 0.007, q: qAxis(0, 1, 0, a + 0.36) });
      }
      head(0.105, 0.045, 0.042, 2.5, 0.12);
      fur(0.05, 0.022, 0.1, 0.022, { ry: 0.017, rz: 0.045, q: qAxis(0, 1, 0, 1.2) });
      tail([
        [0.0, 0.025, 0.135],
        [0.07, 0.02, 0.135],
        [0.135, 0.02, 0.095],
        [0.158, 0.02, 0.03],
        [0.145, 0.022, -0.03],
      ]);
    }
  });
}

/** Herring gull, 0.45 m. asleep: head under its wing. */
export function gull(k, x, z, { y = 0, yaw = 0, asleep = false } = {}) {
  const u = 1.28,
    b = (m, c, X, Y, Z, r, ry = r, rz = r, o) => ball(k, m, c, X * u, Y * u, Z * u, r * u, { ry: ry * u, rz: rz * u, ...o }),
    lean = { q: qAxis(1, 0, 0, -0.22) };
  small(k, 1, [x, y, z], yaw, () => {
    b('paint', PAL.white, 0, 0.19, 0, 0.068, 0.07, 0.15, lean);
    b('paint', 0x8d959b, 0, 0.212, -0.035, 0.074, 0.058, 0.165, lean);
    spike(k, 'paint', PAL.black, [0, 0.19 * u, -0.13 * u], [0, -0.16, -1], 0.17 * u, 0.028 * u);
    if (asleep) b('paint', PAL.white, 0.012, 0.262, 0.03, 0.045);
    else {
      b('paint', PAL.white, 0, 0.26, 0.105, 0.04, 0.075, 0.042, { q: qAxis(1, 0, 0, 0.25) });
      b('paint', PAL.white, 0, 0.325, 0.128, 0.037, 0.037, 0.045);
      spike(k, 'paint', PAL.yellow, [0, 0.318 * u, 0.165 * u], [0, -0.1, 1], 0.055 * u, 0.011 * u);
      for (const s of [-1, 1]) b('rubber', PAL.none, s * 0.031, 0.333, 0.145, 0.006, 0.006, 0.006, { lod: 2 });
    }
    k.detail(1, () => {
      for (const s of [-1, 1]) {
        rod(k, 'paint', 0xc99a86, [s * 0.033, 0.16, 0.006], [s * 0.036, 0, 0.015], 0.0065);
        box(k, 'paint', 0xc99a86, s * 0.036, 0, 0.038, 0.045, 0.005, 0.058);
      }
    });
  });
}

/** Gulls along a wall top from a to b, most of them facing the same weather. */
export function gulls(k, a, b, { n = 4, yaw = 0 } = {}) {
  for (let i = 0; i < n; i++) {
    const p = vlerp(a, b, (i + 0.2 + k.rand() * 0.6) / n);
    gull(k, p[0], p[2], { y: p[1], yaw: yaw + jitter(k, 0.6), asleep: k.rand() < 0.35 });
  }
}

/** Dovecote on a post: a shingled roof, eight little doors, and doves who have decided to stay in. 3.2 m; swing from it, do not climb it. */
export function dovecote(k, x, z, { c = PAL.bone } = {}) {
  k.at([x, 0, z], 0.2, () => {
    k.box(0, 0, 0, 0.13, 2, 0.13, { m: 'wood', c: PAL.none, turn: true, f: POST });
    for (let i = 0; i < 4; i++)
      k.at([0, 0, 0], i * HALF, () => {
        bar(k, 'wood', PAL.darkTint, [0, 0.06, 0.05], [0, 0.06, 0.42], 0.08, 0.08);
        bar(k, 'wood', PAL.darkTint, [0, 1.62, 0.05], [0, 1.98, 0.36], 0.06, 0.06);
      });
    k.cyl(0, 2, 0, 0.46, 0.06, { m: 'wood', c: PAL.darkTint });
    k.cyl(0, 2.06, 0, 0.38, 0.72, { m: 'paint', c, f: F.NOWALLRUN, grime: 0.8 });
    cyl(k, 'wood', PAL.darkTint, 0, 2.4, 0, 0.44, 0.035);
    k.cone(0, 2.76, 0, 0.56, 0.5, { m: 'shingle', c: PAL.none, col: true });
    ball(k, 'copper', PAL.none, 0, 3.27, 0, 0.05);
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8 + (i % 2) * 0.2,
        y = i % 2 ? 2.46 : 2.1;
      k.at([cos(a) * 0.372, y, sin(a) * 0.372], HALF - a, () => {
        box(k, 'rubber', PAL.black, 0, 0, 0, 0.1, 0.12, 0.02);
        cyl(k, 'rubber', PAL.black, 0, 0.11, 0, 0.05, 0.02, { pitch: HALF });
      });
    }
    for (const [a, y] of [
      [0.9, 2.435],
      [2.7, 2.06],
      [4.6, 2.435],
    ])
      k.at([cos(a) * 0.42, y, sin(a) * 0.42], HALF - a + 0.7, () => {
        ball(k, 'paint', PAL.white, 0, 0.07, 0, 0.05, { ry: 0.055, rz: 0.085, q: qAxis(1, 0, 0, -0.35) });
        ball(k, 'paint', PAL.white, 0, 0.145, 0.055, 0.03);
        spike(k, 'paint', PAL.white, [0, 0.055, -0.05], [0, -0.25, -1], 0.13, 0.03);
      });
  });
}

/** Beehives on blocks, 0.7 to 1.1 m: vault them, apologise. */
export function beehives(k, x, z, { yaw = 0, n = 3 } = {}) {
  small(k, 1, [x, 0, z], yaw, () =>
    spread(n, (n - 1) * 0.85, (q, i) =>
      k.at([q, 0, jitter(k, 0.08)], jitter(k, 0.12), () => {
        const boxes = 2 + ((i + 1) % 2),
          hue = [PAL.bone, 0x9fb0a2, 0xcaa55e, 0xa9b8c2];
        let y = 0.2;
        for (const s of [-1, 1]) box(k, 'concrete', PAL.grey, s * 0.15, 0, 0, 0.14, 0.2, 0.4);
        box(k, 'wood', PAL.none, 0, y, 0.05, 0.46, 0.035, 0.62);
        y += 0.035;
        for (let j = 0; j < boxes; j++) {
          const h = j ? 0.17 : 0.25;
          box(k, 'paint', hue[(i + j) % 4], jitter(k, 0.006), y, 0, 0.42, h, 0.51, { grime: 0.9 });
          for (const s of [-1, 1]) box(k, 'rubber', PAL.woodDark, 0, y + h * 0.6, s * 0.252, 0.1, 0.022, 0.012, { lod: 2 });
          if (!j) box(k, 'rubber', PAL.black, 0, y + 0.006, 0.252, 0.24, 0.014, 0.012, { lod: 1 });
          y += h;
        }
        box(k, 'galv', PAL.none, 0, y, 0, 0.47, 0.075, 0.56, { wet: 0.5 });
        box(k, 'brick', PAL.none, 0.05, y + 0.075, 0.03, 0.215, 0.065, 0.1, { yaw: 0.5 + i });
        k.solid(0, 0, 0, 0.47, y + 0.075, 0.56, { s: 'wood' });
      }),
    ),
  );
}

// ---- wheels, hulls and shopfronts ------------------------------------------------------------------------------------------------------

/** Bicycle, front wheel towards +Z. hung: on two hooks 1.5 m up the wall behind it (-Z), lying along the wall. */
export function bicycle(k, x, z, { yaw = 0, c = 0x4f7f7c, hung = false, basket = true } = {}) {
  small(k, 1, [x, 0, z], yaw, () =>
    k.at(hung ? [0, 0.72, 0.34] : [0, 0, 0], hung ? HALF : qAxis(0, 0, 1, 0.07), () => {
      const back = [0, 0.345, -0.5],
        front = [0, 0.345, 0.53],
        bb = [0, 0.3, -0.06],
        seat = [0, 0.78, -0.21],
        head = [0, 0.85, 0.36],
        low = [0, 0.69, 0.41],
        tube = (a, b, r = 0.014) => rod(k, 'paint', c, a, b, r);
      for (const [X, Y, Z] of [back, front]) {
        ring(k, 'rubber', PAL.none, X, Y, Z, 0.325, { yaw: HALF, t: 0.036 });
        ring(k, 'galv', PAL.none, X, Y, Z, 0.292, { yaw: HALF, t: 0.022 });
        rod(k, 'galv', PAL.none, [-0.045, Y, Z], [0.045, Y, Z], 0.018, { lod: 1 });
        k.detail(2, () => {
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 6,
              u = cos(a) * 0.29,
              v = sin(a) * 0.29;
            bar(k, 'galv', PAL.none, [0, Y - u, Z - v], [0, Y + u, Z + v], 0.004);
          }
        });
      }
      tube(head, seat);
      tube(low, bb, 0.017);
      tube(bb, [0, 0.82, -0.23]);
      tube(bb, back, 0.01);
      tube(seat, back, 0.009);
      tube([0, 0.92, 0.335], low, 0.02);
      for (const s of [-1, 1]) tube([s * 0.045, 0.68, 0.415], [s * 0.045, 0.345, 0.53], 0.011);
      rod(k, 'galv', PAL.none, [0, 0.8, -0.22], [0, 0.93, -0.262], 0.012);
      ball(k, 'rubber', PAL.none, 0, 0.95, -0.275, 0.075, { ry: 0.03, rz: 0.14 });
      rod(k, 'galv', PAL.none, [0, 0.9, 0.34], [0, 1.0, 0.31], 0.012);
      wire(
        k,
        'galv',
        PAL.none,
        [
          [-0.29, 1.01, 0.12],
          [-0.25, 1.03, 0.29],
          [0, 1.0, 0.32],
          [0.25, 1.03, 0.29],
          [0.29, 1.01, 0.12],
        ],
        0.011,
      );
      k.detail(2, () => {
        for (const s of [-1, 1]) rod(k, 'rubber', PAL.none, [s * 0.293, 1.01, 0.1], [s * 0.272, 1.02, 0.2], 0.017);
        ring(k, 'galv', PAL.none, 0.05, 0.3, -0.06, 0.085, { yaw: HALF, t: 0.02 });
        for (const s of [-1, 1]) {
          bar(k, 'galv', PAL.none, [s * 0.065, 0.3, -0.06], [s * 0.065, 0.3 + s * 0.12, -0.06 + s * 0.11], 0.012, 0.02);
          box(k, 'rubber', PAL.none, s * 0.115, 0.29 + s * 0.12, -0.06 + s * 0.11, 0.09, 0.02, 0.06);
        }
        box(k, 'galv', PAL.none, 0, 0.7, -0.53, 0.13, 0.012, 0.36);
        for (const s of [-1, 1]) bar(k, 'galv', PAL.none, [s * 0.05, 0.7, -0.62], [s * 0.05, 0.345, -0.5], 0.008);
      });
      if (basket) {
        box(k, 'grate', PAL.none, 0, 0.8, 0.58, 0.34, 0.24, 0.26);
        bush(k, PAL.leafWarm, 0.03, 1.06, 0.58, 0.14, { lod: 1 });
      }
      if (!hung) rod(k, 'galv', PAL.none, [-0.03, 0.29, -0.12], [-0.19, 0.0, -0.17], 0.009);
    }),
  );
}

/** Half widths of a small clinker dinghy, stern to bow: [along the keel, half width at the rail]. */
const HULL = [
  [-1.55, 0.45],
  [-0.75, 0.6],
  [0.3, 0.58],
  [1.05, 0.39],
  [1.68, 0.015],
];
function hull(k, c, trim, o, open = true) {
  const rail = (z) => 0.4 + 0.07 * (z / 1.6) ** 2;
  for (let j = 0; j < 3; j++)
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++) {
        // each strake stands a little further out than the one below
        const e = 0.085 * (2 - j),
          at = ([z, w]) => [s * max(0.012, w - e), rail(z) - 0.02 - 0.128 * (2 - j), z - (z > 1.5 ? e * 1.2 : 0)];
        bar(k, 'paint', j === 2 ? trim : c, at(HULL[i]), at(HULL[i + 1]), 0.024, 0.15, { ...o, grime: 0.8 });
      }
  if (o.an) box(k, 'paint', PAL.dark, 0, -0.42, -0.15, 0.86, 0.5, 2.5, o); // what is under water while it bobs
  box(k, 'paint', c, 0, 0.06, -1.55, 0.82, 0.38, 0.03, o);
  box(k, 'wood', PAL.darkTint, 0, 0.02, 1.62, 0.045, 0.5, 0.06, o);
  box(k, 'paint', c, 0, 0.035, -0.1, 0.72, 0.03, 2.3, o);
  box(k, 'paint', c, 0, 0.04, 1.15, 0.36, 0.03, 0.6, o);
  if (open)
    for (const [z, w] of [
      [-1.3, 0.86],
      [-0.35, 1.12],
      [0.65, 0.92],
    ])
      box(k, 'wood', PAL.warmTint, 0, 0.29, z, w, 0.03, 0.22, o);
}

/** Rowing dinghy, 3.3 m, bow towards +Z. bob: afloat, rising and falling. */
export function rowBoat(k, x, z, { y = 0, yaw = 0, c = 0x4f7f7c, trim = PAL.cream, bob = false, oars = true } = {}) {
  k.at([x, y, z], yaw, () => {
    const o = bob ? { an: ANIM.bob, sd: k.rand() } : {};
    hull(k, c, trim, o);
    if (oars)
      for (const s of [-1, 1]) {
        bar(k, 'wood', PAL.warmTint, [s * 0.2, 0.34, -1.2], [s * 0.1, 0.34, 0.95], 0.04, 0.04, o);
        box(k, 'wood', s > 0 ? trim : PAL.oxblood, s * 0.085, 0.33, 1.15, 0.13, 0.02, 0.45, { yaw: -s * 0.05, turn: true, ...o });
      }
    ball(k, 'canvas', PAL.sand, 0, 0.12, 1.02, 0.16, { ry: 0.06, ...o });
    if (!bob) k.solid(0, 0, -0.1, 1.05, 0.42, 2.7, { s: 'wood' });
  });
}

/** The same dinghy upside down on trestles, half painted. 1.1 m high and 1.2 m deep: vault it across, or use it as a step. */
export function boatOnTrestles(k, x, z, { yaw = 0, c = 0x4f7f7c, trim = PAL.cream } = {}) {
  k.at([x, 0, z], yaw, () => {
    for (const q of [-0.85, 0.85]) {
      box(k, 'wood', PAL.none, 0, 0.56, q, 1.35, 0.09, 0.09);
      for (const s of [-1, 1]) for (const j of [-1, 1]) bar(k, 'wood', PAL.darkTint, [s * 0.62, 0, q + j * 0.24], [s * 0.5, 0.6, q], 0.06, 0.04);
    }
    k.at([0, 1.09, 0], qAxis(0, 0, 1, Math.PI), () => hull(k, c, trim, {}, false));
    k.solid(0, 0.6, 0, 1.15, 0.46, 3, { s: 'wood' });
    cyl(k, 'paint', PAL.pale, 0.95, 0, 0.3, 0.085, 0.19);
    cyl(k, 'paint', trim, 0.95, 0.19, 0.3, 0.075, 0.003);
    bar(k, 'wood', PAL.warmTint, [0.9, 0.2, 0.26], [1.06, 0.24, 0.42], 0.035, 0.012, { lod: 2 });
  });
}

/**
 * Landing stage at the waterline: call it with the frame's y = 0 at the water, its back (-Z) against a wall. A floating deck on drums, a lamp,
 * a boat or two, and `ladder` metres of rungs up the wall. Mostly there to be seen from forty metres above.
 */
export function mooring(k, x, z, { yaw = 0, ladder = 10, boats = 2, lamp = PAL.sodium } = {}) {
  k.at([x, 0, z], yaw, () => {
    k.box(0, 0.36, 1.25, 5.4, 0.1, 2.3, { m: 'wood', c: PAL.none, wet: 0.5 });
    for (const q of [0.12, 2.38]) box(k, 'wood', PAL.darkTint, 0, 0.24, q, 5.4, 0.2, 0.09);
    spread(6, 4.6, (q, i) => rod(k, 'paint', i % 3 ? 0x3f6f9e : 0x9a5a3c, [q, 0.1, 0.25], [q, 0.1, 2.25], 0.27, { grime: 0.9 }));
    for (const s of [-1, 1]) {
      k.pipe([s * 2.55, -3, 2.2], [s * 2.55, 2.4, 2.2], 0.1, { m: 'rust', c: PAL.none, f: F.NOWALLRUN });
      cone(k, 'galv', PAL.none, s * 2.55, 2.4, 2.2, 0.13, 0.1);
    }
    bar(k, 'rust', PAL.none, [2.55, 2.3, 2.2], [2.55, 2.95, 1.6], 0.05);
    cone(k, 'paint', PAL.black, 2.55, 2.82, 1.55, 0.24, 0.18);
    ball(k, 'emit', lamp, 2.55, 2.8, 1.55, 0.07, { e: 15 });
    k.light(2.55, 2.7, 1.55, lamp, 2, 11, { dir: [0, -1, 0], cone: 160, halo: 1.6 });
    for (const q of [-1.3, 0.2, 1.7]) ring(k, 'rubber', PAL.none, q, 0.3, 2.46, 0.27, { t: 0.09 });
    k.at([-1.9, 0, 0.06], 0, () => {
      for (const s of [-1, 1]) bar(k, 'rust', PAL.none, [s * 0.24, 0.3, 0], [s * 0.24, ladder, 0], 0.045, 0.02);
      k.detail(1, () => {
        for (let y = 0.6; y < ladder; y += 0.32) bar(k, 'rust', PAL.none, [-0.24, y, 0], [0.24, y, 0], 0.025);
      });
    });
    for (let i = 0; i < boats; i++) {
      rowBoat(k, -1.2 + i * 2.7, 3.35 + i * 0.25, { y: 0.12, yaw: HALF + jitter(k, 0.15), bob: true, c: [0x4f7f7c, PAL.oxblood][i % 2] });
      k.cable([-2.4 + i * 4.2, 0.46, 2.3], [-2.6 + i * 3.6, 0.3, 3.3], 0.12, { t: 0.02, m: 'canvas', c: PAL.sand, n: 4 });
    }
    ring(k, 'canvas', PAL.sand, 0.9, 0.48, 1.6, 0.19, { pitch: HALF, t: 0.12 });
    ring(k, 'paint', PAL.vermilion, -0.6, 1.7, 0.07, 0.3, { t: 0.09 });
    for (const s of [-1, 1]) box(k, 'paint', PAL.white, -0.6 + s * 0.3, 1.66, 0.075, 0.1, 0.09, 0.09, { lod: 1 });
  });
}

/** Everybody's letter boxes, still in use. 1.5 m: climb it if you must. */
export function letterBoxes(k, x, z, { yaw = 0, n = 8, lamp = true } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    const cols = Math.ceil(n / 2),
      w = cols * 0.35 + 0.1;
    box(k, 'wood', PAL.woodDark, 0, 0.62, -0.05, w, 0.8, 0.03);
    box(k, 'galv', PAL.none, 0, 1.46, 0.02, w + 0.2, 0.02, 0.42, { pitch: 0.14 });
    for (const s of [-1, 1]) k.box(s * (w / 2 - 0.05), 0, -0.09, 0.07, 1.44, 0.06, { m: 'wood', c: PAL.darkTint, turn: true, f: POST });
    k.solid(0, 0.62, 0.02, w, 0.82, 0.2, { s: 'wood' });
    for (let i = 0; i < n; i++)
      k.at([((i % cols) - (cols - 1) / 2) * 0.35 + jitter(k, 0.01), 0.68 + (i < cols ? 0 : 0.38), 0.05], jitter(k, 0.03), () => {
        box(k, 'paint', FADED[(i * 3 + 1) % 8], 0, 0, 0, 0.29, 0.3, 0.17, { grime: 0.8 });
        box(k, 'rubber', PAL.black, 0, 0.21, 0.086, 0.2, 0.022, 0.004);
        box(k, 'paint', PAL.bone, 0, 0.09, 0.086, 0.07, 0.05, 0.004, { lod: 2 });
        if (i % 3 === 1) box(k, 'stucco', PAL.white, 0.02, 0.2, 0.1, 0.14, 0.012, 0.1, { pitch: 0.35, yaw: 0.1 });
      });
    if (lamp) {
      const y = 1.78;
      bar(k, 'paint', PAL.black, [0, 1.42, -0.07], [0, y, -0.02], 0.025);
      bar(k, 'paint', PAL.black, [0, y, -0.02], [0, y + 0.02, 0.3], 0.02);
      cone(k, 'paint', PAL.black, 0, y - 0.1, 0.32, 0.13, 0.12);
      ball(k, 'emit', PAL.lampWarm, 0, y - 0.105, 0.32, 0.035, { e: 12 });
      k.light(0, y - 0.17, 0.34, PAL.lampWarm, 0.45, 5, { dir: [0, -1, -0.2], cone: 150, halo: 0.6 });
    }
  });
}

/** Drinks machine that nobody admits to refilling. 1.83 m: a wall to pull up onto. The only cold white light on many a roof. */
export function vendingMachine(k, x, z, { yaw = 0, c = 0xa8402f, pw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    const f = 0.38;
    k.box(0, 0.06, 0, 1.02, 1.77, f * 2, { m: 'paint', c, grime: 0.7, wet: 0.4 });
    box(k, 'paint', PAL.black, 0, 0, 0, 0.94, 0.07, f * 2 - 0.08);
    box(k, 'paint', PAL.black, -0.09, 0.86, f, 0.76, 0.86, 0.03);
    box(k, 'emit', 0xeef3f0, -0.09, 0.89, f + 0.005, 0.72, 0.8, 0.03, { e: 0.3, pw }); // lit from behind
    for (const y of [0.9, 1.17, 1.44]) {
      box(k, 'paint', PAL.dark, -0.09, y - 0.012, f + 0.045, 0.72, 0.035, 0.06);
      box(k, 'emit', y < 1 ? 0xff6a50 : 0x6fa8ff, -0.09, y - 0.002, f + 0.077, 0.66, 0.012, 0.003, { e: 0.6, pw, lod: 1 });
      k.detail(1, () =>
        spread(7, 0.6, (q, i) => {
          const tall = (i + round(y * 7)) % 3 === 0;
          cyl(
            k,
            'emit',
            pick(k, [0xc2402e, 0x2f78ac, 0xe0ac34, 0x3d8f62, 0xe8e2d4, 0x7a4a2c]),
            -0.09 + q,
            y + 0.022,
            f + 0.05,
            0.027,
            tall ? 0.17 : 0.115,
            { e: 0.13, pw },
          );
        }),
      ); // cans, lit by strips one never sees
    }
    k.pane(-0.09, 0.88, f + 0.09, 0.74, 0.82, 0.012, { o: 0.06, col: false });
    box(k, 'emit', 0xf4f1e6, 0, 1.755, f, 0.98, 0.055, 0.02, { e: 0.5, pw });
    box(k, 'paint', PAL.black, -0.09, 0.27, f, 0.72, 0.22, 0.02);
    box(k, 'paint', PAL.dark, -0.09, 0.3, f + 0.012, 0.6, 0.15, 0.015, { pitch: -0.12 });
    k.detail(1, () => {
      box(k, 'galv', PAL.none, 0.4, 0.95, f + 0.005, 0.15, 0.5, 0.02);
      box(k, 'emit', 0xff4a2a, 0.4, 1.33, f + 0.016, 0.09, 0.03, 0.006, { e: 1.5, pw });
      box(k, 'rubber', PAL.black, 0.4, 1.2, f + 0.016, 0.012, 0.05, 0.006);
      box(k, 'rubber', PAL.black, 0.4, 1.06, f + 0.016, 0.08, 0.012, 0.006);
      box(k, 'paint', PAL.cream, 0.4, 0.5, f, 0.15, 0.2, 0.012);
    });
    k.light(-0.09, 1.25, f + 0.42, 0xe8f0ee, 0.75, 7, { dir: [0, -0.18, 1], cone: 172, halo: 1, pw });
  });
}

/** Clay-coloured barrel on its side: a smoker, still warm, with a glow in the vent. 1.05 m, vault it. */
export function barbecue(k, x, z, { yaw = 0 } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    rod(k, 'rust', PAL.darkTint, [-0.44, 0.78, 0], [0.44, 0.78, 0], 0.28);
    for (const s of [-1, 1]) {
      rod(k, 'rust', PAL.sootTint, [s * 0.44, 0.78, 0], [s * 0.455, 0.78, 0], 0.292);
      for (const j of [-1, 1]) bar(k, 'rust', PAL.none, [s * 0.34, 0, j * 0.27], [s * 0.34, 0.62, j * 0.17], 0.035);
    }
    box(k, 'emit', 0xff5a1c, 0, 0.795, 0.279, 0.72, 0.012, 0.012, { e: 1.6 });
    rod(k, 'galv', PAL.none, [-0.22, 0.9, 0.32], [0.22, 0.9, 0.32], 0.012);
    for (const s of [-1, 1]) rod(k, 'galv', PAL.none, [s * 0.2, 0.9, 0.24], [s * 0.2, 0.9, 0.32], 0.008, { lod: 2 });
    rod(k, 'rust', PAL.sootTint, [0.3, 1.0, -0.02], [0.3, 1.42, -0.02], 0.045);
    cone(k, 'rust', PAL.sootTint, 0.3, 1.45, -0.02, 0.09, 0.06);
    cyl(k, 'paint', PAL.white, -0.1, 0.96, 0.21, 0.035, 0.012, { pitch: 0.9, lod: 2 });
    box(k, 'wood', PAL.warmTint, -0.72, 0.74, 0.02, 0.42, 0.03, 0.4);
    bar(k, 'rust', PAL.none, [-0.88, 0.74, 0.1], [-0.38, 0.45, 0.1], 0.025);
    cyl(k, 'paint', PAL.white, -0.74, 0.77, 0.04, 0.11, 0.012, { lod: 2 });
    bar(k, 'galv', PAL.none, [-0.86, 0.785, -0.08], [-0.58, 0.785, -0.12], 0.012, 0.008, { lod: 2 });
    k.solid(0, 0, 0, 0.9, 1.05, 0.56, { s: 'metal' });
    k.light(0, 0.74, 0.44, 0xff8a40, 0.1, 3.5, { shadow: false });
    k.steamVent(0.3, 1.5, -0.02, 0.06, 2.2, 0.5);
  });
}

/** Six tubes that ring when the wind picks up. Hangs from (x, y, z). */
export function windChime(k, x, y, z) {
  const sd = k.rand(),
    o = { an: ANIM.sway, sd };
  rod(k, 'canvas', PAL.sand, [x, y, z], [x, y - 0.14, z], 0.003, { lod: 1 });
  cyl(k, 'wood', PAL.warmTint, x, y - 0.16, z, 0.065, 0.018);
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6,
      l = 0.2 + i * 0.035;
    cyl(k, 'galv', PAL.none, x + cos(a) * 0.05, y - 0.19 - l, z + sin(a) * 0.05, 0.0085, l, o);
  }
  rod(k, 'canvas', PAL.sand, [x, y - 0.16, z], [x, y - 0.5, z], 0.002, { lod: 2 });
  quad(k, 'copper', PAL.none, x, y - 0.6, z, 0.07, 0.11, o);
}

/** Painted squares for hopping. Flat; it only wants somebody to skip over it. */
export function hopscotch(k, x, z, { yaw = 0, c = PAL.cream, s = 0.46 } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    const line = (X, Z, w, d) => box(k, 'paint', c, X + jitter(k, 0.008), SKIN, Z, w, 0.003, d, { wet: 0.7, yaw: jitter(k, 0.012) }),
      t = 0.04;
    [1, 2, 1, 2, 1, 2, 1].forEach((n, i) => {
      const w = n * s,
        q = -i * s;
      line(0, q, w, t);
      for (let j = 0; j <= n; j++) line((j - n / 2) * s, q - s / 2, t, s);
      if (n === 1) line(0, q - s, w, t);
    });
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI;
      line(cos(a) * s * 0.62, -7 * s - sin(a) * s * 0.62, 0.17, t * 0.9);
    }
    cyl(k, 'stone', PAL.grey, 0.1, 0, -2.4 * s, 0.05, 0.045);
  });
}

/**
 * Half a basketball court, painted by eye: lines on the roof (no wider than `w`, running `d` metres towards +Z) and a hoop on a post at the back.
 * The ring hangs at 3.05 m; the backboard is a good thing to throw a tether at, the post is thick enough to swing around.
 */
export function court(k, x, z, { yaw = 0, w = 7.4, d = 6.8, c = 0xc9c3b2 } = {}) {
  k.at([x, 0, z], yaw, () => {
    const t = 0.055,
      line = (a, b, o) => bar(k, 'paint', c, [a[0], SKIN, a[1]], [b[0], SKIN, b[1]], t, 0.004, { wet: 0.7, grime: 0.8, lod: 1, ...o });
    const arc = (cz, r, from, to, n) => {
      for (let i = 0; i < n; i++) {
        const p = from + ((to - from) * i) / n,
          q = from + ((to - from) * (i + 0.94)) / n;
        line([cos(p) * r, cz + sin(p) * r], [cos(q) * r, cz + sin(q) * r]);
      }
    };
    const hw = w / 2,
      key = 1.85,
      foul = 4.3;
    for (const s of [-1, 1]) {
      line([s * hw, 0], [s * hw, d]);
      line([s * key, 0], [s * key * 0.9, foul]);
    }
    line([-hw, 0], [hw, 0]);
    line([-key * 0.9, foul], [key * 0.9, foul]);
    arc(foul, 1.4, 0, Math.PI, 9);
    arc(1.2, hw * 0.94, 0.12, Math.PI - 0.12, 16);
    k.box(0, 0, -0.75, 0.75, 0.14, 0.75, { m: 'concrete', c: PAL.grey });
    k.pipe([0, 0, -0.75], [0, 3.3, -0.75], 0.075, { m: 'rust', c: PAL.none, f: F.NOWALLRUN });
    for (const y of [2.85, 3.45]) bar(k, 'rust', PAL.none, [0, y - 0.25, -0.72], [0, y, 0.42], 0.06);
    k.box(0, 2.78, 0.45, 1.5, 0.95, 0.04, { m: 'ply', c: PAL.warmTint, grime: 1 });
    for (const s of [-1, 1]) box(k, 'paint', 0x9c4a38, s * 0.29, 3.02, 0.472, 0.045, 0.44, 0.004);
    for (const y of [3.02, 3.42]) box(k, 'paint', 0x9c4a38, 0, y, 0.472, 0.62, 0.045, 0.004);
    ring(k, 'paint', 0xb5562e, 0, 3.05, 0.72, 0.225, { pitch: HALF, t: 0.05 });
    box(k, 'rust', PAL.none, 0, 2.98, 0.49, 0.16, 0.12, 0.05);
    k.detail(2, () => {
      for (let i = 0; i < 9; i++) {
        const a = (i * TAU) / 9,
          b = a + 0.35;
        if (i !== 4) rod(k, 'canvas', PAL.pale, [cos(a) * 0.215, 3.04, 0.72 + sin(a) * 0.215], [cos(b) * 0.13, 2.68, 0.72 + sin(b) * 0.13], 0.006);
        if (i % 4) rod(k, 'canvas', PAL.pale, [cos(b) * 0.215, 3.04, 0.72 + sin(b) * 0.215], [cos(a) * 0.13, 2.7, 0.72 + sin(a) * 0.13], 0.006);
      }
    });
    ball(k, 'canvas', 0xa8623a, hw - 0.5, 0.14, 1.1, 0.12, { lod: 1 });
  });
}

const CHALK = {
  // strokes on a 1 x 1 m sheet, as a child would put them down
  sun: [
    [
      [0.5, 0.72],
      [0.35, 0.66],
      [0.29, 0.5],
      [0.36, 0.35],
      [0.5, 0.29],
      [0.65, 0.35],
      [0.71, 0.5],
      [0.64, 0.66],
      [0.5, 0.72],
    ],
    [
      [0.5, 0.8],
      [0.5, 0.97],
    ],
    [
      [0.74, 0.72],
      [0.87, 0.86],
    ],
    [
      [0.8, 0.5],
      [0.98, 0.51],
    ],
    [
      [0.73, 0.27],
      [0.86, 0.14],
    ],
    [
      [0.5, 0.2],
      [0.49, 0.03],
    ],
    [
      [0.27, 0.27],
      [0.14, 0.13],
    ],
    [
      [0.2, 0.5],
      [0.02, 0.48],
    ],
    [
      [0.26, 0.73],
      [0.13, 0.87],
    ],
  ],
  boat: [
    [
      [0.08, 0.36],
      [0.24, 0.14],
      [0.74, 0.14],
      [0.93, 0.38],
      [0.08, 0.36],
    ],
    [
      [0.5, 0.38],
      [0.5, 0.95],
    ],
    [
      [0.5, 0.92],
      [0.84, 0.46],
      [0.54, 0.45],
    ],
    [
      [0.0, 0.07],
      [0.14, 0.1],
      [0.28, 0.05],
      [0.42, 0.1],
      [0.56, 0.05],
      [0.7, 0.1],
      [0.84, 0.05],
      [1.0, 0.09],
    ],
  ],
  cat: [
    [
      [0.3, 0.9],
      [0.34, 0.72],
      [0.42, 0.76],
      [0.58, 0.76],
      [0.66, 0.72],
      [0.7, 0.9],
    ],
    [
      [0.34, 0.74],
      [0.32, 0.58],
      [0.5, 0.5],
      [0.68, 0.58],
      [0.66, 0.74],
    ],
    [
      [0.38, 0.52],
      [0.24, 0.1],
      [0.74, 0.1],
      [0.62, 0.52],
    ],
    [
      [0.74, 0.12],
      [0.94, 0.16],
      [0.92, 0.42],
    ],
    [
      [0.34, 0.62],
      [0.12, 0.66],
    ],
    [
      [0.34, 0.6],
      [0.12, 0.56],
    ],
    [
      [0.66, 0.62],
      [0.88, 0.66],
    ],
    [
      [0.66, 0.6],
      [0.88, 0.56],
    ],
  ],
  umbrella: [
    [
      [0.04, 0.5],
      [0.14, 0.76],
      [0.36, 0.93],
      [0.64, 0.93],
      [0.86, 0.76],
      [0.96, 0.5],
      [0.82, 0.56],
      [0.66, 0.49],
      [0.5, 0.56],
      [0.34, 0.49],
      [0.18, 0.56],
      [0.04, 0.5],
    ],
    [
      [0.5, 0.56],
      [0.5, 0.12],
      [0.42, 0.04],
      [0.34, 0.12],
    ],
  ],
};

/** Chalk drawing: what = 'sun' 'boat' 'cat' 'umbrella'. On the floor by default (keep it dry, it is chalk), or upright on the wall behind (-Z) with its lower edge at `up`. */
export function chalk(k, x, z, { what = 'sun', yaw = 0, y = SKIN, up = null, s = 1, c = 0xd8d4c8 } = {}) {
  small(k, 2, [x, up ?? y, z], yaw, () => {
    for (const stroke of CHALK[what])
      for (let i = 1; i < stroke.length; i++) {
        const [a, b] = [stroke[i - 1], stroke[i]].map(([u, v]) => (up === null ? [(u - 0.5) * s, 0, (0.5 - v) * s] : [(u - 0.5) * s, v * s, 0.004]));
        bar(k, 'stucco', c, a, b, up === null ? 0.026 : 0.004, up === null ? 0.003 : 0.026, { grime: 0 });
      }
  });
}

// ---- greenhouse ------------------------------------------------------------------------------------------------------------------------

/**
 * Glass house on a brick base, long axis along Z, with an open doorway (1.3 x 2.1 m) at both ends: run straight through between the benches, or
 * over the top: jump at the gutter (2.4 m), run up the panes, along the catwalk on the ridge (3.5 m) or down the other side. glow: 'warm', or 'grow' for lamps with a little magenta.
 * Sizes that work: 3 x 3.6 (a garden shed), 4.2 x 7.2 (default), 6 x 12 with eaves 2.8.
 */
export function greenhouse(k, x, z, { yaw = 0, w = 4.2, d = 7.2, eaves = 2.3, rise = 1.1, c = 0x4a6156, glow = 'warm', i = 0.36, pw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    const n = round(d / 1.2),
      bay = d / n,
      hw = w / 2,
      e = d / 2,
      base = 0.5,
      door = 0.65,
      top = eaves + rise,
      slope = hypot(hw, rise),
      tilt = Math.atan2(rise, hw);
    const steel = (a, b, t = 0.05, o) => bar(k, 'paint', c, a, b, t, t, o),
      brick = (X, Z, W, D) => {
        k.box(X, 0, Z, W, base, D, { m: 'brick', c: PAL.warmTint, grime: 0.9 });
        box(k, 'stone', PAL.pale, X, base, Z, W + 0.06, 0.045, D + 0.06);
      };
    const glass = (X, Y, Z, W, H, D, o) => k.pane(X, Y, Z, W, H, D, { o: 0.1, c: 0xbfdccd, ...o });
    for (const s of [-1, 1]) {
      brick(s * hw, 0, 0.18, d);
      for (const j of [-1, 1]) brick((s * (hw + door)) / 2, j * e, hw - door - 0.09, 0.18);
      k.box(s * (hw + 0.07), eaves + 0.02, 0, 0.26, 0.11, d + 0.12, { m: 'galv', c: PAL.none, wet: 0.6, grime: 0.8 });
      steel([(s * hw) / 2, eaves + rise / 2, -e], [(s * hw) / 2, eaves + rise / 2, e], 0.035);
      for (let j = 0; j <= n; j++) {
        const q = j * bay - e;
        steel([s * hw, base, q], [s * hw, eaves, q]);
        steel([s * hw, eaves, q], [0, top, q]);
      }
      k.detail(1, () => {
        for (let j = 0; j < n; j++) {
          const q = (j + 0.5) * bay - e;
          steel([s * hw, base, q], [s * hw, eaves, q], 0.022);
          steel([s * hw, eaves, q], [0, top, q], 0.022);
        }
      });
      for (let j = 0; j < n; j++) {
        const q = (j + 0.5) * bay - e;
        glass(s * hw, base + 0.04, q, 0.014, eaves - base - 0.04, bay - 0.03);
        glass((s * hw) / 2, eaves + rise / 2 - 0.007, q, slope, 0.014, bay - 0.03, { roll: -s * tilt });
      }
    }
    for (const j of [-1, 1]) {
      // the two ends
      for (const s of [-1, 1]) {
        steel([s * door, 0, j * e], [s * door, eaves, j * e], 0.06);
        steel([s * hw, eaves, j * e], [0, eaves, j * e], 0.05);
        glass((s * (hw + door)) / 2, base + 0.04, j * e, hw - door - 0.03, eaves - base - 0.04, 0.014);
        glass((s * hw) / 4, eaves, j * e, hw / 2, rise / 2, 0.014);
      }
      steel([-door, 2.13, j * e], [door, 2.13, j * e], 0.06);
      steel([0, eaves, j * e], [0, top, j * e], 0.04);
      const q = door + 0.72;
      k.at([-j * q, 0.03, j * (e + 0.13)], 0, () => {
        for (const s of [-1, 1]) {
          steel([s * 0.66, 0, 0], [s * 0.66, 2.08, 0], 0.045);
        }
        for (const y of [0.03, 1, 2.06]) steel([-0.66, y, 0], [0.66, y, 0], 0.045);
        k.pane(0, 0.05, 0, 1.28, 2, 0.012, { o: 0.1, c: 0xbfdccd, col: false });
      }); // the door, slid aside
    }
    steel([0, top, -e], [0, top, e], 0.07);
    k.box(0, top + 0.07, 0, 0.36, 0.035, d + 0.2, { m: 'grate', c: PAL.none });
    box(k, 'paver', PAL.grey, 0, 0, 0, 1.5, 0.035, d - 0.1);
    for (const s of [-1, 1]) box(k, 'gravel', PAL.none, (s * (hw + 0.7)) / 2, 0, 0, hw - 0.75, 0.028, d - 0.2);
    k.detail(1, () => growing(k, hw, d));
    const m = max(1, round(d / 2.4)),
      tint = glow === 'grow' ? 0xffc2da : PAL.lampSoft;
    spread(m, d - d / m, (q) => {
      for (const s of [-1, 1]) {
        box(k, 'paint', PAL.pale, s * (hw - 0.55), 2.0, q, 0.2, 0.05, 1.35);
        box(k, 'emit', tint, s * (hw - 0.55), 1.985, q, 0.13, 0.016, 1.28, { e: 1.7, pw });
        for (const j of [-0.5, 0.5])
          rod(k, 'galv', PAL.none, [s * (hw - 0.55), 2.05, q + j], [s * (hw - 0.75), eaves + 0.2, q + j], 0.004, { lod: 2 });
      }
      k.light(0, 2.05, q, tint, i, 8, { halo: 1.4, pw });
    });
  });
}

/** What grows in a greenhouse: two benches with trays, vines in the corners, cans of things underneath. */
function growing(k, hw, d) {
  for (const s of [-1, 1]) {
    const X = s * (hw - 0.55),
      L = d - 0.7;
    box(k, 'wood', PAL.none, X, 0.76, 0, 0.82, 0.04, L, { turn: true });
    k.solid(X, 0, 0, 0.82, 0.8, L, { s: 'wood' });
    box(k, 'paint', PAL.dark, X, 0.8, 0, 0.7, 0.07, L - 0.12);
    spread(max(2, round(d / 1.8)), L - 0.2, (q) => {
      for (const j of [-1, 1]) box(k, 'wood', PAL.darkTint, X + j * 0.36, 0, q, 0.06, 0.76, 0.06, { turn: true, lod: 1 });
    });
    const n = round(L / 0.44);
    spread(n, L - 0.5, (q, i) => {
      const kind = Math.floor(i / 3 + (s > 0 ? 1 : 0)) % 4,
        g = pick(k, GREENS);
      if (kind === 0) {
        bush(k, g, X, 1.08, q, 0.29);
        bush(k, PAL.leaf, X - s * 0.1, 1.36, q, 0.2);
        k.detail(2, () => {
          for (let t = 0; t < 4; t++)
            ball(k, 'paint', t ? 0xc23a22 : 0xc9a23a, X - s * 0.2 + jitter(k, 0.08), 1.02 + t * 0.13, q + jitter(k, 0.14), 0.034);
        });
      } else if (kind === 1) for (const j of [-0.17, 0.17]) bush(k, pick(k, [0x7fa057, 0x6b8f58, 0x7a4650]), X + j, 0.94, q, 0.17, { ry: 0.12 });
      else if (kind === 2) {
        bush(k, g, X, 1.0, q, 0.24);
        bush(k, pick(k, [0xb8503f, 0xd8b04a, 0xcfc9dc]), X, 1.12, q, 0.19, { ry: 0.13 });
      } else
        k.detail(1, () => {
          for (let t = 0; t < 6; t++)
            spike(
              k,
              'leaf',
              t % 2 ? 0x6d8a52 : 0x8aa36a,
              [X + cos(t * 1.3) * 0.13, 0.86, q + sin(t * 1.3) * 0.12],
              [cos(t * 1.3) * 0.4, 1, sin(t * 1.3) * 0.4],
              0.44,
              0.02,
            );
        });
    });
    for (const j of [-1, 1])
      for (let t = 0; t < 4; t++)
        bush(k, t % 2 ? PAL.leafDark : 0x47704a, s * (hw - 0.22) - s * t * 0.1, 0.9 + t * 0.52, j * (d / 2 - 0.22), 0.3 - t * 0.03);
    k.detail(2, () => {
      for (let t = 0; t < 3; t++) pot(k, X + jitter(k, 0.15), jitter(k, L / 2 - 0.3), { kind: 'herbs', tin: t === 1 });
    });
  }
}

// ---- things for the runner -------------------------------------------------------------------------------------------------------------

/** Collider only: a slab from a to b, w wide, its top on the line between them. */
function slab(k, a, b, w, t, o) {
  const d = vsub(b, a),
    q = qLook(d),
    up = qRot(q, [0, 1, 0]),
    c = vsub(vlerp(a, b, 0.5), vmul(up, t / 2));
  k.solid(c[0], c[1] - t / 2, c[2], w, t, vlen(d), { q, ...o });
}

/** Red springboard. Run up it towards +Z: it throws you about 4.5 m into the air. aim: also straightens you out along +Z. */
export function springboard(k, x, z, { yaw = 0, v = 12, aim = false } = {}) {
  k.at([x, 0, z], yaw, () => {
    const red = { m: 'runner', c: PAL.vermilion },
      top = (Z) => 0.13 + (Z + 0.78) * 0.336; // height of the board at Z
    box(k, 'wood', PAL.darkTint, 0, SKIN, 0.05, 0.84, 0.045, 1.5, { turn: true });
    for (const q of [-0.6, 0.74]) box(k, 'galv', PAL.none, 0, 0.01, q, 1.02, 0.08, 0.08);
    k.ramp([0, top(-0.78), -0.78], [0, top(0.5), 0.5], 1, 0.06, { ...red });
    k.ramp([0, top(0.5), 0.5], [0, top(0.5) + 0.06, 0.88], 1, 0.06, { ...red });
    for (const X of [-0.32, 0.32])
      for (const q of [0.06, 0.5]) {
        const h = top(q) - 0.12;
        cyl(k, 'galv', PAL.sootTint, X, 0.06, q, 0.03, h);
        k.detail(2, () => {
          for (let y = 0.085; y < h + 0.04; y += 0.046) cyl(k, 'galv', PAL.none, X, y, q, 0.062, 0.018);
        });
      }
    for (const q of [-0.4, -0.02])
      for (const s of [-1, 1])
        bar(k, 'paint', PAL.white, [s * 0.36, top(q - 0.05) + 0.004, q - 0.05], [0, top(q + 0.22) + 0.004, q + 0.22], 0.085, 0.006, {
          grime: 0.6,
          lod: 1,
        }); // chevrons that point the way
    k.spring(0, 0.35, 0.1, 0.85, v, aim ? [0, 0, 1] : null);
  });
}

/**
 * Zipline between two roofs. a and b are where its two gates stand; the cable hangs h above them, so b must be the lower one. Jump at the cable near
 * a, ride through the gate at b. Keep b at least 3 m in from a parapet, and mind that you hang 2 m below the cable on the way.
 */
export function zipline(k, a, b, { h = 2.75, sag } = {}) {
  const A = vadd(a, [0, h, 0]),
    B = vadd(b, [0, h, 0]),
    d = vsub(B, A),
    len = vlen(d),
    yaw = Math.atan2(d[0], d[2]),
    dip = sag ?? Math.min(1.6, len * 0.014),
    n = max(6, round(len / 2.6));
  const at = (u) => {
    const p = vlerp(A, B, u);
    p[1] -= dip * 4 * u * (1 - u);
    return p;
  };
  k.zip(A, B, dip);
  for (let i = 0; i < n; i++) {
    // black steel, a turn of red tape at every splice, and red all over where you grab it and where you let go
    const p = at(i / n),
      q = at((i + 1) / n),
      ends = i === 0 || i === n - 1;
    rod(k, ends ? 'runner' : 'galv', ends ? PAL.vermilion : PAL.sootTint, p, q, ends ? 0.02 : 0.011, { lod: 0 });
    if (!ends) rod(k, 'runner', PAL.vermilion, p, vlerp(p, q, 0.13), 0.019, { lod: 1 });
  }
  for (const [p, out] of [
    [a, -1],
    [b, 1],
  ])
    k.at(p, yaw, () => zipGate(k, h, out));
  k.at(at(1.1 / len), yaw, () => {
    // a spare trolley
    for (const q of [-0.07, 0.07]) ring(k, 'galv', PAL.none, 0, 0.05, q, 0.04, { yaw: HALF, t: 0.05 });
    box(k, 'paint', PAL.dark, 0, -0.03, 0, 0.03, 0.11, 0.24);
    rod(k, 'galv', PAL.none, [0, -0.02, 0], [0, -0.42, 0], 0.012);
    rod(k, 'runner', PAL.vermilion, [-0.24, -0.43, 0], [0.24, -0.43, 0], 0.02);
  });
}

/** Steel gate with the cable made fast to its crossbeam; wide enough to fly through. out: which way (±Z) its stays pull. */
function zipGate(k, h, out) {
  const iron = [k, 'rust', PAL.none];
  for (const s of [-1, 1]) {
    k.box(s * 0.98, 0, 0, 0.11, h + 0.22, 0.11, { m: 'rust', c: PAL.none, f: POST, turn: true });
    box(...iron, s * 0.98, 0, 0, 0.32, 0.05, 0.32);
    box(k, 'runner', PAL.vermilion, s * 0.98, 1.05, 0, 0.125, 0.5, 0.125);
    bar(...iron, [s * 0.98, h - 0.45, 0], [s * 0.5, h + 0.02, 0], 0.06);
    rod(k, 'galv', PAL.sootTint, [s * 0.98, h + 0.1, 0], [s * 1.05, 0, out * 1.9], 0.011);
    box(...iron, s * 1.05, 0, out * 1.9, 0.2, 0.09, 0.2);
  }
  box(k, 'runner', PAL.vermilion, 0, h + 0.05, 0, 2.2, 0.14, 0.14);
  ring(k, 'galv', PAL.none, 0, h, 0, 0.07, { t: 0.05 });
  box(k, 'paint', PAL.black, 0.98, h + 0.22, 0, 0.13, 0.04, 0.13);
  ball(k, 'emit', PAL.sodium, 0.98, h + 0.32, 0, 0.055, { e: 9 });
  k.light(0.98, h + 0.36, 0, PAL.sodium, 0.4, 6, { halo: 0.9, shadow: false });
}

/**
 * Exhaust of whatever still runs in the basement: a round steel throat with a fan turning inside, light and steam coming up. Run onto the grille
 * (0.42 m, a step) and it lifts you h metres. r: radius of the throat and of the rising air. gate: 'spire' keeps it dead until all lanterns burn.
 */
export function updraftVent(k, x, z, { r = 1.9, h = 14, v = 15, c = PAL.lampWarm, gate = null, pw = 0 } = {}) {
  k.at([x, 0, z], 0, () => {
    const n = 20,
      rim = 0.42,
      seg = 2 * (r + 0.1) * Math.tan(Math.PI / n) + 0.02;
    k.cyl(0, 0, 0, r + 0.24, 0.07, { m: 'concrete', c: PAL.grey, wet: 0.4 });
    cyl(k, 'emit', c, 0, 0.07, 0, r * 0.97, 0.01, { e: 0.34, pw });
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n;
      box(k, 'galv', PAL.none, cos(a) * (r + 0.05), 0.04, sin(a) * (r + 0.05), seg, rim - 0.06, 0.06, { yaw: HALF - a, grime: 0.8 });
      box(k, 'galv', PAL.darkTint, cos(a) * (r + 0.07), rim - 0.07, sin(a) * (r + 0.07), seg + 0.03, 0.08, 0.15, { yaw: HALF - a });
    }
    for (let i = 0; i < 3; i++) box(k, 'paint', PAL.black, 0, 0.14, 0, r * 1.9, 0.03, 0.4, { yaw: (i * Math.PI) / 3, an: ANIM.spinY, sd: 0.21 }); // the blades cut the light below them
    cyl(k, 'paint', PAL.dark, 0, 0.1, 0, r * 0.16, 0.17);
    box(k, 'rust', PAL.sootTint, 0, 0.27, 0, r * 2, 0.06, 0.09);
    box(k, 'rust', PAL.sootTint, 0, 0.27, 0, 0.09, 0.06, r * 2);
    for (let i = -4; i <= 4; i++) {
      const q = (i * r) / 4.7;
      box(k, 'galv', PAL.none, q, rim - 0.045, 0, 0.022, 0.045, 2 * Math.sqrt(r * r - q * q));
    }
    for (const q of [-0.45, 0.45]) box(k, 'galv', PAL.none, 0, rim - 0.07, q * r, 1.78 * r, 0.03, 0.045);
    for (let i = 0; i < 4; i++) k.solid(0, 0.05, 0, r * 2.06, rim - 0.06, r * 0.84, { yaw: (i * Math.PI) / 4, s: 'grate' });
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) * TAU) / 6;
      box(k, 'runner', PAL.vermilion, cos(a) * (r + 0.07), rim + 0.008, sin(a) * (r + 0.07), 0.42, 0.012, 0.13, { yaw: HALF - a, lod: 1 });
    }
    k.light(0, 0.4, 0, c, 1.5, 10, { dir: [0, 1, 0], cone: 155, halo: 2.4, pw });
    k.steamVent(0, rim, 0, r * 0.7, Math.min(h, 12), 1);
    k.updraft(0, rim, 0, r, h, v, { gate });
  });
}

/** Boards from edge a to edge b. New ones have a red board in the middle; old ones have silvered, warped and lost a bit. Both hold. */
export function plank(k, a, b, { w = 0.84, old = false } = {}) {
  const d = vsub(b, a),
    len = vlen(d),
    f = vnorm(d),
    side = vnorm([f[2], 0, -f[0]]),
    n = 3,
    bw = w / n;
  let lift = 0.055;
  const along = (u, s, y = 0) => vadd(vadd(vlerp(a, b, u), vmul(side, s)), [0, y + lift, 0]);
  slab(k, along(-0.02, 0), along(1.02, 0), w, 0.06, { s: 'wood' });
  for (let i = 0; i < n; i++) {
    const s = (i - 1) * bw,
      dy = old ? jitter(k, 0.018) : 0,
      from = old ? -0.03 - k.rand() * 0.04 : -0.035,
      to = old ? 1.03 + k.rand() * 0.05 : 1.035;
    if (old && i === 0) {
      k.ramp(along(from, s, dy), along(0.37, s, dy - 0.02), bw - 0.03, 0.04, { m: 'wood', c: PAL.none, col: false });
      k.ramp(along(0.46, s + 0.02, dy - 0.03), along(to, s, dy), bw - 0.03, 0.04, { m: 'wood', c: PAL.none, col: false });
    } // the piece in between went a while ago
    else
      k.ramp(
        along(from, s, dy),
        along(to, s + (old ? jitter(k, 0.05) : 0), dy),
        bw - (old ? 0.03 : 0.012),
        0.045,
        i === 1 && !old ? { m: 'runner', c: PAL.vermilion, col: false } : { m: 'wood', c: old ? PAL.coolTint : PAL.warmTint, wet: 0.3, col: false },
      );
  }
  const across = max(2, round(len / 1.7));
  for (let i = 0; i < across; i++) {
    const u = (i + 0.5) / across;
    bar(k, 'wood', PAL.darkTint, along(u, -w * 0.52, -0.065), along(u, w * 0.52, -0.065), 0.07, 0.035, { lod: 1 });
  }
  if (old) return;
  for (const u of [0.02, 0.98])
    for (const s of [-1, 1]) {
      const p = along(u, s * w * 0.33, 0.045);
      ball(k, 'canvas', PAL.sand, p[0], p[1], p[2], 0.15, { ry: 0.06, rz: 0.11, lod: 1 });
    } // sandbags
}

/** Red gate in a wall or a fence: two posts and a head, nothing in between. w, h: the opening. */
export function redFrame(k, x, z, { yaw = 0, w = 1.4, h = 2.25, t = 0.12, d = 0.18, lamp = true } = {}) {
  k.at([x, 0, z], yaw, () => {
    const red = { m: 'runner', c: PAL.vermilion, f: POST };
    for (const s of [-1, 1]) {
      k.box((s * (w + t)) / 2, 0, 0, t, h + t, d, { ...red });
      box(k, 'galv', PAL.sootTint, (s * (w + t)) / 2, 0, 0, t + 0.05, 0.12, d + 0.05, { lod: 1 });
    }
    k.box(0, h, 0, w, t, d, { ...red });
    if (lamp) {
      box(k, 'paint', PAL.black, 0, h + t, 0, 0.24, 0.05, 0.13);
      rod(k, 'emit', PAL.lampWarm, [-0.08, h - 0.015, 0], [0.08, h - 0.015, 0], 0.016, { e: 8 });
      k.light(0, h - 0.08, 0, PAL.lampWarm, 0.5, 6, { dir: [0, -1, 0], cone: 165, halo: 0.7 });
    }
  });
}

/** Red pipe on brackets from a to b: along a wall it says "run here", up a wall "climb here", low over a roof "slide or jump". */
export function redPipe(k, a, b, { r = 0.075 } = {}) {
  const d = vsub(b, a),
    n = max(2, round(vlen(d) / 1.8));
  k.pipe(a, b, r, { m: 'runner', c: PAL.vermilion });
  for (let i = 0; i < n; i++) {
    const p = vlerp(a, b, (i + 0.5) / n),
      q = vlerp(a, b, (i + 0.5) / n + 0.035 / vlen(d));
    rod(k, 'galv', PAL.sootTint, p, q, r + 0.022, { lod: 1 });
  }
}

/** The ring itself: red, thick, on a short chain under (x, y, z), with a small lamp above so that it can be found. The tether snaps to it. */
function hookRing(k, x, y, z, gate, i = 0.3) {
  for (let j = 0; j < 3; j++) ring(k, 'galv', PAL.none, x, y - 0.05 - j * 0.075, z, 0.032, { yaw: j % 2 ? HALF : 0, t: 0.08, lod: 1 });
  ring(k, 'runner', PAL.vermilion, x, y - 0.44, z, 0.17, { t: 0.1 });
  ball(k, 'emit', PAL.sodium, x, y + 0.075, z, 0.045, { e: 9 });
  cone(k, 'paint', PAL.black, x, y + 0.1, z, 0.075, 0.06, { lod: 1 });
  if (i) k.light(x, y - 0.1, z, PAL.sodium, i, 4.5, { halo: 0.8, shadow: false });
  k.anchor(x, y - 0.44, z, 'hook', { gate });
}

/** Tether ring on a bracket. (x, y, z): where the arm leaves the wall behind it (-Z); the ring hangs len metres out. */
export function hookArm(k, x, y, z, { yaw = 0, len = 1.3, gate = null } = {}) {
  k.at([x, y, z], yaw, () => {
    box(k, 'rust', PAL.sootTint, 0, -0.75, 0.02, 0.2, 0.95, 0.04);
    bar(k, 'rust', PAL.none, [0, 0, 0], [0, 0.03, len + 0.08], 0.075, 0.1);
    bar(k, 'rust', PAL.none, [0, -0.62, 0], [0, -0.02, len * 0.72], 0.05);
    hookRing(k, 0, 0, len, gate);
  });
}

/** The same ring on a mast of its own, h metres up: a small crane that never lifted anything but people. */
export function hookMast(k, x, z, { yaw = 0, h = 4.8, len = 1.5, gate = null } = {}) {
  k.at([x, 0, z], yaw, () => {
    k.box(0, 0, 0, 0.5, 0.07, 0.5, { m: 'rust', c: PAL.sootTint });
    k.pipe([0, 0, 0], [0, h + 0.5, 0], 0.075, { m: 'rust', c: PAL.none, f: F.NOWALLRUN });
    cyl(k, 'runner', PAL.vermilion, 0, 1.1, 0, 0.083, 0.45);
    bar(k, 'rust', PAL.none, [0, h, -0.5], [0, h, len + 0.08], 0.08, 0.1);
    bar(k, 'rust', PAL.none, [0, h - 0.7, 0], [0, h - 0.03, len * 0.6], 0.05);
    rod(k, 'galv', PAL.sootTint, [0, h + 0.48, 0], [0, h + 0.04, len * 0.9], 0.01);
    rod(k, 'galv', PAL.sootTint, [0, h + 0.48, 0], [0, h + 0.04, -0.48], 0.01);
    for (const s of [-1, 1]) {
      rod(k, 'galv', PAL.sootTint, [0, h * 0.8, 0], [s * 1.3, 0, -1.2], 0.009);
      box(k, 'concrete', PAL.grey, s * 1.3, 0, -1.2, 0.3, 0.14, 0.3);
    }
    hookRing(k, 0, h - 0.02, len, gate);
  });
}

/**
 * Lamp kite: a small balloon with a lamp and three red hoops under it, hanging in the air where there is nothing else to throw a tether at.
 * (x, y, z) is the lamp. moor: a point its line runs down to.
 */
export function buoy(k, x, y, z, { c = 0xd9c9a8, moor = null, gate = null, i = 0.8, pw = 0 } = {}) {
  const o = { an: ANIM.bob, sd: k.rand() }; // everything rises and falls together
  ball(k, 'emit', PAL.lampWarm, x, y, z, 0.12, { e: 3, pw, ...o });
  for (let j = 0; j < 3; j++) ring(k, 'runner', PAL.vermilion, x, y, z, 0.21, { yaw: (j * Math.PI) / 3, t: 0.035, ...o });
  cyl(k, 'paint', PAL.dark, x, y + 0.2, z, 0.05, 0.07, o);
  for (const [a, b] of [
    [0.1, 0],
    [-0.05, 0.087],
    [-0.05, -0.087],
  ])
    cyl(k, 'canvas', PAL.sand, x + a, y + 0.26, z + b, 0.006, 0.5, { lod: 1, ...o });
  ball(k, 'canvas', c, x, y + 1.32, z, 0.62, { ry: 0.68, ...o });
  cyl(k, 'canvas', PAL.oxblood, x, y + 1.24, z, 0.632, 0.15, o);
  cyl(k, 'canvas', c, x, y + 0.6, z, 0.17, 0.14, o);
  for (let j = 0; j < 3; j++) ring(k, 'canvas', PAL.sand, x, y + 1.32, z, 0.6, { yaw: (j * Math.PI) / 3 + 0.5, t: 0.02, lod: 1, ...o });
  k.light(x, y + 0.12, z, PAL.lampWarm, i, 9, { halo: 1.7, shadow: false, pw });
  k.anchor(x, y, z, 'buoy', { gate });
  if (moor) k.cable([x, y - 0.25, z], moor, 0.4, { t: 0.012, m: 'canvas', c: PAL.sand });
}

/** A sheet in Wren's hand, propped up or pinned. Local frame: the sheet's middle, facing +Z. */
function paper(k, w = 0.15) {
  box(k, 'stucco', PAL.white, 0, -w * 0.7, 0, w, w * 1.4, 0.002, { grime: 0.1 });
  k.detail(2, () => {
    for (let i = 0; i < 6; i++)
      box(
        k,
        'rubber',
        PAL.navy,
        -w * 0.06 + (i === 5 ? -w * 0.2 : 0),
        w * (0.42 - i * 0.17),
        0.0015,
        w * (i === 5 ? 0.35 : 0.7 - (i % 3) * 0.07),
        0.004,
        0.001,
      );
  });
}

/**
 * Somewhere for one of Wren's notes (id from game/story.js), always with its own small light.
 * kind: 'jar' on an upturned crate, 'post' a clipboard at chest height under a tin hood, 'wall' pinned to a board at eye height on the wall behind (-Z).
 */
// The letter itself is drawn by render/effects.js at the k.note() marker: it flutters, opens and is gone once it has been read.
export function noteSpot(k, id, x, z, { kind = 'jar', yaw = 0 } = {}) {
  small(k, 1, [x, 0, z], yaw, () => {
    if (kind === 'jar') {
      k.box(0, 0, 0, 0.5, 0.36, 0.38, { m: 'wood', c: PAL.none, grime: 0.8 });
      box(k, 'wood', PAL.darkTint, 0, 0.36, 0, 0.54, 0.025, 0.42);
      k.pane(-0.08, 0.385, 0.02, 0.13, 0.2, 0.13, { o: 0.13, col: false });
      cyl(k, 'galv', PAL.none, -0.08, 0.585, 0.02, 0.068, 0.025);
      jarLamp(k, 0.14, 0.385, 0.04, { i: 0.16 });
      k.note(id, -0.08, 0.5, 0.02);
    } else if (kind === 'post') {
      k.box(0, 0, 0, 0.09, 1.86, 0.09, { m: 'wood', c: PAL.none, turn: true, f: POST });
      k.at([0, 1.3, 0.1], qAxis(1, 0, 0, -0.45), () => {
        box(k, 'ply', PAL.warmTint, 0, -0.17, -0.008, 0.25, 0.34, 0.012);
        box(k, 'galv', PAL.none, 0, 0.12, 0.004, 0.1, 0.035, 0.014);
      });
      box(k, 'galv', PAL.none, 0, 1.86, 0.1, 0.46, 0.012, 0.52, { pitch: 0.24 });
      ball(k, 'emit', PAL.lampWarm, 0, 1.79, 0.15, 0.025, { e: 10 });
      cone(k, 'paint', PAL.black, 0, 1.79, 0.15, 0.06, 0.06);
      k.light(0, 1.74, 0.18, PAL.lampWarm, 0.22, 4, { dir: [0, -1, -0.1], cone: 150, halo: 0.4 });
      k.note(id, 0, 1.32, 0.13);
    } else {
      box(k, 'ply', PAL.none, 0, 1.18, 0.02, 0.62, 0.5, 0.02);
      ball(k, 'paint', PAL.vermilion, -0.085, 1.55, 0.042, 0.009, { lod: 2 });
      k.detail(2, () => {
        k.at([0.17, 1.4, 0.032], [0, 0, -0.05, 1], () => box(k, 'stucco', PAL.sand, 0, -0.07, 0, 0.15, 0.11, 0.002));
        box(k, 'copper', PAL.none, 0.16, 1.27, 0.034, 0.012, 0.05, 0.006);
      });
      bar(k, 'paint', PAL.black, [0, 1.7, 0.02], [0, 1.86, 0.22], 0.016);
      cone(k, 'paint', PAL.black, 0, 1.76, 0.24, 0.075, 0.09);
      ball(k, 'emit', PAL.lampWarm, 0, 1.755, 0.24, 0.024, { e: 11 });
      k.light(0, 1.71, 0.23, PAL.lampWarm, 0.22, 4, { dir: [0, -1, -0.5], cone: 140, halo: 0.4 });
      k.note(id, -0.08, 1.45, 0.1);
    }
  });
}

// ---- the lantern -----------------------------------------------------------------------------------------------------------------------

/**
 * One of the five lanterns: a lighthouse lens room on the legs of an old water tower, 10.5 m to the tip. Its lens sits 7.1 m above the roof.
 * Ways up to the gallery (5.5 m, 1.2 m wide, all the way round):
 *   the stair, which starts on the right (+X), passes across the front and arrives on the left (-X)
 *   two red-edged footholds at the back (-Z), 1.9 and 3.7 m up: jump, pull up, jump, pull up
 *   the tether ring on an arm at the front right, just above the gallery
 * The railing (0.95 m) has an opening at each of these; the copper roof can be stood on. Needs a clear circle of 8.4 m. Dead until lit, except for one ember lamp.
 */
export function lanternTower(k, x, z, { id = 'lantern', color = PAL.lampWarm, radius = 130, yaw = 0, body = 0x46554f } = {}) {
  const G = 5.5,
    R = 2.85,
    at = (a, r, y) => [sin(a) * r, y, cos(a) * r]; // angle 0 is the front, +Z; it grows towards +X
  k.at([x, 0, z], yaw, () => {
    lanternFrame(k, G, R, at);
    lanternStair(k, G, R, at);
    lensRoom(k, G, body, at);
    lensRoof(k, G + 2.5, at);
    gallery(k, G, R, at, [-1.572, Math.PI, 0.62]);
    for (const [a, y] of [
      [Math.PI - 0.36, 1.9],
      [Math.PI + 0.06, 3.7],
    ])
      k.at(at(a, 3.42, 0), a, () => {
        // footholds: grating with a red lip, held off the legs
        k.box(0, y - 0.05, 0, 1.15, 0.05, 0.85, { m: 'grate', c: PAL.none });
        box(k, 'runner', PAL.vermilion, 0, y - 0.09, 0.44, 1.17, 0.1, 0.035);
        for (const s of [-1, 1]) {
          bar(k, 'rust', PAL.none, [s * 0.5, y - 0.07, 0.4], [s * 0.5, y - 0.07, -1.3], 0.06, 0.08);
          bar(k, 'rust', PAL.none, [s * 0.5, y - 0.1, 0.25], [s * 0.45, y - 0.95, -1.15], 0.045, 0.045, { lod: 1 });
        }
      });
    k.at(at(0.62, 0, 0), 0.62, () => {
      bar(k, 'rust', PAL.sootTint, [0, G + 2.62, 1.5], [0, G + 2.62, 3.75], 0.08, 0.1);
      bar(k, 'rust', PAL.sootTint, [0, G + 2.0, 1.62], [0, G + 2.58, 2.9], 0.05);
      hookRing(k, 0, G + 2.6, 3.65, null, 0);
    });
    // one ember stays alight for whoever comes; the rest wakes up with the city
    const e = at(-1.572, R + 1.05, 0);
    stormLamp(k, e[0], G + 1.0, e[2], { c: 0xffa050, i: 0.16, r: 5 });
    for (const a of [-0.55, 1.05, 2.6, -2.1])
      k.at(at(a, 1.64, G + 0.4), a, () => {
        // bulkhead lamps low on the wall: they light the grating and leave the glass alone
        box(k, 'paint', PAL.black, 0, -0.06, 0.03, 0.17, 0.12, 0.05, { lod: 1 });
        ball(k, 'emit', PAL.lampSoft, 0, 0, 0.07, 0.045, { ry: 0.035, e: 9, pw: 1 });
        box(k, 'paint', PAL.black, 0, 0.05, 0.07, 0.2, 0.012, 0.13, { pitch: 0.2, lod: 1 });
        if (Math.abs(a) > 2) k.light(0, -0.02, 0.14, PAL.lampSoft, 0.5, 5.5, { dir: [0, -0.75, 0.66], cone: 150, halo: 0.6, pw: 1 });
      });
    k.light(0, G + 1.56, 0, color, 0.5, 14, { pw: 1 }); // stands in for the lens: this is what makes the panes glow
    cone(k, 'paint', PAL.black, 0, G - 1.42, 0, 0.26, 0.16);
    ball(k, 'emit', PAL.lampWarm, 0, G - 1.44, 0, 0.07, { e: 12, pw: 1 });
    k.light(0, G - 1.56, 0, PAL.lampWarm, 1.2, 10, { halo: 1.6, pw: 1 });
    k.lantern(id, 0, G + 1.56, 0, color, radius);
  });
}

/** Four battered legs, braced the way water towers are, and the round belly of the tank that used to sit on them. */
function lanternFrame(k, G, R, at) {
  const a = 2.0,
    b = 1.35,
    top = G - 0.3,
    iron = { m: 'rust', c: PAL.none };
  for (const [i, j] of CORNERS) {
    k.box(i * a, 0, j * a, 0.62, 0.16, 0.62, { m: 'concrete', c: PAL.grey, grime: 0.8 });
    k.beam([i * a, 0.1, j * a], [i * b, top, j * b], 0.19, 0.19, { ...iron, col: true, f: F.NOWALLRUN });
  }
  for (const u of [0.36, 0.72, 0.97])
    for (const s of [-1, 1]) {
      const e = a + (b - a) * u,
        y = 0.1 + (top - 0.1) * u;
      bar(k, 'rust', PAL.none, [-e, y, s * e], [e, y, s * e], 0.1, 0.13);
      bar(k, 'rust', PAL.none, [s * e, y, -e], [s * e, y, e], 0.1, 0.13);
    }
  for (const s of [-1, 1])
    for (const d of [-1, 1]) {
      const lo = a,
        hi = b + 0.18,
        y0 = 0.25,
        y1 = G * 0.7;
      bar(k, 'rust', PAL.sootTint, [-d * lo, y0, s * lo], [d * hi, y1, s * hi], 0.032, 0.032, { lod: 1 });
      bar(k, 'rust', PAL.sootTint, [s * lo, y0, -d * lo], [s * hi, y1, d * hi], 0.032, 0.032, { lod: 1 });
    }
  k.pipe([0, 0, 0], [0, G - 1, 0], 0.16, { m: 'copper', c: PAL.none, f: F.NOWALLRUN });
  ball(k, 'rust', PAL.sootTint, 0, G - 0.12, 0, 1.5, { ry: 0.82 });
  cyl(k, 'rust', PAL.none, 0, G - 0.34, 0, 1.56, 0.2);
  for (let i = 0; i < 4; i++) box(k, 'rust', PAL.sootTint, 0, G - 0.24, 0, 0.09, 0.16, R * 1.97, { yaw: (i * Math.PI) / 4 });
  for (let i = 0; i < 8; i++) {
    const q = (i * Math.PI) / 4;
    bar(k, 'rust', PAL.none, at(q, 1.45, G - 0.8), at(q, R - 0.25, G - 0.18), 0.06, 0.06, { lod: 1 });
  }
}

/** Curved steel stair around the outside, 21 steps of 0.26 m. Open on the outside of its lower half, so that you can join it anywhere. */
function lanternStair(k, G, R, at) {
  const n = 21,
    from = 1.62,
    turn = -0.152,
    rise = G / n,
    a = (i) => from + turn * i,
    inner = R + 0.12,
    outer = R + 1.05,
    mid = (inner + outer) / 2;
  for (let i = 1; i <= n; i++)
    k.at(at(a(i), mid, 0), a(i), () => k.box(0, i * rise - 0.045, 0, i === n ? 0.95 : 0.6, 0.045, outer - inner, { m: 'grate', c: PAL.none }));
  k.at(at(a(n), R - 0.05, 0), a(n), () => k.box(0, G - 0.05, 0.1, 0.95, 0.045, 0.4, { m: 'grate', c: PAL.none })); // threshold between stair and gallery
  for (let i = 0; i < n; i += 2)
    for (const r of [inner, outer])
      bar(
        k,
        'rust',
        PAL.none,
        at(a(i + 0.4), r, i * rise - 0.02),
        at(a(Math.min(n + 0.4, i + 2.4)), r, Math.min(n, i + 2) * rise - 0.02),
        0.035,
        0.2,
        { lod: r === outer ? 0 : 1 },
      );
  for (let i = 1; i <= n; i += 2) {
    const p = at(a(i), outer, i * rise);
    bar(k, 'rust', PAL.sootTint, p, vadd(p, [0, 1, 0]), 0.03, 0.03, { lod: 1 });
    if (i > 1) bar(k, 'rust', PAL.none, vadd(at(a(i - 2), outer, (i - 2) * rise), [0, 0.98, 0]), vadd(p, [0, 0.98, 0]), 0.045, 0.03, { lod: 1 });
  }
  for (const i of [7, 13, 19]) rod(k, 'rust', PAL.none, at(a(i), mid, 0), at(a(i), mid, i * rise - 0.05), 0.055);
}

/** Round grating with a railing, left open around the given angles. */
function gallery(k, G, R, at, open) {
  k.cyl(0, G - 0.08, 0, R, 0.08, { m: 'grate', c: PAL.none });
  cyl(k, 'rust', PAL.none, 0, G - 0.17, 0, R + 0.025, 0.13);
  const n = 18,
    step = TAU / n,
    r = R - 0.06,
    gap = (a) => open.some((o) => Math.abs(((a - o + 9.4248) % TAU) - Math.PI) < step * 0.62);
  for (let i = 0; i < n; i++) {
    const a = i * step,
      m = a + step / 2;
    bar(k, 'rust', PAL.none, at(a, r, G), at(a, r, G + 0.98), 0.04, 0.04, { lod: 1 });
    if (gap(m)) continue;
    bar(k, 'rust', PAL.none, at(a, r, G + 0.97), at(a + step, r, G + 0.97), 0.055, 0.04);
    bar(k, 'rust', PAL.sootTint, at(a, r, G + 0.5), at(a + step, r, G + 0.5), 0.025, 0.025, { lod: 1 });
    k.at(at(m, r, G), m, () => k.solid(0, 0, 0, step * r + 0.04, 0.95, 0.06, { s: 'metal', f: F.THIN }));
  }
}

/** The lens room: a riveted wall, twelve tall panes, and inside them a beehive of glass prisms that nobody has cleaned for years. */
function lensRoom(k, G, body, at) {
  const r = 1.62,
    y = G + 0.62,
    h = 1.82,
    n = 12,
    side = 2 * r * Math.tan(Math.PI / n);
  k.cyl(0, G, 0, r, 0.62, { m: 'paint', c: body, grime: 0.9 });
  for (const q of [0.03, 0.5]) cyl(k, 'paint', body, 0, G + q, 0, r + 0.025, 0.06, { lod: 1 });
  cyl(k, 'copper', PAL.none, 0, y - 0.02, 0, r + 0.07, 0.06);
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n,
      m = a + Math.PI / n,
      c = r * 0.985;
    bar(k, 'copper', PAL.sootTint, at(m, r, y), at(m, r, y + h), 0.055);
    bar(k, 'copper', PAL.sootTint, at(m, c, y + h * 0.5), at(m - TAU / n, c, y + h * 0.5), 0.028, 0.028, { lod: 1 });
    k.at(at(a, c * cos(Math.PI / n), 0), a, () => k.pane(0, y + 0.04, 0, side - 0.06, h - 0.04, 0.012, { o: 0.1, c: 0xd8e6e2 }));
  }
  cyl(k, 'copper', PAL.sootTint, 0, G + 0.62, 0, 0.42, 0.12);
  cyl(k, 'copper', PAL.sootTint, 0, G + 0.62, 0, 0.13, 0.4);
  // The lens stands on this pedestal but is not built here: render/effects.js draws it at the k.lantern() marker, because it turns and lights up.
  k.at(at(-1.2, r + 0.03, 0), -1.2, () => {
    box(k, 'copper', PAL.none, 0, G + 0.12, 0.05, 0.26, 0.34, 0.1);
    ring(k, 'copper', PAL.none, 0, G + 0.48, 0.16, 0.11, { t: 0.06, lod: 1 });
  }); // the wheel that opens the gas, next to the stair
}

/** Copper roof in three steepening cones, seams, a ball, and a swift for a weather vane. */
function lensRoof(k, y, at) {
  k.cyl(0, y - 0.06, 0, 1.96, 0.08, { m: 'copper', c: PAL.sootTint, f: F.NOWALLRUN });
  k.cone(0, y + 0.02, 0, 1.98, 0.5, { m: 'copper', c: PAL.none, col: true });
  cone(k, 'copper', PAL.none, 0, y + 0.02, 0, 1.45, 0.98);
  cone(k, 'copper', PAL.none, 0, y + 0.02, 0, 0.92, 1.5);
  k.detail(1, () => {
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) * TAU) / 12;
      bar(k, 'copper', PAL.darkTint, at(a, 1.97, y + 0.035), at(a, 1.06, y + 0.29), 0.035, 0.05);
    }
  });
  cyl(k, 'copper', PAL.sootTint, 0, y + 1.36, 0, 0.13, 0.14);
  ball(k, 'copper', PAL.none, 0, y + 1.62, 0, 0.17);
  rod(k, 'copper', PAL.sootTint, [0, y + 1.7, 0], [0, y + 2.75, 0], 0.018);
  k.at([0, y + 2.3, 0], 0.7, () => {
    bar(k, 'copper', PAL.none, [0, 0, -0.42], [0, 0, 0.42], 0.018);
    spike(k, 'copper', PAL.none, [0, 0, 0.4], [0, 0, 1], 0.15, 0.05);
    for (const s of [-1, 1]) spike(k, 'copper', PAL.none, [0, 0.3, 0.05], [s * 1, 0.42, -0.75], 0.42, 0.045);
    ball(k, 'copper', PAL.none, 0, 0.3, 0.05, 0.045, { rz: 0.15 });
  });
}

// ---- shops and workrooms ---------------------------------------------------------------------------------------------------------------

/** Bowl of something hot. */
function bowl(k, x, y, z, full = true) {
  cyl(k, 'paint', PAL.white, x, y, z, 0.045, 0.02);
  cyl(k, 'paint', PAL.white, x, y + 0.02, z, 0.082, 0.05);
  cyl(k, 'paint', PAL.navy, x, y + 0.058, z, 0.0835, 0.006, { lod: 2 });
  if (full) {
    cyl(k, 'paint', 0xa8683a, x, y + 0.071, z, 0.072, 0.003);
    k.detail(2, () => {
      ball(k, 'paint', PAL.cream, x + 0.025, y + 0.074, z + 0.02, 0.022, { ry: 0.012 });
      bush(k, PAL.leaf, x - 0.03, y + 0.078, z - 0.01, 0.022);
      for (const q of [0, 0.014]) rod(k, 'wood', PAL.warmTint, [x + 0.05 + q, y + 0.076, z - 0.13], [x + 0.03 + q, y + 0.08, z + 0.1], 0.003);
    });
  }
}
/** Bottles, jars and tins in a row along local X. */
const jars = (k, x, y, z, n, len) =>
  k.detail(2, () =>
    spread(n, len, (q, i) => {
      const h = 0.1 + k.rand() * 0.12,
        r = 0.022 + k.rand() * 0.016,
        c = pick(k, [0x4c6b52, 0x8a5a34, 0xc9b98e, 0x6f7f86, 0xa04a38, 0xd8d2c4]);
      cyl(k, 'paint', c, x + q, y, z, r, h);
      if (i % 2) cyl(k, 'paint', c, x + q, y + h, z, r * 0.42, 0.06);
      else cyl(k, 'galv', PAL.none, x + q, y + h, z, r * 0.9, 0.014);
    }),
  );

/** Noodle stall on two wheels: counter 1.05 m, pots on the boil, two warm lamps under a shingled roof (2.7 m, stand on it). Leave 1.5 m in front for the stools. neon: a sign on the roof that needs power. */
export function noodleStall(k, x, z, { yaw = 0, c = 0x8a5e50, cloth = 0x5f7596, neon = false } = {}) {
  k.at([x, 0, z], yaw, () => {
    box(k, 'wood', PAL.darkTint, 0, 0.3, 0, 2.35, 0.12, 1.05);
    box(k, 'wood', c, 0, 0.42, 0.5, 2.44, 0.52, 0.05);
    box(k, 'wood', c, 0, 0.42, -0.5, 2.44, 0.52, 0.05);
    for (const s of [-1, 1]) box(k, 'wood', c, s * 1.2, 0.42, 0, 0.05, 0.52, 1.0);
    box(k, 'galv', PAL.none, 0, 0.93, -0.12, 2.4, 0.045, 0.86);
    box(k, 'wood', PAL.warmTint, 0, 1.0, 0.62, 2.66, 0.05, 0.42, { wet: 0.2 });
    k.solid(0, 0, 0.08, 2.5, 1.05, 1.3, { s: 'wood' });
    for (const s of [-1, 1]) {
      ring(k, 'wood', PAL.none, s * 1.27, 0.38, 0, 0.34, { yaw: HALF, t: 0.05 });
      k.detail(1, () => {
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI) / 3;
          bar(k, 'wood', PAL.none, [s * 1.27, 0.38 - cos(a) * 0.32, -sin(a) * 0.32], [s * 1.27, 0.38 + cos(a) * 0.32, sin(a) * 0.32], 0.035);
        }
      });
      for (const j of [-0.56, 0.72])
        k.box(s * 1.2, j > 0 ? 1.05 : 0.9, j, 0.07, j > 0 ? 1.2 : 1.4, 0.07, { m: 'wood', c: PAL.woodDark, turn: true, f: POST });
    }
    for (const [z0, y0] of [
      [1.35, 2.24],
      [-1.05, 2.26],
    ])
      k.ramp([0, 2.72, 0.12], [0, y0, z0], 3.15, 0.05, { m: 'shingle', c: PAL.none, wet: 0.2 });
    rod(k, 'copper', PAL.none, [-1.6, 2.73, 0.12], [1.6, 2.73, 0.12], 0.05);
    for (const j of [-0.56, 0.72]) box(k, 'wood', PAL.woodDark, 0, 2.24, j, 2.5, 0.08, 0.07);
    for (let i = 0; i < 6; i++)
      quad(k, 'cloth', cloth, (i - 2.5) * 0.4, 1.76, 0.8, 0.385, 0.48, { an: ANIM.sway, sd: 0.13, yaw: (i % 2 ? 1 : -1) * 0.09 });
    beads(k, 3.0, 2.2, 1.37); // short curtains: duck under
    for (const [q, lid] of [
      [-0.62, false],
      [-0.1, true],
    ]) {
      box(k, 'emit', 0xff6a20, q, 0.975, -0.12, 0.3, 0.012, 0.3, { e: 0.9 });
      cyl(k, 'galv', PAL.none, q, 0.99, -0.12, 0.2, 0.31);
      cyl(k, 'galv', PAL.none, q, 1.28, -0.12, 0.212, 0.025);
      if (lid) {
        cyl(k, 'galv', PAL.none, q, 1.305, -0.12, 0.2, 0.02);
        ball(k, 'wood', PAL.woodDark, q, 1.345, -0.12, 0.024);
      } else {
        cyl(k, 'water', 0x8a6a48, q, 1.3, -0.12, 0.19, 0.004);
        rod(k, 'galv', PAL.none, [q + 0.08, 1.24, -0.1], [q + 0.24, 1.6, -0.2], 0.008);
        k.steamVent(q, 1.32, -0.12, 0.17, 1.6, 1);
      }
    }
    k.detail(1, () => {
      for (let i = 0; i < 4; i++) cyl(k, 'paint', PAL.white, 0.42 + (i % 2) * 0.19, 0.975, -0.28 + (i >> 1) * 0.2, 0.085, 0.09 + (i % 3) * 0.04);
      box(k, 'wood', PAL.darkTint, 0, 1.66, -0.5, 2.3, 0.03, 0.2);
    });
    jars(k, -0.35, 1.69, -0.5, 12, 1.4);
    jars(k, 1.0, 1.05, 0.72, 3, 0.18);
    for (const q of [-0.75, 0.15]) bowl(k, q, 1.05, 0.62);
    cyl(k, 'wood', PAL.none, 0.62, 1.05, 0.7, 0.035, 0.11, { lod: 2 });
    k.detail(2, () => {
      for (let i = 0; i < 6; i++) {
        const q = 0.55 + i * 0.11;
        box(k, 'wood', PAL.warmTint, q, 1.86, -0.52, 0.08, 0.36, 0.012, { turn: true });
        for (let j = 0; j < 4; j++) box(k, 'rubber', PAL.black, q, 2.12 - j * 0.075, -0.512, 0.035 + (j % 2) * 0.012, 0.03, 0.002);
      }
    });
    pendant(k, -0.42, 2.52, 0.18, { drop: 0.28, i: 0.95, r: 7 });
    pendant(k, 0.72, 2.52, 0.18, { drop: 0.28, i: 0 });
    paperLantern(k, -1.42, 2.26, 1.1, { r: 0.16, tall: 1.35, i: neon ? 0 : 0.25 });
    if (neon) {
      sign(k, 'nNoodles', 0, 3.32, 0.2, 1.05, { e: 1, pw: 1 });
      for (const s of [-1, 1]) bar(k, 'rust', PAL.none, [s * 0.35, 2.7, 0.12], [s * 0.35, 3.3, 0.17], 0.03);
      k.light(0, 3.3, 0.6, SIGNS.nNoodles.glow[0], 0.5, 7, { pw: 1 });
    }
    for (const q of [-0.85, 0, 0.85]) stool(k, q, 1.32, { h: 0.68 });
    cyl(k, 'paint', 0x4f7a8a, 1.6, 0, -0.2, 0.16, 0.52);
    cyl(k, 'copper', PAL.none, 1.6, 0.52, -0.2, 0.05, 0.09, { lod: 2 });
  });
}

/** Market stall under a striped awning (soft landing). goods: 'fruit' 'flowers' 'fish' 'books'. The table is 0.95 m: vault it. */
export function marketStall(k, x, z, { yaw = 0, goods = 'fruit', c = 0x5f7f6c } = {}) {
  k.at([x, 0, z], yaw, () => {
    canopy(k, 0, 0, { w: 2.7, d: 2.1, h: 2.6, kind: 'awning', c, floor: null, i: 0.7 });
    const top = (Z) => 0.93 - (Z - 0.05) * 0.24,
      crate = (X, Z, fill) =>
        k.at([X, top(Z), Z], qAxis(1, 0, 0, 0.235), () => {
          box(k, 'wood', PAL.warmTint, 0, 0, 0, 0.68, 0.07, 0.36);
          for (const s of [-1, 1]) {
            box(k, 'wood', PAL.none, 0, 0, s * 0.185, 0.7, 0.13, 0.015);
            box(k, 'wood', PAL.none, s * 0.345, 0, 0, 0.015, 0.13, 0.36, { lod: 1 });
          }
          fill();
        });
    k.ramp([0, top(-0.35), -0.35], [0, top(0.85), 0.85], 2.35, 0.03, { m: 'wood', c: PAL.woodDark, col: false });
    box(k, 'canvas', c, 0, 0.02, 0.83, 2.35, 0.7, 0.02);
    for (const s of [-1, 1])
      for (const j of [-0.28, 0.76]) box(k, 'wood', PAL.darkTint, s * 1.1, 0, j, 0.06, top(j) - 0.02, 0.06, { turn: true, lod: 1 });
    k.solid(0, 0, 0.25, 2.35, 0.95, 1.2, { s: 'wood' });
    const heap = (hue) => {
      ball(k, 'paint', hue, 0, 0.08, 0, 0.29, { ry: 0.045, rz: 0.15 });
      k.detail(2, () => {
        for (let i = 0; i < 15; i++)
          ball(
            k,
            'paint',
            hue,
            ((i % 5) - 2) * 0.125 + jitter(k, 0.02),
            0.115 + jitter(k, 0.012),
            (Math.floor(i / 5) - 1) * 0.105 + jitter(k, 0.015),
            0.047,
            { ry: 0.043 },
          );
      });
    };
    for (let i = 0; i < 6; i++)
      crate(((i % 3) - 1) * 0.76, i < 3 ? 0.02 : 0.48, () => {
        if (goods === 'fruit') heap([0xd9822b, 0xa8332a, 0x7f9a3c, 0xd9b23c, 0x6a3a52, 0xc4552e][i]);
        else if (goods === 'fish') {
          box(k, 'stone', 0xeaf2f6, 0, 0.06, 0, 0.66, 0.04, 0.35);
          k.detail(1, () => {
            for (let j = 0; j < 4; j++) {
              const q = (j - 1.5) * 0.15;
              ball(k, 'galv', i % 2 ? PAL.coolTint : 0xd9b8a8, q, 0.115, 0.01, 0.042, { ry: 0.022, rz: 0.13 });
              spike(k, 'galv', PAL.none, [q, 0.115, -0.17], [0, 0, 1], 0.07, 0.03);
            }
          });
        } else if (goods === 'books')
          k.detail(1, () =>
            spread(9, 0.54, (q) => box(k, 'canvas', pick(k, FADED), q, 0.06, 0, 0.05, 0.15 + k.rand() * 0.05, 0.22, { roll: jitter(k, 0.06) })),
          );
        else {
          bush(k, pick(k, GREENS), -0.16, 0.2, 0, 0.17);
          bush(k, pick(k, GREENS), 0.16, 0.2, 0, 0.17);
          bush(k, [0xb8503f, 0xd8b04a, 0xcfc9dc, 0xc77f8c, 0xd9d2c0, 0x9d8fb8][i], 0, 0.3, 0, 0.21, { ry: 0.12 });
        }
        k.detail(2, () => box(k, 'stucco', PAL.white, 0.2, 0.16, 0.17, 0.09, 0.07, 0.004, { pitch: -0.2 }));
      });
    cyl(k, 'galv', PAL.none, 0.9, 1.62, 0.1, 0.13, 0.02, { lod: 1 });
    wire(
      k,
      'galv',
      PAL.none,
      [
        [0.9, 2.7, 0.1],
        [0.9, 1.92, 0.1],
      ],
      0.004,
      { lod: 2 },
    );
    cyl(k, 'paint', PAL.bone, 0.9, 1.82, 0.13, 0.09, 0.04, { pitch: HALF, lod: 1 });
    for (const s of [-1, 1]) rod(k, 'galv', PAL.none, [0.9, 1.9, 0.1], [0.9 + s * 0.12, 1.64, 0.1], 0.003, { lod: 2 });
  });
}

/** Coffee under a striped awning, 4.2 x 3 m: counter (1.05 m, vault it) with a machine that hisses, three stools, a table for two. The awning is a soft landing. */
export function cafeCorner(k, x, z, { yaw = 0, c = PAL.teal, open = true } = {}) {
  k.at([x, 0, z], yaw, () => {
    canopy(k, 0, 0, { w: 4.2, d: 3, kind: 'awning', c, lamps: 0 });
    const X = -0.75,
      Z = -0.55;
    box(k, 'ply', PAL.warmTint, X, DECK, Z + 0.2, 2.3, 0.96, 0.04);
    for (const s of [-1, 1]) box(k, 'ply', PAL.warmTint, X + s * 1.13, DECK, Z, 0.04, 0.96, 0.44);
    box(k, 'stone', PAL.pale, X, 1.0, Z, 2.42, 0.05, 0.56);
    spread(8, 2.0, (q) => box(k, 'wood', PAL.warmTint, X + q, DECK, Z + 0.23, 0.035, 0.94, 0.02, { turn: true, lod: 1 }));
    k.solid(X, 0, Z, 2.42, 1.05, 0.56, { s: 'wood' });
    k.at([X - 0.62, 1.05, Z - 0.03], 0, () => {
      // the machine
      box(k, 'paint', 0x7f4238, 0, 0.05, -0.03, 0.62, 0.34, 0.32);
      box(k, 'paint', PAL.pale, 0, 0.29, 0.14, 0.63, 0.11, 0.05);
      box(k, 'paint', PAL.dark, 0, 0, 0.06, 0.6, 0.05, 0.42);
      box(k, 'paint', PAL.pale, 0, 0.39, -0.03, 0.6, 0.02, 0.3);
      ball(k, 'galv', BRASS, 0, 0.44, -0.04, 0.1, { ry: 0.075 });
      k.detail(2, () => {
        for (const s of [-1, 1]) {
          cyl(k, 'galv', PAL.none, s * 0.15, 0.2, 0.17, 0.034, 0.05);
          rod(k, 'rubber', PAL.none, [s * 0.15, 0.215, 0.18], [s * 0.15, 0.2, 0.33], 0.012);
        }
        for (let i = 0; i < 6; i++) cup(k, -0.24 + i * 0.095, 0.41, -0.13);
        box(k, 'emit', 0xff8a3a, 0.24, 0.335, 0.167, 0.018, 0.018, 0.004, { e: 3 });
      });
      k.steamVent(0.34, 0.2, 0.12, 0.05, 0.8, 0.5);
    });
    k.at([X + 0.55, 1.05, Z], 0, () => {
      cyl(k, 'wood', PAL.warmTint, 0, 0, 0, 0.16, 0.025);
      k.pane(0, 0.025, 0, 0.26, 0.19, 0.26, { o: 0.1, col: false });
      cyl(k, 'canvas', 0xc98a4a, 0, 0.03, 0, 0.1, 0.075);
      cyl(k, 'canvas', PAL.cream, 0, 0.105, 0, 0.1, 0.015, { lod: 2 });
    });
    k.detail(2, () => {
      cup(k, X + 0.12, 1.05, Z + 0.1);
      cup(k, X + 0.98, 1.05, Z + 0.06, PAL.teal);
    });
    box(k, 'wood', PAL.woodDark, X, DECK, -1.36, 2.3, 1.95, 0.05, { turn: true });
    k.solid(X, 0, -1.36, 2.3, 1.95, 0.12, { s: 'wood', f: F.NOWALLRUN });
    for (const y of [1.15, 1.55]) {
      box(k, 'wood', PAL.warmTint, X + 0.4, y, -1.24, 1.4, 0.03, 0.2);
      jars(k, X + 0.4, y + 0.03, -1.24, 11, 1.25);
    }
    box(k, 'rubber', PAL.dark, X - 0.72, 1.3, -1.32, 0.62, 0.66, 0.03);
    k.detail(2, () => {
      for (let i = 0; i < 7; i++) {
        box(k, 'stucco', PAL.white, X - 0.78 + jitter(k, 0.02), 1.86 - i * 0.075, -1.302, 0.3 + (i % 3) * 0.05, i ? 0.018 : 0.04, 0.002);
        if (i) box(k, 'stucco', PAL.white, X - 0.5, 1.86 - i * 0.075, -1.302, 0.07, 0.018, 0.002);
      }
    });
    for (const q of [-0.8, 0, 0.8]) stool(k, X + q, Z + 0.72, { h: 0.72, c });
    bistroTable(k, 1.35, 0.35, { glow: 0 });
    foldingChair(k, 1.35, -0.42, { c: PAL.cream });
    foldingChair(k, 1.42, 1.08, { yaw: Math.PI - 0.2, c: PAL.cream });
    pendant(k, X - 0.55, 2.56, Z + 0.12, { drop: 0.55, i: 0, shade: PAL.green });
    pendant(k, X + 0.35, 2.56, Z + 0.12, { drop: 0.55, i: 0.85, r: 7, shade: PAL.green });
    stringLights(k, [-2.05, 2.32, 1.42], [2.05, 2.32, 1.42], 0.16, { every: 0.4, i: 0 });
    pot(k, 1.85, -1.1, { kind: 'rubber', s: 1.35 });
    pot(k, 1.95, -0.62, { kind: 'fern', s: 1.1 });
    if (open) {
      sign(k, 'nOpen', 1.2, 1.98, -1.3, 0.62, { e: 1.1, pw: 1 });
      rod(k, 'rubber', PAL.none, [1.2, 2.18, -1.31], [1.2, 2.5, -1.31], 0.006);
      k.light(1.2, 1.95, -0.95, SIGNS.nOpen.glow[0], 0.22, 4.5, { pw: 1, shadow: false });
    }
  });
}

/** Row of hand tools on a board, along local X. */
function toolBoard(k, x, y, z, w) {
  box(k, 'ply', PAL.none, x, y, z, w, 0.82, 0.02);
  k.detail(2, () =>
    spread(8, w - 0.3, (q, i) => {
      const t = y + 0.72 - (i % 3) * 0.06,
        X = x + q,
        l = 0.22 + (i % 4) * 0.06,
        grip = [PAL.warmTint, 0xa8402f, 0xd0a030, PAL.none][i % 4];
      if (i % 4 === 3) {
        box(k, 'galv', PAL.none, X, t - 0.4, z + 0.02, 0.1, 0.36, 0.004, { roll: 0.05 });
        box(k, 'wood', PAL.warmTint, X, t - 0.05, z + 0.025, 0.12, 0.1, 0.02);
      } else {
        rod(k, i % 2 ? 'paint' : 'wood', grip, [X, t - l, z + 0.03], [X, t, z + 0.03], 0.011);
        box(k, 'galv', PAL.sootTint, X, t - 0.02, z + 0.02, 0.04 + (i % 3) * 0.035, 0.045, 0.022);
      }
    }),
  );
}

/** Somebody's workshop under tin, 4 x 3 m: a bench at the back (0.88 m), a delivery drone in pieces, cold tube light over warm rust. */
export function workshop(k, x, z, { yaw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    canopy(k, 0, 0, { w: 4, d: 3, kind: 'tin', lamps: 0 });
    for (let i = 0; i < 5; i++)
      box(k, 'corrugated', i % 2 ? 0xb8a08c : PAL.none, (i - 2) * 0.8, 0.05, -1.45 + (i % 2) * 0.015, 0.84, 2.45, 0.012, { grime: 0.9 });
    k.solid(0, 0, -1.45, 4, 2.5, 0.08, { s: 'metal' });
    box(k, 'wood', PAL.none, -0.4, 0.82, -1.05, 2.7, 0.06, 0.68);
    for (const q of [-1.65, 0.85]) for (const j of [-1.32, -0.78]) box(k, 'wood', PAL.darkTint, q, 0, j, 0.09, 0.82, 0.09, { turn: true });
    box(k, 'wood', PAL.darkTint, -0.4, 0.26, -1.05, 2.5, 0.04, 0.6, { lod: 1 });
    k.solid(-0.4, 0, -1.05, 2.7, 0.88, 0.68, { s: 'wood' });
    toolBoard(k, -0.4, 1.12, -1.41, 2.5);
    k.at([-0.55, 0.88, -1.0], 0.5, () => {
      // the patient: a delivery drone with its lid off
      box(k, 'stucco', PAL.white, 0, 0.05, 0, 0.36, 0.09, 0.26);
      box(k, 'paint', PAL.dark, 0, 0.14, 0, 0.26, 0.012, 0.17, { lod: 2 });
      for (const [i, j] of CORNERS) {
        bar(k, 'paint', PAL.dark, [i * 0.14, 0.1, j * 0.1], [i * 0.34, 0.12, j * 0.27], 0.028, 0.018);
        cyl(k, 'paint', PAL.dark, i * 0.34, 0.1, j * 0.27, 0.026, 0.05);
        if (i + j) box(k, 'paint', PAL.black, i * 0.34, 0.155, j * 0.27, 0.3, 0.004, 0.026, { yaw: i + j * 2 });
      }
      ball(k, 'emit', 0xff5030, 0.12, 0.158, 0.05, 0.008, { e: 3, an: ANIM.blink });
      wire(
        k,
        'rubber',
        PAL.oxblood,
        [
          [0.05, 0.15, 0.02],
          [0.18, 0.2, 0.22],
          [0.42, 0.012, 0.28],
        ],
        0.005,
        { lod: 2 },
      );
    });
    box(k, 'rust', PAL.sootTint, 0.6, 0.88, -0.85, 0.12, 0.13, 0.2);
    box(k, 'galv', PAL.sootTint, 0.6, 0.98, -0.72, 0.16, 0.06, 0.04, { lod: 1 });
    rod(k, 'galv', PAL.none, [0.5, 0.93, -0.68], [0.7, 0.93, -0.68], 0.008, { lod: 2 });
    box(k, 'paint', 0xa8402f, -1.4, 0.88, -0.98, 0.46, 0.2, 0.22);
    rod(k, 'galv', PAL.none, [-1.52, 1.12, -0.98], [-1.28, 1.12, -0.98], 0.01, { lod: 2 });
    k.detail(2, () => {
      for (let i = 0; i < 8; i++)
        box(k, 'paint', pick(k, [0x3f6f9e, 0xc79a34, 0xa8402f]), -1.45 + (i % 4) * 0.17, 0.3 + (i >> 2) * 0.12, -0.86, 0.15, 0.11, 0.22);
    });
    k.at([1.45, 0, 0.35], -0.4, () => {
      for (const q of [-0.6, 0.6]) {
        box(k, 'wood', PAL.none, 0, 0.62, q, 0.8, 0.08, 0.09);
        for (const s of [-1, 1])
          for (const j of [-1, 1]) bar(k, 'wood', PAL.darkTint, [s * 0.36, 0, q + j * 0.2], [s * 0.28, 0.64, q], 0.05, 0.035, { lod: 1 });
      }
      for (const q of [-0.17, 0.06]) box(k, 'wood', PAL.warmTint, q, 0.7, 0.1, 0.2, 0.04, 2.1, { turn: true });
      k.solid(0, 0, 0, 0.8, 0.74, 1.5, { s: 'wood' });
    });
    k.cyl(-1.65, 0, 0.55, 0.29, 0.88, { m: 'paint', c: 0x3f6f7e, grime: 1 });
    for (const y of [0.3, 0.58]) cyl(k, 'paint', 0x3f6f7e, -1.65, y, 0.55, 0.3, 0.03, { lod: 1 });
    ring(k, 'rubber', PAL.none, 1.75, 1.65, -1.38, 0.3, { t: 0.05 });
    ring(k, 'galv', PAL.none, 1.75, 1.65, -1.38, 0.268, { t: 0.02, lod: 1 });
    stool(k, -0.3, -0.25, { h: 0.6, c: PAL.dark });
    tubeLight(k, -0.4, 2.5, -0.7, { i: 0.85 });
    pendant(k, 1.35, 2.52, 0.2, { drop: 0.35, i: 0.45, r: 6 });
  });
}

/** Shelves of books along local X, 1.7 m high, with a plastic sheet that can be let down. */
function bookcase(k, x, z, { yaw = 0, w = 1.3, h = 1.7 } = {}) {
  k.at([x, 0, z], yaw, () => {
    for (const s of [-1, 1]) box(k, 'wood', PAL.woodDark, s * (w / 2 - 0.015), 0, 0, 0.03, h, 0.27, { turn: true });
    box(k, 'wood', PAL.darkTint, 0, 0, -0.125, w - 0.03, h, 0.02);
    k.solid(0, 0, 0, w, h, 0.28, { s: 'wood', f: F.NOWALLRUN });
    for (let j = 0; j < 5; j++) {
      const y = 0.06 + (j * (h - 0.1)) / 4;
      box(k, 'wood', PAL.woodDark, 0, y, 0, w - 0.05, 0.026, 0.26);
      if (j === 4) break;
      k.detail(2, () => {
        for (let q = -w / 2 + 0.06; q < w / 2 - 0.08;) {
          const t = 0.024 + k.rand() * 0.034,
            H = 0.2 + k.rand() * 0.11,
            lean = k.rand() < 0.1 ? 0.16 : 0;
          if (k.rand() < 0.93) box(k, 'canvas', pick(k, FADED), q + t / 2, y + 0.026, -0.01, t - 0.003, H, 0.17 + k.rand() * 0.03, { roll: lean });
          q += t + lean * 0.24;
        }
      });
    }
  });
}

/** Lamp with a linen shade on a turned stand, 1.5 m. */
function readingLamp(k, x, z, { y = DECK, c = PAL.lampWarm, i = 0.65 } = {}) {
  cyl(k, 'wood', PAL.woodDark, x, y, z, 0.13, 0.03);
  rod(k, 'wood', PAL.woodDark, [x, y, z], [x, y + 1.32, z], 0.014);
  cyl(k, 'emit', c, x, y + 1.25, z, 0.17, 0.23, { e: 0.55 });
  for (const [q, r] of [
    [1.245, 0.174],
    [1.475, 0.174],
  ])
    cyl(k, 'canvas', PAL.sand, x, y + q, z, r, 0.012, { lod: 1 });
  k.light(x, y + 1.18, z, c, i, 6.5, { halo: 0.9 });
}

/** The quietest corner of the roof, 3.4 x 2.7 m: armchair, rug, radio, kettle, more books than anyone needs, under a sail that is a soft landing. */
export function readingNook(k, x, z, { yaw = 0, sleeper = true } = {}) {
  k.at([x, 0, z], yaw, () => {
    canopy(k, 0, 0, { w: 3.4, d: 2.7, kind: 'canvas', lamps: 0 });
    rug(k, 0.1, 0.15, { w: 2.1, d: 1.4 });
    bookcase(k, 0.75, -1.05);
    bookcase(k, -0.62, -1.05, { w: 1.2, h: 1.36 });
    k.at([0, DECK, 0], 0, () => armchair(k, -0.45, 0.05, { yaw: 0.45, blanket: 0x6b8793 }));
    k.box(0.4, 0, 0.0, 0.46, 0.46, 0.46, { m: 'wood', c: PAL.none });
    radio(k, 0.42, 0.46, -0.1, { yaw: 0.2 });
    cup(k, 0.3, 0.46, 0.12, PAL.teal);
    kettle(k, 1.05, DECK, 0.45);
    books(k, -1.2, DECK, 0.35, { n: 8, yaw: 0.4 });
    books(k, 1.3, DECK, -0.35, { n: 5 });
    books(k, -0.6, 1.4, -1.03, { n: 4, yaw: 1.3 });
    readingLamp(k, -1.1, -0.5);
    pot(k, 1.4, 0.95, { kind: 'fern', s: 1.2 });
    pot(k, -1.45, 0.95, { kind: 'rubber', s: 1.3 });
    windChime(k, 1.35, 2.3, 1.2);
    if (sleeper) cat(k, 0.75, 0.7, { y: 0.052, pose: 'sleep', c: 0x8f867c, tabby: 0x57504a, yaw: 0.6 });
  });
}

// ---- places: small scenes of about 4 x 4 m ------------------------------------------------------------------------------------------------

/** Salvaged panelled door standing on end, 2.05 m. */
function doorLeaf(k, x, z, c, { yaw = 0, number = false } = {}) {
  k.at([x, 0, z], yaw, () => {
    box(k, 'paint', c, 0, 0.02, 0, 0.82, 2.03, 0.042, { grime: 0.9 });
    for (const [y, h] of [
      [0.2, 0.66],
      [1.08, 0.8],
    ])
      for (const s of [-1, 1]) {
        box(k, 'paint', PAL.sootTint, s * 0.18, y, 0.0215, 0.27, h, 0.003, { lod: 1 });
        box(k, 'paint', c, s * 0.18, y + 0.02, 0.026, 0.225, h - 0.045, 0.012, { grime: 0.9 });
      }
    ball(k, 'galv', BRASS, 0.34, 0.98, 0.055, 0.028);
    box(k, 'galv', BRASS, 0.34, 0.9, 0.024, 0.05, 0.16, 0.006, { lod: 2 });
    if (number) box(k, 'galv', BRASS, 0, 1.92, 0.024, 0.11, 0.07, 0.006, { lod: 2 });
  });
}

/** Brass telescope on a tripod, pointing along local +Z and up. */
function telescope(k, x, z, { yaw = 0, y = 0 } = {}) {
  small(k, 1, [x, y, z], yaw, () => {
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU) / 3 + 0.5;
      bar(k, 'wood', PAL.warmTint, [sin(a) * 0.4, 0, cos(a) * 0.4], [0, 1.18, 0], 0.028, 0.02);
    }
    ball(k, 'galv', BRASS, 0, 1.22, 0, 0.045);
    const d = [0, 0.36, 1];
    rod(k, 'galv', BRASS, [0, 1.11, -0.42], [0, 1.36, 0.28], 0.032);
    rod(k, 'galv', BRASS, [0, 1.34, 0.22], [0, 1.545, 0.8], 0.043);
    rod(k, 'galv', PAL.sootTint, [0, 1.535, 0.77], [0, 1.555, 0.83], 0.05);
    spike(k, 'rubber', PAL.none, [0, 1.13, -0.38], vmul(d, -1), 0.1, 0.034, { lod: 1 });
  });
}

/**
 * Where the game begins: aunt Wren's corner, 4 x 3.4 m, a wall of salvaged doors under a tin roof, open to the view at +Z. Everything she needed is here
 * and she is not. The player wakes standing at (0, 0) facing +Z: nothing solid lies between there and the open front, 2 m ahead.
 * The letter hangs on the middle door (`note`: a story id), her glove was on the hook beside it, the perch belongs to her mechanical swift.
 */
export function wrensPerch(k, x, z, { yaw = 0, note = null } = {}) {
  k.at([x, 0, z], yaw, () => {
    canopy(k, 0, 0, { w: 4.2, d: 3.4, h: 2.4, kind: 'tin', lamps: 0, grab: false });
    [0x52706c, 0x835c50, 0xc4baa0, 0x586a7e, 0x7d8572].forEach((c, i) => doorLeaf(k, (i - 2) * 0.84, -1.5 + (i % 2) * 0.03, c, { number: i === 1 }));
    k.solid(0, 0, -1.5, 4.2, 2.05, 0.1, { s: 'wood' });
    bar(k, 'wood', PAL.woodDark, [-2.05, 2.13, -1.5], [2.05, 2.13, -1.5], 0.05, 0.12);
    // left: the chair, the kettle, the wireless, the books
    rug(k, -0.95, -0.1, { yaw: 0.18, w: 1.9, d: 1.35 });
    k.at([0, DECK, 0], 0, () => armchair(k, -1.25, -0.55, { yaw: 0.62, blanket: 0x6b8793 }));
    k.box(-0.42, 0, -1.02, 0.5, 0.48, 0.42, { m: 'wood', c: PAL.none });
    kettle(k, -0.5, 0.48, -1.0, { yaw: -0.5 });
    cup(k, -0.28, 0.48, -0.88, PAL.teal);
    radio(k, -1.72, 0.98, -1.33, { yaw: 0.25 });
    box(k, 'wood', PAL.woodDark, -1.72, 0.95, -1.33, 0.56, 0.03, 0.22);
    books(k, -1.82, DECK, 0.42, { n: 9, yaw: 0.3, cover: true });
    books(k, -1.5, DECK, 0.62, { n: 5, yaw: 1.1 });
    // right: the perch, the boots, the map, things that grow
    k.at([1.18, DECK, -0.62], 0.3, () => {
      cyl(k, 'galv', BRASS, 0, 0, 0, 0.16, 0.025);
      rod(k, 'galv', BRASS, [0, 0, 0], [0, 1.24, 0], 0.011);
      rod(k, 'wood', PAL.woodDark, [-0.2, 1.25, 0], [0.2, 1.25, 0], 0.014);
      cyl(k, 'galv', BRASS, 0.17, 1.262, 0, 0.032, 0.028);
      ring(k, 'galv', BRASS, 0, 1.42, 0, 0.15, { t: 0.02 });
    });
    k.at([0.55, 0.02, -1.12], 0.2, () => {
      for (const s of [-1, 1]) {
        cyl(k, 'paint', 0xb99b45, s * 0.085, DECK, 0, 0.054, 0.3);
        cyl(k, 'rubber', PAL.none, s * 0.085, DECK + 0.301, 0, 0.046, 0.002);
        ball(k, 'paint', 0xb99b45, s * 0.09, DECK + 0.035, 0.07, 0.05, { ry: 0.042, rz: 0.11 });
      }
    });
    k.at([0.84, 1.18, -1.4], 0, () => {
      box(k, 'stucco', PAL.sand, 0, 0, 0, 0.6, 0.46, 0.004);
      k.detail(2, () => {
        for (let i = 0; i < 6; i++)
          box(k, 'stucco', [0xa8b8b4, 0xb9a98a][i % 2], ((i % 3) - 1) * 0.18, 0.04 + (i >> 1) * 0.12, 0.003, 0.13, 0.09, 0.002);
        const p = [
          [-0.2, 0.3],
          [-0.12, 0.12],
          [0.05, 0.36],
          [0.2, 0.28],
          [0.16, 0.1],
        ];
        p.forEach(([a, b], i) => {
          ball(k, 'paint', PAL.vermilion, a, b, 0.01, 0.009);
          const [c, d] = p[(i + 1) % 5];
          rod(k, 'canvas', PAL.vermilion, [a, b, 0.008], [c, d, 0.008], 0.0015);
        });
      });
    }); // five pins, one thread
    umbrella(k, 1.86, -1.3, { kind: 'closed', c: PAL.navy });
    pots(k, 1.62, 0.35, { yaw: -HALF, n: 5, w: 1.3 });
    telescope(k, 1.15, 0.75, { yaw: 0.35, y: DECK });
    windChime(k, -1.7, 2.32, 1.45);
    // the letter, the hook, and three small lights
    if (!note) k.at([0.02, 1.52, -1.44], [0, 0, -0.03, 1], () => paper(k, 0.19)); // as a note, render/effects.js draws the letter
    ball(k, 'paint', PAL.vermilion, 0.02, 1.64, -1.43, 0.011, { lod: 2 });
    wire(
      k,
      'copper',
      PAL.none,
      [
        [0.3, 1.62, -1.45],
        [0.3, 1.57, -1.38],
        [0.3, 1.61, -1.35],
      ],
      0.007,
    );
    bar(k, 'paint', PAL.black, [0, 2.1, -1.46], [0, 2.16, -1.16], 0.018);
    cone(k, 'paint', PAL.black, 0, 2.03, -1.14, 0.08, 0.1);
    ball(k, 'emit', PAL.lampWarm, 0, 2.03, -1.14, 0.026, { e: 11 });
    k.light(0, 1.98, -1.14, PAL.lampWarm, 0.3, 3.8, { dir: [0.25, -1, -0.5], cone: 150, halo: 0.45 });
    pendant(k, -0.75, 2.62, -0.3, { drop: 0.55, i: 0.75, r: 7, shade: PAL.green });
    jarLamp(k, 1.55, 0.98, -1.28, { i: 0 });
    box(k, 'wood', PAL.woodDark, 1.55, 0.95, -1.33, 0.3, 0.03, 0.2);
    stringLights(k, [-2.15, 2.36, 1.72], [2.15, 2.36, 1.72], 0.2, { every: 0.55, i: 0 });
    if (note) k.note(note, 0.02, 1.52, -1.36);
  });
}

/** Tea for whoever comes by, 3.2 x 3.2 m: a low table on a straw platform (0.18 m), four cushions, one paper lantern, bamboo for company. Run right across it. */
export function teaCorner(k, x, z, { yaw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    canopy(k, 0, 0, { w: 3.1, d: 3.1, h: 2.5, kind: 'canvas', c: 0xb9ab8c, lamps: 0, floor: null });
    k.box(0, 0, 0, 2.5, 0.16, 2.5, { m: 'wood', c: PAL.woodDark });
    for (const [i, j] of CORNERS) box(k, 'canvas', 0xa8a284, i * 0.62, 0.16, j * 0.62, 1.2, 0.022, 1.2, { grime: 0.3 });
    for (const s of [-1, 1]) box(k, 'canvas', 0x3f5a4c, 0, 0.163, s * 0.02, 2.44, 0.021, 0.035, { lod: 2 });
    k.cyl(0, 0.46, 0, 0.46, 0.04, { m: 'wood', c: PAL.warmTint, f: POST });
    for (const [i, j] of CORNERS) rod(k, 'wood', PAL.woodDark, [i * 0.27, 0.18, j * 0.27], [i * 0.24, 0.47, j * 0.24], 0.022);
    for (let i = 0; i < 4; i++) {
      const a = i * HALF + 0.35;
      ball(k, 'canvas', [OX, 0x5f7f8c, 0xa98a56, 0x6b7f5e][i], sin(a) * 0.86, 0.235, cos(a) * 0.86, 0.25, { ry: 0.065 });
    }
    k.at([0, 0.5, 0], 0.7, () => {
      ball(k, 'stucco', 0x4a5a50, 0.05, 0.065, 0, 0.085, { ry: 0.065 });
      spike(k, 'stucco', 0x4a5a50, [0.12, 0.06, 0], [1, 0.7, 0], 0.1, 0.018);
      cyl(k, 'stucco', 0x4a5a50, 0.05, 0.125, 0, 0.032, 0.014);
      ring(k, 'wood', PAL.woodDark, 0.05, 0.13, 0, 0.07, { t: 0.02, lod: 1 });
      k.detail(2, () => {
        for (let i = 0; i < 4; i++) {
          const a = i * HALF + 1;
          cyl(k, 'stucco', 0xc9d2c4, sin(a) * 0.24, 0, cos(a) * 0.24, 0.032, 0.045);
          cyl(k, 'paint', 0x8a9a4c, sin(a) * 0.24, 0.045, cos(a) * 0.24, 0.027, 0.002);
        }
      });
      k.steamVent(0.15, 0.13, 0, 0.03, 0.6, 0.25);
    });
    for (const s of [-1, 1])
      k.at([s * 1.42, 0, -1.25], 0, () => {
        box(k, 'stucco', 0x5b5f58, 0, 0, 0, 0.42, 0.42, 0.42);
        k.detail(1, () => {
          for (let i = 0; i < 7; i++) {
            const a = i * 2.4,
              r = 0.05 + (i % 3) * 0.04,
              h = 1.7 + (i % 4) * 0.28,
              l = [cos(a) * 0.09, sin(a) * 0.09];
            rod(k, 'paint', i % 2 ? 0x8a9450 : 0x6f8a4c, [cos(a) * r, 0.42, sin(a) * r], [cos(a) * r + l[0], h, sin(a) * r + l[1]], 0.013);
            for (const u of [0.62, 0.8, 1])
              bush(k, i % 2 ? 0x7f9a4e : PAL.leaf, cos(a) * r + l[0] * u, h * u + 0.06, sin(a) * r + l[1] * u, 0.17, { ry: 0.12 });
          }
        });
      });
    paperLantern(k, 0, 2.52, 0, { r: 0.2, tall: 0.95, c: 0xffbe78, i: 0.42 });
    jarLamp(k, 1.02, 0.18, 1.05, { i: 0 });
    jarLamp(k, -1.05, 0.18, 1.02, { i: 0 });
    k.at([-1.0, 0, 1.75], 0.3, () => {
      for (const s of [-1, 1]) {
        ball(k, 'wood', PAL.warmTint, s * 0.07, 0.03, 0, 0.045, { ry: 0.02, rz: 0.12 });
      }
    });
  });
}

/** Patience, 3 x 2.4 m: two rods over the edge, a folding chair, a bucket with a tail in it, and a gull who has seen the bucket. +Z is the water: a parapet or an edge at z = 1.5. */
export function fishermansCorner(k, x, z, { yaw = 0, wall = 0.9 } = {}) {
  k.at([x, 0, z], yaw, () => {
    umbrella(k, -0.35, -0.55, { kind: 'market', c: 0x5f7f6c, r: 1.35 });
    foldingChair(k, -0.1, 0.15, { yaw: -0.15, c: PAL.green });
    ball(k, 'canvas', PAL.oxblood, -0.1, 0.49, 0.13, 0.19, { ry: 0.045, rz: 0.17 });
    for (const q of [-0.75, 0.62]) {
      bar(k, 'rust', PAL.none, [q, 0, 1.0], [q, 0.75, 1.12], 0.035);
      const a = [q, 0.5, 0.72],
        b = [q + 0.12, 2.35, 3.0];
      wire(k, 'paint', PAL.dark, [a, vlerp(a, b, 0.4), vadd(vlerp(a, b, 0.75), [0, 0.02, 0]), vadd(b, [0, -0.16, 0.05])], 0.011);
      rod(k, 'wood', PAL.sand, a, vlerp(a, b, 0.13), 0.018);
      cyl(k, 'galv', PAL.none, q, 0.72, 1.0, 0.045, 0.035, { lod: 1 });
      rod(k, 'galv', PAL.none, vadd(b, [0, -0.16, 0.05]), vadd(b, [0.02, -9, 0.3]), 0.002, { lod: 1 });
    }
    k.at([0.62, 0, 0.1], 0, () => {
      cyl(k, 'galv', PAL.none, 0, 0, 0, 0.15, 0.27);
      cyl(k, 'water', 0x1d3440, 0, 0.262, 0, 0.135, 0.012);
      ring(k, 'galv', PAL.none, 0, 0.27, 0, 0.142, { pitch: HALF, t: 0.05 });
      ball(k, 'galv', PAL.coolTint, 0.03, 0.3, 0, 0.035, { ry: 0.12, rz: 0.018, q: qAxis(0, 0, 1, -0.5) });
      spike(k, 'galv', PAL.coolTint, [0.14, 0.47, 0], [-0.55, -1, 0], 0.09, 0.05);
    });
    k.at([-0.95, 0, 0.15], 0.35, () => {
      box(k, 'paint', 0x4f6f5a, 0, 0, 0, 0.44, 0.17, 0.24);
      box(k, 'paint', 0x4f6f5a, 0, 0.17, -0.12, 0.44, 0.02, 0.24, { pitch: -1.15 });
      k.detail(2, () => {
        for (let i = 0; i < 6; i++)
          box(
            k,
            'paint',
            pick(k, [PAL.vermilion, PAL.yellow, PAL.white, PAL.teal]),
            ((i % 3) - 1) * 0.13,
            0.172,
            (i >> 1) * 0.06 - 0.06,
            0.05,
            0.014,
            0.03,
          );
      });
    });
    k.at([1.25, 0, -0.35], -0.5, () => {
      for (const s of [-1, 1]) bar(k, 'wood', PAL.none, [s * 0.6, 0, 0], [s * 0.6, 1.5, 0], 0.05);
      bar(k, 'wood', PAL.none, [-0.66, 1.45, 0], [0.66, 1.45, 0], 0.045);
      k.detail(1, () => {
        for (let i = -5; i <= 5; i++) bar(k, 'canvas', 0x7f9a8c, [i * 0.11, 1.44, 0.02], [i * 0.085, 0.3 + Math.abs(i) * 0.05, 0.06], 0.006);
        for (let j = 0; j < 8; j++)
          k.cable([-0.58, 1.36 - j * 0.14, 0.03], [0.58, 1.36 - j * 0.14, 0.03], 0.07 + j * 0.012, { t: 0.006, m: 'canvas', c: 0x7f9a8c, n: 4 });
      });
      for (const q of [-0.4, 0, 0.42]) ball(k, 'paint', 0xc86a30, q, 0.42, 0.08, 0.06);
    });
    stormLamp(k, 0.1, wall, 1.5, { i: 0.4 });
    gull(k, 0.95, 1.45, { y: wall, yaw: Math.PI + 0.45 });
    cyl(k, 'paint', PAL.teal, -0.42, 0, 0.32, 0.04, 0.22);
    cyl(k, 'galv', PAL.none, -0.42, 0.22, 0.32, 0.036, 0.05);
    if (wall) pendant(k, -0.35, 2.42, -0.3, { drop: 0.2, i: 0.3, r: 5 });
  });
}

/** Somebody paints the sunrise nobody has seen for eleven years, 3 x 2.6 m: easel, tins, splashed sheet, a neutral lamp, two more tries leaning at the back. */
export function painterCorner(k, x, z, { yaw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    canopy(k, 0, 0, { w: 3, d: 2.6, kind: 'canvas', c: 0xcfc4a8, lamps: 0, floor: null });
    box(k, 'canvas', 0x9a958a, 0, SKIN, 0.1, 2.3, 0.008, 1.9, { grime: 0.2 });
    k.detail(2, () => {
      for (let i = 0; i < 26; i++) {
        const a = k.rand() * TAU,
          q = 0.2 + k.rand() * 0.75;
        cyl(
          k,
          'paint',
          pick(k, [0xd9762a, 0xe0b050, 0x4a6f9a, 0xc25a4a, 0xe8d8b8]),
          cos(a) * q,
          0.029,
          0.1 + sin(a) * q * 0.85,
          0.008 + k.rand() ** 2 * 0.035,
          0.002,
        );
      }
    });
    const picture = (w, h, night) => {
      // a band of cloud, the sun just clear of it, one dark spire
      box(k, 'canvas', PAL.cream, 0, 0, -0.012, w + 0.02, h + 0.02, 0.022);
      const bands = night
          ? [0x3a4a5e, 0x46586c, 0x5b6c7c, 0x6b7a84, 0x7f8a90, 0x98a0a0]
          : [0xb8c0cc, 0xdcb9a0, 0xe8a05a, 0xe9b56a, 0x9fb0b8, 0x5f86a8],
        b = h / bands.length;
      bands.forEach((c, i) => box(k, 'stucco', c, 0, i * b, 0, w, b, 0.004, { grime: 0.1 }));
      if (!night) cyl(k, 'stucco', 0xf6e2a8, w * 0.16, h * 0.43, 0.003, w * 0.075, 0.004, { pitch: HALF });
      box(k, 'stucco', 0x33383f, -w * 0.2, h * 0.02, 0.003, w * 0.06, h * 0.62, 0.003);
      box(k, 'stucco', 0x33383f, -w * 0.2, h * 0.6, 0.003, w * 0.022, h * 0.16, 0.003, { lod: 1 });
    };
    k.at([-0.25, 0, -0.2], 0.3, () => {
      for (const s of [-1, 1]) bar(k, 'wood', PAL.warmTint, [s * 0.42, 0, 0.16], [s * 0.1, 1.85, -0.12], 0.04, 0.028);
      bar(k, 'wood', PAL.warmTint, [0, 0, -0.62], [0, 1.7, -0.13], 0.04, 0.028);
      box(k, 'wood', PAL.warmTint, 0, 0.74, 0.07, 0.85, 0.035, 0.09);
      k.at([0, 0.775, 0.09], qAxis(1, 0, 0, -0.15), () => picture(0.86, 0.64, false));
    });
    for (const [q, r, n] of [
      [-0.95, 0.35, true],
      [-0.62, 0.22, false],
    ])
      k.at([q, 0.03, -1.08], [-0.1, 0, 0, 0.995], () => k.at([0, 0, 0], r * 0.4, () => picture(0.6, 0.78, n)));
    stool(k, 0.5, 0.45, { h: 0.62 });
    k.box(0.92, 0, -0.35, 0.56, 0.5, 0.42, { m: 'wood', c: PAL.none });
    k.detail(1, () => {
      for (let i = 0; i < 5; i++) {
        const c = [0xd9762a, 0xe0b050, 0x4a6f9a, 0xe8d8b8, 0xc25a4a][i],
          X = i < 3 ? 0.78 + i * 0.15 : 0.35 + i * 0.13,
          Y = i < 3 ? 0.5 : 0.03,
          Z = i < 3 ? -0.42 : 0.95;
        cyl(k, 'galv', PAL.none, X, Y, Z, 0.052, 0.11);
        cyl(k, 'paint', c, X, Y + 0.108, Z, 0.047, 0.004);
      }
    });
    k.detail(2, () => {
      cyl(k, 'galv', PAL.none, 1.08, 0.5, -0.24, 0.036, 0.09);
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26;
        rod(k, 'wood', [PAL.warmTint, PAL.oxblood, PAL.navy][i % 3], [1.08, 0.52, -0.24], [1.08 + cos(a) * 0.06, 0.78, -0.24 + sin(a) * 0.06], 0.004);
        ball(k, 'canvas', PAL.sand, 1.08 + cos(a) * 0.063, 0.795, -0.24 + sin(a) * 0.063, 0.009, { ry: 0.02 });
      }
    });
    bar(k, 'paint', PAL.black, [-1.38, 2.0, -0.6], [-0.75, 2.12, 0.35], 0.02);
    cone(k, 'galv', PAL.none, -0.72, 1.98, 0.38, 0.12, 0.13, { pitch: 0.5 });
    ball(k, 'emit', PAL.lampNeutral, -0.7, 1.99, 0.35, 0.04, { e: 12 });
    k.light(-0.68, 1.94, 0.34, PAL.lampNeutral, 0.45, 6.5, { dir: [0.35, -0.85, -0.55], cone: 140, halo: 0.6 });
    pot(k, 1.2, 0.85, { kind: 'flowers', bloom: 0xd8b04a });
  });
}

/** Wireless hut, 2.5 x 2.1 m and 2.35 m high: pull up onto its roof. Its shutter is propped open over a counter (1 m), the dials are lit, the mast (6.4 m) says that somebody answers. */
export function radioHut(k, x, z, { yaw = 0, c = 0x6f7f72 } = {}) {
  k.at([x, 0, z], yaw, () => {
    const w = 2.5,
      d = 2.1,
      h = 2.2,
      wall = (X, Y, Z, W, H, D) => k.box(X, Y, Z, W, H, D, { m: 'wood', c, grime: 0.9 });
    wall(0, 0.06, -d / 2, w, h - 0.06, 0.07);
    for (const s of [-1, 1]) wall((s * w) / 2, 0.06, 0, 0.07, h - 0.06, d);
    wall(0, 0.06, d / 2, w, 0.92, 0.07);
    wall(0, 1.95, d / 2, w, 0.25, 0.07);
    for (const s of [-1, 1]) wall(s * (w / 2 - 0.16), 0.98, d / 2, 0.32, 0.97, 0.07);
    box(k, 'wood', PAL.woodDark, 0, 0, 0, w, 0.06, d);
    k.box(0, h, 0, w + 0.4, 0.05, d + 0.45, { m: 'corrugated', c: PAL.none, pitch: 0.05, grime: 0.8 });
    box(k, 'wood', PAL.warmTint, 0, 0.98, d / 2 + 0.06, w - 0.5, 0.04, 0.34);
    box(k, 'wood', c, 0, 1.93, d / 2 + 0.42, w - 0.62, 0.035, 0.92, { pitch: -0.32 });
    for (const s of [-1, 1]) rod(k, 'galv', PAL.none, [s * 0.85, 1.02, d / 2 + 0.05], [s * 0.85, 2.08, d / 2 + 0.78], 0.008);
    beads(k, w + 0.3, h - 0.04, d / 2 + 0.21);
    k.at([0, 0, -d / 2 + 0.36], 0, () => {
      // the desk and the rack, seen through the hatch
      box(k, 'wood', PAL.woodDark, 0, 0.78, 0, w - 0.14, 0.04, 0.55);
      box(k, 'paint', 0x4c544e, -0.5, 0.82, -0.08, 0.9, 0.95, 0.32);
      box(k, 'paint', PAL.dark, 0.5, 0.82, -0.1, 0.78, 0.6, 0.28);
      k.detail(1, () => {
        for (let i = 0; i < 4; i++) {
          const X = -0.8 + (i % 2) * 0.32,
            Y = 1.48 - (i >> 1) * 0.3;
          cyl(k, 'emit', PAL.lampWarm, X, Y, 0.085, 0.085, 0.012, { pitch: HALF, e: 0.9 });
          ring(k, 'galv', PAL.none, X, Y + 0.006, 0.092, 0.09, { t: 0.04, lod: 2 });
          bar(k, 'rubber', PAL.none, [X, Y, 0.1], [X + 0.03 * (i - 1.4), Y + 0.065, 0.1], 0.006, 0.003, { lod: 2 });
        }
        box(k, 'emit', 0x8fe0a0, 0.5, 1.12, 0.045, 0.3, 0.2, 0.01, { e: 0.55 });
        box(k, 'emit', PAL.sodium, 0.5, 0.95, 0.045, 0.6, 0.05, 0.01, { e: 1.1 });
      });
      k.detail(2, () => {
        for (let i = 0; i < 9; i++)
          cyl(k, 'paint', PAL.bone, -0.18 + (i % 3) * 0.075, 0.95 + ((i / 3) | 0) * 0.1, 0.085, 0.016, 0.02, { pitch: HALF });
        for (let i = 0; i < 5; i++)
          ball(k, 'emit', i % 2 ? 0xff5030 : 0x70e090, -0.85 + i * 0.09, 1.68, 0.085, 0.008, { e: 2.5, an: i === 3 ? ANIM.blink : 0 });
        wire(
          k,
          'galv',
          PAL.sootTint,
          [
            [0.1, 0.82, 0.16],
            [0.12, 1.02, 0.14],
            [0.05, 1.12, 0.2],
          ],
          0.006,
        );
        ball(k, 'galv', PAL.sootTint, 0.05, 1.13, 0.21, 0.026);
        ring(k, 'rubber', PAL.none, 0.93, 0.86, 0.14, 0.07, { pitch: 1.2, t: 0.03 });
        cup(k, 0.75, 0.82, 0.18, PAL.oxblood);
      });
    });
    foldingChair(k, 0.35, -0.1, { yaw: Math.PI + 0.3 });
    pendant(k, 0.25, 2.18, -0.1, { drop: 0.22, i: 0.55, r: 5.5, shade: PAL.green });
    box(k, 'paint', PAL.dark, -0.95, 1.2, d / 2 + 0.045, 0.36, 0.2, 0.012, { lod: 1 });
    box(k, 'emit', 0xff4028, -0.95, 1.26, d / 2 + 0.054, 0.27, 0.075, 0.006, { e: 1.4 }); // on air
    k.at([-w / 2 - 0.22, 0, -0.55], 0, () => {
      rod(k, 'galv', PAL.none, [0, 0, 0], [0, 6.4, 0], 0.04);
      for (const [y, l] of [
        [5.9, 1.5],
        [5.35, 1.9],
      ]) {
        bar(k, 'galv', PAL.none, [-l / 2, y, 0], [l / 2, y, 0], 0.02);
        k.detail(1, () => {
          for (let i = 0; i < 6; i++)
            bar(k, 'galv', PAL.none, [(i / 5 - 0.5) * l, y, -0.42 + i * 0.05], [(i / 5 - 0.5) * l, y, 0.42 - i * 0.05], 0.011);
        });
      }
      ball(k, 'emit', 0xff2a1a, 0, 6.45, 0, 0.05, { e: 6, an: ANIM.blink });
      for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3 + 0.4;
        rod(k, 'galv', PAL.sootTint, [0, 4.6, 0], [cos(a) * 1.7, i === 0 ? h : 0, sin(a) * 1.7], 0.006, { lod: 1 });
      }
    });
    ball(k, 'paint', PAL.pale, 0.85, h + 0.62, -0.4, 0.5, { rz: 0.08, q: qAxis(1, 0, 0, -0.5) });
    rod(k, 'galv', PAL.none, [0.85, h, -0.45], [0.85, h + 0.55, -0.45], 0.03);
    pot(k, w / 2 + 0.3, 0.8, { kind: 'shrub', tin: true, s: 1.2 });
  });
}

/** The warmest square metre on the roof: a crate with a cushion on top of a vent, a scrap of tin above it, and a cat. 0.5 m high; go around. */
export function sleepingCat(k, x, z, { yaw = 0, c = 0x8f7a66, tabby = 0x54463c } = {}) {
  k.at([x, 0, z], yaw, () => {
    k.box(0, 0, 0, 0.9, 0.34, 0.72, { m: 'galv', c: PAL.none, grime: 0.9 });
    k.detail(1, () => {
      for (const y of [0.08, 0.16, 0.24]) box(k, 'galv', PAL.sootTint, 0, y, 0.362, 0.62, 0.03, 0.02, { pitch: 0.5 });
    });
    for (const s of [-1, 1]) {
      box(k, 'wood', PAL.warmTint, 0, 0.34, s * 0.245, 0.68, 0.15, 0.018);
      box(k, 'wood', PAL.none, s * 0.33, 0.34, 0, 0.018, 0.15, 0.48);
    }
    ball(k, 'canvas', 0x6b8793, 0, 0.385, 0, 0.31, { ry: 0.065, rz: 0.23 });
    cat(k, 0, 0.01, { y: 0.435, pose: 'sleep', c, tabby, yaw: -0.4 });
    for (const s of [-1, 1]) bar(k, 'wood', PAL.darkTint, [s * 0.42, 0.34, -0.3], [s * 0.42, 1.02, -0.3], 0.03);
    box(k, 'corrugated', 0xc79a80, 0, 1.0, -0.02, 1.05, 0.012, 0.92, { pitch: 0.16, grime: 0.9 });
    stormLamp(k, 0.3, 1.0, -0.02, { hung: true, i: 0.24, r: 4.5 });
    cyl(k, 'paint', PAL.white, -0.62, 0, 0.42, 0.075, 0.02);
    cyl(k, 'paint', PAL.cream, -0.62, 0.02, 0.42, 0.06, 0.003);
    k.steamVent(-0.2, 0.2, 0.4, 0.2, 1.1, 0.35);
  });
}

/** A game left standing, 2.6 x 2.6 m: stone table (0.76 m), two benches, a parasol with a lamp in it. White to move. */
export function chessTable(k, x, z, { yaw = 0 } = {}) {
  k.at([x, 0, z], yaw, () => {
    umbrella(k, 0, -0.75, { kind: 'market', c: 0xa8523f, r: 1.6 });
    k.cyl(0, 0, 0, 0.17, 0.68, { m: 'concrete', c: PAL.pale, f: POST });
    cyl(k, 'concrete', PAL.pale, 0, 0, 0, 0.32, 0.08);
    k.box(0, 0.68, 0, 0.84, 0.08, 0.84, { m: 'stone', c: PAL.pale });
    box(k, 'stone', PAL.cream, 0, 0.76, 0, 0.48, 0.004, 0.48);
    k.detail(2, () => {
      for (let i = 0; i < 32; i++) {
        const r = i >> 2,
          f = (i % 4) * 2 + (r % 2);
        box(k, 'paint', 0x4a3a34, (f - 3.5) * 0.06, 0.7625, (r - 3.5) * 0.06, 0.06, 0.003, 0.06);
      }
    });
    const man = (f, r, white, h) => {
      const X = (f - 3.5) * 0.06,
        Z = (r - 3.5) * 0.06,
        c = white ? 0xe4d8bc : 0x3a2c28;
      cyl(k, 'wood', c, X, 0.765, Z, 0.02, 0.012);
      cone(k, 'wood', c, X, 0.775, Z, 0.016, h);
      ball(k, 'wood', c, X, 0.775 + h * 0.82, Z, h > 0.07 ? 0.0135 : 0.0115);
    };
    k.detail(2, () => {
      for (const [f, r, w, h] of [
        [6, 7, 1, 0.1],
        [5, 7, 1, 0.075],
        [5, 6, 1, 0.05],
        [6, 6, 1, 0.05],
        [7, 5, 1, 0.05],
        [3, 5, 1, 0.09],
        [4, 4, 1, 0.05],
        [2, 4, 1, 0.075],
        [6, 0, 0, 0.1],
        [5, 0, 0, 0.07],
        [5, 1, 0, 0.05],
        [6, 1, 0, 0.05],
        [7, 2, 0, 0.05],
        [3, 1, 0, 0.09],
        [4, 3, 0, 0.05],
        [2, 2, 0, 0.075],
      ])
        man(f, r, w, h);
      for (let i = 0; i < 5; i++) cyl(k, 'wood', i % 2 ? 0xe4d8bc : 0x3a2c28, 0.33, 0.76, -0.2 + i * 0.05, 0.014, 0.045);
      cup(k, -0.33, 0.76, 0.24, PAL.teal);
      cup(k, 0.32, 0.76, 0.3);
    });
    for (const s of [-1, 1])
      k.at([0, 0, s * 0.92], s > 0 ? Math.PI : 0, () => {
        k.box(0, 0.4, 0, 1.0, 0.07, 0.34, { m: 'stone', c: PAL.pale, wet: 0.2 });
        for (const q of [-0.34, 0.34]) box(k, 'concrete', PAL.pale, q, 0, 0, 0.13, 0.4, 0.28);
      });
    ball(k, 'canvas', PAL.dark, 0.3, 0.52, -0.92, 0.12, { ry: 0.055 });
    cyl(k, 'canvas', PAL.dark, 0.3, 0.475, -0.92, 0.17, 0.012); // somebody left his hat
    pendant(k, 0, 2.42, -0.05, { drop: 0.36, i: 0.55, r: 6 });
  });
}
