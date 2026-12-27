// Living water on the map's own surfaces. The waves come from water.js (see waves.js): real wind-wave spectra summed into one
// small repeating texture. Any ground picture can wear it: where the picture is water-coloured, the surface moves and reflects,
// at whatever height it lies, so seas, lakes and streams need no extra geometry.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { buildWaveSet, DEFAULT_PARAMS } from './waves.js';

const N = 256, COUNT = 28;
const set = buildWaveSet({ ...DEFAULT_PARAMS, windSpeed: 6, windDirection: 215, fetch: 20000, swellHeight: 0, choppiness: 0.7 }, { vertexCount: 0, detailCount: COUNT, detailSize: N, nearSpacing: 1 });
const packed = Array.from({ length: COUNT * 2 }, () => new THREE.Vector4());
const pack = t => [set.detailA, set.detailB].forEach((l, q) => l.forEach((w, i) => packed[q * COUNT + i].set(2 * Math.PI * w.m, 2 * Math.PI * w.n, (w.phase0 - w.w * t) % (2 * Math.PI), w.a / w.P)));
const target = new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8, depthBuffer: false });
const quad = new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms: { w: { value: packed } }, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `varying vec2 u; uniform vec4 w[${COUNT * 2}];
    void main(){ vec2 a = vec2(0.0), b = vec2(0.0);
      for (int i = 0; i < ${COUNT}; i++) { a += w[i].xy * (w[i].w * cos(dot(w[i].xy, u) + w[i].z)); vec4 q = w[i + ${COUNT}]; b += q.xy * (q.w * cos(dot(q.xy, u) + q.z)); }
      gl_FragColor = vec4(a, b); }`
}));

const c = h => ({ value: new THREE.Color(h) }), still = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1); still.needsUpdate = true;
const shared = { uWaves: { value: target.texture }, uTime: { value: 0 }, uPatch: { value: new THREE.Vector2(1 / set.PA, 1 / set.PB) }, uVar: { value: new THREE.Vector2(set.varA, set.varB) }, uSkyLo: { value: new THREE.Color() }, uSkyHi: { value: new THREE.Color() },
  uSeaA: c('#8ccac6'), uSeaB: c('#33809c'), uLakeA: c('#93c3b4'), uLakeB: c('#3d8490'), uRiver: c('#54857f') };
export const skyColours = (lo, hi) => { shared.uSkyLo.value = lo; shared.uSkyHi.value = hi; };
export function moveWater(renderer, t) { shared.uTime.value = t; pack(t); const old = renderer.getRenderTarget(); renderer.setRenderTarget(target); quad.render(renderer); renderer.setRenderTarget(old); }

const HEAD = /* glsl */ `
varying vec3 vW; uniform sampler2D uWaves, uFlow; uniform float uTime, uMetres; uniform vec2 uPatch, uVar; uniform vec3 uSkyLo, uSkyHi, uSeaA, uSeaB, uLakeA, uLakeB, uRiver;
float wet = 0.0, wVar = 0.0; vec2 wSlope = vec2(0.0);
const mat2 RA = mat2(0.6216, 0.7833, -0.7833, 0.6216), RB = mat2(-0.4161, 0.9093, -0.9093, -0.4161);
float wh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float wn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }
// Two copies, one turned and scaled, so the repeat does not show
void wv(vec2 p, vec2 dx, vec2 dy, out vec2 a, out vec2 b){
  a = (textureGrad(uWaves, p * uPatch.x, dx * uPatch.x, dy * uPatch.x).xy + textureGrad(uWaves, RA * p * (uPatch.x * 0.71) + 0.31, RA * dx * (uPatch.x * 0.71), RA * dy * (uPatch.x * 0.71)).xy * RA) * 0.7071;
  b = (textureGrad(uWaves, p * uPatch.y, dx * uPatch.y, dy * uPatch.y).zw + textureGrad(uWaves, RB * p * (uPatch.y * 0.71) + 0.63, RB * dx * (uPatch.y * 0.71), RB * dy * (uPatch.y * 0.71)).zw * RB) * 0.7071;
}
// Share of water within r metres
float wAround(vec2 uv, float r){
  float l = log2(max(1.0, float(textureSize(map, 0).x) * r / uMetres)), o = r / uMetres, s = 0.0; vec3 t;
  t = textureLod(map, uv + vec2(o, o * 0.4), l).rgb; s += t.b - t.r; t = textureLod(map, uv + vec2(-o * 0.4, o), l).rgb; s += t.b - t.r;
  t = textureLod(map, uv + vec2(-o, -o * 0.4), l).rgb; s += t.b - t.r; t = textureLod(map, uv + vec2(o * 0.4, -o), l).rgb; s += t.b - t.r;
  return clamp((s * 0.25 + 0.19) / 0.46, 0.0, 1.0);
}`;
const COLOUR = /* glsl */ `#include <map_fragment>
{ vec2 p = vW.xz, dx = dFdx(p), dy = dFdy(p); wet = smoothstep(0.10, 0.20, sampledDiffuseColor.b - sampledDiffuseColor.r);
  if (wet > 0.0) {
    float sea = 1.0 - smoothstep(1.0, 4.0, vW.y), foot = max(length(dx), length(dy)) + 1.0e-4, run = 0.0; vec2 a, b;
    #ifdef NEAR
      vec3 fl = texture(uFlow, vMapUv).rgb; run = fl.b; vec2 v = (fl.rg * 2.0 - 1.0) * run * 1.3;
      if (run > 0.02) { // running water: two overlapping phases carry the ripples downstream
        float q = fract(uTime / 3.2), w = 1.0 - abs(1.0 - 2.0 * q), k = inversesqrt(w * w + (1.0 - w) * (1.0 - w)); vec2 a2, b2;
        wv(p - v * q * 3.2, dx, dy, a, b); wv(p - v * fract(q + 0.5) * 3.2 + 3.7, dx, dy, a2, b2); a = (a * w + a2 * (1.0 - w)) * k; b = (b * w + b2 * (1.0 - w)) * k;
      } else
    #endif
    wv(p, dx, dy, a, b);
    float gust = mix(0.45, 1.3, smoothstep(0.25, 0.75, wn((p - uTime * vec2(1.9, 1.3)) * 0.0045) * 0.65 + wn((p - uTime * vec2(2.3, 1.6)) * 0.017) * 0.35));
    vec2 amp = mix(mix(vec2(0.4, 0.75), vec2(1.0), sea), vec2(0.15, 1.1), run) * vec2(1.0, gust);
    vec2 keep = 1.0 - smoothstep(vec2(3.5, 0.08), vec2(11.0, 0.4), vec2(foot)); // where many repeats would fit in view, waves become roughness
    wSlope = a * amp.x * keep.x + b * amp.y * keep.y;
    vec2 lost = max(clamp((log2(foot * uPatch * 256.0) - 0.5) / 4.4, 0.0, 1.0), 1.0 - keep * keep); wVar = 0.0004 + dot(uVar * amp * amp, lost);
    float t1 = wAround(vMapUv, 14.0), deep = smoothstep(0.5, 1.0, t1) * 0.4 + smoothstep(0.55, 1.0, wAround(vMapUv, 70.0)) * 0.6;
    vec3 wc = mix(mix(uLakeA, uLakeB, deep), mix(uSeaA, uSeaB, deep), sea); wc = mix(wc, uRiver, run * 0.85);
    #ifdef NEAR // a narrow band of surf that comes and goes
      float f = wn(p * 0.45 + a * 3.0 + uTime * 0.12) * 0.5 + wn(RA * p * 1.3 + b * 2.0 - uTime * 0.2) * 0.32 + wn(RB * p * 3.7) * 0.18, tide = 0.5 + 0.5 * sin(uTime * 0.75 + wn(p * 0.03) * 9.0);
      float foam = (1.0 - smoothstep(0.5, 0.66 + tide * 0.10, t1)) * smoothstep(0.35, 0.62, f) * mix(0.25, 0.85, sea) * (1.0 - run) * (1.0 - smoothstep(0.8, 3.0, foot)); wc = mix(wc, vec3(0.86, 0.89, 0.88), foam); wVar += foam * 0.1;
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, wc, wet);
  } }`;
const LIGHT = /* glsl */ `if (wet > 0.0) {
  vec3 V = normalize(cameraPosition - vW), n = normalize(vec3(-wSlope.x, 1.0, -wSlope.y)), R = reflect(-V, n); float s = sqrt(wVar), x = 1.0 - clamp(dot(n, V), 0.0, 1.0);
  float F = 0.02 + 0.98 * pow(x, 5.0 * exp(-2.69 * s)) / (1.0 + 22.7 * pow(s, 1.5)); // sky seen in a rough surface (Bruneton 2010)
  outgoingLight = mix(outgoingLight, mix(uSkyLo, uSkyHi, smoothstep(0.02, 0.55, abs(R.y) + s * 0.4)), F * wet);
}
#include <opaque_fragment>`;
// metres: how wide the picture is on the ground. near: with surf and running water. flow: from flowMap, or nothing
export function wear(material, metres, near = false, flow = null) {
  if (near) material.defines = { ...material.defines, NEAR: '' };
  material.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared, { uFlow: { value: flow || still }, uMetres: { value: metres } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + HEAD).replace('#include <map_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, clamp(pow(wVar, 0.25), 0.1, 0.7), wet);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (wet > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(-wSlope.x, 1.0, -wSlope.y, 0.0)).xyz), wet));')
      .replace('#include <opaque_fragment>', LIGHT);
  };
  return material;
}
export const hasWater = cell => !cell.grey && (cell.a.some(a => a[0] === 7) || cell.l.some(l => l[0] >= 80));
// Which way rivers run: red and green are the direction, blue where there is a current. Map data draws rivers downstream.
export function flowMap(cell, U, metres) {
  const rivers = cell.l.filter(l => l[0] >= 80); if (!rivers.length) return null;
  const S = 256, k = S / U, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'); g.fillStyle = 'rgb(128,128,0)'; g.fillRect(0, 0, S, S); g.lineCap = 'round'; g.filter = 'blur(1.5px)';
  for (const [w, r] of rivers) for (let i = 0; i + 3 < r.length; i += 2) {
    const dx = r[i + 2] - r[i], dy = r[i + 3] - r[i + 1], l = Math.hypot(dx, dy); if (!l) continue;
    g.strokeStyle = `rgb(${Math.round(128 + (dx / l) * 127)},${Math.round(128 + (dy / l) * 127)},255)`; g.lineWidth = (Math.max(w / 10 + 16, 40) / metres) * S; g.beginPath(); g.moveTo(r[i] * k, r[i + 1] * k); g.lineTo(r[i + 2] * k, r[i + 3] * k); g.stroke();
  }
  const t = new THREE.CanvasTexture(cv); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t;
}
