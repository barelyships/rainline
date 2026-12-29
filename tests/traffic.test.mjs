// Trains, drones and boats, checked against the city they move through. The city here is a plain grid of blocks with streets of different widths and
// a few towers, so that these tests do not depend on what the level authors are building.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit } from '../src/world/kit.js';
import { Bus } from '../src/core/events.js';
import { rng } from '../src/core/rng.js';
import { qConj, qRot, vdist, vlen, vsub } from '../src/core/m.js';
import { HULLS, RING_DROP, TRAIN, Traffic } from '../src/game/traffic.js';

/** Blocks on a 32 m grid with a wide avenue every third street, a tower here and there, things on the roofs, and open water below. */
function city(seed) {
  const k = new Kit(seed),
    r = rng(seed);
  k.district = 'grid';
  for (let i = -9; i <= 9; i++)
    for (let j = -9; j <= 9; j++) {
      const x = i * 32 + r.range(-2, 2),
        z = j * 32 + r.range(-2, 2),
        slim = i % 3 === 0 || j % 3 === 0 ? 8 : 0;
      if (Math.hypot(x, z) < 60) continue;
      const w = r.range(18, 25) - slim,
        d = r.range(18, 25) - slim,
        tower = r.chance(0.05),
        ring = Math.abs(Math.abs(x) - 113) < 18 || Math.abs(z - 115) < 18 || Math.abs(z + 95) < 18;
      const b = k.building({ x, z, w, d, top: tower && !ring ? 190 : r.range(42, 78), yaw: r.chance(0.2) ? r.range(-0.12, 0.12) : 0 });
      b.on(() => {
        k.box(r.range(-5, 5), 0, r.range(-5, 5), 3, 2.9, 3);
        k.cyl(r.range(-5, 5), 0, r.range(-5, 5), 1.6, 7);
      });
    }
  k.box(0, -4, 0, 36, 300, 36, { m: 'facade' });
  k.box(0, -1, 0, 4000, 1, 4000, { m: 'water', col: false });
  return k;
}
const kit = city('one'),
  statics = kit.anchors.length,
  traffic = new Traffic(kit),
  LAP = 240;
const copy = (x) => structuredClone(x);
const inside = (r, x, z, m = 0) => {
  const c = Math.cos(r.yaw),
    s = Math.sin(r.yaw),
    dx = x - r.x,
    dz = z - r.z;
  return Math.abs(c * dx - s * dz) < r.w / 2 + m && Math.abs(s * dx + c * dz) < r.d / 2 + m;
};
/** Distance from the centre line of the track, written down independently: a rectangle of circles with radius 34. */
const offTrack = (x, z) => {
  const dx = Math.abs(x) - (113 - 34),
    dz = Math.abs(z - 10) - (105 - 34);
  return Math.abs(Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - 34);
};

test('where things are depends on the time only', () => {
  const a = traffic.pose(),
    b = traffic.pose();
  for (const t of [0, 3.7, 411.25, 12345.6]) {
    traffic.at(t, a);
    for (const u of [99, 5, t]) traffic.at(u, b);
    assert.deepEqual(a, b);
  }
  assert.deepEqual(
    copy(new Traffic(city('one')).at(77.7, new Traffic(city('one')).pose())),
    copy(traffic.at(77.7, traffic.pose())),
    'the same city gets the same traffic',
  );
});

test('trains stay on the track, in one piece, and stop at the station', () => {
  const set = traffic.pose(),
    T = traffic.lapTime;
  let still = 0,
    top = 0;
  for (let t = 0; t < T; t += 0.05) {
    traffic.at(t, set);
    for (const { cars, speed } of set.trains) {
      top = Math.max(top, speed);
      assert.ok(speed >= 0 && speed < 34.5);
      cars.forEach((car, i) => {
        assert.ok(car.p[1] >= 92 && car.p[1] < 92.13);
        assert.ok(offTrack(car.p[0], car.p[2]) < 0.45, `car ${offTrack(car.p[0], car.p[2]).toFixed(2)} m off the line`);
        if (i) {
          const d = vdist(car.p, cars[i - 1].p);
          assert.ok(d > TRAIN.pitch - 0.8 && d < TRAIN.pitch + 0.01, `cars ${d} m apart`);
        }
      });
    }
    if (set.trains[0].speed < 0.02) {
      still += 0.05;
      assert.ok(vdist(set.trains[0].p, [113, 92, 0]) < 0.05, 'stops with its middle at the station');
    }
    assert.ok(vdist(set.trains[0].p, set.trains[1].p) > 120, 'the two trains keep to opposite sides');
  }
  assert.ok(Math.abs(still - TRAIN.stop) < 0.5, `stands still for ${still} s`);
  assert.ok(top > 30, `reaches ${top} m/s`);
  traffic.at(0, set);
  assert.equal(set.trains[0].doors, 1);
  traffic.at(5, set);
  assert.equal(set.trains[0].doors, 0);
});

test('a train comes by every 25 to 40 seconds, everywhere on the ring', () => {
  const set = traffic.pose();
  for (const [x, z] of [
    [113, 30],
    [0, -95],
    [-113, 60],
    [40, 115],
    [-100, 100],
  ]) {
    const passes = [];
    let last = Infinity,
      falling = false;
    for (let t = 0; t < 200; t += 0.1) {
      traffic.at(t, set);
      const d = Math.min(...set.trains.map((q) => Math.hypot(q.p[0] - x, q.p[2] - z)));
      if (d > last && falling && last < 12) passes.push(t);
      falling = d < last;
      last = d;
    }
    const gaps = passes.slice(1).map((t, i) => t - passes[i]);
    assert.ok(gaps.length >= 4 && gaps.every((g) => g > 25 && g < 40), `at ${x}, ${z}: ${gaps.map((g) => g.toFixed(1))}`);
  }
});

test('reported velocities are the real ones, for everything that can be held or stood on', () => {
  const h = 1e-3,
    checks = [...traffic.anchors, ...traffic.movers];
  let worst = 0;
  for (let t = 1; t < 60; t += 1.7) {
    traffic.step(t - h);
    const a = checks.map((c) => [...c.p]);
    traffic.step(t + h);
    const b = checks.map((c) => [...c.p]);
    traffic.step(t);
    checks.forEach((c, i) => {
      const v = vsub(b[i], a[i]).map((d) => d / (2 * h));
      worst = Math.max(worst, vlen(vsub(v, c.v)));
    });
  }
  assert.ok(worst < 1.6, `off by ${worst} m/s`); // what is missing is the lean of the cars and the sway of the drones
});

test('anchors and roofs are updated in place', () => {
  assert.equal(kit.anchors.length, statics + traffic.anchors.length);
  assert.equal(traffic.anchors.filter((a) => a.kind === 'train').length, 2 * TRAIN.cars * 4);
  assert.equal(traffic.movers.length, 2 * TRAIN.cars);
  const a = kit.anchors.at(-1),
    { p, v } = a,
    m = traffic.movers[3],
    at = m.p;
  traffic.step(10);
  const was = [...p];
  traffic.step(11);
  assert.ok(a.p === p && a.v === v && m.p === at && a.moving && vdist(was, p) > 0);
  for (let t = 0; t < 60; t += 3.3) {
    traffic.step(t);
    for (const { p: c, q, h } of traffic.movers) {
      const [, y] = qRot(q, [0, h[1], 0]);
      assert.ok(Math.abs(c[1] + y - 96.6) < 0.12, 'you stand at 96.6 m');
    }
    for (const g of traffic.anchors)
      if (g.kind === 'train') {
        const l = qRot(qConj(g.car.q), vsub(g.p, g.car.p));
        assert.ok(vdist(l, g.at) < 1e-9);
      } else assert.ok(Math.abs(vdist(g.p, g.drone.p) - RING_DROP) < 1e-9);
  }
});

test('the bus hears about a train once per visit', () => {
  const bus = new Bus(),
    heard = [],
    own = new Traffic(city('two'), bus);
  bus.on('train', (e) => heard.push({ ...e, t: own.t }));
  for (let t = 0; t < 163; t += 1 / 30) own.step(t, { x: 60, y: 60, z: 128 });
  assert.ok(heard.length >= 5 && heard.length <= 7, `${heard.length} visits`);
  heard.forEach(({ id, dist, t }, i) => {
    assert.ok(dist < 60 && dist > 45 && (id === 0 || id === 1));
    if (i) assert.ok(t - heard[i - 1].t > 25 && id !== heard[i - 1].id);
  });
});

test('drones fly smoothly, clear of the city, the trains and each other', () => {
  const set = traffic.pose(),
    n = set.drones.length,
    lifters = set.drones.filter((d) => d.kind === 'lifter').length;
  assert.ok(n >= 40 && n <= 60, `${n} drones`);
  assert.ok(lifters >= 10 && lifters <= 14, `${lifters} lifters`);
  let near = Infinity;
  const docked = new Set(),
    roofs = kit.roofs;
  for (let t = 0; t < LAP; t += 0.25) {
    traffic.at(t, set);
    set.drones.forEach((d, i) => {
      const [x, y, z] = d.p,
        [ux, uy, uz] = qRot(d.q, [0, 1, 0]);
      if (d.docked > 0.9) docked.add(i);
      assert.ok(y < 140.5 && y > 40 && d.speed < 16, `drone at ${y} m doing ${d.speed} m/s`);
      assert.ok(uy > 0.72 && Math.abs(Math.hypot(ux, uy, uz) - 1) < 1e-6, 'leans, but not wildly');
      for (const r of roofs)
        if (y < r.top + 0.3 && inside(r, x, z)) assert.fail(`drone ${i} is inside a building at ${d.p.map((v) => v.toFixed(1))}`);
      if (y > 88 && y < 99.5) assert.ok(offTrack(x, z) > 4, `drone ${i} is in the way of the trains`);
      for (let j = 0; j < i; j++) near = Math.min(near, vdist(d.p, set.drones[j].p));
    });
  }
  assert.ok(near > 1.6, `two drones come within ${near.toFixed(2)} m`);
  assert.ok(docked.size >= 18, `${docked.size} of them come home to a cradle`);
});

test('parcels are let down on a roof and stay there', () => {
  const set = traffic.pose(),
    left = new Map();
  for (let t = 0; t < LAP; t += 0.2) {
    traffic.at(t, set);
    for (const { id, p, cargo, kind } of set.drones) {
      assert.ok(kind === 'courier' || !cargo.on);
      if (!cargo.on) continue;
      const away = vdist(p, cargo.p);
      if (away < 5.5) continue; // still on its line
      const spot = cargo.p.map((v) => v.toFixed(3)).join();
      if (left.has(id)) assert.equal(left.get(id), spot, 'it does not move once it is there');
      left.set(id, spot);
      assert.ok(
        kit.roofs.some((r) => inside(r, cargo.p[0], cargo.p[2], -0.4) && Math.abs(cargo.p[1] - r.top) < 0.4),
        'on top of a roof',
      );
    }
  }
  assert.ok(left.size > 18);
});

test("boats keep to the water, to the right, and out of each other's way", () => {
  const set = traffic.pose(),
    kinds = set.boats.map((b) => b.kind);
  assert.ok(kinds.length >= 10 && kinds.length <= 14, `${kinds.length} boats`);
  for (const kind of Object.keys(HULLS)) assert.ok(kinds.includes(kind), `there is no ${kind}`);
  const corners = ({ kind, p, dir }, grow = 0) => {
    const [l, b] = HULLS[kind],
      a = l / 2 + grow,
      w = b + grow;
    return [
      [a, w],
      [a, -w],
      [-a, -w],
      [-a, w],
    ].map(([u, v]) => [p[0] + dir[0] * u + dir[2] * v, p[2] + dir[2] * u - dir[0] * v]);
  };
  /** Do two convex outlines overlap? Separating axes. */
  const overlap = (a, b) => {
    for (const [p, q] of [
      [a, b],
      [b, a],
    ])
      for (let i = 0; i < 4; i++) {
        const nx = p[(i + 1) % 4][1] - p[i][1],
          nz = p[i][0] - p[(i + 1) % 4][0],
          A = p.map((c) => c[0] * nx + c[1] * nz),
          Q = q.map((c) => c[0] * nx + c[1] * nz);
        if (Math.max(...A) < Math.min(...Q) || Math.max(...Q) < Math.min(...A)) return false;
      }
    return true;
  };
  for (let t = 0; t < LAP; t += 0.5) {
    traffic.at(t, set);
    const hulls = set.boats.map((b) => corners(b));
    set.boats.forEach((b, i) => {
      assert.ok(b.speed > 0.8 && b.speed < 9.5, `${b.kind} at ${b.speed} m/s`);
      for (const [x, z] of hulls[i])
        for (const r of kit.roofs) if (inside(r, x, z)) assert.fail(`a ${b.kind} runs into a wall at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      for (let j = 0; j < i; j++)
        if (vdist(b.p, set.boats[j].p) < 30) assert.ok(!overlap(hulls[i], hulls[j]), `${b.kind} and ${set.boats[j].kind} collide at t = ${t}`);
    });
  }
});

test('a step is cheap', () => {
  for (let i = 0; i < 4000; i++) traffic.step(i / 120);
  const t0 = process.cpuUsage().user;
  for (let i = 0; i < 4000; i++) traffic.step(i / 120, { x: 0, y: 60, z: 0 });
  const us = (process.cpuUsage().user - t0) / 4000;
  assert.ok(us < 150, `${us} microseconds`);
});
