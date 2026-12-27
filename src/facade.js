// What makes a plain block look lived in, drawn on the wall itself: window frames, curtains, balconies, shop fronts, roof tiles.
// None of it is measured. It is decoration on real footprints, and the card of a building says so.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SHOP = 1, BALCONY = 2, TILES = 4, METAL = 8, FLAT = 16; // one number per vertex says what a surface is
export const night = { value: 0 };
export const buildingMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
buildingMaterial.onBeforeCompile = s => {
  s.uniforms.uNight = night;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 win; attribute float face; varying vec4 vWin; varying float vFace; varying vec3 vAt, vUpN;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = win; vFace = face; vAt = position; vUpN = normal;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec4 vWin; varying float vFace; varying vec3 vAt, vUpN; uniform float uNight; vec3 gLit;
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float dn(float hi, float lo, float x){ return 1.0 - smoothstep(lo, hi, x); }
      float inBox(vec2 f, vec2 lo, vec2 hi, vec2 w){ vec2 e = smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f)); return e.x * e.y; }
      vec3 paint(float h){ return h < 0.2 ? vec3(0.42, 0.06, 0.05) : h < 0.4 ? vec3(0.05, 0.16, 0.30) : h < 0.55 ? vec3(0.06, 0.22, 0.13) : h < 0.7 ? vec3(0.58, 0.36, 0.07) : h < 0.85 ? vec3(0.62, 0.60, 0.55) : vec3(0.10, 0.10, 0.12); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      gLit = vec3(0.0); int F = int(vFace + 0.5);
      if (vWin.z > 0.0) {
        float fl = vWin.y / 3.0; vec2 q = vec2(vWin.x, fl), f = fract(q), w = fwidth(q) + 1e-4, id = floor(q); float px = max(w.x, w.y), near = 1.0 - smoothstep(0.05, 0.22, px);
        float on = step(0.0, vWin.y) * step((id.y + 1.0) * 3.0, vWin.z + 0.5), sd = floor(vWin.w * 97.0), r = h21(id + sd), r2 = h21(id * 1.7 + sd + 3.1), column = h21(vec2(id.x, sd) + 7.3), house = h21(vec2(sd, 11.7));
        bool shop = (F & 1) != 0 && id.y == 0.0, balc = (F & 2) != 0 && id.y > 0.0 && column < 0.5; vec2 lo = vec2(0.24, 0.30), hi = vec2(0.76, 0.80); float mean = 0.26;
        if (balc) { lo = vec2(0.13, 0.04); hi = vec2(0.87, 0.78); mean = 0.42; } if (shop) { lo = vec2(0.05, 0.05); hi = vec2(0.95, 0.66); mean = 0.5; }
        float m = mix(inBox(f, lo, hi, w), mean, smoothstep(0.35, 0.9, px)) * on; vec3 wall = diffuseColor.rgb;
        wall *= 1.0 - 0.10 * near * dn(0.03, 0.0, abs(f.y - 0.5) - 0.47); // a line at each floor
        wall *= 1.0 - 0.13 * near * on * smoothstep(lo.x, lo.x + 0.1, f.x) * dn(hi.x, hi.x - 0.1, f.x) * smoothstep(lo.y - 0.22 - r * 0.1, lo.y, f.y) * step(f.y, lo.y) * step(0.4, r2); // streaks under the sills
        if (!shop) wall = mix(wall, vec3(0.80, 0.78, 0.74), 0.75 * near * on * max(0.0, inBox(f, lo - vec2(0.03, 0.035), hi + vec2(0.03, 0.02), w) - m));
        vec3 glass = vec3(0.07, 0.10, 0.13) + vec3(0.10, 0.13, 0.15) * f.y * near + r * 0.04; // a little sky in the upper part
        float cur = shop ? 0.0 : near * step(r2, 0.55) * (r < 0.5 ? dn(0.03, 0.0, abs(f.x - 0.5) * -1.0 + 0.13 + r * 0.1) : step(hi.y - 0.16 - r2 * 0.3, f.y)); glass = mix(glass, vec3(0.50, 0.47, 0.41), cur * 0.6);
        float bar = shop ? 0.0 : near * dn(0.018 + w.x, 0.010, abs(f.x - 0.5)); glass = mix(glass, vec3(0.62), bar * 0.8);
        float lit = shop ? step(0.18, r) : step(0.52, r); vec3 c = mix(wall, glass, m * 0.88); // every room has its own lamp: some warm, some white, brighter towards the ceiling
        float lamp = h21(id * 2.3 + sd + 5.7); gLit = mix(vec3(1.0, 0.56, 0.22), vec3(0.92, 0.80, 0.58), smoothstep(0.45, 0.95, lamp)) * m * lit * (shop ? mix(0.6, 0.34 + 0.55 * f.y, near) : (0.30 + 0.60 * fract(lamp * 7.3)) * mix(1.0, 0.70 + 0.55 * f.y, near)) * (1.0 - cur * 0.5) * (1.0 - bar);
        if (shop) {
          float two = floor(id.x / 2.0), sh = h21(vec2(two, sd) + 1.9); vec3 col = paint(sh); float sx = fract(q.x / 2.0);
          float post = near * dn(0.012 + w.x, 0.006, min(abs(f.x - 0.35), abs(f.x - 0.66))) * m; c = mix(c, vec3(0.35), post * 0.8); gLit *= 1.0 - post;
          float goods = near * m * step(f.y, 0.20 + 0.14 * h21(floor(vec2(q.x * 9.0, sd)))); c = mix(c, paint(h21(floor(vec2(q.x * 9.0, sd + 5.0)))) * 0.7 + 0.08, goods * 0.6); gLit = mix(gLit, gLit * 0.25 + paint(h21(floor(vec2(q.x * 9.0, sd + 5.0)))) * lit * 0.35, goods);
          float sign = inBox(vec2(sx, f.y), vec2(0.03, 0.72), vec2(0.97, 0.93), vec2(w.x * 0.5, w.y)) * mix(1.0, 0.5, 1.0 - near); c = mix(c, col, sign);
          float words = near * sign * inBox(vec2(sx, f.y), vec2(0.18 + sh * 0.1, 0.785), vec2(0.82 - sh * 0.15, 0.865), w) * step(0.30, h21(floor(vec2(q.x * 14.0, sd)))); c = mix(c, vec3(0.88, 0.86, 0.80), words * 0.85); gLit = mix(gLit, col * 0.5 + words * 0.7, sign);
          if (h21(vec2(two, sd) + 8.8) < 0.45) { // awning, with its shadow on the glass
            float aw = inBox(f, vec2(-1.0, 0.56), vec2(2.0, 0.73), w); c *= 1.0 - 0.45 * near * inBox(f, vec2(-1.0, 0.40), vec2(2.0, 0.56), vec2(w.x, 0.06)); c = mix(c, mix(col * 1.15, vec3(0.80, 0.78, 0.72), smoothstep(0.42, 0.58, abs(fract(q.x * 5.0) - 0.5) * 2.0) * near + 0.4 * (1.0 - near)) * (0.72 + 0.4 * (f.y - 0.56) / 0.17), aw); gLit *= 1.0 - aw;
          }
        }
        if ((F & 2) != 0 && on > 0.0) {
          float bx = inBox(vec2(f.x, 0.5), vec2(0.04, 0.0), vec2(0.96, 1.0), vec2(w.x, 0.01));
          if (balc) { // slab, then a railing or a solid parapet
            float rail = inBox(f, vec2(0.05, 0.05), vec2(0.95, 0.37), w), bars = house < 0.55 ? mix(smoothstep(0.55, 0.75, abs(fract(q.x * 21.0) - 0.5) * 2.0), 0.35, smoothstep(0.004, 0.02, w.x)) : 1.0; bars = max(bars, step(0.335, f.y)); vec3 rc = house < 0.55 ? vec3(0.13) : diffuseColor.rgb * 0.90;
            c = mix(c, rc, rail * bars * mix(0.6, 1.0, near)); gLit *= 1.0 - rail * bars; c = mix(c, vec3(0.70, 0.68, 0.64), bx * inBox(vec2(0.5, f.y), vec2(0.0, -0.2), vec2(1.0, 0.055), vec2(0.01, w.y)));
          }
          if (column < 0.5 && (id.y + 2.0) * 3.0 <= vWin.z + 0.5) c *= 1.0 - 0.5 * near * bx * smoothstep(0.78, 0.99, f.y); // shadow of the balcony above
        }
        if (!shop && !balc && r2 > 0.84 && house > 0.35) { // air conditioner beside the window
          float ac = near * on * inBox(f, vec2(0.79, 0.12), vec2(0.97, 0.27), w); c = mix(c, vec3(0.72), ac); c = mix(c, vec3(0.25), ac * dn(0.055, 0.045, length((f - vec2(0.86, 0.195)) * vec2(0.97, 1.0))));
        }
        diffuseColor.rgb = c;
      } else if ((F & 8) != 0) { // sheet metal
        float x = vWin.x * 2.9 / 0.45; diffuseColor.rgb *= 1.0 - 0.16 * (0.5 + 0.5 * sin(x * 6.2832)) * (1.0 - smoothstep(0.15, 0.5, fwidth(x)));
      } else if ((F & 4) != 0) { // tiles: rows follow the slope, columns run down it
        vec2 t = normalize(vec2(vUpN.z, -vUpN.x) + 1e-5), g = vec2(dot(vAt.xz, t) / 0.32, vAt.y / max(0.12, length(vUpN.xz)) / 0.42), gw = fwidth(g); float k = 1.0 - smoothstep(0.2, 0.6, max(gw.x, gw.y)), row = fract(g.y);
        float tone = h21(floor(g) + 2.0); diffuseColor.rgb *= mix(1.0, (0.78 + 0.26 * sin(fract(g.x) * 3.1416)) * mix(0.72, 1.06, smoothstep(0.0, 0.22, row)) * (0.90 + 0.2 * tone), k);
        diffuseColor.rgb *= 0.93 + 0.14 * h21(floor(vAt.xz / 1.7) + 9.0) * (1.0 - smoothstep(0.3, 1.2, fwidth(vAt.x) + fwidth(vAt.z)));
      }
      if (vWin.y < 0.0) { // foundation on the low side of a slope
        float k = 1.0 - smoothstep(0.1, 0.4, fwidth(vWin.y)), row = vWin.y / 0.4, col = vWin.x * 2.9 / 0.8 + 0.5 * mod(floor(row), 2.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))), 0.7) * 0.72;
        diffuseColor.rgb *= mix(1.0, (0.88 + 0.2 * h21(floor(vec2(col, row)) + 4.0)) * (fract(row) < 0.09 || fract(col) < 0.045 ? 0.8 : 1.0), k); }
      diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(-0.5, 5.0, vWin.y));`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gLit * uNight * 1.15;');
};

/* ---------- Things that stand on roofs. A few small models, copied by the graphics card. South is +z. ---------- */
const tint = (g, hex) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); const c = new THREE.Color(hex), n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3)); return g; };
const box = (w, h, d, x, y, z, hex, rx = 0) => tint(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), hex);
const KIT = [
  // Solar water heater: two collectors and the tank
  mergeGeometries([box(0.95, 0.08, 1.9, -0.52, 0.85, 0.2, '#1c2a3a', 0.72), box(0.95, 0.08, 1.9, 0.52, 0.85, 0.2, '#1c2a3a', 0.72), box(2.06, 0.05, 1.98, 0, 0.80, 0.19, '#c9cccb', 0.72), tint(new THREE.CylinderGeometry(0.29, 0.29, 2.1, 10).rotateZ(Math.PI / 2).translate(0, 1.72, -0.72), '#e6e7e5'), box(0.06, 1.7, 0.06, -0.9, 0.7, -0.75, '#8a8d8e'), box(0.06, 1.7, 0.06, 0.9, 0.7, -0.75, '#8a8d8e')]),
  // Satellite dish, turned to the south-south-east like most in Türkiye (42° E)
  mergeGeometries([tint(new THREE.SphereGeometry(0.62, 12, 5, 0, Math.PI * 2, 0, 0.75).scale(1, 0.55, 1).rotateX(-2.21).rotateY(0.35).translate(0, 0.85, 0.1), '#dcdddb'), tint(new THREE.SphereGeometry(0.61, 12, 5, 0, Math.PI * 2, 0, 0.75).scale(-1, 0.55, 1).rotateX(-2.21).rotateY(0.35).translate(0, 0.85, 0.1), '#b9bbb9'), box(0.05, 0.9, 0.05, 0, 0.4, 0, '#777a7b')]),
  // Chimney
  mergeGeometries([box(0.55, 1.5, 0.55, 0, 0.35, 0, '#b98a72'), box(0.7, 0.09, 0.7, 0, 1.13, 0, '#cfc8bb'), box(0.42, 0.22, 0.42, 0, 1.28, 0, '#6b5a50')]),
  // Stair head on a flat roof
  mergeGeometries([box(3.1, 2.5, 3.6, 0, 1.25, 0, '#dcd5c6'), box(3.5, 0.16, 4, 0, 2.55, 0, '#b9b2a6'), box(0.95, 2, 0.06, 0.4, 1, 1.81, '#6d665d')])
];
const kitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.FrontSide });
// list: [kind, x, y, z, turn, size]
export function roofKit(list) {
  const out = new THREE.Group(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  KIT.forEach((g, k) => { const l = list.filter(i => i[0] === k); if (!l.length) return; const m = new THREE.InstancedMesh(g, kitMat, l.length); l.forEach((i, n) => m.setMatrixAt(n, M.compose(p.set(i[1], i[2], i[3]), Q.setFromAxisAngle(Y, i[4]), s.setScalar(i[5])))); m.castShadow = m.receiveShadow = true; out.add(m); });
  return out;
}
