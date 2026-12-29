// Collision tests. The narrow phase is checked against slow references that share no code with it:
// point-to-shape distances written from the definition, dense sampling along segments, and sphere tracing along rays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld, Contacts, WALKABLE } from '../src/world/collision.js';
import { rng } from '../src/core/rng.js';
import { DEG, qConj, qEuler, qNorm, qRot, vsub, vlen } from '../src/core/m.js';

const R = 0.35,
  H = 1.8,
  DT = 1 / 120;

// ---- slow references ------------------------------------------------------------------------------------------------

/** Distance from a point to the surface of a solid shape, 0 when the point is inside. */
function pointDistance(col, p) {
  const l = qRot(qConj(qNorm(col.q)), vsub(p, col.p));
  if (col.k === 'box') return vlen(l.map((v, i) => Math.max(0, Math.abs(v) - col.h[i])));
  return Math.hypot(Math.max(0, Math.hypot(l[0], l[2]) - col.r), Math.max(0, Math.abs(l[1]) - col.hh));
}

/** Smallest distance between a shape and the axis of a capsule: coarse scan, then ternary search (the distance is convex). */
function axisDistance(col, x, y, z, r, h) {
  const at = (t) => pointDistance(col, [x, y + r + t * (h - 2 * r), z]);
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 80; i++) {
    const a = lo + (hi - lo) / 3,
      b = hi - (hi - lo) / 3;
    if (at(a) <= at(b)) hi = b;
    else lo = a;
  }
  return at((lo + hi) / 2);
}

/** First distance at which a ray touches a shape, by sphere tracing. Infinity when it misses. */
function traceDistance(col, o, d, max) {
  let t = 0;
  for (let i = 0; i < 4000 && t < max; i++) {
    const gap = pointDistance(col, [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]);
    if (gap < 1e-7) return t;
    t += gap;
  }
  return Infinity;
}

const randomShape = (rand, spread = 0, tilt = true) => {
  const q = tilt && rand.chance(0.6) ? qEuler(rand.range(-3.1, 3.1), rand.range(-1.5, 1.5), rand.range(-1.5, 1.5)) : qEuler(rand.range(-3.1, 3.1));
  const p = [rand.range(-spread, spread), rand.range(-spread / 4, spread / 4), rand.range(-spread, spread)];
  return rand.chance(0.6)
    ? { k: 'box', p, q, h: [rand.range(0.05, 1.5), rand.range(0.05, 1.5), rand.range(0.05, 1.5)], f: 0, s: 'concrete' }
    : { k: 'cyl', p, q, r: rand.range(0.05, 1.2), hh: rand.range(0.05, 1.5), f: 0, s: 'metal' };
};
const box = (x, y, z, w, h, d, o = {}) => ({
  k: 'box',
  p: [x, y + h / 2, z],
  q: qEuler(o.yaw || 0, o.pitch || 0, o.roll || 0),
  h: [w / 2, h / 2, d / 2],
  f: o.f ?? 0,
  s: o.s ?? 'concrete',
});
const unit = (rand) => {
  const v = [rand.gauss(), rand.gauss(), rand.gauss()],
    l = vlen(v);
  return v.map((c) => c / l);
};

// ---- contacts -------------------------------------------------------------------------------------------------------

test('capsule contacts match a brute-force closest point for boxes and cylinders of any rotation', () => {
  const rand = rng(1),
    out = new Contacts();
  let touching = 0,
    worst = 0;
  for (let i = 0; i < 8000; i++) {
    const col = randomShape(rand),
      world = new CollisionWorld([col]);
    const x = rand.range(-1.5, 1.5),
      y = rand.range(-2.4, 1.2),
      z = rand.range(-1.5, 1.5),
      h = rand.chance(0.3) ? 0.95 : H;
    const d = axisDistance(col, x, y, z, R, h);
    world.capsule(x, y, z, R, h, out);
    if (d >= R - 1e-6) {
      assert.ok(out.n === 0 || out.depth[0] < 1e-5, `phantom contact, distance ${d}, depth ${out.depth[0]}`);
      continue;
    }
    assert.equal(out.n, 1, `missed contact at distance ${d}`);
    touching++;
    if (d > 1e-6) worst = Math.max(worst, Math.abs(R - d - out.depth[0]));
    assert.ok(Math.abs(Math.hypot(out.nx[0], out.ny[0], out.nz[0]) - 1) < 1e-9, 'unit normal');
    // following the normal by the depth must resolve the overlap, also when the axis started deep inside
    const k = out.depth[0] + 1e-6;
    const after = axisDistance(col, x + out.nx[0] * k, y + out.ny[0] * k, z + out.nz[0] * k, R, h);
    assert.ok(after > R - 2e-3, `still ${R - after} deep after following the contact (${col.k}, started at distance ${d})`);
  }
  assert.ok(touching > 1500, `only ${touching} samples touched`);
  assert.ok(worst < 1e-5, `depth is off by ${worst}`);
});

test('contact points lie on the surface they belong to', () => {
  const rand = rng(2),
    out = new Contacts();
  for (let i = 0; i < 2000; i++) {
    const col = randomShape(rand);
    new CollisionWorld([col]).capsule(rand.range(-2, 2), rand.range(-3, 2), rand.range(-2, 2), R, H, out);
    if (out.n && out.depth[0] < R) assert.ok(pointDistance(col, [out.px[0], out.py[0], out.pz[0]]) < 1e-6);
  }
});

test('a capsule that starts deep inside a crowd of shapes works its way out', () => {
  const rand = rng(3),
    out = new Contacts();
  for (let i = 0; i < 300; i++) {
    const world = new CollisionWorld([box(0, 0, 0, rand.range(1, 6), rand.range(2, 9), rand.range(1, 6), { yaw: rand.range(0, 3) })]);
    let [x, y, z] = [rand.range(-0.4, 0.4), rand.range(0, 2), rand.range(-0.4, 0.4)];
    for (let n = 0; n < 4; n++) {
      world.capsule(x, y, z, R, H, out);
      if (out.n) {
        x += out.nx[0] * out.depth[0];
        y += out.ny[0] * out.depth[0];
        z += out.nz[0] * out.depth[0];
      }
    }
    world.capsule(x, y, z, R, H, out);
    assert.ok(out.n === 0 || out.depth[0] < 1e-6);
  }
});

test('nothing tunnels through a 0.1 m wall at 40 m/s and 120 Hz', () => {
  const out = new Contacts();
  for (const yaw of [0, 0.4, 1.1])
    for (const pitch of [0, 0.3])
      for (let start = 0; start < 40; start++) {
        const wall = box(0, -40, 0, 40, 80, 0.1, { yaw, pitch }),
          world = new CollisionWorld([wall]);
        const n = [Math.sin(yaw), Math.cos(yaw)],
          face = qRot(wall.q, [0, 0, 1]);
        let x = n[0] * (3 + start * 0.01),
          y = 0,
          z = n[1] * (3 + start * 0.01);
        for (let i = 0; i < 60; i++) {
          x -= n[0] * 40 * DT;
          z -= n[1] * 40 * DT;
          for (let k = 0; k < 3; k++) {
            world.capsule(x, y, z, R, H, out);
            for (let c = 0; c < out.n; c++) {
              x += out.nx[c] * out.depth[c];
              y += out.ny[c] * out.depth[c];
              z += out.nz[c] * out.depth[c];
            }
          }
        }
        const side = x * face[0] + (y + H / 2) * face[1] + z * face[2];
        assert.ok(side > 0, `went through (yaw ${yaw}, pitch ${pitch}, start ${start})`);
      }
});

// ---- rays -----------------------------------------------------------------------------------------------------------

test('rays agree with sphere tracing for every kind of shape', () => {
  const rand = rng(4);
  let hits = 0;
  for (let i = 0; i < 4000; i++) {
    const col = randomShape(rand),
      world = new CollisionWorld([col]);
    const o = [rand.range(-5, 5), rand.range(-5, 5), rand.range(-5, 5)],
      aim = [rand.range(-1, 1), rand.range(-1, 1), rand.range(-1, 1)];
    if (pointDistance(col, o) === 0) continue;
    const d = rand.chance(0.7)
      ? (() => {
          const v = vsub(aim, o),
            l = vlen(v);
          return v.map((c) => c / l);
        })()
      : unit(rand);
    const t = traceDistance(col, o, d, 20),
      hit = world.raycast(...o, ...d, 20);
    if (t === Infinity) {
      if (hit) assert.ok(traceDistance(col, o, d, hit.t + 1e-3) < Infinity || grazes(col, hit), 'phantom hit');
      continue;
    }
    assert.ok(hit, 'missed');
    hits++;
    assert.ok(Math.abs(hit.t - t) < 2e-3, `t ${hit.t} but traced ${t}`);
    assert.ok(hit.nx * d[0] + hit.ny * d[1] + hit.nz * d[2] <= 1e-9, 'normal faces the ray');
    assert.equal(hit.col, col);
  }
  assert.ok(hits > 1000);
});
const grazes = (col, hit) => pointDistance(col, [hit.x, hit.y, hit.z]) < 1e-3;

test('the grid returns exactly what testing every collider would', () => {
  const rand = rng(5),
    colliders = Array.from({ length: 700 }, () => randomShape(rand, 45));
  for (let i = 0; i < 12; i++)
    colliders.push(
      box(rand.range(-40, 40), -20, rand.range(-40, 40), rand.range(8, 40), rand.range(5, 30), rand.range(8, 40), { yaw: rand.range(0, 3) }),
    );
  const world = new CollisionWorld(colliders),
    alone = colliders.map((c) => new CollisionWorld([c]));
  for (let i = 0; i < 1500; i++) {
    const o = [rand.range(-60, 60), rand.range(-15, 20), rand.range(-60, 60)];
    const d = rand.chance(0.1) ? [0, -1, 0] : rand.chance(0.1) ? [1, 0, 0] : unit(rand),
      max = rand.range(1, 90);
    const all = alone.map((w) => w.raycast(...o, ...d, max)).filter(Boolean);
    const nearest = all.reduce((b, h) => (!b || h.t < b.t ? h : b), null),
      hit = world.raycast(...o, ...d, max);
    assert.equal(!!hit, !!nearest);
    if (hit) assert.ok(Math.abs(hit.t - nearest.t) < 1e-9);
  }
  const out = new Contacts(64),
    one = new Contacts(64);
  for (let i = 0; i < 1500; i++) {
    const p = [rand.range(-48, 48), rand.range(-14, 14), rand.range(-48, 48)];
    world.capsule(...p, R, H, out);
    assert.equal(
      out.n,
      alone.reduce((n, w) => n + w.capsule(...p, R, H, one).n, 0),
    );
  }
});

test('ground finds the highest surface at or below a height', () => {
  const world = new CollisionWorld([box(0, 0, 0, 10, 40, 10), box(0, 43, 0, 4, 1, 4, { s: 'metal' }), box(20, 0, 0, 4, 2, 8, { pitch: -0.3 })]);
  assert.equal(world.ground(0, 0, 50).y, 44);
  assert.equal(world.ground(0, 0, 50).col.s, 'metal');
  assert.equal(world.ground(0, 0, 44).y, 44, 'a surface at exactly the asked height counts');
  assert.ok(Math.abs(world.ground(0, 0, 42.9).y - 40) < 1e-9, 'under the shelf');
  assert.equal(world.ground(0, 0, 50, 3), null, 'nothing within the allowed drop');
  assert.equal(world.ground(12, 0, 50), null, 'open water');
  const slope = world.ground(20, 1, 10).y - world.ground(20, 0, 10).y;
  assert.ok(Math.abs(Math.abs(slope) - Math.tan(0.3)) < 1e-9);
});

test('rays respect ignored flags and pass through shapes they start in', () => {
  const world = new CollisionWorld([box(0, 0, 0, 1, 1, 1, { f: 2 }), box(0, 0, 3, 1, 1, 1, { f: 0 })]);
  assert.ok(Math.abs(world.raycast(0, 0.5, -5, 0, 0, 1, 20).t - 4.5) < 1e-9);
  assert.ok(Math.abs(world.raycast(0, 0.5, -5, 0, 0, 1, 20, 2).t - 7.5) < 1e-9);
  assert.ok(Math.abs(world.raycast(0, 0.5, 0, 0, 0, 1, 20).t - 2.5) < 1e-9);
  assert.equal(world.raycast(0, 0.5, 0, 0, 0, 1, 2.4), null);
});

test('nonsense input cannot hang or crash a query', () => {
  const world = new CollisionWorld([box(0, 0, 0, 4, 4, 4)]);
  assert.equal(world.raycast(0, 9, 0, 0, 0, 0, 50), null);
  assert.equal(world.raycast(0, 9, 0, NaN, NaN, NaN, 50), null);
  assert.equal(world.raycast(NaN, 9, 0, 0, -1, 0, 50), null);
  assert.equal(world.raycast(1e6, 9, 1e6, 0.6, 0, 0.8, 1e9), null, 'far outside the grid, looking away');
  assert.ok(world.raycast(-1e4, 2, 0, 1, 0, 0, Infinity), 'far outside the grid, looking in');
  assert.equal(new CollisionWorld([]).raycast(0, 9, 0, 0, -1, 0, 50), null, 'an empty world');
  assert.equal(new CollisionWorld([]).capsule(0, 0, 0, R, H).n, 0);
});

// ---- standing -------------------------------------------------------------------------------------------------------

test('support rolls smoothly over a kerb, then stands flat until the lip', () => {
  const world = new CollisionWorld([box(0, -1, 0, 20, 1, 20), box(0, 0, 5, 20, 0.3, 10)]),
    s = {}; // kerb edge at z = 0
  let y = 0,
    last = 0,
    steepest = 0;
  for (let z = -1; z < 0.5; z += 0.005) {
    assert.ok(world.support(0, y, z, R, 0.42, 0.42, 0.24, s));
    y = s.y;
    assert.ok(y >= last - 1e-9, 'never dips on the way up');
    steepest = Math.max(steepest, y - last);
    last = y;
  }
  assert.ok(Math.abs(y - 0.3) < 1e-9);
  assert.ok(steepest < 0.08, `one 5 mm move lifted the body by ${steepest}`);
  world.support(0, 0.3, -0.2, R, 0.42, 0.42, 0.24, s);
  assert.equal(s.y, 0.3, 'still flat 0.2 m past the edge');
  world.support(0, 0.3, -0.3, R, 0.42, 0.42, 0.24, s);
  assert.ok(s.y < 0.3, 'let go beyond the lip');
  assert.equal(world.support(0, 0, -1, R, 0.2, 0.2, 0.24, s) && s.y, 0);
});

test('support refuses what is too tall to step on, on upright and tilted shapes', () => {
  const s = {};
  for (const roll of [0, 0.02]) {
    const world = new CollisionWorld([box(0, -1, 0, 20, 1, 20), box(0, 0, 5, 4, 0.6, 10, { roll })]);
    for (let z = -0.6; z < 0.2; z += 0.01) {
      world.support(0, 0, z, R, 0.42, 0.42, 0.24, s);
      assert.ok(s.y < 0.01, `climbed to ${s.y} (roll ${roll})`);
    }
  }
});

test('support on slopes: walkable up to 48 degrees, resting without overlap', () => {
  const s = {},
    out = new Contacts();
  for (const deg of [5, 20, 35, 47, 52, 65]) {
    const world = new CollisionWorld([box(0, -3, 0, 8, 3, 8, { pitch: deg * DEG })]);
    const found = world.support(0, 0, 0, R, 1.2, 3, 0.24, s);
    if (deg > 48) {
      assert.ok(!found || !s.firm, `${deg} degrees must not hold`);
      continue;
    }
    assert.ok(found && s.firm && s.ny >= WALKABLE);
    assert.ok(Math.abs(s.ny - Math.cos(deg * DEG)) < 1e-6);
    world.capsule(0, s.y, 0, R, H, out);
    assert.ok(out.n === 0 || out.depth[0] < 1e-6, 'rests on the surface');
  }
});

test('support rests on a lying pipe', () => {
  const world = new CollisionWorld([
      { k: 'cyl', p: [0, 0.15, 0], q: qEuler(0, 0, Math.PI / 2), r: 0.15, hh: 3, f: 0, s: 'metal' },
      box(0, -1, 0, 20, 1, 20),
    ]),
    s = {};
  assert.ok(world.support(1, 0.2, 0, R, 0.42, 0.42, 0.24, s));
  assert.ok(Math.abs(s.y - 0.3) < 1e-6);
  assert.ok(Math.abs(world.topNear(0, 1, 0.1) - 0.3) < 1e-9);
});

// ---- cost -----------------------------------------------------------------------------------------------------------

test('a city of 20 000 colliders builds quickly and answers in microseconds', () => {
  const rand = rng(6),
    colliders = [];
  for (let i = 0; i < 300; i++)
    colliders.push(
      box(rand.range(-290, 290), -6, rand.range(-250, 285), rand.range(12, 34), rand.range(40, 90), rand.range(12, 34), {
        yaw: rand.pick([0, 0, 0.2]),
      }),
    );
  for (let i = 0; i < 19700; i++) colliders.push({ ...randomShape(rand), p: [rand.range(-290, 290), rand.range(36, 90), rand.range(-250, 285)] });
  const time = (fn) => {
    const t = performance.now();
    fn();
    return performance.now() - t;
  };
  let world;
  const build = time(() => {
    world = new CollisionWorld(colliders);
  });
  const out = new Contacts(),
    n = 100000;
  const spot = () => [rand.range(-280, 280), rand.range(36, 90), rand.range(-240, 280)];
  const spots = Array.from({ length: 2000 }, spot),
    dirs = Array.from({ length: 2000 }, () => unit(rand)),
    hit = {};
  const capsule =
    time(() => {
      for (let i = 0; i < n; i++) world.capsule(...spots[i % 2000], R, H, out);
    }) / n;
  const ray =
    time(() => {
      for (let i = 0; i < n; i++) world.raycast(...spots[i % 2000], ...dirs[i % 2000], 45, 0, hit);
    }) / n;
  console.log(`  build ${build.toFixed(0)} ms, capsule ${(capsule * 1000).toFixed(2)} us, 45 m ray ${(ray * 1000).toFixed(2)} us`);
  assert.ok(build < 3000 && capsule < 0.02 && ray < 0.06);
});
