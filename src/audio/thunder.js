// Thunder, from the shape of the lightning. A flash is a crooked channel of air, kilometres long, that explodes all at once. We hear
// its near end first and its far end last, and every bend that happens to face us as a clap. So this file draws such a channel in
// space and adds up what arrives at the listener from each few metres of it. The rolling, the pauses, and the way a rumble wanders
// from one ear to the other are not designed, they fall out of the geometry.

import { clamp, lerp, vadd, vlen, vnorm } from '../core/m.js';
import { rng } from '../core/rng.js';
import { burst, node, seamless, setLevel, smooth } from './dsp.js';

const SOUND = 343; // m/s
const STEP = 4; // metres of channel per shock wave
const CLOSE = 600; // metres: nearer strikes tear the air before they roll

/**
 * The channel: up from the ground, then sideways through the clouds, in stretches of 50 to 300 m with small kinks in them. A stretch
 * that lies across our line of sight is equally far away along its whole length, so all of it arrives together: a boom. One that
 * points at us arrives drawn out: a murmur.
 */
function* channel(r, { dist, base }) {
  const drift = [r.sign() * r.range(0.8, 1.4), 0, r.range(-1, 0)];
  let p = [0, 0, -dist];
  for (;;) {
    const trend = p[1] < base ? [0, 1.1, 0] : [drift[0], (base - p[1]) * 0.002, drift[2]];
    const heading = vnorm(vadd(trend, [0.9 * r.gauss(), 0.5 * r.gauss(), 0.9 * r.gauss()]));
    for (let left = r.range(50, 300); left > 0; left -= STEP) {
      const kinked = vnorm(vadd(heading, [0.3 * r.gauss(), 0.3 * r.gauss(), 0.3 * r.gauss()]));
      p = vadd(
        p,
        kinked.map((v) => v * STEP),
      );
      yield { p, heading };
    }
  }
}

/** Adds the pressure of one shock wave: a jump, a straight fall to below normal, and back. `t`: its length in seconds. */
function shock(out, rate, at, t, gain) {
  const from = Math.floor(at * rate),
    n = Math.min(Math.ceil(t * rate), out.length - from);
  for (let i = 0; i < n; i++) out[from + i] += gain * (1 - (2 * i) / n);
}

/** One whole strike, everything after the first crack. Distances in metres. */
function* roll([left, right], rate, r, shape) {
  const parts = [],
    end = left.length / rate - 0.3;
  for (const part of channel(r, shape)) {
    parts.push(part);
    if ((vlen(part.p) - shape.dist) / SOUND > end || parts.length > 5000) break;
  }
  const first = Math.min(...parts.map(({ p }) => vlen(p)));
  yield;
  for (const [i, { p, heading }] of parts.entries()) {
    const far = vlen(p),
      facing = 1 - Math.abs(heading[0] * p[0] + heading[1] * p[1] + heading[2] * p[2]) / far;
    const gain = (first / far) ** 1.9 * (0.12 + facing ** 2) * Math.exp(0.7 * r.gauss()),
      pan = 0.5 + (0.36 * p[0]) / far;
    const smear = 0.0117 * r() + 0.028 * (far / 1000) * Math.abs(r.gauss()); // layers of warm and cold air scatter what comes from afar
    const at = (far - first) / SOUND + smear,
      t = r.range(0.0028, 0.006) * (1 + far / 1800);
    shock(left, rate, at, t, gain * Math.sqrt(1 - pan));
    shock(right, rate, at, t, gain * Math.sqrt(pan));
    if ((i & 63) === 63) yield;
  }
  yield* setLevel([left, right], 0.16);
  for (const x of [left, right]) {
    smooth(x, rate, 700);
    smooth(x, rate, 900);
    yield* seamless(x, withoutRumble(rate));
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(1.6 * x[i]); // rounds off the booms, and the overtones carry them on small speakers
    fadeEnds(x, rate);
    yield;
  }
}

/** The start of a close strike: thinner branches reach towards you and rip like cloth, then the channel itself goes. */
function* crack(ears, rate, r) {
  const lead = r.range(0.1, 0.2);
  for (const [side, x] of ears.entries()) {
    const own = rng(r() * 1e9 + side);
    for (let i = 0; i < 420; i++) shock(x, rate, lead * Math.sqrt(own()) * 1.15, own.range(0.0004, 0.0016), 0.05 * Math.exp(own.gauss()));
    yield;
  }
  for (let i = 0; i < 7; i++) {
    const at = lead + (i ? 0.02 + 0.5 * r() ** 2 : 0),
      size = i ? r.range(0.25, 0.6) : 1,
      lean = r.range(-0.35, 0.35),
      t = r.range(0.003, 0.007);
    ears.forEach((x, side) => {
      const gain = size * (1 + (side ? lean : -lean));
      shock(x, rate, at + 0.0004 * r(), t, 0.9 * gain);
      burst(x, rate, r, { at, lo: 120, hi: 2600 * size + 500, decay: 0.05 + 0.09 * r(), gain: 0.32 * gain, attack: 0.0012 });
    });
    yield;
  }
  for (const x of ears) {
    smooth(x, rate, 5000);
    smooth(x, rate, 8000);
    yield* seamless(x, withoutRumble(rate));
    fadeEnds(x, rate);
    yield;
  }
}

/** High-pass for seamless(), 12 dB per octave: what is below 40 Hz only costs loudness. */
function withoutRumble(rate) {
  const a = 1 - Math.exp((-2 * Math.PI * 40) / rate);
  return (x, s) => {
    let [p, q] = s;
    for (let i = 0; i < x.length; i++) {
      p += (x[i] - p) * a;
      const y = x[i] - p;
      q += (y - q) * a;
      x[i] = y - q;
    }
    s[0] = p;
    s[1] = q;
  };
}

function fadeEnds(x, rate) {
  const tail = Math.round(x.length * 0.3),
    head = Math.round(0.002 * rate);
  for (let i = 0; i < head; i++) x[i] *= i / head;
  for (let i = 0; i < tail; i++) x[x.length - 1 - i] *= Math.sin(((Math.PI / 2) * i) / tail);
}

export class Thunder {
  constructor(engine) {
    this.engine = engine;
    this.rand = rng('thunder');
    this.last = [-1, -1];
    this.above = 0;
    this.layers = { thunder: node(engine.ctx, 'Gain', {}, engine.bus.weather) };
    this.layers.thunder.connect(node(engine.ctx, 'Gain', { gain: 0.3 }, engine.weatherVerb));
  }

  async prepare() {
    const { engine } = this,
      r = rng('strikes');
    this.rolls = [];
    for (const shape of [
      { dist: 900, base: 1300 },
      { dist: 1500, base: 1700 },
      { dist: 1100, base: 2100 },
      { dist: 1900, base: 1500 },
      { dist: 700, base: 1600 },
    ])
      this.rolls.push(await engine.bakeSlowly(11, 2, (ears, rate) => roll(ears, rate, r, shape), { rate: 8000, level: 0.09 }));
    this.cracks = [];
    for (let i = 0; i < 3; i++) this.cracks.push(await engine.bakeSlowly(1.5, 2, (ears, rate) => crack(ears, rate, r), { rate: 32000 }));
    engine.events.on('lightning', (bolt) => this.strike(bolt));
  }

  update(dt, s) {
    this.above = s.above;
  }

  /** az: world direction as in game/weather.js, dist in metres, delay in seconds until the sound gets here. */
  strike({ az, dist, power, delay }) {
    const { engine, rand: r } = this,
      { pos } = engine.state.player,
      at = engine.ctx.currentTime + delay,
      near = clamp(1 - dist / CLOSE);
    const { pan } = engine.locate(pos.x + Math.cos(az) * dist, pos.y, pos.z + Math.sin(az) * dist);
    const loud = power * lerp(3, 1.5, clamp(dist / 1800)) * (1 - 0.75 * this.above); // above the clouds the storm is far below
    const away = clamp(dist / 1800);
    this._play(this._pick(this.rolls, 0), at + 0.12 * near, {
      gain: loud,
      rate: r.range(0.82, 1.12),
      pan: 0.5 * pan,
      cutoff: lerp(1600, 480, away),
      swell: 0.9 * away ** 1.5,
    });
    if (near > 0)
      this._play(this._pick(this.cracks, 1), at, {
        gain: loud * near ** 0.7 * 1.5,
        rate: r.range(0.8, 1.1),
        pan: 0.5 * pan,
        cutoff: lerp(1800, 9000, near),
      });
  }

  _pick(list, kind) {
    let i;
    do i = this.rand.int(0, list.length - 1);
    while (i === this.last[kind]);
    this.last[kind] = i;
    return list[i];
  }

  /** cutoff: Hz, what the air leaves of it   swell: seconds until a distant roll has come up to its full level */
  _play(buffer, at, { gain, rate, pan, cutoff, swell = 0 }) {
    const { ctx } = this.engine;
    const seat = node(ctx, 'StereoPanner', { pan }, this.layers.thunder),
      level = node(ctx, 'Gain', { gain: 0 }, seat);
    const air = node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: cutoff, Q: 0 }, level),
      src = node(ctx, 'BufferSource', { buffer, playbackRate: rate }, air);
    level.gain.setTargetAtTime(gain, at, 0.001 + swell / 2);
    src.onended = () => seat.disconnect();
    src.start(at);
  }
}
