// The story engine: which lanterns burn, what that changes, what to do next, and how the night ends.
// Pure logic driven by simulation time, so the whole game can be played through in Node (tests/director.test.mjs).

import { clamp, damp, smoothstep } from '../core/m.js';
import { F } from '../world/kit.js';
import { FIRST, LETTER, LANTERNS, UPGRADES, CROWNS, SPIRE, ENDING, ENDING_AFTER, NOTES } from './story.js';

export const ORDER = ['saltmarket', 'gantries', 'glasshouse', 'lanternway', 'cisterns'];
const REACH = 3.2; // how close to the lens counts as touching it
const NOTE_REACH = 1.7;
const IGNITION = 1.25; // seconds between the touch and the wave leaving the lens
const WAVE = 46; // m/s: fast enough to thrill, slow enough to watch
const CLOUD = [235, 285]; // the cloud layer, the same numbers as in render/common.js
export const TOP = 326; // whoever stands this high has reached Wren's terrace

export class Director {
  /** o.world: CollisionWorld, for finding out what is overhead. */
  constructor({ kit, player, weather, bus, settings, world }) {
    Object.assign(this, { kit, player, weather, bus, settings, world });
    this.lanterns = ORDER.map((id) => {
      const l = kit.lanterns.find((q) => q.id === id);
      return {
        id,
        name: LANTERNS[id].name,
        p: l ? l.p : [0, -999, 0],
        color: l?.color ?? 0xffc48c,
        reach: l?.radius ?? 130,
        here: !!l,
        lit: false,
        t: -1,
        r: 0,
        wave: 0,
      };
    });
    this.notes = kit.notes.map((n) => ({ ...n, found: false }));
    this.crowns = (kit.crowns ?? []).map((c) => ({ ...c, lit: false, t: -1, on: false })); // the lights on top of the skyscrapers
    this.runs = (kit.surfs ?? []).map(({ name, pts }) => ({ name, pts, i: 0, t: -1 })); // the surf runs: how far down one is, and since when
    // things that sleep until all five lanterns burn: moved far away, so that nothing else needs to know about gates
    this.gated = [...(kit.updrafts ?? []), ...(kit.anchors ?? [])].filter((g) => g.gate === 'spire').map((g) => ({ g, y: g.p[1] }));
    this.queue = []; // things to say or do later: {at, fn}
    this.clock = 0; // simulation seconds, never reset
    this.reset();
  }

  // ---- starting, saving ---------------------------------------------------------------------------------------------

  reset() {
    Object.assign(this, {
      time: 0,
      moving: false,
      above: 0,
      height: 0,
      ending: null,
      finished: false,
      metres: 0,
      longest: 0,
      airFrom: null,
      falls: 0,
      cover: 0,
      coverWant: 0,
      coverT: 0,
      spire: 0,
    });
    this.queue.length = 0;
    for (const l of this.lanterns) Object.assign(l, { lit: false, t: -1, r: 0, wave: 0 });
    for (const n of this.notes) n.found = false;
    for (const c of this.crowns) Object.assign(c, { lit: false, on: false, t: -1 });
    for (const r of this.runs) r.t = -1;
    this._equip();
    this._gates();
    this.weather.nightTarget = 0;
    this.weather.auto = null;
    this.weather.set('steady', 4);
    this.goal = null;
  }

  /** Continue from saved progress: everything already lit burns, without the ceremony. */
  load(progress) {
    for (const l of this.lanterns) if (progress.lanterns.includes(l.id)) Object.assign(l, { lit: true, t: 60, r: l.reach });
    for (const n of this.notes) n.found = progress.notes.includes(n.id);
    for (const c of this.crowns) if (progress.crowns?.includes(c.name)) Object.assign(c, { lit: true, on: true, t: 60 });
    this.finished = !!progress.finished;
    this.time = progress.time ?? 0;
    this._equip();
    this._gates();
    this._mood();
    this._free();
  }

  save() {
    const p = this.settings?.progress;
    if (!p) return;
    p.lanterns = this.lit.map((l) => l.id);
    p.notes = this.notes.filter((n) => n.found).map((n) => n.id);
    p.crowns = this.crowns.filter((c) => c.lit).map((c) => c.name);
    p.finished = this.finished;
    p.time = this.time;
    this.settings.save();
  }

  /** The first moments on Wren's roof. */
  begin(fresh = true) {
    if (fresh) {
      this.later(1.2, () => this.say(LETTER, 9, 'Wren'));
      this.later(11, () => this._aim());
    } else this._aim();
  }

  get lit() {
    return this.lanterns.filter((l) => l.lit);
  }
  get count() {
    let n = 0;
    for (const l of this.lanterns) if (l.lit) n++;
    return n;
  }

  // ---- helpers ------------------------------------------------------------------------------------------------------

  later(seconds, fn) {
    this.queue.push({ at: this.clock + seconds, fn });
  }
  say(text, dur = 2.2 + text.length * 0.055, who = 'Wren') {
    this.bus.emit('say', { text, dur, who });
  }
  /** Several lines, one after the other. Returns when the last one ends, in seconds from now. */
  tell(lines, from = 0, gap = 0.5) {
    let t = from;
    for (const l of lines) {
      const d = 2.2 + l.length * 0.055;
      this.later(t, () => this.say(l, d));
      t += d + gap;
    }
    return t;
  }

  /** Tether charges grow with the number of lanterns: one, two from the second, three from the fourth. */
  _equip() {
    const n = this.count,
      max = n >= 4 ? 3 : n >= 2 ? 2 : 1,
      grew = max > this.player.maxCharges;
    this.player.maxCharges = max;
    this.player.charges = grew ? max : Math.min(this.player.charges, max);
    this.player.range = 45 + n * 2;
    return grew ? max : 0;
  }
  /** Wakes the Spire, or puts it back to sleep. */
  _gates() {
    const open = this.count === 5;
    for (const { g, y } of this.gated) g.p[1] = open ? y : y - 5000;
    for (const i of this.kit.asleep ?? [])
      if (open) this.world.flags[i] &= ~F.SMOOTH;
      else this.world.flags[i] |= F.SMOOTH; // nobody climbs the Spire by hand before it is awake
  }
  _mood() {
    this.weather.nightTarget = (this.count / 5) * 0.92;
  }
  /** Let the weather wander: mostly rain, now and then something else. */
  _free() {
    this.weather.auto = { min: 65, max: 130 };
    this.weather.nextShift = 55;
  }

  /** Picks the next thing to do: the nearest dark lantern, then the Spire. */
  _aim() {
    if (this.finished) {
      this._goal(null);
      return;
    }
    const p = this.player.pos;
    let best = null,
      bd = Infinity;
    for (const [i, l] of this.lanterns.entries()) {
      if (l.lit || !l.here) continue;
      const d = Math.hypot(l.p[0] - p.x, l.p[2] - p.z) + i * 12;
      if (d < bd) {
        bd = d;
        best = l;
      }
    } // slightly prefer the intended order
    if (best) this._goal({ id: best.id, text: LANTERNS[best.id].goal, p: best.p, color: best.color });
    else this._goal({ id: 'spire', text: SPIRE.goal, p: [0, TOP, 0], lead: [0, 90, 19], color: 0xffd2a6 }); // lead: the foot of the wind in the south face, as far as the swift can show the way
  }
  _goal(g) {
    if (g?.id === this.goal?.id) return;
    this.goal = g;
    this.bus.emit('objective', g ?? { id: null, text: '' });
  }

  // ---- lighting a lantern -------------------------------------------------------------------------------------------

  light(l) {
    if (l.lit) return;
    l.lit = true;
    l.t = 0;
    const n = this.count,
      story = LANTERNS[l.id];
    this.bus.emit('lantern', { id: l.id, count: n, x: l.p[0], y: l.p[1], z: l.p[2], color: l.color });
    this._goal(null);
    this._mood();
    this.weather.auto = null;
    const told = this.tell(n === 1 ? [...story.say, FIRST] : story.say, 3.2);
    this.later(4.5, () => this.weather.set(story.weather, 11));
    this.later(2.4, () => {
      const c = this._equip();
      this.bus.emit('charges', { n: this.player.charges, max: this.player.maxCharges });
      if (c) {
        this.bus.emit('upgrade', { kind: 'charges', value: c });
        this.later(told, () => this.say(UPGRADES[n]));
      }
    });
    if (n === 5) {
      this.later(told + 4, () => {
        this._gates();
        this.tell(SPIRE.wake);
        this.weather.set('storm', 16);
      });
      this.later(told + 6, () => this._aim());
    } else
      this.later(6.5, () => {
        this._aim();
        this._free();
      });
    this.save();
  }

  // ---- every simulation step ----------------------------------------------------------------------------------------

  step(dt) {
    const { player: p } = this;
    this.clock += dt;
    for (let i = 0; i < this.queue.length; i++)
      if (this.queue[i].at <= this.clock) {
        const { fn } = this.queue.splice(i--, 1)[0];
        fn();
      }

    // the run clock starts with the first real movement and stops at the top
    if (!this.moving && p.speed > 1.5) this.moving = true;
    if (this.moving && !this.ending) {
      this.time += dt;
      this.metres += p.speed * dt;
    }
    if (p.state === 'air' || p.state === 'zip') this.airFrom ??= { x: p.pos.x, z: p.pos.z };
    else if (this.airFrom) {
      this.longest = Math.max(this.longest, Math.hypot(p.pos.x - this.airFrom.x, p.pos.z - this.airFrom.z));
      this.airFrom = null;
    }

    for (const l of this.lanterns) {
      if (!l.lit) {
        if (l.here && Math.hypot(p.pos.x - l.p[0], p.pos.y + 1.1 - l.p[1], p.pos.z - l.p[2]) < REACH) this.light(l);
        continue;
      }
      l.t += dt;
      const out = Math.max(0, l.t - IGNITION) * WAVE,
        all = this.count === 5 ? 900 : l.reach;
      l.r = l.r > l.reach - 1 && all > l.reach ? Math.min(all, l.r + WAVE * 1.6 * dt) : Math.max(l.r, Math.min(l.reach, out)); // the last one carries the light everywhere
      l.wave = l.t < IGNITION ? 0 : 1.5 * (1 - smoothstep(0.55, 1, out / l.reach));
    }

    for (const n of this.notes)
      if (!n.found && Math.hypot(p.pos.x - n.p[0], p.pos.y + 1 - n.p[1], p.pos.z - n.p[2]) < NOTE_REACH) {
        n.found = true;
        this.bus.emit('note', { id: n.id, text: NOTES[n.id] ?? '', found: this.notes.filter((q) => q.found).length, total: this.notes.length });
        this.save();
      }
    for (const c of this.crowns) {
      if (c.lit) {
        if (c.t < 3) {
          c.t += dt;
          c.on = c.t > 1.5 || (c.t > 0.35 && c.t < 0.45) || (c.t > 0.7 && c.t < 0.95);
        }
        continue;
      } // old tubes take a few tries
      if (Math.hypot(p.pos.x - c.p[0], p.pos.y + 1 - c.p[1], p.pos.z - c.p[2]) < 1.5) this._crown(c);
    }
    this._ride(dt);
    this._climb(dt);
    this._overhead(dt);
  }

  /** Is somebody near the upper end of a surf run? That is when it is worth saying how it works. */
  get atGate() {
    const { pos } = this.player;
    return this.runs.some(({ pts: [a] }) => Math.abs(pos.y - a[1]) < 5 && Math.hypot(pos.x - a[0], pos.z - a[2]) < 9);
  }

  /** Stops the time on the surf runs, from the third pane of the gutter to the last but one. Whoever leaves on the way has simply had a nice ride. */
  _ride(dt) {
    const { pos } = this.player,
      near = (q, r) => Math.abs(q[0] - pos.x) < r && Math.abs(q[2] - pos.z) < r && Math.abs(q[1] + 1.5 - pos.y) < r;
    for (const r of this.runs) {
      const { pts } = r,
        last = pts.length - 2;
      if (r.t < 0) {
        if (near(pts[2], 5) && this.player.speed > 3) {
          r.t = 0;
          r.i = 2;
        }
        continue;
      }
      r.t += dt;
      const away = (i) => Math.hypot(pts[i][0] - pos.x, pts[i][1] - pos.y, pts[i][2] - pos.z);
      while (r.i < last && away(r.i + 1) < away(r.i)) r.i++;
      if (away(r.i) > 14 || r.t > 240) {
        r.t = -1;
        continue;
      }
      if (r.i < last) continue;
      const p = this.settings?.progress,
        all = p ? (p.runs ??= {}) : {},
        best = all[r.name],
        time = Math.round(r.t * 100) / 100,
        record = !best || time < best;
      if (record) {
        all[r.name] = time;
        this.save();
      }
      this.bus.emit('run', { name: r.name, time, best: record ? time : best, first: !best, record });
      r.t = -1;
    }
  }

  /** Somebody has thrown the switch on the roof of a skyscraper. */
  _crown(c) {
    c.lit = true;
    c.t = 0;
    const n = this.crowns.filter((q) => q.lit).length,
      total = this.crowns.length;
    this.bus.emit('crown', { name: c.name, count: n, total, x: c.p[0], y: c.p[1], z: c.p[2] });
    const line = n === total ? CROWNS.all : CROWNS[n];
    if (line) this.tell(line, 2.6);
    this.save();
  }

  /** The way up: the storm around the Spire, the white of the cloud, and then the quiet. */
  _climb(dt) {
    const p = this.player,
      y = (this.height = p.pos.y);
    const want = smoothstep(CLOUD[0] + 25, CLOUD[1] + 6, y);
    this.above = damp(this.above, want, want > this.above ? 1.6 : 3, dt);
    if (Math.abs(this.above - want) < 0.002) this.above = want;
    if (this.finished && !this.weather.auto && y < CLOUD[0]) {
      // back down after the ending: it still rains there, and the weather changes again
      this.weather.set('steady', 20);
      this._free();
    }
    if (this.count < 5 || this.finished) return;
    if (this.spire < 1 && y > 110 && Math.hypot(p.pos.x, p.pos.z) < 60) {
      this.spire = 1;
      this.tell(SPIRE.climb);
      this.bus.emit('ending', { phase: 'rise' });
    }
    if (this.spire < 2 && y > CLOUD[0]) {
      this.spire = 2;
      this._phase('cloud');
      this.weather.set('mist', 6);
    }
    if (this.spire === 2 && y > CLOUD[1] + 2) {
      this.spire = 3;
      this._phase('above');
      this.weather.set('clear', 5);
      this.weather.auto = null;
    }
    if (this.spire === 3 && y > TOP - 2 && p.grounded) {
      this.spire = 4;
      this._arrive();
    }
    if (this.spire >= 2 && y < CLOUD[0] - 30 && this.spire < 4) {
      this.spire = 1;
      this.ending = null;
      this.weather.set('storm', 8);
    } // fell out of the sky: it was only rain
  }
  _phase(phase) {
    this.ending = phase;
    this.bus.emit('ending', { phase });
  }

  _arrive() {
    this._phase('arrive');
    this.finished = true;
    this._goal(null);
    const prog = this.settings?.progress;
    if (prog) prog.best = prog.best ? Math.min(prog.best, this.time) : this.time;
    this.save();
    const t = this.tell(
      ENDING.map((l) => l.replace('{mins}', inWords(this.time))),
      3.5,
      1.4,
    );
    this.later(t + 2.5, () => {
      this._phase('done');
      this.say(ENDING_AFTER, 7);
    });
  }

  /** What the ending card shows. */
  stats() {
    return {
      time: this.time,
      lanterns: this.count,
      notes: this.notes.filter((n) => n.found).length,
      notesTotal: this.notes.length,
      crowns: this.crowns.filter((c) => c.lit).length,
      crownsTotal: this.crowns.length,
      metres: this.metres,
      flight: this.longest,
      falls: this.falls,
      best: this.settings?.progress?.best ?? null,
    };
  }

  /** Is there a roof over your head? Changes the sound of the rain. Checked a few times a second. */
  _overhead(dt) {
    this.coverT -= dt;
    if (this.coverT <= 0) {
      this.coverT = 0.12;
      const p = this.player.pos,
        h = this.world?.raycast(p.x, p.y + 1.7, p.z, 0, 1, 0, 9);
      this.coverWant = h ? clamp(1.25 - h.t / 9) : 0;
      this.roof = h?.col?.s ?? null; // glass, metal, cloth: the rain drums differently on each
    }
    this.cover = damp(this.cover, this.coverWant, 5, dt);
  }
}

const SMALL = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
/** 754 seconds -> "twelve minutes". Wren rounds, and she is polite about long nights. */
export function inWords(seconds) {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m >= 60) return m < 90 ? 'an hour and a bit' : 'most of the night';
  const w = m < 20 ? SMALL[m] : TENS[Math.floor(m / 10)] + (m % 10 ? '-' + SMALL[m % 10] : '');
  return `${w} minute${m === 1 ? '' : 's'}`;
}
