// Material for ordinary three.js meshes that live in the same light as the city: the runner's arms, the swift, lantern lenses, Wren.
// Same lamps, same bounce light, same sky, same rain. Optional skinning uses a plain mat4 array, so a mesh can bend without SkinnedMesh.
import * as THREE from 'three';
import { G, U, GLSL_HEAD, GLSL_UNIFORMS, GLSL_WORLD, GLSL_LAMPS, GLSL_SHADOW, GLSL_IGN } from './common.js';

/**
 * Options: color (0xRRGGBB), rough, metal, emissive (colour) + glow (HDR strength), wet 0..1 (how much rain shows on it), sheen (0..1, soft cloth edge light),
 * vertexColors (attribute `color`, linear, multiplies the base), bones (count, enables `skinIndex`/`skinWeight` and uniform uBones),
 * space: 'world' (default) or 'view' for things attached to the camera (then set uniforms uViewToWorld each frame so light is still sampled in the world),
 * fog (default true), transparent, opacity, side, vert / frag: extra GLSL inserted at the marked places, uniforms: extra uniforms.
 */
export function objectMaterial(o = {}) {
  const c = new THREE.Color(o.color ?? 0xffffff),
    e = new THREE.Color(o.emissive ?? 0x000000),
    { uRefl, ...shared } = G;
  const uniforms = {
    ...shared,
    uColor: U(new THREE.Vector3(c.r, c.g, c.b)),
    uEmit: U(new THREE.Vector3(e.r, e.g, e.b).multiplyScalar(o.glow ?? 1)),
    uSurf: U(new THREE.Vector4(o.rough ?? 0.6, o.metal ?? 0, o.wet ?? 0.6, o.sheen ?? 0)),
    uOpacity: U(o.opacity ?? 1),
    uViewToWorld: U(new THREE.Matrix4()),
    ...(o.uniforms || {}),
  };
  if (o.bones) uniforms.uBones = U(Array.from({ length: o.bones }, () => new THREE.Matrix4()));
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    transparent: !!o.transparent,
    side: o.side ?? THREE.FrontSide,
    depthWrite: o.depthWrite ?? !o.transparent,
    defines: {
      LAMPS: 4,
      ...(o.vertexColors ? { VCOL: 1 } : {}),
      ...(o.bones ? { BONES: o.bones } : {}),
      ...(o.space === 'view' ? { VIEWSPACE: 1 } : {}),
      ...(o.fog === false ? { NOFOG: 1 } : {}),
    },
    vertexShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
uniform mat4 modelMatrix, viewMatrix, projectionMatrix, uViewToWorld;
in vec3 position; in vec3 normal;
#ifdef VCOL
in vec3 color;
#endif
#ifdef BONES
in vec4 skinIndex; in vec4 skinWeight; uniform mat4 uBones[BONES];
#endif
out vec3 vW; out vec3 vN; out vec3 vC; out vec3 vLocal;
/*UNIFORMS*/${o.vertHead ?? ''}
void main() {
  vec3 p = position, n = normal; vLocal = position;
#ifdef BONES
  mat4 b = uBones[int(skinIndex.x)] * skinWeight.x + uBones[int(skinIndex.y)] * skinWeight.y + uBones[int(skinIndex.z)] * skinWeight.z + uBones[int(skinIndex.w)] * skinWeight.w;
  p = (b * vec4(p, 1.0)).xyz; n = mat3(b) * n;
#endif
  /*VERTEX*/${o.vert ?? ''}
  vec4 w = modelMatrix * vec4(p, 1.0); vec3 wn = mat3(modelMatrix) * n;
#ifdef VIEWSPACE
  vW = (uViewToWorld * w).xyz; vN = mat3(uViewToWorld) * wn;
#else
  vW = w.xyz; vN = wn;
#endif
#ifdef VCOL
  vC = color;
#else
  vC = vec3(1.0);
#endif
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `${GLSL_HEAD}${GLSL_UNIFORMS}
in vec3 vW; in vec3 vN; in vec3 vC; in vec3 vLocal; out vec4 fragColor;
uniform vec3 uColor, uEmit; uniform vec4 uSurf; uniform float uOpacity;
${GLSL_WORLD}${GLSL_LAMPS}${GLSL_SHADOW}${GLSL_IGN}
${o.fragHead ?? ''}
void main() {
  vec3 N = normalize(vN), V = normalize(uCam - vW); if (!gl_FrontFacing) N = -N;
  vec3 alb = uColor * vC, emi = uEmit; float rough = uSurf.x, metal = uSurf.y, open = exposure3(vW + vec3(0.0, 0.1, 0.0)), wet = uSurf.z * uWet * mix(0.35, 1.0, open);
  /*SURFACE*/${o.frag ?? ''}
  // beads of rain: small bumps that slide down
  vec2 q = vLocal.xy * 21.0 + vLocal.zx * 13.0; float bead = texture(uNoise, q * 0.09 + vec2(0.0, uTime * 0.004)).a;
  N = normalize(N + (vec3(bead, texture(uNoise, q * 0.09 + 0.013).a, bead) - 0.5) * 0.35 * wet);
  alb *= mix(1.0, 0.72, wet); rough = mix(rough, rough * 0.45, wet);
  float pw = power(vW); vec4 baked = bakedLightOn(vW + N * 0.6, N); vec3 spec = vec3(0.0);
  vec3 diff = ambient(N) * mix(0.25, 1.0, baked.a) + baked.rgb + waveLight(vW) * 0.3 + movingLight(vW, N);
#if LAMPS > 0
  diff += lamps(vW, N, N, V, max(rough, 0.15), pw, spec);
#endif
  float nl = saturate(dot(N, uSunDir)); diff += uSunCol * nl * sunShadow(vW, N, ign(gl_FragCoord.xy));
  float nv = saturate(dot(N, V)); vec3 F0 = mix(vec3(0.045), alb, metal), F = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - nv, 5.0);
  vec3 R = reflect(-V, N), env = textureLod(uEnv, R, rough * 6.0).rgb;
  vec3 col = alb * (1.0 - metal * 0.85) * diff + env * F * (1.0 - rough * 0.6) + spec * F * 0.6 + emi;
  col += uSurf.w * diff * alb * pow(1.0 - nv, 3.0);
  /*FINAL*/${o.final ?? ''}
#ifndef NOFOG
  col = applyFog(col, vW);
#endif
  fragColor = vec4(sane(col), uOpacity);
}`,
  });
  return m;
}
