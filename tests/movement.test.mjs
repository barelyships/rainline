// Movement tests. Level designers build to the numbers in docs/ARCHITECTURE.md (section 3); these tests run the controller on small
// courses and measure what it really does: which gaps can be crossed, which walls can be climbed, how long a wallrun is.
// After that come the things that must hold everywhere: smooth motion, identical replays, and minutes of random input in random cities.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit, F } from '../src/world/kit.js';
import { CollisionWorld, Contacts } from '../src/world/collision.js';
import { Player, MOVE } from '../src/player/controller.js';
import { Autopilot } from '../src/player/autopilot.js';
import { Bus } from '../src/core/events.js';
import { rng } from '../src/core/rng.js';
import { DEG } from '../src/core/m.js';
import { testCity } from '../tools/playtest.mjs';

const DT = 1 / 120;
const near = (value, target, tolerance, what) =>
  assert.ok(Math.abs(value - target) <= tolerance, `${what}: ${value.toFixed(3)}, expected ${target} +- ${tolerance}`);
const between = (value, lo, hi, what) => assert.ok(value >= lo && value <= hi, `${what}: ${value.toFixed(3)}, expected ${lo} to ${hi}`);

// ---- a small lab ----------------------------------------------------------------------------------------------------

/** Turns "which keys are down" into the controller's input, with the one-step ...Hit flags. */
function keyboard() {
  const held = { jump: false, slide: false, tether: false };
  return (keys = {}) => {
    const input = { mx: 0, mz: 0, jump: false, slide: false, tether: false, ...keys };
    for (const k of ['jump', 'slide', 'tether']) {
      input[k] = !!input[k];
      input[k + 'Hit'] = input[k] && !held[k];
      held[k] = input[k];
    }
    return input;
  };
}

function setUp(build, { at = [0, 10, 0], yaw = 0, pitch = 0, charges = 1 } = {}) {
  const kit = new Kit('course');
  build(kit);
  const world = new CollisionWorld(kit.colliders),
    bus = new Bus(),
    player = new Player(world, kit, bus),
    events = [];
  player.teleport(...at, yaw);
  player.pitch = pitch;
  player.charges = player.maxCharges = charges;
  bus.on('*', (name, p) => events.push({ name, ...p, time: events.now }));
  return { kit, world, bus, player, events };
}

/** Runs `keys(t, player)` on a course for `seconds` and records every step. */
function run(build, { seconds = 3, keys = () => ({ mz: 1 }), ...start } = {}) {
  const lab = setUp(build, start),
    { player, events } = lab,
    press = keyboard(),
    trace = [];
  for (let i = 0; i < seconds / DT; i++) {
    const t = (events.now = i * DT);
    player.step(DT, press(keys(t, player)));
    const { pos, vel } = player;
    trace.push({
      t: t + DT,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: vel.x,
      vy: vel.y,
      vz: vel.z,
      speed: player.speed,
      eye: pos.y + player.eyeH,
      state: player.state,
      tether: player.tether.on,
    });
  }
  const has = (name) => events.some((e) => e.name === name);
  return {
    ...lab,
    trace,
    has,
    last: trace.at(-1),
    all: (name) => events.filter((e) => e.name === name),
    during: (state) => trace.filter((s) => s.state === state),
  };
}

const floor = (k) => k.box(0, 0, 0, 80, 10, 400);
/** Two roofs with a gap between z = 0 and z = -gap; the far one is `drop` lower. The runner starts 14 m before the edge. */
const gapCourse =
  (gap, drop = 0) =>
  (k) => {
    k.box(0, 0, 25, 20, 10, 50);
    k.box(0, 0, -gap - 15, 20, 10 - drop, 30);
  };
/** Tries to cross a gap with one jump, pressed `early` metres before the edge. */
function leap(gap, drop, early) {
  const r = run(gapCourse(gap, drop), { at: [0, 10, 14], seconds: 4, keys: (t, p) => ({ mz: 1, jump: p.pos.z < early && p.pos.y > 4 }) });
  return { crossed: r.trace.some((s) => s.state === 'ground' && s.z < -gap - 0.5), caught: r.has('mantle') || r.has('vault') };
}
const lookAt = (p, x, y, z) => {
  const dx = x - p.pos.x,
    dy = y - p.pos.y - p.eyeH,
    dz = z - p.pos.z;
  p.yaw = Math.atan2(-dx, -dz);
  p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
};

// ---- running --------------------------------------------------------------------------------------------------------

test('run: most of the speed at once, 8.8 m/s after 0.9 s, 10.5 with flow', () => {
  const r = run(floor, { at: [0, 10, 190], seconds: 9 }),
    at = (t) => r.trace[Math.round(t / DT) - 1].speed;
  between(at(0.35), 0.75 * 8.8, 0.85 * 8.8, 'speed after 0.35 s');
  between(at(0.9), 8.6, 9.0, 'speed after 0.9 s');
  between(at(8.5), 10.3, 10.55, 'speed with full flow');
  for (let i = 1; i < r.trace.length; i++) assert.ok(r.trace[i].speed >= r.trace[i - 1].speed - 1e-9, 'never dips');
  assert.ok(
    r.trace.every((s) => s.x === 0 && s.y === 10),
    'dead straight on flat ground',
  );
});

test('run: stops and turns without ice', () => {
  const stop = run(floor, { at: [0, 10, 100], seconds: 3, keys: (t) => ({ mz: t < 2 ? 1 : 0 }) });
  const halt = stop.trace.findIndex((s) => s.t > 2 && s.speed < 0.01),
    z0 = stop.trace[Math.round(2 / DT)].z;
  assert.ok(halt > 0);
  between(z0 - stop.trace[halt].z, 0.6, 1.6, 'stopping distance');
  const turn = run(floor, {
    at: [0, 10, 100],
    seconds: 3,
    keys: (t, p) => {
      if (t >= 2) p.yaw = Math.PI / 2;
      return { mz: 1 };
    },
  });
  const after = turn.trace[Math.round(2.25 / DT)];
  assert.ok(Math.atan2(Math.abs(after.vz), -after.vx) < 12 * DEG, 'a quarter turn is done after 0.25 s');
  assert.ok(after.speed > 6, 'and keeps most of its speed');
  const back = run(floor, {
    at: [0, 10, 100],
    seconds: 4,
    keys: (t, p) => {
      if (t >= 2) p.yaw = Math.PI;
      return { mz: 1 };
    },
  });
  assert.ok(back.trace[Math.round(2.6 / DT)].vz > 6, 'an about-turn is running again after 0.6 s');
});

test('body: squeezes through a 0.8 m gap but not through a 0.6 m one', () => {
  const door = (w) => (k) => {
    floor(k);
    for (const s of [-1, 1]) k.box(s * (2 + w / 2), 10, 0, 4, 6, 1);
  };
  assert.ok(run(door(0.8), { at: [0, 10, 8] }).last.z < -3);
  const r = run(door(0.6), { at: [0, 10, 8] });
  assert.ok(
    r.trace.every((s) => s.z > 0.5 || s.y > 15),
    'does not fit',
  );
});

test('steps up to 0.4 m and slopes up to 47 degrees are simply walked', () => {
  for (const rise of [0.1, 0.25, 0.4]) {
    const r = run(
      (k) => {
        floor(k);
        k.box(0, 10, -10, 10, rise, 20);
      },
      { at: [0, 10, 12], seconds: 2.5 },
    );
    assert.equal(r.events.filter((e) => e.name !== 'step').length, 0, `no special move for a ${rise} m step`);
    near(r.trace.find((s) => s.z < -2).y, 10 + rise, 1e-6, 'on top');
    assert.ok(Math.min(...r.trace.filter((s) => s.z < 2).map((s) => s.speed)) > 8.5, 'at full speed');
  }
  const ramp = (deg) => (k) => {
    const a = deg * DEG;
    k.box(0, 0, 25, 20, 10, 50);
    k.ramp([0, 10, 0], [0, 10 + 12 * Math.sin(a), -12 * Math.cos(a)], 6, 0.4);
  };
  for (const deg of [20, 35, 47])
    assert.ok(
      run(ramp(deg), { at: [0, 10, 10] }).trace.some((s) => s.y > 9.9 + 11 * Math.sin(deg * DEG)),
      `${deg} degrees`,
    );
  assert.ok(
    run(ramp(58), { at: [0, 10, 10] }).trace.every((s) => s.y < 10 + 6),
    '58 degrees cannot be walked up',
  );
});

// ---- jumping and falling --------------------------------------------------------------------------------------------

test('jump: 1.45 m high and 0.78 s long; a tap is lower', () => {
  const hop = (hold) => {
    const a = run(floor, { at: [0, 10, 100], keys: (t) => ({ mz: 1, jump: t > 1.5 && t < 1.5 + hold }) }).during('air');
    return { rise: Math.max(...a.map((s) => s.y)) - 10, time: a.length * DT };
  };
  const full = hop(1),
    tap = hop(0.02);
  near(full.rise, 1.45, 0.02, 'height');
  near(full.time, 0.78, 0.015, 'air time');
  between(tap.rise, 0.8, 1.1, 'height of a tap');
});

test('gaps: 5.5 m is easy, 7 m is standard, 8.5 m needs the hands, 11 m is out of reach', () => {
  for (const early of [0, 0.5, 1, 1.5]) assert.deepEqual(leap(5.5, 0, early), { crossed: true, caught: false }, `5.5 m, jumping ${early} m early`);
  for (const early of [0, 0.4]) assert.deepEqual(leap(7, 0, early), { crossed: true, caught: false }, `7 m, jumping ${early} m early`);
  for (const early of [0, 0.4, 0.8]) assert.deepEqual(leap(8.5, 0, early), { crossed: true, caught: true }, `8.5 m, jumping ${early} m early`);
  for (const early of [-0.2, 0, 0.4, 0.8]) assert.equal(leap(11, 0, early).crossed, false, `11 m, jumping ${early} m early`);
  assert.ok(leap(9, 2.2, 0.4).crossed, 'a lower roof is further within reach');
});

test('coyote time and jump buffer', () => {
  const late = (delay) => {
    let left = null;
    return run(gapCourse(30), {
      at: [0, 10, 14],
      keys: (t, p) => {
        if (left === null && p.state === 'air') left = t;
        return { mz: 1, jump: left !== null && t >= left + delay };
      },
    }).has('jump');
  };
  assert.ok(late(0.09), 'a jump 0.09 s after the edge counts');
  assert.ok(!late(0.16), 'one after 0.16 s does not');
  const early = (lead) => {
    const jumps = run(floor, { at: [0, 10, 100], keys: (t) => ({ mz: 1, jump: (t > 1 && t < 1.3) || (t > 1.783 - lead && t < 2.2) }) }).all('jump');
    return jumps.length === 2;
  };
  assert.ok(early(0.1), 'a jump 0.1 s before landing is remembered');
  assert.ok(!early(0.25), 'one 0.25 s before landing is not');
});

test('air control turns the flight but never adds speed', () => {
  const rand = rng(3);
  for (let i = 0; i < 40; i++) {
    let mx = 0,
      mz = 1,
      spin = 0;
    const r = run((k) => k.box(0, 0, 0, 400, 60, 400), {
      at: [0, 60, 0],
      seconds: 2.4,
      keys: (t, p) => {
        if (t > 1) {
          if (rand.chance(0.05)) {
            mx = rand.pick([-1, 0, 1]);
            mz = rand.pick([-1, 0, 1]);
            spin = rand.range(-12, 12);
          }
          p.yaw += spin * DT;
        }
        return { mx, mz, jump: t > 1 };
      },
    });
    const air = r.during('air'),
      start = air[0].speed;
    assert.ok(
      air.every((s) => s.speed <= Math.max(start, MOVE.airRun) + 1e-6),
      'gained speed by wiggling',
    );
  }
  const bend = run((k) => k.box(0, 0, 0, 400, 60, 400), {
    at: [0, 60, 0],
    seconds: 2,
    keys: (t, p) => {
      if (t > 1) p.yaw = Math.PI / 2;
      return { mz: 1, jump: t > 1 };
    },
  }).during('air');
  assert.ok(Math.atan2(-bend.at(-1).vx, -bend.at(-1).vz) > 60 * DEG, 'one jump is enough to turn more than 60 degrees');
});

test('drops: free up to 3.2 m, costly beyond, a roll or something soft forgives', () => {
  const drop = (h, { roll = false, soft = false } = {}) => {
    const r = run(
      (k) => {
        k.box(0, 0, 25, 20, 60, 50);
        k.box(0, 0, -60, 40, 60 - h, 120, { f: soft ? F.SOFT : 0 });
      },
      { at: [0, 60, 12], seconds: 4.5, keys: (t, p) => ({ mz: 1, slide: roll && p.state === 'air' && p.pos.y < 60 - h + 1.8 }) },
    );
    const land = r.all('land')[0],
      i = Math.round(land.time / DT);
    return { land, kept: r.trace[i + 3].speed / r.trace[i - 2].speed, later: r.trace[i + 66].speed };
  };
  for (const h of [1, 2, 3.2]) {
    const d = drop(h);
    assert.equal(d.land.hard, false);
    assert.ok(d.kept > 0.97, `a ${h} m drop costs nothing`);
  }
  const hard = drop(5);
  assert.equal(hard.land.hard, true);
  between(hard.kept, 0.35, 0.65, 'speed kept after a hard landing');
  assert.ok(hard.later > 7, 'and most of it is back after half a second');
  const rolled = drop(9, { roll: true });
  assert.deepEqual([rolled.land.rolled, rolled.land.hard], [true, false]);
  assert.ok(rolled.kept > 0.97, 'a roll keeps the speed');
  assert.equal(drop(9, { soft: true }).land.hard, false);
});

// ---- vaults ---------------------------------------------------------------------------------------------------------

const hurdle = (h, d) => (k) => {
  floor(k);
  k.box(0, 10, -d / 2, 10, h, d);
};

test('vault: 0.45 to 1.35 m high, up to 1.4 m deep, without losing speed; deeper ones are stepped onto', () => {
  for (const h of [0.45, 0.7, 0.9, 1.1, 1.35])
    for (const d of [0.1, 0.32, 0.8, 1.4]) {
      const r = run(hurdle(h, d), { at: [0, 10, 15] }),
        v = r.all('vault'),
        what = `${h} m high, ${d} m deep`;
      assert.deepEqual(
        v.map((e) => e.kind),
        ['over'],
        what,
      );
      near(v[0].height, h, 0.01, 'reported height');
      between(r.during('vault').length * DT, 0.27, 0.39, `duration, ${what}`);
      const before = r.trace[Math.round(v[0].time / DT) - 1].speed;
      assert.ok(Math.min(...r.trace.filter((s) => s.t > v[0].time).map((s) => s.speed)) > before * 0.97, `keeps its speed, ${what}`);
      assert.ok(
        r.trace.every((s) => Math.abs(s.z + d / 2) > d / 2 || s.y >= 10 + h - 1e-6),
        `passes above it, ${what}`,
      );
    }
  const onto = run(hurdle(1.1, 6), { at: [0, 10, 15], seconds: 2.6 });
  assert.deepEqual(
    onto.all('vault').map((e) => e.kind),
    ['onto'],
  );
  assert.ok(
    onto.trace.some((s) => s.state === 'ground' && Math.abs(s.y - 11.1) < 1e-6),
    'stands on top',
  );
  assert.equal(run(hurdle(1.6, 0.4), { at: [0, 10, 15] }).has('vault'), false, '1.6 m is too tall to vault');
});

test('vault over a parapet at the roof edge: flies off with speed, and a jump makes it a leap', () => {
  const edge = (gap) => (k) => {
    k.box(0, 0, 25, 20, 10, 50);
    k.box(0, 10, 0.16, 20, 0.9, 0.32);
    k.box(0, 0, -gap - 15, 20, 10, 30);
  };
  const plain = run(edge(40), { at: [0, 10, 15], seconds: 2.6 }),
    out = plain.trace.find((s) => s.state === 'air');
  assert.ok(out.speed > 9 && out.vy >= 0, 'leaves over the edge, not into it');
  // the press may come anywhere from just before the vault until just after it
  for (const press of [2.6, 1.6, 0.8, 0.1, -0.6]) {
    const r = run(edge(8), { at: [0, 10, 15], seconds: 4, keys: (t, p) => ({ mz: 1, jump: p.pos.z < press && p.pos.y > 9 }) });
    assert.deepEqual(
      r.all('jump').map((e) => e.kind),
      ['vault'],
      `pressed at z = ${press}`,
    );
    assert.ok(Math.max(...r.trace.map((s) => s.y)) > 12, 'adds height');
    assert.ok(
      r.trace.some((s) => s.state === 'ground' && s.z < -8.3),
      `clears 8 m beyond the parapet (pressed at ${press})`,
    );
  }
});

test('falling just short of a roof turns into a vault or a pull-up, never into a dead stop', () => {
  for (const short of [0.5, 0.9, 1.3, 1.8, 2.3]) {
    const r = run(
      (k) => {
        k.box(0, 0, 25, 20, 20 + short, 50);
        k.box(0, 0, -4 - 15, 20, 20, 30);
      },
      { at: [0, 20 + short, 14], seconds: 4 },
    );
    assert.ok(r.last.y > 19.99 && r.last.z < -8, `${short} m`);
  }
});

// ---- walls ----------------------------------------------------------------------------------------------------------

test('climb: a run carries up walls of 4 m, with or without a jump first, but not 4.5 m where the glove finds no hold', () => {
  const climb = (h, jump) =>
    run(
      (k) => {
        floor(k);
        k.box(0, 10, -10, 20, h, 20, { f: F.SMOOTH });
      },
      { at: [0, 10, 12], seconds: 4, keys: (t, p) => ({ mz: 1, jump: jump && p.pos.z < 2 && p.pos.y < 11.2 }) },
    );
  for (const jump of [false, true]) {
    for (const h of [1.5, 2.2, 3, 3.6, 4]) {
      const r = climb(h, jump),
        up = r.trace.find((s) => s.state === 'ground' && s.y > 9.9 + h),
        hit = r.trace.find((s) => s.z < 0.5);
      assert.ok(up, `${h} m, jump ${jump}`);
      assert.ok(up.t - hit.t < 1.15, `${h} m takes ${(up.t - hit.t).toFixed(2)} s`);
    }
    assert.ok(
      climb(4.5, jump).trace.every((s) => s.y < 14.4),
      `4.5 m, jump ${jump}`,
    );
  }
  assert.equal(
    run(
      (k) => {
        floor(k);
        k.box(0, 10, -10, 20, 3, 20, { f: F.NOWALLRUN });
      },
      { at: [0, 10, 12] },
    ).has('climb'),
    false,
    'NOWALLRUN walls cannot be climbed',
  );
});

test('ledges: a low one is quicker than a high one, and both end in a run', () => {
  const pull = (h) => {
    const r = run(
      (k) => {
        floor(k);
        k.box(0, 10, -10, 20, h, 20);
      },
      { at: [0, 10, 12], seconds: 3.5 },
    );
    return {
      time: r.during('mantle').length * DT,
      exit: r.trace[r.trace.findLastIndex((s) => s.state === 'mantle') + 1].speed,
      height: r.all('mantle')[0].height,
    };
  };
  const low = pull(1.5),
    high = pull(4);
  assert.ok(low.time < high.time && high.time < 0.65, `${low.time.toFixed(2)} s and ${high.time.toFixed(2)} s`);
  assert.ok(low.exit > 5.5 && high.exit > 5.5);
  assert.ok(high.height <= 2.4 + 1e-6, 'arms reach 2.4 m');
});

/** A roof that ends at z = 0 and a wall, h metres tall from roof level up, that continues along x = 1.5 over the void. */
const wallCourse =
  (h = 8, o = {}) =>
  (k) => {
    k.box(0, 0, 25, 40, 40, 50);
    k.box(3.5, 40, -40, 4, h, 80, o);
  };
const alongWall = {
  at: [0.75, 40, 8],
  seconds: 3.4,
  keys: (t, p) => ({ mz: 1, jump: p.pos.z < 0.5 && p.pos.y < 41.6 && p.state !== 'wallrun' && p.pos.z > -2 }),
};

test('wallrun: about 12 m along the wall, a small rise and a graceful fall, never slower than a run', () => {
  for (const h of [2.5, 8]) {
    const r = run(wallCourse(h), alongWall),
      w = r.during('wallrun');
    assert.deepEqual(
      r.all('wallrun').map((e) => [e.side, e.surf]),
      [[1, 'concrete']],
    );
    between(w[0].z - w.at(-1).z, 11, 13.5, `length on a ${h} m wall`);
    between(Math.max(...w.map((s) => s.y)) - w[0].y, 0.4, 1.3, 'rise');
    assert.ok(w.at(-1).y < Math.max(...w.map((s) => s.y)) - 0.8, 'comes down again');
    assert.ok(
      w.every((s) => s.speed > 8.7),
      'speed',
    );
    assert.ok(r.all('wallstep').length >= 5 && r.has('wallend'));
  }
  assert.equal(run(wallCourse(1.2), alongWall).has('wallrun'), false, 'a low wall is not enough');
  assert.equal(run(wallCourse(8, { f: F.NOWALLRUN }), alongWall).has('wallrun'), false);
});

test('wallrun: works on walls at any angle and around a tank', () => {
  for (const yaw of [0.3, 1.2, 2.5, -0.9]) {
    const r = run((k) => k.at([0, 0, 0], yaw, () => wallCourse()(k)), {
      ...alongWall,
      yaw,
      at: [0.75 * Math.cos(yaw) + 8 * Math.sin(yaw), 40, -0.75 * Math.sin(yaw) + 8 * Math.cos(yaw)],
      keys: (t, p) => ({ mz: 1, jump: t > 1.05 && t < 1.4 }),
    });
    between(r.during('wallrun').length * DT, 1.2, 1.5, `seconds on a wall turned by ${yaw}`);
  }
  const tank = run(
    (k) => {
      floor(k);
      k.cyl(4, 10, -6, 3, 8);
    },
    {
      at: [0.55, 10, 8],
      keys: (t, p) => {
        if (p.state === 'wallrun') p.yaw = Math.atan2(-p.vel.x, -p.vel.z);
        return { mz: 1, jump: p.pos.z < -2 && p.pos.z > -4 && p.state === 'ground' };
      },
    },
  ).during('wallrun');
  assert.ok(tank.length * DT > 1.2);
  assert.ok(
    tank.every((s) => Math.hypot(s.x - 4, s.z + 6) < 3.9),
    'stays on the curve',
  );
});

test('wallrun: jumping off covers about 5 m sideways, and the same wall cannot be used twice', () => {
  const off = run(wallCourse(), {
    ...alongWall,
    keys: (t, p) => ({
      mz: 1,
      jump: (p.pos.z < 0.5 && p.pos.z > -2 && p.state === 'ground') || p.state === 'air' || (p.state === 'wallrun' && p.stateT > 0.7),
    }),
  });
  const jump = off.all('jump')[1],
    i = Math.round(jump.time / DT),
    from = off.trace[i],
    back = off.trace.find((s) => s.t > jump.time + 0.3 && s.y < from.y - 1);
  assert.equal(jump.kind, 'wall');
  between(from.x - back.x, 3.8, 6, 'metres sideways by the time the feet are 1 m lower');
  // jump off a tall wall, steer back into it
  const again = run(wallCourse(30), {
    ...alongWall,
    seconds: 4,
    keys: (t, p) => {
      if (p._s.wallJumps) p.yaw = -0.6;
      return {
        mz: 1,
        jump: (p.pos.z < 0.5 && p.pos.z > -2 && p.state === 'ground') || p.state === 'air' || (p.state === 'wallrun' && p.stateT > 0.5),
      };
    },
  });
  assert.equal(again.all('wallrun').length, 1);
});

// ---- slide ----------------------------------------------------------------------------------------------------------

test('slide: fits under 1.05 m, stays low until there is headroom, and boosts a jump', () => {
  const tunnel = (h) => (k) => {
    floor(k);
    k.box(0, 10 + h, -4, 20, 3, 8);
  };
  const r = run(tunnel(1.05), { at: [0, 10, 10], keys: (t, p) => ({ mz: 1, slide: p.pos.z < 2 && p.pos.z > -1 }) }); // lets go of the key half way in
  assert.ok(r.last.z < -9, 'comes out on the other side');
  assert.ok(
    r.trace.filter((s) => s.z < -1 && s.z > -7.6).every((s) => s.state === 'slide'),
    'stays low without the key',
  );
  assert.deepEqual(
    r.all('slide').map((e) => e.on),
    [true, false],
  );
  assert.ok(
    run(tunnel(0.9), { at: [0, 10, 10], keys: () => ({ mz: 1, slide: true }) }).trace.every((s) => s.z > -0.1),
    '0.9 m is too low',
  );
  const crouch = run(tunnel(1.05), { at: [0, 10, 0.6], seconds: 5, keys: () => ({ mz: 1, slide: true }) });
  assert.ok(crouch.last.z < -8.5, 'also works from a standstill, at a crawl');

  const length = (slide) => {
    const a = run(floor, { at: [0, 10, 100], keys: (t) => ({ mz: 1, slide: slide && t > 1.2 && t < 1.6, jump: t > 1.5 && t < 2.4 }) }).during('air');
    return a[0].z - a.at(-1).z;
  };
  assert.ok(length(true) > length(false) + 0.9, `slide jump ${length(true).toFixed(2)} m, normal jump ${length(false).toFixed(2)} m`);
});

test('slide: on a flooded roof it carries further, and whoever comes in flat skims over the water', () => {
  const roof = (s) => (k) => k.box(0, 0, 0, 80, 10, 400, { s }),
    slid = (s) => {
      const r = run(roof(s), { at: [0, 10, 150], seconds: 8, keys: (t) => ({ mz: t < 1.5 ? 1 : 0, slide: t > 1.5 }) })
        .during('slide')
        .filter((q) => q.speed > 4);
      return r[0].z - r.at(-1).z;
    };
  assert.ok(slid('water') > slid('concrete') * 1.2, `${slid('water').toFixed(1)} m on water, ${slid('concrete').toFixed(1)} m on concrete`);
  // off the end of a surf run: fast, and four metres up
  const after = (s, vx, slide = false) => {
    const lab = setUp(roof(s), { at: [0, 14, 150] }),
      press = keyboard();
    Object.assign(lab.player.vel, { x: 0, y: -10, z: -vx });
    for (let i = 0; i < 0.5 / DT; i++) lab.player.step(DT, press({ mz: 1, slide: slide && i > 40 }));
    return lab.player.speed;
  };
  assert.ok(after('concrete', 22) < 15, 'a hard landing on concrete costs half the speed');
  assert.ok(after('water', 22, true) > 19, 'not so on water');
  assert.ok(after('water', 6) < 5, 'but falling onto it from above is still a hard landing');
});

test('slide: slopes keep it going', () => {
  const r = run(
    (k) => {
      k.box(0, 0, 50, 20, 40, 60);
      k.ramp([0, 40, 20], [0, 26, -8], 8, 0.4);
      k.box(0, 0, -58, 20, 26, 100);
    },
    { at: [0, 40, 32], seconds: 4, keys: (t, p) => ({ mz: 1, slide: p.pos.z < 21 }) },
  );
  assert.ok(Math.max(...r.trace.map((s) => s.speed)) > 14, 'gains speed downhill');
  assert.equal(r.has('land'), false, 'without leaving the slope');
});

// ---- tether ---------------------------------------------------------------------------------------------------------

const facade =
  (dist, top, o = {}) =>
  (k) => {
    k.box(0, 0, 25, 40, 50, 50);
    k.box(0, 0, -dist - 10, 40, top, 20, o);
  };

test('tether: reaches 45 m, respects NOTETHER, snaps to nodes and forgives near misses', () => {
  const aim = (build, x, y, z) => {
    const lab = setUp(build, { at: [0, 50, 0.4] });
    lookAt(lab.player, x, y, z);
    lab.player.step(DT, keyboard()());
    lab.player.step(DT, keyboard()());
    return lab.player.aim;
  };
  assert.ok(aim(facade(44, 70), 0, 51.66, -40).ok);
  assert.equal(aim(facade(46, 70), 0, 51.66, -40).ok, false, 'too far');
  assert.equal(aim(facade(30, 70, { f: F.NOTETHER }), 0, 51.66, -30).ok, false, 'slides off');
  const hit = aim(facade(30, 70), 0, 60, -30);
  near(hit.z, -30, 1e-6, 'on the wall');
  near(hit.y, 60, 0.01, 'where the crosshair points');
  assert.equal(hit.surf, 'concrete');
  const overTheEdge = aim(facade(30, 60), 0, 60 + 30 * Math.tan(3 * DEG), -30);
  assert.ok(overTheEdge.ok && overTheEdge.y <= 60, 'three degrees above a roof edge still counts');
  assert.equal(aim(facade(30, 60), 0, 60 + 30 * Math.tan(6 * DEG), -30).ok, false, 'six degrees do not');
  const node = (deg) =>
    aim(
      (k) => {
        facade(60, 40)(k);
        k.anchor(0, 60, -20, 'buoy');
      },
      21 * Math.tan(deg * DEG),
      60,
      -20,
    );
  assert.ok(node(5).ok && node(5).node.kind === 'buoy' && node(5).x === 0, 'pulled in from 5 degrees');
  assert.equal(node(13).ok, false);
});

test('tether: lifts off cleanly from standing, pulls hard, stays below its top speed, lets go after 2.4 s', () => {
  const r = run(facade(36, 90), {
    at: [0, 50, 2],
    seconds: 4,
    keys: (t, p) => {
      if (!p.tether.on) lookAt(p, 0, 70, -36);
      return { tether: t > 0.1 };
    },
  });
  const on = r.all('tether-on')[0],
    i = Math.round(on.time / DT);
  assert.equal(r.trace[i + 1].state, 'air');
  assert.ok(r.trace[i + 12].y > 50.25, 'off the roof within a tenth of a second');
  assert.ok(Math.hypot(r.trace[i + 24].speed, r.trace[i + 24].vy) > 6.5, 'over 6.5 m/s after 0.2 s');
  assert.ok(Math.max(...r.trace.filter((s) => s.tether).map((s) => Math.hypot(s.speed, s.vy))) < 28.5);
  const orbit = run(
    (k) => {
      k.box(0, 0, 25, 40, 50, 50);
      k.anchor(0, 90, -16, 'buoy');
    },
    {
      at: [0, 50, 2],
      seconds: 3.4,
      keys: (t, p) => {
        if (!p.tether.on) lookAt(p, 0, 90, -16);
        else p.yaw += 2 * DT;
        return { tether: t > 0.1, mz: 1 };
      },
    },
  );
  assert.ok(['timeout', 'arrive'].includes(orbit.all('tether-off')[0].reason));
  assert.ok(orbit.all('tether-off')[0].time - orbit.all('tether-on')[0].time < 2.45);
});

test('tether: letting go keeps the momentum', () => {
  const r = run(facade(36, 90), {
    at: [0, 50, 10],
    seconds: 2,
    keys: (t, p) => {
      if (!p.tether.on) lookAt(p, 0, 66, -36);
      return { mz: 1, tether: t > 0.9 && t < 1.4 };
    },
  });
  const off = r.all('tether-off')[0],
    i = Math.round(off.time / DT),
    v = (s) => Math.hypot(s.speed, s.vy);
  assert.equal(off.reason, 'release');
  between(v(r.trace[i]) - v(r.trace[i - 1]), 1, 3, 'boost on release');
  assert.ok(r.trace[i + 30].speed > r.trace[i].speed * 0.98, 'nothing brakes the flight');
});

test('tether: charges are used up in the air and come back on landing', () => {
  const r = run(facade(30, 60), {
    at: [0, 50, 6],
    seconds: 5,
    charges: 2,
    keys: (t, p) => {
      if (!p.tether.on && t < 2) lookAt(p, 0, 90, -5);
      return { tether: (t > 0.2 && t < 0.3) || (t > 0.4 && t < 0.5) || (t > 0.6 && t < 0.7) };
    },
  });
  assert.equal(r.all('tether-on').length + r.all('tether-fire').filter((e) => !e.hit).length > 0, true);
  const lab = setUp(facade(30, 90), { at: [0, 50, 6], charges: 2 }),
    press = keyboard();
  lookAt(lab.player, 0, 60, -30);
  const tap = (n) => {
    for (let i = 0; i < n; i++) lab.player.step(DT, press({ tether: i > 1 && i < 6 }));
  };
  tap(20);
  assert.equal(lab.player.charges, 1);
  tap(20);
  assert.equal(lab.player.charges, 0);
  tap(20);
  assert.equal(lab.events.filter((e) => e.name === 'tether-empty').length, 1);
  for (let i = 0; i < 400 && !lab.player.grounded; i++) lab.player.step(DT, press({ mz: -1 }));
  assert.equal(lab.player.charges, 2);
  assert.deepEqual(
    lab.events
      .filter((e) => e.name === 'charges')
      .map((e) => e.n)
      .slice(-3),
    [1, 0, 2],
  );
});

test('tether: grabbing just below an edge ends on the roof, from 10 to 35 m away', () => {
  for (const dist of [10, 15, 20, 25, 30, 35])
    for (const higher of [-4, 0, 5])
      for (const below of [0.3, 2]) {
        const top = 50 + higher,
          parapet = (k) => {
            facade(dist, top)(k);
            k.box(0, top, -dist - 0.16, 40, 0.9, 0.32);
          };
        const r = run(parapet, {
          at: [0, 50, 8],
          seconds: 4.5,
          keys: (t, p) => {
            if (!p.tether.on && p.pos.z > -dist * 0.5) lookAt(p, 0, top - below, -dist);
            else if (!p.tether.on) {
              p.yaw = 0;
              p.pitch = 0;
            }
            return { mz: p.pos.z < -dist - 1 ? 0 : 1, jump: p.pos.z < 0.5 && p.pos.z > -1, tether: p.pos.z < -0.4 && p.pos.z > -dist };
          },
        });
        assert.ok(
          r.trace.some((s) => s.state === 'ground' && s.z < -dist && Math.abs(s.y - top) < 0.05),
          `${dist} m away, ${higher} m higher, ${below} m below the edge`,
        );
      }
});

test('tether: follows a node that moves and drags the body along with it', () => {
  const lab = setUp(
      (k) => {
        k.box(0, 0, 0, 60, 50, 60);
        k.anchor(0, 64, -8, 'hook');
      },
      { at: [0, 50, 0] },
    ),
    { player, kit } = lab,
    node = kit.anchors[0],
    press = keyboard();
  node.v = [22, 0, 0]; // passes from left to right
  lookAt(player, ...node.p);
  for (let i = 0; i < 150; i++) {
    player.step(DT, press({ tether: i > 1 }));
    node.p[0] += node.v[0] * DT;
    if (player.tether.on) near(player.tether.x, node.p[0], 0.5, 'the rope end stays on the node');
  }
  assert.ok(player.vel.x > 14, `picked up ${player.vel.x.toFixed(1)} m/s of its speed`);
});

test('tether: a wall below the edge hands over to climb and mantle', () => {
  const r = run(facade(12, 53), {
    at: [0, 50, 8],
    seconds: 4,
    keys: (t, p) => {
      if (p.pos.z > -2) lookAt(p, 0, 48.6, -12);
      return { mz: 1, jump: p.pos.z < 0.5 && p.pos.z > -1, tether: p.pos.z < -0.4 };
    },
  });
  assert.ok(
    r.trace.some((s) => s.state === 'ground' && s.y > 52.9),
    'ends on the roof',
  );
  const stuck = r.trace.filter((s) => s.state === 'air' && s.z < -11.6 && Math.abs(s.vy) < 0.5 && s.speed < 0.5);
  assert.ok(stuck.length * DT < 0.3, 'without grinding on the wall');
});

// ---- things in the world --------------------------------------------------------------------------------------------

test('zipline: grabbed by jumping at it, 12 to 20 m/s, hops off at the end, jump lets go', () => {
  const course = (low) => (k) => {
    k.box(0, 0, 25, 20, 50, 50);
    k.box(0, 0, -62, 20, low - 4, 40);
    k.zip([0, 53.6, -1], [0, low, -44], 0.6);
  };
  for (const low of [51, 44, 34]) {
    const r = run(course(low), {
        at: [0, 50, 10],
        seconds: 6,
        keys: (t, p) => ({ mz: 1, jump: p.pos.z < 0.8 && p.pos.z > -1 && p.state === 'ground' }),
      }),
      z = r.during('zip');
    assert.deepEqual(
      r.all('zip').map((e) => e.on),
      [true, false],
      `end at ${low}`,
    );
    between(Math.max(...z.map((s) => Math.hypot(s.speed, s.vy))), 11.9, 20.5, 'top speed');
    assert.ok(
      r.trace.some((s) => s.state === 'ground' && s.z < -42),
      'lands beyond the end',
    );
    for (let i = 1; i < r.trace.length; i++)
      if (z.includes(r.trace[i])) assert.ok(Math.abs(r.trace[i].speed - r.trace[i - 1].speed) < 1.2, 'no jolt when grabbing');
  }
  const off = run(course(44), {
    at: [0, 50, 10],
    seconds: 4,
    keys: (t, p) => ({ mz: 1, jump: (p.pos.z < 0.8 && p.state === 'ground') || (p.state === 'zip' && p.stateT > 0.8) }),
  });
  assert.ok(off.during('zip').length * DT < 0.9);
  assert.equal(off.all('zip').length, 2, 'and is not grabbed again');
});

test('updraft: lifts 10 to 18 m and lets the body down gently', () => {
  for (const [h, v] of [
    [10, 13],
    [16, 16],
  ]) {
    const r = run(
      (k) => {
        k.box(0, 0, 0, 40, 50, 60);
        k.updraft(0, 50, 0, 2, h, v);
      },
      { at: [0, 50, 8], seconds: 5, keys: (t, p) => ({ mz: p.pos.z < 1 || p.pos.y > 51 ? 0 : 1 }) },
    );
    between(Math.max(...r.trace.map((s) => s.y)) - 50, h, h + 3, 'height');
    assert.deepEqual(
      r
        .all('updraft')
        .map((e) => e.on)
        .slice(0, 2),
      [true, false],
    );
    assert.ok(
      r.trace
        .filter((s) => s.y > 52)
        .slice(0, 60)
        .every((s) => Math.hypot(s.x, s.z) < 2.2),
      'stays in the column',
    );
  }
});

test('springboard: 4.5 m up, keeping the running speed', () => {
  const r = run(
    (k) => {
      floor(k);
      k.spring(0, 10, 0, 1, 12);
    },
    { at: [0, 10, 12] },
  );
  near(Math.max(...r.trace.map((s) => s.y)) - 10, 4.5, 0.1, 'height');
  assert.equal(r.all('jump')[0].kind, 'spring');
  assert.ok(r.during('air')[0].speed > 8.8);
  const aside = run(
    (k) => {
      floor(k);
      k.spring(0, 10, 0, 1, 12, [1, 0, 0]);
    },
    { at: [0, 10, 12] },
  ).during('air')[0];
  assert.ok(aside.vx > 8 && Math.abs(aside.vz) < 1, 'a direction turns the run');
});

test('water: one splash, a slow second, then back on a safe roof facing the way it was', () => {
  const r = run((k) => k.box(0, 0, 25, 30, 20, 50), { at: [0, 20, 20], seconds: 6, keys: (t, p) => ({ mz: p.pos.y > 19 && t < 4 ? 1 : 0 }) });
  const splash = r.all('splash'),
    back = r.all('respawn');
  assert.ok(splash.length === 1 && back.length === 1);
  near(back[0].time - splash[0].time, 1, 0.03, 'seconds under water');
  assert.ok(back[0].z > 1.2 && back[0].y === 20, 'at least 1.2 m from the edge');
  near(r.player.yaw, 0, 1e-9, 'yaw');
  assert.equal(r.player.drowning, 0);
  const lab = setUp((k) => k.box(0, 0, 25, 30, 20, 50), { at: [0, 20, 20] });
  lab.player.teleport(0, -1, -10);
  const seen = [];
  for (let i = 0; i < 100; i++) {
    lab.player.step(DT, keyboard()({ mz: 1, jump: true }));
    seen.push(lab.player.drowning);
  }
  assert.ok(
    seen.every((d, i) => d > 0 && d < 1 && (i === 0 || d > seen[i - 1])),
    'drowning runs from 0 to 1',
  );
});

// ---- feel: smooth motion --------------------------------------------------------------------------------------------

test('no jitter on seams, on uneven tiles, along walls or in corners', () => {
  const seams = run(
    (k) => {
      for (let i = 0; i < 90; i++) k.box(0, 0, 90 - i * 1.3, 6, 10, 1.3, { yaw: i % 2 ? Math.PI : 0 });
    },
    { at: [0, 10, 89], seconds: 5 },
  );
  assert.ok(seams.trace.every((s) => Math.abs(s.y - 10) < 1e-9 && s.x === 0 && s.state === 'ground'));
  const wall = run(
    (k) => {
      floor(k);
      for (let i = 0; i < 80; i++) k.box(5.5, 10, 100 - i * 2.2, 1, 6, 2.2);
    },
    { at: [4, 10, 90], yaw: -0.3, seconds: 5 },
  ).trace.slice(240);
  assert.ok(Math.max(...wall.map((s) => s.x)) - Math.min(...wall.map((s) => s.x)) < 1e-6, 'glides along a wall made of many boxes');
  assert.ok(wall.every((s, i) => i === 0 || Math.abs(s.speed - wall[i - 1].speed) < 0.02));
  for (const half of [0.35, 0.8]) {
    // a right-angled and an acute corner
    const corner = run(
      (k) => {
        floor(k);
        k.at([-Math.cos(half) * 6, 10, -Math.sin(half) * 0], half, () => k.box(0, 0, -3, 1, 6, 30));
        k.at([Math.cos(half) * 6, 10, 0], -half, () => k.box(0, 0, -3, 1, 6, 30));
      },
      { at: [0, 10, 8], seconds: 6, keys: () => ({ mz: 1 }) },
    ).trace.slice(-120);
    assert.ok(Math.max(...corner.map((s) => s.z)) - Math.min(...corner.map((s) => s.z)) < 0.02 || corner.at(-1).z < -20, 'rests in a corner');
  }
});

test('stairs, kerbs and ramps: the eye glides', () => {
  const eyeRoughness = (r) => {
    let worst = 0;
    for (let i = 2; i < r.trace.length; i++) worst = Math.max(worst, Math.abs(r.trace[i].eye - 2 * r.trace[i - 1].eye + r.trace[i - 2].eye) / DT);
    return worst;
  };
  const stairs = (rise, dir) => (k) => {
    k.box(0, 0, 25, 20, 20, 50);
    for (let i = 0; i < 16; i++) k.box(0, 0, -0.3 * (i + 0.5), 5, 20 + dir * rise * (i + 1), 0.3);
    k.box(0, 0, -24.8, 20, 20 + dir * rise * 16, 40);
  };
  for (const rise of [0.15, 0.2])
    for (const dir of [1, -1]) {
      const r = run(stairs(rise, dir), { at: [0, 20, 10], seconds: 3 });
      near(r.last.y, 20 + dir * rise * 16, 1e-6, 'arrives');
      assert.ok(
        r.trace.every((s) => s.state === 'ground'),
        'feet stay on the stairs',
      );
      assert.ok(eyeRoughness(r) < 1.3, `eye velocity changes by ${eyeRoughness(r).toFixed(2)} m/s in one step`);
    }
});

test('prev.y and eyeH together describe one continuous eye path', () => {
  const lab = setUp(
      (k) => {
        floor(k);
        for (let i = 0; i < 8; i++) k.box(0, 10, -i * 2, 6, 0.3 + 0.25 * (i % 3), 0.9);
      },
      { at: [0, 10, 8] },
    ),
    p = lab.player,
    press = keyboard();
  let eye = p.pos.y + p.eyeH;
  for (let i = 0; i < 400; i++) {
    p.step(DT, press({ mz: 1, slide: i > 200 && i < 260 }));
    near(p.prev.y + p.eyeH, eye, 1e-9, 'start of the frame');
    eye = p.pos.y + p.eyeH;
  }
});

// ---- replays --------------------------------------------------------------------------------------------------------

/** Random but plausible input: keys are held for a while, the head turns smoothly. */
function monkey(seed) {
  const rand = rng(seed),
    keys = { mx: 0, mz: 1, jump: false, slide: false, tether: false },
    until = {};
  let spin = 0,
    tilt = 0;
  const due = (k, t, lo, hi) => {
    if (t < (until[k] ?? 0)) return false;
    until[k] = t + rand.range(lo, hi);
    return true;
  };
  return (t, p) => {
    if (due('move', t, 0.3, 3)) {
      keys.mz = rand.chance(0.8) ? 1 : rand.pick([-1, 0]);
      keys.mx = rand.chance(0.7) ? 0 : rand.pick([-1, 1]);
    }
    if (due('look', t, 0.2, 1.5)) {
      spin = rand.chance(0.5) ? 0 : rand.range(-4, 4);
      tilt = rand.range(-0.5, 0.9);
    }
    if (due('jump', t, 0.05, 0.9)) keys.jump = !keys.jump;
    if (due('slide', t, 0.2, keys.slide ? 1 : 3)) keys.slide = !keys.slide;
    if (due('tether', t, 0.2, 1.8)) keys.tether = !keys.tether;
    p.yaw += spin * DT;
    p.pitch += (tilt - p.pitch) * 3 * DT;
    return keys;
  };
}
const city = (seed) => {
  const kit = new Kit(`city ${seed}`);
  testCity(kit, { seed });
  return { kit, world: new CollisionWorld(kit.colliders) };
};

test('identical input gives identical results, and save / load continues exactly where it left off', () => {
  const { kit, world } = city(3),
    play = (steps, hook) => {
      const p = new Player(world, kit, null),
        hands = monkey(11),
        press = keyboard();
      p.charges = p.maxCharges = 3;
      for (let i = 0; i < steps; i++) {
        p.step(DT, press(hands(i * DT, p)));
        hook?.(p, i);
      }
      return p;
    };
  const a = play(6000),
    b = play(6000);
  assert.deepEqual(a.save(), b.save());

  // rehearse from a snapshot in every state the body can be in
  const visited = new Set(),
    forward = { mx: 0, mz: 1, jump: false, slide: false, tether: true, jumpHit: false, slideHit: false, tetherHit: false };
  play(24000, (p, i) => {
    const label = p.state + (p.tether.on ? ' on the rope' : '');
    if (visited.has(label) || i % 7) return;
    visited.add(label);
    const start = p.save();
    assert.ok(start.every((n) => typeof n === 'number'));
    const rehearse = () => {
      p.muted = true;
      for (let k = 0; k < 150; k++) p.step(DT, forward);
      p.muted = false;
      const end = p.save();
      p.load(start);
      return end;
    };
    const first = rehearse();
    assert.deepEqual(p.save(), start, `load restores everything (${label})`);
    assert.deepEqual(rehearse(), first, `the second rehearsal equals the first (${label})`);
  });
  for (const s of ['ground', 'air', 'slide', 'vault', 'mantle', 'zip', 'air on the rope']) assert.ok(visited.has(s), `visited ${s}`);
});

test('muted rehearsals send no events', () => {
  const lab = setUp(
    (k) => {
      floor(k);
      k.box(0, 10, 0, 10, 0.9, 0.4);
    },
    { at: [0, 10, 10] },
  );
  lab.player.muted = true;
  for (let i = 0; i < 300; i++) lab.player.step(DT, keyboard()({ mz: 1 }));
  assert.equal(lab.events.length, 0);
});

const EVENTS = {
  jump: { kind: 'string', speed: 'number' },
  land: { impact: 'number', hard: 'boolean', rolled: 'boolean', surf: 'string', x: 'number', y: 'number', z: 'number' },
  step: { foot: 'number', surf: 'string', speed: 'number', x: 'number', y: 'number', z: 'number' },
  vault: { kind: 'string', height: 'number', side: 'number' },
  climb: { surf: 'string' },
  mantle: { height: 'number' },
  wallrun: { side: 'number', surf: 'string' },
  wallstep: { side: 'number', foot: 'number', surf: 'string' },
  wallend: {},
  slide: { on: 'boolean', surf: 'string' },
  roll: { speed: 'number' },
  'tether-fire': { x: 'number', y: 'number', z: 'number', hit: 'boolean' },
  'tether-on': { x: 'number', y: 'number', z: 'number', surf: 'string', node: 'object' },
  'tether-off': { reason: 'string', speed: 'number' },
  'tether-empty': {},
  charges: { n: 'number', max: 'number' },
  zip: { on: 'boolean', speed: 'number' },
  updraft: { on: 'boolean', v: 'number' },
  splash: { x: 'number', z: 'number', speed: 'number' },
  respawn: { x: 'number', y: 'number', z: 'number' },
};

test('random players in random cities: no NaN, no clipping, nobody stuck, events as promised', () => {
  const touch = new Contacts(),
    heard = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const { kit, world } = city(seed),
      bus = new Bus(),
      p = new Player(world, kit, bus),
      hands = monkey(seed * 31),
      press = keyboard(),
      open = { slide: 0, zip: 0, wallrun: 0, updraft: 0, rope: 0 };
    p.charges = p.maxCharges = 1 + (seed % 3);
    bus.on('*', (name, e) => {
      heard.add(name);
      assert.ok(EVENTS[name], `unknown event ${name}`);
      for (const [k, type] of Object.entries(EVENTS[name])) assert.equal(typeof e[k], type, `${name}.${k}`);
      // whatever starts also ends, once
      const pair = {
        slide: ['slide', e.on],
        zip: ['zip', e.on],
        updraft: ['updraft', e.on],
        wallrun: ['wallrun', true],
        wallend: ['wallrun', false],
        'tether-on': ['rope', true],
        'tether-off': ['rope', false],
      }[name];
      if (pair) {
        open[pair[0]] += pair[1] ? 1 : -1;
        assert.ok(open[pair[0]] === 0 || open[pair[0]] === 1, `${name} out of order`);
      }
    });
    let deep = 0,
      idle = 0,
      from = { ...p.pos };
    for (let i = 0; i < 90 / DT; i++) {
      const was = { ...p.pos },
        drowning = p.drowning > 0,
        keys = hands(i * DT, p);
      p.step(DT, press(keys));
      const v = Math.hypot(p.vel.x, p.vel.y, p.vel.z),
        moved = Math.hypot(p.pos.x - was.x, p.pos.y - was.y, p.pos.z - was.z),
        where = `seed ${seed}, t ${(i * DT).toFixed(2)}, ${p.state} at ${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}`;
      assert.ok(Number.isFinite(p.pos.x + p.pos.y + p.pos.z + v + p.eyeH + p.stride + p.flow), `NaN, ${where}`);
      assert.ok(v <= 45, `speed ${v}, ${where}`);
      if (!drowning) assert.ok(moved < 0.5, `teleported ${moved.toFixed(2)} m, ${where}`);
      if (p.state !== 'vault' && p.state !== 'mantle' && !drowning) {
        world.capsule(p.pos.x, p.pos.y, p.pos.z, MOVE.radius, p.height, touch);
        deep = Array.from(touch.depth.subarray(0, touch.n)).some((d) => d > 0.02) ? deep + 1 : 0;
        assert.ok(deep < 6, `inside geometry, ${where}`);
      }
      // stuck: keys pressed for eight seconds without getting anywhere
      if (Math.hypot(p.pos.x - from.x, p.pos.y - from.y, p.pos.z - from.z) > 0.6 || keys.mz === 0) {
        from = { ...p.pos };
        idle = 0;
      } else idle += DT;
      assert.ok(idle < 8, `stuck, ${where}`);
    }
  }
  for (const name of [
    'jump',
    'land',
    'step',
    'vault',
    'mantle',
    'slide',
    'tether-fire',
    'tether-on',
    'tether-off',
    'charges',
    'zip',
    'splash',
    'respawn',
  ])
    assert.ok(heard.has(name), `${name} was heard`);
});

test('a step stays cheap in a dense place', () => {
  const { kit, world } = city(2),
    p = new Player(world, kit, null),
    hands = monkey(5),
    press = keyboard();
  p.muted = true;
  for (let i = 0; i < 20000; i++) p.step(DT, press(hands(i * DT, p)));
  const t = performance.now(),
    n = 40000;
  for (let i = 0; i < n; i++) p.step(DT, press(hands(200 + i * DT, p)));
  const us = ((performance.now() - t) * 1000) / n;
  console.log(`  ${us.toFixed(1)} us per simulated step`);
  assert.ok(us < 60, 'far too slow'); // the target is 25; the margin is for busy machines
});

// ---- the autopilot --------------------------------------------------------------------------------------------------

function fly({ kit, world, player }, goal, options = {}) {
  const bot = new Autopilot(player, world, kit, { seed: 4, ...options });
  bot.goTo(goal, { timeout: 40 });
  while (!bot.done && !bot.failed) player.step(DT, bot.step(DT));
  return bot;
}

test('autopilot: crosses gaps from 10 to 35 m with the tether', () => {
  for (const gap of [10, 20, 35]) {
    const lab = setUp(
        (k) => {
          k.box(0, 0, 15, 24, 50, 30);
          k.box(0, 0, -gap - 15, 24, 52, 30);
        },
        { at: [0, 50, 20] },
      ),
      bot = fly(lab, [0, 52, -gap - 12]);
    assert.ok(bot.done && bot.falls === 0, `${gap} m: ${JSON.stringify(bot.log.slice(-3))}`);
  }
});

test('autopilot: climbs to a higher roof on foot, and gets back up after a fall', () => {
  const lab = setUp(
    (k) => {
      k.box(0, 0, 15, 24, 40, 30);
      k.box(0, 0, -14, 20, 42, 22);
      k.box(0, 42, -20, 20, 3.6, 10);
    },
    { at: [0, 40, 20] },
  );
  assert.ok(fly(lab, [0, 45.6, -20], { tether: false }).done);
  lab.player.teleport(0, 40, 20);
  for (let i = 0; i < 60; i++) lab.player.step(DT, keyboard()());
  lab.player.pos.x = 30;
  lab.player.pos.y = 2; // knocked off the roof
  const bot = fly(lab, [0, 42, -8], { tether: false });
  assert.ok(bot.done && bot.falls === 1, `falls ${bot.falls}`);
});

test('autopilot: turns its head smoothly', () => {
  const { kit, world } = city(1),
    player = new Player(world, kit, null),
    bot = new Autopilot(player, world, kit, { maxTurn: 240 });
  player.teleport(...kit.spawns[3].p, 0);
  bot.goTo(kit.spawns[16].p, { timeout: 40 });
  let last = null,
    worst = 0;
  while (!bot.done && !bot.failed) {
    const before = player.yaw;
    player.step(DT, bot.step(DT));
    const rate = Math.atan2(Math.sin(player.yaw - before), Math.cos(player.yaw - before)) / DT;
    if (last !== null && player.drowning === 0) {
      assert.ok(Math.abs(rate) <= 240 * 1.5 * DEG + 1e-6);
      worst = Math.max(worst, Math.abs(rate - last));
    }
    last = rate;
  }
  assert.ok(bot.done);
  assert.ok(worst < 6, `turning speed jumps by ${worst.toFixed(1)} rad/s in one step`);
});
