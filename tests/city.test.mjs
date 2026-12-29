// The finished city: is everything there that the story, the bird and the towers rely on?
import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { CollisionWorld } from '../src/world/collision.js';
import { NOTES } from '../src/game/story.js';
import { Guide } from '../src/game/guide.js';
import { Traffic } from '../src/game/traffic.js';
import { Player } from '../src/player/controller.js';
import { Bus } from '../src/core/events.js';

const kit = new Kit();
build(kit);
const world = new CollisionWorld(kit.colliders);

test('every note has something to say, and every text has a place', () => {
  const placed = kit.notes.map((n) => n.id);
  assert.equal(new Set(placed).size, placed.length, 'no note twice');
  assert.deepEqual([...placed].sort(), Object.keys(NOTES).sort());
  for (const id of placed) assert.ok(NOTES[id].length > 10, id);
});

test('twelve towers with a switch each, all of them higher than anything around', () => {
  assert.equal(kit.crowns.length, 12);
  assert.equal(new Set(kit.crowns.map((c) => c.name)).size, 12);
  for (const c of kit.crowns) assert.ok(c.p[1] > 151, `${c.name}: lamps below 150 m do not listen to the switch`);
});

test('the swift knows a way from the first roof to every lantern, and to the wind in the Spire', () => {
  const { net } = new Guide(kit, world, null),
    [x, y, z] = kit.spawns.find((s) => s.id === 'start').p,
    from = net.roofAt(x, y + 1, z);
  for (const goal of [...kit.lanterns.map((l) => l.p), [0, 90, 19]]) {
    const way = net.route(from, net.roofAt(goal[0], goal[1] + 1, goal[2]));
    assert.ok(way, `to ${goal}`);
    assert.ok(
      way.every((w) => w.gap < 200),
      'nobody is sent over the cable that comes down from the top of the Spire',
    );
  }
});

const DT = 1 / 120,
  KEYS = { mx: 0, mz: 0, jump: false, sprint: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };

test('whoever sits on the roof of a train rides once round the whole city', () => {
  const traffic = new Traffic(kit, new Bus()),
    p = new Player(world, kit, new Bus());
  p.movers = traffic.movers;
  for (const start of [3, 31]) {
    let t = start;
    traffic.step(t, p.pos);
    const m = traffic.movers[2];
    p.teleport(m.p[0], m.p[1] + m.h[1], m.p[2], 0);
    [p.vel.x, , p.vel.z] = m.v;
    for (let i = 0; i < 60 / DT; i++) {
      traffic.step((t += DT), p.pos);
      p.step(DT, KEYS);
      assert.ok(p.pos.y > 90, `knocked off after ${(i * DT).toFixed(1)} s at ${p.pos.x.toFixed(0)} ${p.pos.z.toFixed(0)}`);
    }
  }
});

test('nobody is pulled up through a floor: not in the unfinished towers, not under the water tanks', () => {
  let tried = 0;
  for (let x = -219; x < -190; x += 4)
    for (let z = 73; z < 99; z += 4) {
      const g = world.ground(x, z, 64.5, 2);
      if (!g || !world.raycast(x, g.y + 1, z, 0, 1, 0, 4)) continue; // only where there is a ceiling
      for (const yaw of [0, 2.1, 4.2]) {
        const p = new Player(world, kit, new Bus());
        p.teleport(x, g.y + 0.02, z, yaw);
        if (p.pos.y > 64) continue;
        for (let i = 0; i < 1.5 / DT; i++) {
          p.step(DT, { ...KEYS, mz: 0.02, jump: i < 30, jumpHit: i === 5 });
          assert.ok(p.pos.y < 66.5, `through the ceiling at ${x} ${z}`);
        }
        tried++;
      }
    }
  assert.ok(tried > 60, `${tried} places tried`);
});

test('the red ladders in the unfinished towers lead from the lowest floor to the top', () => {
  for (const [x, z, y, top] of [
    [-192, 85, 63.25, 78],
    [-247, 90.4, 55.25, 70],
  ]) {
    const p = new Player(world, kit, new Bus());
    p.teleport(x, y, z - 0.6, Math.PI);
    for (let t = 0; t < 9 && !(p.grounded && p.pos.y > top - 0.1); t += DT) p.step(DT, { ...KEYS, mz: 1 });
    assert.ok(p.pos.y > top - 0.1, `only up to ${p.pos.y.toFixed(1)}`);
  }
});

test('a gap that is a little too low for a lying body is no trap', () => {
  const p = new Player(world, kit, new Bus());
  p.teleport(138.5, 59.1, -149, -2.4);
  for (let i = 0; i < 100; i++) p.step(DT, { ...KEYS, mz: 1, slide: i > 45, slideHit: i === 46 });
  Object.assign(p.pos, { x: 145, y: 59.2, z: -142.2 }); // where the bot of the trailer got stuck
  Object.assign(p.vel, { x: 0, y: 0, z: 0 });
  p.yaw = 0;
  for (let i = 0; i < 240; i++) p.step(DT, { ...KEYS, mz: -1 });
  assert.ok(Math.hypot(p.pos.x - 145, p.pos.z + 142.2) > 2, 'crawled out');
});

test('on the shoulder of the Spire the swift leads round the tower, not through it', () => {
  const { net } = new Guide(kit, world, null),
    steps = net.roofAt(0, 91, 24);
  for (const [x, z] of [
    [24, 0],
    [-24, 0],
    [0, -24],
  ]) {
    const from = net.roofAt(x, 91, z);
    assert.ok(from != null && from !== steps, `a roof of its own at ${x} ${z}`);
    assert.ok(net.route(from, steps)?.length > 0, `a way from ${x} ${z}`);
  }
});

test('every fan lifts whoever gets onto it, also those who come in low and pull themselves up over its rim', () => {
  let pulled = 0;
  for (const u of kit.updrafts)
    for (let k = 0; k < 8; k++)
      for (const above of [0.4, 0.9, 1.4]) {
        const p = new Player(world, kit, new Bus()),
          a = (k * Math.PI) / 4,
          [dx, dz] = [Math.cos(a), Math.sin(a)];
        p.gate = () => true;
        p.teleport(u.p[0] + dx * (u.r + 1.5), u.p[1] + above, u.p[2] + dz * (u.r + 1.5), Math.atan2(dx, dz));
        Object.assign(p.vel, { x: -9 * dx, y: -6, z: -9 * dz });
        let high = 0,
          mantled = false;
        for (let i = 0; i < 3 / DT; i++) {
          p.step(DT, { ...KEYS, mz: i < 40 ? 1 : 0 });
          mantled ||= p.state === 'mantle' && Math.hypot(p.pos.x - u.p[0], p.pos.z - u.p[2]) < u.r;
          if (i < 60 && Math.hypot(p.pos.x - u.p[0], p.pos.z - u.p[2]) > u.r + 2) break; // flew past
          high = Math.max(high, p.pos.y - u.p[1]);
        }
        if (!mantled || Math.hypot(p.pos.x - u.p[0], p.pos.z - u.p[2]) > u.r) continue;
        pulled++;
        assert.ok(high > 6, `stayed down on the fan at ${u.p.map(Math.round)} coming from side ${k}, ${above} m above it`);
      }
  assert.ok(pulled > 5, `${pulled} times pulled up`);
});
