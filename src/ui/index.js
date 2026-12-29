// The interface: everything on screen that is not the city. White type, one vermilion line, no boxes.
//
//   ui = new UI(root, bus, settings, actions)
//   ui.progress(p, label)      loading. At 1 the player is asked for a click, which calls actions.wake() inside the gesture.
//   ui.setMode(mode)           'loading' 'title' 'play' 'pause' 'photo' 'ending'
//   ui.update(dt, state)       every frame, in every mode
//   ui.fade(), ui.flash()      a colour over the whole picture
//   ui.showEnding(stats)       the card after the last line
//   ui.whisper(text)           a word in the corner
//   ui.fail(message)           instead of the title, when the game cannot run here
//
// The parts talk to the game through `actions` and to everything else through the event bus.

import { guessDevice } from '../core/input.js';
import { h, fill, flip, css, prefersCalm } from './dom.js';
import { Tide } from './tide.js';
import { Opening } from './opening.js';
import { Screens, menu } from './menu.js';
import { Hud } from './hud.js';
import { Subtitles } from './subtitles.js';
import { HintCoach, hintNodes } from './hints.js';
import { NoteCard } from './note.js';
import { TouchControls } from './touch.js';
import { PhotoPanel } from './photo.js';
import { EndingCard } from './ending.js';
import { enterFullscreen, settingsScreen } from './settings.js';
import { controlsScreen, notesScreen, pauseMenu, runSoFar, sureScreen, titleMenu } from './screens.js';

export class UI {
  constructor(root, bus, settings, actions) {
    Object.assign(this, { root, bus, settings, actions });
    this.mode = 'loading';
    this.state = {}; // what update() was last given
    this.how = { device: guessDevice(), drag: false }; // see Input.how
    this.lost = 0; // seconds without a way to look around
    this._respectCalm();

    this.curtain = h('div.curtain');
    this.light = h('div.light');
    this.tide = new Tide();
    this.opening = new Opening({ tide: this.tide, bus, settings, onWake: () => actions.wake?.(), onDone: () => this._arrange() });
    this.hud = new Hud(bus);
    this.touch = new TouchControls(bus, actions);
    this.note = new NoteCard(bus);
    this.subtitles = new Subtitles(bus);
    this.coach = new HintCoach(bus, settings);
    this.hint = (id) => hintNodes(id, this.how);
    root.append(this.curtain, this.opening.cover, this.light, this.hud.el, this.touch.el, this.tide.el, this.note.el, this.subtitles.el);

    this.screens = new Screens(this.tide, bus, (name) => this._leave(name));
    this._buildScreens();
    this.tide.layout();
    this._useDevice(this.how);
    bus.on('device', (how) => this._useDevice(how));
    settings.onChange((key, value) => {
      if (key === 'master') this._tellSound(value);
    });
    this._selfDrive();
  }

  // ---- public ---------------------------------------------------------------------------------------------------

  progress(p, label) {
    this.opening.progress(p, label);
  }
  whisper(text) {
    this.hud.whisper(text);
  }

  setMode(mode) {
    if (mode === this.mode) return;
    const from = this.mode;
    this.mode = mode;
    if (mode === 'play') {
      this.opening.finish();
      if (from === 'title' || from === 'loading') this._newRun();
      this.finale = false;
    }
    this._arrange();
  }

  /** Something the game cannot run without is missing, from the start or since a moment ago. The logo stays, and the reason. */
  fail(message) {
    this.failed = true;
    this.opening.finish();
    this.fade(1, 0.6, '#080d11');
    this.touch.show(false);
    for (const part of [this.hud, this.note, this.subtitles]) flip(part.el, 'on', false);
    fill(this.trouble, h('p', null, message), menu('across', [['Reload', () => location.reload()]]));
    this.screens.show('trouble');
    if (this.driven) {
      this.driven = false;
      this._selfDrive();
    } // the game's loop has probably stopped
  }

  update(dt, s) {
    this.driven = true;
    if (this.failed) {
      this._animate(dt);
      return;
    }
    this.state = s;
    if (s.mode && s.mode !== this.mode) this.setMode(s.mode);
    this._animate(dt);

    const { touch, hud } = this.settings;
    const playing = this.mode === 'play',
      touching = touch === 'on' || (touch === 'auto' && !!s.touch);
    flip(this.root, 'bare', !hud);
    flip(this.root, 'touching', touching);
    flip(this.root, 'quiet', !playing && this.mode !== 'ending'); // nobody talks over a menu
    flip(this.hud.el, 'on', playing);
    this.touch.show(touching && (playing || this.mode === 'photo'), playing);
    this.note.update(dt, playing);
    if (playing) {
      this.hud.update(dt, s);
      this.touch.charge(s.charges, s.maxCharges);
      this._helpLooking(dt);
      this.subtitles.update(dt, this.coach.update(dt, s, this.subtitles.talking), this.hint);
    } else if (this.mode === 'ending') this.subtitles.update(dt, null, this.hint);
  }

  /** Covers the picture (not the text) with a colour. Resolves when it is there. */
  fade(opacity, seconds = 0.5, color = '#05080a') {
    this.fadeDone?.();
    this.curtain.style.transition = `opacity ${seconds}s ease`;
    this.curtain.style.background = css(color);
    this.curtain.style.opacity = opacity;
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.fadeDone?.(), seconds * 1000 + 50); // the transition only starts with the next frame
      this.fadeDone = () => {
        clearTimeout(timer);
        this.fadeDone = null;
        resolve();
      };
    });
  }

  /** A short bloom of light over everything, for lanterns and pictures. */
  flash(color = '#fff', strength = 0.6) {
    this.light.style.background = css(color);
    const peak = strength * (prefersCalm() ? 0.3 : 1);
    this.light.animate([{ opacity: peak }, { opacity: 0 }], { duration: 700, easing: 'cubic-bezier(.2,.7,.3,1)' });
  }

  showEnding(stats) {
    this.ending.fill(stats);
    this.finale = true;
    this._arrange();
  }

  // ---- screens --------------------------------------------------------------------------------------------------

  _buildScreens() {
    const { settings, actions, screens, root } = this;
    const open = (name) => screens.open(name),
      back = () => screens.back();
    const start = () => {
      if (this.how.device === 'touch') enterFullscreen();
      actions.start();
    };
    const restart = () => {
      actions.restart();
      this._newRun();
    };

    const front = h('div.front'),
      list = h('div'),
      run = h('dl.run');
    const showTitle = () => fill(front, ...titleMenu({ settings, lanterns: this.state.lanterns, open, start }));
    const showPause = () => {
      fill(list, pauseMenu({ actions, settings, open }));
      fill(run, ...runSoFar(this.state));
    };
    screens.add('title', [front], { level: 'title', label: 'Main menu', onShow: showTitle });
    screens.add('pause', [list, run], { label: 'Paused', onShow: showPause });
    screens.add('sure', sureScreen({ back, restart }), { label: 'Start over?' });
    screens.add('settings', settingsScreen({ settings, actions, back }), { label: 'Settings' });
    const controls = controlsScreen({ back }),
      notes = notesScreen({ settings, back });
    screens.add('controls', controls.content, { label: 'Controls', onShow: () => controls.refresh(this.how.device) });
    screens.add('notes', notes.content, { label: 'Wren’s notes', onShow: () => notes.refresh() });

    this.photo = new PhotoPanel({ root, actions, isOpen: () => screens.current?.name === 'photo' });
    const showPhoto = () => this.photo.refresh(this.state);
    screens.add('photo', this.photo.content, { level: 'photo', label: 'Photo mode', fitted: true, letters: false, onShow: showPhoto });
    this.ending = new EndingCard({ actions });
    screens.add('ending', this.ending.content, { level: 'ending', label: 'The end' });
    this.trouble = screens.add('trouble', [], { level: 'title', label: 'Something went wrong' });
  }

  /** Puts the water and the screens where the current mode wants them. Nothing moves before the opening is over. */
  _arrange() {
    if (this.mode !== 'photo') this.photo.hide(false); // whoever leaves with the panel hidden wants to see the next one
    const { mode, screens } = this;
    if (this.failed || this.opening.phase !== 'done' || mode === 'loading') return;
    const name = { title: 'title', pause: 'pause', photo: 'photo', ending: this.finale && 'ending' }[mode];
    screens.show(name || null);
    if (!name) this.tide.to('gone');
  }

  /** Escape, or B on a gamepad, on a screen that has nothing behind it. */
  _leave(name) {
    if (name === 'pause' || name === 'ending') this.actions.resume();
    if (name === 'photo') this.actions.photo(false);
  }

  _newRun() {
    this.subtitles.clear();
    this.coach.reset();
    this.hud.greet();
  }

  // ---- the rest -------------------------------------------------------------------------------------------------

  _useDevice(how) {
    this.how = how;
    this.opening.touchWords(how.device === 'touch');
  }

  /** M switches the sound off and on while playing. Without a word on screen that could be taken for a fault. */
  _tellSound(volume) {
    if (this.mode === 'play') this.whisper(volume > 0 ? 'Sound on' : 'Sound off');
  }

  /** Without pointer lock the player has to be told how to look around. Waits a moment, because locking takes one. */
  _helpLooking(dt) {
    const { device, drag, blocked } = this.how;
    this.lost = device === 'mouse' && drag ? this.lost + dt : 0;
    const show = this.lost > 0.9 && (!blocked || this.lost < 8);
    this.hud.prompt(show, blocked ? 'Drag to look around' : 'Click to look around');
  }

  /** The system's wish for less motion sets the default once. After that the slider in the settings has the last word. */
  _respectCalm() {
    const { settings } = this;
    if (!prefersCalm() || settings.progress.calmed || settings.motion < 1) return;
    settings.progress.calmed = true;
    settings.set('motion', 0.35);
  }

  _animate(dt) {
    this.opening.update(dt);
    this.tide.update(dt);
  }

  /** Until the game's own loop is up, the loading screen animates itself. */
  _selfDrive() {
    let last = performance.now();
    const step = (now) => {
      if (this.driven) return;
      this._animate(Math.min(0.1, (now - last) / 1000));
      last = now;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
