import * as THREE from "three";
import type { BoatId } from "@mmorpg/shared";

// Barcas procedurales: bote de remos, velero y carabela. El casco es una superficie abierta (se ve por dentro) con la
// borda que sube en proa y popa; lo que queda bajo el agua lo tapa el mar (opaco). `update` cabecea con las olas,
// rema o hincha la vela según la velocidad. La proa mira a +z (como los personajes).

export interface BoatModel {
  group: THREE.Group;
  /** Altura a la que va el jinete (sentado en el bote y el velero; de pie en la cubierta de la carabela). */
  seatY: number; seatZ: number; sits: boolean;
  /** Distancia de la popa al centro (para la estela). */
  stern: number;
  update(dt: number, t: number, speed: number): void;
  dispose(): void;
}

/** Casco: largo L, manga W, puntal D (bajo la borda), arrufo `sheer` (cuánto sube la borda en los extremos). */
function hullGeo(L: number, W: number, D: number, sheer: number, paint: number, wood: number, stripe: number) {
  const nu = 28, nv = 14, pos: number[] = [], col: number[] = [], idx: number[] = [];
  const cP = new THREE.Color(paint), cW = new THREE.Color(wood), cS = new THREE.Color(stripe), c = new THREE.Color();
  for (let i = 0; i <= nu; i++) {
    const u = i / nu, z = (u - 0.5) * L;
    // manga: proa afilada (+z), popa más llena
    const k = u > 0.5 ? Math.cos(((u - 0.5) / 0.5) * Math.PI / 2) ** 0.85 : Math.cos(((0.5 - u) / 0.5) * Math.PI / 2) ** 0.45 * 0.92 + 0.08;
    const half = (W / 2) * Math.max(0.02, k);
    const top = sheer * (Math.abs(u - 0.5) * 2) ** 2.2; // la borda sube hacia los extremos
    const deep = D * Math.max(0.15, Math.min(1, k * 1.25));
    for (let j = 0; j <= nv; j++) {
      const v = (j / nv) * 2 - 1, x = v * half, y = top - deep * (1 - v * v) ** 0.6;
      pos.push(x, y, z);
      const edge = 1 - Math.abs(v);
      c.copy(cP).lerp(cW, THREE.MathUtils.smoothstep(edge, 0.25, 0.6)); if (edge < 0.09) c.copy(cS);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * (nv + 1) + j, b = a + nv + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** Vela: plano con comba (se hincha hacia +z según `fill`). */
function sailGeo(w: number, h: number, tri: boolean) {
  const g = new THREE.PlaneGeometry(w, h, 8, 8), p = g.attributes.position!;
  if (tri) for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = (y + h / 2) / h; p.setX(i, (p.getX(i) + w / 2) * (1 - k * 0.92) - w / 2); }
  g.userData.base = Float32Array.from(p.array as Float32Array);
  return g;
}
function billow(g: THREE.BufferGeometry, w: number, h: number, fill: number, t: number) {
  const p = g.attributes.position!, base = g.userData.base as Float32Array;
  for (let i = 0; i < p.count; i++) {
    const x = base[i * 3]!, y = base[i * 3 + 1]!, kx = 1 - ((x / (w / 2)) ** 2), ky = 1 - ((y / (h / 2)) ** 2);
    p.setZ(i, Math.max(0, kx) * Math.max(0, ky) * (0.25 + fill * 0.75) * w * 0.18 + Math.sin(t * 6 + y * 2) * 0.02 * (1 - fill));
  }
  p.needsUpdate = true; g.computeVertexNormals();
}

const std = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...extra });

export function createBoat(kind: BoatId | "skiff"): BoatModel {
  const group = new THREE.Group(), inner = new THREE.Group(); group.add(inner);
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, flatShading: true });
  const wood = std(0x7a5634), dark = std(0x4a3320), cloth = std(0xf1ead8, { side: THREE.DoubleSide, flatShading: false }), rope = std(0xb59a6a);
  const add = (m: THREE.Object3D, parent: THREE.Object3D = inner) => { parent.add(m); m.traverse(o => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } }); return m; };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return add(m, parent); };
  const cyl = (r0: number, r1: number, h: number, mat: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 8), mat); m.position.set(x, y, z); return add(m, parent); };
  const sails: { g: THREE.BufferGeometry; w: number; h: number }[] = [];
  const oars: THREE.Object3D[] = [];
  let seatY = 0.25, seatZ = 0, sits = true, stern = 2, bobK = 1;

  if (kind === "rowboat" || kind === "skiff") {
    const L = 4.2, W = 1.55;
    add(new THREE.Mesh(hullGeo(L, W, 0.75, 0.35, kind === "skiff" ? 0x6b8a9a : 0x2f6f8f, 0x8a6a42, 0xe8dcc0), hullMat)).position.y = 0.4;
    for (const z of [-0.9, 0.2, 1.1]) box(W * (z > 0.8 ? 0.62 : 0.86), 0.06, 0.32, wood, 0, 0.16, z);
    box(0.06, 0.06, L * 0.8, dark, 0, -0.18, 0.1); // quilla interior
    for (const s of [-1, 1]) { // remos con su escálamo
      const piv = new THREE.Group(); piv.position.set(s * W * 0.46, 0.42, 0.15); inner.add(piv);
      const oar = new THREE.Group(); piv.add(oar);
      const shaft = cyl(0.03, 0.035, 2.6, wood, 0, 0, 0, oar); shaft.rotation.z = Math.PI / 2; shaft.position.x = s * 0.7;
      const blade = box(0.5, 0.03, 0.18, wood, s * 1.9, 0, 0, oar); void blade;
      oar.rotation.z = -s * 0.32;
      oars.push(piv);
    }
    seatY = 0.02; seatZ = -0.85; stern = 2.1; bobK = 1.2;
  } else if (kind === "sailboat") {
    const L = 6, W = 2.1;
    add(new THREE.Mesh(hullGeo(L, W, 0.95, 0.45, 0xe9e2d0, 0x9a7a52, 0x9b2f3d), hullMat)).position.y = 0.5;
    box(W * 0.8, 0.08, L * 0.42, wood, 0, 0.32, 0.55); // cubierta de proa
    box(W * 0.75, 0.06, 0.4, wood, 0, 0.2, -1.6);
    cyl(0.07, 0.09, 6.4, dark, 0, 3.4, 0.7); // mástil
    const boom = cyl(0.045, 0.045, 2.6, dark, 0, 1.25, -0.55); boom.rotation.x = Math.PI / 2;
    const sg = sailGeo(2.4, 4.6, true), sail = new THREE.Mesh(sg, cloth); sail.rotation.y = Math.PI / 2; sail.position.set(0, 3.6, -0.45); add(sail);
    sails.push({ g: sg, w: 2.4, h: 4.6 });
    const jg = sailGeo(1.5, 3.6, true), jib = new THREE.Mesh(jg, cloth); jib.rotation.y = -Math.PI / 2; jib.position.set(0, 3, 1.6); jib.scale.x = -1; add(jib);
    sails.push({ g: jg, w: 1.5, h: 3.6 });
    const flag = box(0.5, 0.3, 0.02, std(0x2f6f8f), 0, 6.75, 0.95); flag.rotation.y = Math.PI / 2;
    box(0.05, 0.9, 0.05, dark, 0, 0.75, -2.7); // caña del timón
    seatY = 0.18; seatZ = -1.6; stern = 3; bobK = 0.9;
  } else {
    const L = 11, W = 3.8;
    add(new THREE.Mesh(hullGeo(L, W, 1.8, 1.1, 0x5a3a22, 0x7a5634, 0xd9b13b), hullMat)).position.y = 1.1;
    box(W * 0.86, 0.12, L * 0.62, wood, 0, 0.95, -0.2); // cubierta
    box(W * 0.8, 1.4, 2.6, std(0x6b4a2b), 0, 1.7, -3.7); // castillo de popa
    box(W * 0.84, 0.12, 2.8, wood, 0, 2.45, -3.7);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) box(0.08, 0.5, 0.08, dark, s * W * 0.4, 2.75, -4.9 + k * 0.8); // barandilla
    box(W * 0.6, 0.9, 1.6, std(0x6b4a2b), 0, 1.4, 3.2); // castillo de proa
    const bow = cyl(0.06, 0.09, 3.6, dark, 0, 2.1, 5.6); bow.rotation.x = -1.05; // bauprés
    for (const [z, h] of [[1.4, 8.5], [-1.8, 7]] as const) {
      cyl(0.11, 0.15, h, dark, 0, 1 + h / 2, z);
      for (const [y, w, hh] of [[h * 0.55, 3.6, 2.6], [h * 0.88, 2.6, 1.6]] as const) {
        const yard = cyl(0.05, 0.05, w + 0.4, dark, 0, 1 + y + hh / 2, z); yard.rotation.z = Math.PI / 2;
        const sg = sailGeo(w, hh, false), m = new THREE.Mesh(sg, cloth); m.position.set(0, 1 + y, z + 0.1); add(m);
        sails.push({ g: sg, w, h: hh });
        if (y > h * 0.6) continue;
        const cross = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), std(0x9b2f3d, { side: THREE.DoubleSide })); cross.position.set(0, 1 + y, z + 0.4); cross.rotation.z = Math.PI / 4; add(cross);
      }
    }
    const flag = box(0.9, 0.5, 0.02, std(0x2c4a8a), 0, 10.2, 1.85); flag.rotation.y = Math.PI / 2;
    for (const s of [-1, 1]) { const st = cyl(0.015, 0.015, 7.5, rope, s * W * 0.45, 4.5, 0.4); st.rotation.x = 0.35; st.rotation.z = -s * 0.22; } // jarcias
    box(0.4, 0.4, 0.1, std(0xd9b13b), 0, 2.7, -2.38); // farol de popa
    seatY = 1.01; seatZ = -1.0; sits = false; stern = 5.6; bobK = 0.5;
  }

  let ph = Math.random() * 10, row = 0;
  return {
    group, seatY, seatZ, sits, stern,
    update(dt, t, speed) {
      const v = Math.min(1, speed / 9);
      inner.position.y = 0.04 + Math.sin(t * 1.4 + ph) * 0.05 * bobK;
      inner.rotation.z = Math.sin(t * 1.1 + ph) * 0.035 * bobK;
      inner.rotation.x = Math.sin(t * 0.9 + ph * 1.3) * 0.025 * bobK - v * 0.03;
      if (oars.length) {
        row += dt * (speed > 0.3 ? 4.2 : 0); const a = speed > 0.3 ? row : 0;
        oars.forEach((o, i) => { const s = i ? 1 : -1; o.rotation.y = s * Math.sin(a) * 0.55; o.rotation.x = 0; o.children[0]!.rotation.z = -s * (0.32 + Math.cos(a) * 0.12 * (speed > 0.3 ? 1 : 0)); });
      }
      for (const s of sails) billow(s.g, s.w, s.h, v, t + ph);
      ph += 0;
    },
    dispose() {
      group.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); } });
      hullMat.dispose(); wood.dispose(); dark.dispose(); cloth.dispose(); rope.dispose();
    },
  };
}
