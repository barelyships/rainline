// Preview of the trains, drones and boats over a plain city with the real ring line in it, or over the real one with --area all.
// --area bench leaves out most of the city: enough to look at the vehicles themselves, and much quicker.
//   node tools/shot.mjs --entry tools/lookdev/traffic-main.js --list shots.json
//   shots.json: [{ "view": "roof", "at": [10, 0, -10, -20], "size": [480, 270], "cols": 2 }]
// time: seconds, or s: where on the track the middle of the first train should be (metres north of the station), or at: a list of s, drawn as a strip.
// drone: n / boat: n looks at one of them from `back` metres behind (default 6), `up` metres above and `side` metres to its left.
import { Kit, PAL } from '../../src/world/kit.js';
import { build as city } from '../../src/world/city.js';
import { build as spire } from '../../src/world/districts/spire.js';
import { ringLine, supertall } from '../../src/world/future.js';
import * as P from '../../src/world/props.js';
import { rng } from '../../src/core/rng.js';
import { Traffic } from '../../src/game/traffic.js';
import { TrafficView } from '../../src/render/traffic.js';
import { preview } from './preview.js';

/** Blocks and streets like the ones the level authors build: old houses with full roofs, a few avenues, towers at the back. */
function blocks(k, bench) {
  const r = rng('traffic preview');
  k.district = 'preview';
  const styles = ['sash', 'pair', 'punch', 'office', 'hotel', 'loft', 'arch', 'ribbon'],
    walls = ['brick', 'brick', 'stucco', 'stone', 'panel', 'brickpaint'];
  for (let i = -9; i <= 9; i++)
    for (let j = -9; j <= 9; j++) {
      const slim = i % 3 === 0 || j % 3 === 0 ? 7 : 0,
        x = i * 31 + r.range(-1.5, 1.5),
        z = j * 31 + r.range(-1.5, 1.5),
        ring = Math.min(Math.abs(Math.abs(x) - 113), Math.abs(z - 115), Math.abs(z + 95));
      if (Math.hypot(x, z) < 62 || (bench && (i > -1 || Math.abs(j) > 5))) continue;
      const w = r.range(18, 24) - slim,
        d = r.range(18, 24) - slim;
      if (ring > 24 && r.chance(0.035)) {
        supertall(k, { x, z, w: 24, d: 24, top: r.range(150, 230), kind: r.pick(['taper', 'twist', 'cells', 'bundle']), seed: r.int(1, 99) });
        continue;
      }
      const b = k.building({
        x,
        z,
        w,
        d,
        top: ring < 16 ? r.range(48, 74) : r.range(44, 82),
        style: r.pick(styles),
        wall: r.pick(walls),
        color: r.pick([PAL.none, PAL.warmTint, PAL.sootTint, PAL.sand]),
        lit: r.range(0.2, 0.5),
        roof: r.pick(['tar', 'tar', 'gravel', 'membrane']),
        wet: r.range(0.55, 0.9),
      });
      if (Math.hypot(bench ? x + 100 : x - 100, z - 40) < (bench ? 45 : 130))
        b.on(() => {
          // roofs that somebody will look at
          P.bulkhead(k, -b.w * 0.22, b.d * 0.12, { yaw: r.int(0, 3) * 1.57, lit: r.chance(0.6) });
          if (r.chance(0.55)) P.waterTower(k, b.w * 0.24, -b.d * 0.22, { r: r.range(1.5, 2.1), h: r.range(2.8, 3.8), yaw: r() * 3 });
          P.airHandler(k, b.w * 0.18, b.d * 0.24, { yaw: r.int(0, 1) * 1.57 });
          if (r.chance(0.5)) P.chimney(k, -b.w * 0.36, -b.d * 0.3);
          P.vent(k, 0, -b.d * 0.36, 'turbine');
          if (r.chance(0.4)) P.poleLamp(k, b.w * 0.05, -b.d * 0.42, { yaw: r() * 6 });
          if (r.chance(0.4)) P.condenser(k, -b.w * 0.05, b.d * 0.38);
        });
    }
  spire(k);
  for (let i = 0; i < 420; i++) {
    const a = r() * 6.283,
      d = 330 + Math.pow(r(), 0.8) * 520,
      w = r.range(15, 32),
      top = r.range(24, 48) + Math.pow(r(), 2.4) * 140;
    k.box(Math.cos(a) * d, -6, Math.sin(a) * d, w, top + 6, r.range(15, 32), {
      m: 'facade',
      c: r.pick([PAL.none, PAL.warmTint, PAL.sootTint, PAL.pale]),
      a: r.pick([0, 0, 1, 2, 4, 5, 10, 13, 3]),
      e: r.pick([2, 2, 3, 5, 4, 1]),
      b: r.int(45, 110),
      yaw: r.chance(0.25) ? r() * 1.5 : 0,
      col: false,
    });
  }
  k.box(0, -1, 0, 4000, 1, 4000, { m: 'water', c: 0x16262e, col: false });
}

const kit = new Kit('traffic'),
  area = new URLSearchParams(location.search).get('area');
if (area && area !== 'bench') city(kit, { only: area === 'all' ? null : [area] });
else blocks(kit, area === 'bench');
ringLine(kit);
let traffic = new Traffic(kit),
  view = new TrafficView(traffic, kit);
kit.view('roof', [98, 63.7, 40], [112, 95, 4]);
kit.view('level', [104.5, 93.9, 46], [113, 94.2, 10]);
kit.view('below', [97, 50, 34], [113, 93, 6]);
kit.view('platform', [118.2, 94.66, 16], [113.4, 94.1, -4]);
kit.view('deck', [113, 93.66, 30], [113, 94, -30]);
kit.view('far', [60, 72, 190], [70, 86, 100]);
kit.view('west', [-122, 94.4, 34], [-113, 94.1, 8]);
kit.view('west roof', [-97, 64, 46], [-112, 94, 12]);
kit.view('ride', [113, 98.3, 6], [113, 95, -40]);
await preview(kit);
const rl = window.__rl,
  still = rl.still,
  { R } = rl;
R.world.add(view.world);
R.fx.add(view.air);

/** The moment at which the middle of the first train is s metres past the station. */
function when(s) {
  const L = traffic.track.length,
    set = traffic.pose();
  s = ((s % L) + L) % L;
  let lo = 0,
    hi = traffic.lapTime;
  for (let i = 0; i < 40; i++) {
    const t = (lo + hi) / 2;
    traffic.at(t, set);
    if (set.trains[0].s < s) lo = t;
    else hi = t;
  }
  return lo;
}

/** One picture. Everything preview.js understands, plus the options described at the top. */
function shot(o) {
  const t = o.s !== undefined ? when(o.s) : (o.time ?? 12.4),
    q = { ...o, time: t };
  traffic.step(t);
  const it = o.drone !== undefined ? traffic.drones[o.drone] : o.boat !== undefined ? traffic.boats[o.boat] : null;
  if (it) {
    const [dx, , dz] = it.dir,
      b = o.back ?? 6,
      u = o.up ?? 1.2,
      l = o.side ?? 2;
    delete q.view;
    q.pos = [it.p[0] - dx * b + dz * l, it.p[1] + u, it.p[2] - dz * b - dx * l];
    q.look = [it.p[0], it.p[1] + (o.aim ?? 0), it.p[2]];
  }
  const p = q.pos ?? kit.marks[q.view].p;
  view.update(t, 1 / 60, { x: p[0], y: p[1], z: p[2] });
  return still(q);
}
rl.still = (o) => {
  if (!o.at) return shot(o);
  const cols = o.cols ?? 2,
    [w, h] = o.size ?? [480, 270],
    sheet = document.createElement('canvas'),
    g = sheet.getContext('2d');
  sheet.width = cols * w;
  sheet.height = Math.ceil(o.at.length / cols) * h;
  R.resize(w, h, 1);
  o.at.forEach((s, i) => {
    shot({ ...o, at: undefined, ...(o.clock ? { time: s } : { s }) });
    g.drawImage(document.getElementById('game'), (i % cols) * w, Math.floor(i / cols) * h);
  });
  R.resize(innerWidth, innerHeight, 1);
  return sheet.toDataURL('image/png');
};
/** Lets a live-reload tool put newer versions in place. */
rl.swap = (t, v) => {
  rl.traffic = traffic = t;
  rl.view = view = v;
};
rl.swap(traffic, view);
