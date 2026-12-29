import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit } from '../src/world/kit.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { Bus } from '../src/core/events.js';

const DT = 1 / 120,
  IDLE = { mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };

/** One straight car, 19 m long, driving north at `speed` past a roof at y = 40. Its roof is at y = 44. */
function setup(speed = 30, x = 0) {
  const k = new Kit();
  k.box(20, 0, 0, 10, 40, 400);
  const v = [0, 0, -speed],
    car = { dir: [0, 0, -1] },
    m = { p: [x, 42, 0], h: [1.3, 2, 9.5], v, spin: 0, car };
  const grip = { p: [x - 1.4, 41, 0], v, moving: true, kind: 'train' };
  k.anchors.push(grip);
  const player = new Player(new CollisionWorld(k.colliders), k, new Bus());
  player.movers = [m];
  const run = (seconds, input = IDLE) => {
    for (let t = 0; t < seconds; t += DT) {
      m.p[2] += v[2] * DT;
      grip.p[2] += v[2] * DT;
      player.step(DT, input);
    }
  };
  return { player, m, grip, run };
}

test('standing on a train roof: it takes you along', () => {
  const { player: p, m, run } = setup();
  p.teleport(0, 44, 2);
  run(1.2);
  const off = p.pos.z - m.p[2];
  run(3);
  assert.ok(Math.abs(off) < 9.5, `slid ${off.toFixed(1)} m on landing, but stayed on the roof`);
  assert.equal(p.grounded, true);
  assert.ok(Math.abs(p.pos.y - 44) < 0.01);
  assert.ok(Math.abs(p.pos.z - m.p[2] - off) < 1.5, `drifted ${(p.pos.z - m.p[2] - off).toFixed(2)} m`);
  assert.equal(p.surf, 'metal');
});

test('jumping off keeps the speed of the train', () => {
  const { player: p, run } = setup(30);
  p.teleport(0, 44, 2);
  run(1);
  run(DT, { ...IDLE, jump: true, jumpHit: true });
  run(0.2, { ...IDLE, jump: true });
  assert.equal(p.state, 'air');
  assert.ok(p.vel.z < -26, `flies on at ${(-p.vel.z).toFixed(1)} m/s`);
});

test('grabbing a train drags you along for as long as you hold on, and letting go flings you', () => {
  const { player: p, grip, run } = setup(30);
  p.teleport(-12, 60, -40);
  p.tether.on = false;
  p.aim.ok = false;
  // look at the grip as it comes by and throw
  const aim = () => {
    const dx = grip.p[0] - p.pos.x,
      dy = grip.p[1] - p.pos.y - p.eyeH,
      dz = grip.p[2] - p.pos.z;
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };
  for (let t = 0; t < 0.6; t += DT) {
    aim();
    run(DT);
  }
  aim();
  run(DT, { ...IDLE, tether: true, tetherHit: true });
  assert.equal(p.tether.on, true, 'the throw found the moving grip');
  assert.ok(p.tether.node?.moving);
  const hold = { ...IDLE, tether: true };
  run(6, hold);
  assert.equal(p.tether.on, true, 'still hanging on after six seconds');
  const d = Math.hypot(p.pos.x - grip.p[0], p.pos.y + 1.3 - grip.p[1], p.pos.z - grip.p[2]);
  assert.ok(d < 5, `hangs ${d.toFixed(1)} m from the grip`);
  assert.ok(p.vel.z < -25);
  run(DT * 2);
  assert.equal(p.tether.on, false);
  assert.ok(p.vel.z < -24, `flung off at ${(-p.vel.z).toFixed(1)} m/s`);
});

test('a train shoves you off its track instead of running you over', () => {
  const { player: p, m, run } = setup(30, 15.6);
  p.teleport(16.2, 40, -30);
  run(1.6); // the car sweeps along the roof edge
  const side = Math.abs(p.pos.x - m.p[0]);
  assert.ok(Math.abs(p.pos.z - m.p[2]) > 9 || side > 1.6, 'never inside the car');
  assert.ok(p.pos.y > 39.9);
});

test('without trains nothing changes', () => {
  const { player: p, run } = setup();
  p.movers = null;
  p.teleport(20, 40, 0);
  run(1, { ...IDLE, mz: 1 });
  assert.ok(p.speed > 8 && p.grounded);
});
