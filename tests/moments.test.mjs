import test from 'node:test';
import assert from 'node:assert/strict';
import { Moments } from '../src/game/moments.js';
import { Bus } from '../src/core/events.js';

const run = (m, seconds, on = true) => {
  let world = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    m.update(1 / 60, on);
    world += m.pace / 60;
  }
  return world;
};

test('lighting a lantern slows time down for a moment and brings the bars, and both go away again', () => {
  const bus = new Bus(),
    m = new Moments(bus, { cinema: 'full' });
  bus.emit('lantern', {});
  run(m, 1);
  assert.ok(m.pace < 0.32);
  assert.ok(m.frame > 0.9);
  run(m, 9);
  assert.equal(m.pace, 1);
  assert.equal(m.frame, 0);
});
test('big flings get a small moment, but not one after the other', () => {
  const bus = new Bus(),
    m = new Moments(bus, { cinema: 'full' }),
    fling = () => bus.emit('tether-off', { reason: 'release', speed: 24 });
  run(m, 5);
  fling();
  run(m, 0.3);
  assert.ok(m.pace < 0.7);
  run(m, 4);
  fling();
  run(m, 0.3);
  assert.equal(m.pace, 1);
  run(m, 16);
  bus.emit('tether-off', { reason: 'arrive', speed: 24 });
  run(m, 0.3);
  assert.equal(m.pace, 1);
});
test('with the film look off or subtle, time always runs normally', () => {
  for (const cinema of ['subtle', 'off']) {
    const bus = new Bus(),
      m = new Moments(bus, { cinema });
    bus.emit('lantern', {});
    assert.ok(Math.abs(run(m, 4) - 4) < 0.02);
    assert.equal(m.frame, 0);
  }
});
test('a menu stops the clock of a moment', () => {
  const bus = new Bus(),
    m = new Moments(bus, { cinema: 'full' });
  bus.emit('lantern', {});
  run(m, 30, false);
  run(m, 0.6);
  assert.ok(m.pace < 0.4);
});
