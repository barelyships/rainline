// Look-dev page for the first-person arms and the camera, driven by tools/shot.mjs:
//   node tools/shot.mjs --entry tools/lookdev/hands-main.js --list sheets.json --size 1600x900
// Every entry of the list is one contact sheet: { grid: [columns, rows], ... }.
//   the lab (fast, no city)   { panels: [{ right: pose, left: pose, from: [x,y,z], look: [x,y,z], fov, light: 'warm'|'lamp'|'cool'|'dark', glow, label }, ...] }
//   the real thing            { move: 'vault', times: [1.5, 1.6, ...] or from, to and a grid, weather, lit }   the real player runs a scripted course in the test block
import * as THREE from 'three';
import { G } from '../../src/render/common.js';
import { noiseTexture } from '../../src/render/textures.js';
import { Lighting, volumeTexture } from '../../src/render/lighting.js';
import { VOL } from '../../src/world/light-layout.js';
import { Renderer } from '../../src/render/renderer.js';
import { Sky } from '../../src/render/sky.js';
import { Post } from '../../src/render/post.js';
import { Weather } from '../../src/game/weather.js';
import { Kit, PAL } from '../../src/world/kit.js';
import { build } from '../../src/world/lookdev.js';
import { CollisionWorld } from '../../src/world/collision.js';
import { Player } from '../../src/player/controller.js';
import { CameraRig } from '../../src/player/camera.js';
import { Hands } from '../../src/player/hands.js';
import { SHAPES, aim } from '../../src/player/hand-pose.js';
import { Bus } from '../../src/core/events.js';
import { DEFAULTS } from '../../src/core/settings.js';
import { cachedForge, cachedSigns } from './texture-cache.js';

const canvas = document.getElementById('game'),
  AT = [0, 50, 0]; // where the lab stands in the world
const LIGHTS = {
  warm: (k) => {
    k.light(1.1, 51.3, -1.5, PAL.lampWarm, 0.9, 12);
    k.light(-2.6, 51.0, -2.8, PAL.lampCool, 0.5, 10);
  },
  lamp: (k) => {
    k.light(-0.9, 51.5, -1.9, PAL.sodium, 1.2, 12);
  },
  cool: (k) => {
    k.light(1.6, 51.0, -1.4, PAL.tube, 0.8, 12);
    k.light(-1.5, 52.2, 0.4, PAL.lampWarm, 0.35, 10);
  },
  dark: () => {},
};
const nobody = () => ({
  yaw: 0,
  pitch: 0,
  charges: 1,
  maxCharges: 1,
  pos: { x: 0, y: 48.3, z: 0 },
  vel: { x: 0, y: 0, z: 0 },
  tether: {},
  move: {},
  state: 'ground',
});

// ---- the lab --------------------------------------------------------------------------------------------------------

/** The arms on their own, from any side, under a lamp or two. Uses the game's sky, light and grade, but no city. */
class Lab {
  constructor() {
    const r = (this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true }));
    r.autoClear = false;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.getContext().getExtension('EXT_color_buffer_float');
    G.uNoise.value = noiseTexture();
    this.sky = new Sky(r);
    this.post = new Post(r);
    this.W = new Weather(null);
    this.hands = new Hands(nobody(), new Bus(), DEFAULTS);
    this.back = new THREE.Scene();
    this.back.add(this.sky.mesh);
    this.cam = new THREE.PerspectiveCamera(58, 1, 0.02, 60);
    this.cards = this._city();
    const h = new THREE.DataTexture(new Float32Array([0, 0, 0, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    h.needsUpdate = true;
    G.uHeight.value = h;
    const n = VOL.n[0] * VOL.n[1] * VOL.n[2],
      fill = (...c) => {
        const a = new Uint8Array(n * 4);
        for (let i = 0; i < n; i++) a.set(c, i * 4);
        return a;
      };
    const down = fill(128, 190, 128, 255);
    G.uVol.value = volumeTexture(fill(26, 20, 16, 215), fill(0, 0, 0, 255), down);
    G.uVolD.value = volumeTexture(down);
    this.env = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.envCam = new THREE.CubeCamera(0.1, 200, this.env);
  }
  /** A few rows of lit windows and a street lamp, for reflections. */
  _city() {
    const s = new THREE.Scene(),
      m = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 d;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
      void main() { vec3 v = normalize(d); float a = atan(v.z, v.x) * 9.0, y = v.y * 26.0; vec2 i = floor(vec2(a * 2.0, y)); float roof = 0.16 + 0.22 * h(vec2(floor(a), 3.0)); vec3 c = mix(vec3(0.05, 0.055, 0.07), vec3(0.018, 0.024, 0.04), clamp(v.y * 1.5, 0.0, 1.0));
      if (v.y < roof) { c = vec3(0.012); vec2 g = fract(vec2(a * 2.0, y)); if (v.y > 0.0 && h(i) > 0.62 && g.x > 0.2 && g.x < 0.8 && g.y > 0.25 && g.y < 0.85) c = mix(vec3(1.0, 0.62, 0.3), vec3(0.8, 0.9, 1.0), step(0.85, h(i + 7.0))) * 0.9; }
      float l = max(0.0, dot(v, normalize(vec3(0.5, 0.45, -0.75)))); c += vec3(1.0, 0.7, 0.4) * (pow(l, 900.0) * 60.0 + pow(l, 40.0) * 0.25); gl_FragColor = vec4(c, 1.0); }`,
      });
    s.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 24), m));
    return s;
  }
  light(name) {
    if (this.lit === name) return;
    this.lit = name;
    const k = new Kit('lab');
    LIGHTS[name](k);
    if (!k.lights.length) k.light(300, 50, 300, PAL.lampWarm, 0.01, 1);
    const l = new Lighting(k, null);
    G.uLightData.value = l.data;
    G.uTableY.value = l.data.userData.tableY;
    G.uLightGrid.value = l.grid;
    G.uLightShadow.value = l.shadow;
    G.uLightShadowH.value = l.shadow.userData.height;
  }
  panel(o, w, h) {
    const r = this.gl,
      W = this.W,
      H = this.hands;
    W.nightTarget = 0.4;
    W.set(o.weather ?? 'steady', 0);
    W.settle();
    this.light(o.light ?? 'warm');
    Renderer.prototype.uniforms.call({ cam: { position: new THREE.Vector3(...AT) } }, W, o.time ?? 12.4, [], {});
    G.uShadowK.value.x = 0;
    this.sky.update();
    if (!this.envDone) {
      this.envCam.update(r, this.cards);
      this.envDone = true;
    }
    G.uEnv.value = this.env.texture;
    H.shared.uViewToWorld.value.makeTranslation(...AT);
    for (const s of ['left', 'right']) {
      const p = o[s];
      H[s].group.visible = !!p;
      if (p)
        H[s].place(
          p.p,
          p.q ?? aim(p.fingers ?? [0, 0, -1], p.back ?? [0, 1, 0]),
          (typeof p.shape === 'object' ? p.shape : SHAPES[p.shape ?? 'easy']).flat(),
          p.shoulder ?? [0.18, -0.24, 0.04],
          p.pole ?? [0.35, -1, 0.25],
          p.gust,
        );
    }
    H.light(o.glow ?? 1, o.lamps ?? [1, 0, 0]);
    if (!o.right) H.shared.uLamp.value.w = 0;
    let cam = H.cam;
    if (o.from) {
      cam = this.cam;
      cam.fov = o.fov ?? 40;
      cam.aspect = w / h;
      cam.position.set(...o.from);
      cam.up.set(...(o.up ?? [0, 1, 0]));
      cam.lookAt(...(o.look ?? [0, 0, -0.4]));
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
    } else H.frame(w / h);
    G.uRes.value.set(w, h);
    if (!this.main || this.main.width !== w || this.main.height !== h) {
      this.main?.dispose();
      this.main = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: 4,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      this.main.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      this.post.resize(w, h, { ao: false, volume: false });
    }
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    r.setRenderTarget(this.main);
    r.setClearColor(0x000000, 1);
    r.clear();
    const back = new THREE.PerspectiveCamera(cam.fov, w / h, 0.1, 60);
    back.position.set(...AT);
    back.quaternion.copy(cam.quaternion);
    back.updateMatrixWorld(true);
    G.uCam.value.set(...AT);
    r.render(this.back, back);
    G.uCam.value.set(...AT).add(cam.position);
    r.clearDepth();
    r.render(H.scene, cam);
    this.post.render(this.main, cam, W, { rush: 0, exposure: o.expo }, null);
  }
}

// ---- the real thing -------------------------------------------------------------------------------------------------

const tap = (t, at, d = 0.12) => t > at && t < at + d;
/** Scripted runs: start [x, y, z, yaw], the input as a function of time, and events to fire by hand. */
const MOVES = {
  idle: { start: [-3, 46, 209, 0.12], script: () => ({}) },
  run: { start: [1.5, 46, 211, 0], script: () => ({ mz: 1 }) },
  jump: { start: [1.5, 46, 211.5, 0.05], script: (t) => ({ mz: 1, jump: tap(t, 0.9, 0.3) }) },
  vault: { start: [-3.0, 46, 211.5, 0], script: () => ({ mz: 1 }) },
  climb: { start: [-11.5, 46, 212.2, 0], script: () => ({ mz: 1 }) },
  wallrun: { start: [14.4, 40, 251, -0.4], script: (t) => ({ mz: 1, jump: tap(t, 0.45, 0.3) || tap(t, 1.9, 0.3), yaw: t > 0.75 ? 0 : -0.4 }) },
  slide: { start: [1.5, 46, 211.5, 0], script: (t) => ({ mz: 1, slide: t > 0.9 && t < 1.9 }) },
  tether: { start: [6, 46, 207, 0.8], script: (t) => ({ mz: 1, tether: t > 0.5 && t < 1.7, pitch: 0.34 }) },
  zip: { start: [-2.2, 46, 194.5, 0], script: (t) => ({ mz: 1, jump: tap(t, 0.32, 0.3) }) },
  fall: { start: [3, 46, 196, 0], script: () => ({ mz: 1 }) },
  roll: { start: [-4.5, 60, 204, 0], script: (t) => ({ mz: 1, slide: t > 1.0 }) },
  look: {
    start: [-3, 46, 209, 0.12],
    script: () => ({}),
    events: [[0.3, 'upgrade', { kind: 'charges', value: 3 }]],
    setup: (p) => {
      p.maxCharges = 3;
      p.charges = 3;
    },
  },
};

class Stage {
  async build() {
    const kit = (this.kit = new Kit());
    build(kit);
    kit.box(-3, 46, 206.4, 3.2, 0.95, 0.5, { m: 'brick' }); // something to vault, close to a lamp
    kit.box(18.6, 40, 240, 0.5, 5, 23, { m: 'brickpaint', c: PAL.bone });
    kit.light(17.2, 44, 247, PAL.lampWarm, 0.9, 12);
    kit.light(17.2, 44, 236, PAL.sodium, 0.9, 12); // a long wall on the roof behind
    kit.zip([-2.2, 49.2, 191], [-2.2, 45.6, 160]);
    kit.cable([-2.2, 49.2, 191], [-2.2, 45.6, 160], 0.6, { t: 0.03 });
    kit.pipe([-3.2, 46, 191.2], [-3.2, 49.3, 191.2], 0.06);
    kit.pipe([-3.2, 49.2, 191.2], [-2.1, 49.2, 191.2], 0.05);
    this.R = new Renderer(canvas, new URLSearchParams(location.search).get('q') || 'high');
    await this.R.build(kit, undefined, { materials: await cachedForge(this.R.gl), signs: await cachedSigns() });
    this.world = new CollisionWorld(kit.colliders);
    this.W = new Weather(null);
    return this;
  }
  /** Plays a move at 60 frames per second and hands over the frames at the given times. */
  play(o, times, show) {
    const m = MOVES[o.move],
      bus = new Bus(),
      p = new Player(this.world, this.kit, bus),
      S = { ...DEFAULTS, ...o.settings },
      W = this.W;
    m.setup?.(p);
    p.teleport(...m.start);
    p.yaw = m.start[3];
    const rig = new CameraRig(p, bus, S),
      hands = (this.hands ??= new Hands(p, bus, S)),
      log = [];
    let last = {},
      acc = 0,
      sim = 0,
      k = 0;
    hands.follow(p, bus, S);
    bus.on('*', (n, e) => {
      if (!/step/.test(n)) log.push(`${sim.toFixed(2)} ${n} ${e.kind ?? e.reason ?? ''}`);
    });
    W.nightTarget = o.night ?? 0.4;
    W.set(o.weather ?? 'steady', 0);
    W.settle();
    const events = [...(m.events ?? [])];
    for (let f = 0; k < times.length && f < 1200; f++) {
      const now = f / 60;
      while (events.length && events[0][0] <= now) {
        const [, n, e] = events.shift();
        bus.emit(n, e);
      }
      for (acc += 1 / 60; acc >= 1 / 120 - 1e-9; acc -= 1 / 120, sim += 1 / 120) {
        const s = m.script(sim, p),
          i = { mx: 0, mz: 0, jump: false, slide: false, tether: false, ...s };
        for (const b of ['jump', 'slide', 'tether']) i[b + 'Hit'] = i[b] && !last[b];
        if (s.yaw != null) p.yaw = s.yaw;
        if (s.pitch != null) p.pitch = s.pitch;
        p.step(1 / 120, i);
        last = i;
      }
      W.update(1 / 60);
      rig.update(1 / 60, 1);
      hands.update(1 / 60, rig, W);
      if (now + 1e-6 < times[k]) continue;
      show(k++, { p, rig, hands, now });
    }
    return log;
  }
  async sheet(o, g, w, h, cols, n) {
    const R = this.R,
      times = o.times ?? Array.from({ length: n }, (_, i) => o.from + ((o.to - o.from) * i) / Math.max(1, n - 1)),
      lit = [[0, 60, 0], ...[1, 2, 3, 4, 5].map(() => [0, -999, 0])].map((p, i) => ({ p, color: 0xffc48c, r: i || o.lit === 0 ? 0 : 900, wave: 0 }));
    R.resize(w, h, 1);
    let floor = 46;
    const log = this.play(o, times, (k, { p, rig, hands, now }) => {
      R.cam.position.set(...rig.pos);
      R.uniforms(this.W, 12.4 + now, lit, {});
      G.uRes.value.set(R.main.width, R.main.height);
      hands.frame(w / h);
      R.hands = hands;
      R.showHands = true;
      const q = this.world.ground(rig.pos[0], rig.pos[2], rig.pos[1], 18);
      if (q && q.y > 2) floor = q.y;
      R.render(rig, this.W, { reflY: floor, vel: p.vel, freshEnv: k === 0, exposure: o.expo, rush: rig.rush });
      g.drawImage(canvas, (k % cols) * w, Math.floor(k / cols) * h, w, h);
      if (o.labels !== false) label(g, `${now.toFixed(2)}  ${p.state}`, (k % cols) * w, Math.floor(k / cols) * h);
    });
    console.warn(o.move, log.join(' | '));
  }
}

// ---- contact sheets -------------------------------------------------------------------------------------------------

const label = (g, text, x, y) => {
  g.fillStyle = '#fff';
  g.font = '13px sans-serif';
  g.fillText(text, x + 8, y + 18);
};
let lab = null,
  stage = null;
async function still(o) {
  const n = o.panels?.length ?? o.times?.length ?? 1,
    [cols, rows] = o.grid ?? [Math.ceil(Math.sqrt(n)), Math.ceil(n / Math.ceil(Math.sqrt(n)))],
    w = Math.floor(innerWidth / cols),
    h = Math.floor(innerHeight / rows),
    out = Object.assign(document.createElement('canvas'), { width: innerWidth, height: innerHeight }),
    g = out.getContext('2d');
  if (o.move) {
    stage ??= await new Stage().build();
    await stage.sheet(o, g, w, h, cols, o.times?.length ?? cols * rows);
  } else {
    lab ??= new Lab();
    o.panels.forEach((p, i) => {
      const x = (i % cols) * w,
        y = Math.floor(i / cols) * h;
      lab.panel({ ...o, ...p }, w, h);
      g.drawImage(canvas, x, y);
      if (p.label) label(g, p.label, x, y);
    });
  }
  return out.toDataURL('image/png');
}
window.__rl = { still, ready: true };
