// How people live on the outside of the skyscrapers, and how you get up there: a gallery all the way round every three storeys, a red ladder from each
// one to the next that wanders round the tower as it climbs, and balconies with somebody's chairs, washing and tomatoes on them.
//
// Everything here works on an "outline": { W, D, yaw, x, z, out } is what a tower measures at some height. `out` is how far fins and floor plates
// stick out of the glass, because feet have to pass outside of them. Faces: 0 south, 1 east, 2 north, 3 west, each seen from outside.
import { PAL, F } from './kit.js';
import { lerp, vsub, vlen, vnorm, vcross, qLook, qRot, qYaw } from '../core/m.js';
import * as life from './props-life.js';

const HALF = Math.PI / 2;
export const WALK = 1.15; // how deep a gallery is: room for one and a half people, and short enough to swing round its edge from below
const THICK = 0.26;
export const STEP = 9.6; // metres from one gallery to the next, well within what the glove can hold on for

const white = (o) => ({ m: 'stucco', c: 0xe2dfd8, grime: 0.35, ...o });
const steel = (o) => ({ m: 'galv', c: 0xe6ebee, grime: 0.15, ...o });
const red = (o) => ({ m: 'runner', c: PAL.vermilion, col: false, ...o });
const glow = (o) => ({ m: 'emit', c: PAL.lampSoft, e: 1.5, col: false, ...o });

/** Runs fn(length) in front of a face at height y: x runs along it, +z points away from it, z = 0 is the glass. */
function facing(k, o, y, f, fn) {
  k.at([o.x ?? 0, y, o.z ?? 0], (o.yaw ?? 0) + f * HALF, () => k.at([0, 0, (f & 1 ? o.W : o.D) / 2], 0, () => fn(f & 1 ? o.D : o.W)));
}
/** The point u metres along a face, z metres away from its glass, in the tower's own space. */
function pointOn(o, y, f, u, z) {
  const p = qRot(qYaw((o.yaw ?? 0) + f * HALF), [u, 0, (f & 1 ? o.W : o.D) / 2 + z]);
  return [p[0] + (o.x ?? 0), y, p[2] + (o.z ?? 0)];
}

/** One gallery: four slabs that meet at the corners, and a thin line of light under the edge. From far away these lines are what you see of it. */
function gallery(k, o, y, { pw = 0 } = {}) {
  const deep = o.out + WALK,
    inside = 0.5;
  for (let f = 0; f < 4; f++)
    facing(k, o, y, f, (L) => {
      const w = f & 1 ? L : L + 2 * deep; // the south and the north side own the corners
      k.box(0, -THICK, (deep - inside) / 2, w, THICK, deep + inside, white({ wet: 0.5, s: 'concrete' }));
      k.box(0, -THICK + 0.03, deep + 0.012, w + (f & 1 ? 0 : 0.04), 0.045, 0.02, glow({ e: 1.3, pw }));
      if (f & 1) return;
      k.detail(1, () => {
        for (const s of [-1, 1]) k.box(s * (w / 2 - 0.4), -THICK - 0.3, deep * 0.35, 0.16, 0.3, deep * 0.9, steel({ col: false }));
      });
    });
}

/** A ladder between two points, painted in the red that marks a good line. Climbing it costs no grip. */
export function ladder(k, a, b, side) {
  const y = vnorm(vsub(b, a)),
    L = vlen(vsub(b, a)),
    c = [0, 1, 2].map((i) => (a[i] + b[i]) / 2),
    q = qLook(vcross(side, y), y);
  k.solid(c[0], c[1] - L / 2, c[2], 0.72, L, 0.07, { q, f: F.CLIMB | F.NOWALLRUN, s: 'metal' });
  k.at(c, q, () => {
    for (const s of [-1, 1]) k.box(s * 0.27, -L / 2, 0, 0.055, L, 0.055, red());
    k.detail(1, () => {
      for (let i = 1, n = Math.round(L / 0.42); i < n; i++) k.box(0, (i / n - 0.5) * L, 0, 0.5, 0.032, 0.032, red());
    });
  });
}

// ---- what people put on them ------------------------------------------------------------------------------------------------

/** Small lives, each for a space of about 4.6 x 1.3 m: x along the wall, the railing at the far side of +z. */
const LIVES = [
  (k) => {
    life.bistroTable(k, 0.3, 0, { cups: 2 });
    life.foldingChair(k, -0.7, 0, { yaw: HALF });
    life.foldingChair(k, 1.3, 0.1, { yaw: -HALF, c: PAL.teal });
    life.pot(k, 2, 0.3, {});
  },
  (k) => {
    life.raisedBed(k, 0.6, 0.15, { crop: 'tomato' });
    life.waterButt(k, -1.6, 0, { can: true });
  },
  (k) => {
    life.washLine(k, [-2.1, 2.05, 0.1], [2.1, 2.05, 0.1], { fill: 0.8 });
    life.stool(k, 1.2, 0.2, {});
  },
  (k) => {
    life.bicycle(k, -0.6, 0, { yaw: HALF, c: 0xa8402f });
    life.pots(k, 1.6, 0.35, { n: 4, w: 1.2 });
  },
  (k) => {
    life.pots(k, -1, 0.3, { n: 7, w: 2 });
    life.trellis(k, 1.3, 0.2, { w: 1.6 });
    life.cat(k, 0.2, 0.2, { pose: 'sit', yaw: 0.4 });
  },
  (k) => {
    life.armchair(k, -0.8, 0, { yaw: 0.2, blanket: 0x5e7d96 });
    life.books(k, 0.25, 0, 0.1, { n: 7 });
    life.jarLamp(k, 0.5, 0, 0.4, {});
  },
  (k) => {
    life.foldingChair(k, 0, 0, { yaw: Math.PI });
    life.kettle(k, 0.9, 0, 0.2, {});
    life.radio(k, 1.5, 0, 0.2, {});
  },
  (k) => {
    life.beehives(k, 0, 0.2, { n: 2 });
    life.pot(k, 1.7, 0.2, { kind: 'shrub', s: 1.1 });
    life.pot(k, -1.7, 0.2, {});
  },
];

/** A balcony on the outer edge of a gallery: 1.5 m deeper, with a railing, a door behind it and somebody's things on it. */
function balcony(k, o, y, f, u, { pw = 0 } = {}) {
  const r = k.rand,
    w = 5,
    deep = 1.5,
    tint = r.pick([0x7d3b32, 0x3f6f70, 0xc7a24a, 0x55794a, 0x46566b, 0xd6c7a4]);
  facing(k, o, y, f, () =>
    k.at([u, 0, 0], 0, () => {
      const z0 = o.out + WALK,
        z1 = z0 + deep,
        at = (z, s) => ({ x: s * (w / 2 - 0.04), z });
      k.box(0, -THICK, z0 + deep / 2 - 0.02, w, THICK, deep + 0.04, white({ wet: 0.4 }));
      k.box(0, -THICK + 0.03, z1 + 0.012, w, 0.045, 0.02, glow({ e: 1.3, pw }));
      k.pane(0, 0, z1 - 0.05, w, 1.02, 0.035, { f: F.THIN | F.NOWALLRUN | F.NOGRAB, o: 0.12, c: 0xbfe3e6 });
      k.box(0, 1.02, z1 - 0.05, w, 0.045, 0.075, steel({ col: false }));
      for (const s of [-1, 1]) {
        const p = at(z0 + deep / 2, s);
        k.pane(p.x, 0, p.z, 0.035, 1.02, deep - 0.1, { f: F.THIN | F.NOWALLRUN | F.NOGRAB, o: 0.12 });
        k.box(p.x, 1.02, p.z, 0.075, 0.045, deep - 0.06, steel({ col: false }));
      }
      // a door, a window with somebody at home, and the lamp between them
      const d = r.chance(0.5) ? 1 : -1;
      k.box(d * 1.15, 0, 0.03, 1.02, 2.2, 0.07, { m: 'paint', c: tint, col: false, lod: 1 });
      k.box(d * 1.15, 2.2, 0.05, 1.2, 0.09, 0.14, white({ col: false, lod: 1 }));
      k.box(d * 1.5, 1.02, 0.09, 0.04, 0.16, 0.06, steel({ col: false, lod: 2 }));
      k.box(
        -d * 0.85,
        0.75,
        0.03,
        1.7,
        1.35,
        0.05,
        glow({ c: r.pick([PAL.lampSoft, PAL.lampWarm, PAL.lampNeutral]), e: r.range(0.35, 0.7), lod: 1, pw }),
      );
      for (const x of [-0.86, 0, 0.86]) k.box(-d * 0.85 + x, 0.72, 0.06, 0.05, 1.41, 0.05, white({ col: false, lod: 2 }));
      k.box(d * 0.3, 2.05, 0.1, 0.13, 0.2, 0.16, { m: 'emit', c: PAL.lampWarm, e: 5, pw, col: false, lod: 1 });
      if (r.chance(0.6)) k.light(d * 0.3, 2.0, 0.6, PAL.lampWarm, 0.9, 8.5, { pw, halo: 0.8 });
      k.detail(2, () => k.at([0, 0, z0 + deep * 0.48], 0, () => r.pick(LIVES)(k)));
      if (r.chance(0.4)) life.stringLights(k, [-w / 2, 2.35, z1 - 0.1], [w / 2, 2.35, z1 - 0.1], 0.35, { every: 0.55, lampEvery: 99, pw }); // hung from two poles
      if (r.chance(0.45))
        k.at([0, 0, 0], 0, () => {
          k.box(0, 2.5, z0 + 0.35, w - 0.3, 0.05, 2.5, { m: 'canvas', c: tint, pitch: 0.16, f: F.SOFT | F.NOWALLRUN, wet: 0.2 });
          for (const s of [-1, 1]) k.beam([s * (w / 2 - 0.3), 1, z1 - 0.06], [s * (w / 2 - 0.3), 2.35, z1 - 0.12], 0.04, 0.04, steel());
        }); // an awning, which also breaks falls
    }),
  );
}

/**
 * Warm air from the machines inside, blown out at the foot of the tower: a small deck on the edge of a gallery with a vent in it, and a column of rising air
 * that passes all the galleries above it. Steer out of it wherever you like. high: how far it carries.
 */
export function vent(k, o, y, f, u, high) {
  facing(k, o, y, f, () => {
    const z0 = o.out + WALK,
      r = 1.3,
      z = z0 + r + 0.75,
      w = 3.7,
      deep = 2 * r + 1.2;
    k.box(u, -THICK, z0 + deep / 2 - 0.02, w, THICK, deep + 0.04, white({ wet: 0.4 }));
    k.box(u, -THICK + 0.03, z0 + deep + 0.012, w, 0.045, 0.02, glow({ e: 1.8, pw: 0 }));
    for (const s of [-1, 1])
      k.beam([u + s * w * 0.4, -THICK, z0 + deep - 0.3], [u + s * w * 0.4, -3.2, 0.1], 0.14, 0.14, steel({ col: true, f: F.NOWALLRUN }));
    life.updraftVent(k, u, z, { r, h: high, v: 17, pw: 0 });
    k.box(u, 0.01, z0 - 0.5, 0.5, 0.006, 0.7, red({ lod: 1 }));
  });
}

// ---- the way up -------------------------------------------------------------------------------------------------------------

/**
 * Galleries at the heights `ys`, and ladders from each to the next. at(y) gives the outline there. first: the face of the first ladder; it moves on to
 * the next face with every gallery, so that you see the whole city on the way up. bare: heights that already have a floor of their own.
 * free: [[height, face], ...] where no balcony may hang, because something else starts there. column: { f, u } where warm air rises, see vent().
 */
export function galleries(k, { ys, at, first = 0, pw = 0, bare = [], free = [], column = null, lives = 0.62, turn = 1 }) {
  const r = k.rand;
  ys.forEach((y, i) => {
    const o = at(y),
      here = (first + turn * i + 400) % 4,
      below = (first + turn * (i - 1) + 400) % 4;
    if (!bare.includes(y)) gallery(k, o, y, { pw });
    if (i + 1 < ys.length) {
      const next = at(ys[i + 1]),
        half = (f, q) => (f & 1 ? q.D : q.W) / 2,
        u = (i % 2 ? 1 : -1) * Math.max(0, Math.min(half(here, o), half(here, next)) - 2.1),
        z = Math.max(o.out, next.out) + 0.12;
      const foot = (o.x ?? 0) === (next.x ?? 0) ? o : next; // where a tower grows narrower on one side only, the ladder already belongs to what goes on
      const a = pointOn(foot, y, here, u, z),
        b = pointOn(next, ys[i + 1] - THICK - 0.02, here, u, z),
        side = qRot(qYaw(((o.yaw ?? 0) + (next.yaw ?? 0)) / 2 + here * HALF), [1, 0, 0]);
      ladder(k, a, b, side);
    }
    if (bare.includes(y)) return;
    for (let f = 0; f < 4; f++) {
      // balconies hang where no ladder arrives and none leaves
      if (f === here || (i > 0 && f === below) || !r.chance(lives) || free.some(([h, side]) => Math.abs(h - y) < 1 && side === f) || column?.f === f)
        continue;
      const L = f & 1 ? o.D : o.W;
      if (L < 6.5) continue;
      const n = L > 15 && r.chance(0.4) ? 2 : 1;
      for (let j = 0; j < n; j++) balcony(k, o, y, f, n > 1 ? (j - 0.5) * L * 0.52 : r.range(-1, 1) * (L / 2 - 3), { pw });
    }
  });
}

/** Heights from y0 to y1 in even steps of about STEP metres, both ends included. */
export function steps(y0, y1) {
  const n = Math.max(1, Math.round((y1 - y0) / STEP));
  return Array.from({ length: n + 1 }, (_, i) => lerp(y0, y1, i / n));
}

/**
 * Round towers that stand close together, sorted by height: up the lowest one, over its roof to the wall of the next, and so on to the top of the last.
 * tubes: [{ x, z, top }], from: the height of the terrace they stand on. swing: turns the first ladder round its tube, away from whatever is in front of it.
 */
export function tubesUp(k, { R, from: ground, tubes, pw = 0, name, swing = 0 }) {
  const drum = (t, y) => {
    k.cyl(t.x, y - THICK, t.z, R + WALK, THICK, white({ wet: 0.5, s: 'concrete' }));
    k.cyl(t.x, y - THICK + 0.03, t.z, R + WALK + 0.012, 0.045, glow({ e: 1.3, pw }));
  };
  let y0 = ground,
    was = null;
  for (const t of tubes) {
    // the first ladder starts where you arrive from the tube before; the next ones stand on the side that no other tube is in front of
    const free = Math.atan2(t.x, t.z),
      from = was ? Math.atan2(was.x - t.x, was.z - t.z) : free + swing,
      ys = steps(y0, t.top);
    ys.forEach((y, i) => {
      if (i) drum(t, y);
      if (i + 1 === ys.length) return;
      const a = i ? free + (i % 2 ? 0.6 : -0.6) : from,
        n = [Math.sin(a), 0, Math.cos(a)],
        at = (h) => [t.x + n[0] * (R + 0.14), h, t.z + n[2] * (R + 0.14)];
      ladder(k, at(y), at(ys[i + 1] - THICK - 0.02), [n[2], 0, -n[0]]);
    });
    y0 = t.top;
    was = t;
  }
  crownSwitch(k, { W: 2 * R, D: 2 * R, x: was.x, z: was.z, out: 0 }, was.top, 1, name, 1.05);
}

/** The switch for the lamps in the crown of a tower: a brass lever on a post. Reaching it lights them, and the whole city can see that somebody was here. */
export function crownSwitch(k, o, y, f, name, high) {
  facing(k, o, y, f, (L) =>
    k.at([-L / 2 + 0.9, 0, o.out + WALK * 0.42], 0, () => {
      k.box(0, 0, 0, 0.16, high, 0.16, steel({ f: F.NOWALLRUN | F.THIN }));
      k.box(0, high, 0, 0.34, 0.3, 0.2, { m: 'paint', c: 0xb08a3c, grime: 0.2, f: F.NOWALLRUN | F.THIN });
      k.box(0.21, high + 0.12, 0, 0.05, 0.42, 0.05, { m: 'runner', c: PAL.vermilion, roll: -0.5, col: false });
      k.sphere(0, high + 0.36, 0, 0.06, { m: 'emit', c: 0xffb066, e: 9 });
      k.light(0, high + 0.6, 0.2, PAL.lampWarm, 0.8, 8, { halo: 0.9 });
      k.crown(name, 0, high + 0.1, 0);
    }),
  );
}
