// Bends the arm: finger shapes, the bone matrices they lead to, and the elbow that follows a hand. Pure JS, right arm only.

import { DEG, TAU, clamp, qMul, qRot, qConj, qAxis, qFromTo, vadd, vsub, vmul, vlen, vnorm, vdot, vcross } from '../core/m.js';
import { chains, BONES, BONE } from './hand-mesh.js';
import { FOREARM, UPPER_ARM } from './hand-sleeve.js';

/**
 * A finger shape is 20 numbers in degrees: for thumb, index, middle, ring, little the bend at the three joints (0 = straight) and the fan
 * angle (positive = away from the middle finger). For the thumb the bends count from its rest pose: first joint towards the palm.
 */
export const SHAPES = {
  rest: [
    [0, 0, 0, 0],
    [14, 20, 10, 0],
    [14, 20, 10, 0],
    [14, 20, 10, 0],
    [14, 20, 10, 0],
  ],
  easy: [
    [4, 6, 14, -4],
    [22, 30, 16, -4],
    [30, 36, 20, -1],
    [36, 40, 22, -3],
    [40, 40, 24, -8],
  ],
  fist: [
    [12, 26, 38, -12],
    [66, 88, 44, -5],
    [74, 92, 48, -1],
    [78, 92, 48, -4],
    [80, 86, 46, -9],
  ],
  flat: [
    [-6, -6, -4, 8],
    [0, 6, 4, 1],
    [-2, 5, 4, 0],
    [0, 6, 4, 1],
    [2, 8, 5, 2],
  ],
  spread: [
    [-12, -8, -8, 16],
    [-6, 12, 8, 8],
    [-8, 10, 7, 0],
    [-4, 12, 8, 7],
    [0, 16, 10, 12],
  ],
  claw: [
    [4, 10, 22, 14],
    [4, 40, 26, 8],
    [2, 42, 28, 0],
    [6, 44, 28, 6],
    [10, 46, 28, 12],
  ],
  throw: [
    [-16, -10, -12, 20],
    [-14, 14, 8, 10],
    [-10, 9, 6, 0],
    [-8, 14, 8, 8],
    [-6, 20, 12, 15],
  ],
  trail: [
    [-2, 4, 6, 10],
    [6, 24, 16, 6],
    [2, 20, 14, 0],
    [6, 24, 16, 4],
    [12, 30, 18, 9],
  ],
  hook: [
    [-4, 0, 4, 12],
    [30, 26, 14, 3],
    [30, 26, 14, 0],
    [32, 26, 14, 2],
    [34, 26, 14, 6],
  ],
  grip: [
    [14, 20, 30, -2],
    [46, 82, 40, 0],
    [48, 84, 42, 0],
    [50, 84, 42, 0],
    [54, 80, 40, -3],
  ],
};
export const shape = (name) => Float64Array.from(SHAPES[name].flat());

const REST_BEND = [14, 20, 10],
  FAN = [1, 1, 0.15, -1, -1];
/** Rest rotation of every joint relative to the one before it, and the way back from the rest pose, worked out once. */
const REL = chains.map(({ joints }) => joints.map((j, i) => (i ? qMul(qConj(joints[i - 1].q), j.q) : j.q)));
const OFFSET = chains.map(({ joints }) => joints.map((j, i) => (i ? [0, 0, -joints[i - 1].len] : j.p)));
const INVERSE = chains.map(({ joints }) => joints.map((j) => qConj(j.q)));

/** Writes a rotation and translation as a column-major 4x4 matrix. */
export function compose(out, o, q, p) {
  const [x, y, z, w] = q,
    x2 = x + x,
    y2 = y + y,
    z2 = z + z,
    xx = x * x2,
    xy = x * y2,
    xz = x * z2,
    yy = y * y2,
    yz = y * z2,
    zz = z * z2,
    wx = w * x2,
    wy = w * y2,
    wz = w * z2;
  out[o] = 1 - yy - zz;
  out[o + 1] = xy + wz;
  out[o + 2] = xz - wy;
  out[o + 3] = 0;
  out[o + 4] = xy - wz;
  out[o + 5] = 1 - xx - zz;
  out[o + 6] = yz + wx;
  out[o + 7] = 0;
  out[o + 8] = xz + wy;
  out[o + 9] = yz - wx;
  out[o + 10] = 1 - xx - yy;
  out[o + 11] = 0;
  out[o + 12] = p[0];
  out[o + 13] = p[1];
  out[o + 14] = p[2];
  out[o + 15] = 1;
}

/**
 * Bone matrices for a shape, in the space of the palm. `wrist` is the rotation of the forearm relative to the palm.
 * out: Float32Array(33 * 16), ready for the shader.
 */
export function bendHand(s, wrist, out = new Float32Array(BONES * 16)) {
  const half = halfway(wrist);
  compose(out, BONE.arm * 16, wrist, [0, 0, 0]);
  compose(out, BONE.wrist * 16, half, [0, 0, 0]);
  compose(out, BONE.palm * 16, [0, 0, 0, 1], [0, 0, 0]);
  for (let f = 0; f < 5; f++) {
    let q = null,
      p = null;
    for (let i = 0; i < 3; i++) {
      const { p: rest } = chains[f].joints[i],
        base = i ? qMul(q, REL[f][i]) : REL[f][0];
      p = i ? vadd(p, qRot(q, OFFSET[f][i])) : rest;
      const bend = (s[f * 4 + i] - (f ? REST_BEND[i] : 0)) * DEG,
        fan = i ? 0 : s[f * 4 + 3] * FAN[f] * DEG,
        at = (BONE.thumb + f * 6 + i * 2) * 16;
      const turn = (k) => (fan ? qMul(qAxis(0, 1, 0, fan * k), qAxis(1, 0, 0, -bend * k)) : qAxis(1, 0, 0, -bend * k));
      const mid = qMul(base, turn(0.5)),
        push = Math.max(0, Math.sin(bend * 0.5)) * chains[f].r[i * 2] * 0.16; // bent knuckles stand out
      place(out, at, mid, vadd(p, qRot(mid, [0, push, 0])), INVERSE[f][i], rest);
      q = qMul(base, turn(1));
      place(out, at + 16, q, p, INVERSE[f][i], rest);
    }
  }
  return out;
}
const halfway = (q) => {
  const w = q[3] < 0 ? -1 : 1,
    l = Math.hypot(q[0], q[1], q[2], q[3] * w + 1);
  return [(q[0] * w) / l, (q[1] * w) / l, (q[2] * w) / l, (q[3] * w + 1) / l];
};
/** Matrix that takes a vertex near a joint from the rest pose to its new place. */
function place(out, o, q, p, inverse, rest) {
  const r = qMul(q, inverse);
  compose(out, o, r, vsub(p, qRot(r, rest)));
}

// ---- the arm --------------------------------------------------------------------------------------------------------

/**
 * Shoulder, elbow, wrist. Given where the hand is (p, q: wrist position and palm rotation) works out the elbow, how far it bends and how the
 * sleeve turns. `pole` is where the elbow would like to point. A hand that is too far away pulls the shoulder along, as in real life.
 * Writes into `out`: q (arm space of hand-sleeve.js), bend, twist, wrist (forearm relative to the palm).
 */
export function solveArm(p, q, shoulder, pole, out) {
  let d = vsub(p, shoulder),
    far = vlen(d) || 1e-4;
  const most = UPPER_ARM + FOREARM - 0.004,
    u = vmul(d, 1 / far);
  if (far > most) {
    shoulder = vsub(p, vmul(u, most));
    far = most;
  }
  far = Math.max(far, 0.14);
  const a = (UPPER_ARM * UPPER_ARM - FOREARM * FOREARM + far * far) / (2 * far),
    h = Math.sqrt(Math.max(1e-6, UPPER_ARM * UPPER_ARM - a * a));
  const side = vnorm(vsub(pole, vmul(u, vdot(pole, u)))),
    from = vsub(p, vmul(u, far)),
    elbow = [0, 1, 2].map((i) => from[i] + u[i] * a + side[i] * h);
  const z = vnorm(vsub(elbow, p)),
    up = vsub(from, elbow),
    y = vnorm(vsub(up, vmul(z, vdot(up, z)))),
    x = vcross(y, z);
  out.elbow = elbow;
  out.q = basis(x, y, z);
  out.bend = Math.acos(clamp(vdot(up, z) / UPPER_ARM, -1, 1));
  const zp = qRot(qConj(q), z);
  out.wrist = qFromTo([0, 0, 1], zp);
  const back = qRot(q, qRot(out.wrist, [0, 1, 0])),
    turn = Math.atan2(vdot(back, x), vdot(back, y)),
    last = out.twist ?? 0; // carried over the wrist without turning
  out.twist = turn + Math.round((last - turn) / TAU) * TAU;
  return out;
}

/** Rotation whose axes are the given unit vectors. */
export function basis(x, y, z) {
  const t = x[0] + y[1] + z[2];
  let s;
  if (t > 0) {
    s = 0.5 / Math.sqrt(t + 1);
    return [(y[2] - z[1]) * s, (z[0] - x[2]) * s, (x[1] - y[0]) * s, 0.25 / s];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
    return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
    return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  }
  s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s];
}
/** Palm rotation from two directions: where the fingers point and where the back of the hand faces. */
export function aim(fingers, back) {
  const z = vnorm(vmul(fingers, -1)),
    x = vnorm(vcross(back, z));
  return basis(x, vcross(z, x), z);
}
