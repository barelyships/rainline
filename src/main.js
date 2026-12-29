// RAINLINE. Boots the game and runs its loop.
//
// Simulation (player, traffic, story) advances in fixed steps of 1/120 s and never looks at the clock, so the same input always gives the
// same run. Everything you see or hear is a view of that state, updated once per drawn frame.
import './ui/style.css';
import { Bus } from './core/events.js';
import { Settings, hasProgress } from './core/settings.js';
import { Input } from './core/input.js';
import { clamp, damp, lerp, qLook, qEuler, vsub } from './core/m.js';
import { Kit } from './world/kit.js';
import { building } from './world/city.js';
import { CollisionWorld } from './world/collision.js';
import { Player } from './player/controller.js';
import { CameraRig } from './player/camera.js';
import { Hands } from './player/hands.js';
import { Weather } from './game/weather.js';
import { Director } from './game/director.js';
import { Traffic } from './game/traffic.js';
import { Climate } from './game/climate.js';
import { Moments, FILM } from './game/moments.js';
import { Renderer } from './render/renderer.js';
import { G } from './render/common.js';
import { Effects } from './render/effects.js';
import { TrafficView } from './render/traffic.js';
import { AutoQuality, guessQuality } from './render/auto-quality.js';
import { loadBaked } from './render/baked.js';
import { Audio } from './audio/index.js';
import { UI } from './ui/index.js';
import { Autopilot } from './player/autopilot.js';

const STEP = 1 / 120,
  LOOK_LIMIT = 1.52;
const query = new URLSearchParams(location.search),
  manual = query.has('manual'); // manual: tools drive the clock (tests, stills, the trailer)

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.bus = new Bus();
    this.settings = new Settings();
    this.mode = 'loading';
    this.time = 0;
    this.acc = 0;
    this.last = 0;
    this.input = new Input(this.canvas, this.settings, this.bus);
    this.pressed = { mx: 0, mz: 0, jump: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
    this.idle = { ...this.pressed };
    this.ui = new UI(document.getElementById('ui'), this.bus, this.settings, this.actions());
    this.hint = 0;
    this.lens = 0;
    this.reflY = 0;
    this.reflWant = 0;
    this.photo = null;
  }

  // ---- loading ------------------------------------------------------------------------------------------------------

  async load() {
    const tick = (p, label) => {
      this.ui.progress(p, label);
      return new Promise((r) => {
        const c = new MessageChannel();
        c.port1.onmessage = () => {
          c.port1.close();
          r();
        };
        // a tab in the background gets no animation frames, but it can load all the same
        const go = () => c.port2.postMessage(0);
        if (document.hidden) go();
        else {
          requestAnimationFrame(go);
          setTimeout(go, 300); // whoever leaves in the meantime gets no frame any more
        }
      });
    };
    await tick(0.04, 'Filling the streets');
    const chosen = query.get('q') ?? this.settings.quality;
    this.renderer = new Renderer(this.canvas, chosen === 'auto' ? 'medium' : chosen);
    if (chosen === 'auto') this.renderer.setQuality(guessQuality(this.renderer.gl.getContext()));
    this.auto = new AutoQuality(this.renderer);
    this.auto.on = chosen === 'auto' && !manual;
    this.resize();
    addEventListener('resize', () => this.resize());

    const kit = (this.kit = new Kit());
    let p = 0.04;
    // tools may build single areas; the rest is then plain massing
    for (const _ of building(kit, { only: manual ? query.get('only')?.split(',') : null })) await tick((p += 0.006));
    await tick(0.12, 'Hanging the bridges');
    this.world = new CollisionWorld(kit.colliders);
    this.traffic = new Traffic(kit, this.bus);
    this.player = new Player(this.world, kit, this.bus);
    this.player.movers = this.traffic.movers;
    this.player.autoHop = this.settings.autoHop !== false;
    this.settings.onChange((key, on) => {
      if (key === 'autoHop') this.player.autoHop = on;
    });
    this.climate = new Climate(kit.areas, this.bus);
    this.weather = new Weather(this.bus);
    this.moments = new Moments(this.bus, this.settings);
    this.director = new Director({ kit, player: this.player, weather: this.weather, bus: this.bus, settings: this.settings, world: this.world });
    this.rig = new CameraRig(this.player, this.bus, this.settings);
    this.hands = new Hands(this.player, this.bus, this.settings);
    this.effects = new Effects(kit, this.player, this.bus, this.hands);
    this.trafficView = new TrafficView(this.traffic, kit);
    this.audio = new Audio(this.bus, this.settings);

    // the preview tools reuse painted textures between runs; the shipped game always paints its own
    const o =
      __DEV__ && manual
        ? await import('../tools/lookdev/texture-cache.js').then(async (c) => ({
            materials: await c.cachedForge(this.renderer.gl),
            signs: await c.cachedSigns(),
          }))
        : {};
    await this.renderer.build(kit, (p, label) => tick(0.2 + p * 0.7, label), { ...o, baked: await loadBaked(kit) });
    for (const g of [this.effects.world, this.trafficView.world]) if (g) this.renderer.world.add(g);
    for (const g of [this.effects.air, this.trafficView.air]) if (g) this.renderer.fx.add(g);
    this.renderer.hands = this.hands;

    this.listen();
    this.weather.settle();
    this.showTitle(0);
    await this.renderer.warm(this.view(), this.weather); // compile every shader now, not in the first jump
    await tick(1, 'Ready');
  }

  resize() {
    this.renderer.resize(innerWidth, innerHeight, devicePixelRatio || 1);
    this.auto?.reset();
    if (this.auto?.on) this.auto.start();
  }

  // ---- what the interface can ask for ---------------------------------------------------------------------------------

  actions() {
    return {
      wake: () => {
        this.audio?.start();
      },
      start: () => this.play(true),
      resume: () => this.play(false),
      pause: () => this.pause(),
      respawn: () => {
        this.player.respawn();
      },
      restart: () => {
        this.settings.resetProgress();
        this.fresh = true;
        this.play(true);
      },
      photo: (what) => this.takePhoto(what),
      quality: (name) => {
        this.auto.on = name === 'auto';
        this.renderer.scale = 1;
        this.renderer.setQuality(name === 'auto' ? guessQuality(this.renderer.gl.getContext()) : name);
        this.auto.reset();
        if (this.auto.on) this.auto.start();
      },
    };
  }

  listen() {
    const { bus, settings } = this;
    bus.on('key', ({ action }) => {
      if (action === 'pause') {
        if (this.mode === 'play') this.pause();
        else if (this.mode === 'pause') this.play(false);
        else if (this.mode === 'photo') this.takePhoto(false);
      }
      if (action === 'respawn' && this.mode === 'play') this.player.respawn();
      if (action === 'photo' && (this.mode === 'play' || this.mode === 'pause')) this.takePhoto(true);
      if (action === 'mute') {
        if (settings.master > 0) this.loud = settings.master;
        settings.set('master', settings.master > 0 ? 0 : (this.loud ?? 0.9));
      }
    });
    bus.on('splash', () => {
      this.lens = 1;
      this.director.falls++;
    });
    bus.on('respawn', () => {
      this.lens = 1;
      this.ui.flash('#0b1a20', 0.9);
    });
    bus.on('lantern', () => this.ui.flash('#ffd9a8', 0.35));
    bus.on('ending', ({ phase }) => {
      if (phase === 'done') {
        this.setMode('ending');
        this.input.end();
        this.ui.showEnding(this.director.stats());
      }
    });
    // the driver may take the graphics card away (sleep, updates, too many tabs): keep the progress and say what to do
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.input.end();
      if (this.mode !== 'title' && this.mode !== 'loading') this.director.save(); // before that it knows nothing worth saving
      this.ui.fail('The graphics card took a break. Reload the page to carry on; your lanterns are safe.');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.mode === 'play') this.pause();
        this.audio.suspend();
      } else this.audio.resume();
    });
  }

  setMode(mode) {
    if (mode === this.mode) return;
    const was = this.mode;
    this.mode = mode;
    this.ui.setMode(mode);
    if ((mode === 'pause') !== (was === 'pause')) this.bus.emit('pause', { on: mode === 'pause' });
  }

  showTitle() {
    this.titleAt = this.time;
    this.setMode('title');
  }

  /** fromTitle: a run begins or continues; otherwise just close a menu. */
  async play(fromTitle) {
    if (fromTitle) {
      const { progress } = this.settings,
        going = !this.fresh && hasProgress(progress);
      this.fresh = false;
      this.director.reset();
      this.moments.reset();
      if (going) this.director.load(progress);
      this.effects.notes.reset(this.director.notes.filter((n) => n.found).map((n) => n.id));
      const s = this.kit.spawns.find((q) => q.id === 'start') ?? { p: [0, 60, 200], yaw: 0 };
      this.player.teleport(...s.p, s.yaw);
      this.director.begin(!going);
    }
    this.photo = null;
    this.acc = 0;
    this.setMode('play');
    await this.input.begin();
  }
  pause() {
    if (this.mode !== 'play') return;
    this.input.end();
    this.setMode('pause');
  }

  /** Photo mode: true and false enter and leave, an object changes something, {shoot: true} takes the picture. */
  takePhoto(what) {
    if (what === true) {
      if (this.mode !== 'play' && this.mode !== 'pause') return;
      const { pos } = this.rig,
        p = this.player;
      this.photo = { pos: [...pos], yaw: p.yaw, pitch: p.pitch, roll: 0, fov: 60, focus: 0.4 };
      this.input.end();
      this.setMode('photo');
      this.input.begin({ lock: false });
      return;
    }
    if (what === false) {
      if (this.photo) {
        this.input.end();
        this.photo = null;
        this.play(false);
      }
      return;
    }
    const ph = this.photo;
    if (!ph) return;
    if (what.weather) this.weather.set(what.weather, 2.5);
    if (what.night != null) this.weather.nightTarget = this.weather.night = what.night;
    for (const k of ['fov', 'roll', 'focus']) if (what[k] != null) ph[k] = what[k];
    if (what.shoot) {
      this.draw(0);
      return this.canvas.toDataURL('image/png');
    }
  }

  // ---- the loop -----------------------------------------------------------------------------------------------------

  run() {
    const frame = (now) => {
      if (this.lost) return;
      requestAnimationFrame(frame);
      const real = (now - this.last) / 1000;
      this.last = now;
      this.auto.frame(real);
      this.frame(Math.min(real, 0.08));
    };
    requestAnimationFrame((now) => {
      this.last = now;
      requestAnimationFrame(frame);
    });
  }

  frame(dt) {
    const pace = this.advance(dt);
    this.draw(dt * pace, dt);
  }

  /** Moves the world on by dt real seconds and returns how fast it runs right now (see game/moments.js). bot: optional function (step) -> input, used by tools instead of a person. */
  advance(dt, bot = null) {
    const { player: p, input, mode, moments } = this,
      look = input.frame(dt),
      alive = mode === 'play' || mode === 'ending';
    moments.update(dt, alive);
    const pace = alive ? moments.pace : 1;
    dt *= pace;
    this.time += dt;
    if (alive) {
      if (!bot && mode === 'play') {
        p.yaw += look.lookX;
        p.pitch = clamp(p.pitch + look.lookY, -LOOK_LIMIT, LOOK_LIMIT);
      }
      for (this.acc += dt; this.acc >= STEP; this.acc -= STEP) {
        this.traffic.step((this.trafficTime = (this.trafficTime ?? 0) + STEP), p.pos);
        if (mode === 'play') input.tick(this.pressed);
        p.step(STEP, bot ? bot(STEP) : mode === 'play' ? this.pressed : this.idle);
        this.director.step(STEP);
      }
    } else if (mode === 'photo') this.fly(dt, look);
    if (mode === 'title') this.traffic.step((this.trafficTime = (this.trafficTime ?? 0) + dt), null);
    if (mode !== 'pause') this.weather.update(dt);
    else this.weather.blow(dt); // the rain goes on falling behind the menu, so the wind has to go on carrying it
    if (mode === 'play') this.climate.announce(dt, p.pos.x, p.pos.z);
    this.alpha = this.acc / STEP;
    this.rig.update(alive ? dt : 0, this.alpha);
    this.feel(dt);
    return pace;
  }

  /** Slow values that belong to nobody else: how wet the lens is, which floor mirrors the city, the hint glow. */
  feel(dt) {
    const p = this.player,
      w = this.weather,
      playing = this.mode === 'play';
    const up = clamp((playing ? p.pitch : 0) * 2.2),
      want = clamp(w.rain) * (1 - this.director.cover) * (0.1 + 0.75 * up + 0.25 * clamp(p.speed / 24)) * (1 - this.director.above);
    this.lens = damp(this.lens, playing ? want : 0, this.lens > want ? 0.5 : 0.8, dt);
    this.hint = damp(this.hint, this.input.hint && playing ? 1 : 0, 7, dt);
    const eye = this.view().pos,
      floor = this.world.ground(eye[0], eye[2], eye[1], 18);
    if (floor && floor.y > 2) this.reflWant = floor.y; // over a gap, keep the last floor
    this.reflY = Math.abs(this.reflWant - this.reflY) > 25 ? this.reflWant : damp(this.reflY, this.reflWant, 12, dt);
  }

  fly(dt, look) {
    const ph = this.photo,
      i = this.pressed;
    ph.yaw += look.lookX;
    ph.pitch = clamp(ph.pitch + look.lookY, -LOOK_LIMIT, LOOK_LIMIT);
    this.input.tick(i);
    const v = (i.sprint ? 24 : 9) * dt,
      f = [-Math.sin(ph.yaw) * Math.cos(ph.pitch), Math.sin(ph.pitch), -Math.cos(ph.yaw) * Math.cos(ph.pitch)],
      r = [Math.cos(ph.yaw), 0, -Math.sin(ph.yaw)];
    for (let a = 0; a < 3; a++) ph.pos[a] += (f[a] * i.mz + r[a] * i.mx) * v;
    ph.pos[1] += ((i.jump ? 1 : 0) - (i.slide ? 1 : 0)) * v;
  }

  /** The camera for this frame: the player's eyes, the photo camera, or the slow flight behind the title. */
  view() {
    if (this.cine) return this.cine; // tools/film.mjs holds the camera
    if (this.photo) {
      const { pos, yaw, pitch, roll, fov } = this.photo;
      return { pos, quat: qEuler(yaw, pitch, roll), fov, rush: 0 };
    }
    if (this.mode !== 'title' && this.mode !== 'loading') return this.rig;
    const shots = (this.shots ??= Object.keys(this.kit.marks)
      .filter((n) => n.startsWith('title'))
      .sort()
      .map((n) => this.kit.marks[n]));
    if (!shots.length) return this.rig;
    const LONG = 14,
      t = this.time - (this.titleAt ?? 0),
      s = shots[Math.floor(t / LONG) % shots.length],
      u = (t % LONG) / LONG,
      d = vsub(s.look, s.p),
      l = Math.hypot(d[0], d[2]) || 1,
      slide = lerp(-1.1, 1.1, u);
    const pos = [s.p[0] - (d[2] / l) * slide, s.p[1] + 0.12 * u, s.p[2] + (d[0] / l) * slide];
    return { pos, quat: qLook(vsub(pos, s.look)), fov: 56, rush: 0 };
  }

  /** dt: seconds in the world, real: seconds for the person watching. */
  draw(dt, real = dt) {
    const { player: p, director: d, renderer: r, mode } = this,
      v = this.view(),
      t = this.time,
      playing = mode === 'play' || mode === 'pause' || mode === 'ending';
    this.climate.update(real, v.pos[0], v.pos[2], mode === 'title' || !!this.cine);
    const w = this.climate.apply(this.weather, d.above);
    // behind the title the city shows what it could be, with every lantern lit. The game begins with all of that gone
    const lanterns = mode === 'title' ? (this.showcase ??= d.lanterns.map((l) => ({ ...l, lit: true, t: 60, r: 900, wave: 0 }))) : d.lanterns;
    const crowns = mode === 'title' ? (this.allCrowns ??= d.crowns.map((c) => ({ ...c, on: true }))) : d.crowns;
    r.uniforms(w, t, lanterns, { above: d.above, hint: this.hint, crowns });
    this.hands.update(dt, this.rig, w);
    this.tetherLight(dt);
    this.effects.update(dt, t, { weather: w, lanterns, above: d.above, hint: this.hint, goal: d.goal });
    const eye = (this.eye ??= { x: 0, y: 0, z: 0 });
    [eye.x, eye.y, eye.z] = v.pos;
    // the player is drawn between two steps of the simulation, so everything they can hold on to must be too
    const between = mode === 'play' || mode === 'ending' ? this.acc - STEP : 0;
    this.trafficView.update((this.trafficTime ?? 0) + between, dt, eye);
    r.showHands = playing && !this.photo && !this.cine;
    r.render(v, w, {
      reflY: this.reflY,
      vel: playing ? p.vel : undefined,
      lens: this.lens,
      under: p.drowning,
      rush: v.rush * (this.settings.speedFx ? 1 : 0),
      fade: this.fade,
      cine: this.film(real),
    });
    const frozen = mode === 'pause' || mode === 'photo';
    this.audio.update(
      real,
      (this.heard = {
        weather: w,
        player: p,
        cover: d.cover,
        height: v.pos[1],
        vehicles: frozen ? null : this.traffic.sounds(p.pos),
        carry: p.carried, // the speed of the train somebody stands on
        roof: d.roof,
        lanterns: d.count,
        above: d.above,
        underwater: p.drowning,
        slow: mode === 'play' || mode === 'ending' ? (1 - this.moments.pace) * 0.6 : 0, // slow motion is muffled as well
        paused: mode === 'pause',
        frozen, // the world stands still, and so does everything that moves in it
        title: mode === 'title' || mode === 'loading',
        night: w.night,
        ending: d.ending,
        time: d.clock, // stands still in menus, as the lanterns do
      }),
    );
    this.ui.update(real, {
      mode,
      player: p,
      aim: p.aim,
      charges: p.charges,
      maxCharges: p.maxCharges,
      speed: p.speed,
      sprint: p.sprinting,
      flow: p.flow,
      objective: this.objective(v),
      lanterns: d.lanterns,
      weather: w.name,
      night: w.night,
      time: d.time,
      speedo: this.settings.speedo,
      glass: d.atGate,
      hint: this.input.hint,
      touch: this.input.device === 'touch',
      notes: d.notes,
      dt,
    });
  }

  /** What the lens and the shutter do in this frame. */
  film(dt) {
    const look = FILM[this.settings.cinema] ?? FILM.full,
      { mode, moments } = this;
    if (this.photo) return { dt, shutter: 0, focus: this.photo.focus, aperture: 0.045, lines: look.lines };
    if (this.cine) return { dt, ...look, ...this.cine.film }; // tools/film.mjs decides for itself
    if (mode === 'title') return { dt, shutter: 0, focus: look.focus, aperture: 0.02, lines: look.lines };
    return {
      dt,
      shutter: mode === 'play' || mode === 'ending' ? look.shutter * Math.min(1, this.settings.motion * 1.5) : 0,
      focus: look.focus,
      lines: look.lines,
      bars: moments.frame,
    };
  }

  /** The tether throws real light on whatever it passes. (The trains set theirs in render/traffic.js.) */
  tetherLight(dt) {
    const { uMoveA: a, uMoveB: b, uMoveC: c } = G,
      { tether } = this.player,
      m = this.hands.muzzle,
      on = tether.on && this.mode === 'play',
      glow = (this.glow = damp(this.glow ?? 0, on ? 1 : 0, on ? 22 : 9, dt));
    if (on) {
      a.value[2].set(m[0], m[1], m[2], 9);
      b.value[2].set(tether.x, tether.y, tether.z, 0);
      c.value[2].set(1, 0.72, 0.42);
    }
    b.value[2].w = glow > 0.01 ? glow * 1.5 : 0;
  }

  /** Where on the screen the goal is: x and y from 0 to 1, on = visible, behind = turn round. */
  objective(v) {
    const g = this.director.goal;
    if (!g || this.mode !== 'play') return null;
    const o = (this.goalView ??= { label: '', dist: 0, x: 0, y: 0, on: false, behind: false, color: 0 });
    const c = this.renderer.cam,
      q = c.projectionMatrix.elements,
      m = c.matrixWorldInverse.elements,
      [x, y, z] = g.p;
    const vx = m[0] * x + m[4] * y + m[8] * z + m[12],
      vy = m[1] * x + m[5] * y + m[9] * z + m[13],
      vz = m[2] * x + m[6] * y + m[10] * z + m[14],
      n = Math.max(0.1, Math.abs(vz));
    o.label = g.text;
    o.color = g.color;
    o.behind = vz > 0;
    o.x = 0.5 + (vx * q[0]) / n / 2;
    o.y = 0.5 - (vy * q[5]) / n / 2;
    o.on = !o.behind && o.x > 0 && o.x < 1 && o.y > 0 && o.y < 1;
    o.dist = Math.hypot(x - v.pos[0], y - v.pos[1], z - v.pos[2]);
    return o;
  }
}

const game = new Game();
if (query.has('watch')) window.__game = game; // for tools/keys.mjs, and for the curious
game
  .load()
  .then(() => {
    if (manual) attachTools();
    else game.run();
  })
  .catch((e) => {
    console.error(e);
    game.ui.fail(
      'This browser could not start the city. Try a recent version of Chrome, Edge, Firefox or Safari with hardware acceleration switched on.',
    );
    if (manual) throw e;
  });

/** For tools/: step the game by hand and take pictures. Only present with ?manual in the address. */
async function attachTools() {
  const { kit, renderer: r, weather } = game,
    dev = __DEV__
      ? {
          Autopilot,
          ...(await import('../tools/runner.mjs')),
          ...(await import('../tools/surf-bot.mjs')),
          ...(await import('../tools/take.mjs')),
          lines: await import('./world/districts/lines.js'),
        }
      : {};
  window.__rl = {
    game,
    kit,
    ...dev,
    ready: true,
    /** Runs the game for some seconds without drawing. bot as in Game.advance(). */
    sim(seconds, bot, dt = 1 / 60) {
      for (let t = 0; t < seconds - 1e-6; t += dt) game.advance(dt, bot);
    },
    shot(type = 'image/png', q) {
      game.draw(1 / 60);
      return game.canvas.toDataURL(type, q);
    },
    /** A still from a named view or free position, independent of the running game. */
    still(o) {
      const v = o.view ? kit.marks[o.view] : { p: o.pos, look: o.look };
      if (!v) throw new Error('no view called ' + o.view + '; have ' + Object.keys(kit.marks).join(' '));
      weather.nightTarget = o.night ?? 0.4;
      weather.set(o.weather || 'steady', 0);
      weather.settle();
      if (o.hailCover != null) weather.hailCover = o.hailCover;
      game.climate.update(0, v.p[0], v.p[2], true);
      const w = game.climate.apply(weather, o.above ?? 0);
      game.time = o.time ?? 12.4;
      const n = o.lit ?? 5;
      game.director.lanterns.forEach((l, i) =>
        Object.assign(l, { lit: i < n, t: i < n ? 60 : -1, r: i < n ? (n >= 5 ? 900 : l.reach) : 0, wave: 0 }),
      );
      const pos = v.p,
        floor = game.world.ground(pos[0], pos[2], pos[1], 18);
      r.uniforms(w, game.time, game.director.lanterns, {
        above: o.above ?? 0,
        hint: o.hint ?? 0,
        crowns: game.director.crowns.map((c) => ({ ...c, on: o.crowns !== false })),
      });
      game.effects.update(1 / 60, game.time, { weather: w, lanterns: game.director.lanterns, above: o.above ?? 0, hint: 0, goal: null });
      game.trafficView.update(o.traffic ?? game.time, 1 / 60, { x: pos[0], y: pos[1], z: pos[2] });
      r.showHands = false;
      r.render({ pos, quat: qLook(vsub(pos, v.look)), fov: o.fov ?? 68, rush: o.rush ?? 0 }, w, {
        reflY: o.reflY ?? floor?.y ?? 0,
        freshEnv: true,
        exposure: o.expo,
        lens: o.lens,
        cine: o.cine ?? { dt: 1 / 60, focus: 1, lines: 1 },
      });
      return game.canvas.toDataURL('image/png');
    },
  };
}
