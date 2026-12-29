// Decides when a hint is worth showing. Each appears at most once, at a moment when its move would help, and not at all if the player
// has found the move without being told. What has been learned is kept with the saved progress.

import { HINTS } from '../game/story.js';
import { keyName } from '../core/input.js';
import { h } from './dom.js';

const STAY = 8.5; // seconds on screen when nobody follows the hint
const READ = 2.6; // the least it stays when somebody does
const QUIET = 5; // pause between two hints

/** Most urgent first. learn: bus events that prove the move is known. when(c): would it help right now? See _watch() for c. */
const LESSONS = [
  { id: 'water', when: (c) => c.sinceSplash < 5 },
  { id: 'move', when: (c) => c.time > 1.4 },
  { id: 'jump', learn: ['jump'], when: (c) => c.ran > 2.2 },
  { id: 'sprint', when: (c) => c.ran > 9 },
  { id: 'tether', learn: ['tether-on'], when: (c) => c.reach > 0.7 && c.jumps >= 2 },
  { id: 'slide', learn: ['slide', 'roll'], when: (c) => c.hardLandings > 0 || c.ran > 60 },
  { id: 'guide', when: (c) => c.astray > 24 },
  { id: 'wall', learn: ['climb'], when: (c) => c.ran > 25 },
  { id: 'surf', learn: ['surf'], when: (c) => c.glass },
  { id: 'hop', when: (c) => c.jumps > 24 },
];

export class HintCoach {
  constructor(bus, settings) {
    this.settings = settings;
    this.reset();
    for (const { id, learn = [] } of LESSONS)
      for (const event of learn)
        bus.on(event, (e) => {
          if (e.on !== false) this.learn(id);
        });
    bus.on('jump', (e) => {
      this.c.jumps++;
      if (e.kind === 'hop' && e.speed > 13) this.learn('hop'); // faster than legs alone: they know the trick
    });
    bus.on('land', (e) => {
      if (e.hard) this.c.hardLandings++;
    });
    bus.on('splash', () => {
      this.c.sinceSplash = 0;
    });
  }

  /** Forget everything that is not in the save, for a new game. */
  reset() {
    this.known = new Set(this.settings.progress.hints);
    this.c = {
      time: 0,
      ran: 0,
      sprinted: 0,
      jumps: 0,
      glass: false,
      reach: 0,
      hardLandings: 0,
      sinceSplash: Infinity,
      goal: null,
      nearest: 0,
      astray: 0,
      asked: 0,
    };
    this.id = null;
    this.t = 0;
    this.quiet = 0;
  }

  learn(id) {
    if (this.known.has(id)) return;
    this.known.add(id);
    this.settings.progress.hints = [...this.known];
    this.settings.save();
  }

  /** Returns the id of the hint to show now, or null. talking: somebody is speaking, so the hint cannot be read and has to wait. */
  update(dt, s, talking = false) {
    this._watch(dt, s);
    if (talking) return this.id;
    if (this.id) {
      this.t += dt;
      if (this.t > STAY || (this.t > READ && this.known.has(this.id))) {
        this.learn(this.id);
        this.id = null;
        this.quiet = QUIET;
      }
    } else if ((this.quiet -= dt) <= 0 && this.settings.hints) {
      for (let i = 0; i < LESSONS.length && !this.id; i++) if (!this.known.has(LESSONS[i].id) && LESSONS[i].when(this.c)) this.id = LESSONS[i].id;
      this.t = 0;
    }
    return this.id;
  }

  /** Keeps the numbers the lessons look at. */
  _watch(dt, s) {
    const c = this.c;
    c.time += dt;
    c.sinceSplash += dt;
    if (s.speed > 3) c.ran += dt;
    if (c.ran > 1.5) this.learn('move');
    c.sprinted = s.sprint ? c.sprinted + dt : 0;
    if (c.sprinted > 0.6) this.learn('sprint');
    c.reach = s.aim?.ok ? c.reach + dt : 0;
    c.glass = !!s.glass;
    c.asked = s.hint ? c.asked + dt : 0;
    if (c.asked > 0.4) this.learn('guide');
    const goal = s.objective;
    if (!goal || goal.label !== c.goal || goal.dist < c.nearest - 6) {
      c.goal = goal?.label ?? null;
      c.nearest = goal?.dist ?? 0;
      c.astray = 0;
    } else c.astray += dt; // no closer to where they should be going
  }
}

/** 'move' says that you run, and this says how. */
const STEERING = {
  mouse: (how) => `${keyName('move', how)} to run, ${how.drag ? 'drag' : 'mouse'} to look`,
  touch: () => 'Left thumb to run, right thumb to look',
  pad: () => 'Left stick to run, right stick to look',
};

/** The hint as DOM nodes, with the names of the player's own keys filled in. */
export function hintNodes(id, how) {
  const nodes = HINTS[id].split(/\{(\w+)\}/).map((part, i) => {
    if (i % 2 === 0) return part;
    const name = keyName(part, how),
      first = i === 1 && HINTS[id].startsWith('{');
    return h('b', null, first ? name[0].toUpperCase() + name.slice(1) : name);
  });
  if (id === 'move') nodes.push(h('small', null, STEERING[how.device](how)));
  return nodes;
}
