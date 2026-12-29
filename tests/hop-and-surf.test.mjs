import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit, F } from '../src/world/kit.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player, MOVE } from '../src/player/controller.js';
import { Bus } from '../src/core/events.js';
import { qLook, vnorm, vcross, vsub, vlen } from '../src/core/m.js';

const DT = 1 / 120,
  KEYS = { mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
/** Plays keys(t, player) for some seconds and returns the player with everything that was announced. */
function play(build, { at, yaw = 0, seconds, auto = true, vel = null }, keys) {
  const k = new Kit();
  build(k);
  const bus = new Bus(),
    heard = [],
    p = new Player(new CollisionWorld(k.colliders), k, bus);
  bus.on('*', (e, o) => heard.push([e, o]));
  p.autoHop = auto;
  p.teleport(...at, yaw);
  if (vel) Object.assign(p.vel, vel);
  let was = false,
    top = 0;
  const trace = [];
  for (let t = 0; t < seconds; t += DT) {
    const q = { ...KEYS, ...keys(t, p) };
    q.jumpHit = q.jump && !was;
    was = q.jump;
    p.step(DT, q);
    top = Math.max(top, p.speed);
    trace.push({ t, y: p.pos.y, x: p.pos.x, z: p.pos.z, v: p.speed, state: p.state, surfing: p.surfing });
  }
  return { p, heard, top, trace };
}
const field = (k) => k.box(0, 0, 0, 900, 60, 900);
/** One slope of a rain shed: the ridge runs north from (0, y, 0) and drops by `fall`, the glass goes down to the east. */
function shed(k, { y = 100, long = 120, fall = 10, steep = 53, tall = 9 } = {}) {
  const f = vnorm([0, -fall, -long]),
    a = (steep * Math.PI) / 180,
    side = [1, 0, 0],
    up = vcross(side, f),
    n = vnorm([side[0] * Math.sin(a) + up[0] * Math.cos(a), up[1] * Math.cos(a), up[2] * Math.cos(a)]),
    d = vcross(f, n),
    down = d[1] < 0 ? d : d.map((v) => -v),
    L = vlen(vsub([0, y - fall, -long], [0, y, 0]));
  const c = [0, 1, 2].map((i) => [0, y - fall / 2, -long / 2][i] + (down[i] * tall) / 2 - n[i] * 0.1);
  k.box(c[0], c[1] - 0.1, c[2], tall, 0.2, L, {
    m: 'glass',
    q: qLook(
      f.map((v) => -v),
      n,
    ),
    f: F.SURF | F.NOWALLRUN | F.NOGRAB,
  });
}

test('holding the jump key keeps you hopping, and running forward it costs no speed', () => {
  const { p, trace, heard } = play(field, { at: [0, 60, 300], seconds: 6 }, (t) => ({ mz: 1, jump: t > 1 }));
  assert.ok(p.hops >= 5, `${p.hops} hops`);
  const before = trace.find((q) => q.t > 0.98).v;
  assert.ok(p.speed > before - 0.4 && p.speed < before + 1, `${before.toFixed(1)} -> ${p.speed.toFixed(1)}`);
  assert.ok(heard.filter(([e, o]) => e === 'jump' && o.kind === 'hop').length >= 5);
});
test('without the setting the key has to be pressed in time', () => {
  const held = play(field, { at: [0, 60, 300], seconds: 5, auto: false }, (t) => ({ mz: 1, jump: t > 1 }));
  assert.equal(held.p.hops, 0);
  const timed = play(field, { at: [0, 60, 300], seconds: 5, auto: false }, (t) => ({ mz: 1, jump: t > 1 && ((t * 10) | 0) % 2 === 0 }));
  assert.ok(timed.p.hops >= 3, `${timed.p.hops} hops`); // tapping, or a mouse wheel
});
test('strafing while turning into it gains speed, up to a limit; wiggling without turning gains next to nothing', () => {
  const strafe = (seconds, turn) =>
    play(field, { at: [0, 60, 300], seconds }, (t, p) => {
      if (t < 1.1) return { mz: 1, jump: t > 1 };
      const side = Math.floor((t - 1.1) / 0.78) % 2 ? 1 : -1;
      if (turn) p.yaw -= side * turn * DT;
      return { mx: side, jump: true };
    });
  const good = strafe(12, 2.3),
    lazy = strafe(12, 0);
  assert.ok(good.top > 14, `reached ${good.top.toFixed(1)} m/s`);
  assert.ok(good.top < MOVE.hopTop + 0.5);
  assert.ok(lazy.top < 11.6, `${lazy.top.toFixed(1)} m/s without turning`);
});
test('a hard landing ends the chain', () => {
  const { p, heard } = play(
    (k) => {
      k.box(0, 0, 0, 20, 60, 40);
      k.box(0, 0, -100, 40, 48, 160);
    },
    { at: [0, 60, 15], seconds: 6 },
    (t) => ({ mz: 1, jump: t > 0.6 && t < 5.2 }),
  );
  const hard = heard.findIndex(([e, o]) => e === 'land' && o.hard);
  assert.ok(hard > 0, 'a drop of twelve metres is hard');
  assert.notEqual(heard[hard + 1]?.[1]?.kind, 'hop');
  assert.equal(p.hops, 0);
});

test('surfing: leaning into the glass keeps you on it, all the way, and you leave it fast', () => {
  const r = play(
      (k) => shed(k),
      { at: [2.2, 98.5, -3], yaw: 0, seconds: 9, vel: { x: 0, y: -2, z: -9 } },
      () => ({ mx: -1 }),
    ),
    on = r.trace.filter((q) => q.surfing);
  assert.ok(on.length * DT > 3, `on the glass for ${(on.length * DT).toFixed(1)} s`);
  assert.ok(on.at(-1).z < -110, `left it at z ${on.at(-1).z.toFixed(0)}`);
  assert.ok(on.at(-1).v > 14, `${on.at(-1).v.toFixed(1)} m/s at the end`);
  assert.equal(on[20].surfing, -1); // the slope rises to the left when looking north
  assert.deepEqual(
    r.heard
      .filter(([e]) => e === 'surf')
      .map(([, o]) => o.on)
      .slice(0, 2),
    [true, false],
  );
});
test('W together with the key into the glass works as well: nobody has to have played Counter-Strike', () => {
  const r = play(
      (k) => shed(k),
      { at: [2.2, 98.5, -3], seconds: 9, vel: { x: 0, y: -2, z: -9 } },
      () => ({ mx: -1, mz: 1 }),
    ),
    on = r.trace.filter((q) => q.surfing);
  assert.ok(on.at(-1).z < -110, `left it at z ${on.at(-1).z.toFixed(0)}`);
});
test('doing nothing lets you slip off the lower edge, but not at once', () => {
  const r = play(
      (k) => shed(k),
      { at: [2.2, 98.5, -3], seconds: 5, vel: { x: 0, y: 0, z: -9 } },
      () => ({ mz: 1 }),
    ),
    on = r.trace.filter((q) => q.surfing);
  assert.ok(on.length * DT > 0.8 && on.length * DT < 4, `${(on.length * DT).toFixed(2)} s`);
});
test('looking up the slope climbs and costs speed, looking down it dives and gains speed', () => {
  const ride = (look) =>
    play(
      (k) => shed(k, { tall: 16, fall: 0 }),
      { at: [5, 94.5, -3], seconds: 1.6, vel: { x: 0, y: 0, z: -14 } },
      (t, p) => {
        p.yaw = look;
        return { mx: -1 };
      },
    );
  const level = ride(0),
    up = ride(0.35),
    down = ride(-0.35),
    at = (r) => r.trace.findLast((q) => q.surfing); // +yaw turns left, towards the glass
  assert.ok(at(up).y > at(level).y + 2 && at(down).y < at(level).y - 2, `heights ${[up, level, down].map((r) => at(r).y.toFixed(1))}`);
  assert.ok(Math.abs(at(level).y - level.trace.find((q) => q.surfing).y) < 1.2, 'looking along it keeps the height');
  assert.ok(at(up).v < at(level).v - 1 && at(down).v > at(level).v + 1, `speeds ${[up, level, down].map((r) => at(r).v.toFixed(1))}`);
});
test('a jump pushes off the glass, away from it', () => {
  const r = play(
      (k) => shed(k),
      { at: [2.2, 98.5, -3], seconds: 2.2, vel: { x: 0, y: -2, z: -9 } },
      (t) => ({ mx: t < 1.5 ? -1 : 0, jump: t > 1.5 && t < 1.7 }),
    ),
    k = r.trace.findIndex((q) => q.t > 1.52),
    a = r.trace[k],
    b = r.trace[k + 24];
  assert.ok(b.x > a.x + 0.6 && b.y > a.y - 0.2, `from ${a.x.toFixed(1)}, ${a.y.toFixed(1)} to ${b.x.toFixed(1)}, ${b.y.toFixed(1)}`);
  assert.equal(b.surfing, 0);
});
test('a saved moment on the glass plays on exactly the same', () => {
  const k = new Kit();
  shed(k);
  const world = new CollisionWorld(k.colliders),
    p = new Player(world, k, null);
  p.teleport(2.2, 98.5, -3, 0);
  Object.assign(p.vel, { x: 0, y: -2, z: -9 });
  const keys = { ...KEYS, mx: -1 };
  for (let i = 0; i < 150; i++) p.step(DT, keys);
  const saved = p.save().slice();
  for (let i = 0; i < 100; i++) p.step(DT, keys);
  const first = { ...p.pos };
  p.load(saved);
  for (let i = 0; i < 100; i++) p.step(DT, keys);
  assert.deepEqual({ ...p.pos }, first);
});
