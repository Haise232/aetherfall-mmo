import * as THREE from "three";

// Foco elemental en la punta del arma de los magos de escuela: cada elemento se reconoce de lejos por lo que lleva
// en la mano. Todo aditivo o emisivo (sin luces reales) y con geometrías y materiales compartidos entre personajes.
//  · fuego: llama viva que se retuerce sobre una brasa
//  · hielo: cristal alargado con esquirlas alrededor
//  · rayo:  núcleo blanco con arcos eléctricos que saltan
//  · agua:  orbe de agua con un anillo que gira y una gota en órbita
export type FocusElement = "fire" | "frost" | "lightning" | "water";
export interface Focus { root: THREE.Group; update(dt: number): void; dispose(): void }

const add = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
const M = {
  emberCore: new THREE.MeshBasicMaterial({ color: 0xffe2a0 }),
  flameOut: add(0xff5a10, 0.75), flameIn: add(0xffb347, 0.85), fireGlow: add(0xff7a2a, 0.25),
  ice: new THREE.MeshStandardMaterial({ color: 0xbfe9ff, emissive: 0x4aa8f0, emissiveIntensity: 0.7, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.88, flatShading: true }),
  iceGlow: add(0x9fdcff, 0.22),
  boltCore: new THREE.MeshBasicMaterial({ color: 0xffffff }), boltGlow: add(0xfff07a, 0.35), arc: new THREE.LineBasicMaterial({ color: 0xfff6b0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  water: new THREE.MeshStandardMaterial({ color: 0x3cc8e8, emissive: 0x1f8fb8, emissiveIntensity: 0.55, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.72 }),
  waterRing: add(0x9ff0ff, 0.55), waterGlow: add(0x3cc8ff, 0.2), drop: new THREE.MeshBasicMaterial({ color: 0xd8fbff }),
};
const G = {
  flame: (() => { const g = new THREE.ConeGeometry(1, 2.4, 7, 1, true); g.translate(0, 1.2, 0); return g; })(),
  ball: new THREE.IcosahedronGeometry(1, 1), glow: new THREE.SphereGeometry(1, 12, 8),
  crystal: (() => { const g = new THREE.OctahedronGeometry(1, 0); g.scale(0.55, 1.6, 0.55); return g; })(),
  shard: (() => { const g = new THREE.OctahedronGeometry(1, 0); g.scale(0.3, 0.9, 0.3); return g; })(),
  ring: new THREE.TorusGeometry(1.25, 0.12, 6, 28),
};
for (const m of Object.values(M)) m.userData.shared = true;

/** `size`: radio del foco en las unidades de la malla del arma. */
export function buildFocus(el: FocusElement, size: number): Focus {
  const root = new THREE.Group(); root.scale.setScalar(size);
  let t = Math.random() * 10;
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, s = 1, y = 0) => { const o = new THREE.Mesh(g, m); o.scale.setScalar(s); o.position.y = y; o.frustumCulled = false; root.add(o); return o; };
  if (el === "fire") {
    mesh(G.ball, M.emberCore, 0.45, 0.3);
    const outer = [0, 1, 2].map(i => { const f = mesh(G.flame, M.flameOut, 0.6, 0.1); f.rotation.y = i * 2.1; return f; });
    const inner = mesh(G.flame, M.flameIn, 0.38, 0.15), glow = mesh(G.glow, M.fireGlow, 1.6, 0.6);
    return { root, dispose() { root.removeFromParent(); }, update(dt) {
      t += dt;
      outer.forEach((f, i) => { const k = t * 9 + i * 2; f.scale.set(0.55 + Math.sin(k) * 0.08, 0.55 + Math.sin(k * 1.7) * 0.18 + 0.12, 0.55 + Math.cos(k) * 0.08); f.rotation.z = Math.sin(t * 5 + i) * 0.18; f.rotation.y += dt * 2; });
      inner.scale.set(0.38, 0.4 + Math.sin(t * 13) * 0.1, 0.38); glow.scale.setScalar(1.5 + Math.sin(t * 7) * 0.15);
    } };
  }
  if (el === "frost") {
    const c = mesh(G.crystal, M.ice, 1, 1.4);
    const shards = [0, 1, 2, 3].map(i => { const s = mesh(G.shard, M.ice, 0.55, 1.1); s.userData.a = (i * Math.PI) / 2; return s; });
    const glow = mesh(G.glow, M.iceGlow, 1.9, 1.3);
    return { root, dispose() { root.removeFromParent(); }, update(dt) {
      t += dt; c.rotation.y += dt * 0.6;
      shards.forEach(s => { const a = s.userData.a + t * 0.8; s.position.set(Math.cos(a) * 1.1, 1.1 + Math.sin(t * 2 + s.userData.a) * 0.2, Math.sin(a) * 1.1); s.rotation.set(Math.cos(a) * 0.5, -a, Math.sin(a) * 0.5); });
      glow.scale.setScalar(1.8 + Math.sin(t * 2.5) * 0.12);
    } };
  }
  if (el === "lightning") {
    mesh(G.ball, M.boltCore, 0.42, 0.5); const glow = mesh(G.glow, M.boltGlow, 1.3, 0.5);
    const N = 3, SEG = 6, pos = new Float32Array(N * SEG * 2 * 3), geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); const arcs = new THREE.LineSegments(geo, M.arc); arcs.frustumCulled = false; root.add(arcs);
    let next = 0;
    const jolt = () => {
      let j = 0;
      for (let a = 0; a < N; a++) {
        const ang = Math.random() * Math.PI * 2, len = 1.2 + Math.random() * 1.4, dx = Math.cos(ang), dz = Math.sin(ang), dy = Math.random() * 1.2 - 0.3;
        let px = 0, py = 0.5, pz = 0;
        for (let s = 1; s <= SEG; s++) {
          const k = s / SEG, nx = dx * len * k + (Math.random() - 0.5) * 0.5, ny = 0.5 + dy * len * k + (Math.random() - 0.5) * 0.5, nz = dz * len * k + (Math.random() - 0.5) * 0.5;
          pos.set([px, py, pz, nx, ny, nz], j); j += 6; px = nx; py = ny; pz = nz;
        }
      }
      geo.attributes.position!.needsUpdate = true;
    };
    return { root, dispose() { root.removeFromParent(); geo.dispose(); }, update(dt) {
      t += dt; next -= dt;
      if (next <= 0) { jolt(); next = 0.05 + Math.random() * 0.12; arcs.visible = Math.random() < 0.8; }
      glow.scale.setScalar(1.2 + Math.random() * 0.35);
    } };
  }
  const orb = mesh(G.ball, M.water, 0.85, 0.9), ring = mesh(G.ring, M.waterRing, 1, 0.9), glow = mesh(G.glow, M.waterGlow, 1.7, 0.9), drop = mesh(G.ball, M.drop, 0.16, 0.9);
  return { root, dispose() { root.removeFromParent(); }, update(dt) {
    t += dt; orb.scale.set(0.85 + Math.sin(t * 3) * 0.05, 0.85 + Math.cos(t * 3) * 0.05, 0.85);
    ring.rotation.set(Math.PI / 2 + Math.sin(t * 1.3) * 0.5, t * 1.2, Math.cos(t) * 0.4);
    drop.position.set(Math.cos(t * 2.4) * 1.5, 0.9 + Math.sin(t * 4.8) * 0.3, Math.sin(t * 2.4) * 1.5); glow.scale.setScalar(1.6 + Math.sin(t * 2) * 0.1);
  } };
}

/** Punta del arma (en el marco de su malla): el extremo de su eje más largo más alejado de la empuñadura. */
export function weaponTip(mesh: THREE.Mesh): { tip: THREE.Vector3; dir: THREE.Vector3; len: number } {
  const g = mesh.geometry; if (!g.boundingBox) g.computeBoundingBox();
  const b = g.boundingBox!, size = b.getSize(new THREE.Vector3()), ax = size.x >= size.y && size.x >= size.z ? "x" : size.y >= size.z ? "y" : "z";
  const tip = b.getCenter(new THREE.Vector3()), hi = b.max[ax], lo = b.min[ax];
  const up = Math.abs(hi) >= Math.abs(lo); tip[ax] = up ? hi : lo;
  const dir = new THREE.Vector3(); dir[ax] = up ? 1 : -1;
  return { tip, dir, len: size[ax] };
}
