import test from 'node:test';
import assert from 'node:assert/strict';
import { Bus } from '../src/core/events.js';
import { Weather } from '../src/game/weather.js';
import { Director, ORDER, TOP, inWords } from '../src/game/director.js';
import { hasProgress } from '../src/core/settings.js';

const DT = 1 / 60;
function setup() {
  const bus = new Bus(),
    log = [],
    weather = new Weather(bus),
    settings = { progress: { lanterns: [], notes: [], best: null, finished: false }, save() {} };
  bus.on('*', (name, p) => log.push([name, p]));
  const player = {
    pos: { x: 0, y: 50, z: 200 },
    vel: { x: 0, y: 0, z: 0 },
    speed: 0,
    state: 'ground',
    grounded: true,
    charges: 1,
    maxCharges: 1,
    range: 45,
  };
  const kit = {
    lanterns: ORDER.map((id, i) => ({ id, p: [i * 100, 60, 0], color: 0xffc48c, radius: 130 })),
    notes: [{ id: 's1', p: [500, 51, 500] }],
    updrafts: [
      { p: [0, 60, 0], r: 2, h: 20, v: 16, gate: 'spire' },
      { p: [9, 40, 9], r: 2, h: 9, v: 12, gate: null },
    ],
    anchors: [],
    crowns: [
      { name: 'Needle', p: [700, 200, 700], x: 695, z: 700 },
      { name: 'Candle', p: [900, 180, 900], x: 895, z: 900 },
    ],
  };
  const d = new Director({ kit, player, weather, bus, settings, world: { raycast: () => null } });
  const run = (s) => {
    for (let t = 0; t < s; t += DT) {
      d.step(DT);
      weather.update(DT);
    }
  };
  const to = (x, y, z) => {
    player.pos = { x, y, z };
  };
  return { d, kit, player, weather, bus, log, run, to, settings, names: () => log.map(([n]) => n) };
}

test('lighting lanterns upgrades the glove at two and four, and saves', () => {
  const s = setup();
  s.d.begin(false);
  const charges = [];
  ORDER.forEach((id, i) => {
    s.to(i * 100, 59, 0.5);
    s.run(12);
    charges.push(s.player.maxCharges);
  });
  assert.deepEqual(charges, [1, 2, 2, 3, 3]);
  assert.equal(s.d.count, 5);
  assert.deepEqual(s.settings.progress.lanterns, ORDER);
  assert.equal(s.names().filter((n) => n === 'lantern').length, 5);
  assert.equal(s.names().filter((n) => n === 'upgrade').length, 2);
});

test('the wave of light grows, stays inside the district, and finally covers the city', () => {
  const s = setup();
  s.to(0, 59, 0);
  s.run(1);
  const l = s.d.lanterns[0];
  assert.ok(l.lit && l.r === 0, 'nothing before ignition');
  s.run(1.5);
  const early = l.r;
  assert.ok(early > 10 && early < 100);
  s.run(6);
  assert.equal(l.r, 130);
  assert.ok(l.wave < 0.01);
  ORDER.forEach((_, i) => {
    s.to(i * 100, 59, 0);
    s.run(5);
  });
  s.run(30);
  assert.ok(s.d.lanterns.every((q) => q.r === 900));
});

test('the goal is a dark lantern until all burn, then the Spire', () => {
  const s = setup();
  s.to(0, 50, 200);
  s.d.begin(false);
  assert.equal(s.d.goal.id, 'saltmarket');
  ORDER.forEach((_, i) => {
    s.to(i * 100, 59, 0);
    s.run(8);
  });
  s.run(40);
  assert.equal(s.d.goal.id, 'spire');
});

test('climbing out of the rain: cloud, above, arrival, credits, in that order and once', () => {
  const s = setup();
  s.d.begin(false);
  ORDER.forEach((_, i) => {
    s.to(i * 100, 59, 0);
    s.run(4);
  });
  s.run(30);
  s.player.speed = 5;
  for (let y = 60; y < TOP + 1; y += 0.4) {
    s.to(0, y, 0);
    s.run(0.05);
  }
  s.run(60);
  const phases = s.log.filter(([n]) => n === 'ending').map(([, p]) => p.phase);
  assert.deepEqual(phases, ['rise', 'cloud', 'above', 'arrive', 'done']);
  assert.ok(s.d.finished && s.d.above > 0.99);
  assert.equal(s.weather.name, 'clear');
  assert.ok(s.settings.progress.best > 0);
  const said = s.log.filter(([n]) => n === 'say').map(([, p]) => p.text);
  assert.ok(!said.some((t) => t.includes('{')), 'every placeholder is filled in');
});

test('falling back into the cloud is not the end', () => {
  const s = setup();
  ORDER.forEach((_, i) => {
    s.to(i * 100, 59, 0);
    s.run(4);
  });
  s.run(30);
  s.to(0, 150, 0);
  s.run(1);
  s.to(0, 260, 0);
  s.run(2);
  s.to(0, 60, 0);
  s.run(3);
  assert.equal(s.d.ending, null);
  s.to(0, 260, 0);
  s.run(1);
  s.to(0, 300, 0);
  s.run(2);
  assert.equal(s.d.ending, 'above');
});

test('progress survives a reload', () => {
  const s = setup();
  s.d.load({ lanterns: ['saltmarket', 'glasshouse'], notes: ['s1'], finished: false, time: 321 });
  assert.equal(s.player.maxCharges, 2);
  assert.equal(s.d.time, 321);
  assert.ok(s.d.notes[0].found);
  s.run(1);
  assert.ok(!s.names().includes('lantern'), 'no ceremony for old lanterns');
});

test('Wren tells the time like a person', () => {
  assert.equal(inWords(20), 'one minute');
  assert.equal(inWords(754), 'thirteen minutes');
  assert.equal(inWords(42 * 60), 'forty-two minutes');
  assert.equal(inWords(75 * 60), 'an hour and a bit');
  assert.equal(inWords(9000), 'most of the night');
});

test('the Spire sleeps until the fifth lantern', () => {
  const s = setup(),
    [up, other] = s.kit.updrafts;
  assert.ok(up.p[1] < -1000);
  assert.equal(other.p[1], 40);
  ORDER.forEach((_, i) => {
    s.to(i * 100, 59, 0);
    s.run(4);
  });
  s.run(30);
  assert.equal(up.p[1], 60);
  s.d.reset();
  assert.ok(up.p[1] < -1000);
});

test('switching on the crown of a skyscraper: it flickers, stays on, is announced and saved', () => {
  const s = setup();
  s.d.begin(false);
  s.to(700, 199, 700.5);
  s.run(0.1);
  const c = s.d.crowns[0];
  assert.ok(c.lit);
  assert.equal(c.on, false, 'old tubes need a moment');
  const seen = [];
  for (let i = 0; i < 200; i++) {
    s.run(DT);
    if (seen.at(-1) !== c.on) seen.push(c.on);
  }
  assert.deepEqual(seen, [false, true, false, true, false, true]);
  assert.deepEqual(
    s.log.filter(([n]) => n === 'crown').map(([, p]) => [p.name, p.count, p.total]),
    [['Needle', 1, 2]],
  );
  assert.deepEqual(s.settings.progress.crowns, ['Needle']);
  assert.ok(s.names().includes('say'), 'Wren has something to say about it');
  s.d.reset();
  assert.equal(c.on, false);
  s.d.load({ lanterns: [], notes: [], crowns: ['Candle'] });
  assert.deepEqual(
    s.d.crowns.map((q) => q.on),
    [false, true],
  );
});

test('a surf run stops the time, keeps the best, and forgets a ride that ends on the way', () => {
  const s = setup(),
    pts = Array.from({ length: 30 }, (_, i) => [1000 + i * 5, 90 - i, 0]);
  s.d.runs = [{ name: 'Test run', pts, i: 0, t: -1 }];
  s.player.speed = 20;
  const ride = (v, until = 29) => {
    for (let x = 0; x < until * 5; x += v * DT) {
      s.to(1000 + x, 91.5 - x / 5, 0);
      s.d.step(DT);
    }
    s.to(0, 50, 200);
    s.d.step(DT);
  };
  ride(20);
  ride(30);
  ride(15);
  ride(30, 12);
  const runs = s.log.filter(([n]) => n === 'run').map(([, p]) => p);
  assert.equal(runs.length, 3);
  assert.ok(Math.abs(runs[0].time - 130 / 20) < 0.5, `${runs[0].time}`);
  assert.deepEqual(
    runs.map((r) => r.record),
    [true, true, false],
  );
  assert.equal(runs[0].first, true);
  assert.equal(runs[2].best, runs[1].time);
  assert.equal(s.settings.progress.runs['Test run'], runs[1].time);
});

test('whoever goes back down after the ending gets the rain back', () => {
  const s = setup();
  s.d.load({ lanterns: ORDER, notes: [] });
  s.d.begin(false);
  for (const y of [120, 240, 300, TOP]) {
    s.to(0, y, 0);
    s.run(8);
  }
  s.run(40);
  assert.ok(s.d.finished);
  assert.equal(s.weather.rain, 0, 'dry above the clouds');
  s.to(300, 60, 0);
  s.run(30);
  assert.ok(s.weather.rain > 0.2, `raining again: ${s.weather.rain.toFixed(2)}`);
  assert.ok(s.weather.auto, 'and the weather goes on changing');
});

test('a note or a crown is enough to have something to continue', () => {
  const none = { lanterns: [], notes: [], crowns: [], finished: false };
  assert.ok(!hasProgress(none));
  for (const some of [{ lanterns: ['gantries'] }, { notes: ['s1'] }, { crowns: ['Needle'] }, { finished: true }])
    assert.ok(hasProgress({ ...none, ...some }));
  const s = setup();
  s.d.load({ lanterns: [], notes: ['s1'], crowns: ['Needle'] });
  s.d.save();
  assert.deepEqual([s.settings.progress.notes, s.settings.progress.crowns], [['s1'], ['Needle']]);
});

test('only the first lantern says how many are left', () => {
  const s = setup();
  s.d.load({ lanterns: ORDER.slice(1), notes: [] });
  s.d.begin(false);
  s.to(0, 59, 0.5);
  s.run(30);
  assert.equal(s.d.count, 5);
  assert.ok(!s.log.some(([n, e]) => n === 'say' && /^Four more/.test(e.text)));
});
