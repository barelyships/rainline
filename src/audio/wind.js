// The wind, in three places at once: around the buildings (a bed that follows the weather), at the edges of high exposed roofs (a
// whistle that comes and goes), and in your own ears when you move fast.
//
// Everything changes by level and playback speed only. Sweeping a filter would be the obvious way to do wind, but a filter in
// motion costs the audio thread seven times as much as one that stands still.

import { clamp, damp, lerp, smoothstep, wrapPi } from '../core/m.js';
import { noise1, rng } from '../core/rng.js';
import { Glide, fillNoise, hollow, node, seamless } from './dsp.js';

const TONE = 415.3; // Hz, A flat: the pitch at which the whistle is baked

export class Wind {
  constructor(engine) {
    this.engine = engine;
    this.time = 0;
    this.turn = 0; // how fast the head is turning, smoothed, right is positive
    this.lastYaw = null;
    this.flap = this.buzz = 0;
  }

  async prepare() {
    const { engine } = this,
      { ctx, noise, bus } = engine,
      r = rng('wind');
    const gain = (value, dest) => node(ctx, 'Gain', { gain: value }, dest),
      band = (frequency, Q, dest) => node(ctx, 'BiquadFilter', { type: 'bandpass', frequency, Q }, dest);
    this.layers = { bed: gain(1, bus.weather), whistle: gain(1, bus.weather), rush: gain(1, bus.sfx) };
    const { bed, whistle, rush } = this.layers;
    whistle.connect(gain(0.5, engine.weatherVerb));

    // around the buildings: a low push and, above it, gusts through railings and cables
    this.push = engine.loop(noise.brown, band(170, 0.6, bed), { gain: 0, rate: 0.93, offset: 1.7 });
    this.gusts = engine.loop(noise.pink, band(620, 0.7, bed), { gain: 0, rate: 0.71, offset: 4.1 });

    // two notes, never quite steady. The higher the climb, the closer they come to A flat and E flat, the two notes the score holds
    // on to: above the clouds the wind is already singing the ending.
    const tone = await engine.bakeSlowly(11, 1, ([x], rate) => whistling(x, rate, r), { rate: 12000 });
    this.notes = [1, 1.498].map((ratio, i) => ({
      ratio,
      seed: 71 + i,
      loop: engine.loop(tone, node(ctx, 'StereoPanner', { pan: i ? 0.45 : -0.45 }, whistle), { gain: 0, rate: ratio, offset: 5 * i }),
    }));

    // in your ears: flutter, rush and, when it gets fast, air. It leans into the turn.
    const lean = node(ctx, 'StereoPanner', {}, rush);
    this.lean = new Glide(lean.pan, 0.25, 0);
    this.rush = {
      deep: engine.loop(noise.brown, band(130, 0.5, lean), { gain: 0, rate: 1.13, offset: 5.2 }),
      body: engine.loop(noise.pink, band(480, 0.5, lean), { gain: 0, rate: 0.87, offset: 6.6 }),
      air: engine.loop(noise.pink, band(1700, 0.55, lean), { gain: 0, rate: 0.79, offset: 2.4 }),
    };
  }

  update(dt, s) {
    this.time += dt;
    this._outside(this.time, s);
    this._inYourEars(dt, this.time, s.player, s);
  }

  /** The wind speed already contains the gusts. Up high there is more of it and nothing in its way. */
  _outside(t, { weather: w, above, cover, height }) {
    const exposed = smoothstep(60, 220, height),
      blow = Math.hypot(w.wx, w.wz) * (1 + 0.7 * exposed),
      shelter = 1 - 0.6 * cover;
    const strength = clamp(blow / 14) ** 1.3 * shelter;
    this.push.level(lerp(strength, 0.024, above) * (1 + 0.4 * noise1(t * 0.21, 60)), 0.9);
    this.gusts.level(lerp(0.68 * strength, 0.068, above) * (1 + 0.45 * noise1(t * 0.37, 62)), 0.9);

    const hollow = lerp(exposed * smoothstep(3, 9, blow) * shelter, 0.05, above);
    for (const { ratio, seed, loop } of this.notes) {
      const come = clamp(0.35 + 0.9 * noise1(t * 0.09, seed)) ** 1.5;
      const stray = (0.024 * (Math.min(blow, 16) - 6) + 0.12 * noise1(t * 0.13, seed + 10)) * (1 - 0.9 * above);
      loop.level(0.5 * hollow * come, 1.4);
      loop.rate(ratio * (1 + stray), 0.6);
    }
  }

  /** Nothing below a jog, a thrill at 25 m/s, and it flutters faster the faster you go. */
  _inYourEars(dt, t, { vel, yaw }, { frozen, carry }) {
    const [cx, cy, cz] = carry ?? [0, 0, 0], // on the roof of a train the wind blows as well, only not quite as hard as in free fall
      blow = Math.hypot(vel.x + 0.6 * cx, vel.y + 0.6 * cy, vel.z + 0.6 * cz),
      fast = frozen ? 0 : clamp((blow - 6.5) / 18.5, 0, 1.25);
    this.flap += dt * (3 + 7 * fast); // added up: time multiplied by a changing speed would leap about
    this.buzz += dt * (8 + 12 * fast);
    const flutter = 1 + 0.45 * noise1(this.flap, 81) + 0.3 * noise1(this.buzz, 82),
      softer = 0.5 + 0.5 * flutter;
    this.rush.deep.level(1.35 * fast ** 1.2 * flutter, 0.1);
    this.rush.body.level(0.62 * fast ** 1.3 * softer, 0.14);
    this.rush.air.level(0.55 * fast ** 2.2 * softer, 0.16);
    this.rush.body.rate(0.87 * (1 + 0.3 * fast), 0.3);
    this.rush.air.rate(0.79 * (1 + 0.4 * fast), 0.3);

    if (dt > 0 && this.lastYaw !== null) this.turn = damp(this.turn, -wrapPi(yaw - this.lastYaw) / dt || 0, 6, dt);
    this.lastYaw = yaw;
    this.lean.to(clamp(this.turn * 0.16, -0.55, 0.55) * clamp(fast * 3), this.engine.ctx.currentTime);
  }
}

/** Noise blown over an edge: a narrow band around one pitch, which wavers by itself because it is still noise, and some breath. */
function* whistling(x, rate, r) {
  yield* fillNoise(x, 'white', r);
  const breath = x.slice();
  yield* seamless(breath, hollow(rate, 0, [[TONE, 0.004, 0.05]]));
  yield* seamless(x, hollow(rate, 0, [[TONE, 0.035, 1]]));
  yield* seamless(
    x,
    hollow(rate, 0, [
      [TONE, 0.03, 1],
      [TONE * 2.01, 0.02, 0.6],
    ]),
  );
  for (let i = 0; i < x.length; i++) x[i] += breath[i];
}
