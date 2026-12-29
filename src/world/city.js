// The master plan. Each area is hand-built in districts/*.js inside its own bounds; this file fits them together and adds the far skyline.
import { PAL, FACADE, MAT, ANIM, F } from './kit.js';
import { rng } from '../core/rng.js';
import { waterTower } from './props.js';
import { ringLine, supertallFar, TOWERS } from './future.js';
import * as saltmarket from './districts/saltmarket.js';
import * as gantries from './districts/gantries.js';
import * as glasshouse from './districts/glasshouse.js';
import * as lanternway from './districts/lanternway.js';
import * as cisterns from './districts/cisterns.js';
import * as midtown from './districts/midtown.js';
import * as spire from './districts/spire.js';
import * as bridge from './districts/bridge.js';
import * as meadow from './districts/meadow.js';
import { runs } from './districts/runs.js';
import { infill } from './infill.js';

/** lantern: roughly where the area's lantern burns, used only while the area is stand-in massing. rects: [x0, x1, z0, z1] in metres; an area may consist of several. Nothing an area builds may cross them (cables and signs may, by a metre or two). */
export const AREAS = {
  saltmarket: { title: 'Saltmarket', rects: [[-92, 92, 118, 288]], accent: PAL.vermilion, lantern: [8, 57, 150], build: saltmarket.build },
  gantries: { title: 'The Gantries', rects: [[-290, -116, -48, 178]], accent: PAL.amber, lantern: [-205, 85, 85], build: gantries.build },
  glasshouse: {
    title: 'Glasshouse Hill',
    rects: [
      [-236, -4, -258, -98],
      [-236, -116, -98, -58],
    ],
    accent: PAL.green,
    lantern: [-140, 73, -178],
    build: glasshouse.build,
  },
  lanternway: {
    title: 'Lanternway',
    rects: [
      [4, 236, -258, -98],
      [116, 236, -98, -58],
    ],
    accent: PAL.red,
    lantern: [140, 69, -180],
    build: lanternway.build,
  },
  cisterns: { title: 'The Cisterns', rects: [[116, 290, -48, 178]], accent: PAL.teal, lantern: [205, 65, 85], build: cisterns.build },
  meadow: { title: 'The High Meadow', rects: [[-112, 114, -414, -260]], accent: PAL.leafWarm, build: meadow.build },
  bridge: { title: 'The Old Bridge', rects: [[93, 476, 210, 270]], accent: PAL.lampSoft, build: bridge.build },
  midtown: { title: 'Midtown', rects: [[-110, 110, -92, 112]], accent: PAL.white, build: midtown.build },
  spire: { title: 'The Spire', rects: [[-44, 44, -44, 44]], accent: PAL.lampSoft, build: spire.build },
};

/**
 * Where routes cross from one area into the next. On BOTH sides a roof edge must come within 3 m of this point, at this height give or take 2 m
 * (the side you usually come from may be up to 4 m higher), so that every border can be crossed with a running jump.
 */
export const GATES = [
  { between: ['saltmarket', 'midtown'], p: [-22, 115], y: 50 },
  { between: ['saltmarket', 'midtown'], p: [46, 115], y: 54 },
  { between: ['saltmarket', 'gantries'], p: [-104, 160], y: 50 },
  { between: ['saltmarket', 'cisterns'], p: [104, 160], y: 48 },
  { between: ['gantries', 'midtown'], p: [-113, 62], y: 58 },
  { between: ['gantries', 'glasshouse'], p: [-180, -53], y: 60 },
  { between: ['glasshouse', 'midtown'], p: [-62, -95], y: 60 },
  { between: ['glasshouse', 'lanternway'], p: [0, -180], y: 58 },
  { between: ['lanternway', 'midtown'], p: [62, -95], y: 58 },
  { between: ['lanternway', 'cisterns'], p: [180, -53], y: 56 },
  { between: ['cisterns', 'midtown'], p: [113, 62], y: 54 },
  { between: ['midtown', 'spire'], p: [0, 46], y: 52 },
  { between: ['midtown', 'spire'], p: [46, 0], y: 54 },
  { between: ['midtown', 'spire'], p: [0, -46], y: 56 },
  { between: ['midtown', 'spire'], p: [-46, 0], y: 54 },
];

/** Builds the city, or only some areas of it (the rest becomes plain massing so that previews still have a skyline). */
export function build(k, o) {
  for (const _ of building(k, o));
}
/** The same with a pause after every part, for a loading screen that has to keep moving. */
export function* building(k, { only = null } = {}) {
  k.areas = Object.entries(AREAS).map(([id, { title, rects }]) => ({ id, title, rects }));
  for (const [name, a] of Object.entries(AREAS)) {
    k.district = name;
    k.accent = a.accent;
    k.rand = rng(name);
    const from = k.colliders.length;
    if (!only || only.includes(name) || name === 'spire') a.build(k);
    else massing(k, a, name);
    // nobody climbs the Spire by hand before it is awake; the director takes this off again (see _gates)
    if (name === 'spire') {
      k.asleep = [];
      for (let i = from; i < k.colliders.length; i++) if (k.colliders[i].p[1] > 100) k.asleep.push(i);
    }
    yield;
  }
  k.district = 'ring';
  k.accent = PAL.lampSoft;
  k.rand = rng('ring');
  ringLine(k);
  k.district = 'runs';
  k.rand = rng('runs');
  runs(k, (id) => !only || only.includes(id));
  yield;
  infill(
    k,
    k.areas.filter(({ id }) => !['spire', 'meadow', 'bridge'].includes(id) && (!only || only.includes(id))),
  );
  yield;
  k.district = 'skyline';
  k.rand = rng('skyline');
  skyline(k);
  k.box(0, -1, 0, 4000, 1, 4000, { m: 'water', c: 0x16262e, col: false });
}

const inside = (x, z, m = 0) =>
  Object.values(AREAS).some((a) => a.rects.some(([x0, x1, z0, z1]) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m));

/** Anonymous buildings, and the lantern, standing in for an area that is not being built right now. Enough to play the whole game in a test. */
function massing(k, a, name) {
  const r = k.rand;
  for (const [x0, x1, z0, z1] of a.rects)
    for (let x = x0 + 14; x < x1 - 8; x += 30)
      for (let z = z0 + 14; z < z1 - 8; z += 30) {
        if (Math.hypot(x, z) < 62) continue;
        k.building({
          x: x + r.range(-3, 3),
          z: z + r.range(-3, 3),
          w: r.range(17, 24),
          d: r.range(17, 24),
          top: r.range(42, 74),
          style: r.pick(['sash', 'pair', 'punch', 'office', 'hotel']),
          wall: r.pick(['brick', 'stucco', 'stone', 'panel']),
          color: r.pick([PAL.none, PAL.warmTint, PAL.sootTint]),
          lit: 0.3,
        });
      }
  if (a.lantern) {
    // on the nearest roof, at the height of a person
    const [x, , z] = a.lantern,
      near = k.roofs.filter((q) => q.district === name).sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0];
    k.lantern(name, near.x, near.top + 1.6, near.z, PAL.lampSoft, 130);
    k.light(near.x, near.top + 2, near.z, PAL.lampWarm, 2, 14, { pw: 1 });
  }
  if (name === 'saltmarket') {
    const s = k.roofs.filter((q) => q.district === name).sort((p, q) => q.z - p.z)[0];
    k.spawn('start', s.x, s.top, s.z, 0);
  }
}

/** Everything beyond the playable city: a few hundred towers that dissolve into the rain. No colliders. */
function skyline(k) {
  const r = k.rand,
    walls = ['brick', 'brick', 'stucco', 'stone', 'panel', 'concrete'],
    styles = ['sash', 'sash', 'pair', 'ribbon', 'punch', 'loft', 'office', 'hotel', 'curtain', 'slot'];
  for (let i = 0; i < 620; i++) {
    const a = r() * Math.PI * 2,
      d = 255 + Math.pow(r(), 0.8) * 620,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d;
    if (inside(x, z, 20)) continue;
    const w = r.range(15, 34),
      dd = r.range(15, 34),
      tall = Math.pow(r(), 2.4),
      top = r.range(24, 48) + tall * 130,
      yaw = r.chance(0.25) ? r() * 1.5 : 0,
      wall = r.pick(walls),
      style = r.pick(styles),
      c = r.pick([0x9a968f, 0x8f877c, PAL.sootTint, 0x9c9078, 0x84898e]);
    if (tall > 0.3 && r.chance(0.5)) {
      supertallFar(k, { x, z, w: r.range(20, 30), d: r.range(20, 30), top: 120 + tall * 130, kind: r.pick(TOWERS), yaw, lit: 0.12 });
      continue;
    } // the new city, all the way to the horizon
    k.at([x, 0, z], yaw, () => {
      k.box(0, -6, 0, w, top + 6, dd, { m: 'facade', c, a: FACADE[style], e: MAT[wall], b: r.int(45, 110), col: false });
      if (tall > 0.25) {
        const s = r.range(0.45, 0.75);
        k.box(0, top, 0, w * s, top * 0.22, dd * s, { m: 'facade', c, a: FACADE[style], e: MAT[wall], b: r.int(45, 110), col: false });
        if (r.chance(0.6)) {
          k.box(0, top * 1.22, 0, 0.5, 12, 0.5, { m: 'rust', col: false });
          k.sphere(0, top * 1.22 + 12, 0, 0.4, { m: 'emit', c: 0xff2a1a, e: 7, an: ANIM.blink });
        }
      } else {
        k.box(w * 0.2, top, -dd * 0.15, w * 0.35, r.range(2.6, 5), dd * 0.35, { m: wall, c: PAL.sootTint, col: false });
        if (r.chance(0.4) && d < 420) k.at([-w * 0.25, top, dd * 0.2], 0, () => waterTower(k, 0, 0, { yaw: r() * 3 }));
      }
    });
  }
}
