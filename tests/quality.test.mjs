// The automatic quality against made-up computers. Every machine is a function from what is drawn to milliseconds per frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoQuality } from '../src/render/auto-quality.js';
import { rng } from '../src/core/rng.js';

const DPR = { low: 0.8, medium: 1, high: 1.5, ultra: 2 },
  WORK = { low: 0.6, medium: 1, high: 1.3, ultra: 1.5 }; // of the shaders, per pixel
class Screen {
  constructor(level, { w = 1920, h = 1080, dpr = 1 } = {}) {
    Object.assign(this, { w, h, dpr, scale: 1, qualityName: level, log: [], t: 0 });
  }
  get q() {
    return { dpr: DPR[this.qualityName] };
  }
  get pixels() {
    const s = Math.min(this.dpr, this.q.dpr) * this.scale;
    return (this.w * s * this.h * s) / 2.0736e6;
  }
  setQuality(name) {
    this.qualityName = name;
    this.log.push(this.t);
  }
  resize() {
    this.log.push(this.t);
  }
}
/** ms(screen, seconds): how long this computer takes for one picture. The display never shows more than hz pictures a second. */
function run(level, seconds, ms, { hz = 60, ...size } = {}) {
  const r = new Screen(level, size),
    auto = new AutoQuality(r);
  auto.start();
  while (r.t < seconds) {
    const d = Math.max(1000 / hz, ms(r, r.t));
    auto.frame(d / 1000);
    r.t += d / 1000;
  }
  r.late = r.log.filter((t) => t > 60).length;
  return r;
}

test('a computer that cannot fill the whole picture settles at a size that runs smoothly', () => {
  let smooth = 0,
    changes = 0;
  for (let i = 0; i < 300; i++) {
    const k = rng(`m${i}`),
      fixed = k.range(2, 8),
      px = k.range(14, 60),
      late = i % 2 === 1,
      cost = (r) => fixed + px * WORK[r.qualityName] * r.pixels,
      r = run('medium', 180, (s) => (late ? Math.ceil(cost(s) / 16.67) * 16.67 : cost(s)));
    if (cost(r) < 1000 / 53) smooth++;
    changes += r.late;
  }
  assert.ok(smooth > 285, `${smooth} of 300 run smoothly`);
  assert.ok(changes / 300 < 6, `${(changes / 300).toFixed(1)} changes in the last two minutes`);
});

test('a cap of the browser costs nothing: the picture comes back and stays', () => {
  const r = run('high', 200, () => 33.3);
  assert.deepEqual([r.qualityName, r.scale], ['high', 1]);
  assert.equal(r.late, 0);
  const fifty = run('high', 200, () => 1, { hz: 50 });
  assert.deepEqual([fifty.qualityName, fifty.scale, fifty.late], ['high', 1, 0]);
});

test('when it is not the pixels, they are left alone', () => {
  // a computer that is slowed down by the number of things only
  const r = run('high', 200, (s) => 24 * { low: 0.7, medium: 0.85, high: 1 }[s.qualityName]);
  assert.ok(r.scale > 0.9, `scale ${r.scale}`);
  assert.equal(r.qualityName, 'low');
});

test('a busy spell passes', () => {
  const r = run('high', 400, (_, t) => (t > 30 && t < 42 ? 40 : 5));
  assert.deepEqual([r.qualityName, r.scale], ['high', 1]);
});

test('a fast chip that hides its name gets the better picture', () => {
  const r = run('medium', 60, () => 3, { w: 1512, h: 982, dpr: 2 });
  assert.equal(r.qualityName, 'high');
});

test('even a slideshow is measured', () => {
  const r = run('medium', 120, (s) => 20 + 260 * WORK[s.qualityName] * s.pixels);
  assert.equal(r.qualityName, 'low');
  assert.ok(r.scale < 0.65);
});

test('very large screens begin with a moderate size and earn the rest', () => {
  const size = { w: 3840, h: 2160 },
    fresh = new Screen('high', size);
  new AutoQuality(fresh).start();
  assert.ok(fresh.scale < 0.75);
  assert.ok(run('high', 120, () => 6, size).scale > 0.95);
});
