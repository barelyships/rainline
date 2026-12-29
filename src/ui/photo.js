// Photo mode: a strip of controls along the bottom, and the weather at your command. Everything goes through actions.photo():
// true and false to enter and leave, an object such as {weather} or {fov} to change something, and {shoot: true}, which answers with
// the picture as a data URL.

import { WEATHER_NAMES } from '../game/weather.js';
import { h, flip, say } from './dom.js';
import { menu } from './menu.js';
import { choice, slider } from './settings.js';
import { WEATHER_WORDS } from './format.js';
import { savePicture } from './picture.js';

const TAP = 6; // pixels a finger may move and still count as a tap
const LENS = 60; // photo mode starts with a calmer lens than the one you run with

const hour = (night) => (night < 0.22 ? 'Blue hour' : night < 0.45 ? 'Evening' : night < 0.75 ? 'Deep night' : 'Before dawn');
const degrees = (v) => `${v}°`;

export class PhotoPanel {
  /** root: gets the class 'hidden' while the interface is out of the way. isOpen: tells whether photo mode is on. */
  constructor({ root, actions, isOpen }) {
    Object.assign(this, { root, actions, isOpen });
    const change = (key) => (value) => actions.photo({ [key]: value });
    const skies = [...WEATHER_NAMES, 'clear'].map((name) => [name, WEATHER_WORDS[name]]);
    this.weather = choice({ label: 'Weather', options: skies, value: 'steady', onPick: change('weather') });
    this.night = slider({ label: 'Time of night', min: 0, max: 1, step: 0.01, value: 0, show: hour, onInput: change('night') });
    this.fov = slider({ label: 'Field of view', min: 18, max: 110, step: 1, value: LENS, show: degrees, onInput: change('fov') });
    this.roll = slider({ label: 'Roll', min: -45, max: 45, step: 1, value: 0, show: degrees, onInput: change('roll') });
    this.focus = slider({
      label: 'Background blur',
      min: 0,
      max: 1,
      step: 0.05,
      value: 0.4,
      show: (v) => (v ? `${Math.round(v * 100)}%` : 'off'),
      onInput: change('focus'),
    });
    this.signature = choice({
      label: 'Signature',
      options: [
        [true, 'On'],
        [false, 'Off'],
      ],
      value: true,
      onPick: (on) => {
        this.signed = on;
      },
    });
    this.signed = true;
    this.told = h('p.told', { role: 'status' });
    const leave = () => actions.photo(false);
    const buttons = menu('across', [
      ['Take picture', () => this._shoot()],
      ['Hide interface', () => this.hide(true)],
      ['Done', leave],
    ]);
    this.content = [
      h('div.sky', null, this.weather, this.signature),
      h('div.dials', null, this.night, this.fov, this.roll, this.focus),
      h('div.foot', null, buttons, this.told),
    ];

    addEventListener('keydown', (e) => this._key(e));
    addEventListener('pointerdown', (e) => {
      this.downX = e.clientX;
      this.downY = e.clientY;
    });
    addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) < TAP) this._tap();
    });
  }

  /** Starts from what is on screen right now, with a level horizon. */
  refresh({ weather, night }) {
    this.weather.set(weather);
    if (night !== undefined) this.night.set(night);
    this.fov.set(LENS);
    this.roll.set(0);
    this.focus.set(0.4);
    this.actions.photo({ fov: LENS, roll: 0, focus: 0.4 });
    say(this.told, 'Drag to look around, move as always.');
    this.hide(false);
  }

  hide(on) {
    this.hidden = on;
    flip(this.root, 'hidden', on);
  }

  /** H hides the panel, and any key or tap brings it back. P leaves the way it came. */
  _key(e) {
    if (!this.isOpen() || e.repeat || e.defaultPrevented) return;
    if (this.hidden) this.hide(false);
    else if (e.code === 'KeyH') this.hide(true);
    else if (e.code === 'KeyP') this.actions.photo(false);
    else return;
    e.preventDefault();
  }
  _tap() {
    if (this.hidden && this.isOpen()) this.hide(false);
  }

  async _shoot() {
    try {
      await savePicture(await this.actions.photo({ shoot: true }), this.signed);
      say(this.told, 'Saved to your downloads.');
    } catch {
      say(this.told, 'That did not work. The browser may not allow it here.');
    }
  }
}
