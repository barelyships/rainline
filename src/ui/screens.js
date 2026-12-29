// The simple screens: title, pause, "are you sure", controls and Wren's notes.

import { NOTES } from '../game/story.js';
import { keyLabel } from '../core/input.js';
import { hasProgress } from '../core/settings.js';
import { h, css, fill } from './dom.js';
import { menu } from './menu.js';
import { choice } from './settings.js';
import { clock } from './format.js';

/** A row of dots, one per lantern. */
export const lampRow = (lanterns) => lanterns.map(({ color, lit }) => h(lit ? 'i.lit' : 'i', { style: `--c: ${css(color)}` }));

/** The title and pause menus depend on the save, so they are rebuilt every time they open. */
export function titleMenu({ settings, lanterns = [], open, start }) {
  const known = hasProgress(settings.progress);
  const saved = lanterns.map((l) => ({ ...l, lit: settings.progress.lanterns.includes(l.id) })); // the city on the title screen has not heard of the save yet
  const entries = menu('across', [
    [known ? 'Continue' : 'Begin', start],
    known && ['Start over', () => open('sure')],
    ['Settings', () => open('settings')],
    ['Controls', () => open('controls')],
  ]);
  return known ? [entries, h('div.lamps.on', { 'aria-hidden': 'true' }, ...lampRow(saved))] : [entries];
}

export function pauseMenu({ actions, settings, open }) {
  return menu('down', [
    ['Resume', () => actions.resume()],
    ['Settings', () => open('settings')],
    ['Controls', () => open('controls')],
    settings.progress.notes.length > 0 && ['Wren’s notes', () => open('notes')],
    ['Photo mode', () => actions.photo(true)],
    [
      'Back to last roof',
      () => {
        actions.resume();
        actions.respawn();
      },
    ],
    ['Start over', () => open('sure')],
  ]);
}

/** Time, lanterns and notes so far, for the corner of the pause menu. */
export function runSoFar({ time = 0, lanterns = [], notes = [] }) {
  const facts = [
    ['on the roofs', clock(time)],
    ['lanterns lit', `${lanterns.filter((l) => l.lit).length} of ${lanterns.length}`],
    ['notes found', `${notes.filter((n) => n.found).length} of ${notes.length}`],
  ];
  return facts.map(([what, value]) => h('div', null, h('dt', null, what), h('dd', null, value)));
}

export const sureScreen = ({ back, restart }) => [
  h('header', null, h('h2', null, 'Start over?')),
  h(
    'div.plain',
    null,
    h('p', null, 'The lanterns go dark and the notes return to their hiding places. Your best time stays.'),
    menu('down', [
      ['Keep going', back],
      ['Start over', restart],
    ]),
  ),
];

const either = (one, other) => `${keyLabel(one)} or ${keyLabel(other)}`;

/** [what, how, why]. Built when shown, because the labels on the keys are only known once the browser has told us. */
const CONTROLS = {
  'Keyboard and mouse': () => [
    ['Run', `${['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(keyLabel).join(' ')} or arrow keys`, 'Keep moving and you keep getting faster.'],
    ['Sprint', `Hold ${keyLabel('ShiftLeft')}`, 'Faster still, and further when you jump.'],
    ['Jump', keyLabel('Space'), 'Also off walls. Low obstacles are vaulted without asking.'],
    ['Slide', `Hold ${either('ControlLeft', 'KeyC')}`, 'Just before landing it becomes a roll.'],
    ['Climb', `Keep holding ${keyLabel('KeyW')}`, 'Up walls, pipes, ladders and balconies.'],
    ['Tether', `Hold a mouse button, ${either('KeyE', 'KeyF')}`, 'It pulls you to where you look. Let go early to fly further.'],
    ['Show the way', `Hold ${either('KeyQ', 'Tab')}`, 'Good lines light up in red.'],
    ['Back to last roof', keyLabel('KeyR')],
    ['Photo mode', keyLabel('KeyP')],
    ['Mute', keyLabel('KeyM')],
    ['Pause', keyLabel('Escape')],
  ],
  Gamepad: () => [
    ['Run and look', 'Left stick, right stick', 'Keep moving and you keep getting faster.'],
    ['Sprint', 'Press the left stick', 'Faster still, and further when you jump.'],
    ['Jump', 'A or Cross', 'Also off walls. Low obstacles are vaulted without asking.'],
    ['Slide', 'B, X or left bumper', 'Just before landing it becomes a roll.'],
    ['Tether', 'Hold a trigger', 'It pulls you to where you look. Let go early to fly further.'],
    ['Show the way', 'Hold Y or Triangle', 'Good lines light up in red.'],
    ['Back to last roof', 'View or Create'],
    ['Pause', 'Menu or Options'],
  ],
  Touch: () => [
    ['Run', 'Left thumb, anywhere', 'All the way up is a sprint.'],
    ['Look', 'Right thumb, anywhere', 'Also while holding the tether.'],
    ['Jump', 'The upper drop', 'Also off walls. Low obstacles are vaulted without asking.'],
    ['Slide', 'The lower drop', 'Just before landing it becomes a roll.'],
    ['Tether', 'Hold the big drop', 'It pulls you to where you look. Let go early to fly further.'],
    ['Show the way', 'Hold the eye', 'Good lines light up in red.'],
  ],
};
const DEVICE_PAGE = { mouse: 'Keyboard and mouse', pad: 'Gamepad', touch: 'Touch' };

export function controlsScreen({ back }) {
  const list = h('dl.keys');
  const line = ([what, how, why]) => h('div', null, h('dt', null, what), h('dd', null, h('b', null, how), why && h('small', null, why)));
  const show = (page) => fill(list, ...CONTROLS[page]().map(line));
  const tabs = choice({ label: 'Device', options: Object.keys(CONTROLS).map((page) => [page, page]), value: DEVICE_PAGE.mouse, onPick: show });
  return {
    content: [h('header', null, h('h2', null, 'Controls'), menu('down', [['Back', back]])), h('div', null, tabs, list)],
    refresh(device) {
      tabs.set(DEVICE_PAGE[device]);
      show(DEVICE_PAGE[device]);
    },
  };
}

export function notesScreen({ settings, back }) {
  const pages = h('div.pages');
  return {
    content: [h('header', null, h('h2', null, 'Wren’s notes'), menu('down', [['Back', back]])), pages],
    refresh() {
      const found = Object.keys(NOTES).filter((id) => settings.progress.notes.includes(id));
      fill(pages, ...found.map((id) => h('p', null, NOTES[id])));
    },
  };
}
