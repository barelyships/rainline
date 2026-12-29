// Window layouts for the facade shader, and the same layouts as plain numbers for everything that has to line up with the windows.
// No three.js in here: world/architecture.js reads it too.
//
// bay: width of one window axis   floor: storey height   rect: [left, top, right, bottom] of the opening within the bay (0..1)
// panes: [columns, rows] of glazing bars   frame: bar width in metres   tone: 0 = dark bronze, 1 = white paint   reveal: how deep the window sits, metres
// skip: share of bays without a window   sill: stone sill and lintel strength 0..1   blinds: how many windows have blinds or curtains   glow: brightness of the rooms
// kind: 0 = homes, 1 = homes with arched heads, 2 = offices (cooler light, whole floors left on by the cleaners)
import { FACADE } from '../world/kit.js';

/** Two more layouts, for ground floors and for low modern flats. They fill the last free slots of the shader's table. */
Object.assign(FACADE, { shop: 14, flat: 15 });

const D = { panes: [1, 1], frame: 0.05, tone: 0.2, reveal: 0.16, skip: 0, sill: 0, blinds: 0.6, glow: 0.7, kind: 0 };
const T = {
  sash: { bay: 2.35, floor: 3.35, rect: [0.305, 0.25, 0.695, 0.79], panes: [1, 2], frame: 0.05, tone: 0.7, reveal: 0.17, sill: 1, blinds: 0.74 },
  pair: { bay: 4.1, floor: 3.4, rect: [0.235, 0.24, 0.765, 0.78], panes: [2, 2], frame: 0.07, tone: 0.5, reveal: 0.18, sill: 0.8, blinds: 0.68 },
  ribbon: {
    bay: 1.55,
    floor: 3.65,
    rect: [0.0, 0.31, 1.0, 0.75],
    frame: 0.04,
    tone: 0.12,
    reveal: 0.12,
    sill: 0.3,
    blinds: 0.55,
    glow: 0.85,
    kind: 2,
  },
  curtain: { bay: 1.5, floor: 3.8, rect: [0.0, 0.0, 1.0, 0.82], frame: 0.035, tone: 0.06, reveal: 0.05, blinds: 0.4, glow: 0.8, kind: 2 },
  punch: { bay: 3.3, floor: 3.2, rect: [0.18, 0.16, 0.82, 0.84], panes: [2, 1], frame: 0.05, tone: 0.1, reveal: 0.28, blinds: 0.6 },
  loft: {
    bay: 4.4,
    floor: 4.5,
    rect: [0.1, 0.15, 0.9, 0.85],
    panes: [8, 7],
    frame: 0.028,
    tone: 0.05,
    reveal: 0.24,
    sill: 0.5,
    blinds: 0.2,
    glow: 0.8,
  },
  slot: { bay: 1.9, floor: 7.4, rect: [0.32, 0.04, 0.68, 0.97], panes: [1, 4], frame: 0.05, tone: 0.1, reveal: 0.32, blinds: 0.3, glow: 0.65 },
  balcony: { bay: 3.9, floor: 3.1, rect: [0.06, 0.09, 0.94, 0.97], panes: [3, 1], frame: 0.05, tone: 0.25, reveal: 0.95, blinds: 0.66 },
  blank: {
    bay: 5.0,
    floor: 3.35,
    rect: [0.43, 0.34, 0.56, 0.68],
    panes: [1, 2],
    frame: 0.05,
    tone: 0.45,
    reveal: 0.14,
    skip: 0.86,
    sill: 0.6,
    blinds: 0.7,
    glow: 0.55,
  },
  shaft: { bay: 3.0, floor: 3.4, rect: [0.42, 0.0, 0.58, 1.0], panes: [1, 3], frame: 0.05, tone: 0.1, reveal: 0.1, skip: 0.6, blinds: 0, glow: 0.4 },
  office: { bay: 1.55, floor: 3.8, rect: [0.12, 0.24, 0.88, 0.8], frame: 0.045, tone: 0.08, reveal: 0.36, blinds: 0.55, glow: 0.85, kind: 2 },
  arch: {
    bay: 3.1,
    floor: 4.6,
    rect: [0.25, 0.17, 0.75, 0.86],
    panes: [2, 4],
    frame: 0.05,
    tone: 0.25,
    reveal: 0.28,
    sill: 1,
    blinds: 0.35,
    glow: 0.75,
    kind: 1,
  },
  block: { bay: 2.4, floor: 3.4, rect: [0.0, 0.0, 1.0, 1.0], panes: [12, 17], frame: 0.02, tone: 0.6, reveal: 0.03, blinds: 1, glow: 1.1 },
  hotel: {
    bay: 3.3,
    floor: 3.1,
    rect: [0.25, 0.22, 0.75, 0.86],
    panes: [2, 1],
    frame: 0.05,
    tone: 0.3,
    reveal: 0.2,
    sill: 0.35,
    blinds: 0.88,
    glow: 0.62,
  },
  shop: { bay: 3.4, floor: 4.4, rect: [0.06, 0.16, 0.94, 0.88], panes: [3, 1], frame: 0.07, tone: 0.1, reveal: 0.35, blinds: 0.12, glow: 1.5 },
  flat: { bay: 2.9, floor: 2.85, rect: [0.15, 0.24, 0.85, 0.76], panes: [3, 1], frame: 0.045, tone: 0.55, reveal: 0.12, sill: 0.25, blinds: 0.8 },
};

/** The first row of windows starts this far below the top of the wall. The shader has the same number. */
const TOP = 1.25;

/** Four vec4 per style, flattened for `uniform vec4 uFac[64]`. */
export function facadeUniform() {
  const out = new Float32Array(16 * 4 * 4);
  for (const [name, id] of Object.entries(FACADE)) {
    const t = { ...D, ...T[name] };
    out.set([t.bay, t.floor, t.reveal, t.skip, ...t.rect, ...t.panes, t.frame, t.tone, t.sill, t.blinds, t.glow, t.kind], id * 16);
  }
  return out;
}

/**
 * Where the shader puts the windows of a wall `len` metres long: n axes, bay metres apart, openings w wide and h high.
 * x(c): centre of axis c, 0 is the middle of the wall. line(r), head(r), sill(r): heights relative to the top of the wall (so negative) of the
 * floor above row r and of the opening's upper and lower edge. rows(h): how many whole rows fit into a wall h metres high.
 */
export function windowGrid(style, len) {
  const {
      bay: width,
      floor,
      rect: [a, t, b, s],
    } = T[style],
    n = Math.max(1, Math.round(len / width)),
    bay = len / n;
  const line = (r) => -TOP - r * floor;
  return {
    n,
    bay,
    floor,
    w: (b - a) * bay,
    h: (s - t) * floor,
    x: (c) => (c + (a + b) / 2) * bay - len / 2,
    line,
    head: (r) => line(r) - t * floor,
    sill: (r) => line(r) - s * floor,
    rows: (h) => Math.floor((h - TOP) / floor),
  };
}
