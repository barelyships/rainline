// Preview of everything that glows, flies or splashes, over the look-dev block and without the game.
//   node tools/shot.mjs --entry tools/lookdev/fx-main.js --list shots.json
//   shots.json: [{ "scene": "tether", "at": [0.05, 0.2, 1.1], "cell": [480, 270], "cols": 3, "out": "x.png" }]
// Every shot replays its scene from zero at 60 steps a second and draws the moments in `at`, tiled into one picture.
import { Kit, PAL } from '../../src/world/kit.js';
import { build } from '../../src/world/lookdev.js';
import { CollisionWorld } from '../../src/world/collision.js';
import { Renderer } from '../../src/render/renderer.js';
import { G } from '../../src/render/common.js';
import { Weather } from '../../src/game/weather.js';
import { Bus } from '../../src/core/events.js';
import { qLook, qRot, vsub, vadd, clamp } from '../../src/core/m.js';
import { Effects } from '../../src/render/effects.js';

/** The block, its renderer and its weather. Raising them takes a while, so a page that runs this file again keeps the ones it has. */
async function open() {
  const kit = new Kit(),
    canvas = document.getElementById('game');
  build(kit);
  furnish(kit);
  const R = new Renderer(canvas, new URLSearchParams(location.search).get('q') || 'high');
  R.resize(innerWidth, innerHeight, 1);
  await R.build(kit);
  return { kit, canvas, R, W: new Weather(null), world: new CollisionWorld(kit.colliders) };
}
let kit, canvas, R, W, world;

/** What the look-dev block lacks: lanterns, rings to catch, steam, rising air, notes. */
function furnish(k) {
  k.lantern('saltmarket', -4, 48.3, 204, 0xffc48c);
  k.lantern('gantries', 5, 85.4, 128, 0xffc48c);
  k.lantern('cisterns', -60, 77, 60, 0xffc48c);
  for (const { p } of k.lanterns) k.light(p[0], p[1], p[2], PAL.lampWarm, 2.6, 20, { pw: 1, halo: 0 });
  k.box(0, 321.4, 0, 17, 0.6, 17, { m: 'paver', c: PAL.pale, wet: 0.35 });
  for (const [x, z, w, d] of [
    [0, -8.3, 17, 0.4],
    [0, 8.3, 17, 0.4],
    [-8.3, 0, 0.4, 16.2],
    [8.3, 0, 0.4, 16.2],
  ]) {
    k.box(x, 322, z, w, 0.62, d, { m: 'stone', c: PAL.pale });
    k.box(x, 322.62, z, w + 0.1, 0.07, d + 0.1, { m: 'stone', c: PAL.sand, col: false });
  }
  k.view('wren', [-2.1, 322, 2.1], [-9, 322, 9.1]);
  k.steamVent(0.2, 46.95, 191.8, 0.22, 4.2, 1);
  k.steamVent(-7.2, 47.1, 189.6, 0.14, 2.6, 0.8);
  k.steamVent(8.8, 47.9, 206.6, 0.5, 6, 1);
  k.updraft(-9, 46.1, 192, 1.7, 14, 15);
  k.note('s1', -10.1, 47.45, 208.7);
  k.note('s2', 6, 47.6, 199);
}

/** Stands in for the runner: the same fields the real one shows to the rest of the game. */
class Puppet {
  constructor(p, look) {
    this.world = world;
    this.pos = { x: p[0], y: p[1], z: p[2] };
    this.prev = { ...this.pos };
    this.vel = { x: 0, y: 0, z: 0 };
    this.speed = 0;
    this.eyeH = 1.66;
    this.state = 'ground';
    this.grounded = true;
    this.surf = 'membrane';
    this.wall = null;
    this.flow = 0;
    this.range = 45;
    this.tether = { on: false, x: 0, y: 0, z: 0, t: 0, len: 0, node: null };
    this.aim = { ok: false, x: 0, y: 0, z: 0, dist: 0, node: null, surf: '' };
    this.look = look ?? [0, 0, -1];
  }
  get eye() {
    return [this.pos.x, this.pos.y + this.eyeH, this.pos.z];
  }
}

/** Moves a puppet along a straight line and gives it that velocity. */
const glide = (who, from, v, t) => {
  who.pos = { x: from[0] + v[0] * t, y: from[1] + v[1] * t, z: from[2] + v[2] * t };
  who.vel = { x: v[0], y: v[1], z: v[2] };
  who.speed = Math.hypot(v[0], v[2]);
  who.look = [who.pos.x + v[0] * 2, who.pos.y + who.eyeH - 0.35, who.pos.z + v[2] * 2];
};

const SCENES = {
  /** The end: walking up to the table from behind. `walk`: how far along (0..1). */
  finale: {
    above: 1,
    make: (o) => {
      const w = new Puppet([1.6, 322, -2.6], [-6, 323.4, 5.2]);
      w.o = o;
      return w;
    },
    step(who, t) {
      const k = who.o.walk ?? 0;
      who.pos = { x: 3.4 - 3.4 * k, y: 322, z: -4.2 + 3.4 * k };
    },
  },
  /** The swift by itself. `pose`: 'perch' on the parapet or 'fly' past in a wide turn; the camera stays `off` metres from it. */
  swift: {
    make: (o) => {
      const w = new Puppet([2, 46.02, 200]);
      w.o = o;
      return w;
    },
    step(who, t, dt, bus, fx) {
      const g = fx.guide.out,
        fly = who.o.pose !== 'perch',
        a = 1.0 - t * 1.15,
        R = 7;
      fx.guide.update = () => g;
      g.chirp = who.o.chirp ? t % 2 : 9;
      g.since = t;
      if (fly) {
        g.p = [2 + Math.cos(a) * R, 48.0 + Math.sin(t * 1.3) * 0.5, 197 + Math.sin(a) * R];
        g.v = [Math.sin(a) * R * 1.15, Math.cos(t * 1.3) * 0.65, -Math.cos(a) * R * 1.15];
        g.state = 'fly';
        g.flap = Math.sin(t * 4) > -0.2 ? 0.85 : 0;
        g.look = [g.p[0] + g.v[0], g.p[1], g.p[2] + g.v[2]];
      } else {
        g.p = [-6, 46.97, 187.16];
        g.v = [0, 0, 0];
        g.state = 'perch';
        g.flap = 0;
        g.face = [0.5, 0, 0.86];
        g.look = [who.o.side ?? -5.4, 47.6, 189];
      }
      const off = who.o.off ?? [0.55, 0.14, 0.62];
      who.cam = [g.p[0] + off[0], g.p[1] + off[1], g.p[2] + off[2]];
      who.look = [g.p[0], g.p[1] + (fly ? 0 : 0.035), g.p[2]];
    },
  },
  /** Running through the puddles: a footfall every 0.21 s. */
  run: {
    make: () => new Puppet([9, 46.02, 204]),
    step(who, t, dt, bus) {
      glide(who, [9, 46.02, 204], [-8.8, 0, -1.2], t);
      if (Math.floor(t / 0.21) !== Math.floor((t - dt) / 0.21))
        bus.emit('step', { foot: Math.floor(t / 0.21) % 2 ? 1 : -1, surf: 'membrane', speed: who.speed, x: who.pos.x, y: who.pos.y, z: who.pos.z });
    },
  },
  slide: {
    make: () => {
      const w = new Puppet([9, 46.02, 204]);
      w.eyeH = 0.76;
      w.state = 'slide';
      return w;
    },
    step(who, t, dt, bus) {
      glide(who, [9, 46.02, 204], [-9.5, 0, -1.4], t);
      if (t === 0) bus.emit('slide', { on: true, surf: 'membrane' });
    },
  },
  land: {
    make: () => new Puppet([2, 46.02, 201], [-6, 46.6, 197]),
    step(who, t, dt, bus) {
      if (t >= 0.1 && t - dt < 0.1) {
        who.vel = { x: -4, y: 0, z: -2 };
        bus.emit('land', { impact: 11, hard: true, rolled: false, surf: 'membrane', x: who.pos.x, y: who.pos.y, z: who.pos.z });
      }
    },
  },
  /** Along the brick front of the next house. */
  wallrun: {
    make: () => {
      const w = new Puppet([-17.7, 47, 206]);
      w.state = 'wallrun';
      w.wall = { side: -1, nx: 1, nz: 0, surf: 'concrete' };
      return w;
    },
    step(who, t, dt, bus) {
      glide(who, [-26.65, 48, 217], [0, 0, -8.5], t);
      if (Math.floor(t / 0.2) !== Math.floor((t - dt) / 0.2)) bus.emit('wallstep', { side: -1, foot: 1, surf: 'concrete' });
    },
  },
  plunge: {
    make: () => {
      const w = new Puppet([20, 0, 189], [22, 2, 180]);
      return w;
    },
    step(who, t, dt, bus) {
      if (t >= 0.05 && t - dt < 0.05) bus.emit('splash', { x: 20, z: 189, speed: 27 });
    },
  },
  /** Picked up at 0.5 s. */
  note: {
    make: () => new Puppet([-9.6, 46.02, 207.9], [-10.4, 47.35, 208.3]),
    step(who, t, dt, bus) {
      who.yaw = Math.atan2(-(who.look[0] - who.pos.x), -(who.look[2] - who.pos.z));
      if (t >= 0.5 && t - dt < 0.5) bus.emit('note', { id: 's1', text: '', found: 1, total: 15 });
    },
  },
  /** Nothing happens: steam, rising air and whatever else is always there. */
  idle: { make: () => new Puppet([0.5, 46.02, 205], [-2, 48.4, 190]), step() {} },
  /** One lantern close by, others across the city. t < 0: dead. `lights`: how many of them are lit in this scene, `since`: how long they had burnt when it began. */
  lantern: {
    make: (o) => {
      const who = new Puppet([0.5, 46.02, 207.5], [-4, 48.2, 204]);
      who.o = o;
      return who;
    },
    step() {},
    lanterns: (who, t) =>
      kit.lanterns.map((l, i) => ({
        id: l.id,
        p: l.p,
        color: l.color,
        lit: i < (who.o.lights ?? 3),
        t: i < (who.o.lights ?? 3) ? (who.o.since ?? 0) + t : -1,
      })),
    beacons: (who, t) =>
      kit.lanterns.map((l, i) => {
        const T = (who.o.since ?? 0) + t,
          out = Math.max(0, T - 1.25) * 46,
          on = i < (who.o.lights ?? 3);
        return {
          p: l.p,
          color: l.color,
          r: on ? Math.min(l.radius, out) : 0,
          wave: on && T > 1.25 ? 1.5 * (1 - clamp((out / l.radius - 0.55) / 0.45)) : 0,
        };
      }),
  },
  /** Thrown at the parapet of the next block, held for 1.2 s while flying, let go. */
  tether: {
    make(o) {
      const who = new Puppet([2.5, 46.02, 205]),
        to = o.to ?? [26, 57, 176],
        eye = who.eye,
        d = vsub(to, eye),
        l = Math.hypot(...d),
        hit = world.raycast(...eye, d[0] / l, d[1] / l, d[2] / l, 60) ?? { x: to[0], y: to[1], z: to[2] };
      who.look = [hit.x - 7, hit.y - (o.drop ?? 5), hit.z];
      who.hit = hit;
      return who;
    },
    step(who, t, dt, bus) {
      const h = who.hit,
        T = who.tether,
        k = clamp((t - 0.1) / 1.2),
        cross = (at) => t >= at && t - dt < at;
      if (cross(0.0)) {
        bus.emit('tether-fire', { x: h.x, y: h.y, z: h.z, hit: true });
        Object.assign(T, { on: true, x: h.x, y: h.y, z: h.z, t: 0 });
        bus.emit('tether-on', { x: h.x, y: h.y, z: h.z, surf: 'concrete', node: null });
      }
      if (cross(1.2)) {
        T.on = false;
        bus.emit('tether-off', { reason: 'release', speed: 18 });
      }
      who.pos = { x: 2.5 + (h.x - 2.5) * 0.62 * k * k, y: 46.02 + 4.6 * k * k, z: 205 + (h.z - 205) * 0.62 * k * k };
      who.vel = { x: 0, y: 7 * k, z: -26 * k };
      who.speed = 26 * k;
      who.state = 'air';
      T.t = t;
    },
  },
};

/** Where the camera is: a named view, a free position, beside the runner ("side": metres to the right and ahead), or in the runner's eyes. */
const views = (o, who) =>
  o.view ? { p: kit.marks[o.view].p, look: kit.marks[o.view].look } : { p: o.pos ?? who.cam ?? who.eye, look: o.look ?? who.look };
const floorUnder = (p) => world.ground(p[0], p[2], p[1])?.y ?? 0;

/** Plays a scene and returns the picture as a data URL. */
function still(o) {
  const at = o.at ?? [o.t ?? 0.5],
    cols = o.cols ?? Math.ceil(Math.sqrt(at.length)),
    rows = Math.ceil(at.length / cols),
    [cw, ch] = o.cell ?? [Math.floor(innerWidth / cols), Math.floor(innerHeight / rows)];
  const S = SCENES[o.scene],
    bus = new Bus(),
    who = S.make(o),
    hands = { muzzle: [0, 0, 0] },
    fx = (window.__rl.last = new Effects(kit, who, bus, hands)); // `last` is there for the console
  R.world.add(fx.world);
  R.fx.add(fx.air);
  if (R.w !== cw || R.h !== ch) R.resize(cw, ch, 1);
  W.nightTarget = o.night ?? 0.4;
  W.set(o.weather ?? 'steady', 0);
  W.settle();
  W.wx = Math.cos(0.4) * W.wind;
  W.wz = Math.sin(0.4) * W.wind;
  const sheet = document.createElement('canvas'),
    ctx = sheet.getContext('2d');
  sheet.width = cols * cw;
  sheet.height = rows * ch;
  const base = o.time ?? 12.4,
    dt = 1 / 60,
    lit = o.lit ?? 9;
  const beacons = kit.lanterns.slice(0, lit).map((l) => ({ p: l.p, color: l.color, r: l.radius, wave: 0 }));
  if (lit >= 9) beacons[5] = { p: [0, 60, 0], color: 0xffc48c, r: 900, wave: 0 };
  const state = (t) => ({
    weather: W,
    lanterns: S.lanterns?.(who, t) ?? [],
    above: o.above ?? S.above ?? 0,
    hint: 0,
    goal: o.goal ? { p: o.goal } : null,
  });
  G.uCam.value.set(...views(o, who).p);
  fx.update(0, base, state(0));
  G.uBeacon.value.forEach((b) => {
    b.w = 0;
  });
  let n = 0;
  for (const [i, when] of at.entries()) {
    let v;
    for (; n * dt <= when + 1e-6; n++) {
      const t = n * dt;
      S.step(who, t, dt, bus, fx);
      v = views(o, who);
      G.uCam.value.set(...v.p); // in the game this is where the last frame was seen from
      hands.muzzle = vadd(who.eye, qRot(qLook(vsub(who.eye, who.look)), [0.24, -0.2, -0.52]));
      fx.update(dt, base + t, state(t));
    }
    const time = base + when,
      view = { pos: v.p, quat: qLook(vsub(v.p, v.look)), fov: o.fov ?? 68, rush: 0 };
    R.cam.position.set(...v.p);
    R.uniforms(W, time, S.beacons?.(who, when, beacons) ?? beacons, { above: o.above ?? S.above ?? 0, moonAz: o.moonAz });
    R.render(view, W, { reflY: o.reflY ?? floorUnder(v.p), vel: who.vel, freshEnv: i === 0 && o.env !== false, exposure: o.expo });
    ctx.drawImage(canvas, (i % cols) * cw, Math.floor(i / cols) * ch);
  }
  R.world.remove(fx.world);
  R.fx.remove(fx.air);
  fx.dispose?.();
  return sheet.toDataURL('image/png');
}
(async () => {
  const env = window.__rl?.env ?? (await open());
  ({ kit, canvas, R, W, world } = env);
  window.__rl = { still, env, kit, R, W, ready: true };
})();
