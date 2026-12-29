// The close sounds of RAINLINE: shoes, cloth, water, rope and light. Wet, near, and quiet enough for a whole evening of play.
//
// A sound is a recipe (see Clip in music.js), baked in a few versions that differ the way two real footsteps differ. A Deck deals
// them so that the same one never comes twice in a row, and most events are two layers dealt separately: a shoe on concrete is one
// of six bodies with one of eight splashes. Everything with a pitch asks the music which chord is sounding and joins in.

import { clamp, lerp } from '../core/m.js';
import { rng } from '../core/rng.js';
import { Glide, Voices, node } from './dsp.js';
import { Clip, glass, harmonyOf, hz, smear } from './music.js';

const HERE = 68; // the pitch (A flat 4) at which everything tunable is baked
const HIGH = 87; // the same for what is small: E flat 6
const LOW = 51; // and for what hums: E flat 3, which every chord of the music has room for
const RATE = 32000; // samples a second: nothing here has anything to say above 15 kHz

// ---- recipes --------------------------------------------------------------------------------------------------------------
// make(c, r) paints one version on the clip c; r(a, b) is a random number between a and b. `level` is the loudest 50 ms in dBFS.

/** Heel, sole, toe: what every footstep shares. hard 0..1 moves it from roofing felt to concrete. */
const shoe = (c, r, hard, a = 1) =>
  c
    .tone({ f: r(128, 152), to: r(74, 88), glide: 0.035, a: 0.13 * a, attack: 0.003, decay: r(0.06, 0.085) })
    .burst({ low: r(170, 230), high: lerp(1000, 1900, hard) * r(0.85, 1.15), a: 0.2 * a, attack: 0.0015, decay: r(0.04, 0.055) })
    .burst({
      at: r(0.026, 0.044),
      low: r(320, 480),
      high: lerp(1500, 3400, hard) * r(0.85, 1.15),
      a: r(0.13, 0.19) * a,
      attack: 0.003,
      decay: r(0.035, 0.05),
    })
    .burst({ at: 0.008, low: 1500, high: 5600, a: lerp(0.03, 0.09, hard) * a, attack: 0.01, decay: 0.07, rough: 0.002 });

/** Modes of a plate, a plank, a pane: ratios to the lowest, each a little weaker and shorter than the one before. */
const modes = (f, ratios, a, decay) => ratios.map((k, i) => ({ f: f * k, a: a / (1 + 0.6 * i), decay: decay / (1 + 0.45 * i) }));
const PLANK = [
  [122, 0.13, 0.12],
  [214, 0.24, 0.1],
  [338, 0.24, 0.075],
  [482, 0.2, 0.055],
  [705, 0.16, 0.04],
  [1090, 0.1, 0.03],
];

const STEPS = {
  concrete: (c, r) => shoe(c, r, 0.9).burst({ low: 900, high: 4600, a: 0.14, attack: 0.001, decay: 0.014 }),
  membrane: (c, r) =>
    shoe(c, r, 0.15) // and then it lets go of the sole with a kiss
      .burst({ at: 0.07, low: 260, high: 800, toLow: 480, toHigh: 1700, slide: 0.08, a: 0.04, attack: 0.03, decay: 0.05 }),
  metal: (c, r) =>
    shoe(c, r, 0.6, 0.6)
      .tone({ f: 118, to: 96, a: 0.13, decay: 0.12 })
      .ring(modes(r(235, 290), [1, 1.58, 2.24, 2.92, 3.73, 4.9, 6.3], 0.2, r(0.18, 0.28))),
  grate(c, r) {
    for (const at of [0, r(0.012, 0.02), r(0.036, 0.05)])
      c.ring(modes(r(430, 560), [1, 1.34, 1.93, 2.6, 3.4, 4.7, 6.1], 0.12, r(0.09, 0.15)), { at });
    return shoe(c, r, 0.7, 0.55);
  },
  wood: (c, r) => shoe(c, r, 0.4, 0.6).ring(PLANK.map(([f, a, decay]) => ({ f: f * r(0.93, 1.07), a, decay }))),
  glass: (c, r) =>
    shoe(c, r, 0.5, 0.7)
      .tone({ f: 190, to: 158, a: 0.16, decay: 0.07 })
      .ring(modes(r(690, 780), [1, 1.79, 2.96, 4.6], 0.1, r(0.1, 0.14))),
  tile: (c, r) =>
    shoe(c, r, 0.8, 0.8)
      .burst({ low: 1600, high: 7000, a: 0.16, attack: 0.0008, decay: 0.01 })
      .ring(modes(r(930, 1080), [1, 1.76, 2.62], 0.1, 0.035)),
  foliage: (c, r) =>
    shoe(c, r, 0, 0.6)
      .burst({ low: 1200, high: 4800, a: 0.2, attack: 0.015, decay: r(0.16, 0.24), rough: 0.0035 })
      .ring(
        [0, 1, 2].map(() => ({ f: r(900, 2300), a: 0.07, decay: 0.02 })),
        { at: r(0.02, 0.06) },
      ),
  cloth: (c, r) => shoe(c, r, 0, 0.7).burst({ low: 180, high: 1500, a: 0.14, attack: 0.012, decay: 0.12, rough: 0.012 }),
  gravel: (c, r) =>
    shoe(c, r, 0.5, 0.6)
      .burst({ low: 500, high: 4200, a: 0.26, attack: 0.003, decay: r(0.1, 0.14), rough: 0.0022 })
      .burst({ at: r(0.06, 0.09), low: 900, high: 5000, a: 0.14, attack: 0.01, decay: 0.09, rough: 0.0025 }),
  water: (c, r) =>
    shoe(c, r, 0, 0.6)
      .burst({ low: 260, high: 2600, a: 0.2, attack: 0.014, decay: r(0.16, 0.24), rough: 0.006 })
      .drops({ n: 16, at: 0.02, over: 0.22, small: 0.8, large: 6, a: 0.3 }),
};

// what the rest of the body adds
const cloth = (c, r, a, at = 0, length = 0.14) =>
  c.burst({ at, low: 420, high: r(2600, 3800), a, attack: length * 0.3, decay: length, rough: r(0.011, 0.016) });
const palm = (c, r, at = 0) =>
  c
    .burst({ at, low: 420, high: r(2600, 3400), a: 0.3, attack: 0.001, decay: 0.03 })
    .tone({ at, f: r(170, 210), to: 120, a: 0.16, decay: 0.045 })
    .drops({ n: 6, at: at + 0.006, over: 0.05, small: 0.5, large: 1.6, a: 0.1 });
const kick = (c, r, i) =>
  c
    .tone({ at: 0.105 * i, f: 165 + 12 * i, to: 110, a: 0.1, decay: 0.05 })
    .burst({
      at: 0.105 * i + r(0, 0.012),
      low: 500 + 130 * i,
      high: 2600 + 500 * i,
      a: 0.24 - 0.03 * i,
      attack: 0.006,
      decay: 0.08,
      rough: 0.003,
      pan: i % 2 ? 0.2 : -0.2,
    });
/** Shoulder, back, hip, feet. */
const tumble = (c, r, i) =>
  c
    .tone({ at: 0.155 * i, f: r(105, 125), to: 68, glide: 0.05, a: 0.13 - 0.02 * i, attack: 0.008, decay: 0.11 })
    .burst({
      at: 0.155 * i,
      low: 220,
      high: [1500, 2300, 2800, 1900][i],
      a: 0.26 - 0.04 * i,
      attack: 0.05,
      decay: r(0.17, 0.22),
      rough: r(0.013, 0.018),
      pan: [-0.25, 0.1, 0.25, 0][i],
    });
const several = (count, c, r, part) => {
  for (let i = 0; i < count; i++) part(c, r, i);
  return c;
};

const BODY = {
  splash: {
    versions: 8,
    seconds: 0.26,
    level: -25,
    make: (c, r) =>
      c
        .drops({ n: 14, at: 0.008, over: 0.13, small: 0.35, large: r(1.1, 2.9), a: 0.13 })
        .burst({ at: 0.003, low: r(1700, 2500), high: r(6000, 8500), a: 0.3, attack: 0.006, decay: r(0.08, 0.12), rough: 0.0018, width: 0.9 })
        .burst({ at: r(0.1, 0.14), low: 1400, high: 4800, a: 0.04, attack: 0.02, decay: 0.06 }),
  },
  scuff: {
    versions: 6,
    seconds: 0.2,
    level: -26,
    make: (c, r) =>
      c
        .tone({ f: 190, to: 120, a: 0.07, decay: 0.05 })
        .burst({ low: 600, high: 3400, toHigh: r(3800, 5000), a: 0.24, attack: 0.007, decay: r(0.08, 0.11), rough: 0.003 })
        .drops({ n: 4, at: 0.02, over: 0.08, small: 0.5, large: 1.5, a: 0.06 }),
  },
  jacket: { versions: 5, seconds: 0.32, level: -27, make: (c, r) => cloth(cloth(c, r, 0.2), r, 0.12, r(0.07, 0.1), 0.12) },
  leap: {
    versions: 4,
    seconds: 0.42,
    level: -26,
    make: (c, r) =>
      c
        .burst({ low: 260, high: 1700, a: 0.12, decay: 0.05 })
        .burst({ low: 150, high: 700, toLow: 300, toHigh: r(1900, 2500), slide: 0.2, a: 0.2, attack: 0.06, decay: 0.26, width: 0.9 }),
  },
  drop: {
    versions: 5,
    seconds: 0.4,
    level: -22,
    make: (c, r) =>
      cloth(c, r, 0.08, 0.05, 0.16)
        .tone({ f: r(135, 155), to: r(58, 68), glide: 0.05, a: 0.24, attack: 0.003, decay: 0.15 })
        .burst({ low: 140, high: 1300, a: 0.3, attack: 0.002, decay: 0.085 })
        .burst({ at: 0.012, low: 700, high: 3000, a: 0.1, attack: 0.003, decay: 0.05 }),
  },
  spill: {
    versions: 5,
    seconds: 0.55,
    level: -24,
    make: (c, r) =>
      c
        .drops({ n: 34, at: 0.012, over: 0.34, small: 0.5, large: r(2.6, 4.4), a: 0.14 })
        .burst({ at: 0.006, low: 900, high: r(5000, 7000), toHigh: 2800, slide: 0.3, a: 0.24, attack: 0.012, decay: 0.32, rough: 0.0024, width: 1 }),
  },
  crash: {
    versions: 3,
    seconds: 0.8,
    level: -19,
    make: (c, r) =>
      c
        .tone({ f: r(98, 110), to: 44, glide: 0.09, a: 0.3, attack: 0.004, decay: 0.4 })
        .burst({ low: 70, high: 620, a: 0.34, attack: 0.004, decay: 0.26 })
        .burst({ at: 0.1, low: 320, high: 1300, toHigh: 700, slide: 0.3, a: 0.05, attack: 0.06, decay: 0.35, width: 0.3 }),
  }, // and the air leaves you
  roll: {
    versions: 4,
    seconds: 0.95,
    level: -22,
    make: (c, r) =>
      several(4, c, r, tumble)
        .drops({ n: 40, at: 0.03, over: 0.62, small: 0.5, large: 2.6, a: 0.08 })
        .burst({ low: 1300, high: 5500, a: 0.09, attack: 0.18, decay: 0.55, rough: 0.003, width: 1 }),
  },
  palm: { versions: 5, seconds: 0.34, level: -23, make: (c, r) => cloth(palm(c, r), r, 0.09, 0.05, 0.16) },
  haul: {
    versions: 4,
    seconds: 0.62,
    level: -24,
    make: (c, r) => {
      palm(palm(c, r), r, r(0.06, 0.09)); // two hands over the ledge, the jacket after them, a shoe last
      cloth(cloth(c, r, 0.13, 0.13, 0.22), r, 0.1, 0.34, 0.16);
      return c.burst({ at: 0.36, low: 600, high: 3000, a: 0.12, attack: 0.01, decay: 0.07, rough: 0.003 });
    },
  },
  scramble: { versions: 4, seconds: 0.56, level: -26, make: (c, r) => several(4, c, r, kick) },
};

/** The glove. Tight and airy when it lets go, a plucked string of glass when it holds. Tuned ones are baked at HERE. */
const HOLLOW = [1, 0.3, 0.44, 0.1, 0.17, 0.05, 0.08, 0.02, 0.04]; // harmonics: the odd ones stand out, as in a pipe
const GLOVE = {
  throw: {
    versions: 4,
    seconds: 0.45,
    level: -18,
    make: (c, r) =>
      c
        // the spark, the thwip itself, the line paying out, and an electric edge on all of it
        .burst({ low: 2500, high: 12000, a: 0.16, attack: 0.0005, decay: 0.006 })
        .burst({ low: 520, high: 1000, toLow: 3300, toHigh: r(6200, 7400), slide: 0.075, a: 0.3, attack: 0.006, hold: 0.03, decay: 0.09, width: 0.8 })
        .burst({ at: 0.07, low: 1500, high: 5200, toLow: 330, toHigh: 1300, slide: 0.24, a: 0.11, attack: 0.03, decay: 0.32, width: 1.3 })
        .tone({ f: 311, to: r(1180, 1320), glide: 0.09, a: 0.08, attack: 0.004, decay: 0.13, mod: { ratio: 1.41, index: 3.2, decay: 0.12 } })
        .burst({ at: 0.01, low: 2800, high: 9000, a: 0.09, attack: 0.004, decay: 0.09, rough: 0.0011, width: 1 }),
  },
  hold: {
    versions: 3,
    seconds: 1.7,
    level: -19,
    make: (c, r) =>
      c
        .ring(
          HOLLOW.map((a, i) => ({ f: hz(HERE) * (i + 1), a: 0.6 * a, decay: 1.8 / (1 + 0.45 * i) })),
          { at: 0.004 },
        )
        .ring([
          { f: hz(HERE + 12) - 0.4, a: 0.13, decay: 2.2 },
          { f: hz(HERE + 12) + 0.4, a: 0.065, decay: 2.2 },
        ])
        .tone({ f: hz(HERE) * 0.9, to: hz(HERE), glide: 0.05, a: 0.3, attack: 0.003, decay: 0.45 }) // pulled tight
        .tone({ f: r(165, 180), to: 98, glide: 0.04, a: 0.3, decay: 0.1 })
        .burst({ low: 700, high: 4200, a: 0.12, attack: 0.001, decay: 0.022 }),
  },
  fling: {
    versions: 4,
    seconds: 0.95,
    level: -20,
    make: (c, r) =>
      c // the air opens up ahead
        .burst({ low: 180, high: 520, toLow: 900, toHigh: r(3400, 4200), slide: 0.32, a: 0.24, attack: 0.05, decay: 0.62, width: 1.3 })
        .tone({ f: r(205, 230), to: 82, glide: 0.15, a: 0.2, attack: 0.006, decay: 0.28 }),
  },
  ringout: { versions: 1, bake: (engine) => glass(engine, HERE + 12, 2.6, -25) },
  empty: {
    versions: 2,
    seconds: 0.2,
    level: -28,
    make: (c, r) =>
      several(2, c, r, (_, __, i) =>
        c
          .ring(modes([1180, 940][i] * r(0.98, 1.02), [1, 1.7, 2.6], 0.4 - 0.1 * i, 0.035), { at: 0.075 * i })
          .burst({ at: 0.075 * i, low: 1200, high: 5000, a: 0.08, attack: 0.0008, decay: 0.008 }),
      ),
  },
  droplet: {
    versions: 3,
    seconds: 0.9,
    level: -28,
    make: (c) =>
      c
        .ring(
          [
            [1, 1, 0.8],
            [2.76, 0.16, 0.2],
            [5.4, 0.06, 0.08],
          ].map(([k, a, decay]) => ({ f: hz(HIGH) * k, a, decay })),
        )
        .tone({ f: hz(HIGH) * 0.72, to: hz(HIGH), glide: 0.02, a: 0.5, decay: 0.07 }),
  },
};

/** Where the lights come on, one after the other, further and further away: 0 at the lantern, 1 at the horizon. */
function windowLight(c, r, i) {
  const u = i / 25,
    at = 0.35 + 2.9 * u ** 0.8 + r(0, 0.09),
    note = HIGH + [7, 0, 12, 5, 17, 9, 0, 19, 5, 12, 7][i % 11]; // E flat, A flat, B flat, C
  c.ring(
    [
      { f: hz(note), a: 0.13 * (1 - 0.8 * u) * r(0.5, 1), decay: 0.4 },
      { f: hz(note) * 2.76, a: 0.02 * (1 - u), decay: 0.08 },
    ],
    { at },
  );
  c.burst({ at, low: 1600, high: 5500, a: 0.09 * (1 - 0.8 * u), attack: 0.0008, decay: 0.008, pan: (i % 2 ? 1 : -1) * (0.15 + 0.8 * u) });
}
const CITY = {
  clank: {
    versions: 3,
    seconds: 0.5,
    level: -21,
    make: (c, r) =>
      c
        .ring(modes(r(510, 590), [1, 1.51, 2.3, 3.2, 4.4], 0.25, 0.3))
        .burst({ low: 500, high: 3600, a: 0.16, decay: 0.03 })
        .tone({ f: 170, to: 110, a: 0.15, decay: 0.07 }),
  },
  boing: {
    versions: 3,
    seconds: 0.9,
    level: -19,
    make: (c, r) =>
      c
        .ring(modes(hz(HERE - 5), [1, 1.68, 2.8, 4.1], 0.2, 0.5))
        .tone({ f: r(122, 134), to: 208, glide: 0.11, a: 0.42, attack: 0.003, decay: 0.42, mod: { ratio: 1.5, index: 1.2, decay: 0.25 } })
        .burst({ low: 160, high: 1700, a: 0.34, attack: 0.002, decay: 0.07 })
        .burst({ at: 0.02, low: 900, high: 3800, a: 0.07, attack: 0.01, decay: 0.2, rough: 0.012 }),
  },
  match: {
    versions: 2,
    seconds: 0.75,
    level: -27,
    make: (c) =>
      c
        .burst({ low: 1500, high: 6500, a: 0.3, attack: 0.012, hold: 0.09, decay: 0.05, rough: 0.0016, width: 0.3 })
        .burst({ at: 0.13, low: 380, high: 5500, toHigh: 1900, slide: 0.35, a: 0.24, attack: 0.05, decay: 0.42, rough: 0.005 }),
  },
  whoomph: {
    versions: 2,
    seconds: 1.8,
    level: -22,
    make: (c) =>
      c
        .tone({ f: 138, to: 46, glide: 0.35, a: 0.42, attack: 0.03, decay: 1.1 })
        .burst({ low: 70, high: 420, toHigh: 1500, slide: 0.22, a: 0.36, attack: 0.08, decay: 0.9, width: 0.9 }),
  },
  /** The light running outwards over the roofs: a long breath that climbs and widens, and window after window ticking on. */
  wave: {
    versions: 1,
    seconds: 4,
    level: -25,
    make: (c, r) =>
      several(26, c, r, windowLight).burst({
        low: 180,
        high: 700,
        toLow: 1300,
        toHigh: 5200,
        slide: 2.6,
        a: 0.2,
        attack: 0.5,
        hold: 0.9,
        decay: 2.5,
        width: 1.6,
      }),
  },
  paper: {
    versions: 3,
    seconds: 0.95,
    level: -27,
    make(c, r) {
      for (const at of [0, 0.09, 0.2, 0.27, 0.41, 0.5]) {
        const fold = { low: r(900, 1500), high: r(4500, 7000), a: r(0.12, 0.3), decay: r(0.07, 0.13) };
        c.burst({ at: at + r(0, 0.03), ...fold, attack: 0.012, rough: 0.0013, width: 0.8 });
      }
      return c.burst({ at: 0.6, low: 400, high: 3000, a: 0.14, attack: 0.02, decay: 0.1, rough: 0.005 });
    },
  },
  exhale: {
    versions: 2,
    seconds: 1.9,
    level: -27,
    make: (c, r) =>
      c
        .burst({ low: 320, high: 1500, toHigh: 750, slide: 1.2, a: 0.2, attack: 0.16, decay: 1.5, width: 0.3 })
        .burst({ low: 1000, high: r(1500, 1700), toLow: 700, toHigh: 1100, slide: 1.1, a: 0.1, attack: 0.12, decay: 1.2, width: 0.3 }),
  },
};

/** The menus: drops falling into still water, k times the pitch of HIGH. */
const drip = (c, at, k, a) =>
  c
    .ring([{ f: hz(HIGH) * k * 2.76, a: 0.05 * a, decay: 0.05 }], { at })
    .tone({ at, f: hz(HIGH) * k * 0.78, to: hz(HIGH) * k, glide: 0.018, a, attack: 0.0015, decay: 0.11 });
const MENU = {
  hover: { versions: 3, seconds: 0.16, level: -32, make: (c) => drip(c, 0, 1, 1) },
  click: { versions: 3, seconds: 0.26, level: -27, make: (c) => drip(drip(c, 0, 0.5, 1), 0.012, 1, 0.45) },
  open: { versions: 1, seconds: 0.5, level: -28, make: (c) => drip(drip(c, 0, 0.5, 0.9), 0.085, 0.75, 1) },
  close: { versions: 1, seconds: 0.5, level: -28, make: (c) => drip(drip(c, 0, 0.75, 0.9), 0.085, 0.5, 1) },
};

/** The swift: brass, a spring, a very small voice. */
const wingbeat = (c, r, i) => {
  const at = 0.034 * i,
    a = 0.2 * Math.sin((Math.PI * (i + 1)) / 10);
  c.ring([{ f: r(3000, 3300), a: 0.02, decay: 0.012 }], { at });
  c.burst({ at, low: 500, high: 2200 + 160 * i, a, attack: 0.008, decay: 0.03, pan: i % 2 ? 0.15 : -0.15 });
};
const REED = { ratio: 2, index: 0.5, decay: 0.09 };
const BIRD = {
  pip: {
    versions: 4,
    seconds: 0.16,
    level: -28,
    make: (c, r) =>
      c
        .burst({ low: 3500, high: 9000, a: 0.04, attack: 0.0006, decay: 0.006 })
        .tone({ f: hz(HIGH) * r(1.25, 1.4), to: hz(HIGH), glide: r(0.03, 0.045), attack: 0.004, decay: r(0.085, 0.12), mod: REED }),
  },
  peep: {
    versions: 4,
    seconds: 0.18,
    level: -28,
    make: (c, r) => c.tone({ f: hz(HIGH) * r(0.74, 0.8), to: hz(HIGH), glide: r(0.06, 0.08), attack: 0.006, decay: r(0.11, 0.14), mod: REED }),
  },
  whirr: { versions: 4, seconds: 0.42, level: -31, rest: 0.11, make: (c, r) => several(9, c, r, wingbeat) },
  perch: {
    versions: 3,
    seconds: 0.3,
    level: -30,
    make: (c, r) =>
      c
        .ring(modes(r(1750, 1900), [1, 1.52, 2.4], 0.3, 0.07))
        .ring(modes(r(2100, 2300), [1, 1.6], 0.16, 0.05), { at: 0.05 })
        .burst({ low: 1500, high: 6000, a: 0.08, decay: 0.008 }),
  },
};
/** What the swift has to say: [seconds, chord tone, syllable]. The first one falls like the theme it was taught. */
const CALLS = [
  [
    [0, 3, 'pip'],
    [0.1, 2, 'pip'],
    [0.24, 0, 'peep'],
  ],
  [
    [0, 1, 'peep'],
    [0.17, 3, 'pip'],
  ],
  [
    [0, 2, 'pip'],
    [0.08, 2, 'pip'],
    [0.2, 4, 'peep'],
  ],
  [[0, 0, 'peep']],
  [
    [0, 4, 'pip'],
    [0.09, 1, 'pip'],
  ],
];

/**
 * Sounds that last as long as you do something. wide: breath and water, as [frequency, cents, loudness]. tones: harmonics of a note,
 * `blur` cents wide. flutter: a wheel turning at that many hertz. trickle: so many single drops on top.
 */
const LOOPS = {
  slide: {
    level: -25,
    wide: [
      [260, 700, 0.4],
      [1300, 900, 0.8],
      [3000, 800, 1],
      [6000, 500, 0.35],
    ],
    trickle: 90,
  },
  hum: { level: -28, note: LOW, tones: [1, 0.62, 0.4, 0.3, 0.24, 0.12, 0.08, 0.05, 0.03], blur: 9, wide: [[950, 500, 0.22]], rate: 24000 },
  cable: { level: -27, note: LOW + 12, tones: [1, 0.5, 0.42, 0.2, 0.22, 0.1, 0.1, 0.05], blur: 12, flutter: 21, wide: [[3300, 700, 0.3]] },
  updraft: {
    level: -25,
    note: LOW,
    tones: [0.5, 0.35, 0.2, 0.1],
    blur: 45,
    rate: 24000,
    wide: [
      [210, 700, 1],
      [520, 650, 0.8],
      [1250, 700, 0.35],
      [2900, 600, 0.1],
    ],
  },
};
async function bakeLoop(engine, { level, wide, note = 0, tones = [], blur = 0, flutter = 0, trickle = 0, rate = RATE }) {
  const partials = wide.map(([f, cents, a]) => ({ f, cents, a }));
  tones.forEach((a, i) => {
    const f = hz(note) * (i + 1);
    partials.push({ f, a, cents: blur, core: 0.6 });
    if (flutter) partials.push({ f: f - flutter, a: a * 0.22, cents: blur }, { f: f + flutter, a: a * 0.22, cents: blur });
  });
  const buffer = await smear(engine, partials, { rate, level });
  if (!trickle) return buffer;
  return new Clip(engine, buffer).drops({ n: trickle, over: buffer.duration - 0.1, small: 0.5, large: 2.4, a: 0.09 }).paint();
}

// ---- playing --------------------------------------------------------------------------------------------------------------

/** Versions of one sound, dealt so that none comes twice in a row, nor two at once when events crowd into one frame. */
class Deck {
  constructor(rand, rest) {
    this.rand = rand;
    this.rest = rest;
    this.cards = [];
    this.last = 0;
    this.freeAt = 0;
  }
  deal(at) {
    if (at < this.freeAt) return null;
    this.freeAt = at + this.rest;
    const n = this.cards.length;
    if (n > 1) this.last = (this.last + 1 + this.rand.int(0, n - 2)) % n;
    return this.cards[this.last];
  }
}

const sideOf = (x) => (x < 0 ? 'left' : 'right');

/** What happens when. f is the Foley, then comes the payload of the event (docs/ARCHITECTURE.md). */
const REACTIONS = {
  step(f, { foot, surf, speed }) {
    const go = clamp(speed / 10);
    f.play(f.ground(surf), sideOf(foot), { gain: lerp(0.4, 1, go), rate: lerp(0.95, 1.03, go) });
    f.play('splash', sideOf(foot), { gain: f.wet * lerp(0.12, 0.8, go ** 1.5) });
  },
  wallstep(f, { side, surf }) {
    f.play('scuff', sideOf(side));
    f.play(f.ground(surf), sideOf(side), { gain: 0.35, rate: 1.12 });
  },
  jump(f, { kind }) {
    if (kind === 'spring') f.play('boing', 'body', { rate: f.tuned(0, HERE - 5, HERE - 5), loose: 0.005 });
    if (kind === 'wall') f.play('scuff', 'body');
    if (kind !== 'vault') f.play('leap', 'body');
    f.play('jacket', 'body', { gain: 0.7 });
  },
  land(f, { impact, hard, rolled, surf }) {
    const weight = clamp((impact - 2.5) / 13);
    f.play(f.ground(surf), 'body', { gain: lerp(0.8, 1.3, weight), rate: lerp(0.94, 0.8, weight) });
    f.play('drop', 'body', { gain: lerp(0.25, 1.1, weight), rate: lerp(1.12, 0.9, weight) });
    f.play('spill', 'body', { gain: f.wet * lerp(0.08, 1, weight) });
    if (hard && !rolled) f.play('crash', 'body', { gain: lerp(0.7, 1, weight) });
    f.swings = 0;
  },
  vault(f, { side = 0 }) {
    f.play('palm', sideOf(side));
    f.play('leap', 'body', { gain: 0.5, at: 0.05 });
  },
  climb(f) {
    f.play('scramble', 'body');
  },
  mantle(f) {
    f.play('haul', 'body');
  },
  wallrun(f, { side }) {
    f.play('scuff', sideOf(side));
    f.play('jacket', 'body');
    f.swings = 0;
  },
  slide(f, { on }) {
    f.play(on ? 'spill' : 'splash', 'body', { gain: 0.6 * f.wet, rate: on ? 1.1 : 0.9 });
    f.play(on ? 'jacket' : 'scuff', 'body', { gain: 0.7 });
  },
  roll(f, { speed = 8 }) {
    const go = clamp(speed / 10);
    f.play('roll', 'body', { gain: lerp(0.7, 1.05, go), rate: lerp(0.92, 1.12, go) });
  },

  'tether-fire'(f, { hit }) {
    f.play('throw', 'glove', hit === false ? { gain: 0.6, rate: 0.86 } : {});
  },
  /** Every swing without touching ground catches one chord tone higher than the last. */
  'tether-on'(f) {
    f.play('hold', 'glove', { rate: f.tuned(Math.min(f.swings++, 7), 63, HERE), loose: 0 });
  },
  'tether-off'(f, { reason, speed = 0 }) {
    const swing = clamp(speed / 22),
      letGo = reason === 'release';
    f.play('fling', 'glove', { gain: lerp(0.3, 1.1, swing) * (letGo ? 1 : 0.6), rate: lerp(0.88, 1.14, swing) });
    if (letGo && speed > 7)
      f.play('ringout', 'glove', { gain: lerp(0.3, 1, swing), rate: f.tuned(Math.min(f.swings, 7) + 1, 75, HERE + 12), loose: 0 });
  },
  'tether-empty'(f) {
    f.play('empty', 'glove');
  },
  charges(f, { n }) {
    const had = f.charges ?? n; // what you start with makes no sound
    for (let i = had; i < n; i++) f.play('droplet', 'glove', { at: 0.05 + 0.08 * (i - had), rate: f.tuned(i, HIGH - 4, HIGH), loose: 0 });
    f.charges = n;
  },
  zip(f, { on }) {
    f.play('clank', 'body', on ? {} : { gain: 0.5, rate: 1.18 });
    if (!on) f.play('jacket', 'body');
  },
  updraft(f, { on }) {
    f.lifted = on;
    if (on && f.clock - f.dropped > 1.5) f.play('leap', 'body', { rate: 0.8 }); // whoever floats at the top bobs in and out of it all the time
    if (!on) f.dropped = f.clock;
  },

  /** A match, a breath of flame, the glass begins to ring, and the light runs out over the roofs. The music swells from 0.45 s.
   * All of it on the clock of the picture: time runs slowly while a lantern catches. */
  lantern(f) {
    f.play('match', 'city');
    f.cue('whoomph', 'city', { at: 0.42 });
    [0, 2, 4].forEach((n, i) => f.cue('ringout', 'city', { at: 0.5 + 0.13 * i, gain: 0.7 - 0.15 * i, rate: f.tuned(n, 75, HERE + 12), loose: 0 }));
    f.cue('wave', 'city', { at: 0.5, loose: 0 });
  },
  /** The lever, the tubes that need a few tries, and then the light over the city. */
  crown(f) {
    f.play('clank', 'body');
    for (const [at, gain] of [
      [0.35, 0.3],
      [0.7, 0.4],
      [1.5, 0.9],
    ])
      f.cue('hold', 'glove', { at, gain, rate: f.tuned(4, 63, HERE), loose: 0 });
    [2, 4, 5].forEach((n, i) => f.cue('ringout', 'city', { at: 1.5 + 0.11 * i, gain: 0.8 - 0.15 * i, rate: f.tuned(n, 75, HERE + 12), loose: 0 }));
    f.cue('wave', 'city', { at: 1.5, gain: 0.6, loose: 0 });
  },
  note(f) {
    f.play('paper', 'body');
  },
  respawn(f) {
    f.play('exhale', 'body', { at: 0.15 });
    f.swings = 0;
    f.lifted = false;
  },
  ui(f, { kind }) {
    if (kind in MENU) f.play(kind, 'menu', { rate: f.tuned(kind === 'hover' ? f.rand.int(0, 2) : 1, HIGH - 5, HIGH), loose: 0 });
  },
  swift(f, { kind, x, y, z }) {
    f.bird.at = { x, y, z };
    f.hearBird();
    if (kind === 'flap') f.play('whirr', 'bird');
    if (kind === 'land') f.play('perch', 'bird');
    if (kind === 'chirp')
      for (const [at, step, call] of f.rand.pick(CALLS)) f.play(call, 'bird', { at, rate: f.tuned(step, HIGH, HIGH), loose: 0.006 });
  },
};

export class Foley {
  constructor(engine) {
    const { ctx, bus, events } = engine;
    this.engine = engine;
    this.ctx = ctx;
    this.rand = rng('foley');
    this.harmony = harmonyOf(engine);
    this.decks = {};
    this.loops = {};
    this.wet = 1;
    this.swings = 0;
    this.charges = null;
    this.lifted = false;
    this.sung = 0;
    // fixed seats: a sound that finds none is skipped, so nothing can pile up however wild the evening gets
    this.seats = {
      left: this._row(5, { room: 0.09, pan: -0.16 }),
      right: this._row(5, { room: 0.09, pan: 0.16 }),
      body: this._row(10, { room: 0.11 }),
      glove: this._row(10, { room: 0.2, hall: 0.09 }),
      city: this._row(8, { room: 0.12, hall: 0.12 }),
      menu: new Voices(ctx, bus.ui, 5),
    };
    this.clock = 0; // seconds of the picture
    this.dropped = -9; // when somebody last fell out of a column of air
    this.cues = [];
    this._buildBird();
    for (const [name, react] of Object.entries(REACTIONS)) events.on(name, (e) => react(this, e));
  }

  async prepare() {
    const steps = Object.entries(STEPS).map(([surf, make]) => [surf, { versions: 6, seconds: 0.32, level: -23, make }]);
    for (const [name, recipe] of [...steps, ...[BODY, GLOVE, MENU, CITY, BIRD].flatMap(Object.entries)]) await this._bake(name, recipe);
    const place = this._place({ room: 0.14, hall: 0.03 });
    for (const [name, recipe] of Object.entries(LOOPS)) this.loops[name] = this.engine.loop(await bakeLoop(this.engine, recipe), place, { gain: 0 });
  }

  update(dt, s) {
    const { state, vel, tether } = s.player,
      speed = Math.hypot(vel.x, vel.y, vel.z),
      when = (yes) => (yes && !(s.frozen ?? s.paused) ? 1 : 0);
    this.clock = s.time ?? this.clock + dt;
    this.cues = this.cues.filter((c) => {
      if (c.t > this.clock) return true;
      this.play(c.name, c.row, c.o);
      return false;
    });
    this.wet = clamp(s.weather.wet ?? 1) * (1 - 0.6 * clamp(s.cover));

    const slip = clamp(speed / 11),
      ride = clamp(speed / 20),
      pull = clamp(0.25 * Math.min(1, (tether?.t ?? 0) / 1.5) + 0.75 * (speed / 26));
    this._sustain(
      'slide',
      when(state === 'slide' || s.player.surfing) * lerp(0.2, 1, slip) * lerp(0.5, 1, this.wet),
      lerp(0.8, 1.18, slip),
      0.07,
      0.2,
    );
    this._sustain('hum', when(tether?.on) * lerp(0.35, 1, pull), this._sung(pull), 0.14, 0.12);
    this._sustain('cable', when(state === 'zip') * lerp(0.25, 1, ride), lerp(0.72, 1.2, ride), 0.1, 0.15);
    this._sustain('updraft', when(this.lifted), 1 + 0.12 * clamp(vel.y / 16), 0.6, 1.1);
    if (this.bird.at) this.hearBird();
  }

  // ---- for the reactions --------------------------------------------------------------------------------------------------

  /** Like play(), but `at` counts on the clock of the picture, so that sound and light stay together when time slows down. */
  cue(name, row, { at = 0, ...o } = {}) {
    this.cues.push({ t: this.clock + at, name, row, o });
  }

  /** at: seconds from now. loose: how far pitch may stray, which must be nothing for what is in tune. */
  play(name, row, { gain = 1, rate = 1, at = 0, loose = 0.05 } = {}) {
    const when = this.ctx.currentTime + at,
      card = this.decks[name]?.deal(when),
      stray = (much) => 1 + much * (2 * this.rand() - 1);
    if (card) this.seats[row].play(card, { at: when, gain: gain * stray(0.12), rate: rate * stray(loose) });
  }

  /** Playback rate that turns a sound baked at `from` into the nth chord tone above `low`. */
  tuned(n, low, from) {
    return 2 ** ((this.harmony.tone(n, low) - from) / 12);
  }

  ground(surf) {
    return surf in STEPS ? surf : 'concrete';
  }

  /** The bird is somewhere: further away it is quieter, duller, and more echo than voice. */
  hearBird() {
    const {
        at: { x, y, z },
        pan,
        dull,
        dry,
        echo,
      } = this.bird,
      { dist, pan: side } = this.engine.locate(x, y, z),
      now = this.ctx.currentTime;
    pan.to(0.85 * side, now);
    dull.to(1500 + 13000 / (1 + dist / 12), now);
    dry.to(1 / (1 + (dist / 7) ** 1.4), now);
    echo.to(0.3 / (1 + dist / 14), now);
  }

  // ---- lasting sounds -----------------------------------------------------------------------------------------------------

  _sustain(name, level, rate, attack, release) {
    const loop = this.loops[name];
    if (!loop) return;
    loop.level(level, level > 0 ? attack : release);
    if (level > 0) loop.rate(rate, 0.15);
  }

  /** The tether climbs through the notes of the chord as it pulls harder. It is slow to change its mind, or it would trill between two notes. */
  _sung(pull) {
    if (Math.abs(pull * 4 - this.sung - 0.5) > 0.65) this.sung = Math.min(3, Math.floor(pull * 4));
    return this.tuned(this.sung, LOW, LOW);
  }

  // ---- building -----------------------------------------------------------------------------------------------------------

  async _bake(name, { versions, seconds, level, make, bake, rest = 0.03 }) {
    const { engine } = this,
      deck = new Deck(this.rand, rest),
      r = (a, b) => this.rand.range(a, b);
    for (let i = 0; i < versions; i++) {
      deck.cards.push(await (bake ? bake(engine) : make(new Clip(engine, seconds, RATE), r).done({ level, fade: seconds * 0.15 })));
    }
    this.decks[name] = deck;
  }

  /** A place in the mix: how much of it echoes from the roofs around (room) and from the city (hall). Returns its input. */
  _place({ room = 0, hall = 0, pan = 0 }) {
    const {
        ctx,
        engine: { bus, air, verb },
      } = this,
      input = node(ctx, 'StereoPanner', { pan }, bus.sfx);
    input.connect(node(ctx, 'Gain', { gain: room }, air));
    input.connect(node(ctx, 'Gain', { gain: hall }, verb));
    return input;
  }
  _row(seats, place) {
    return new Voices(this.ctx, this._place(place), seats);
  }

  _buildBird() {
    const {
        ctx,
        engine: { bus, air },
      } = this,
      dull = node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: 9000, Q: 0.3 });
    const pan = node(ctx, 'StereoPanner', {}, bus.sfx),
      dry = node(ctx, 'Gain', { gain: 0.5 }, pan),
      echo = node(ctx, 'Gain', { gain: 0.3 }, air);
    const glide = (param) => new Glide(param, 0.1);
    dull.connect(dry);
    dull.connect(echo);
    this.seats.bird = new Voices(ctx, dull, 8);
    this.bird = { at: null, pan: glide(pan.pan), dull: glide(dull.frequency), dry: glide(dry.gain), echo: glide(echo.gain) };
  }
}
