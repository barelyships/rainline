// Short film moments: for a second or two time runs slower, the rain hangs in the air and the picture gets its black bars.
//
// They are rare on purpose. A lantern always gets one. A really big fling with the tether gets a small one, but never two within a quarter of a minute.
// pace: how fast the world runs, 1 = normal. bars: 0..1. Both depend only on real time, so the simulation itself knows nothing about them.
import { clamp } from '../core/m.js';

const FLING = 21; // m/s when letting go of the tether: only a clean, late release is that fast
const REST = 15; // seconds between two small moments

export class Moments {
  constructor(bus, settings) {
    this.settings = settings;
    this.reset();
    bus.on('lantern', () => this.play({ pace: 0.26, slow: 1.5, bars: 5.2 }));
    bus.on('run', () => this.play({ pace: 0.5, slow: 0.8 })); // flying off the end of a surf run
    bus.on('crown', () => this.play({ pace: 0.45, slow: 1.1, bars: 4.4 }));
    bus.on('tether-off', ({ reason, speed }) => {
      if (reason === 'release' && speed > FLING && this.rest <= 0) {
        this.play({ pace: 0.5, slow: 0.42 });
        this.rest = REST;
      }
    });
    bus.on('ending', ({ phase }) => {
      if (phase === 'above') this.play({ pace: 0.45, slow: 1.4, bars: 7 });
      if (phase === 'arrive') this.play({ bars: 60 });
      if (phase === 'done') this.barsFor = 0;
    });
    bus.on('respawn', () => {
      this.slowFor = 0;
    });
  }
  reset() {
    this.pace = 1;
    this.bars = 0;
    this.want = 1;
    this.slowFor = 0;
    this.barsFor = 0;
    this.rest = 4;
  }
  /** pace and slow: how slow, and for how many real seconds. bars: seconds with bars. */
  play({ pace = 1, slow = 0, bars = 0 }) {
    if (slow > 0) {
      this.want = pace;
      this.slowFor = slow;
    }
    this.barsFor = Math.max(this.barsFor, bars);
  }

  /** dt: real seconds. on: false while a menu is open. */
  update(dt, on) {
    if (!on) return;
    const full = (this.settings.cinema ?? 'full') === 'full',
      slow = full && this.slowFor > 0,
      bars = full && this.barsFor > 0;
    this.rest -= dt;
    this.slowFor -= dt;
    this.barsFor -= dt;
    this.pace += ((slow ? this.want : 1) - this.pace) * (1 - Math.exp(-(slow ? 16 : 3.4) * dt));
    if (!slow && this.pace > 0.995) this.pace = 1;
    this.bars = clamp(this.bars + (bars ? dt / 0.5 : -dt / 0.9));
  }
  /** Bars slide in and out softly. */
  get frame() {
    const b = this.bars;
    return b * b * (3 - 2 * b);
  }
}

/** Lens and shutter for the renderer (see Post._camera): what each setting means. */
export const FILM = {
  full: { shutter: 0.72, focus: 1, lines: 1 },
  subtle: { shutter: 0.4, focus: 0.6, lines: 0.5 },
  off: { shutter: 0, focus: 0, lines: 0 },
};
