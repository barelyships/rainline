import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit, F } from '../src/world/kit.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player, MOVE } from '../src/player/controller.js';
import { Bus } from '../src/core/events.js';
import { Settings } from '../src/core/settings.js';
import { CameraRig } from '../src/player/camera.js';
import { ArmMotion } from '../src/player/hand-motion.js';

const DT = 1 / 120,
  KEYS = { mx: 0, mz: 0, jump: false, sprint: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
/** A yard in front of a wall that faces the player, who starts ten metres away from it. */
function play({ wall = 40, build = (k) => k.box(0, 0, -10, 30, wall, 20), seconds = 14, at = [0, 0, 6], yaw = 0 }, keys) {
  const k = new Kit();
  k.box(0, -1, 0, 80, 1, 80);
  build(k);
  const bus = new Bus(),
    heard = [],
    p = new Player(new CollisionWorld(k.colliders), k, bus);
  bus.on('*', (e, o) => heard.push([e, o]));
  p.teleport(...at, yaw);
  let was = {};
  const trace = [];
  for (let t = 0; t < seconds; t += DT) {
    const q = { ...KEYS, ...keys(t, p) };
    q.jumpHit = q.jump && !was.jump;
    q.slideHit = q.slide && !was.slide;
    was = q;
    p.step(DT, q);
    trace.push({ t, x: p.pos.x, y: p.pos.y, z: p.pos.z, vy: p.vel.y, state: p.state, grip: p.climbing?.grip });
  }
  return {
    p,
    trace,
    heard,
    top: Math.max(...trace.map((q) => q.y)),
    stoodAt: (y) => trace.some((q) => q.state === 'ground' && Math.abs(q.y - y) < 0.1),
    has: (s) => trace.some((q) => q.state === s),
  };
}
const FORWARD = () => ({ mz: 1 });

test('holding forward climbs any wall for about fifteen metres, then the hands slide off', () => {
  const r = play({}, FORWARD);
  assert.ok(r.top > 13 && r.top < 19, `${r.top.toFixed(1)} m`);
  const tall = play({ wall: 12 }, FORWARD);
  assert.ok(tall.stoodAt(12), 'twelve metres end on the roof');
  const slip = r.trace.filter((q) => q.state === 'climb' && q.vy < -1);
  assert.ok(slip.length > 20, 'you feel it coming');
});
test('a ledge on the way gives the grip back: with balconies there is no limit', () => {
  const tower = (k) => {
    k.box(0, 0, -10, 30, 60, 20);
    for (let y = 10; y < 60; y += 10) k.box(0, y, 0.55, 30, 0.3, 1.1);
  }; // rings 1.1 m deep, reached from below
  const r = play({ build: tower, seconds: 40 }, FORWARD);
  assert.ok(r.stoodAt(60), `reached ${r.top.toFixed(1)} m of 60`);
});
test('ladders and pipes cost no grip', () => {
  const r = play(
    {
      build: (k) => {
        k.box(0, 0, -10, 30, 44, 20);
        k.solid(0, 0, 0.06, 0.9, 44, 0.12, { f: F.CLIMB });
      },
      seconds: 20,
    },
    FORWARD,
  );
  assert.ok(r.stoodAt(44), `${r.top.toFixed(1)} m`);
});
test('smooth walls and railings cannot be climbed', () => {
  for (const f of [F.SMOOTH, F.NOWALLRUN]) assert.ok(play({ build: (k) => k.box(0, 0, -10, 30, 40, 20, { f }) }, FORWARD).top < 2);
});
test('letting go of the keys hangs on, down goes down, sideways goes sideways', () => {
  const hang = play({ seconds: 5 }, (t) => ({ mz: t < 3 ? 1 : 0 })),
    at = (r, t) => r.trace[Math.round(t / DT) - 1];
  assert.equal(at(hang, 4.9).state, 'climb');
  assert.ok(Math.abs(at(hang, 4.9).y - at(hang, 3.4).y) < 0.1);
  const down = play({ seconds: 5 }, (t) => ({ mz: t < 3 ? 1 : -1 }));
  assert.ok(at(down, 4).y < at(down, 3).y - 2);
  const side = play({ seconds: 5 }, (t) => ({ mz: t < 3 ? 1 : 0, mx: t < 3 ? 0 : 1 }));
  assert.ok(at(side, 4.9).x > at(side, 3).x + 3, 'to the right');
  assert.equal(at(side, 4.9).state, 'climb');
});
test('jump leaps further up while you look at the wall, and away from it when you look away; slide lets go', () => {
  const keys = (t) => ({ mz: 1, jump: t > 2.5 && t < 2.7 }),
    still = play({ seconds: 3.2 }, FORWARD),
    leap = play({ seconds: 3.2 }, keys);
  assert.ok(leap.p.pos.y > still.p.pos.y + 0.5);
  const off = play({ seconds: 3.4 }, (t, p) => {
    if (t > 2.4) p.yaw = Math.PI;
    return { mz: t < 2.4 ? 1 : 0, jump: t > 2.6 && t < 2.8 };
  });
  assert.ok(off.p.pos.z > 2.5, 'jumped away from the wall');
  const drop = play({ seconds: 3 }, (t) => ({ mz: t < 2.2 ? 1 : 0, slide: t > 2.2 && t < 2.3 }));
  assert.notEqual(drop.trace[Math.round(2.3 / DT)].state, 'climb');
});
test('a wall can be caught out of a fall', () => {
  const r = play({ at: [0, 30, 1.2], seconds: 1.6 }, (t) => ({ mz: t > 0.35 ? 1 : 0 }));
  assert.equal(r.p.state, 'climb');
  assert.ok(r.p.pos.y > 24, `${r.p.pos.y.toFixed(1)}`);
});
test('sprinting is faster on the ground and on the wall', () => {
  const run = (sprint) => play({ build: () => {}, at: [0, 0, 38], seconds: 5 }, () => ({ mz: 1, sprint })).p.speed;
  assert.ok(run(true) > run(false) + 1.5);
  const up = (sprint) => play({ seconds: 4 }, () => ({ mz: 1, sprint })).p.pos.y;
  assert.ok(up(true) > up(false) + 1.5);
});
test('every pull of an arm is felt: three to five of them a second', () => {
  const r = play({ seconds: 5 }, FORWARD),
    hanging = r.trace.filter((q) => q.state === 'climb' && q.y > MOVE.climbRise + 0.4).length * DT,
    pulls = r.heard.filter(([e]) => e === 'wallstep').length;
  assert.ok(r.top > 9, `climbed ${r.top.toFixed(1)} m`);
  assert.ok(pulls / hanging > 2.5 && pulls / hanging < 6, `${pulls} pulls in ${hanging.toFixed(1)} s`);
});
test('whoever climbs sees their hands do it', () => {
  for (const pitch of [0.25, 0.6]) {
    const k = new Kit();
    k.box(0, -1, 0, 80, 1, 80);
    k.box(0, 0, -10, 30, 60, 20);
    const bus = new Bus(),
      p = new Player(new CollisionWorld(k.colliders), k, bus),
      settings = new Settings({}),
      rig = new CameraRig(p, bus, settings),
      arms = new ArmMotion(p, bus, settings);
    p.teleport(0, 0, 5, 0);
    p.pitch = pitch;
    let frames = 0,
      seen = 0;
    for (let i = 0; i < 60 * 5; i++) {
      p.step(DT, { ...KEYS, mz: 1 });
      p.step(DT, { ...KEYS, mz: 1 });
      rig.update(1 / 60, 1);
      arms.update(1 / 60, rig, { wind: 3, gustNow: 0 });
      if (!p.climbing?.holding) continue;
      frames++;
      const high = Math.tan((29 * Math.PI) / 180); // the arms are filmed with a lens of 58 degrees
      if (
        arms.arms.some(
          ({
            out: {
              p: [x, y, z],
            },
          }) => z < 0 && Math.abs(y) < -z * high && Math.abs(x) < (-z * high * 16) / 9,
        )
      )
        seen++;
    }
    assert.ok(frames > 150 && seen / frames > 0.8, `looking up by ${pitch}: a hand in ${Math.round((seen / frames) * 100)} % of ${frames} pictures`);
  }
});
