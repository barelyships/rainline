// Somebody who surfs: looks a little way down the gutter, swings from one wall to the other and leans into whichever glass is there.
// For the tests, for tools/surf.mjs and for the trailer. swing: how far up the walls the ride goes, 0 = stay near the middle. pts: the path of the gutter.
import { clamp, wrapPi } from '../src/core/m.js';

export class SurfBot {
  constructor(player, pts, { swing = 0.45, beat = 1.7, ahead = 11, turn = 8 } = {}) {
    Object.assign(this, { p: player, pts, swing, beat, ahead, turn, t: 0, i: 0, vy: 0, done: false });
    this.q = { mx: 0, mz: 1, jump: false, sprint: false, slide: false, tether: false, jumpHit: false, slideHit: false, tetherHit: false };
  }
  step(dt) {
    const { p, pts, q } = this;
    this.t += dt;
    const d2 = (i) => (pts[i][0] - p.pos.x) ** 2 + (pts[i][2] - p.pos.z) ** 2 + 0.3 * (pts[i][1] - p.pos.y) ** 2;
    while (this.i + 1 < pts.length && d2(this.i + 1) <= d2(this.i)) this.i++;
    if (this.i >= pts.length - 2) this.done = true;
    // the point to look at: `ahead` metres further down the gutter
    let j = this.i,
      left = this.ahead;
    while (j + 1 < pts.length && left > 0) {
      left -= Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][2] - pts[j][2]);
      j++;
    }
    const a = pts[Math.max(0, this.i - 1)],
      b = pts[Math.min(pts.length - 1, this.i + 1)],
      dx = b[0] - a[0],
      dz = b[2] - a[2],
      l = Math.hypot(dx, dz) || 1,
      right = ((p.pos.x - pts[this.i][0]) * -dz + (p.pos.z - pts[this.i][2]) * dx) / l; // metres to the right of the channel
    const wave = Math.sin((this.t / this.beat) * Math.PI) * this.swing,
      want = Math.atan2(-(pts[j][0] - p.pos.x), -(pts[j][2] - p.pos.z)) - (this.done ? 0 : wave),
      w = this.turn;
    this.vy += (w * w * wrapPi(want - p.yaw) - 2 * w * this.vy) * dt;
    p.yaw += clamp(this.vy, -9, 9) * dt;
    p.pitch += (-0.12 - p.pitch) * Math.min(1, 3 * dt);
    const side = p.surfing || Math.sign(wave || right);
    q.mz = 1;
    q.mx = this.done ? 0 : side * (Math.abs(right) > 0.6 ? 1 : 0.4);
    q.jumpHit = false;
    q.jump = false;
    if (p.state === 'slide' && Math.abs(wave) > 0.3 && !this.done) q.mx = Math.sign(wave); // out of the channel, onto the glass
    return q;
  }
}
