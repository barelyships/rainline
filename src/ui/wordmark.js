// The RAINLINE wordmark and the line it stands in, drawn on a small 2D canvas.
//
// The letters are drawn for this logo, not set in a font. The bowl of the R and the middle arm of the E rest exactly on the
// rainline, and the A has no crossbar, because the line is its crossbar. Above the line the letters are solid. Below it the same
// outlines are bent by a cheap model of rippled water and laid over each other a few times, which softens them with depth the way
// a wet street does. Raindrops fall on the line now and then, and the wave they make travels through the letters.

import { TAU, clamp, lerp, smoothstep } from '../core/m.js';

const CAP = 700; // height of a capital in drawing units
const LINE = 290 / CAP; // how high up the letters the rainline runs
const ACCENT = '#f0432a';

/** Points along an arc, for the bowl of the R. Angles in radians, y up. */
const arc = (cx, cy, r, from, to, n = 14) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = lerp(from, to, i / n);
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

/** Outlines as lists of contours, y up from the baseline. Counters run the other way round. */
const GLYPHS = {
  R: {
    w: 766,
    c: [
      [[0, 0], [0, 700], ...arc(540, 495, 205, TAU / 4, -1.216), [766, 0], [605, 0], [457, 290], [144, 290], [144, 0]],
      [[144, 410], ...arc(540, 495, 85, -TAU / 4, TAU / 4), [144, 580]],
    ],
  },
  A: {
    w: 850,
    c: [
      [
        [0, 0],
        [345, 700],
        [505, 700],
        [850, 0],
        [692, 0],
        [425, 542],
        [158, 0],
      ],
    ],
  },
  I: {
    w: 144,
    c: [
      [
        [0, 0],
        [0, 700],
        [144, 700],
        [144, 0],
      ],
    ],
  },
  N: {
    w: 762,
    c: [
      [
        [0, 0],
        [0, 700],
        [138, 700],
        [624, 200],
        [624, 700],
        [762, 700],
        [762, 0],
        [624, 0],
        [138, 500],
        [138, 0],
      ],
    ],
  },
  L: {
    w: 580,
    c: [
      [
        [0, 0],
        [0, 700],
        [144, 700],
        [144, 124],
        [580, 124],
        [580, 0],
      ],
    ],
  },
  E: {
    w: 700,
    c: [
      [
        [0, 0],
        [0, 700],
        [692, 700],
        [692, 580],
        [144, 580],
        [144, 410],
        [632, 410],
        [632, 290],
        [144, 290],
        [144, 120],
        [700, 120],
        [700, 0],
      ],
    ],
  },
};
/** The word, with the space that follows each letter. */
const WORD = [
  ['R', 77],
  ['A', 125],
  ['I', 198],
  ['N', 198],
  ['L', 130],
  ['I', 198],
  ['N', 198],
  ['E', 0],
];
const WORD_W = WORD.reduce((w, [ch, gap]) => w + GLYPHS[ch].w + gap, 0) / CAP;

/** Every contour of the word in units of cap height. */
const contours = (() => {
  const out = [];
  let x = 0;
  for (const [ch, gap] of WORD) {
    for (const c of GLYPHS[ch].c) out.push(c.map(([px, py]) => [(x + px) / CAP, py / CAP]));
    x += GLYPHS[ch].w + gap;
  }
  return out;
})();

/** The same contours cut into short steps, so that they can bend. Flat [x, y, x, y, ...] arrays. */
const bendable = contours.map((c) => {
  const out = [];
  c.forEach(([x1, y1], i) => {
    const [x0, y0] = c[(i || c.length) - 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.028));
    for (let k = 1; k <= n; k++) out.push(lerp(x0, x1, k / n), lerp(y0, y1, k / n));
  });
  return new Float32Array(out);
});

/**
 * The wet half is painted in layers, far to near. stretch: reflections on a wet street are longer than what they reflect.
 * near, far: opacity at the line and at the feet of the letters.
 */
const LAYERS = [
  { stretch: 2.75, near: 0.17, far: 0, phase: 2.4 },
  { stretch: 2.2, near: 0.17, far: 0, phase: 3.4 },
  { stretch: 1.7, near: 0.5, far: 0.17, phase: 0 },
  { stretch: 1.7, near: 0.5, far: 0.17, phase: 0.9 },
  { stretch: 1.7, near: 0.42, far: 0.13, phase: 1.9 },
];

/** The logo as a still, for signatures. The wet half is only dimmed. x: left edge, y: the rainline, cap: height of the letters. */
export function stamp(g, x, y, cap) {
  const left = -cap * 0.7,
    width = (WORD_W + 1.4) * cap;
  g.save();
  g.translate(x, y);
  for (const [top, height, alpha] of [
    [-cap * 1.5, cap * 1.5, 1],
    [0, cap, 0.5],
  ]) {
    g.save();
    g.beginPath();
    g.rect(left, top, width, height);
    g.clip();
    g.translate(0, LINE * cap);
    g.globalAlpha = alpha;
    g.shadowColor = 'rgb(8 13 17 / 0.6)';
    g.shadowBlur = cap * 0.4;
    g.fillStyle = '#fff';
    tracePath(g, cap);
    g.fill();
    g.restore();
  }
  g.fillStyle = ACCENT;
  g.fillRect(left, -cap * 0.035, width, cap * 0.07);
  g.restore();
}

function tracePath(g, cap) {
  g.beginPath();
  for (const c of contours) {
    c.forEach(([x, y], i) => (i ? g.lineTo(x * cap, -y * cap) : g.moveTo(x * cap, -y * cap)));
    g.closePath();
  }
}

const CELLS = 320; // resolution of the wave on the line
const RIPPLE_LIFE = 3; // seconds

export class Wordmark {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'wordmark';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'RAINLINE');
    this.g = this.canvas.getContext('2d');
    this.rise = 0; // 0 under water, 1 standing in the line (the logo), 2 dry, on top of the line
    this.reach = 1; // how much of the line is drawn, 0..1 from the left; this is the loading bar
    this.calm = false; // slower water and no drops, for visitors who prefer less motion
    this.time = 0;
    this._move = { from: 0, to: 0, t: 1, dur: 1 }; // of `rise`
    this._h = new Float32Array(CELLS); // height of the wave along the line, in cap heights, positive is down
    this._ripples = []; // {x, t, force} of recent impacts
    this._drop = { x: 0, y: 0, falling: false, wait: 1.2 };
  }

  /** width: of the screen, x: left edge of the word, word: its width. All in CSS pixels. */
  layout(width, x, word) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = width;
    this.x = x;
    this.cap = word / WORD_W;
    this.above = Math.ceil(this.cap * 1.12) + 4; // room above the line for the dry word
    this.below = Math.ceil(this.cap * (LINE * LAYERS[0].stretch + 0.24)); // and below it for the longest reflection
    this.step = width / this.cap / (CELLS - 1); // distance between two cells of the wave, in cap heights
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round((this.above + this.below) * dpr);
    this.canvas.style.width = width + 'px';
    this.canvas.style.height = this.above + this.below + 'px';
    this.canvas.style.top = -this.above + 'px';
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.g.translate(0, this.above); // y = 0 is the rainline from here on
    this.dry = this._dryWord(dpr);
    this.paints = LAYERS.map((l) => this._depthFade(l));
  }

  /** Moves the letters to another height, see `rise`. */
  riseTo(to, dur = 1.5) {
    this._move = { from: this.rise, to, t: 0, dur };
  }

  draw(dt) {
    this.time += dt * (this.calm ? 0.3 : 1);
    this._animateRise(dt);
    this._rain(dt);
    this._ripple(dt);
    const g = this.g;
    g.clearRect(0, -this.above, this.width, this.above + this.below);
    if (this.rise > 0.001) {
      this._drawDry(g);
      this._drawWet(g);
    }
    this._drawDrop(g);
    this._drawLine(g);
  }

  // ---- geometry -------------------------------------------------------------------------------------------------

  /** The solid letters with a soft halo that keeps them readable on white walls. Drawn once, because blurring every frame is not cheap. */
  _dryWord(dpr) {
    const k = this.cap,
      halo = k * 0.35,
      canvas = document.createElement('canvas'),
      g = canvas.getContext('2d');
    canvas.width = Math.ceil((WORD_W * k + halo * 2) * dpr);
    canvas.height = Math.ceil((k + halo * 2) * dpr);
    g.setTransform(dpr, 0, 0, dpr, halo * dpr, (halo + k) * dpr);
    tracePath(g, k);
    g.fillStyle = '#fff';
    g.shadowColor = 'rgb(8 13 17 / 0.5)';
    g.shadowBlur = halo * dpr;
    g.fill();
    return { canvas, x: this.x - halo, y: -k - halo, w: canvas.width / dpr, h: canvas.height / dpr };
  }

  _depthFade({ stretch, near, far }) {
    const f = this.g.createLinearGradient(0, 0, 0, LINE * stretch * this.cap * 1.1);
    f.addColorStop(0, `rgb(255 255 255 / ${near})`);
    f.addColorStop(0.45, `rgb(255 255 255 / ${lerp(near, far, 0.5)})`);
    f.addColorStop(1, `rgb(255 255 255 / ${far})`);
    return f;
  }

  /** How far the baseline sits below the line, in cap heights. */
  get sink() {
    return this.rise <= 1 ? lerp(1.2, LINE, this.rise) : lerp(LINE, 0, this.rise - 1);
  }

  // ---- motion ---------------------------------------------------------------------------------------------------

  _animateRise(dt) {
    const r = this._move;
    if (r.t >= 1) return;
    r.t = Math.min(1, r.t + dt / r.dur);
    this.rise = lerp(r.from, r.to, 1 - Math.pow(1 - r.t, 3.2));
  }

  /** A single drop falls every few seconds. More would be weather, and the weather is behind the letters. */
  _rain(dt) {
    const d = this._drop;
    if (this.calm) return;
    if (!d.falling) {
      if ((d.wait -= dt) > 0) return;
      d.falling = true;
      d.y = -this.above;
      d.x = Math.random() * this.width * this.reach;
      return;
    }
    d.y += dt * 1100;
    if (d.y < 0) return;
    d.falling = false;
    d.wait = 1.4 + Math.random() * 2.6;
    this.touch(d.x);
  }

  /** Something touches the line at x, in pixels. */
  touch(x, force = 1) {
    if (this._ripples.length > 5) this._ripples.shift();
    this._ripples.push({ x: x / this.cap, t: 0, force });
  }

  /** Adds up the ripples: a dip that bounces back once or twice, and a few crests that run outwards and flatten. */
  _ripple(dt) {
    const h = this._h,
      { step } = this;
    h.fill(0);
    for (const r of this._ripples) {
      r.t += dt;
      const { x, t, force } = r,
        front = t * 3.4,
        spread = 0.22 + t * 0.75;
      const dip = 0.17 * force * Math.exp(-t * 6.5) * Math.cos(t * 15),
        crest = 0.062 * force * Math.exp(-t * 1.7) * Math.min(1, t * 9);
      for (let i = 0; i < CELLS; i++) {
        const d = Math.abs(i * step - x),
          e = (d - front) / spread;
        if (d < 0.8) h[i] += dip * Math.exp(-d * d * 32);
        if (e * e < 6) h[i] += crest * Math.sin((d - front) * (11 - t * 2.2)) * Math.exp(-e * e);
      }
    }
    while (this._ripples[0]?.t > RIPPLE_LIFE) this._ripples.shift();
  }

  // ---- drawing --------------------------------------------------------------------------------------------------

  _drawDry(g) {
    g.save();
    g.beginPath();
    g.rect(0, -this.above, this.width, this.above);
    g.clip();
    const { canvas, x, y, w, h } = this.dry;
    g.drawImage(canvas, x, y + this.sink * this.cap, w, h);
    g.restore();
  }

  _drawWet(g) {
    const visible = smoothstep(0.1, 0.9, this.rise);
    if (this.rise >= 2 || visible <= 0) return;
    g.save();
    g.beginPath();
    g.rect(0, 0, this.width * this.reach, this.below);
    g.clip();
    g.globalAlpha = visible;
    LAYERS.forEach((layer, i) => {
      g.beginPath();
      for (const c of bendable) this._bend(g, c, layer);
      g.fillStyle = this.paints[i];
      g.fill();
    });
    g.restore();
  }

  /** Adds one outline to the current path as the water shows it. Everything above the line collapses onto it. */
  _bend(g, c, { stretch, phase }) {
    const k = this.cap,
      sink = this.sink,
      t = this.time + phase * 0.25;
    let dry = false; // the previous point was above the line
    for (let i = 0; i < c.length; i += 2) {
      const x = c[i],
        d = (sink - c[i + 1]) * stretch;
      if (d <= 0) {
        const nextDry = c[(i + 3) % c.length] >= sink;
        if (!dry || !nextDry) {
          if (i) g.lineTo(this.x + x * k, 0);
          else g.moveTo(this.x + x * k, 0);
        }
        dry = true;
        continue;
      }
      dry = false;
      // Waves are short near the line, where the eye looks along the surface, and long near the viewer.
      const amp = (0.01 + 0.088 * d) * Math.min(1, d * 4),
        u = 2.6 * Math.log(1 + d * 6);
      const cell = clamp(Math.round((this.x / k + x) / this.step), 1, CELLS - 2);
      const slope = ((this._h[cell + 1] - this._h[cell - 1]) / this.step) * Math.exp(-d * 1.5);
      const bx =
        amp *
          (0.7 * Math.sin(u * 3 - t * 1.5 + x * 0.3 + phase) +
            0.24 * Math.sin(u * 6.1 + t * 1.1 + x * 0.7 + phase * 2.1) +
            0.42 * Math.sin(u * 1.3 - t * 0.6 + x * 0.15 + phase * 0.7)) +
        slope * 0.11;
      const by =
        amp * 0.5 * (0.6 * Math.sin(u * 2.2 - t * 1.2 + x * 1.7 + phase) + 0.4 * Math.sin(x * 4.1 + t * 0.8 + u * 1.2 + phase * 1.3)) +
        this._h[cell] * Math.exp(-d * 2);
      const px = this.x + (x + bx) * k,
        py = Math.max(0, (d + by) * k);
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.closePath();
  }

  _drawDrop(g) {
    if (!this._drop.falling) return;
    g.fillStyle = 'rgb(255 255 255 / 0.55)';
    g.fillRect(this._drop.x - 0.6, this._drop.y - 26, 1.2, 26);
  }

  _drawLine(g) {
    const end = this.width * clamp(this.reach),
      step = this.step * this.cap;
    if (this.reach < 1) {
      g.fillStyle = 'rgb(255 255 255 / 0.16)';
      g.fillRect(end, -0.5, this.width - end, 1);
    }
    g.beginPath();
    g.moveTo(0, this._h[0] * this.cap);
    for (let i = 1; i < CELLS && i * step <= end; i++) g.lineTo(i * step, this._h[i] * this.cap);
    g.lineTo(end, 0);
    g.strokeStyle = ACCENT;
    g.lineWidth = this.width > 700 ? 2 : 1.6;
    g.stroke();
  }
}
