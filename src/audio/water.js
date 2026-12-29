// The flood below the city, and what it is like to fall into it. Going under is meant as a relief: the rush of the fall stops, the
// water closes over your head, the storm turns into a murmur, and for a moment there are only bubbles.
//
// The muffling of everything else happens in the mixer (index.js). What is heard from inside the water goes to `engine.close`.

import { clamp, lerp, smoothstep } from '../core/m.js';
import { noise1, rng } from '../core/rng.js';
import { Poisson, Voices, bubble, burst, kernel, node, ring, setLevel, smooth, stream } from './dsp.js';

const NEAR = 16; // metres above the water at which it begins to be heard

export class Water {
  constructor(engine) {
    this.engine = engine;
    this.rand = rng('water');
    this.time = 0;
    this.sunk = 0; // seconds since going under
  }

  async prepare() {
    const { engine } = this,
      { ctx, noise, bus } = engine,
      r = rng('flood');
    const gain = (value, dest) => node(ctx, 'Gain', { gain: value }, dest);
    this.layers = { lap: gain(1, bus.weather), splash: gain(1, bus.sfx), under: gain(1, engine.close) };
    const { lap, splash, under } = this.layers;
    splash.connect(gain(0.35, engine.air));

    const lapping = await engine.bakeSlowly(13, 1, ([x], rate) => waves(x, rate, r), { rate: 16000 });
    this.lap = [-0.7, 0.7].map((pan, i) =>
      engine.loop(lapping, node(ctx, 'StereoPanner', { pan }, lap), { gain: 0, rate: i ? 0.94 : 1, offset: 6.1 * i }),
    );

    this.splashes = [];
    for (let i = 0; i < 2; i++) this.splashes.push(await engine.bakeSlowly(2.2, 2, (ears, rate) => plunge(ears, rate, r), { rate: 32000 }));

    this.bubbles = [];
    for (let i = 0; i < 14; i++) {
      this.bubbles.push(
        engine.wrap(
          kernel(24000, 0.3, (x) => blub(x, 24000, r, 2.2 * 8 ** (i / 13))),
          24000,
        ),
      );
      await engine.breathe();
    }
    const soft = node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: 1500, Q: 0 }, under);
    this.rising = [-0.6, -0.2, 0.2, 0.6].map((pan) => new Voices(ctx, node(ctx, 'StereoPanner', { pan }, soft), 5));
    this.clock = new Poisson(this.rand);
    // two copies of the same noise, one per ear: a rumble as wide as the water
    this.rumble = [-1, 1].map((pan, i) =>
      engine.loop(
        noise.brown,
        node(ctx, 'BiquadFilter', { type: 'bandpass', frequency: 125, Q: 0.6 }, node(ctx, 'StereoPanner', { pan: 0.8 * pan }, under)),
        { gain: 0, rate: 0.92 + 0.05 * i, offset: 4.4 * i },
      ),
    );

    engine.events.on('splash', ({ speed }) => this._splash(speed));
    engine.events.on('respawn', () => this._runOff());
  }

  update(dt, s) {
    this.time += dt;
    const wet = clamp(s.underwater),
      close = smoothstep(NEAR, 1, s.height) * (1 - s.cover * 0.3);
    this.lap.forEach((loop, i) => loop.level(0.55 * close * (1 - 0.6 * wet) * (1 + 0.35 * noise1(this.time * 0.16, 90 + i)), 0.4));
    this.rumble.forEach((loop, i) => loop.level(0.42 * wet * (1 + 0.35 * noise1(this.time * 0.5, 93 + i)), 0.5));

    // a cloud of bubbles rises past you at first, then only a few stragglers
    this.sunk = wet > 0.3 ? this.sunk + dt : 0;
    const crowd = wet > 0.3 ? 5 + 34 * Math.exp(-this.sunk * 1.6) : 0,
      now = this.engine.ctx.currentTime;
    this.clock.run(now, now + this.engine.ahead, crowd, (at) => this._bubble(at));
  }

  _bubble(at) {
    const r = this.rand,
      big = r() ** 1.4;
    const buffer = this.bubbles[Math.floor(big * this.bubbles.length)];
    r.pick(this.rising).play(buffer, {
      at,
      gain: lerp(0.8, 1.7, big) * r.range(0.3, 1),
      rate: r.range(0.85, 1.1) * (1 + 0.12 * Math.min(this.sunk, 3)),
    }); // they shrink away upwards
  }

  _splash(speed = 15) {
    const r = this.rand,
      { ctx } = this.engine,
      hard = clamp(speed / 26);
    const level = node(ctx, 'Gain', { gain: lerp(1.6, 3.4, hard) }, this.layers.splash);
    const src = node(ctx, 'BufferSource', { buffer: r.pick(this.splashes), playbackRate: lerp(1.15, 0.9, hard) * r.range(0.97, 1.03) }, level);
    src.onended = () => level.disconnect();
    src.start();
  }

  /** Back on a roof: the water runs out of your coat. */
  _runOff() {
    const { engine, rand: r } = this,
      now = engine.ctx.currentTime;
    for (let i = 0; i < 22; i++)
      engine.around.play(this.bubbles[r.int(0, 4)], r.range(-2, 2), {
        at: now + 0.25 + 2.2 * r() ** 1.7,
        gain: 0.5 * r.range(0.3, 1),
        rate: r.range(1.2, 1.9),
      });
  }
}

/** Water against walls: every couple of seconds a swell comes in, sighs along the stone and drops back into gurgles. */
function* waves(loop, rate, r) {
  yield* stream(loop, rate, r, { sizes: [2, 11], perSecond: 45, gulps: 0.6 });
  yield* setLevel([loop], 0.05);
  const seconds = loop.length / rate;
  for (let at = 0; at < seconds; at += r.range(1.1, 2.4)) {
    const sigh = new Float32Array(Math.round(2.6 * rate));
    burst(sigh, rate, r, { lo: 160, hi: r.range(500, 900), decay: r.range(0.3, 0.5), attack: r.range(0.15, 0.35), gain: r.range(0.06, 0.13) });
    for (let i = 0; i < sigh.length; i++) loop[(Math.round(at * rate) + i) % loop.length] += sigh[i];
    yield;
  }
}

/** A person hitting the water: the slap, the hole that opens and slams shut, then the spray coming down again. */
function* plunge(ears, rate, r) {
  const lean = r.range(-0.15, 0.15),
    collapse = r.range(0.17, 0.23);
  for (const [side, x] of ears.entries()) {
    const g = 1 + (side ? lean : -lean);
    burst(x, rate, r, { lo: 180, hi: 2600, decay: 0.05, gain: 1.1 * g, attack: 0.002 });
    burst(x, rate, r, { at: 0.02, lo: 900, hi: 4200, decay: 0.24, gain: 0.3 * g, attack: 0.05 });
    burst(x, rate, r, { at: collapse, lo: 90, hi: 700, decay: 0.16, gain: 1.0 * g, attack: 0.03 });
    ring(x, rate, { f: 92, decay: 0.11, gain: 1.5, rise: -0.09, attack: 0.012 });
    ring(x, rate, { at: collapse, f: 64, decay: 0.2, gain: 1.3, rise: 0.12, attack: 0.03 });
    yield;
  }
  for (let i = 0; i < 150; i++) {
    const at = 0.12 + 1.7 * r() ** 1.6,
      x = ears[r.int(0, 1)],
      small = r() ** 0.5;
    bubble(x, rate, { at, r: lerp(5, 0.9, small), gain: 0.32 * r.range(0.2, 1) * Math.exp(-at * 1.3), rise: r.range(0.05, 0.2) });
    if ((i & 7) === 7) yield;
  }
  for (const x of ears) {
    smooth(x, rate, 7000);
    smooth(x, rate, 9000);
    yield;
  }
}

/** A bubble heard from inside the water: rounder and longer than from above, wobbling as it goes. */
function blub(x, rate, r, size) {
  bubble(x, rate, { r: size, rise: r.range(0.1, 0.22) });
  if (r.chance(0.5)) bubble(x, rate, { at: r.range(0.03, 0.09), r: size * r.range(0.6, 0.85), gain: 0.5, rise: 0.15 });
}
