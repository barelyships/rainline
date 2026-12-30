// Watches a rehearsed take before anybody spends hours on rendering it, and says where it would look wrong: walls in the face, looks back,
// a camera that goes through things, jerks, and moments in which nothing moves. No picture is needed for that, only the city and a lot of rays.
import { clamp, wrapPi, qRot } from '../src/core/m.js';
import { CameraRig } from '../src/player/camera.js';
import { Settings } from '../src/core/settings.js';
import { F } from '../src/world/kit.js';

const DEG = Math.PI / 180,
  ASPECT = 16 / 9;

/** Things that can be seen but not touched (leaves, cables, frames): the camera must not go through them either. */
export class Scenery {
  constructor(kit, cell = 4) {
    this.cell = cell;
    this.map = new Map();
    kit.inst.forEach((i) => {
      const r = Math.hypot(...i.k) / 2,
        thin = [...i.k].sort((a, b) => a - b)[1];
      if (r > 14 && thin > 3) return; // walls and floors are in the collision world anyway, but pilasters and masts are long and thin and only drawn
      const axes = [0, 1, 2].map((a) =>
          qRot(
            i.q ?? [0, 0, 0, 1],
            [0, 1, 2].map((b) => (a === b ? i.k[a] / 2 : 0)),
          ),
        ),
        flat = Math.hypot(
          axes.reduce((s, v) => s + Math.abs(v[0]), 0),
          axes.reduce((s, v) => s + Math.abs(v[2]), 0),
        );
      const [x, , z] = i.p,
        n = Math.ceil(flat / cell);
      for (let a = -n; a <= n; a++)
        for (let b = -n; b <= n; b++) {
          const key = `${Math.floor(x / cell) + a},${Math.floor(z / cell) + b}`;
          if (!this.map.has(key)) this.map.set(key, []);
          this.map.get(key).push(i);
        }
    });
  }
  /** Distance from a point to the nearest piece (as a box), up to `max`. */
  near([x, y, z], max = 0.4) {
    let best = max,
      what = null;
    for (const i of this.map.get(`${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`) ?? []) {
      const d = [x - i.p[0], y - i.p[1], z - i.p[2]];
      if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > (Math.hypot(...i.k) / 2 + max) ** 2) continue;
      const [qx, qy, qz, qw] = i.q ?? [0, 0, 0, 1],
        l = qRot([-qx, -qy, -qz, qw], d);
      const o = l.map((v, k) => Math.max(0, Math.abs(v) - i.k[k] / 2)),
        dist = Math.hypot(...o);
      if (dist < best) [best, what] = [dist, i];
    }
    return { d: best, what };
  }
}

/**
 * Plays the take once more with the real camera on the shoulders of a double. make() -> { player, stunt, tick, bus }; look -> { yaw, pitch } per step.
 * Returns one line for every 30th of a second.
 */
export function film(make, look, steps, { fov = 74 } = {}) {
  const { player: p, stunt, tick, bus, world, scenery } = make(),
    settings = new Settings({});
  settings.fov = fov;
  const rig = new CameraRig(p, bus, settings),
    out = [];
  for (let n = 0; n < steps; n++) {
    tick?.();
    p.step(1 / 120, stunt.step(1 / 120));
    if (n % 2 === 0) continue;
    const was = [p.yaw, p.pitch];
    [p.yaw, p.pitch] = [look.yaw[n], look.pitch[n]];
    rig.update(1 / 60, 1);
    [p.yaw, p.pitch] = was;
    if (n % 4 !== 3) continue;
    const eye = [...rig.pos],
      half = Math.tan((rig.fov * DEG) / 2),
      far = [];
    for (let j = -2; j <= 2; j++)
      for (let i = -4; i <= 4; i++) {
        const u = (i / 4.5) * half * ASPECT,
          v = (j / 2.5) * half,
          l = Math.hypot(u, v, 1),
          d = qRot(rig.quat, [u / l, v / l, -1 / l]),
          h = world.raycast(...eye, ...d, 60, F.SURF); // one can see through the glass of the gutters
        far.push(h ? h.t : 60);
      }
    const mid = [12, 13, 14, 21, 22, 23, 30, 31, 32].map((k) => far[k]).sort((a, b) => a - b)[4],
      c = p.climbing,
      fast = Math.hypot(p.vel.x, p.vel.z),
      carried = p.carried,
      own = carried ? [p.vel.x, p.vel.z] : [p.vel.x, p.vel.z];
    let touch = 9;
    for (const [dx, dy, dz] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
      [0, 1, 0],
      [0, -1, 0],
    ]) {
      const h = world.raycast(...eye, dx, dy, dz, 0.5);
      if (h) touch = Math.min(touch, h.t);
    }
    const s = scenery.near(eye, 0.3);
    out.push({
      t: (n + 1) / 120,
      leg: stunt.i,
      step: stunt.actor?.i ?? -1,
      state: p.state,
      eye,
      fov: rig.fov,
      mid,
      close: far.filter((d) => d < 2.2).length / far.length,
      open: far.filter((d) => d > 20).length / far.length,
      touch,
      thing: s.d < 0.12 ? s : null,
      speed: Math.hypot(p.vel.x, p.vel.y, p.vel.z),
      flat: fast,
      beside: fast > 3 ? Math.abs(wrapPi(Math.atan2(-own[0], -own[1]) - look.yaw[n])) / DEG : 0,
      wall: c && (p.state === 'climb' || p.state === 'mantle') ? Math.abs(wrapPi(Math.atan2(c.nx, c.nz) - look.yaw[n])) / DEG : 0,
      yaw: look.yaw[n],
      pitch: look.pitch[n],
    });
  }
  return out;
}

/** The faults of a film: [{ from, to, what, much }]. free: legs in which looking aside is the point (the slide round the lantern). */
export function faults(shots, { free = [] } = {}) {
  const list = [],
    rule = (what, bad, least, much) => {
      let from = null,
        worst = 0;
      const end = (t) => {
        if (from != null && t - from >= least) list.push({ from, to: t, what, much: worst });
        from = null;
        worst = 0;
      };
      for (const [i, s] of shots.entries()) {
        const m = bad(s, i);
        if (m) {
          from ??= s.t;
          worst = Math.max(worst, much ? much(s, i) : 1);
        } else end(s.t);
      }
      end(shots.at(-1).t);
    },
    looksUp = (s) => (s.state === 'climb' || s.state === 'mantle') && s.pitch > 0.5,
    turn = (i) =>
      i ? (Math.hypot(wrapPi(shots[i].yaw - shots[i - 1].yaw) * Math.cos(shots[i].pitch), shots[i].pitch - shots[i - 1].pitch) * 30) / DEG : 0;
  rule(
    'a wall in the face',
    (s) => s.mid < 2.5 && !looksUp(s),
    0.12,
    (s) => 2.5 - s.mid,
  );
  rule(
    'walls fill the picture',
    (s) => s.close > (looksUp(s) ? 0.72 : 0.42),
    0.2,
    (s) => s.close,
  );
  rule(
    'too long in front of a wall',
    (s) => s.mid < 5 && s.open < 0.15,
    0.6,
    (s) => 1 - s.open,
  );
  rule(
    'camera touches something solid',
    (s) => s.touch < 0.13,
    0.03,
    (s) => 0.13 - s.touch,
  );
  rule(
    'camera goes through something',
    (s) => !!s.thing,
    0.03,
    (s) => 0.12 - s.thing.d,
  );
  rule(
    'looks away from where it goes',
    (s) => !free.includes(s.leg) && s.beside > 50 && s.state !== 'climb' && s.state !== 'mantle',
    0.2,
    (s) => s.beside,
  );
  rule(
    'looks back while climbing',
    (s) => s.wall > 62,
    0.1,
    (s) => s.wall,
  );
  rule(
    'hardly moves',
    (s) => !free.includes(s.leg) && s.speed < 4.2 && s.t > 1.6,
    0.35,
    () => 1,
  );
  rule(
    'turns too fast',
    (_, i) => turn(i) > 250,
    0.02,
    (_, i) => turn(i),
  );
  return list.sort((a, b) => a.from - b.from);
}

/** One number for a take: the lower, the better. */
export function score(shots, list) {
  const weight = {
    'a wall in the face': 9,
    'walls fill the picture': 5,
    'too long in front of a wall': 3,
    'camera touches something solid': 12,
    'camera goes through something': 8,
    'looks away from where it goes': 4,
    'looks back while climbing': 9,
    'hardly moves': 5,
    'turns too fast': 6,
  };
  const speed = shots.reduce((s, q) => s + q.speed, 0) / shots.length,
    open = shots.reduce((s, q) => s + q.open, 0) / shots.length;
  return {
    faults: list.reduce((s, f) => s + weight[f.what] * (0.3 + f.to - f.from), 0),
    speed,
    open,
    total: list.reduce((s, f) => s + weight[f.what] * (0.3 + f.to - f.from), 0) - clamp(speed, 0, 20) * 0.6 - open * 8,
  };
}
