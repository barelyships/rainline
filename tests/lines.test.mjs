import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit } from '../src/world/kit.js';
import { build } from '../src/world/city.js';
import { CollisionWorld } from '../src/world/collision.js';
import { Player } from '../src/player/controller.js';
import { Bus } from '../src/core/events.js';
import { Runner } from '../tools/runner.mjs';
import * as lines from '../src/world/districts/lines.js';

const DT = 1 / 120;
export function run(area, steps, start, { charges = 1, trace = false } = {}) {
  const kit = new Kit();
  build(kit, { only: area });
  const bus = new Bus(),
    p = new Player(new CollisionWorld(kit.colliders), kit, bus),
    moves = [],
    s = start ?? kit.spawns.find((q) => q.id === 'start');
  p.charges = p.maxCharges = charges;
  p.teleport(...s.p, s.yaw);
  const r = new Runner(p, steps);
  let slow = 0;
  bus.on('*', (e, o) => {
    const m = {
      jump: `jump ${o?.kind}`,
      vault: 'vault',
      slide: o?.on && 'slide',
      wallrun: 'wallrun',
      climb: 'climb',
      mantle: 'mantle',
      'tether-on': 'tether',
      land: o?.hard && 'hard landing',
    }[e];
    if (m) moves.push(m);
  });
  let last = -1;
  while (!r.done && !r.failed) {
    p.step(DT, r.step(DT));
    if (p.speed < 3 && r.time > 1) slow += DT;
    if (trace && Math.floor(r.time * 4) !== last) {
      last = Math.floor(r.time * 4);
      console.log(
        `${r.time.toFixed(2)} step ${r.i} ${p.state.padEnd(8)} ${[p.pos.x, p.pos.y, p.pos.z].map((v) => v.toFixed(1)).join(' ')}  ${p.speed.toFixed(1)} m/s`,
      );
    }
  }
  return { r, p, moves, slow };
}

if (process.argv[2] !== 'trace') {
  test('an ordinary player gets from the first roof to the first lantern without falling or stopping', () => {
    const { r, moves, slow } = run(['saltmarket'], lines.FIRST_LIGHT);
    assert.equal(r.late, null);
    assert.ok(r.done);
    assert.ok(r.time < 22, `took ${r.time.toFixed(1)} s`);
    assert.ok(slow < 1.5, `stood around for ${slow.toFixed(1)} s`);
    for (const m of ['vault', 'slide', 'wallrun', 'tether']) assert.ok(moves.includes(m), `never did a ${m}: ${moves.join(', ')}`);
  });
  test('with all five lanterns lit, an ordinary player climbs from the old roof of the Spire to Wren', () => {
    const { r, p, moves } = run(['spire'], lines.THE_CLIMB, lines.CLIMB_START, { charges: 3 });
    assert.equal(r.late, null);
    assert.ok(p.pos.y > 325.9 && p.grounded, `ended at ${p.pos.y.toFixed(1)} m`);
    assert.ok(r.time < 90, `took ${r.time.toFixed(0)} s`);
    assert.ok(moves.filter((m) => m === 'tether').length >= 3 && moves.includes('slide'));
  });
  test("the cable on Wren's terrace leads home, to the roof where the game begins", () => {
    const kit = new Kit();
    build(kit, { only: ['spire', 'saltmarket'] });
    const p = new Player(new CollisionWorld(kit.colliders), kit, new Bus()),
      start = kit.spawns.find((s) => s.id === 'start').p;
    p.teleport(-2.2, 326.05, 3.4, Math.PI);
    let ride = 0;
    for (let t = 0; t < 30 && !(p.grounded && ride > 1); t += DT) {
      p.step(DT, {
        mx: 0,
        mz: 1,
        jump: t > 0.35 && t < 0.7,
        slide: false,
        tether: false,
        jumpHit: Math.abs(t - 0.35) < DT / 2,
        slideHit: false,
        tetherHit: false,
      });
      if (p.state === 'zip') ride += DT;
    }
    assert.ok(ride > 15, `the ride lasted ${ride.toFixed(1)} s`);
    assert.ok(
      Math.hypot(p.pos.x - start[0], p.pos.z - start[2]) < 14 && p.pos.y > 47.9,
      `ended at ${[p.pos.x, p.pos.y, p.pos.z].map((v) => v.toFixed(1))}`,
    );
  });
} else {
  const climb = process.argv[3] === 'climb',
    { r, moves } = climb
      ? run(['spire'], lines.THE_CLIMB, lines.CLIMB_START, { trace: true, charges: 3 })
      : run(['saltmarket'], lines.FIRST_LIGHT, null, { trace: true });
  console.log(r.late ?? `done in ${r.time.toFixed(1)} s`, '\n', moves.join(', '));
}
