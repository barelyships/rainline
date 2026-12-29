// Preview of the building presets. --area picks the stage:
//   street   a canyon of all presets                    views: roof mid water down across gap hotel tower east long high theatre site cross
//   row      every preset alone, side by side           views: <preset>-2 -8 -15 -50 -200 -roof -water -side -back (a comma list of names builds only those)
//   seeds-<preset>   six seeds of one preset            views: seeds near
//   styles   the bare window layouts of facades.js      views: <style> <style>-far
import { Kit, PAL, FACADE } from '../../src/world/kit.js';
import * as A from '../../src/world/architecture.js';
import * as P from '../../src/world/props.js';
import { rng } from '../../src/core/rng.js';
import { preview } from './preview.js';

const kit = new Kit('arch'),
  stage = new URLSearchParams(location.search).get('area') || 'street';
kit.district = 'preview';

/** Plain towers all around, so that the sky line, the haze and the reflections are those of a city. */
function backdrop(k, keep) {
  const r = rng(11);
  for (let i = 0; i < 260; i++) {
    const a = r() * 6.283,
      d = 120 + Math.pow(r(), 0.8) * 430,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d,
      w = r.range(15, 32),
      dd = r.range(15, 32),
      top = 26 + Math.pow(r(), 2.2) * 120;
    if (Math.abs(x) < keep[0] && z > keep[1] && z < keep[2]) continue;
    k.box(x, -6, z, w, top + 6, dd, {
      m: 'facade',
      c: r.pick([PAL.none, PAL.warmTint, PAL.sootTint, PAL.sand]),
      a: r.pick([0, 0, 1, 2, 4, 5, 10, 13, 3]),
      e: r.pick([2, 2, 3, 5, 4, 1]),
      b: r.int(35, 80),
      yaw: r.chance(0.25) ? r() * 1.5 : 0,
      col: false,
    });
  }
  k.box(0, -1, 0, 3000, 1, 3000, { m: 'water', c: 0x16262e, col: false });
}

function styles(k) {
  const walls = {
    sash: ['brick', PAL.none],
    pair: ['brickpaint', PAL.cream],
    ribbon: ['stucco', PAL.pale],
    curtain: ['concrete', PAL.slate],
    punch: ['stucco', PAL.bone],
    loft: ['brick', PAL.warmTint],
    slot: ['stone', PAL.none],
    balcony: ['stucco', PAL.sand],
    blank: ['brick', PAL.warmTint],
    shaft: ['concrete', PAL.pale],
    office: ['panel', PAL.pale],
    arch: ['brick', PAL.none],
    block: ['stucco', PAL.pale],
    hotel: ['brick', PAL.sootTint],
  };
  Object.keys(FACADE).forEach((style, i) => {
    const x = (i - 6.5) * 19,
      [wall, color] = walls[style] ?? ['stucco', PAL.pale];
    k.building({ x, z: 0, w: 17, d: 14, top: 48, style, wall, color, lit: 0.3 });
    k.view(style, [x - 5, 40, 24], [x + 0.5, 39.5, 7]);
    k.view(style + '-far', [x - 16, 44, 57], [x + 1, 38, 7]);
  });
}

/** One of each on a line, street fronts to the south, with room to walk around them. */
function row(k, names) {
  const list = names ?? Object.keys(A.PRESETS),
    made = [];
  let x = 0;
  for (const name of list) {
    const { w } = A.PRESETS[name].defaults;
    made.push([name, x + w / 2, w]);
    x += w + 13;
  }
  for (const [name, cx] of made) {
    const X = cx - (x - 13) / 2,
      b = A.PRESETS[name](k, { x: X, z: 0, ...(k.variant ?? {}) }),
      { w, d, top } = b,
      f = d / 2;
    k.view(name + '-15', [X - w * 0.42, top - 2.5, f + 15], [X + w * 0.1, top - 4.5, f]);
    k.view(name + '-50', [X - w * 0.5 - 14, top + 1, f + 46], [X + 1, top - 12, f]);
    k.view(name + '-200', [X - 40, top + 14, f + 196], [X, top - 18, 0]);
    k.view(name + '-roof', [X + w * 0.36, top + 1.68, f - 2], [X - w * 0.3, top + 1.2, -f]);
    k.view(name + '-8', [X - w * 0.1, top - 3, f + 8], [X + w * 0.22, top - 5, f]);
    k.view(name + '-2', [X + w * 0.05, top - 3.2, f + 2.4], [X + w * 0.32, top - 4.4, f]);
    k.view(name + '-water', [X - w * 0.3, 4.5, f + 17], [X + 1, 6.5, f]);
    k.view(name + '-side', [X + w / 2 + 11, top - 3, f + 9], [X + w / 2, top - 8, 0]);
    k.view(name + '-back', [X + w * 0.6, top - 1, -f - 24], [X, top - 8, -f]);
  }
}

/** Six buildings of the same type, to see how different they are. */
function seeds(k, name) {
  const { w } = A.PRESETS[name].defaults,
    step = w + 5;
  for (let i = 0; i < 6; i++) A.PRESETS[name](k, { x: (i - 2.5) * step, z: 0, seed: i + 1 });
  const { d, top } = A.PRESETS[name].defaults;
  k.view('seeds', [-step * 1.2, top + 4, d / 2 + step * 2.6], [step * 0.1, top - 13, 0]);
  k.view('near', [-step * 2.4, top - 2, d / 2 + 20], [0, top - 7, d / 2]);
}

/**
 * A flooded street running north, 15 to 17 m wide, with a cross street half way: every preset in company, roofs lightly furnished, lamps where people
 * would have hung them. Left and right give [preset, frontage, depth, roof height, options].
 */
function street(k) {
  const west = [
    ['tenement', 17, 21, 47, { seed: 3 }],
    ['castIron', 19, 24, 44, { seed: 5 }],
    ['corner', 23, 23, 50, { seed: 2 }],
    null,
    ['hotel', 22, 20, 59, { seed: 4 }],
    ['hkTower', 20, 19, 64, { seed: 1 }],
    ['brownstones', 31, 15, 41, { seed: 6 }],
  ];
  const east = [
    ['warehouse', 27, 24, 43, { seed: 7 }],
    ['infill', 6, 16, 45, { seed: 3 }],
    ['theatre', 25, 38, 37, { seed: 2 }],
    null,
    ['pumpHouse', 28, 19, 41, { seed: 2 }],
    ['flats', 33, 15, 53, { seed: 1 }],
    ['frame', 23, 20, 56, { seed: 3 }],
  ];
  const made = {};
  for (const [side, list] of [
    [-1, west],
    [1, east],
  ]) {
    let z = 84;
    for (const b of list) {
      if (!b) {
        z -= 17;
        continue;
      }
      const [name, w, d, top, o] = b; // fronts face the street: turned a quarter, so frontage runs along z
      made[name] = A.PRESETS[name](k, { x: side * (8 + d / 2), z: z - w / 2, w, d, top, yaw: (-side * Math.PI) / 2, ...o });
      z -= w + (name === 'infill' || name === 'warehouse' ? 0.6 : 1.4);
    }
  }
  made.decoTower = A.decoTower(k, { x: -6, z: -108, w: 32, d: 30, top: 92, clock: true, seed: 1 });
  made.glassTower = A.glassTower(k, { x: 44, z: -104, w: 26, d: 26, top: 104, seed: 2 });
  made.brutalist = A.brutalist(k, { x: -46, z: -104, w: 34, d: 14, top: 68, seed: 2 });
  // the block behind each row, so that the canyon has a second line of roofs
  let z = 80;
  for (const [i, name] of ['warehouse', 'tenement', 'flats', 'castIron', 'tenement', 'hotel', 'warehouse', 'tenement'].entries()) {
    for (const s of [-1, 1])
      A.PRESETS[name](k, {
        x: s * (52 + (i % 3) * 3),
        z: z - 11,
        w: 21,
        d: 19,
        top: 38 + ((i * 7 + (s > 0 ? 3 : 0)) % 5) * 5,
        yaw: (-s * Math.PI) / 2,
        hero: false,
        seed: i * 2 + s,
        sign: null,
        blade: null,
      });
    z -= 23;
  }
  made.tenement.on(() => {
    P.bulkhead(k, -3.5, -5, { yaw: 0.05 });
    P.waterTower(k, 4, -5.5, {});
    P.poleLamp(k, 6.4, 6.5, { yaw: 2.6 });
    P.chimney(k, -7.2, 3, { yaw: 1.57 });
    P.condenser(k, 1, 3);
    P.vent(k, -2, 5, 'cap', 1.2);
  });
  made.warehouse.on(() => {
    P.waterTower(k, 7, -5, { r: 2.2, h: 4 });
    P.bulkhead(k, -8, -3, {});
    P.airHandler(k, -1, -6, {});
    P.poleLamp(k, 11, 8, { yaw: 3 });
    P.skylight(k, -3, 3, { w: 6, d: 2.4 });
    P.crates(k, 5, 7, { n: 3 });
  });
  made.castIron.on(() => {
    P.bulkhead(k, 4, -7, {});
    P.skylight(k, -3, -2, { w: 5 });
    P.poleLamp(k, -8, 8, { yaw: 2 });
  });
  made.corner.on(() => {
    P.waterTower(k, -4, -6, {});
    P.bulkhead(k, 3, -6, { lamp: PAL.sodium });
    P.airHandler(k, -3, 3, { yaw: 1.57 });
  });
  made.theatre.on(() => {
    P.airHandler(k, 5, 4, {});
    P.skylight(k, -5, 4, { w: 5 });
    P.bulkhead(k, -8, -4, {});
  });
  made.hkTower.on(() => {
    P.dish(k, 2, 3, { yaw: 1 });
    P.aerial(k, -5, 2, 4);
    P.bulbs(k, [-8, 3, 5], [8, 3.4, 5], 0.8);
  });
  k.view('roof', [-10.5, 48.7, 71], [3, 44, -40]);
  k.view('mid', [2.5, 26, 74], [-1, 30, -40]);
  k.view('water', [-1.5, 3.2, 46], [1.5, 12, -40]);
  k.view('down', [-6.4, 50.2, 77], [1.5, 4, 42]);
  k.view('across', [-10.8, 45.8, 58], [18, 40, 34]);
  k.view('gap', [11, 42.8, 2], [-22, 48, 14]);
  k.view('hotel', [11, 42.8, -14], [-14, 52, -6]);
  k.view('tower', [10.5, 42.8, -8], [-16, 52, -30]);
  k.view('east', [-10.5, 48.7, 68], [22, 43, 30]);
  k.view('long', [4, 66, 118], [-2, 46, -60]);
  k.view('high', [-62, 92, 96], [6, 40, -30]);
  k.view('theatre', [-7, 12, 18], [16, 17, 8]);
  k.view('site', [10, 54.5, -40], [20, 51, -66]);
  k.view('cross', [-60, 24, 13], [40, 26, 15]);
}

if (stage === 'styles') styles(kit);
else if (stage === 'street') street(kit);
else if (stage.startsWith('seeds-')) seeds(kit, stage.slice(6));
else row(kit, stage === 'row' ? null : stage.split(','));
backdrop(kit, stage === 'styles' ? [170, -30, 90] : stage === 'street' ? [82, -135, 210] : [230, -30, 240]);
const n = kit.inst.reduce(
  (a, i) => {
    a[i.lod]++;
    return a;
  },
  [0, 0, 0],
);
console.log(`instances by level of detail: ${n}   colliders ${kit.colliders.length}   lamps ${kit.lights.length}`);
await preview(kit);
