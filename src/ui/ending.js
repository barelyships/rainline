// The card at the top of the climb. Above the rainline the letters are finally dry.

import { h, fill, say } from './dom.js';
import { menu } from './menu.js';
import { clock, distance } from './format.js';

const CREDIT = 'Every drop, note and window was made by code, in this tab. Thank you for climbing.';

export class EndingCard {
  constructor({ actions }) {
    this.stats = h('dl.stats');
    this.said = h('p.told', { role: 'status' });
    this.share = h('textarea.share', { readOnly: true, rows: 3, hidden: true, 'aria-label': 'Your result' });
    const choices = menu('across', [
      ['Keep exploring', () => actions.resume()],
      ['Copy result', () => this._copy()],
    ]);
    this.content = [this.stats, choices, this.said, this.share, h('p.credit', null, CREDIT)];
  }

  /**
   * What the player did, all fields optional. time, best: seconds. lanterns, lanternTotal, notes, notesTotal: counts.
   * metres: distance run. flight: the longest way between two landings, in metres. falls: how often they ended in the water.
   */
  fill(result = {}) {
    const { time, best, lanterns, lanternTotal = 5, notes, notesTotal, metres, flight, falls } = result;
    const facts = [
      [time === best ? 'your best time' : 'to the top', time === undefined ? null : clock(time)],
      ['lanterns lit', outOf(lanterns, lanternTotal)],
      ['notes found', outOf(notes, notesTotal)],
      ['on foot', metres === undefined ? null : distance(metres)],
      ['longest flight', flight === undefined ? null : distance(flight)],
      [falls === 1 ? 'swim' : 'swims', outOf(falls)],
    ];
    fill(this.stats, ...facts.map(([what, value]) => value !== null && h('div', null, h('dt', null, what), h('dd', null, value))));
    this.text = shareText(result);
    this.share.hidden = true;
    say(this.said, '');
  }

  async _copy() {
    try {
      await navigator.clipboard.writeText(this.text);
      say(this.said, 'Copied. Paste it anywhere.');
    } catch {
      // The clipboard is off limits in some frames. Selected text can still be copied by hand.
      this.share.hidden = false;
      this.share.value = this.text;
      this.share.select();
      say(this.said, document.execCommand?.('copy') ? 'Copied. Paste it anywhere.' : 'Select and copy:');
    }
  }
}

const outOf = (n, total) => (n === undefined ? null : total === undefined ? String(n) : `${n} of ${total}`);

/** Three short lines that make sense to somebody who has never heard of the game. */
export function shareText({ time, notes, notesTotal, flight }) {
  const climbed = time === undefined ? 'I climbed above the rain.' : `I climbed above the rain in ${clock(time)}.`;
  const extras = [];
  if (notes !== undefined) extras.push(`${outOf(notes, notesTotal)} notes`);
  if (flight !== undefined) extras.push(`longest flight ${distance(flight)}`);
  const page = /^https?:$/.test(location.protocol) && location.origin + location.pathname;
  return [climbed, extras.length > 0 && `RAINLINE: ${extras.join(', ')}.`, page].filter(Boolean).join('\n');
}
