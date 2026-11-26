import * as THREE from "three";
import { DECK, SHIP, SHIP_MASTS, type ShipLine } from "@mmorpg/shared";
import { Merge, noiseTexture } from "../world/kit";
import { Character, playerLook } from "./character";

// Navío de línea (barcos de ships.ts): casco de 25 m con su cubierta transitable a SHIP.deckY, castillo de proa,
// toldilla de popa con el timón, tres palos (trinquete y mayor con dos velas cuadras, mesana latina), bauprés con foque,
// jarcia, faroles, portas de cañón y tripulación. La proa mira a +z y el agua está en y = 0 (como las barcas).
// Las velas se recogen en sus vergas al atracar y se hinchan con la velocidad. Lo que hay en la cubierta por donde se
// anda es bajo (rollos de cabo, escotillas); lo que choca (palos, toldilla) está en SHIP_MASTS / DECK (ships.ts).

const L = SHIP.len, HALF = L / 2, BEAM = SHIP.beam / 2, DY = SHIP.deckY;
/** Semimanga del casco a la altura de la borda en z (local). Popa llena con espejo; proa fina. */
export function hullHalf(z: number) {
  if (z > 5.5) { const k = (z - 5.5) / (HALF + 0.3 - 5.5); return BEAM * Math.sqrt(Math.max(0, 1 - k * k)); }
  if (z < -7) { const k = (-7 - z) / (HALF - 7); return BEAM * (1 - 0.22 * k * k); }
  return BEAM;
}
/** Altura de la borda (arrufo: sube a popa y a proa). */
const sheer = (z: number) => DY + 0.85 + (z < -7.6 ? 1.65 * Math.min(1, (-7.6 - z) / 1.2) : 0) + (z > 8 ? 1.0 * Math.min(1, (z - 8) / 1.2) : 0) + 0.12 * (z / HALF) ** 2;
const keel = (z: number) => (z > 6 ? -1.6 + 1.6 * ((z - 6) / (HALF - 6)) ** 1.6 : -1.6);

function hullGeo(paint: number, band: number) {
  const nu = 60, nv = 16, pos: number[] = [], col: number[] = [], idx: number[] = [];
  const cPaint = new THREE.Color(paint), cBand = new THREE.Color(band), cWood = new THREE.Color(0x6b4a2b), cDark = new THREE.Color(0x3a2a1c), cBelly = new THREE.Color(0x5b2a22), cGold = new THREE.Color(0xd9b13b), c = new THREE.Color();
  for (let i = 0; i <= nu; i++) {
    const z = -HALF + (i / nu) * (L + 0.25), half = Math.max(0.04, hullHalf(z)), top = sheer(z), bot = keel(z);
    for (let j = 0; j <= nv; j++) {
      const th = ((j / nv) * 2 - 1) * (Math.PI / 2), s = Math.sin(th), k = Math.cos(th);
      const x = s * half * (0.92 + 0.08 * k), y = top - (top - bot) * Math.pow(k, 0.55);
      pos.push(x, y, z);
      // franjas: panza (bajo el agua), cinta de color con las portas, madera, cinta dorada y tapa de regala
      if (y < 0.12) c.copy(cBelly); else if (y < 0.3) c.copy(cDark); else if (y < DY + 0.15) c.copy(cPaint); else if (y < DY + 0.3) c.copy(cGold); else if (y < top - 0.12) c.copy(z < -7.6 && y > DY + 0.9 ? cBand : cWood); else c.copy(cDark);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  // espejo de popa: abanico que cierra el casco por detrás
  const base = pos.length / 3; pos.push(0, (sheer(-HALF) + keel(-HALF)) / 2, -HALF); col.push(cBand.r, cBand.g, cBand.b);
  for (let j = 0; j < nv; j++) idx.push(base, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** Vela cuadra (o latina, `tri`) con comba: se recalcula según el viento. */
function sailGeo(w: number, h: number, tri: boolean) {
  const g = new THREE.PlaneGeometry(w, h, 6, 6), p = g.attributes.position!;
  if (tri) for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = (y + h / 2) / h; p.setX(i, (p.getX(i) + w / 2) * (1 - k * 0.95) - w / 2); }
  g.userData.base = Float32Array.from(p.array as Float32Array);
  return g;
}
function billow(g: THREE.BufferGeometry, w: number, h: number, fill: number, t: number) {
  const p = g.attributes.position!, base = g.userData.base as Float32Array;
  for (let i = 0; i < p.count; i++) {
    const x = base[i * 3]!, y = base[i * 3 + 1]!, kx = 1 - (x / (w / 2)) ** 2, ky = 1 - ((y - h * 0.1) / (h * 0.6)) ** 2;
    p.setZ(i, Math.max(0, kx) * Math.max(0, Math.min(1, ky)) * (0.2 + fill * 0.8) * w * 0.16 + Math.sin(t * 5 + y * 1.7 + x) * 0.03 * (1 - fill));
  }
  p.needsUpdate = true; g.computeVertexNormals();
}
/** Estandarte del barco: lienzo con el emblema de la línea (sol para el norte, estrella para el sur). */
function emblemTexture(color: number, sail: number, star: boolean) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, css = (n: number) => "#" + n.toString(16).padStart(6, "0");
  g.fillStyle = css(sail); g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(90,70,40,${Math.random() * 0.05})`; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
  g.fillStyle = css(color); g.strokeStyle = css(color); g.lineWidth = 6;
  g.beginPath(); g.arc(64, 64, 30, 0, Math.PI * 2); g.stroke();
  if (star) { g.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 11 : 24, a = (k / 10) * Math.PI * 2 - Math.PI / 2; g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } g.closePath(); g.fill(); }
  else { g.beginPath(); g.arc(64, 64, 13, 0, Math.PI * 2); g.fill(); for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g.fillRect(64 + Math.cos(a) * 18 - 3, 64 + Math.sin(a) * 18 - 3, 6, 6); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface ShipModel {
  group: THREE.Group;
  /** Cabeceo y balanceo (para que la tripulación y los pasajeros vayan con el barco). */
  readonly bob: { y: number; rx: number; rz: number };
  /** `furl`: 1 velas recogidas (atracado), 0 desplegadas; `side`: lado del muelle (−1 babor / 1 estribor) o 0. */
  update(dt: number, t: number, speed: number, docked: boolean, side: number, near: boolean): void;
  setNight(n: number): void;
  dispose(): void;
}

export function createShip(line: ShipLine): ShipModel {
  const group = new THREE.Group(), inner = new THREE.Group(); group.add(inner);
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };
  // casco
  const hullMat = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }));
  const hull = new THREE.Mesh(own(hullGeo(line.color, line.color)), hullMat); hull.castShadow = true; hull.receiveShadow = true; inner.add(hull);
  // cubierta: tablas siguiendo la forma del casco (de la popa al castillo de proa)
  const deckTex = own(noiseTexture(0x9a7650, 0.18, { lines: 14, repeat: 1, seed: 91 })); deckTex.wrapS = deckTex.wrapT = THREE.RepeatWrapping; deckTex.repeat.set(1.4, 5);
  const deckMat = own(new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.9 }));
  const outline = (y: number, z0: number, z1: number, inset: number) => {
    const sh = new THREE.Shape(), n = 24;
    for (let i = 0; i <= n; i++) { const z = z0 + ((z1 - z0) * i) / n; const x = Math.max(0.05, hullHalf(z) - inset); if (i) sh.lineTo(x, z); else sh.moveTo(x, z); }
    for (let i = n; i >= 0; i--) { const z = z0 + ((z1 - z0) * i) / n; sh.lineTo(-Math.max(0.05, hullHalf(z) - inset), z); }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: false }); g.rotateX(Math.PI / 2); g.translate(0, y, 0);
    const p = g.attributes.position!, uv = g.attributes.uv!; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 7, p.getZ(i) / 7);
    return own(g);
  };
  const deck = new THREE.Mesh(outline(DY, -HALF + 0.2, HALF - 0.6, 0.22), deckMat); deck.receiveShadow = true; inner.add(deck);
  const poop = new THREE.Mesh(outline(DY + 1.6, -HALF + 0.15, DECK.z0, 0.12), deckMat); poop.receiveShadow = true; poop.castShadow = true; inner.add(poop);
  const fore = new THREE.Mesh(outline(DY + 0.95, DECK.z1 + 0.3, HALF - 0.5, 0.14), deckMat); fore.receiveShadow = true; fore.castShadow = true; inner.add(fore);

  const M = new Merge(), G = new Merge();
  const WOOD = 0x6b4a2b, DARK = 0x3a2a1c, ROPE = 0xb59a6a, IRON = 0x2e3034, GOLD = 0xd9b13b;
  // toldilla: frente con puerta y ventanas, barandilla, escaleras a los lados, timón y faroles de popa
  {
    const z = DECK.z0, w = hullHalf(z) * 2 - 0.4;
    M.box("solid", w, 1.6, 0.25, 0, DY + 0.8, z - 0.12, line.color);
    M.box("solid", 1.1, 1.25, 0.08, 0, DY + 0.62, z + 0.02, DARK); // puerta del camarote
    for (const s of [-1, 1]) { G.box("glow", 0.5, 0.42, 0.06, s * 1.7, DY + 0.95, z + 0.02, 0xffd27a); M.box("solid", 0.62, 0.08, 0.1, s * 1.7, DY + 1.2, z + 0.03, GOLD); }
    for (const s of [-1, 1]) { // escalas a la toldilla, pegadas a la borda
      for (let k = 0; k < 5; k++) M.box("solid", 0.7, 0.08, 0.28, s * (w / 2 - 0.45), DY + 0.3 + k * 0.32, z + 1.25 - k * 0.27, WOOD);
    }
    for (let k = -5; k <= 5; k++) M.box("solid", 0.07, 0.6, 0.07, (k / 5) * (w / 2 - 0.1), DY + 1.9, z + 0.05, GOLD); // balaustrada
    M.box("solid", w, 0.08, 0.1, 0, DY + 2.2, z + 0.05, WOOD);
    // timón
    const wz = z - 1.6, wheel = new THREE.TorusGeometry(0.55, 0.05, 6, 16); M.put("solid", wheel, WOOD, 0, DY + 2.55, wz);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; M.box("solid", 0.04, 0.32, 0.04, Math.cos(a) * 0.68, DY + 2.55 + Math.sin(a) * 0.68, wz, WOOD, 0, 0, a + Math.PI / 2); }
    M.box("solid", 0.18, 1.0, 0.18, 0, DY + 2.05, wz - 0.12, DARK);
    // faroles de popa y espejo dorado
    for (const s of [-1, 0, 1]) { M.cyl("solid", 0.05, 0.05, 0.5, 6, s * 1.6, sheer(-HALF) - 0.05, -HALF + 0.35, IRON); G.box("glow", 0.3, 0.42, 0.3, s * 1.6, sheer(-HALF) + 0.6, -HALF + 0.35, 0xffc860); M.cone("solid", 0.26, 0.3, 6, s * 1.6, sheer(-HALF) + 0.82, -HALF + 0.35, IRON); }
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) G.box("glow", 0.42, 0.5, 0.05, s * (0.75 + k * 0.75) * 0.9, DY + 1.0, -HALF - 0.02, 0xffd27a);
    M.box("solid", 4.6, 0.14, 0.1, 0, DY + 1.55, -HALF - 0.03, GOLD);
  }
  // castillo de proa: frente con dos puertas, bauprés, mascarón y ancla
  {
    const z = DECK.z1 + 0.3, w = hullHalf(z) * 2 - 0.35;
    M.box("solid", w, 0.95, 0.22, 0, DY + 0.47, z, line.color);
    for (const s of [-1, 1]) M.box("solid", 0.75, 0.8, 0.06, s * 0.9, DY + 0.42, z + -0.13, DARK);
    for (let k = -4; k <= 4; k++) M.box("solid", 0.06, 0.5, 0.06, (k / 4) * (w / 2 - 0.1), DY + 1.2, z - 0.02, WOOD);
    const bs = new THREE.CylinderGeometry(0.1, 0.16, 8, 8); bs.rotateX(Math.PI / 2 - 0.32); M.put("solid", bs, DARK, 0, DY + 2.4, HALF + 2.6);
    const fig = new THREE.SphereGeometry(0.35, 8, 6); M.put("solid", fig, GOLD, 0, DY + 1.3, HALF + 0.1, 0, 0, 0, 0.8, 1.3, 1.1); // mascarón
    for (const s of [-1, 1]) { const anc = new THREE.TorusGeometry(0.45, 0.07, 5, 10, Math.PI); anc.rotateZ(Math.PI); M.put("solid", anc, IRON, s * (hullHalf(9.6) + 0.05), DY - 0.6, 9.6, s * Math.PI / 2); M.box("solid", 0.1, 1.2, 0.1, s * (hullHalf(9.6) + 0.05), DY - 0.2, 9.6, IRON); }
  }
  // portas de cañón (cuadros oscuros con tapa) en la cinta de color
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) {
    const z = -6 + k * 2.2, x = s * (hullHalf(z) * 0.92 + 0.04);
    M.box("solid", 0.08, 0.42, 0.55, x, DY - 0.35, z, 0x1a1410);
    M.box("solid", 0.06, 0.08, 0.66, x + s * 0.03, DY - 0.1, z, GOLD);
  }
  // en cubierta: escotillas, cabrestante, rollos de cabo y barriles junto a la borda (bajos o pegados al costado)
  M.box("solid", 1.8, 0.18, 1.6, 0, DY + 0.09, 1.2, DARK); for (let k = -2; k <= 2; k++) M.box("solid", 1.8, 0.04, 0.06, 0, DY + 0.2, 1.2 + k * 0.32, WOOD);
  M.box("solid", 1.4, 0.18, 1.2, 0, DY + 0.09, -5.4, DARK);
  M.cyl("solid", 0.32, 0.36, 0.8, 10, 0, DY, 7.2, WOOD); M.cyl("solid", 0.42, 0.42, 0.08, 10, 0, DY + 0.8, 7.2, DARK);
  for (const [x, z] of [[2.5, 6.6], [-2.6, 2.6], [2.6, -3.8], [-2.5, -6.6]] as const) { const coil = new THREE.TorusGeometry(0.32, 0.1, 5, 12); coil.rotateX(Math.PI / 2); M.put("solid", coil, ROPE, x, DY + 0.1, z); }
  for (const [x, z] of [[-2.9, 5.6], [-2.9, 6.3], [2.9, -1.0], [2.9, 0.4]] as const) M.cyl("solid", 0.28, 0.28, 0.75, 8, x, DY, z, 0x7a5634);
  // regala: tapa sobre la borda (de popa a proa, ambos costados)
  for (const s of [-1, 1]) for (let k = 0; k < 24; k++) {
    const z0 = -HALF + 0.4 + (k / 24) * (L - 1.2), z1 = -HALF + 0.4 + ((k + 1) / 24) * (L - 1.2), x0 = s * hullHalf(z0) * 0.98, x1 = s * hullHalf(z1) * 0.98, y0 = sheer(z0), y1 = sheer(z1);
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    M.box("solid", 0.16, 0.1, len + 0.05, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, DARK, Math.atan2(x1 - x0, z1 - z0), -Math.atan2(y1 - y0, Math.hypot(x1 - x0, z1 - z0)));
  }
  // palos, vergas, cofas y jarcia
  const masts = [
    { z: SHIP_MASTS[0]!.lz, base: DY, h: 15.5, r: SHIP_MASTS[0]!.r * 0.6, yards: [[0.42, 9, 3.6], [0.74, 6.6, 2.8]] },
    { z: SHIP_MASTS[1]!.lz, base: DY, h: 18, r: SHIP_MASTS[1]!.r * 0.6, yards: [[0.38, 10.4, 4.2], [0.7, 7.6, 3.2]] },
    { z: -10.2, base: DY + 1.6, h: 10, r: 0.2, yards: [] as number[][] },
  ];
  const rig: number[] = [];
  const sails: { g: THREE.BufferGeometry; mesh: THREE.Mesh; w: number; h: number; top: number }[] = [];
  const sailMat = own(new THREE.MeshStandardMaterial({ color: line.sail, roughness: 0.95, side: THREE.DoubleSide }));
  const emblemMat = own(new THREE.MeshStandardMaterial({ map: own(emblemTexture(line.color, line.sail, line.id === "south")), roughness: 0.95, side: THREE.DoubleSide }));
  for (const [mi, m] of masts.entries()) {
    M.cyl("solid", m.r * 0.7, m.r, m.h, 10, 0, m.base, m.z, DARK);
    M.cyl("solid", m.r * 3.2, m.r * 3.2, 0.18, 10, 0, m.base + m.h * 0.62, m.z, WOOD); // cofa
    for (const s of [-1, 1]) { // obenques: de la borda a la cofa (escalas de cabo)
      const bx = s * hullHalf(m.z) * 0.98, by = sheer(m.z), tx = s * m.r * 3, ty = m.base + m.h * 0.62;
      for (const dz of [-0.8, 0, 0.8]) rig.push(bx, by, m.z + dz, tx, ty, m.z);
      for (let k = 1; k < 7; k++) { const f = k / 7, y = by + (ty - by) * f, x = bx + (tx - bx) * f; rig.push(x, y, m.z - 0.8 * (1 - f), x, y, m.z + 0.8 * (1 - f)); }
    }
    for (const [fy, w, hh] of m.yards) {
      const y = m.base + m.h * fy!;
      const yard = new THREE.CylinderGeometry(0.08, 0.08, w! + 0.6, 6); yard.rotateZ(Math.PI / 2); M.put("solid", yard, DARK, 0, y + hh! / 2, m.z + 0.25);
      const g = own(sailGeo(w!, hh!, false)), mesh = new THREE.Mesh(g, mi === 1 && fy === m.yards[0]![0] ? emblemMat : sailMat);
      mesh.position.set(0, y, m.z + 0.3); mesh.castShadow = true; inner.add(mesh);
      sails.push({ g, mesh, w: w!, h: hh!, top: hh! / 2 });
    }
  }
  { // mesana latina y foque
    const g = own(sailGeo(4.2, 5.4, true)), mesh = new THREE.Mesh(g, sailMat); mesh.rotation.y = Math.PI / 2; mesh.position.set(0, DY + 1.6 + 4.2, -10.2 - 2.0); mesh.castShadow = true; inner.add(mesh);
    sails.push({ g, mesh, w: 4.2, h: 5.4, top: 2.7 });
    const jg = own(sailGeo(4.8, 6.2, true)), jib = new THREE.Mesh(jg, sailMat); jib.rotation.y = -Math.PI / 2; jib.scale.x = -1; jib.position.set(0, DY + 5.2, HALF + 1.2); inner.add(jib);
    sails.push({ g: jg, mesh: jib, w: 4.8, h: 6.2, top: 3.1 });
  }
  // estayes: de proa al trinquete, entre palos, y del bauprés
  rig.push(0, DY + 3.6, HALF + 5.8, 0, DY + 15.5, SHIP_MASTS[0]!.lz, 0, DY + 15.5, SHIP_MASTS[0]!.lz, 0, DY + 17.5, SHIP_MASTS[1]!.lz, 0, DY + 13, SHIP_MASTS[1]!.lz, 0, DY + 1.6 + 9.6, -10.2);
  const rigLines = new THREE.LineSegments(own(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(rig, 3))), own(new THREE.LineBasicMaterial({ color: 0x2a2018 })));
  inner.add(rigLines);
  // gallardetes en los topes (se mueven con el viento)
  const flagMat = own(new THREE.MeshStandardMaterial({ color: line.color, side: THREE.DoubleSide, roughness: 0.9 }));
  const flags: THREE.Mesh[] = [];
  for (const m of masts) {
    const fg = new THREE.PlaneGeometry(2.4, 0.5, 8, 1); fg.translate(1.2, 0, 0); fg.userData.base = Float32Array.from(fg.attributes.position!.array as Float32Array);
    const f = new THREE.Mesh(own(fg), flagMat); f.position.set(0, m.base + m.h + 0.1, m.z); f.rotation.y = Math.PI / 2; inner.add(f); flags.push(f);
  }
  // pasarela al muelle (se despliega al atracar, por el lado del muelle)
  const plank = new THREE.Mesh(own(new THREE.BoxGeometry(1.6, 0.1, 1.2)), deckMat); plank.castShadow = true; inner.add(plank);
  M.build(inner); G.build(inner, false);

  // tripulación: el capitán al timón, un vigía en el castillo de proa y dos marineros junto a la borda
  const crew: { c: Character; x: number; y: number; z: number; ry: number; idle: number }[] = [];
  const mk = (look: Parameters<typeof playerLook>[0], x: number, y: number, z: number, ry: number) => {
    const c = new Character(playerLook(look), { shadow: false, scale: 0.98 }); c.group.position.set(x, y, z); c.group.rotation.y = ry; inner.add(c.group);
    crew.push({ c, x, y, z, ry, idle: Math.random() * 10 });
  };
  mk(["knight", 2, line.id === "south" ? 1 : 4], 0, DY + 1.6, DECK.z0 - 2.3, 0);
  mk(["rogue", 1, 2], 1.2, DY + 0.95, DECK.z1 + 1.6, 0.5);
  mk(["barbarian", 2, 3], -3.0, DY, 3.6, Math.PI / 2);
  mk(["rogue", 0, 5], 3.0, DY, -5.2, -Math.PI / 2);

  const bob = { y: 0, rx: 0, rz: 0 };
  let furl = 1, gang = 0, night = 0, ph = Math.random() * 10;
  return {
    group, bob,
    update(dt, t, speed, docked, side, near) {
      const v = Math.min(1, speed / SHIP.speed);
      bob.y = Math.sin(t * 0.9 + ph) * 0.04 * (docked ? 0.5 : 1); bob.rz = Math.sin(t * 0.7 + ph) * 0.012 * (docked ? 0.4 : 1); bob.rx = Math.sin(t * 0.6 + ph * 1.3) * 0.008 - v * 0.006;
      inner.position.y = bob.y; inner.rotation.set(bob.rx, 0, bob.rz);
      if (!near) return;
      furl += ((docked ? 1 : 0) - furl) * Math.min(1, dt * (docked ? 0.6 : 0.9)); // se recogen despacio al llegar; se largan al zarpar
      for (const s of sails) {
        const k = 1 - furl * 0.88;
        s.mesh.scale.y = k; // recogida hacia la verga: se compensa en y
        s.mesh.userData.y0 ??= s.mesh.position.y; s.mesh.position.y = s.mesh.userData.y0 + s.top * (1 - k);
        billow(s.g, s.w, s.h, v * (1 - furl), t + ph);
      }
      flags.forEach((f, i) => {
        const p = f.geometry.attributes.position!, base = f.geometry.userData.base as Float32Array;
        for (let j = 0; j < p.count; j++) { const x = base[j * 3]!; p.setZ(j, Math.sin(x * 2.2 - t * (5 + v * 4) + i) * 0.12 * (x / 2.4)); }
        p.needsUpdate = true;
      });
      gang += ((docked && side ? 1 : 0) - gang) * Math.min(1, dt * 1.5);
      plank.visible = gang > 0.02;
      if (plank.visible) { plank.position.set(side * (hullHalf(0) + 0.5 * gang), DY - 0.05 - (1 - gang) * 0.3, -1); plank.scale.set(gang, 1, 1); plank.rotation.z = side * 0.35 * gang; }
      for (const m of crew) {
        m.idle += dt; m.c.update(dt, 0);
        m.c.group.rotation.y = m.ry + Math.sin(m.idle * 0.4) * 0.35; // miran alrededor
      }
      void night;
    },
    setNight(n) { night = n; },
    dispose() {
      for (const d of disposables) d.dispose();
      inner.traverse(o => { if (o instanceof THREE.Mesh && o.geometry) o.geometry.dispose(); });
    },
  };
}
