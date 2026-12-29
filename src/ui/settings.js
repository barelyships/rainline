// The settings screen. Two kinds of control are enough: a slider for amounts and a row of words for choices. Both are real inputs
// underneath, so they work with a keyboard and a screen reader without extra code.

import { h } from './dom.js';
import { menu } from './menu.js';

const percent = (v) => `${Math.round(v * 100)}%`;
const ON_OFF = [
  [true, 'On'],
  [false, 'Off'],
];

/** A labelled slider. show: turns the value into text. The returned row has set(v) to move it when the value changed elsewhere. */
export function slider({ label, min, max, step, value, show, onInput, note }) {
  const input = h('input', { type: 'range', min, max, step, value: String(value), 'aria-label': label });
  const out = h('output', { 'aria-hidden': 'true' }); // the slider announces its own value
  const paint = () => {
    const text = show(Number(input.value));
    out.textContent = text;
    input.setAttribute('aria-valuetext', text);
    input.style.setProperty('--fill', (input.value - min) / (max - min));
  };
  input.addEventListener('input', () => {
    paint();
    onInput(Number(input.value));
  });
  paint();
  const el = h('div.row', null, h('span.name', null, label), h('span.control', null, input, out), note && h('small', null, note));
  el.set = (v) => {
    if (Number(input.value) !== v) {
      input.value = String(v);
      paint();
    }
  };
  return el;
}

let groups = 0;
/** A labelled set of words, one of which is chosen. options: [value, label]. The returned row has set(v) as well. */
export function choice({ label, options, value, onPick }) {
  const name = `choice-${++groups}`;
  const inputs = options.map(([v]) => h('input', { type: 'radio', name, checked: v === value, onchange: () => onPick(v) }));
  const words = options.map(([, text], i) => h('label.word', null, inputs[i], h('span', null, text)));
  const el = h('div.row', { role: 'radiogroup', 'aria-label': label }, h('span.name', null, label), h('span.words', null, ...words));
  el.set = (v) =>
    options.forEach(([o], i) => {
      if (inputs[i].checked !== (o === v)) inputs[i].checked = o === v;
    });
  return el;
}

/** Builds the screen's content. back: what the Back button does. */
export function settingsScreen({ settings, actions, back }) {
  const rows = {};
  const amount = (key, label, o) => {
    rows[key] = slider({ label, value: settings[key], onInput: (v) => settings.set(key, v), show: percent, min: 0, max: 1, step: 0.05, ...o });
    return rows[key];
  };
  const pick = (key, label, options, onPick = (v) => settings.set(key, v)) => {
    rows[key] = choice({ label, options, value: settings[key], onPick });
    return rows[key];
  };

  const feel = h(
    'div.group',
    null,
    h('h3', null, 'Movement'),
    amount('sens', 'Look sensitivity', { min: 0.2, max: 3, step: 0.05, show: (v) => v.toFixed(2) }),
    pick('invertY', 'Invert vertical look', ON_OFF),
    amount('fov', 'Field of view', { min: 60, max: 100, step: 1, show: (v) => `${v}°` }),
    amount('motion', 'Camera motion', { note: 'Head bob, tilt and sway. Lower it if moving pictures make you queasy.' }),
    pick('holdSlide', 'Slide', [
      [true, 'Hold'],
      [false, 'Toggle'],
    ]),
    pick('autoHop', 'Bunny hop', [
      [true, 'Hold jump'],
      [false, 'Time every jump'],
    ]),
  );
  const sound = h(
    'div.group',
    null,
    h('h3', null, 'Sound'),
    amount('master', 'Everything'),
    amount('rain', 'Rain'),
    amount('music', 'Music'),
    amount('sfx', 'Effects'),
  );
  const picture = h(
    'div.group',
    null,
    h('h3', null, 'Screen'),
    pick(
      'quality',
      'Quality',
      [
        ['auto', 'Auto'],
        ['low', 'Low'],
        ['medium', 'Medium'],
        ['high', 'High'],
        ['ultra', 'Ultra'],
      ],
      (v) => {
        settings.set('quality', v);
        actions.quality?.(v);
      },
    ),
    pick('cinema', 'Film look', [
      ['full', 'Full'],
      ['subtle', 'Subtle'],
      ['off', 'Off'],
    ]), // motion blur, focus, light streaks; slow motion only with Full
    pick('speedFx', 'Speed effects', ON_OFF),
    pick('speedo', 'Speedometer', [
      ['on', 'On'],
      ['fast', 'While hopping and surfing'],
      ['off', 'Off'],
    ]),
    document.fullscreenEnabled && fullscreenChoice(),
    pick('hud', 'Interface', ON_OFF),
    pick('hints', 'Hints', ON_OFF),
    pick('touch', 'Touch controls', [
      ['auto', 'Auto'],
      ['on', 'On'],
      ['off', 'Off'],
    ]),
  );

  settings.onChange((key, value) => rows[key]?.set(value));
  return [h('header', null, h('h2', null, 'Settings'), menu('down', [['Back', back]])), h('div.groups', null, feel, sound, picture)];
}

function fullscreenChoice() {
  const change = async (on) => {
    await (on ? enterFullscreen() : document.exitFullscreen());
    show();
  };
  const row = choice({ label: 'Full screen', options: ON_OFF, value: false, onPick: change });
  const show = () => row.set(!!document.fullscreenElement); // the browser may say no, and Escape or F11 change it behind our back
  document.addEventListener('fullscreenchange', show);
  return row;
}

/** Phones get the whole screen and landscape when the browser allows it. iPhones do not, and that is fine. */
export async function enterFullscreen() {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch {
    /* not supported here, or not allowed in this frame */
  }
}
