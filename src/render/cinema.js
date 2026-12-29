// What makes it look filmed instead of computed: a lens that has to focus, bright lights that smear sideways in old glass, eyes that adapt to the dark.
// (The shutter that stays open, i.e. motion blur, is part of the final pass in post.js, where the picture is sampled anyway.)
import * as THREE from 'three';
import { U, GLSL_HEAD, GLSL_IGN } from './common.js';

/** Depths below this belong to the player's hands; see IN_FRONT in player/hands.js. They stay sharp whatever happens behind them. */
export const HANDS = '0.041';

const HEAD = `${GLSL_HEAD}in vec2 vUv; out vec4 fragColor;\n`;

export class Cinema {
  /** mat(frag, uniforms) makes a full-screen pass, rt(w, h, o) a half-float target; both from post.js. */
  constructor(mat, rt, shared) {
    this.rt = rt;
    // one pixel that remembers: what the lens is focused on (as 1 / metres, the way lenses think) and how wide the eyes are open (in stops)
    this.look = mat(
      `${HEAD}uniform sampler2D tDepth, tPrev, tTiny; uniform mat4 uInvP; uniform vec4 uRate; uniform float uAspect;
float near(vec2 uv) { float z = textureLod(tDepth, uv, 0.0).r; if (z < ${HANDS}) return -1.0; vec4 q = uInvP * vec4(vec3(uv, z) * 2.0 - 1.0, 1.0); return min(1.8, q.w / max(-q.z, 0.05)); }
void main() {
  vec4 was = sane(texelFetch(tPrev, ivec2(0), 0) + 8.0) - 8.0; float sum = 0.0, w = 0.0, lum = 0.0;
  for (int i = 0; i < 9; i++) { float a = float(i) * 2.4, r = 0.028 * sqrt(float(i) / 9.0), n = near(vec2(0.5) + vec2(cos(a) / uAspect, sin(a)) * r); if (n >= 0.0) { sum += n; w += 1.0; } }
  for (int y = 0; y < 3; y++) for (int x = 0; x < 5; x++) lum += log2(dot(sane(textureLod(tTiny, (vec2(x, y) + 0.5) / vec2(5.0, 3.0), 0.0).rgb), vec3(0.2126, 0.7152, 0.0722)) + 2e-3);
  float want = w > 0.0 ? sum / w : was.r, open = clamp((-5.0 - lum / 15.0) * 0.30, -0.45, 0.40);
  if (uRate.w > 0.5) { fragColor = vec4(want, open, 0.0, 1.0); return; }
  fragColor = vec4(mix(was.r, want, want > was.r ? uRate.x : uRate.y), mix(was.g, open, uRate.z), 0.0, 1.0);
}`,
      { tDepth: shared.tDepth, tPrev: U(null), tTiny: U(null), uInvP: shared.uInvP, uRate: U(new THREE.Vector4(0, 0, 0, 1)), uAspect: U(1.78) },
    );

    // half size: the picture, and in alpha how large the disc is that each point spreads into, as a fraction of the picture's height. Only what lies behind the focus blurs
    this.split = mat(
      `${HEAD}uniform sampler2D tScene, tDepth, tLook; uniform mat4 uInvP; uniform vec2 uTexel; uniform float uAperture;
void main() {
  vec3 c = vec3(0.0); float w = 0.0; for (int i = 0; i < 4; i++) { vec3 s = sane(textureLod(tScene, vUv + (vec2(i & 1, i >> 1) - 0.5) * uTexel, 0.0).rgb); float k = 1.0 / (1.0 + 0.15 * max(s.r, max(s.g, s.b))); c += s * k; w += k; }
  float z = textureLod(tDepth, vUv, 0.0).r; vec4 q = uInvP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); float n = q.w / max(-q.z, 0.05), f = texelFetch(tLook, ivec2(0), 0).r;
  fragColor = vec4(c / w, z < ${HANDS} ? 0.0 : min(max(f - n, 0.0) * uAperture, 0.017));
}`,
      { tScene: U(null), tDepth: shared.tDepth, tLook: U(null), uInvP: shared.uInvP, uTexel: shared.uTexel, uAperture: U(0.013) },
    );

    // every blurred point collects its neighbours in a disc; slightly oval, as in front of an anamorphic lens. Lights keep their edge, so that they turn into discs
    this.bokeh = mat(
      `${HEAD}${GLSL_IGN}uniform sampler2D tA; uniform vec2 uSize;
void main() {
  vec4 c = textureLod(tA, vUv, 0.0); float px = c.a * uSize.y; if (px < 0.6) { fragColor = vec4(c.rgb, 0.0); return; }
  vec3 sum = c.rgb; float tot = 1.0, rot = ign(gl_FragCoord.xy) * 0.9;
  for (int i = 1; i <= TAPS; i++) {
    float r = sqrt(float(i) / float(TAPS)), a = rot + float(i) * 2.3999632; vec4 s = textureLod(tA, vUv + vec2(cos(a) * 0.78, sin(a)) * r * px / uSize, 0.0);
    float k = smoothstep(0.25, 0.9, s.a / max(c.a * r, 1e-5)) * (1.0 + 1.6 * min(dot(s.rgb, vec3(0.34)), 4.0)); sum += s.rgb * k; tot += k;
  }
  fragColor = vec4(sum / tot, smoothstep(0.6, 1.8, px));
}`,
      { tA: U(null), uSize: U(new THREE.Vector2()) },
      { TAPS: 36 },
    );

    // bright lights drawn out into thin horizontal lines, an eighth of the picture's size
    this.smear = mat(
      `${HEAD}uniform sampler2D tA; uniform vec3 uStep;
void main() {
  vec3 c = vec3(0.0); float tot = 0.0;
  for (int i = -6; i <= 6; i++) { vec3 s = textureLod(tA, vUv + vec2(float(i) * uStep.x, 0.0), 0.0).rgb; float k = exp(-abs(float(i)) * 0.42); if (uStep.z > 0.5) { float l = max(s.r, max(s.g, s.b)); s *= smoothstep(uStep.y, uStep.y * 4.0, l); } c += s * k; tot += k; }
  fragColor = vec4(c / tot, 1.0);
}`,
      { tA: U(null), uStep: U(new THREE.Vector3()) },
    );
    this.lookA = rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.lookB = rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.fresh = true;
  }

  resize(w, h, q) {
    this.dispose();
    this.q = q;
    const { rt } = this;
    if (q.focus) {
      this.half = rt(w / 2, h / 2);
      this.disc = rt(w / 2, h / 2);
      this.bokeh.uniforms.uSize.value.set(this.half.width, this.half.height);
    }
    this.lineA = rt(w / 8, h / 8);
    this.lineB = rt(w / 8, h / 8);
  }
  dispose() {
    for (const t of [this.half, this.disc, this.lineA, this.lineB]) t?.dispose();
    this.half = this.disc = null;
  }

  /** After a cut there is nothing to ease from: focus and eyes jump to what is there. */
  cut() {
    this.fresh = true;
  }

  /** src: the frame. tiny, small: its bloom mips, the smallest one and one of an eighth. o: { dt, focus: 0..1, aperture, rack: seconds to refocus, lines }. */
  render(r, src, tiny, small, aspect, o) {
    const u = this.look.uniforms,
      dt = Math.min(o.dt ?? 0.016, 0.1),
      ease = (rate) => 1 - Math.exp(-rate * dt);
    u.tPrev.value = this.lookA.texture;
    u.tTiny.value = tiny;
    u.uAspect.value = aspect;
    u.uRate.value.set(ease(5.5), ease(3.2), ease(1.1), this.fresh ? 1 : 0);
    this.fresh = false;
    this.look.render(r, this.lookB);
    [this.lookA, this.lookB] = [this.lookB, this.lookA];
    this.on = !!this.half && o.focus > 0.001;
    if (this.on) {
      const s = this.split.uniforms;
      s.tScene.value = src.texture;
      s.tLook.value = this.lookA.texture;
      s.uAperture.value = (o.aperture ?? 0.013) * o.focus;
      this.split.render(r, this.half);
      this.bokeh.uniforms.tA.value = this.half.texture;
      this.bokeh.render(r, this.disc);
    }
    this.lines = o.lines > 0.001;
    if (this.lines) {
      const s = this.smear.uniforms;
      s.tA.value = small.texture;
      s.uStep.value.set(1.2 / small.width, 0.55, 1);
      this.smear.render(r, this.lineB);
      s.tA.value = this.lineB.texture;
      s.uStep.value.set(5.5 / small.width, 0, 0);
      this.smear.render(r, this.lineA);
    }
  }
}
