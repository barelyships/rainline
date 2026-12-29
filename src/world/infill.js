// The houses in between. The districts are built round their routes, with wide water between the blocks; this fills most of that water the way cities do it:
// a slightly lower house in every gap that has room for one, and an alley of two or three metres on each side. Nothing that was planned by hand is touched:
// the famous canals stay open, no house grows into a way that somebody runs, jumps or slides, and whoever misses a jump now lands on a roof below it.
import { PAL, F, MAT, ANIM } from './kit.js';
import { rng } from '../core/rng.js';
import { house, dress } from './districts/layout.js';
import * as p from './props.js';
import * as life from './props-life.js';
import * as fut from './future.js';

const ALLEY = 2.3,
  LOWEST = 30,
  BIG = 21;
const X0 = -300,
  Z0 = -270,
  NX = 602,
  NZ = 572; // one cell per square metre

/** Water that has to stay water: [x0, x1, z0, z1]. The canals between the districts, Salt Street, the Broadwater, and room around the Spire. */
const CANALS = [
  [-7, 9, 100, 256],
  [96, 118, -258, -46],
  [-118, -109, -48, 178],
  [109, 118, -48, 178],
  [-112, 112, 109, 119],
  [-240, 240, -99, -91],
  [-5, 5, -258, -98],
  [-52, 52, -52, 52],
  [-30, 30, 40, 112],
  [-30, 30, -112, -40],
  [-176, -166, -60, 178],
  [150, 154, -60, 178],
];

/** Houses with a job: the ones from which you jump over to the High Meadow must be as high as its first islands. [x, z, top] */
const STEPS = [
  [-56, -250, 58.6],
  [15, -247, 57.4],
  [63, -248, 58],
  [128, -247, 57],
];

/** What the houses in between look like, by district: walls, windows, how many lights, roofs. */
const STYLE = {
  saltmarket: {
    walls: ['brick', 'brick', 'brickpaint', 'stucco'],
    tints: [0xf3e4d2, 0xd9c3ae, 0xb98f78, 0xc9b79a],
    windows: ['sash', 'pair', 'sash', 'arch'],
    lit: 0.34,
    roofs: ['tar', 'tar', 'gravel'],
  },
  gantries: {
    walls: ['concrete', 'corrugated', 'brick', 'panel'],
    tints: [0xc9b9a4, 0xb58a63, 0xa9a49a, 0xd6c7a4],
    windows: ['loft', 'ribbon', 'loft', 'blank'],
    lit: 0.22,
    roofs: ['gravel', 'tar', 'corrugated'],
  },
  glasshouse: {
    walls: ['stone', 'brick', 'stucco'],
    tints: [0xd8dccf, 0xbfcab4, 0xe3dcc8],
    windows: ['pair', 'sash', 'balcony'],
    lit: 0.32,
    roofs: ['gravel', 'paver', 'tar'],
  },
  lanternway: {
    walls: ['stucco', 'walltile', 'panel', 'concrete'],
    tints: [0xc9b6b4, 0xb9a3b0, 0xd8cfd2, 0xa38a92],
    windows: ['punch', 'balcony', 'slot', 'punch'],
    lit: 0.42,
    roofs: ['tar', 'membrane', 'tar'],
  },
  cisterns: {
    walls: ['walltile', 'stone', 'concrete'],
    tints: [0xdadcd4, 0xc4ccd0, 0xe6dfd0],
    windows: ['arch', 'loft', 'shaft'],
    lit: 0.2,
    roofs: ['membrane', 'gravel'],
  },
  midtown: {
    walls: ['stone', 'panel', 'concrete', 'stone'],
    tints: [0xdedcd6, 0xb9bdbf, 0xcfc8ba, 0x9aa1a6],
    windows: ['office', 'ribbon', 'slot', 'curtain'],
    lit: 0.3,
    roofs: ['membrane', 'gravel', 'tar'],
  },
};
/** Roof furniture that costs little: these roofs are seen from above more often than they are walked on. */
const VENTS = ['cap', 'goose', 'turbine', 'mushroom', 'stub'];
const THINGS = {
  plain: [
    [3.9, 4.2, 'edge', 0.55, (k, x, z, yaw) => p.bulkhead(k, x, z, { yaw, pw: 1, door: k.rand.pick([PAL.oxblood, PAL.navy, PAL.teal, PAL.ochre]) })],
    [0.9, 0.9, 'any', 2, (k, x, z) => p.vent(k, x, z, k.rand.pick(VENTS))],
    [1.7, 1.4, 'edge', 1, (k, x, z, yaw) => p.condenser(k, x, z, { yaw })],
    [4.4, 2.4, 'any', 0.5, (k, x, z, yaw) => p.skylight(k, x, z, { yaw, pw: 1, glow: 0.6 })],
    [4.8, 2.6, 'any', 0.45, (k, x, z, yaw) => p.airHandler(k, x, z, { yaw, w: 3.4, h: 1.3 })],
    [2, 1.3, 'edge', 0.6, (k, x, z, yaw) => p.chimney(k, x, z, { yaw, h: 2.2, pots: 2 })],
  ],
  homely: [
    [5.6, 2.6, 'any', 0.6, (k, x, z, yaw) => life.washing(k, x, z, { yaw, w: 4.4, lamp: false })],
    [2.4, 1, 'edge', 1, (k, x, z, yaw) => life.pots(k, x, z, { yaw })],
    [2.8, 1.4, 'any', 0.7, (k, x, z, yaw) => life.raisedBed(k, x, z, { yaw, crop: k.rand.pick(['tomato', 'salad', 'beans']) })],
    [0.9, 0.9, 'any', 2, (k, x, z) => p.vent(k, x, z, k.rand.pick(VENTS))],
    [1.7, 1.1, 'edge', 0.6, (k, x, z) => life.waterButt(k, x, z, {})],
  ],
  tank: [
    [5, 5, 'corner', 1, (k, x, z) => p.waterTower(k, x, z, { kind: k.rand.pick(['cedar', 'cedar', 'steel']), yaw: k.rand.range(0.1, 0.8) })],
    [0.9, 0.9, 'any', 2, (k, x, z) => p.vent(k, x, z, k.rand.pick(VENTS))],
  ],
  modern: [
    [5, 3.6, 'any', 0.6, (k, x, z, yaw) => fut.pvCanopy(k, x, z, { yaw, w: 4.8, pw: 1 })],
    [6, 1.2, 'any', 0.6, (k, x, z, yaw) => fut.heatPump(k, x, z, { yaw, n: 3 })],
    [1.7, 1.4, 'edge', 1, (k, x, z, yaw) => p.condenser(k, x, z, { yaw })],
    [2.2, 2.2, 'corner', 0.4, (k, x, z) => fut.antennaMast(k, x, z, { h: 9, pw: 1 })],
  ],
};

/** areas: [{ id, rects }] in which houses may be added. Returns how many there are. */
export function infill(k, areas) {
  const taken = new Uint8Array(NX * NZ).fill(1),
    wall = new Uint8Array(NX * NZ),
    sky = new Float32Array(NX * NZ).fill(99),
    near = new Uint8Array(NX * NZ),
    sum = new Int32Array((NX + 1) * (NZ + 1));
  const each = (x0, x1, z0, z1, fn) => {
    for (let j = Math.max(0, Math.floor(z0 - Z0)); j < Math.min(NZ, Math.ceil(z1 - Z0)); j++)
      for (let i = Math.max(0, Math.floor(x0 - X0)); i < Math.min(NX, Math.ceil(x1 - X0)); i++) fn(j * NX + i);
  };
  for (const { rects } of areas)
    for (const [x0, x1, z0, z1] of rects)
      each(x0 + 1, x1 - 1, z0 + 1, z1 - 1, (o) => {
        taken[o] = 0;
      });
  for (const [x0, x1, z0, z1] of CANALS)
    each(x0, x1, z0, z1, (o) => {
      taken[o] = 1;
    });

  // what stands here, and what hangs overhead
  for (const { p: c, q, k: s, m } of k.inst) {
    const [x, y, z, w] = q,
      hx = Math.abs(1 - 2 * (y * y + z * z)) * s[0] + Math.abs(2 * (x * y - z * w)) * s[1] + Math.abs(2 * (x * z + y * w)) * s[2],
      hy = Math.abs(2 * (x * y + z * w)) * s[0] + Math.abs(1 - 2 * (x * x + z * z)) * s[1] + Math.abs(2 * (y * z - x * w)) * s[2],
      hz = Math.abs(2 * (x * z - y * w)) * s[0] + Math.abs(2 * (y * z + x * w)) * s[1] + Math.abs(1 - 2 * (x * x + y * y)) * s[2];
    const low = c[1] - hy / 2,
      high = c[1] + hy / 2;
    if (m === MAT.water || high < 6 || low > 90) continue;
    const box = (e) => [c[0] - hx / 2 - e, c[0] + hx / 2 + e, c[2] - hz / 2 - e, c[2] + hz / 2 + e];
    if (low < 8 && high > 25 && Math.max(hx, hz) > 3) {
      each(...box(ALLEY), (o) => {
        taken[o] = 1;
      });
      each(...box(0), (o) => {
        wall[o] = 1;
      });
    } else if (low < 20)
      each(...box(0.5), (o) => {
        taken[o] = 1;
      });
    else
      each(...box(0.3), (o) => {
        if (low < sky[o]) sky[o] = low;
      });
  }
  // where people go: the feet need three metres of air below them, and a hanging body even more
  const along = (a, b, below, wide) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) * 1.5) + 1;
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        x = a[0] + (b[0] - a[0]) * t,
        z = a[2] + (b[2] - a[2]) * t,
        y = Math.min(a[1], b[1]) - below;
      each(x - wide, x + wide, z - wide, z + wide, (o) => {
        near[o] = 1;
        if (y < sky[o]) sky[o] = y;
      });
    }
  };
  for (const pts of Object.values(k.paths)) for (let i = 1; i < pts.length; i++) along(pts[i - 1], pts[i], 1, 2);
  for (const { a, b, sag } of k.ziplines) along(a, b, 3 + sag, 1.5);
  for (const { p: c, r } of k.updrafts)
    each(c[0] - r - 2, c[0] + r + 2, c[2] - r - 2, c[2] + r + 2, (o) => {
      taken[o] = 1;
    });
  for (const { p: c } of k.anchors)
    each(c[0] - 3, c[0] + 3, c[2] - 3, c[2] + 3, (o) => {
      near[o] = 1;
      if (c[1] - 9 < sky[o]) sky[o] = c[1] - 9;
    });
  for (const { p: c } of Object.values(k.marks))
    each(c[0] - 3, c[0] + 3, c[2] - 3, c[2] + 3, (o) => {
      if (c[1] - 4 < sky[o]) sky[o] = c[1] - 4;
    }); // nobody builds in front of a camera

  const count = () => {
    for (let j = 0; j < NZ; j++)
      for (let i = 0, row = 0; i < NX; i++) {
        row += taken[j * NX + i];
        sum[(j + 1) * (NX + 1) + i + 1] = sum[j * (NX + 1) + i + 1] + row;
      }
  };
  const free = (i, j, w, d) =>
    i >= 0 &&
    j >= 0 &&
    i + w <= NX &&
    j + d <= NZ &&
    sum[(j + d) * (NX + 1) + i + w] - sum[j * (NX + 1) + i + w] - sum[(j + d) * (NX + 1) + i] + sum[j * (NX + 1) + i] === 0;
  const r = rng('in between'),
    plots = [],
    SIZES = [
      [17, 15],
      [15, 17],
      [14, 12],
      [12, 14],
      [17, 9],
      [9, 17],
      [11, 9],
      [9, 11],
      [13, 7],
      [7, 13],
      [8, 7],
      [7, 8],
      [12, 5],
      [5, 12],
      [6, 6],
    ];
  count();
  for (const [w0, d0] of SIZES)
    for (let j = 0; j + d0 < NZ; j++)
      for (let i = 0; i + w0 < NX; i++) {
        if (taken[j * NX + i] || !free(i, j, w0, d0)) continue;
        // fill the gap to the alleys on all sides
        let [a, b, w, d] = [i, j, w0, d0];
        for (let more = true; more;) {
          more = false;
          if (w < BIG && free(a, b, w + 1, d)) {
            w++;
            more = true;
          }
          if (d < BIG && free(a, b, w, d + 1)) {
            d++;
            more = true;
          }
          if (w < BIG && free(a - 1, b, w + 1, d)) {
            a--;
            w++;
            more = true;
          }
          if (d < BIG && free(a, b - 1, w, d + 1)) {
            b--;
            d++;
            more = true;
          }
        }
        let roof = 99,
          busy = 0;
        each(X0 + a, X0 + a + w, Z0 + b, Z0 + b + d, (o) => {
          if (sky[o] < roof) roof = sky[o];
          busy |= near[o];
        });
        each(X0 + a - ALLEY, X0 + a + w + ALLEY, Z0 + b - ALLEY, Z0 + b + d + ALLEY, (o) => {
          taken[o] = 1;
        });
        count();
        if (roof - 2.4 >= LOWEST) plots.push({ x0: X0 + a, x1: X0 + a + w, z0: Z0 + b, z1: Z0 + b + d, most: roof - 2.4, busy });
      }

  const districtOf = (x, z) => areas.find(({ rects }) => rects.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1))?.id,
    was = { district: k.district, rand: k.rand };
  const old = k.roofs.filter((q) => q.top < 80);
  let n = 0;
  for (const { x0, x1, z0, z1, most, busy } of plots) {
    const x = (x0 + x1) / 2,
      z = (z0 + z1) / 2,
      id = districtOf(x, z),
      style = STYLE[id];
    if (!style) continue;
    const beside = old.filter((q) => Math.abs(q.x - x) < (q.w + x1 - x0) / 2 + 9 && Math.abs(q.z - z) < (q.d + z1 - z0) / 2 + 9).map((q) => q.top);
    if (!beside.length) continue;
    const lowest = Math.min(...beside),
      u = r(),
      tall = !busy && most > 80 && u < 0.2;
    const top =
        Math.round(Math.min(most, tall ? Math.max(...beside) + r.range(3, 9) : lowest - (u < 0.8 ? r.range(1.5, 6) : r.range(7, 12))) * 10) / 10,
      step = STEPS.find(([sx, sz]) => sx > x0 && sx < x1 && sz > z0 && sz < z1);
    if (top < LOWEST && !step) continue;
    k.district = id;
    k.rand = rng(`between ${n}`);
    const b = house(k, null, [x0, x1], [z0, z1], step ? step[2] : top, {
      name: `${id}-between-${n}`,
      wall: r.pick(style.walls),
      color: r.pick(style.tints),
      style: r.pick(style.windows),
      lit: style.lit * r.range(0.6, 1.3),
      roof: r.pick(style.roofs),
      wet: r.range(0.4, 0.9),
      parapet: step ? 0.35 : r.chance(0.75) ? 0.9 : 0.35,
      sd: r(),
    });
    dress(
      k,
      b,
      {},
      THINGS[
        id === 'midtown' || id === 'cisterns'
          ? r.pick(['plain', 'modern', 'plain'])
          : id === 'glasshouse'
            ? r.pick(['homely', 'plain', 'homely'])
            : r.pick(['plain', 'homely', 'tank', 'plain'])
      ],
      {},
    );
    alleys(k, b, wall, r);
    n++;
  }
  Object.assign(k, was);
  return n;
}

/** What hangs between two houses that stand close together: washing, wires, a lamp, the boxes that cool somebody's kitchen, and a pipe you can climb. */
function alleys(k, b, wall, r) {
  const at = (x, z) => wall[Math.floor(z - Z0) * NX + Math.floor(x - X0)];
  for (const [side, ox, oz] of [
    ['e', 1, 0],
    ['w', -1, 0],
    ['s', 0, 1],
    ['n', 0, -1],
  ]) {
    const L = ox ? b.z1 - b.z0 : b.x1 - b.x0,
      u = (ox ? b.z0 : b.x0) + L * r.range(0.25, 0.75),
      x = ox > 0 ? b.x1 : ox < 0 ? b.x0 : u,
      z = oz > 0 ? b.z1 : oz < 0 ? b.z0 : u;
    let gap = 0;
    while (gap < 7 && !at(x + ox * (gap + 0.5), z + oz * (gap + 0.5))) gap += 1;
    if (gap >= 7) gap = 0; // open water on this side
    const y = b.top - r.range(4, 13),
      to = [x + ox * gap, y + r.range(-0.4, 0.4), z + oz * gap],
      q = r();
    k.detail(1, () => {
      if (gap > 1.5 && q < 0.4) life.washLine(k, [x, y, z], to, { fill: 0.8, sag: 0.1 });
      else if (gap > 1.5 && q < 0.6)
        for (let i = 0; i < 3; i++)
          k.cable([x + oz * i * 0.3, y + i * 0.2, z + ox * i * 0.3], [to[0] + oz * i * 0.3, to[1] + i * 0.35, to[2] + ox * i * 0.3], 0.3, {});
      b.wall(side, u + (L > 8 ? 2.4 : 0), y - 1.5, () => p.splitUnit(k, 0, 0, 0, { brackets: true }));
    });
    if (r.chance(0.3))
      b.wall(side, u, b.top - r.range(3, 5), () =>
        p.wallLamp(k, 0, 0, 0, { c: r.pick([PAL.sodium, PAL.lampWarm, PAL.tube]), i: 1.1, r: 10, pw: r.chance(0.3) ? 0 : 1 }),
      );
    if (r.chance(0.55))
      b.wall(side, u - (L > 8 ? 2.6 : 0), Math.max(18, b.top - 24), () => {
        // red, so that somebody who fell knows how to get back up
        const h = b.top - Math.max(18, b.top - 24) + 0.5;
        k.solid(0, 0, 0.1, 0.72, h, 0.12, { f: F.CLIMB | F.NOWALLRUN, s: 'metal' });
        k.pipe([0, 0, 0.1], [0, h, 0.1], 0.07, { m: 'runner', c: PAL.vermilion, col: false });
        k.detail(1, () => {
          for (let i = 0; i < h; i += 1.6) k.box(0, i, 0.06, 0.24, 0.06, 0.12, { m: 'galv', c: PAL.none, col: false });
        });
      });
  }
}
