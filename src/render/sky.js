// The sky is painted into a small panorama once per frame. Fog, ambient light and reflections all read that same panorama,
// which is why distant towers dissolve into exactly the colour behind them.
import * as THREE from 'three';
import { G, U, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_IGN } from './common.js';

export const FULLSCREEN_VERT = /* glsl */ `${GLSL_HEAD}
in vec3 position; out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, uFar, 1.0); }`;

export const fullscreenVert = (z = '0.0') => FULLSCREEN_VERT.replace('uFar', z);

const SKY_FRAG = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec2 vUv; out vec4 fragColor;
float fbm(vec2 p) { return texture(uNoise, p).r * 0.6 + texture(uNoise, p * 2.63 + 0.31).g * 0.28 + texture(uNoise, p * 6.1 + 0.7).g * 0.12; }

/** Under the rain: a low cloud ceiling lit from below by the city itself, brightest over the centre, with the moon somewhere behind it. */
vec3 below(vec3 d) {
  float y = max(d.y, 0.0), low = exp(-y * 2.7);
  vec2 az = normalize(d.xz + vec2(1e-5));
  float w = saturate(dot(az, uWarmDir) * 0.5 + 0.5), core = pow(w, 2.2) * (0.18 + 0.82 * low);
  vec3 c = mix(uZen * 0.42, uHor * 0.45, low * low);
  vec2 drift = uWind * uTime * 0.0011, p = d.xz / (y + 0.19);
  float a = fbm(p * 0.050 + drift), b = fbm(p * 0.118 + drift * 1.7 + a * 0.25 + 0.4), e = fbm(p * 0.31 + drift * 2.6 + b * 0.12 + 0.8);
  float body = (a - 0.5) * 0.95 + (b - 0.5) * 0.75 + (e - 0.5) * 0.28 + 0.55, cover = uSkyP.x;
  float dens = smoothstep(0.90 - cover * 0.86, 1.10 - cover * 0.62, body);
  float belly = smoothstep(0.18, 0.82, b * 0.65 + e * 0.35); // what hangs lowest catches the most light
  vec3 under = mix(mix(uZen * 1.35, uHor, low * 0.9), uWarm, core * 0.8);
  vec3 cloud = under * mix(0.50, 1.42, belly) * mix(1.0, 0.82, smoothstep(0.6, 1.1, body));
  // the moon: a disc of light in the gaps, a wide soft patch through thin cloud
  float s = saturate(dot(d, uSunDir)), m = dot(uSunCol, vec3(0.333));
  vec3 moon = uSunCol * (pow(s, 5.0) * 0.045 + pow(s, 40.0) * 0.20 + pow(s, 420.0) * 0.9);
  c += moon * 1.3; cloud += (moon + vec3(0.62, 0.78, 1.0) * 0.012 * pow(s, 10.0)) * mix(0.35, 1.25, 1.0 - smoothstep(0.45, 0.95, body)) * (0.6 + 0.6 * belly);
  c = mix(c, cloud, dens);
  // curtains of rain far away, darker than the glow behind them
  float ang = atan(d.z, d.x), cur = texture(uNoise, vec2(ang * 0.8 + drift.x * 3.0, y * 0.10 - uTime * 0.0012)).r;
  float fall = smoothstep(0.34, 0.76, cur) * exp(-y * 3.6) * saturate(uRain * 0.9 + uHail * 0.5);
  c = mix(c, mix(uZen, under, 0.55) * 0.72, fall * 0.6);
  c *= 1.0 - uSkyP.y * 0.45;
  // lightning inside the clouds
  float fl = saturate(dot(d, normalize(uFlashDir)));
  c += uFlash * vec3(0.72, 0.82, 1.0) * (0.05 + 1.5 * pow(fl, 12.0) * (0.35 + belly) + 0.16 * belly) * (0.25 + 0.75 * dens);
  if (d.y < 0.0) c = mix(c * 0.9, mix(uGnd, under * 0.35, 0.4) * (1.0 - uSkyP.y * 0.4), smoothstep(0.0, 0.40, -d.y));
  return c;
}
/** Above the rainline: clear air, the first light, and a sea of cloud. */
vec3 above(vec3 d) {
  vec2 az = normalize(d.xz + vec2(1e-5));
  float w = saturate(dot(az, normalize(uSunDir.xz)) * 0.5 + 0.5), y = d.y;
  vec3 c = mix(vec3(1.0, 0.56, 0.32) * (0.35 + 0.95 * pow(w, 2.5)), vec3(0.36, 0.42, 0.66) * 0.7, smoothstep(-0.02, 0.26, y));
  c = mix(c, vec3(0.055, 0.105, 0.27), smoothstep(0.12, 0.85, y));
  float s = saturate(dot(d, uSunDir));
  c += vec3(1.0, 0.62, 0.34) * (pow(s, 6.0) * 0.45 + pow(s, 90.0) * 2.0 + pow(s, 1800.0) * 30.0);
  if (y < 0.0) {
    float t = max(uCam.y - uCloud.y, 6.0) / max(-y, 0.004); vec2 p = uCam.xz + d.xz * t, dr = vec2(uTime * 0.6, uTime * 0.25);
    float e = 14.0, n0 = fbm((p + dr) * 0.0021), n1 = fbm((p + dr + uSunDir.xz * e) * 0.0021), n2 = fbm((p + dr) * 0.0007 + 0.3);
    float sh = saturate(0.5 + (n0 - n1) * 5.5), hgt = n0 * 0.6 + n2 * 0.6;
    vec3 seaLit = mix(vec3(0.42, 0.40, 0.60), vec3(1.25, 0.80, 0.60), sh * (0.45 + 0.55 * w)), sea = mix(vec3(0.20, 0.23, 0.42), seaLit, smoothstep(0.25, 0.85, hgt));
    c = mix(sea, c, exp(y * 26.0) * 0.85);
  }
  return c;
}
void main() {
  float a = (vUv.x - 0.5) * 6.2831853, e = (vUv.y - 0.5) * PI;
  vec3 d = vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e));
  vec3 c = vec3(0.0);
  if (uSkyP.z < 0.999) c += below(d) * (1.0 - uSkyP.z);
  if (uSkyP.z > 0.001) c += above(d) * uSkyP.z;
  fragColor = vec4(min(sane(c), vec3(60.0)), 1.0);
}`;

const BACK_FRAG = /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec2 vUv; out vec4 fragColor;
uniform mat4 uInvVP;
${GLSL_WORLD}
void main() {
  vec4 q = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 d = normalize(q.xyz / q.w - uCam);
#ifdef REFL
  d.y = abs(d.y);
#endif
  vec3 c = sky(d, 0.0);
  float m = dot(uSunCol, vec3(0.333)) * (1.0 - uSkyP.z);
  if (m > 0.02) { // the moon's face, dimmed by whatever cloud is in front
    float s = dot(d, uSunDir), r = acos(clamp(s, -1.0, 1.0)) / 0.021;
    if (r < 1.3) { vec3 t = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0))), b = cross(t, uSunDir); vec2 q = vec2(dot(d, t), dot(d, b)) / 0.021; float mare = texture(uNoise, q * 0.09 + 0.31).r; c += uSunCol * 5.5 * (1.0 - smoothstep(0.96, 1.02, r)) * mix(1.0, 0.45, smoothstep(0.42, 0.62, mare)) * smoothstep(0.02, 0.7, m); }
  }
  // stars: all of them above the clouds, a few faint ones where the cloud ceiling opens and the sky is really dark
  float gap = (1.0 - smoothstep(0.012, 0.030, dot(c, vec3(0.333)))) * smoothstep(0.10, 0.45, d.y) * (1.0 - uSkyP.x) * 0.5, clear = max(uSkyP.z, gap * (1.0 - uSkyP.z));
  if (clear > 0.01) {
    vec2 q = vec2(atan(d.z, d.x) * 60.0, d.y * 150.0), f = fract(q) - 0.5; float h = hash12(floor(q));
    c += step(0.985, h) * (1.0 - smoothstep(0.0, 0.16, length(f))) * smoothstep(0.12, 0.7, d.y) * clear * (0.5 + 0.5 * sin(uTime * 2.0 + h * 900.0)) * 0.9;
  }
  float f = 0.0;
  // the cloud slab in front of the sky: white-out while passing through it
  float ta = (uCloud.x - uCam.y) / (abs(d.y) < 1e-3 ? 1e-3 : d.y), tb = (uCloud.y - uCam.y) / (abs(d.y) < 1e-3 ? 1e-3 : d.y);
  float inside = step(uCloud.x, uCam.y) * step(uCam.y, uCloud.y);
  float len = max(ta, tb) * inside; f = 1.0 - exp(-uCloud.z * min(len, 400.0));
  c = mix(c, fogColor(d), f);
  fragColor = vec4(sane(c), 1.0);
}`;

export class Sky {
  constructor(renderer) {
    this.r = renderer;
    this.target = new THREE.WebGLRenderTarget(512, 256, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    });
    G.uSky.value = this.target.texture;
    const { uSky, ...rest } = G; // the panorama pass must not read the texture it writes
    this.pass = fullscreenPass(
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: rest,
        vertexShader: fullscreenVert(),
        fragmentShader: SKY_FRAG,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const back = (defines) => {
      const m = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...G, uInvVP: U(new THREE.Matrix4()) },
        vertexShader: fullscreenVert('0.99999'),
        fragmentShader: BACK_FRAG,
        depthWrite: false,
        depthTest: true,
        defines,
      });
      const mesh = new THREE.Mesh(TRI, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 50;
      mesh.onBeforeRender = (r, sc, cam) => {
        m.uniforms.uInvVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
        m.uniformsNeedUpdate = true;
      };
      return mesh;
    };
    this.mesh = back({});
    this.meshRefl = back({ REFL: 1 });
    this.meshEnv = back({});
  }
  update() {
    this.pass.render(this.r, this.target);
  }
}

/** One big triangle; cheaper and cleaner than a quad. */
export const TRI = new THREE.BufferGeometry();
TRI.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

const flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
/** Wraps a material into something that can be rendered into a target (or the screen when target is null). */
export function fullscreenPass(material) {
  const scene = new THREE.Scene(),
    mesh = new THREE.Mesh(TRI, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  scene.matrixWorldAutoUpdate = false;
  return {
    material,
    uniforms: material.uniforms,
    render(r, target) {
      material.uniformsNeedUpdate = true;
      r.setRenderTarget(target);
      r.render(scene, flatCam);
    },
  };
}
