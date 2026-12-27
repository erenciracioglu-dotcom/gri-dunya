// A small hatchback. Origin on the road between the wheels, nose towards -z.
import * as THREE from 'three';
export function makeCar() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const mat = (color, roughness = 0.45, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const paint = mat('#a94c2f', 0.35, 0.25), glass = mat('#1d2529', 0.12, 0.4), dark = mat('#26282a', 0.8, 0);
  const side = (pts, width, m, bevel) => { // side profile (z, y) pushed out to a width
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const e = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6 });
    e.translate(0, 0, -(width - bevel * 2) / 2); e.rotateY(-Math.PI / 2); // profile x becomes z
    const o = new THREE.Mesh(e, m); body.add(o); return o;
  };
  side([[-1.92, 0.36], [-1.95, 0.62], [-1.78, 0.78], [-0.95, 0.92], [1.75, 0.96], [1.92, 0.8], [1.9, 0.36]], 1.72, paint, 0.07);
  side([[-0.92, 0.92], [-0.28, 1.4], [1.1, 1.42], [1.72, 0.96]], 1.5, glass, 0.05);
  side([[-0.2, 1.4], [-0.12, 1.47], [1.02, 1.48], [1.14, 1.41]], 1.44, paint, 0.03);
  const box = (w, h, d, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); body.add(o); return o; };
  box(0.07, 0.5, 0.07, 0.75, 1.17, 0.45, paint); box(0.07, 0.5, 0.07, -0.75, 1.17, 0.45, paint);
  box(1.6, 0.14, 0.1, 0, 0.42, -1.99, dark); box(1.6, 0.14, 0.1, 0, 0.42, 1.95, dark);
  const lamp = new THREE.MeshStandardMaterial({ color: '#f4f1e4', emissive: '#fff0cc', emissiveIntensity: 0.25 }), tail = new THREE.MeshStandardMaterial({ color: '#7c1712', emissive: '#ff2a1c', emissiveIntensity: 0.15 });
  for (const s of [-1, 1]) { box(0.34, 0.13, 0.08, s * 0.62, 0.68, -1.99, lamp); box(0.3, 0.15, 0.08, s * 0.66, 0.76, 1.96, tail); box(0.16, 0.1, 0.12, s * 0.97, 1.0, -0.55, paint); }
  const wheels = [], tyre = new THREE.CylinderGeometry(0.32, 0.32, 0.21, 22).rotateZ(Math.PI / 2), hub = new THREE.CylinderGeometry(0.19, 0.19, 0.22, 8).rotateZ(Math.PI / 2), rim = mat('#b9bcbc', 0.4, 0.6);
  for (const [x, z] of [[-0.8, -1.25], [0.8, -1.25], [-0.8, 1.22], [0.8, 1.22]]) {
    const turn = new THREE.Group(), roll = new THREE.Group(); roll.add(new THREE.Mesh(tyre, dark), new THREE.Mesh(hub, rim)); turn.add(roll); turn.position.set(x, 0.32, z); g.add(turn); wheels.push({ turn, roll, front: z < 0 });
  }
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const q = c.getContext('2d'); q.filter = 'blur(7px)'; q.fillStyle = '#000'; q.fillRect(14, 14, 36, 100);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 5.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  blob.position.y = 0.05; g.add(blob);
  g.rotation.order = 'YXZ';
  return { group: g, body, wheels, lamp, tail };
}
