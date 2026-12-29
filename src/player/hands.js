// First-person arms: puts the sculpted hands, the sleeves and Wren's glove into a scene of their own, drawn over the world.
// What the arms do is decided in hand-motion.js; this file turns it into matrices and uniforms.
import * as THREE from 'three';
import { G, U } from '../render/common.js';
import { sculptHand, pullOn, gloveEnds, GLOVES, BONES } from './hand-mesh.js';
import { sewSleeve, BENDS } from './hand-sleeve.js';
import { forgeGear, LENS } from './hand-gear.js';
import { bendHand, solveArm } from './hand-pose.js';
import { ArmMotion } from './hand-motion.js';
import { raincoat, knitAndSkin, leather, metalwork, glass } from './hand-look.js';
import { clamp, lin, qRot, vadd } from '../core/m.js';

const FOV = 58,
  NEAR = 0.02,
  FAR = 4;
/** Squeezes the arms into the nearest few percent of the depth range: they never disappear into walls, and nothing has to be cleared. */
const IN_FRONT = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.04, -0.96, 0, 0, 0, 1);

export class Hands {
  constructor(player, bus, settings) {
    this.follow(player, bus, settings);
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.cam = new THREE.PerspectiveCamera(FOV, 16 / 9, NEAR, FAR);
    this.muzzle = [0, 0, 0];
    const shared = (this.shared = {
      uViewToWorld: U(new THREE.Matrix4()),
      uLamp: U(new THREE.Vector4(0, 0, -0.4, 0)),
      uLampOut: U(new THREE.Vector3(0, 1, 0)),
      uLampCol: U(new THREE.Vector3(...lin(0xffa24d))),
    });
    const bare = sculptHand(),
      sleeve = geometry(sewSleeve(), { positionB: 3, normalB: 3, cloth: 4, crease: 2 }),
      gear = forgeGear(),
      SKINNED = { skinIndex: 4, skinWeight: 4 };
    this.left = new Arm(-1, shared, sleeve);
    this.right = new Arm(1, shared, sleeve);
    this.left.wear(geometry(pullOn(bare, GLOVES.knit), { ...SKINNED, place: 4, cloth: 4 }), (b) => knitAndSkin(shared, b, gloveEnds(GLOVES.knit)));
    this.right.wear(geometry(pullOn(bare, GLOVES.leather), { ...SKINNED, place: 4, cloth: 4 }), (b) => leather(shared, b));
    this.right.wear(geometry(gear.metal, { ...SKINNED, color: 3, finish: 4 }), (b) => metalwork(shared, b));
    this.glow = { uCharge: U(new THREE.Vector4(1, 1, 0, 0)), uLens: U(new THREE.Matrix3()), uWarmth: U(new THREE.Vector3(...lin(0xff9a3c))) };
    this.right.wear(geometry(gear.glass, { ...SKINNED, finish: 4 }), (b) => glass(shared, b, this.glow, LENS));
    this.scene.add(this.left.group, this.right.group);
  }

  /** Whose arms these are. */
  follow(player, bus, settings) {
    this.motion = new ArmMotion(player, bus, settings);
  }

  /** Once per frame, after rig.update(). */
  update(dt, rig, weather) {
    const m = this.motion;
    m.update(dt, rig, weather);
    this.frame(G.uRes.value.x / G.uRes.value.y);
    this.shared.uViewToWorld.value.compose(V.set(...rig.pos), Q.set(...rig.quat), ONE);
    for (const a of m.arms) {
      const o = a.out;
      (a.side < 0 ? this.left : this.right).place(o.p, o.q, o.f, o.shoulder, o.pole, [m.gust, m.gustAt + a.side]);
    }
    // the beam is drawn by the world camera, which has a wider lens: start it where that camera sees the glass
    const [x, y, z] = this.light(m.glow, m.lamps);
    this.muzzle = vadd(rig.pos, qRot(rig.quat, [x / m.zoom, y / m.zoom, z]));
  }

  /** Fits the camera to the screen. */
  frame(aspect) {
    this.cam.aspect = aspect;
    this.cam.updateProjectionMatrix();
    this.cam.projectionMatrix.premultiply(IN_FRONT);
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
  }

  /** Moves everything that hangs on the lens: its axes for the glass, and the light it throws on the arms. */
  light(level, lamps) {
    const { p, q } = this.right,
      at = vadd(p, qRot(q, LENS.p)),
      axes = [LENS.right, LENS.out, LENS.back].map((v) => qRot(q, v));
    this.glow.uLens.value.set(axes[0][0], axes[1][0], axes[2][0], axes[0][1], axes[1][1], axes[2][1], axes[0][2], axes[1][2], axes[2][2]);
    this.glow.uCharge.value.set(level, ...lamps);
    this.shared.uLamp.value.set(
      ...vadd(
        at,
        axes[1].map((v) => v * 0.006),
      ),
      level * 0.0026,
    );
    this.shared.uLampOut.value.set(...axes[1]);
    return at;
  }
}

/** One arm. Everything is computed for a right arm; the left one is its mirror image. */
class Arm {
  constructor(side, shared, sleeve) {
    this.side = side;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    this.group.matrixWorld.makeScale(side, 1, 1);
    this.bones = new Float32Array(BONES * 16);
    this.bend = {};
    this.p = [0, 0, 0];
    this.q = [0, 0, 0, 1];
    this.cloth = { uArm: U(new THREE.Vector4()), uGust: U(new THREE.Vector4()) };
    this.shared = shared;
    this.hand = [];
    this.sleeve = this._add(sleeve, raincoat(shared, this.cloth));
  }
  _add(geo, material) {
    const m = new THREE.Mesh(geo, material);
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.matrixWorldAutoUpdate = false;
    this.group.add(m);
    return m;
  }
  /** Adds something that moves with the hand. */
  wear(geo, make) {
    this.hand.push(this._add(geo, make(this.bones)));
  }

  /** Puts the wrist at p with the palm turned by q, both for a right arm in view space. fingers: see hand-pose.js. gust: [strength, phase] of the wind in the sleeve. */
  place(p, q, fingers, shoulder, pole, gust = [0, 0]) {
    this.p = p;
    this.q = q;
    const b = solveArm(p, q, shoulder, pole, this.bend);
    bendHand(fingers, b.wrist, this.bones);
    for (const m of this.hand) this._pose(m, p, q);
    this._pose(this.sleeve, p, b.q);
    this.cloth.uArm.value.set(b.bend, b.twist * 0.85, clamp((b.bend - BENDS[0]) / (BENDS[1] - BENDS[0]), -0.15, 1.15), 0);
    this.cloth.uGust.value.set(gust[0], gust[1], 0, 0);
  }
  _pose(mesh, p, q) {
    mesh.matrixWorld.compose(V.set(...p), Q.set(...q), ONE).premultiply(this.group.matrixWorld);
  }
}
const V = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  ONE = new THREE.Vector3(1, 1, 1);

function geometry(mesh, extra) {
  const g = new THREE.BufferGeometry(),
    typed = (a, T) => (ArrayBuffer.isView(a) ? a : new T(a));
  for (const [name, size] of Object.entries({ position: 3, normal: 3, ...extra }))
    g.setAttribute(name, new THREE.BufferAttribute(typed(mesh[name], name === 'skinIndex' ? Uint8Array : Float32Array), size));
  g.setIndex(new THREE.BufferAttribute(typed(mesh.index, Uint16Array), 1));
  return g;
}
