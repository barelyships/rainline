// The Ring Line and the drones. A maglev has no wheels, so there is no rattle: a deep magnetic hum in the key of the score (A flat, with its fifth), the
// air it pushes through the rain, and a thin whine that rises with its speed. Pitch bends as it goes by, the way it does in the world (Doppler).
//
// s.vehicles, from Traffic.sounds(): { trains: [{ p, v, near }], drone: { p, v } | null }, near = metres to the side of the train.

import { clamp, smoothstep } from '../core/m.js';
import { rng } from '../core/rng.js';
import { Glide, node } from './dsp.js';

const SOUND = 343,
  HUM = 51.91; // m/s; Hz, A flat 1

export class Vehicles {
  constructor(engine) {
    this.engine = engine;
  }

  async prepare() {
    const { engine } = this,
      { ctx, noise, bus } = engine,
      r = rng('traffic sounds'),
      T = 2 * Math.PI;
    // whole numbers of waves in four seconds, so that the loops close without a seam
    const whole = (f) => Math.round(f * 4) / 4,
      partials = [
        [1, 1],
        [1.5, 0.55],
        [2, 0.7],
        [3, 0.4],
        [4, 0.22],
        [6, 0.12],
        [8, 0.07],
      ].flatMap(([k, a]) => [-0.25, 0.25].map((d) => [whole(HUM * k) + d, a, r() * T]));
    const hum = await engine.bakeSlowly(
      4,
      1,
      function* ([x], rate) {
        for (const [f, a, ph] of partials) {
          for (let i = 0; i < x.length; i++) x[i] += a * Math.sin((T * f * i) / rate + ph);
          yield;
        }
      },
      { rate: 12000 },
    );
    const whine = await engine.bakeSlowly(
      4,
      1,
      function* ([x], rate) {
        for (const [f, a] of [
          [622, 1],
          [933, 0.4],
          [1244, 0.25],
        ]) {
          const ph = r() * T;
          for (let i = 0; i < x.length; i++) x[i] += a * Math.sin((T * whole(f) * i) / rate + ph + 0.5 * Math.sin((T * 0.5 * i) / rate));
          yield;
        }
      },
      { rate: 12000 },
    );
    const rotor = await engine.bakeSlowly(
      4,
      1,
      function* ([x], rate) {
        for (const [f, a] of [
          [172, 1],
          [175.5, 0.9],
          [181, 0.8],
          [178.25, 0.9],
          [350, 0.35],
          [525.5, 0.2],
        ]) {
          const ph = r() * T;
          for (let i = 0; i < x.length; i++) x[i] += a * Math.sin((T * whole(f) * i) / rate + ph);
          yield;
        }
        for (let i = 0; i < x.length; i++) x[i] *= 0.8 + 0.2 * Math.sin((T * 11.5 * i) / rate);
      },
      { rate: 12000 },
    );
    const band = (type, frequency, Q, dest) => node(ctx, 'BiquadFilter', { type, frequency, Q }, dest),
      out = node(ctx, 'Gain', { gain: 1 }, bus.sfx);
    const voice = () => {
      const pan = node(ctx, 'StereoPanner', {}, out);
      return { pan, side: new Glide(pan.pan, 0.12, 0) };
    };
    this.trains = [0, 1].map((i) => {
      const v = voice();
      return {
        ...v,
        hum: engine.loop(hum, v.pan, { gain: 0, offset: i }),
        whine: engine.loop(whine, band('lowpass', 2400, 0.5, v.pan), { gain: 0, offset: i * 2 }),
        air: engine.loop(noise.pink, band('bandpass', 720, 0.5, v.pan), { gain: 0, offset: 2.2 + i * 3 }),
        rumble: engine.loop(noise.brown, band('lowpass', 150, 0.7, v.pan), { gain: 0, offset: 1.1 + i * 2.6 }),
      };
    });
    const d = voice();
    this.drone = { ...d, rotor: engine.loop(rotor, d.pan, { gain: 0 }) };
  }

  update(dt, { vehicles, player, above, carry }) {
    const now = this.engine.ctx.currentTime,
      down = 1 - 0.8 * above;
    this.trains.forEach((voice, i) => {
      const t = vehicles?.trains[i];
      if (!t) {
        for (const l of [voice.hum, voice.whine, voice.air, voice.rumble]) l.level(0, 0.5);
        return;
      }
      const { pan } = this.engine.locate(...t.p),
        speed = Math.hypot(...t.v),
        near = 1 / (1 + (t.near / 9) ** 1.5),
        fast = clamp(speed / 30),
        bend = this._bend(t.p, t.v, player, carry);
      voice.side.to(clamp(pan * smoothstep(1, 12, t.near), -1, 1) * 0.85, now);
      voice.hum.level(0.9 * near * (0.35 + 0.65 * fast) * down, 0.15);
      voice.hum.rate(bend * (0.94 + 0.06 * fast), 0.1);
      voice.whine.level(0.085 * near * fast * down, 0.15);
      voice.whine.rate(bend * (0.55 + 0.45 * fast), 0.12);
      voice.air.level(0.95 * near ** 1.3 * fast ** 1.5 * down, 0.1);
      voice.air.rate(bend, 0.1);
      voice.rumble.level(0.7 * near ** 0.8 * fast * down, 0.2);
    });
    const d = vehicles?.drone;
    if (!d) {
      this.drone.rotor.level(0, 0.4);
      return;
    }
    const { dist, pan } = this.engine.locate(...d.p);
    this.drone.side.to(pan * 0.8, now);
    this.drone.rotor.level(0.16 * smoothstep(34, 3, dist) ** 2 * down, 0.12);
    this.drone.rotor.rate(this._bend(d.p, d.v, player, carry) * (1 + 0.012 * Math.hypot(...d.v)), 0.12);
  }

  /** How much higher or lower something sounds because it and the listener move towards each other or apart. */
  _bend(p, v, { pos, vel }, carry) {
    const [cx, cy, cz] = carry ?? [0, 0, 0]; // whoever stands on a train moves with it
    const dx = p[0] - pos.x,
      dy = p[1] - pos.y,
      dz = p[2] - pos.z,
      d = Math.hypot(dx, dy, dz) || 1,
      apart = ((v[0] - vel.x - cx) * dx + (v[1] - vel.y - cy) * dy + (v[2] - vel.z - cz) * dz) / d;
    return clamp(SOUND / (SOUND + apart), 0.8, 1.25);
  }
}
