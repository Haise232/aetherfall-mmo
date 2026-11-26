import * as THREE from "three";
import type { GatherKind } from "@mmorpg/shared";

// Herramientas de los oficios en la mano (procedurales, low-poly como los KayKit): caña de pescar con anillas, carrete
// y vara que se dobla; hoz; pico; cuchillo de desollar; y la cesta (en la otra mano al recoger hierbas, en la cadera al
// pescar). Se construyen en el marco del hueso `handslot` del esqueleto KayKit: el mango a lo largo de +Y con el puño
// en el origen y la cabeza (hoja, punta del pico) hacia +X, igual que las armas del modelo. Unidades del modelo
// (el personaje mide ~2,25; en el mundo va a escala 0,85).

const mat = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, ...o });
const M = {
  wood: mat(0x8a5a33), woodDark: mat(0x5e3b22), cork: mat(0xc9a06a, { roughness: 1 }), rod: mat(0x9c6b3c, { roughness: 0.6 }),
  metal: mat(0xbfc7cc, { metalness: 0.65, roughness: 0.35 }), blade: mat(0x8f989e, { metalness: 0.7, roughness: 0.3 }), steelDark: mat(0x6c7479, { metalness: 0.6, roughness: 0.45 }), brass: mat(0xc99a3e, { metalness: 0.7, roughness: 0.35 }),
  straw: mat(0xd2a95a, { roughness: 1 }), strawDark: mat(0xa77c39, { roughness: 1 }), leather: mat(0x6b3f26), cord: mat(0x3b2a1e),
  white: mat(0xf2efe6, { roughness: 0.6 }), herb: mat(0x4f8f3a), herb2: mat(0x6aa84a), fish: mat(0x8fa6b8, { metalness: 0.3, roughness: 0.4 }),
};
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; return o; };
const cyl = (r0: number, r1: number, h: number, seg = 6) => new THREE.CylinderGeometry(r1, r0, h, seg);

// ---------------------------------------------------------------------------------------------------------------
// Caña de pescar: N tramos encadenados (cada uno cuelga del anterior) para doblarla girando las juntas.
const ROD_SEG = 7, ROD_LEN = 2.55, ROD_BASE = 0.3;
export interface Rod extends THREE.Group {
  /** Dobla la vara: 0 recta; 1 bien cargada (pez tirando). `side` la dobla también de lado (-1..1). */
  bend(k: number, side?: number): void;
  /** Punta de la vara (de ahí sale el sedal). */
  tip: THREE.Object3D;
}
function buildRod(): Rod {
  const g = new THREE.Group() as Rod;
  // mango de corcho, tope y carrete (debajo de la vara: +X del marco, que con la caña en alto mira al suelo)
  const grip = mesh(cyl(0.05, 0.045, 0.42, 7), M.cork); grip.position.y = 0.02; g.add(grip);
  const cap = mesh(new THREE.SphereGeometry(0.06, 7, 5), M.woodDark); cap.position.y = -0.2; g.add(cap);
  const seat = mesh(cyl(0.04, 0.04, 0.12, 6), M.brass); seat.position.y = 0.28; g.add(seat);
  const reel = new THREE.Group(); reel.position.set(0.12, 0.28, 0); g.add(reel);
  const foot = mesh(new THREE.BoxGeometry(0.07, 0.08, 0.03), M.steelDark); foot.position.x = -0.06; reel.add(foot);
  const spool = mesh(cyl(0.085, 0.085, 0.06, 10).rotateX(Math.PI / 2), M.steelDark); reel.add(spool);
  const line = mesh(cyl(0.06, 0.06, 0.062, 10).rotateX(Math.PI / 2), M.white, false); reel.add(line);
  const crank = new THREE.Group(); crank.position.z = -0.045; reel.add(crank); // manivela del lado izquierdo (la mano libre)
  const arm = mesh(new THREE.BoxGeometry(0.11, 0.015, 0.02), M.brass); arm.position.x = 0.04; crank.add(arm);
  const knob = mesh(cyl(0.018, 0.018, 0.05, 6).rotateX(Math.PI / 2), M.woodDark); knob.position.set(0.09, 0, -0.03); crank.add(knob);
  g.userData.crank = crank;
  // vara en tramos, cada vez más fina, con anillas en las juntas (por el lado del carrete)
  const segs: THREE.Group[] = [];
  let parent: THREE.Object3D = g, y = ROD_BASE;
  const L = (ROD_LEN - ROD_BASE) / ROD_SEG;
  for (let i = 0; i < ROD_SEG; i++) {
    const s = new THREE.Group(); s.position.y = i === 0 ? y : L; parent.add(s); segs.push(s);
    const r0 = 0.03 * (1 - i / ROD_SEG) + 0.006, r1 = 0.03 * (1 - (i + 1) / ROD_SEG) + 0.006;
    const m = mesh(cyl(r0, r1, L, 5), i % 3 === 2 ? M.woodDark : M.rod); m.position.y = L / 2; s.add(m);
    if (i > 0) { // anilla
      const ring = mesh(new THREE.TorusGeometry(0.03 * (1 - i / ROD_SEG) + 0.012, 0.005, 4, 8).rotateY(Math.PI / 2), M.metal, false); ring.position.set(0.035, 0, 0); s.add(ring);
    }
    parent = s;
  }
  const tip = new THREE.Object3D(); tip.position.y = L; parent.add(tip);
  const tipRing = mesh(new THREE.TorusGeometry(0.012, 0.004, 4, 6), M.metal, false); tip.add(tipRing);
  g.tip = tip;
  g.bend = (k, side = 0) => {
    // curva de carga: casi nada en el mango, mucho en la punta (las juntas giran hacia el lado del carrete, +X: abajo)
    for (let i = 0; i < ROD_SEG; i++) { const f = Math.pow((i + 1) / ROD_SEG, 1.6); segs[i]!.rotation.set(side * k * 0.2 * f, 0, -k * 0.42 * f); }
  };
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Hoz: mango corto con virola y hoja en media luna (forma extruida, filo hacia dentro).
function buildSickle() {
  const g = new THREE.Group();
  const handle = mesh(cyl(0.04, 0.034, 0.46, 6), M.wood); handle.position.y = 0.0; g.add(handle);
  const pommel = mesh(new THREE.SphereGeometry(0.048, 6, 4), M.woodDark); pommel.position.y = -0.24; g.add(pommel);
  const ferrule = mesh(cyl(0.042, 0.042, 0.07, 6), M.steelDark); ferrule.position.y = 0.24; g.add(ferrule);
  const sh = new THREE.Shape();
  // media luna: arco exterior de R y arco interior de r desplazado (la hoja se afila hacia la punta)
  const R = 0.3, r = 0.25, cx = 0.07;
  sh.moveTo(0, 0); sh.absarc(R, 0, R, Math.PI, Math.PI * 0.08, true); sh.absarc(R + cx * 0.4, -0.02, r, Math.PI * 0.12, Math.PI * 0.96, false); sh.lineTo(0, 0);
  const blade = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 1, curveSegments: 10 }), M.blade);
  blade.position.set(-0.02, 0.27, -0.01); blade.rotation.z = 0.15; g.add(blade);
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Pico: mango largo y cabeza de hierro curva con punta y cincel.
function buildPickaxe() {
  const g = new THREE.Group();
  const handle = mesh(cyl(0.045, 0.038, 1.05, 6), M.wood); handle.position.y = 0.3; g.add(handle);
  const wrap = mesh(cyl(0.05, 0.05, 0.2, 6), M.leather); wrap.position.y = -0.08; g.add(wrap);
  const head = new THREE.Group(); head.position.y = 0.8; g.add(head);
  const eye = mesh(new THREE.BoxGeometry(0.13, 0.14, 0.11), M.steelDark); head.add(eye);
  // dos brazos ligeramente curvados hacia abajo: punta (+X) y cincel (-X)
  for (const s of [1, -1]) {
    const a = mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.22, 5).rotateZ(-s * Math.PI / 2), M.metal); a.position.set(s * 0.17, -0.01, 0); a.rotation.z = -s * 0.12; head.add(a);
    const tipG = s > 0 ? new THREE.ConeGeometry(0.04, 0.2, 5).rotateZ(-Math.PI / 2) : new THREE.BoxGeometry(0.16, 0.035, 0.09);
    const tip = mesh(tipG, M.metal); tip.position.set(s * 0.36, -0.05, 0); tip.rotation.z = -s * 0.3; head.add(tip);
  }
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Cuchillo de desollar: mango de cuero con remaches y hoja ancha y curva.
function buildKnife() {
  const g = new THREE.Group();
  const handle = mesh(new THREE.BoxGeometry(0.06, 0.24, 0.045), M.leather); handle.position.y = -0.02; g.add(handle);
  for (const y of [-0.08, 0.04]) { const r = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.05, 5).rotateX(Math.PI / 2), M.brass, false); r.position.y = y; g.add(r); }
  const guard = mesh(new THREE.BoxGeometry(0.09, 0.025, 0.055), M.steelDark); guard.position.y = 0.11; g.add(guard);
  const sh = new THREE.Shape();
  sh.moveTo(-0.028, 0); sh.lineTo(0.03, 0); sh.quadraticCurveTo(0.075, 0.2, 0.0, 0.36); sh.quadraticCurveTo(-0.02, 0.2, -0.028, 0);
  const blade = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.01, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 6 }), M.metal);
  blade.position.set(0, 0.12, -0.005); g.add(blade);
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Cesta de mimbre: cuerpo con franjas, borde y asa. `fill`: hierbas o peces que se ven dentro.
export interface Basket extends THREE.Group {
  /** Muestra `n` (0..1) de lo recogido dentro. */
  setFill(n: number): void;
}
export function buildBasket(kind: "herb" | "fish"): Basket {
  const g = new THREE.Group() as Basket;
  const body = new THREE.Group(); g.add(body);
  const H = kind === "fish" ? 0.3 : 0.26, R0 = kind === "fish" ? 0.15 : 0.15, R1 = kind === "fish" ? 0.2 : 0.24;
  const shell = mesh(new THREE.CylinderGeometry(R1, R0, H, 9, 3, true), M.straw); shell.material = M.straw.clone(); (shell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide; shell.position.y = -H / 2; body.add(shell);
  const bottom = mesh(new THREE.CircleGeometry(R0, 9).rotateX(Math.PI / 2), M.strawDark); bottom.position.y = -H; body.add(bottom);
  for (const f of [0.25, 0.6]) { const band = mesh(new THREE.TorusGeometry(R0 + (R1 - R0) * (1 - f) + 0.006, 0.012, 3, 9).rotateX(Math.PI / 2), M.strawDark, false); band.position.y = -H * f; body.add(band); }
  const rim = mesh(new THREE.TorusGeometry(R1, 0.022, 4, 9).rotateX(Math.PI / 2), M.strawDark); body.add(rim);
  if (kind === "herb") { // asa en arco
    const handle = mesh(new THREE.TorusGeometry(R1 * 0.95, 0.018, 4, 10, Math.PI), M.strawDark); handle.position.y = 0; g.add(handle);
    body.position.y = -R1 * 0.95; // se cuelga del asa: el origen es lo alto del arco
  } else { // nasa de pesca con tapa y correa
    const lid = mesh(new THREE.CylinderGeometry(R1 * 0.75, R1 + 0.01, 0.05, 9), M.strawDark); lid.position.set(0, 0.03, 0); lid.rotation.x = -0.35; body.add(lid);
    const strap = mesh(new THREE.BoxGeometry(0.04, 0.012, 0.36), M.leather, false); strap.position.set(0, -0.08, 0); body.add(strap);
  }
  // contenido
  const stuff: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const a = i * 2.3, r = (i % 3) * 0.05 + 0.04;
    const m = kind === "herb" ? mesh(new THREE.IcosahedronGeometry(0.07 + (i % 2) * 0.02, 0), i % 2 ? M.herb : M.herb2, false) : mesh(new THREE.ConeGeometry(0.045, 0.22, 5).rotateX(Math.PI / 2), M.fish, false);
    m.position.set(Math.cos(a) * r, -0.04 + (i % 2) * 0.03, Math.sin(a) * r); if (kind === "fish") m.rotation.set(0.9, a, 0);
    m.visible = false; body.add(m); stuff.push(m);
  }
  g.setFill = n => stuff.forEach((m, i) => { m.visible = i < Math.round(n * stuff.length); });
  return g;
}

/** Pez pequeño (el que sale del agua al cobrar la pieza). */
export function buildFish() {
  const g = new THREE.Group();
  const body = mesh(new THREE.SphereGeometry(0.12, 7, 5), M.fish); body.scale.set(0.45, 0.7, 1.45); g.add(body);
  const belly = mesh(new THREE.SphereGeometry(0.1, 6, 4), M.white, false); belly.scale.set(0.35, 0.5, 1.2); belly.position.y = -0.03; g.add(belly);
  const tail = mesh(new THREE.ConeGeometry(0.09, 0.14, 4).rotateX(-Math.PI / 2), M.fish); tail.scale.x = 0.25; tail.position.z = -0.22; tail.name = "tail"; g.add(tail);
  const fin = mesh(new THREE.ConeGeometry(0.04, 0.1, 3), M.fish, false); fin.position.set(0, 0.09, -0.02); g.add(fin);
  return g;
}

/** Flotador de corcho: mitad roja arriba y blanca abajo, con una varilla. */
// El agua del lago se dibuja con desplazamiento de profundidad (polygonOffset -8) para ganar a la orilla en ángulos
// rasantes: el flotador, que flota a ras, necesita uno mayor para que no lo tape.
const FLOAT_OFS = { polygonOffset: true, polygonOffsetFactor: -14, polygonOffsetUnits: -14 };
const BOB_RED = mat(0xd8322b, { roughness: 0.6, ...FLOAT_OFS }), BOB_WHITE = mat(0xf2efe6, { roughness: 0.6, ...FLOAT_OFS });
export function buildBobber() {
  const g = new THREE.Group(); g.name = "bobber";
  const top = mesh(new THREE.SphereGeometry(0.075, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), BOB_RED); g.add(top);
  const bot = mesh(new THREE.SphereGeometry(0.075, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), BOB_WHITE); g.add(bot);
  const stick = mesh(cyl(0.012, 0.008, 0.12, 4), BOB_RED, false); stick.position.y = 0.1; g.add(stick);
  const stickW = mesh(cyl(0.013, 0.013, 0.03, 4), BOB_WHITE, false); stickW.position.y = 0.06; g.add(stickW);
  return g;
}

export interface ToolSet {
  /** Lo que va en la mano derecha. */
  hand: THREE.Group;
  /** Cesta: en la mano izquierda (hierbas) o en la cadera (pesca). */
  basket?: Basket;
  basketAt?: "hand" | "hip";
  rod?: Rod;
}
/** Herramienta (y cesta) de cada faena. */
export function createTools(kind: GatherKind): ToolSet {
  if (kind === "fish") { const rod = buildRod(); return { hand: rod, rod, basket: buildBasket("fish"), basketAt: "hip" }; }
  if (kind === "herb") return { hand: buildSickle(), basket: buildBasket("herb"), basketAt: "hand" };
  if (kind === "ore") return { hand: buildPickaxe() };
  return { hand: buildKnife() };
}
