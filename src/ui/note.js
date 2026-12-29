// One of Wren's notes: a slip of paper that slides in, stays long enough to be read, and goes.

import { NOTES } from '../game/story.js';
import { h, fill, flip } from './dom.js';

export class NoteCard {
  constructor(bus) {
    this.el = h('aside.note', { role: 'status' });
    this.left = 0; // seconds until it leaves
    bus.on('note', (note) => this.show(note));
  }

  show({ id, text = NOTES[id], found, total }) {
    const numbered = found > 0; // her letter is not one of the notes
    fill(this.el, h('p', null, text), numbered && h('small', null, `Note ${found} of ${total}`));
    this.left = 2.6 + text.length * 0.06;
  }

  /** The time to read it only runs while it can be seen. */
  update(dt, visible) {
    if (visible) this.left = Math.max(0, this.left - dt);
    flip(this.el, 'on', visible && this.left > 0);
  }
}
