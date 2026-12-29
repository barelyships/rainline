import test from 'node:test';
import assert from 'node:assert/strict';
import { Bus } from '../src/core/events.js';
import { Climate, AIR } from '../src/game/climate.js';
import { AREAS } from '../src/world/city.js';

const areas = Object.entries(AREAS).map(([id, { title, rects }]) => ({ id, title, rects }));

test('every part of town has a name and its own air', () => {
  for (const a of areas) {
    assert.ok(a.title, a.id);
    assert.ok(AIR[a.id], a.id);
  }
});
test('the air is that of the place in its middle, a mixture at the border, and the plain weather out on the water', () => {
  const c = new Climate(areas),
    at = (x, z) => {
      c.update(0, x, z, true);
      return c.now;
    };
  const middle = (id) => {
    const [x0, x1, z0, z1] = AREAS[id].rects[0];
    return at((x0 + x1) / 2, (z0 + z1) / 2);
  };
  for (const id of ['gantries', 'cisterns', 'lanternway'])
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(middle(id).hor[i] - AIR[id].hor[i]) < 0.02, id);
  const sea = at(2000, 2000);
  assert.deepEqual([sea.fog, ...sea.hor], [1, 1, 1, 1]);
  let last = at(-300, 60).hor[0];
  for (let x = -299; x < 300; x++) {
    const now = at(x, 60).hor[0];
    assert.ok(Math.abs(now - last) < 0.05, `a jump at x ${x}`);
    last = now;
  } // no visible seams anywhere on the way across
});
test('above the clouds every place is the same, and the weather itself is never touched', () => {
  const c = new Climate(areas),
    w = { hor: [1, 1, 1], core: [1, 1, 1], gnd: [1, 1, 1], tint: [1, 1, 1], mist: 1, fog: 1, rain: 0.6 };
  c.update(0, -205, 85, true);
  assert.ok(c.apply(w, 0).hor[0] > 1.5);
  assert.equal(c.apply(w, 0).rain, 0.6);
  assert.equal(c.apply(w, 1).hor[0], 1);
  assert.deepEqual(w.hor, [1, 1, 1]);
});
test('a place says its name when you arrive, not every time you brush its edge', () => {
  const bus = new Bus(),
    names = [];
  bus.on('place', ({ title, first }) => names.push([title, first]));
  const c = new Climate(areas, bus),
    stay = (x, z, s) => {
      for (let t = 0; t < s; t += 1 / 60) c.announce(1 / 60, x, z);
    };
  stay(0, 200, 3);
  stay(-130, 100, 0.3);
  stay(0, 200, 3);
  stay(-130, 100, 3);
  stay(0, 200, 5);
  assert.deepEqual(names, [
    ['Saltmarket', true],
    ['The Gantries', true],
  ]);
  stay(-130, 100, 200);
  stay(0, 200, 3);
  assert.deepEqual(names.at(-1), ['Saltmarket', false], 'after a while it is worth saying again');
});
