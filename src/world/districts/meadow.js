// The High Meadow: when the park went under, the gardeners carried it up. Thirty-four islands of grass on concrete stems, all of them round, with nothing square in
// sight, and in the middle the one tree they would not leave behind.
//
// Everything is soft here: grass breaks falls, the light is low and warm, and the noise of the city is a long way off. You come from the roofs of Glasshouse Hill
// or the Lanternway, hop from island to island, climb the oak, and take the long gutter home.
import { PAL, F, ANIM } from '../kit.js';
import { rng } from '../../core/rng.js';
import { vlerp } from '../../core/m.js';
import * as p from '../props.js';
import * as life from '../props-life.js';

const { PI, sin, cos, max, min, abs, hypot } = Math,
  TAU = PI * 2;
const GRASS = 0x6f9650,
  GREENS = [0x6b9250, 0x557d44, 0x7f9c55, 0x4c6d3d],
  BLADES = [0x759a52, 0x64894a, 0x86a05a, 0x587c44],
  STONE = 0xd8d2c4;

/** [name, x, z, height of the grass, radius, what grows there]. Packed by a small program so that all neighbours are three to five metres apart. */
export const ISLANDS = [
  ['oak', 0, -356, 62, 20, 'oak'],
  ['west', -60, -273, 59.5, 11, 'arrival'],
  ['mid', 0, -275, 58.5, 14, 'arrival'],
  ['east', 60, -274, 59, 11, 'arrival'],
  ['a', 83, -347.2, 65.2, 8.6, 'stones'],
  ['b', 96.7, -328.8, 65.2, 10.1, 'grove'],
  ['c', 87.3, -306.6, 62.4, 9.5, 'flowers'],
  ['d', 44.9, -313.8, 62.9, 10.3, 'pond'],
  ['e', 64.2, -299.3, 61.5, 10.3, 'picnic'],
  ['f', 22.9, -328.8, 62.9, 13.2, 'grove'],
  ['g', 5.2, -306.3, 60.3, 13.3, 'pond'],
  ['h', 31.7, -287.4, 61.3, 14.9, 'orchard'],
  ['i', -23.2, -297.4, 61.3, 13.6, 'bandstand'],
  ['j', -50.8, -297.4, 61, 10.8, 'flowers'],
  ['k', -29.4, -342.1, 64.8, 8.6, 'stones'],
  ['l', -65.6, -317.8, 63.5, 11.3, 'orchard'],
  ['m', -14.4, -325.2, 62.5, 9.1, 'flowers'],
  ['n', -89.6, -299.8, 64.3, 14.7, 'pond'],
  ['o', -39.2, -321.2, 63.8, 10.8, 'picnic'],
  ['p', -58, -346.4, 66.3, 15.4, 'grove'],
  ['q', -90, -332.5, 66.2, 13.1, 'bees'],
  ['r', -88.1, -364.8, 67.9, 15, 'lookout'],
  ['s', -34.1, -367.4, 64.8, 12.6, 'pond'],
  ['t', -60.2, -377, 66.5, 10.9, 'stones'],
  ['u', -14.9, -385.6, 64.8, 9.3, 'flowers'],
  ['v', -39.5, -397.3, 67.7, 13.5, 'grove'],
  ['w', 7.5, -388.2, 64.8, 8.7, 'picnic'],
  ['x', 27.1, -376.6, 65, 9.7, 'flowers'],
  ['y', 49.8, -389.1, 67.9, 12, 'pond'],
  ['z', 90.1, -373.8, 68, 14.4, 'lookout'],
  ['aa', 60, -360.5, 67.2, 14.1, 'orchard'],
  ['bb', 33.1, -353.9, 64.8, 10, 'stones'],
  ['cc', 47.4, -336.8, 65.7, 8.5, 'flowers'],
  ['dd', 69.5, -326, 63.9, 12.3, 'bandstand'],
];

/** Walks the bots and the guide bird know: from the city to the oak, and round the outside. */
const PATHS = {
  'meadow-west': [[-57, -249, 58.7], 'west', 'j', 'i', 'g', 'f', 'oak'],
  'meadow-east': [[62, -248, 58.1], 'east', 'e', 'd', 'f', 'oak'],
  'meadow-round': ['oak', 's', 'p', 'q', 'r'],
  'meadow-far': ['oak', 'w', 'x', 'y', 'aa', 'z'],
};

export function build(k) {
  const at = Object.fromEntries(ISLANDS.map((i) => [i[0], i]));
  for (const [i, [name, x, z, top, R, what]] of ISLANDS.entries()) {
    k.rand = rng(`island ${name}`);
    k.at([x, 0, z], 0, () => {
      island(k, top, R, { oak: 3.4, pond: R * 0.62 + 0.9, bandstand: 4.1, lookout: 2.9 }[what] ?? 0);
      k.at([0, top, 0], what === 'oak' ? 0 : k.rand() * TAU, () => GROWS[what](k, R, i));
    });
  }
  for (const [name, stops] of Object.entries(PATHS))
    k.path(
      name,
      stops.map((s) => (Array.isArray(s) ? [s[0], s[2], s[1]] : [at[s][1] + (s === 'oak' ? 9 : 0), at[s][3], at[s][2] + (s === 'oak' ? 9 : 0)])),
    );
  k.view('title-meadow', [-46, 70.5, -296], [0, 76, -356]);
  k.view('meadow', [22, 66, -322], [0, 74, -356]);
  k.view('under-the-oak', [15.5, 64, -344], [0, 72, -356]);
  k.view('over-meadow', [-120, 104, -262], [0, 62, -350]);
}

/** Concrete stem, a cup that opens like a tulip, a rim, and earth with grass on it. */
function island(k, top, R, bare) {
  const deep = 5 + R * 0.45,
    stem = 1.1 + R * 0.05,
    r = k.rand,
    pale = (o) => ({ m: 'concrete', c: 0xc9cbc4, grime: 0.8, ...o });
  k.cyl(0, -6, 0, stem, top - deep + 7.5, pale());
  k.cone(0, top - deep - 0.5, 0, R - 0.1, deep, pale({ q: [1, 0, 0, 0] }));
  k.solid(0, top - deep * 0.5, 0, R * 1.05, deep * 0.42, R * 1.05, { f: F.NOWALLRUN });
  const n = Math.round(9 + R * 0.6);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    k.beam(
      [sin(a) * stem * 0.9, top - deep - 1.6, cos(a) * stem * 0.9],
      [sin(a) * (R + 0.02), top - 0.55, cos(a) * (R + 0.02)],
      0.34,
      0.3,
      pale({ c: 0xdcdcd4 }),
    );
  } // ribs, like the veins of a petal
  k.cyl(0, top - 0.62, 0, R, 0.62, pale({ c: 0xd6d5cc, wet: 0.5, s: 'concrete' }));
  k.cyl(0, top - 0.5, 0, R - 0.36, 0.56, { m: 'gravel', c: GRASS, wet: 0.12, f: F.SOFT, s: 'foliage' });
  k.cyl(0, top - 0.5, 0, R + 0.02, 0.05, { m: 'emit', c: PAL.lampSoft, e: 0.9, col: false, lod: 1 });
  for (let i = 0, m = Math.round((R - 0.6) ** 2 * 1.75); i < m; i++) {
    const q = Math.sqrt((i + 0.5) / m) * (R - 0.95),
      a = i * 2.39996 + r() * 0.3;
    if (q > bare) k.grass(sin(a) * q, top + 0.04, cos(a) * q, r.range(1.4, 1.9), r.range(0.24, 0.52), { c: r.pick(BLADES) });
  }
  for (let i = 0; i < R * 0.7; i++) {
    const a = r() * TAU,
      q = Math.sqrt(r()) * (R - 1),
      s = r.range(0.35, 0.7);
    if (q > bare + 0.6) k.bush(sin(a) * q, top + 0.06, cos(a) * q, s, { ry: s * 0.55, c: r.pick(GREENS), lod: 1 });
  }
  for (let i = 0, m = R > 12 ? 3 : 2, turn = r() * TAU; i < m; i++) {
    const a = turn + (i / m) * TAU,
      q = R * 0.72;
    lamp(k, sin(a) * q, top, cos(a) * q);
  }
}

/** The old park lanterns came along as well: a cast post, a glass head, and light that is the colour of tea. */
function lamp(k, x, y, z) {
  const iron = (o) => ({ m: 'paint', c: 0x24302a, col: false, ...o });
  k.cyl(x, y, z, 0.16, 0.5, iron());
  k.cyl(x, y + 0.5, z, 0.055, 2.3, iron({ col: true, f: F.THIN | F.NOWALLRUN }));
  k.cyl(x, y + 2.8, z, 0.14, 0.06, iron({ lod: 1 }));
  k.cyl(x, y + 2.86, z, 0.13, 0.32, { m: 'emit', c: 0xffc27a, e: 3.6, col: false });
  k.cone(x, y + 3.18, z, 0.22, 0.2, iron({ lod: 1 }));
  k.light(x, y + 3, z, 0xffc489, 1.7, 15, { halo: 1.4 });
}

/** A tree that has had time: trunk, a few limbs, and a loose crown. */
function tree(k, x, z, h, { lit = false } = {}) {
  const r = k.rand,
    lean = [r.range(-0.5, 0.5), r.range(-0.5, 0.5)],
    fork = [x + lean[0], h * 0.42, z + lean[1]],
    R = h * 0.3,
    t = 0.1 + h * 0.017,
    wood = (o) => ({ m: 'wood', c: 0xa8947c, s: 'wood', ...o }),
    mid = vlerp([x, 0, z], fork, 0.5);
  k.pipe([x, -0.2, z], mid, t, wood({ f: F.NOWALLRUN }));
  k.pipe(mid, fork, t * 0.78, wood({ f: F.NOWALLRUN }));
  k.cone(x, 0, z, t * 1.9, 0.7, wood());
  k.sphere(fork[0], fork[1], fork[2], t * 0.8, wood());
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + r(),
      e = [fork[0] + sin(a) * R * 0.8, h * r.range(0.62, 0.8), fork[2] + cos(a) * R * 0.8];
    k.pipe(fork, vlerp(fork, e, 0.6), t * 0.42, wood({ col: false }));
    k.pipe(vlerp(fork, e, 0.55), e, t * 0.26, wood({ col: false, lod: 1 }));
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4,
      q = i ? R * r.range(0.5, 0.95) : 0;
    k.bush(fork[0] + sin(a) * q, h * (i ? r.range(0.62, 0.92) : 0.95), fork[2] + cos(a) * q, R * r.range(0.42, 0.58), { c: r.pick(GREENS) });
  }
  if (lit) {
    k.light(fork[0], h * 0.55, fork[2], PAL.lampWarm, 1.3, 12, { shadow: false });
    for (let i = 0; i < 26; i++) {
      const a = r() * TAU,
        q = R * r.range(0.3, 0.9);
      k.sphere(fork[0] + sin(a) * q, h * r.range(0.5, 0.72), fork[2] + cos(a) * q, 0.045, { m: 'emit', c: PAL.lampWarm, e: 9 });
    }
  }
  k.anchor(fork[0], h * 0.8, fork[2], 'hook');
}
const around = (k, n, r0, r1, fn) => {
  for (let i = 0; i < n; i++) {
    const a = ((i + k.rand() * 0.6) / n) * TAU,
      q = k.rand.range(r0, r1);
    fn(sin(a) * q, cos(a) * q, a, i);
  }
};
const boulder = (k, x, z, s) => {
  k.box(x, -s * 0.3, z, s * 1.5, s * 1.1, s * 1.1, {
    m: 'stone',
    c: 0xa9a79c,
    yaw: k.rand() * 3,
    pitch: k.rand.range(-0.12, 0.12),
    roll: k.rand.range(-0.12, 0.12),
    wet: 0.7,
    grime: 0.9,
  });
};
const flowers = (k, x, z, n, spread) =>
  k.detail(2, () => {
    const c = k.rand.pick([0xd9c2e6, 0xf0e2b0, 0xe6a0a8, 0xf4f1e6]);
    for (let i = 0; i < n; i++) {
      const a = k.rand() * TAU,
        q = k.rand() * spread,
        h = k.rand.range(0.24, 0.5);
      k.box(x + sin(a) * q, 0, z + cos(a) * q, 0.02, h, 0.02, { m: 'leaf', c: GREENS[1], col: false, an: ANIM.sway });
      k.sphere(x + sin(a) * q, h, z + cos(a) * q, 0.055, { m: 'leaf', c });
    }
  });

const GROWS = {
  arrival(k, R, i) {
    k.at([0, 0, 0], 0, () => {
      life.bench(k, 0, -R * 0.45, { yaw: 0 });
      tree(k, R * 0.5, -R * 0.35, 6.4, { lit: true });
      flowers(k, -R * 0.5, 0, 26, 2.2);
      life.umbrella(k, -R * 0.45, -R * 0.4, { kind: 'market', c: 0xb8503f });
    });
    if (i === 2) life.noteSpot(k, 'u1', 1.6, -R * 0.45, { yaw: 0 });
  },
  grove(k, R) {
    around(k, R > 12 ? 5 : 3, R * 0.45, R * 0.78, (x, z, a, i) => tree(k, x, z, k.rand.range(6, 9.5), { lit: i === 0 }));
    flowers(k, 0, 0, 22, R * 0.3);
  },
  flowers(k, R) {
    around(k, 5, R * 0.3, R * 0.7, (x, z) => flowers(k, x, z, 24, 1.9));
    tree(k, -R * 0.55, R * 0.2, 5.4);
    boulder(k, R * 0.5, -R * 0.3, 0.9);
  },
  orchard(k, R) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (i || j) life.crateTree(k, i * R * 0.42, j * R * 0.42, { h: 2.6, fruit: 7 });
    life.beehives(k, R * 0.1, R * 0.12, { n: 2 });
    life.stringLights(k, [-R * 0.5, 2.9, 0], [R * 0.5, 2.9, 0], 0.5, { every: 0.7, lampEvery: 6 });
    for (const s of [-1, 1]) k.cyl(s * R * 0.5, 0, 0, 0.04, 2.95, { m: 'wood', c: PAL.woodDark, col: false });
  },
  pond(k, R) {
    // the water stands level with the grass; stepping stones lead across
    const q = R * 0.62;
    k.cyl(0, 0, 0, q + 0.4, 0.09, { m: 'stone', c: STONE, wet: 0.8 });
    k.cyl(0, 0.02, 0, q, 0.08, { m: 'water', c: 0x1b3a34, s: 'water', col: false });
    for (let i = 0; i < 5; i++) k.cyl((i - 2) * q * 0.44, 0, sin(i * 1.7) * 0.7, 0.62, 0.2, { m: 'stone', c: STONE, wet: 0.7 });
    k.detail(1, () => {
      for (let i = 0; i < 9; i++) {
        const a = k.rand() * TAU,
          e = k.rand.range(0.3, 0.9) * q;
        k.cyl(sin(a) * e, 0.1, cos(a) * e, k.rand.range(0.22, 0.42), 0.012, { m: 'leaf', c: k.rand.pick(GREENS), col: false });
      }
      for (let i = 0; i < 16; i++) {
        const a = 1 + k.rand() * 1.1,
          e = q + k.rand.range(-0.4, 0.2),
          h = k.rand.range(0.9, 1.7);
        k.beam([sin(a) * e, 0, cos(a) * e], [sin(a) * e * 1.03, h, cos(a) * e * 1.03], 0.03, 0.012, { m: 'leaf', c: PAL.leafWarm, an: ANIM.sway });
      }
    });
    k.sphere(0.4, 0.16, q * 0.4, 0.16, { m: 'emit', c: PAL.lampSoft, e: 1.6 });
    k.light(0.4, 0.5, q * 0.4, PAL.lampSoft, 0.7, 9, { shadow: false });
    tree(k, -R * 0.75, -R * 0.2, 6);
  },
  picnic(k, R) {
    life.trestleTable(k, 0, 0, { yaw: 0.4 });
    for (const s of [-1, 1]) life.bench(k, s * 0.2, s * 1.1, { yaw: s > 0 ? PI : 0 });
    life.umbrella(k, 1.8, 0.6, { kind: 'market', c: 0x5f7596 });
    life.rug(k, -2.4, 1.6, { yaw: 0.5, y: 0.02 });
    life.kettle(k, -2, 0.03, 1.9, {});
    life.radio(k, -2.8, 0.03, 1.2, {});
    tree(k, R * 0.6, -R * 0.4, 7, { lit: true });
  },
  stones(k, R) {
    boulder(k, 0, 0, 2.1);
    boulder(k, 1.9, 0.7, 1.3);
    boulder(k, -1.7, 1, 1.5);
    around(k, 4, R * 0.5, R * 0.75, (x, z) => boulder(k, x, z, k.rand.range(0.5, 1)));
    life.sleepingCat(k, R * 0.3, R * 0.4, {});
    flowers(k, -R * 0.4, -R * 0.4, 20, 1.6);
  },
  bees(k, R) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 2.4 - 1.2;
      k.at([sin(a) * R * 0.6, 0, cos(a) * R * 0.6], a, () => life.beehives(k, 0, 0, { n: 3 }));
    }
    around(k, 6, R * 0.2, R * 0.8, (x, z) => flowers(k, x, z, 26, 2));
    tree(k, 0, -R * 0.55, 8);
  },
  bandstand(k, R) {
    // eight posts, a roof you can run over, and room for a small orchestra
    k.cyl(0, 0, 0, 3.6, 0.42, { m: 'wood', c: PAL.none, wet: 0.6 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      k.cyl(sin(a) * 3.2, 0.42, cos(a) * 3.2, 0.08, 2.6, { m: 'paint', c: PAL.cream, f: F.NOWALLRUN });
    }
    k.cyl(0, 3.0, 0, 3.9, 0.16, { m: 'copper', c: 0x9fc0ae, wet: 0.5 });
    k.cone(0, 3.16, 0, 3.8, 1.3, { m: 'copper', c: 0x9fc0ae });
    k.cyl(0, 2.94, 0, 3.5, 0.04, { m: 'emit', c: PAL.lampSoft, e: 1.2, col: false });
    k.light(0, 2.5, 0, PAL.lampSoft, 1.8, 12, { halo: 1.2 });
    life.stool(k, 0.8, 0.5, {});
    k.at([0, 0.42, 0], 0, () => {
      life.stool(k, 0.9, 0.4, {});
      life.stool(k, -0.8, 0.7, {});
      life.radio(k, 0, 0, -0.6, {});
    });
    around(k, 4, R * 0.62, R * 0.8, (x, z) => flowers(k, x, z, 18, 1.4));
    tree(k, R * 0.68, 0, 6.5, { lit: true });
  },
  lookout(k, R, i) {
    k.at([0, 0, 0], 0, () => {
      k.cyl(0, 0, 0, 2.6, 0.5, { m: 'stone', c: STONE, wet: 0.7 });
      k.cyl(0, 0.5, 0, 1.8, 0.5, { m: 'stone', c: STONE, wet: 0.7 });
    });
    life.foldingChair(k, 3.6, 0.6, { yaw: PI });
    life.readingNook(k, -R * 0.5, 0, { yaw: 0.6, sleeper: false });
    around(k, 4, R * 0.55, R * 0.8, (x, z) => tree(k, x, z, k.rand.range(5, 8)));
    if (i === 21) life.noteSpot(k, 'u2', 2.9, -1.4, { yaw: 1 });
  },
  oak(k, R) {
    oak(k, R);
  },
};

/** Two hundred years old and moved in one piece. Ladders up the trunk, a deck in the fork, another one in the crown, and lights that somebody hangs up again every year. */
function oak(k, R) {
  const bark = (o) => ({ m: 'wood', c: 0x9c8872, grime: 0.9, s: 'wood', ...o }),
    r = k.rand,
    limbs = [];
  k.cone(0, -0.5, 0, 4.6, 5, bark());
  k.cyl(0, 0, 0, 2.05, 7, bark({ f: F.NOWALLRUN }));
  k.cyl(0, 7, 0, 1.6, 5, bark({ f: F.NOWALLRUN }));
  k.cyl(0, 12, 0, 1.05, 7, bark({ f: F.NOWALLRUN }));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.3,
      out = 4.4 + r() * 2;
    k.beam([sin(a) * 1.4, 1.4, cos(a) * 1.4], [sin(a) * out, -0.1, cos(a) * out], 0.7, 0.8, bark({ col: true }));
  } // roots, good to run over
  for (let i = 0; i < 9; i++) {
    // limbs: out, then up
    const a = (i / 9) * TAU + r() * 0.3,
      y = 8 + (i % 3) * 2.6,
      L = r.range(8.5, 12.5),
      knee = [sin(a) * L * 0.55, y + 2.2, cos(a) * L * 0.55],
      tip = [sin(a + 0.25) * L, y + r.range(4.5, 8), cos(a + 0.25) * L];
    k.pipe([sin(a) * 0.9, y - 0.8, cos(a) * 0.9], knee, 0.46 - (i % 3) * 0.07, bark());
    k.pipe(knee, tip, 0.27, bark());
    k.pipe(knee, [sin(a - 0.4) * L * 0.86, y + 5.5, cos(a - 0.4) * L * 0.86], 0.17, bark({ col: false }));
    limbs.push([knee, tip, a]);
    k.anchor(knee[0], knee[1] - 0.9, knee[2], 'hook');
    k.cable(knee, [knee[0], knee[1] - 1.7, knee[2]], 0, { n: 1, t: 0.02 });
    life.paperLantern(k, knee[0], knee[1] - 2, knee[2], { r: 0.34, c: i % 3 ? 0xffa14a : 0xff7a3a, i: 0.7 });
  }
  // the crown: a big loose dome of leaves, denser at its edge, open below
  const clear = (x, y, z) => {
    const t = max(0, min(1, ((x + 3.6) * -18.4 + (z - 3) * 15) / 563.6));
    return y < 15.5 || y > 29 || hypot(x + 3.6 + 18.4 * t, z - 3 - 15 * t) > 7.4;
  }; // a gap in the leaves, for the way out
  for (let i = 0; i < 210; i++) {
    const u = 1 - ((i + 0.5) / 210) * 1.18,
      a = i * 2.39996,
      q = Math.sqrt(max(0, 1 - u * u)),
      s = r.range(0.82, 1.04),
      b = r.range(1.9, 3.3),
      x = sin(a) * q * 14.5 * s,
      y = 17.5 + u * 9.2 * s,
      z = cos(a) * q * 14.5 * s;
    if (clear(x, y, z)) k.bush(x, y, z, b, { ry: b * 0.8, c: r.pick(GREENS) });
  }
  // strings of lights from limb to limb, and lamps that light the leaves from inside
  for (let i = 0; i < limbs.length; i++) {
    const [ka, ta] = limbs[i],
      [kb, tb] = limbs[(i + 1) % limbs.length];
    life.stringLights(k, vlerp(ka, ta, 0.6), vlerp(kb, tb, 0.6), 1.5, { every: 0.55, lampEvery: 99, i: 0 });
    if (i % 2 === 0) life.stringLights(k, ka, kb, 1.2, { every: 0.5, lampEvery: 99, i: 0 });
    k.light(ta[0] * 0.78, ta[1] - 1.2, ta[2] * 0.78, i % 2 ? PAL.lampWarm : 0xffb066, 3.4, 15, { shadow: false, halo: 0.6 });
  }
  k.light(0, 21, 0, PAL.lampWarm, 4, 17, { shadow: false });
  k.light(0, 6.5, 4.5, PAL.lampWarm, 2.4, 17, { shadow: false });
  k.light(0, 6.5, -4.5, PAL.lampWarm, 2.4, 17, { shadow: false });
  for (let i = 0; i < 240; i++) {
    const a = r() * TAU,
      u = r.range(-0.3, 0.85),
      q = Math.sqrt(1 - u * u) * 13.8 * r.range(0.75, 1.04);
    k.sphere(sin(a) * q, 17.2 + u * 9, cos(a) * q, 0.065, { m: 'emit', c: r.pick([PAL.lampWarm, 0xffb066, 0xffe0b0]), e: 10 });
  }
  // the way up: a red ladder on the trunk, the lower deck, another ladder, the crow's nest
  const deck = (y, D) => {
    k.cyl(0, y - 0.18, 0, D, 0.18, { m: 'wood', c: PAL.none, wet: 0.6 });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + 0.31;
      k.beam([sin(a) * 1, y - 1.7, cos(a) * 1], [sin(a) * (D - 0.3), y - 0.16, cos(a) * (D - 0.3)], 0.1, 0.12, bark({ lod: 1 }));
    }
  };
  const ladder = (y0, y1, a, d) =>
    k.at([sin(a) * d, y0, cos(a) * d], a, () => {
      k.solid(0, 0, 0, 0.72, y1 - y0, 0.07, { f: F.CLIMB | F.NOWALLRUN, s: 'wood' });
      for (const s of [-1, 1]) k.box(s * 0.27, 0, 0, 0.055, y1 - y0 + 0.1, 0.055, { m: 'runner', c: PAL.vermilion, col: false });
      for (let i = 1; i < (y1 - y0) / 0.42; i++) k.box(0, i * 0.42, 0, 0.5, 0.032, 0.032, { m: 'runner', c: PAL.vermilion, col: false, lod: 1 });
    });
  deck(9.6, 3.15);
  ladder(1.2, 9.4, 0.8, 2.25);
  deck(19, 2.3);
  ladder(9.6, 18.8, 4, 1.72);
  k.at([0, 9.6, 0], 0, () => {
    life.armchair(k, -1.2, 2.2, { yaw: PI, blanket: 0x8a5e50 });
    life.books(k, -2.1, 0, 1.7, { n: 6 });
    life.stormLamp(k, 0.4, 0, 2.6, { i: 0.6 });
  });
  k.at([0, 0, 0], 2.2, () => {
    life.bench(k, 0, 5.8, { yaw: PI });
    life.noteSpot(k, 'u3', 1.4, 5.9, { yaw: PI });
  });
  around(k, 7, R * 0.6, R * 0.86, (x, z) => flowers(k, x, z, 26, 2.2));
}
