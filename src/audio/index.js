// The sound of RAINLINE. Everything is synthesised when the game starts: no samples, no downloads.
//
//   weather, music, sfx --> world --> muffle --+
//   close (heard from inside your own head) ---+--> duck --+--> glue --> limiter --> ceiling --> volume --> speakers
//   ui ----------------------------------------------------+
//   verb, air: two reverbs you can send into, they return through `world`
//
// The parts (rain, hail, thunder, wind, water, music, foley) are classes with
//   constructor(engine)   keep the engine, create the few nodes you always need
//   async prepare()       heavy baking; `await engine.breathe()` between chunks (a few ms of work each) keeps the page smooth
//   update(dt, s)         every frame once prepare() has finished; s is described in docs/ARCHITECTURE.md
//   early                 true if update() copes with a half finished prepare() and wants to be called right away

import { clamp } from '../core/m.js';
import { rng } from '../core/rng.js';
import { Fader, Glide, Loop, Surround, diffusion, fillNoise, hall, node, rooftop, setLevel } from './dsp.js';
import { Rain } from './rain.js';
import { Wind } from './wind.js';
import { Water } from './water.js';
import { Hail } from './hail.js';
import { Thunder } from './thunder.js';
import { Music } from './music.js';
import { Foley } from './foley.js';
import { Vehicles } from './traffic.js';

const PARTS = { rain: Rain, wind: Wind, foley: Foley, water: Water, vehicles: Vehicles, music: Music, thunder: Thunder, hail: Hail }; // in order of need
const SLICE = 6; // ms of baking before the page gets a turn
const AHEAD = 0.15; // seconds: single drops are scheduled this early, so that a slow frame does not silence them
const OPEN = 20000; // Hz: a low-pass that is wide open

// Browsers give compressors a make-up gain that cannot be switched off: 0.6 times the reduction at full scale (Web Audio spec).
// For the two on the master that is 1.39 and 2.28 dB. Taking it back keeps quiet scenes exactly as loud as they were mixed.
const GLUE = { threshold: -14, ratio: 1.6, knee: 14, attack: 0.04, release: 0.4 }; // gentle: thunder must not pump the rain
const LIMITER = { threshold: -4, ratio: 20, knee: 0, attack: 0.002, release: 0.12 };
const MAKE_UP = 10 ** (-(1.39 + 2.28) / 20);

/** What the parts may rely on even before the game has a player. */
const STILL = { pos: { x: 0, y: 50, z: 0 }, vel: { x: 0, y: 0, z: 0 }, speed: 0, yaw: 0, state: 'ground', surf: 'membrane', grounded: true };
const QUIET = {
  weather: { rain: 0.6, hail: 0, wind: 3, gust: 0.35, gustNow: 0.2, mist: 0.6, wet: 1, wx: 2, wz: 0 },
  player: STILL,
  cover: 0,
  height: 50,
  lanterns: 0,
  above: 0,
  underwater: 0,
  slow: 0,
  frozen: false,
  paused: false,
  title: false,
  night: 0,
  ending: null,
};

/** The rate of the sound card, but never above 48 kHz: studio cards run at 192, which would quadruple all work for nothing audible. */
function openContext() {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  if (ctx.sampleRate <= 48000) return ctx;
  ctx.close();
  return new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
}

/** The last safety net: untouched up to 0.8, then bending over so that nothing ever reaches full scale. Covers inputs from -2 to 2. */
function softCeiling(points = 4097) {
  return Float32Array.from({ length: points }, (_, i) => {
    const x = ((i / (points - 1)) * 2 - 1) * 2,
      over = Math.max(0, Math.abs(x) - 0.8);
    return Math.sign(x) * (Math.min(Math.abs(x), 0.8) + 0.18 * Math.tanh(over / 0.18));
  });
}

/** Lets the browser draw, handle input and come back. Timers would do too, but they wait for at least 4 ms each time. */
const nextTask = () =>
  new Promise((resume) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resume();
    };
    port2.postMessage(null);
  });

/** Slider position to gain: half way should sound half as loud, which is about -10 dB. */
const loudness = (slider) => clamp(slider) ** 1.66;

export class Audio {
  /** context: an existing (offline) context, for tests.   parts: names of the layers to build, all of them by default. */
  constructor(bus, settings, { context, parts = Object.keys(PARTS) } = {}) {
    // what the parts subscribe through: an error in a sound must not reach the code that sent the event
    this.events = {
      on: (name, fn) => bus.on(name, (...payload) => this._guard(fn, () => fn(...payload))),
      emit: (name, payload) => bus.emit(name, payload),
    };
    this.settings = settings;
    this.ctx = context ?? null;
    this.offline = !!context?.startRendering;
    this.rand = rng('sound');
    this.wanted = parts;
    this.parts = [];
    this.faders = new Set();
    this.state = { ...QUIET };
    this.ahead = AHEAD;
    this.ready = new Promise((done) => {
      this._done = done;
    });
    this._slice = 0;
    this._failures = new Map();
  }

  /** From a click. Resolves once sound is running; the layers fade in as they finish baking (await `ready` for all of them). */
  async start() {
    this.warm();
    if (!this.ctx || this._awake) return;
    this._awake = true;
    this._watchPage();
    this._fade.to(1, this.ctx.currentTime, 1.5);
    await this._wake();
  }

  /** Optional: call it while the title screen is up and the baking is done before the player clicks. */
  warm() {
    if (this._warm) return;
    this._warm = true;
    try {
      this.ctx ??= openContext();
      this.rate = this.ctx.sampleRate;
      this._build();
    } catch (e) {
      console.warn('No sound on this machine:', e);
      this.ctx = null;
      this._done();
      return;
    }
    this._prepare();
  }

  /** Fades out, then stops the clock and the work. Safe to call at any time, also twice. */
  suspend() {
    if (!this._awake || this.listening) return;
    this._awake = false;
    this._fade.to(0, this.ctx.currentTime, 0.3);
    if (!this.offline)
      setTimeout(() => {
        if (!this._awake) this.ctx.suspend();
      }, 400);
  }

  resume() {
    if (!this._fade || this._awake || !this._watching) return;
    this._awake = true;
    this._fade.to(1, this.ctx.currentTime, 0.8);
    this._wake();
  }

  /**
   * Just the rain, for leaving the tab open and falling asleep: no music, nothing ducked by a pause menu, and it plays on when the
   * tab is hidden or the screen goes dark.
   */
  listen(on) {
    if (!this._fade) return;
    this.listening = on;
    this._setVolumes();
    this._mix(this.state);
    if (!on && !this.offline && document.hidden) this.suspend();
  }

  update(dt, s) {
    if (!this.ctx || !this._fade) return;
    const state = Object.assign(this.state, s);
    for (const [key, usual] of Object.entries(QUIET)) if (state[key] == null || Number.isNaN(state[key])) state[key] = usual;
    this._mix(state);
    for (const part of this.parts) this._guard(part, () => part.update(dt, state));
    for (const fader of this.faders)
      if (fader.stopped) this.faders.delete(fader);
      else fader.tick(this.ctx.currentTime);
  }

  /** Asks the browser for sound. Some never answer when they refuse, so nobody waits for them longer than a moment. */
  _wake() {
    if (this.offline) return null;
    return Promise.race([this.ctx.resume(), new Promise((r) => setTimeout(r, 600))]).catch(() => {});
  }

  /** Quiet when the tab is hidden; and if the browser held sound back, or a phone call took it, the next touch brings it back. */
  _watchPage() {
    this._watching = true;
    if (this.offline) return;
    document.addEventListener('visibilitychange', () => {
      const { hidden } = document;
      clearInterval(this._dozing);
      this.ahead = hidden ? 1.8 : AHEAD;
      if (!hidden) this.resume();
      else if (this.listening)
        this._dozing = setInterval(() => this.update(1, this.state), 1000); // hidden pages get no frames, and timers only once a second
      else this.suspend();
    });
    for (const touch of ['pointerdown', 'keydown', 'touchend'])
      addEventListener(
        touch,
        () => {
          if (this._awake && this.ctx.state !== 'running') this._wake();
        },
        { passive: true, capture: true },
      );
  }

  // ---- for the parts --------------------------------------------------------------------------------------------

  /**
   * A new AudioBuffer. fn(data, rate) fills it: data holds one zeroed Float32Array per channel.
   * Dark sounds can pass a lower sample rate: thunder at 12 kHz takes a quarter of the memory and sounds the same.
   */
  bake(seconds, channels, fn, rate = this.rate) {
    const buffer = this.ctx.createBuffer(channels, Math.round(seconds * rate), rate);
    fn(
      Array.from({ length: channels }, (_, c) => buffer.getChannelData(c)),
      rate,
    );
    return buffer;
  }

  /** bake() for heavy work: fn is a generator, it runs in slices, and the result is scaled to `level` (RMS). Resolves to the buffer. */
  async bakeSlowly(seconds, channels, fn, { rate = this.rate, level = 0.1 } = {}) {
    let data;
    const buffer = this.bake(
      seconds,
      channels,
      (empty) => {
        data = empty;
      },
      rate,
    );
    await this.work(fn(data, rate));
    await this.work(setLevel(data, level));
    return buffer;
  }

  /** Puts finished samples, one ear, into a buffer. */
  wrap(x, rate = this.rate) {
    const buffer = this.ctx.createBuffer(1, x.length, rate);
    buffer.copyToChannel(x, 0);
    return buffer;
  }

  /** Plays a buffer for ever into dest. Handle: level(gain, seconds), rate(ratio, seconds), stop(seconds); nodes .src and .gain. */
  loop(buffer, dest, options) {
    const loop = new Loop(this.ctx, buffer, dest, options);
    this.faders.add(loop);
    return loop;
  }

  /** A gain that costs nothing while it is at zero, for expensive destinations. Connect to its .gain, move it with level(gain, seconds). */
  fader(dest) {
    const fader = new Fader(this.ctx, dest);
    this.faders.add(fader);
    return fader;
  }

  /** Await this between chunks of heavy work: the page gets a turn whenever the current slice is used up. */
  async breathe() {
    if (performance.now() - this._slice < SLICE) return;
    await nextTask();
    this._slice = performance.now();
  }

  /** Runs a generator to its end, breathing at every yield. Resolves to what it returns. */
  async work(steps) {
    for (let step = steps.next(); ; step = steps.next()) {
      if (step.done) return step.value;
      if (performance.now() - this._slice > SLICE) await this.breathe();
    }
  }

  /** How a world position is heard right now: pan -1 (left) .. 1 (right), dist in metres, azimuth in radians (0 ahead, right is positive). */
  locate(x, y, z) {
    const { pos, yaw } = this.state.player,
      dx = x - pos.x,
      dy = y - pos.y - 1.6,
      dz = z - pos.z,
      dist = Math.hypot(dx, dy, dz);
    const right = dx * Math.cos(yaw) - dz * Math.sin(yaw),
      ahead = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
    return { dist, pan: right / Math.max(dist, 1), azimuth: Math.atan2(right, ahead) };
  }

  // ---- the mixer ------------------------------------------------------------------------------------------------

  _build() {
    const { ctx } = this,
      gain = (value, dest) => node(ctx, 'Gain', { gain: value }, dest);
    // built from the speakers backwards
    this._volume = gain(1, ctx.destination);
    this._master = gain(0, this._volume);
    const ceiling = node(ctx, 'WaveShaper', { curve: softCeiling() }, this._master);
    const limiter = node(ctx, 'DynamicsCompressor', LIMITER, gain(MAKE_UP / 2, ceiling)); // halved because the curve covers -2..2
    const glue = node(ctx, 'DynamicsCompressor', GLUE, limiter);
    const duck = gain(1, glue),
      muffle = node(ctx, 'BiquadFilter', { type: 'lowpass', frequency: OPEN, Q: 0 }, duck);

    this.world = gain(1, muffle);
    this.close = gain(1, duck);
    this.bus = { weather: gain(1, this.world), music: gain(1, this.world), sfx: gain(1, this.world), ui: gain(1, glue) };
    this.verb = gain(1);
    this.air = gain(1);
    this.weatherVerb = gain(1);
    this.weatherAir = gain(1); // the same two rooms, on the volume of the rain
    this.near = gain(1, this.bus.weather);
    this.around = new Surround(ctx, this.near, 5); // single drops, hailstones, drips: around.play(buffer, azimuth, { at, gain, rate })

    this._fade = new Glide(this._master.gain, 1, 0);
    this._sink = new Glide(this.world.gain, 0.5);
    this._muffle = new Glide(muffle.frequency, 0.5);
    this._duck = new Glide(duck.gain, 0.4);
    // The reverb inputs follow the volume of what is sent into them, or turning the music down would leave its echo behind.
    const { weather, music, sfx, ui } = this.bus;
    this._sliders = {
      master: [this._volume],
      rain: [weather, this.weatherVerb, this.weatherAir, this.close],
      music: [music, this.verb],
      sfx: [sfx, this.air, ui],
    };
    for (const [key, nodes] of Object.entries(this._sliders)) this._sliders[key] = nodes.map((n) => new Glide(n.gain, 0.08, 0));
    this._setVolumes();
    this.settings.onChange?.(() => this._setVolumes());
    this.events.on('pause', ({ on }) => {
      this.state.paused = on;
      this._mix(this.state);
    });
  }

  _setVolumes() {
    for (const [key, glides] of Object.entries(this._sliders)) {
      const level = this.listening && key === 'music' ? 0 : loudness(this.settings[key]);
      for (const g of glides) g.to(level, this.ctx.currentTime);
    }
  }

  _mix(s) {
    const now = this.ctx.currentTime,
      wet = clamp(Math.max(s.underwater, s.slow ?? 0));
    const paused = s.paused && !this.listening,
      underwater = OPEN * (380 / OPEN) ** wet;
    this._sink.to(1 - 0.4 * wet, now); // the world above is not only duller from down here, it is further away
    this._muffle.to(paused ? Math.min(underwater, 700) : underwater, now);
    this._duck.to(paused ? 0.25 : 1, now);
  }

  // ---- baking ---------------------------------------------------------------------------------------------------

  async _prepare() {
    this._slice = performance.now();
    this.noise = {};
    for (const colour of ['white', 'pink', 'brown']) {
      this.noise[colour] = this.ctx.createBuffer(2, 9 * this.rate, this.rate);
      for (let c = 0; c < 2; c++) await this.work(fillNoise(this.noise[colour].getChannelData(c), colour, this.rand));
    }
    const cloud = hall(this.ctx, await this._answer(0.24, diffusion), this.world),
      roof = node(this.ctx, 'Convolver', { normalize: false }, this.world);
    roof.buffer = await this._answer(0.32, rooftop);
    this.verb.connect(cloud);
    this.weatherVerb.connect(cloud);
    this.air.connect(roof);
    this.weatherAir.connect(roof);
    for (const [name, Part] of Object.entries(PARTS)) {
      if (!this.wanted.includes(name)) continue;
      try {
        const part = (this[name] = new Part(this));
        if (part.early) this.parts.push(part); // can already play while the rest of it is being baked
        await part.prepare();
        if (!part.early) this.parts.push(part);
      } catch (e) {
        console.warn(`Sound layer "${name}" is off:`, e);
      }
      await this.breathe();
    }
    this._done();
  }

  /** How a room answers a single click, both ears: what a convolver needs to put other sounds into that room. */
  async _answer(seconds, room) {
    const buffer = this.ctx.createBuffer(2, Math.round(seconds * this.rate), this.rate);
    for (let c = 0; c < 2; c++) await this.work(room(buffer.getChannelData(c), this.rate, this.rand));
    return buffer;
  }

  /** Sound must never take the game down. Whoever throws is reported once, and left out after the twentieth time. */
  _guard(who, fn) {
    const failed = this._failures.get(who) ?? 0;
    if (failed > 20) return;
    try {
      fn();
    } catch (e) {
      if (!failed) console.warn('A sound went wrong:', e);
      this._failures.set(who, failed + 1);
    }
  }
}
