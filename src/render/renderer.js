// Owns the WebGL context and the order in which a frame is put together:
// sky panorama -> sun shadow (only when it moved) -> mirrored city -> city, sky, rain, first-person arms -> post effects.
import * as THREE from 'three';
import { G, LANTERNS } from './common.js';
import { noiseTexture, waterTexture } from './textures.js';
import { Sky, TRI } from './sky.js';
import { City, LOD, WALLS } from './city.js';
import { Lighting, bakeQuick, volumeTexture } from './lighting.js';
import { forge, LAYERS, TILE, PROPS } from './forge.js';
import { Rain } from './rain.js';
import { Post } from './post.js';
import { signAtlas } from './sign-atlas.js';
import { clamp, lin, lerp } from '../core/m.js';

/** refl: size of the mirrored picture; mirror: how far it reaches, in metres; env: a side of the surroundings cube is refreshed every so many frames. */
export const QUALITY = {
  low: { focus: false, dpr: 0.8, msaa: 0, refl: 0.34, mirror: 170, env: 3, shadow: 1024, ao: false, volume: false, drops: 5000 },
  medium: { focus: false, dpr: 1, msaa: 4, refl: 0.4, mirror: 300, env: 2, shadow: 1536, ao: false, volume: true, drops: 9000 },
  high: { focus: true, dpr: 1.5, msaa: 4, refl: 0.5, mirror: 300, env: 2, shadow: 2048, ao: true, volume: true, drops: 14000 },
  ultra: { focus: true, dpr: 2, msaa: 4, refl: 0.75, mirror: 400, env: 1, shadow: 2048, ao: true, volume: true, drops: 22000 },
};
const MOONLIGHT = 0.16; // full moonlight on a white wall, next to a wall lamp at 1
const WORLD = { x: 65, z: -57, size: 860 }; // what the height map covers: its middle, and metres from edge to edge

export class Renderer {
  constructor(canvas, quality = 'high') {
    const r = (this.gl = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    }));
    r.autoClear = false;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.info.autoReset = false;
    const gl = r.getContext(),
      full = gl.getExtension('EXT_color_buffer_float'),
      half = gl.getExtension('EXT_color_buffer_half_float');
    if (!full && !half) throw new Error('This graphics chip cannot draw into floating-point textures.');
    this.floatType = full ? THREE.FloatType : THREE.HalfFloatType; // heights to the millimetre, or to a few centimetres on phones
    this.maxSamples = Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []));
    this.cam = new THREE.PerspectiveCamera(74, 1, 0.06, 4000);
    this.mirror = new THREE.PerspectiveCamera();
    this.mirror.matrixAutoUpdate = false;
    this.sunCam = new THREE.OrthographicCamera(-90, 90, 90, -90, 1, 600);
    this.fx = new THREE.Scene();
    this.fx.matrixWorldAutoUpdate = false;
    this.world = new THREE.Scene(); // ordinary lit meshes: lanterns, the swift, Wren
    this.hands = null; // {scene, fov} drawn last with its own depth range
    G.uNoise.value = noiseTexture();
    G.uWater.value = waterTexture();
    this.sky = new Sky(r);
    this.post = new Post(r);
    // the surroundings, seen from the player, for reflections in glass and wet walls; one face is refreshed per frame
    this.env = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.envCam = new THREE.CubeCamera(0.5, 1500, this.env);
    this.envCam.coordinateSystem = r.coordinateSystem;
    this.envCam.updateCoordinateSystem();
    this.envFace = 0;
    this.envPrimed = false;
    G.uEnv.value = this.env.texture;
    this.reflY = 0;
    this.reflTarget = 0;
    this.scale = 1;
    this.shadowKey = null;
    this.setQuality(quality);
  }

  setQuality(name) {
    this.qualityName = name;
    this.q = { ...QUALITY[name] };
    this.shadowRT?.dispose();
    this.shadowRT = new THREE.WebGLRenderTarget(this.q.shadow, this.q.shadow, { depthBuffer: true });
    const d = (this.shadowRT.depthTexture = new THREE.DepthTexture(this.q.shadow, this.q.shadow, THREE.UnsignedIntType));
    d.compareFunction = THREE.LessEqualCompare;
    d.magFilter = d.minFilter = THREE.LinearFilter;
    G.uShadow.value = d;
    G.uShadowK.value.z = 1 / this.q.shadow;
    this.shadowKey = null; // not even an empty one yet
    if (this.city) {
      this.city.reach = LOD[name];
    }
    this.rain?.setDrops(this.q.drops);
    if (this.w) this.resize(this.w, this.h, this.dpr);
  }

  resize(w, h, dpr = 1) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const s = Math.min(dpr, this.q.dpr) * this.scale,
      W = Math.max(2, Math.round(w * s)),
      H = Math.max(2, Math.round(h * s));
    this.gl.setPixelRatio(1);
    this.gl.setSize(W, H, false);
    this.main?.dispose();
    this.refl?.dispose();
    this.main = new THREE.WebGLRenderTarget(W, H, {
      type: THREE.HalfFloatType,
      samples: Math.min(this.q.msaa, this.maxSamples),
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.main.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    this.refl = new THREE.WebGLRenderTarget(Math.round(W * this.q.refl), Math.round(H * this.q.refl), {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
    G.uRefl.value = this.refl.texture;
    G.uRes.value.set(W, H);
    this.post.resize(W, H, this.q);
  }

  /** Uploads the city and bakes what can be known in advance. tick(p, label) lets the page breathe. */
  async build(kit, tick = async () => {}, o = {}) {
    await tick(0, 'Mixing the mortar');
    const small = this.qualityName === 'low';
    this.materials = o.materials ?? forge(this.gl, small ? 256 : 512);
    G.uMatAlb.value = this.materials.albedo;
    G.uMatSrf.value = this.materials.surface;
    LAYERS.forEach((n, i) => {
      G.uTile.value[i] = TILE[n];
      G.uProps.value[i].set(PROPS[n].metal, PROPS[n].porous, PROPS[n].rough);
    });
    await tick(0, 'Painting the signs');
    G.uSigns.value = o.signs ?? (await signAtlas(small ? 2048 : 4096));
    this.rain = new Rain(QUALITY.ultra.drops);
    this.rain.setDrops(this.q.drops);
    this.fx.add(this.rain.group, this.sky.mesh);
    this.reflSky = new THREE.Scene();
    this.reflSky.add(this.sky.meshRefl);
    this.envSky = new THREE.Scene();
    this.envSky.add(this.sky.meshEnv);
    await tick(0, 'Raising the city');
    await this.place(kit, tick, o.baked);
  }

  /** Puts up a city, taking down the one before. */
  async place(kit, tick = async () => {}, baked = null) {
    if (this.city) {
      for (const m of [this.city.glass, this.city.halos]) if (m) this.fx.remove(m);
      this.city.dispose();
      this.heightRT.dispose();
      for (const u of ['uLightData', 'uLightGrid', 'uLightShadow', 'uVol', 'uVolD']) G[u].value.dispose();
    }
    this.city = new City(kit);
    this.city.reach = LOD[this.qualityName];
    this.shadowKey = null;
    this.envPrimed = false;
    if (this.city.glass) this.fx.add(this.city.glass);
    if (this.city.halos) this.fx.add(this.city.halos);
    this.heightMap();
    const light = new Lighting(kit, baked);
    G.uLightData.value = light.data;
    G.uTableY.value = light.data.userData.tableY;
    G.uLightGrid.value = light.grid;
    G.uLightShadow.value = light.shadow;
    G.uLightShadowH.value = light.shadow.userData.height;
    const v = light.volume ?? (await bakeQuick(kit, this.heightField(384), (p) => tick(p, 'Hanging the lamps')));
    G.uVol.value = v;
    G.uVolD.value = volumeTexture(v.userData.direction);
  }

  _top(size, type) {
    const cam = new THREE.OrthographicCamera(-WORLD.size / 2, WORLD.size / 2, WORLD.size / 2, -WORLD.size / 2, 1, 900);
    cam.position.set(WORLD.x, 800, WORLD.z);
    cam.up.set(0, 0, 1);
    cam.lookAt(WORLD.x, 0, WORLD.z);
    cam.updateMatrixWorld(true);
    // +x to the right and +z upwards in the texture, so uv = (xz - min) / size
    cam.projectionMatrix.elements[0] *= -1;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const t = new THREE.WebGLRenderTarget(size, size, {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });
    this.city.select('height', new THREE.Vector3());
    this.city.scene.overrideMaterial = this.city.heightMat;
    this.gl.setRenderTarget(t);
    this.gl.setClearColor(0x000000, 1);
    this.gl.clear();
    this.gl.render(this.city.scene, cam);
    if (this.city.glass) {
      const g = new THREE.Scene();
      g.matrixWorldAutoUpdate = false;
      g.overrideMaterial = this.city.heightMat;
      const p = this.city.glass.parent;
      g.add(this.city.glass);
      this.gl.render(g, cam);
      p?.add(this.city.glass);
    }
    this.city.scene.overrideMaterial = null;
    return t;
  }
  heightMap() {
    this.heightRT = this._top(2048, this.floatType);
    G.uHeight.value = this.heightRT.texture;
    G.uHeightXf.value.set(WORLD.x - WORLD.size / 2, WORLD.z - WORLD.size / 2, 1 / WORLD.size, 0);
  }
  heightField(n) {
    const t = this._top(n, this.floatType),
      b = new Float32Array(n * n * 4);
    this.gl.readRenderTargetPixels(t, 0, 0, n, n, b);
    t.dispose();
    const h = new Float32Array(n * n);
    for (let i = 0; i < h.length; i++) h[i] = b[i * 4];
    return {
      n,
      size: WORLD.size,
      at: (x, z) => {
        const i = Math.floor(((x - WORLD.x) / WORLD.size + 0.5) * n),
          j = Math.floor(((z - WORLD.z) / WORLD.size + 0.5) * n);
        return i < 0 || j < 0 || i >= n || j >= n ? 0 : h[j * n + i];
      },
    };
  }

  /** Copies weather and lantern state into the shared uniforms. lanterns: [{p, color, r, wave}] */
  uniforms(w, time, lanterns = [], o = {}) {
    G.uTime.value = time;
    G.uRain.value = w.rain;
    G.uHail.value = w.hail;
    G.uWet.value = w.wet;
    G.uPuddle.value = w.puddle;
    G.uHailCover.value = w.hailCover;
    G.uWind.value.set(w.wx, w.wz);
    G.uDrift.value.set(w.driftX ?? 0, w.driftZ ?? 0);
    G.uFlash.value = w.flash * 1.5;
    G.uFlashDir.value.set(...w.flashDir).normalize();
    // moonlight down here; the rising sun once the clouds are below
    const above = o.above ?? 0,
      el = lerp(w.moonEl, 0.09, above),
      az = o.moonAz ?? (above > 0.02 ? -0.12 : w.moonAz),
      c = this.cam.position; // the sun comes up in the east, where Wren's chairs look
    G.uSunDir.value.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const s = lerp(w.moon * MOONLIGHT, 3.6, above),
      sc = lin(0xffb070);
    G.uSunCol.value.set(...[0, 1, 2].map((i) => lerp(w.moonC[i], sc[i], above) * s));
    // the dome of light hangs over the city centre, wherever that is from here
    const far = Math.hypot(c.x, c.z),
      k = clamp(far / 90);
    G.uWarmDir.value.set(far > 1 ? (-c.x / far) * k : 0, far > 1 ? (-c.z / far) * k : 0);
    G.uZen.value.set(...w.zen);
    G.uHor.value.set(...w.hor);
    G.uWarm.value.set(...w.core);
    G.uGnd.value.set(...w.gnd);
    G.uGlow.value = w.glow;
    if (above > 0) {
      G.uZen.value.lerp(new THREE.Vector3(0.1, 0.16, 0.36), above);
      G.uHor.value.lerp(new THREE.Vector3(0.55, 0.42, 0.42), above);
      G.uWarm.value.lerp(new THREE.Vector3(1.1, 0.66, 0.42), above);
      G.uGnd.value.lerp(new THREE.Vector3(0.42, 0.4, 0.52), above);
    }
    G.uSkyP.value.set(w.cloud, w.dark, above, 0);
    G.uFog.value.set(0.0042 * w.mist, 0.055, 22, 0.00135 * w.fog);
    G.uHint.value = o.hint ?? 0;
    for (let i = 0; i < LANTERNS; i++) {
      const l = lanterns[i];
      if (l) {
        G.uBeacon.value[i].set(l.p[0], l.p[1], l.p[2], l.r);
        G.uBeaconCol.value[i].set(...lin(l.color));
        G.uWave.value[i] = l.wave ?? 0;
      }
    }
    for (let i = 0; i < 12; i++) {
      const c = o.crowns?.[i],
        v = G.uCrown.value[i >> 1],
        x = c ? c.x + (c.on ? 4096 : 0) : 9000,
        z = c ? c.z : 0;
      if (i & 1) {
        v.z = x;
        v.w = z;
      } else {
        v.x = x;
        v.y = z;
      }
    }
    G.uShadowK.value.x = 1;
    G.uShadowK.value.w = lerp(0.8, 0.12, clamp(s / 2.5));
  }

  _shadow() {
    const light = G.uSunCol.value;
    if (light.x + light.y + light.z < 0.03) {
      // behind thick clouds the moon throws no shadow anybody could see
      G.uShadowK.value.x = 0;
      if (this.shadowKey === null) {
        // but the map has to exist, or the graphics card refuses every shader that could look at it
        this.gl.setRenderTarget(this.shadowRT);
        this.gl.clear();
      }
      this.shadowKey = '';
      return;
    }
    G.uShadowK.value.x = Math.min(1, (light.x + light.y + light.z - 0.03) / 0.008); // it comes and goes softly
    const d = G.uSunDir.value,
      p = this.cam.position,
      step = 24,
      k = [Math.round(p.x / step), Math.round(p.y / step), Math.round(p.z / step)],
      key = `${k}|${Math.round(d.x * 60)},${Math.round(d.y * 60)},${Math.round(d.z * 60)}`;
    if (key === this.shadowKey) return;
    this.shadowKey = key;
    const c = this.sunCam;
    c.position.set(k[0] * step, k[1] * step, k[2] * step).addScaledVector(d, 300);
    c.up.set(0, 1, 0);
    c.lookAt(k[0] * step, k[1] * step, k[2] * step);
    c.updateMatrixWorld(true);
    G.uShadowM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.city.select('shadow', this.cam.position, 260);
    this.city.scene.overrideMaterial = this.city.depthMat;
    this.gl.setRenderTarget(this.shadowRT);
    this.gl.clear();
    this.gl.render(this.city.scene, c);
    this.city.scene.overrideMaterial = null;
  }

  _mirror() {
    const c = this.cam,
      m = this.mirror,
      h = this.reflY,
      e = c.matrixWorld.elements;
    // reflect the camera basis about y = h; negating x keeps it a proper rotation so triangle winding is unchanged
    m.matrixWorld.set(-e[0], e[4], e[8], e[12], e[1], -e[5], -e[9], 2 * h - e[13], -e[2], e[6], e[10], e[14], 0, 0, 0, 1);
    m.matrixWorldInverse.copy(m.matrixWorld).invert();
    m.matrixWorldAutoUpdate = false;
    m.projectionMatrix.copy(c.projectionMatrix);
    m.projectionMatrixInverse.copy(c.projectionMatrixInverse);
    G.uReflM.value.multiplyMatrices(m.projectionMatrix, m.matrixWorldInverse);
    G.uReflK.value.set(1, h, 6, 26);
    this.city.select('refl', c.position, this.q.mirror, h);
    this.gl.setRenderTarget(this.refl);
    this.gl.clear();
    this.refl.texture.mipmapsAutoUpdate = false; // the smaller copies are made once, at the end
    this.gl.render(this.city.scene, m);
    if (this.world.children.length) this.gl.render(this.world, m);
    this.refl.texture.mipmapsAutoUpdate = true;
    this.gl.render(this.reflSky, m);
  }

  /** Hands all shaders to the driver in one go and waits. One after the other they would take many times as long, with the page frozen all the while. */
  async _compile() {
    const found = new Set(),
      add = (m) => {
        for (const q of [m].flat()) if (q?.isMaterial) found.add(q);
      };
    for (const s of [this.city.scene, this.world, this.fx, this.reflSky, this.envSky, this.hands?.scene]) s?.traverse((o) => add(o.material));
    for (const m of [this.city.mat, this.city.reflMat, this.city.prepassMat, this.city.depthMat]) add(m);
    for (const owner of [this.sky, this.post, this.post.cinema]) for (const pass of Object.values(owner)) add(pass?.material);
    const all = new THREE.Scene();
    for (const m of found) all.add(new THREE.Mesh(TRI, m));
    await this.gl.compileAsync(all, this.cam);
  }

  /** Compiles everything, then draws one hidden frame with everything switched on, so that nothing is prepared in the middle of play. */
  async warm(view, w) {
    await this._compile();
    const hands = this.showHands;
    this.showHands = !!this.hands;
    this.render(view, { ...w, rain: 1, hail: 1, tint: w.tint }, { freshEnv: true });
    this.showHands = hands;
    await new Promise((r) => setTimeout(r));
  }

  _environment(all) {
    this.envTick = (this.envTick ?? 0) + 1;
    if (!all && this.envTick % this.q.env) return;
    const c = this.envCam,
      y = G.uReflK.value.y,
      cams = c.children;
    c.position.copy(this.cam.position);
    c.updateMatrixWorld(true);
    G.uReflK.value.y = -999;
    this.city.select('env', this.cam.position, 380);
    for (let i = 0; i < (all ? 6 : 1); i++) {
      const f = (this.envFace = (this.envFace + 1) % 6);
      this.gl.setRenderTarget(this.env, f);
      this.gl.clear();
      this.gl.render(this.city.scene, cams[f]);
      this.gl.render(this.envSky, cams[f]);
    }
    G.uReflK.value.y = y;
  }

  /** view: {pos, quat, fov, rush} */
  render(view, w, o = {}) {
    const r = this.gl,
      c = this.cam;
    r.info.reset();
    c.position.set(...view.pos);
    c.quaternion.set(...view.quat);
    c.fov = view.fov;
    c.aspect = this.w / this.h;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
    G.uCam.value.copy(c.position);
    this.reflY = o.reflY ?? this.reflY;
    this.sky.update();
    this._shadow();
    this._environment(!this.envPrimed || o.freshEnv);
    this.envPrimed = true;
    this._mirror();
    this.city.select('main', c.position);
    this.rain.update(w, o.vel ?? { x: 0, y: 0, z: 0 }, (2 * Math.tan((c.fov * Math.PI) / 360)) / this.main.height);
    const { main } = this,
      { samples } = main,
      hands = this.hands && this.showHands;
    r.setRenderTarget(main);
    r.clear();
    // After every render() into an antialiased picture three.js boils it down to a plain one, a copy of the whole screen each time.
    // Nobody looks before the last layer is on, so until then the picture pretends to be plain already.
    main.samples = 0;
    // depth of the walls first, so that what stands behind one is never shaded
    this.city.scene.overrideMaterial = this.city.prepassMat;
    c.layers.set(WALLS);
    r.render(this.city.scene, c);
    c.layers.set(0);
    this.city.scene.overrideMaterial = null;
    r.render(this.city.scene, c);
    if (this.world.children.length) r.render(this.world, c);
    if (!hands) main.samples = samples;
    r.render(this.fx, c);
    main.samples = samples;
    if (hands) r.render(this.hands.scene, this.hands.cam); // their projection puts them in front of everything, and the depth of the city stays intact for the passes below
    this.post.render(this.main, c, w, { rush: view.rush, ...o }, null);
  }
}
