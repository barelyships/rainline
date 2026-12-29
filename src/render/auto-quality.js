// Picks a quality level nobody has to think about, then keeps the frame rate up by adjusting resolution, and only then by dropping effects.
const LEVELS = ['low', 'medium', 'high', 'ultra'];
const TARGET = 1000 / 58,
  SLOW = 1000 / 47; // ms per frame

/** A first guess from the name of the graphics chip; measuring does the rest. */
export function guessQuality(gl) {
  const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;
  if (phone) return 'low';
  const ext = gl.getExtension('WEBGL_debug_renderer_info'),
    name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  if (/SwiftShader|llvmpipe|Basic Render|Software/i.test(name)) return 'low';
  if (/Apple M\d|RTX|RX [5-9]\d{3}|Radeon Pro|GTX 1[06-9]|Arc/i.test(name)) return 'high';
  return 'medium';
}

export class AutoQuality {
  constructor(renderer) {
    this.r = renderer;
    this.on = true;
    this.reset();
  }
  reset() {
    this.sum = 0;
    this.n = 0;
    this.bad = 0;
    this.good = 0;
    this.wait = 2;
  }

  /** Call once per rendered frame with the real time since the last one. Works in windows of about a second. */
  frame(dt) {
    if (!this.on || dt > 0.25) return; // a long gap is a hidden tab or a breakpoint, not a slow computer
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    this.sum += dt * 1000;
    this.n++;
    if (this.sum < 900) return;
    const ms = this.sum / this.n,
      r = this.r;
    this.sum = this.n = 0;
    if (ms > SLOW) {
      this.good = 0;
      this.bad++;
      if (r.scale > 0.6) this._scale(Math.max(0.6, r.scale * Math.max(0.8, TARGET / ms)));
      else if (this.bad > 2) this._level(-1);
    } else if (ms < TARGET * 1.04) {
      this.bad = 0;
      if (++this.good > 5 && r.scale < 1) {
        this._scale(Math.min(1, r.scale + 0.1));
        this.good = 0;
      }
    } else this.bad = this.good = 0;
  }
  _scale(s) {
    if (Math.abs(s - this.r.scale) < 0.03) return;
    this.r.scale = s;
    this.r.resize(this.r.w, this.r.h, this.r.dpr);
    this.wait = 0.6;
  }
  _level(d) {
    const i = LEVELS.indexOf(this.r.qualityName) + d;
    if (i < 0 || i >= LEVELS.length) return;
    this.r.scale = 0.85;
    this.r.setQuality(LEVELS[i]);
    this.bad = this.good = 0;
    this.wait = 2.5;
  }
}
