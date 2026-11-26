import * as THREE from "three";
import {
  ARBORS, BEACH, BEACH_DECOR, BEACONS, BELL_TOWER, BREAKWATER_ROCKS, CAPITAL_FOUNTAIN, CAPITAL_PLANTS, CAPITAL_PLAZA, GARLAND_POLES, HAMMOCK_LEN, PALACE, PASEO, PORT,
  PORT_FOUNTAIN, PORT_HOUSES, PORT_LAMPS, PORT_MARKET, PORT_PROPS, PORT_WALL, SPICE_MARKET, SPICE_STALLS, rotAt, type PortHouse,
} from "@mmorpg/shared";
import { Merge, WARM, archGeo, bannerGeo, flareConeGeo, hash2, hipGeo, noiseTexture, rng, textSprite } from "./kit";
import { createBoat } from "../models/boats";

// Capital tropical de Aldamar (datos en shared/isles.ts, sección «Capital», y colisiones en shared/world.ts, bloque Aldamar):
// casas coloniales en pasteles saturados con molduras blancas, contraventanas, balcones, toldos y buganvillas; las casas
// especiales (ermita y campanario, taberna, casa del gremio, aduana, almacenes); la muralla con sus puertas; el Palacio del
// Almirante con su plaza y fuente, el mercado de las Especias, guirnaldas, la escollera, las balizas y la playa sur.
// Todo con Merge (una malla por material y trozo de 64 m); lo único animado (chorros de la fuente) va en una nube de puntos.
// Regla de colisión: lo que sobresale de la huella de un edificio a la altura del cuerpo (0,5-1,8 m) no pasa de ~0,3 m;
// lo que vuela más fuera (balcones, toldos, guirnaldas, aleros) va por encima de 2 m.

const PX = PORT.x;
let ROOT: THREE.Object3D;
const MAG = [0xd81b83, 0xe83e9c, 0xff5fb0, 0xc2187a], LEAF = 0x3f8f3a, LEAF_D = 0x2c6e2e;
const WHITE = 0xfff8ec, TIMBER = 0x7a5634, TIMBER_D = 0x5a3e24, TEAL = 0x1f9e96;
const SHUTTERS = [0x1f8f8a, 0xd9533f, 0xffffff, 0x6b4bd6, 0x2f7fa8, 0xf2a900];
const STRIPES = [0xff5f7e, 0x2fc4b8, 0xffc23a, 0x8f6df2, 0x66d36e, 0xff8f3a];

export interface PortCity {
  update(t: number, focus: { x: number; z: number }): void;
  /** 0 de día … 1 de noche: enciende los charcos de luz de las farolas y las antorchas. */
  setNight(n: number): void;
}

type Frame = { x: number; z: number; ry: number };

/** Geometría orientada: gira primero en X (cabeceo) y luego en Y (rumbo), para tablas y hojas que apuntan donde se quiera. */
function oriented(g: THREE.BufferGeometry, yaw: number, pitch = 0) { g.rotateX(pitch); g.rotateY(yaw); return g; }
function blob(M: Merge, x: number, y: number, z: number, rad: number, color: number, sy = 1) {
  M.put("solid", new THREE.IcosahedronGeometry(rad, 0), color, x, y, z, 0, 0, 0, 1, sy, 1);
}
/** Racimo de buganvilla (magenta y rosa con alguna hoja) alrededor de (x, y, z). */
function bouga(M: Merge, r: () => number, x: number, y: number, z: number, s = 1, n = 5) {
  for (let i = 0; i < n; i++) blob(M, x + (r() - 0.5) * 0.7 * s, y + (r() - 0.5) * 0.5 * s, z + (r() - 0.5) * 0.7 * s, (0.2 + r() * 0.18) * s, r() < 0.2 ? LEAF : MAG[Math.floor(r() * MAG.length)]!);
}
/** Cordón con banderitas (y farolillos): de a a b con una comba de `sag` metros. */
function bunting(M: Merge, glow: Merge, r: () => number, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, sag: number) {
  const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(4, Math.round(L / 0.7)), yaw = Math.atan2(b.x - a.x, b.z - a.z);
  const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), z: a.z + (b.z - a.z) * t });
  const segs = Math.max(4, Math.round(L / 1.6));
  for (let i = 0; i < segs; i++) {
    const p = at((i + 0.5) / segs), q0 = at(i / segs), q1 = at((i + 1) / segs), len = Math.hypot(q1.x - q0.x, q1.z - q0.z, q1.y - q0.y), pitch = Math.atan2(q1.y - q0.y, Math.hypot(q1.x - q0.x, q1.z - q0.z));
    M.put("solid", oriented(new THREE.BoxGeometry(0.035, 0.035, len + 0.02), yaw, -pitch), 0x4a3a2a, p.x, p.y, p.z);
  }
  const shape = new THREE.Shape(); shape.moveTo(-0.14, 0); shape.lineTo(0.14, 0); shape.lineTo(0, -0.36); shape.closePath();
  const flag = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false });
  for (let i = 1; i < n; i++) {
    const p = at(i / n); const g = flag.clone(); g.translate(0, 0, -0.01); g.rotateY(yaw - Math.PI / 2);
    M.put("solid", g, STRIPES[(i + Math.floor(r() * 3)) % STRIPES.length]!, p.x, p.y - 0.02, p.z);
  }
  flag.dispose();
  for (const t of L > 8 ? [0.3, 0.7] : [0.5]) { const p = at(t); glow.box("glow", 0.2, 0.28, 0.2, p.x, p.y - 0.3, p.z, [0xff9f43, 0xff6f91, 0xffd166][Math.floor(r() * 3)]!); }
}
function leaf(M: Merge, x: number, y: number, z: number, len: number, w: number, yaw: number, tilt: number, color: number) {
  const g = new THREE.BoxGeometry(w, 0.04, len); g.translate(0, 0, len / 2); M.put("solid", oriented(g, yaw, tilt), color, x, y, z);
}
/** Tejado a dos aguas (cumbrera a lo largo de z local; `alongX`: a lo largo de x). */
function gable(M: Merge, c: Frame, span: number, len: number, rh: number, ov: number, y: number, color: number, lx = 0, lz = 0, alongX = false) {
  const sh = new THREE.Shape(); sh.moveTo(-span / 2 - ov, 0); sh.lineTo(span / 2 + ov, 0); sh.lineTo(0, rh); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: len + ov * 2, bevelEnabled: false }); g.translate(0, 0, -(len + ov * 2) / 2);
  if (alongX) g.rotateY(Math.PI / 2);
  const p = rotAt(c, lx, lz); M.put("solid", g, color, p.x, y, p.z, c.ry);
}
function triFront(M: Merge, c: Frame, span: number, rh: number, y: number, color: number, lz: number, thick = 0.16) {
  const sh = new THREE.Shape(); sh.moveTo(-span / 2, 0); sh.lineTo(span / 2, 0); sh.lineTo(0, rh); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false }); g.translate(0, 0, -thick / 2);
  const p = rotAt(c, 0, lz); M.put("solid", g, color, p.x, y, p.z, c.ry);
}
/** Ayudante de coordenadas locales de una pieza girada. */
function local(M: Merge, glow: Merge, c: Frame) {
  const P = (lx: number, lz: number) => rotAt(c, lx, lz);
  return {
    P,
    box: (w: number, h: number, d: number, lx: number, y: number, lz: number, color: number) => { const p = P(lx, lz); M.box("solid", w, h, d, p.x, y, p.z, color, c.ry); },
    gbox: (w: number, h: number, d: number, lx: number, y: number, lz: number, color: number) => { const p = P(lx, lz); glow.box("glow", w, h, d, p.x, y, p.z, color, c.ry); },
    cyl: (rt: number, rb: number, h: number, seg: number, lx: number, y: number, lz: number, color: number) => { const p = P(lx, lz); M.cyl("solid", rt, rb, h, seg, p.x, y, p.z, color, c.ry); },
    put: (g: THREE.BufferGeometry, color: number, lx: number, y: number, lz: number, group: "solid" | "glow" = "solid") => { const p = P(lx, lz); (group === "solid" ? M : glow).put(group, g, color, p.x, y, p.z, c.ry); },
  };
}

// ---------------------------------------------------------------- casas genéricas
interface HouseOpts { awning?: boolean; balcony?: boolean }
function house(M: Merge, glow: Merge, h: PortHouse, r: () => number, o: HouseOpts = {}) {
  M.at(h.x, h.z);
  const Lc = local(M, glow, h), base = h.stilts ? 0.1 : 0, floors = Math.max(1, Math.round(h.h / 2.8));
  const wall = h.wall, shut = SHUTTERS[Math.floor(hash2(h.x, h.z) * SHUTTERS.length)]!;
  const shutter = shut === wall ? WHITE : shut;
  M.box("solid", h.w, h.h, h.d, h.x, base + h.h / 2, h.z, wall, h.ry);
  if (!h.stilts) {
    M.box("solid", h.w + 0.16, 0.55, h.d + 0.16, h.x, 0.275, h.z, 0xcdbfa6, h.ry); // zócalo
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) Lc.box(0.28, h.h, 0.28, sx * (h.w / 2 + 0.02), h.h / 2, sz * (h.d / 2 + 0.02), WHITE); // pilastras de esquina
  } else for (let k = 0; k < 6; k++) { const p = Lc.P(((k % 3) - 1) * (h.w / 2 - 0.3), (k < 3 ? -1 : 1) * (h.d / 2 - 0.3)); M.box("solid", 0.16, h.h, 0.16, p.x, base + h.h / 2, p.z, TIMBER_D, h.ry); }
  M.box("solid", h.w + 0.3, 0.22, h.d + 0.3, h.x, base + h.h - 0.11, h.z, WHITE, h.ry); // cornisa
  const roofColor = h.stilts ? [0xcaa35e, 0x9bb04f, 0xd8b66a][Math.floor(hash2(h.z, h.x) * 3)]! : h.roof;
  M.put("solid", hipGeo(h.w + 0.9, h.d + 0.9, 1.9 + h.w * 0.09, h.stilts ? 0 : 1.4), roofColor, h.x, base + h.h, h.z, h.ry);
  if (!h.stilts) { const p = Lc.P(0, 0); M.box("solid", 1.5, 0.16, 0.16, p.x, base + h.h + 1.9 + h.w * 0.09 + 0.05, p.z, 0x8f3d22, h.ry); } // cumbrera
  // puerta (con marco blanco), fachada en +z local
  const dlx = (hash2(h.x + 3, h.z) - 0.5) * h.w * 0.3;
  Lc.put(archGeo(1.4, 2.35, 0.08), WHITE, dlx, base, h.d / 2 + 0.02);
  Lc.put(archGeo(1.05, 2.1, 0.1), h.stilts ? 0x3a2616 : shutter, dlx, base, h.d / 2 + 0.05);
  Lc.box(1.7, 0.1, 0.5, dlx, base + 0.05, h.d / 2 + 0.25, 0xcdbfa6); // peldaño
  for (const s of [-1, 1]) { // macetas con flores junto a la puerta
    const px = dlx + s * 1.05;
    Lc.box(0.3, 0.3, 0.3, px, base + 0.15, h.d / 2 + 0.2, 0xc4552f);
    const p = Lc.P(px, h.d / 2 + 0.2); blob(M, p.x, base + 0.38, p.z, 0.13, s > 0 ? 0xff5fb0 : 0xffb03a);
  }
  { const p = Lc.P(dlx + 0.95, h.d / 2 + 0.2); glow.box("glow", 0.18, 0.26, 0.18, p.x, base + 2.35, p.z, WARM); } // farolillo
  for (let f = 0; f < floors; f++) for (const lx of [-h.w / 3, h.w / 3]) {
    if (f === 0 && Math.abs(lx - dlx) < 1.5) continue;
    const y = base + f * 2.8 + 1.5, lit = hash2(h.x * 3 + f, h.z + lx) < 0.6;
    Lc.box(0.82, 1.1, 0.05, lx, y, h.d / 2 + 0.02, WHITE);
    if (lit) Lc.gbox(0.62, 0.88, 0.05, lx, y, h.d / 2 + 0.05, WARM); else Lc.box(0.62, 0.88, 0.05, lx, y, h.d / 2 + 0.05, 0x2a3a48);
    for (const s of [-1, 1]) Lc.box(0.3, 0.92, 0.05, lx + s * 0.58, y, h.d / 2 + 0.07, shutter);
    Lc.box(0.98, 0.07, 0.14, lx, y - 0.56, h.d / 2 + 0.07, WHITE); // alféizar
    if (f === 0 || hash2(h.z, h.x + f) < 0.5) { const p = Lc.P(lx, h.d / 2 + 0.11); M.box("solid", 0.55, 0.16, 0.16, p.x, y - 0.46, p.z, 0xc4552f, h.ry); blob(M, p.x, y - 0.36, p.z, 0.14, MAG[Math.floor(hash2(h.x, f) * 4)]!); }
  }
  // ventanas de los costados y de la trasera (se ven desde las calles laterales)
  for (let f = 0; f < floors; f++) {
    const y = base + f * 2.8 + 1.5;
    for (const sx of [-1, 1]) {
      const lit = hash2(h.x + sx * 7, h.z + f) < 0.5;
      Lc.box(0.05, 1.1, 0.82, sx * (h.w / 2 + 0.02), y, 0, WHITE);
      if (lit) Lc.gbox(0.05, 0.88, 0.62, sx * (h.w / 2 + 0.05), y, 0, WARM); else Lc.box(0.05, 0.88, 0.62, sx * (h.w / 2 + 0.05), y, 0, 0x2a3a48);
      Lc.box(0.05, 0.92, 0.3, sx * (h.w / 2 + 0.07), y, 0.58, shutter); Lc.box(0.05, 0.92, 0.3, sx * (h.w / 2 + 0.07), y, -0.58, shutter);
    }
    for (const lx of [-h.w / 4, h.w / 4]) {
      const lit = hash2(h.x + lx, h.z - f) < 0.45;
      Lc.box(0.82, 1.1, 0.05, lx, y, -h.d / 2 - 0.02, WHITE);
      if (lit) Lc.gbox(0.62, 0.88, 0.05, lx, y, -h.d / 2 - 0.05, WARM); else Lc.box(0.62, 0.88, 0.05, lx, y, -h.d / 2 - 0.05, 0x2a3a48);
    }
  }
  if (!h.stilts && floors >= 2 && o.balcony !== false && hash2(h.x, h.z + 9) < 0.75) { // balcón de madera con buganvilla
    const bw = h.w * 0.62, y = 2.8;
    Lc.box(bw, 0.14, 0.95, 0, y, h.d / 2 + 0.47, TIMBER);
    Lc.box(bw, 0.08, 0.07, 0, y + 1.0, h.d / 2 + 0.92, TIMBER_D);
    for (let k = 0; k < 7; k++) Lc.box(0.06, 0.95, 0.06, -bw / 2 + 0.05 + (k * (bw - 0.1)) / 6, y + 0.52, h.d / 2 + 0.92, WHITE);
    for (const s of [-1, 1]) Lc.box(0.07, 1.0, 0.07, s * (bw / 2), y + 0.5, h.d / 2 + 0.92, TIMBER_D);
    for (let k = 0; k < 3; k++) { const p = Lc.P(-bw / 2 + 0.5 + k * (bw - 1) / 2, h.d / 2 + 1.0); bouga(M, r, p.x, y + 1.15, p.z, 0.9, 4); bouga(M, r, p.x, y - 0.35, p.z, 0.7, 3); }
  } else if (!h.stilts && o.awning !== false && hash2(h.x + 5, h.z) < 0.5) { // toldo a rayas sobre la puerta y la ventana
    const sw = h.w * 0.78 / 6, c1 = STRIPES[Math.floor(hash2(h.z, h.x) * 6)]!;
    for (let k = 0; k < 6; k++) { const g = new THREE.BoxGeometry(sw, 0.05, 1.15); g.translate(0, 0, 0.575); g.rotateX(0.38); Lc.put(g, k % 2 ? WHITE : c1, -h.w * 0.39 + sw * (k + 0.5), 2.75, h.d / 2 + 0.02); }
  }
  if (!h.stilts) { // buganvilla trepando por las esquinas y el alero
    for (const s of [-1, 1]) if (hash2(h.x + s, h.z) < 0.7) { const p = Lc.P(s * (h.w / 2 - 0.1), h.d / 2 + 0.12); bouga(M, r, p.x, h.h - 0.35, p.z, 1.1, 6); if (h.h > 3.6) bouga(M, r, p.x, h.h - 1.4, p.z, 0.8, 3); }
    if (hash2(h.x, h.z + 4) < 0.5) { const p = Lc.P(h.w / 2 - 0.8, -h.d / 4); M.box("solid", 0.6, 1.4, 0.6, p.x, h.h + 1.0, p.z, h.wall, h.ry); }
  } else {
    if (hash2(h.x, h.z) < 0.7) Lc.box(0.04, 1.1, 1.8, -h.w / 2 - 0.05, 1.5, 0, 0x8a8a7a); // red colgada
    Lc.box(h.w + 0.8, 0.1, 0.7, 0, 0.1, h.d / 2 + 0.35, TIMBER); // terraza
  }
}

function chapel(M: Merge, glow: Merge, h: PortHouse, r: () => number) {
  M.at(h.x, h.z);
  const Lc = local(M, glow, h), CREAM = 0xfff6ea;
  M.box("solid", h.w, h.h, h.d, h.x, h.h / 2, h.z, CREAM, h.ry);
  M.box("solid", h.w + 0.2, 0.6, h.d + 0.2, h.x, 0.3, h.z, 0xd8cdb8, h.ry);
  gable(M, h, h.w, h.d, 3.4, 0.55, h.h, TEAL);
  triFront(M, h, h.w, 3.4, h.h, CREAM, h.d / 2);
  triFront(M, h, h.w, 3.4, h.h, CREAM, -h.d / 2);
  Lc.box(h.w + 0.25, 0.3, 0.3, 0, h.h + 0.1, h.d / 2 + 0.05, WHITE);
  const rosette = new THREE.CylinderGeometry(0.85, 0.85, 0.1, 16); rosette.rotateX(Math.PI / 2);
  Lc.put(rosette, 0x9fd8ff, 0, h.h + 1.3, h.d / 2 + 0.1, "glow");
  Lc.put(new THREE.TorusGeometry(0.95, 0.1, 5, 16), WHITE, 0, h.h + 1.3, h.d / 2 + 0.1);
  Lc.put(archGeo(3.2, 4.3, 0.1), WHITE, 0, 0, h.d / 2 + 0.03);
  Lc.put(archGeo(2.5, 3.7, 0.2), 0x4a2f1c, 0, 0, h.d / 2 + 0.08);
  for (const s of [-1, 1]) Lc.put(archGeo(1.15, 3.7, 0.12), 0x6b4a2b, s * 0.62, 0, h.d / 2 + 0.2);
  Lc.box(4.4, 0.14, 0.9, 0, 0.07, h.d / 2 + 0.45, 0xd8cdb8); Lc.box(3.6, 0.14, 0.5, 0, 0.21, h.d / 2 + 0.25, 0xd8cdb8);
  Lc.box(0.18, 1.5, 0.18, 0, h.h + 3.4 + 0.75, h.d / 2, 0xe8b830); Lc.box(0.8, 0.18, 0.18, 0, h.h + 3.4 + 1.05, h.d / 2, 0xe8b830); // cruz
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) { // vidrieras laterales
    Lc.put(archGeo(0.9, 2.3, 0.06), WHITE, sx * (h.w / 2 + 0.02), 2.4, -h.d / 2 + 2 + k * 2.8);
    const g = archGeo(0.62, 1.95, 0.08); Lc.put(g, [0x6fb4ff, 0xff7f6b, 0xffc766, 0x7a62d8][k]!, sx * (h.w / 2 + 0.05), 2.45, -h.d / 2 + 2 + k * 2.8, "glow");
  }
  for (const sx of [-1, 1]) { const p = Lc.P(sx * (h.w / 2 - 0.2), h.d / 2 + 0.2); bouga(M, r, p.x, 3.6, p.z, 1.3, 7); bouga(M, r, p.x, 2.4, p.z, 1, 4); }
}
function bellTower(M: Merge, glow: Merge, r: () => number) {
  const T = BELL_TOWER; M.at(T.x, T.z);
  M.cyl("solid", T.r + 0.25, T.r + 0.25, 0.5, 14, T.x, 0, T.z, 0xd8cdb8);
  M.cyl("solid", T.r, T.r * 0.9, 12, 14, T.x, 0.7, T.z, 0xfff6ea);
  M.cyl("solid", T.r + 0.15, T.r + 0.15, 0.4, 14, T.x, 5, T.z, 0xff8f7a);
  M.cyl("solid", T.r * 0.95 + 0.15, T.r * 0.95 + 0.15, 0.35, 14, T.x, 11.3, T.z, 0x5fd3c8);
  M.cyl("solid", T.r * 0.92, T.r * 0.92, 4.2, 12, T.x, 12, T.z, 0xfff1d6); // campanario
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, nx = Math.sin(a), nz = Math.cos(a);
    M.put("solid", archGeo(1.25, 2.5, 0.5), 0x2a2a30, T.x + nx * T.r * 0.9, 12.5, T.z + nz * T.r * 0.9, a);
    M.box("solid", 1.7, 0.18, 0.35, T.x + nx * (T.r * 0.92 + 0.1), 12.45, T.z + nz * (T.r * 0.92 + 0.1), WHITE, a);
  }
  M.cone("solid", 0.55, 0.9, 8, T.x, 13.6, T.z, 0xb08d3a);
  M.cyl("solid", T.r + 0.35, T.r + 0.35, 0.3, 14, T.x, 16.2, T.z, WHITE);
  M.put("solid", flareConeGeo(T.r + 0.1, 3.6, 14), TEAL, T.x, 16.7, T.z);
  M.box("solid", 0.16, 1.8, 0.16, T.x, 20.3, T.z, 0xe8b830); M.box("solid", 0.8, 0.16, 0.16, T.x, 20.7, T.z, 0xe8b830);
  for (const a of [0, -Math.PI / 2]) { const g = new THREE.CylinderGeometry(0.7, 0.7, 0.1, 16); g.rotateX(Math.PI / 2); glow.put("glow", g, 0xfff0b0, T.x + Math.sin(a) * (T.r * 0.9 + 0.03), 9.2, T.z + Math.cos(a) * (T.r * 0.9 + 0.03), a); }
  bouga(M, r, T.x + 1.4, 5.5, T.z + 1.6, 1.4, 8);
}
function tavern(M: Merge, glow: Merge, h: PortHouse, r: () => number) {
  const t = { ...h, wall: 0xffc24d, roof: 0xc4552f };
  house(M, glow, t, r, { awning: false, balcony: false });
  const Lc = local(M, glow, h);
  // balcón corrido en toda la fachada con barandilla blanca y buganvillas
  const bw = h.w - 0.6, y = 2.8;
  Lc.box(bw, 0.16, 1.3, 0, y, h.d / 2 + 0.65, TIMBER);
  Lc.box(bw, 0.09, 0.08, 0, y + 1.05, h.d / 2 + 1.25, TIMBER_D);
  for (let k = 0; k < 15; k++) Lc.box(0.06, 1.0, 0.06, -bw / 2 + 0.05 + (k * (bw - 0.1)) / 14, y + 0.55, h.d / 2 + 1.25, WHITE);
  for (const s of [-1, 1]) Lc.box(0.1, 1.05, 0.1, s * bw / 2, y + 0.5, h.d / 2 + 1.25, TIMBER_D);
  for (let k = 0; k < 6; k++) { const p = Lc.P(-bw / 2 + 1 + k * (bw - 2) / 5, h.d / 2 + 1.3); bouga(M, r, p.x, y + 1.2, p.z, 1, 4); bouga(M, r, p.x, y - 0.4, p.z, 0.7, 3); }
  const sw = bw / 12;
  for (let k = 0; k < 12; k++) { const g = new THREE.BoxGeometry(sw, 0.05, 1.5); g.translate(0, 0, 0.75); g.rotateX(0.4); Lc.put(g, k % 2 ? WHITE : 0x2fc4b8, -bw / 2 + sw * (k + 0.5), 2.55, h.d / 2 + 0.03); } // toldo
  // rótulo colgante: tabla, ménsula y chope
  Lc.box(0.1, 0.1, 1.6, h.w / 2 - 1.3, 4.35, h.d / 2 + 1.45, TIMBER_D);
  Lc.box(0.12, 0.95, 1.55, h.w / 2 - 1.3, 3.75, h.d / 2 + 2.25, 0xfff1d6);
  Lc.box(0.2, 0.5, 0.2, h.w / 2 - 1.3, 3.75, h.d / 2 + 2.25, 0xe8a317);
  const s = textSprite("Taberna del Pez Vela", "#fff0b8", 0.6); const p = Lc.P(0, h.d / 2 + 1.6); s.position.set(p.x, 7.2, p.z); ROOT.add(s);
}
function guildhall(M: Merge, glow: Merge, h: PortHouse, r: () => number) {
  house(M, glow, { ...h, wall: 0x7fd8f0, roof: 0x2f7fa8 }, r, { balcony: false, awning: false });
  const Lc = local(M, glow, h);
  Lc.put(new THREE.SphereGeometry(0.6, 8, 6).scale(1.5, 0.7, 0.25), 0xffc23a, 0, 5.0, h.d / 2 + 0.14); // pez del gremio
  const tail = new THREE.Shape(); tail.moveTo(0, 0); tail.lineTo(0.7, 0.45); tail.lineTo(0.7, -0.45); tail.closePath();
  Lc.put(new THREE.ExtrudeGeometry(tail, { depth: 0.1, bevelEnabled: false }), 0xff8f3a, 0.85, 5.0, h.d / 2 + 0.09);
  Lc.box(0.13, 0.13, 0.05, -0.7, 5.1, h.d / 2 + 0.32, 0x222222);
  for (const s of [-1, 1]) Lc.put(bannerGeo(0.8, 2.6), s > 0 ? 0xff5f7e : 0x2fc4b8, s * (h.w / 2 - 1.2), 4.9, h.d / 2 + 0.06);
  for (const s of [-1, 1]) Lc.box(0.05, 2.0, 1.3, s * (h.w / 2 + 0.05), 1.8, 0, 0x9a8a6a); // redes colgadas de los costados
  Lc.box(0.1, 1.6, 0.1, 0, h.h + 2.8, 0, 0x333333); Lc.put(new THREE.SphereGeometry(0.4, 8, 6).scale(1.4, 0.6, 0.2), 0xffc23a, 0, h.h + 3.5, 0);
  const s = textSprite("Gremio de Pescadores", "#bfeaff", 0.65); const p = Lc.P(0, h.d / 2 + 0.6); s.position.set(p.x, 6.8, p.z); ROOT.add(s);
}
function customs(M: Merge, glow: Merge, h: PortHouse, r: () => number) {
  M.at(h.x, h.z);
  const Lc = local(M, glow, h), A = 2.3, body = h.d - A, zc = -h.d / 2 + body / 2, CREAM = 0xfff1d6;
  Lc.box(h.w, 3.0, body, 0, 1.5, zc, CREAM); // planta baja (cuerpo)
  Lc.box(h.w, h.h - 3.0, h.d, 0, 3.0 + (h.h - 3.0) / 2, 0, CREAM); // planta alta volada sobre los soportales
  Lc.box(h.w + 0.3, 0.3, h.d + 0.3, 0, 3.0, 0, WHITE);
  Lc.box(h.w + 0.3, 0.22, h.d + 0.3, 0, h.h - 0.11, 0, WHITE);
  Lc.put(hipGeo(h.w + 1, h.d + 1, 2.2, 2.2), 0xd9703c, 0, h.h, 0);
  for (let k = 0; k < 5; k++) { // columnas de los soportales
    const lx = -h.w / 2 + 0.6 + (k * (h.w - 1.2)) / 4;
    Lc.cyl(0.3, 0.34, 2.7, 10, lx, 0.0, h.d / 2 - 0.5, WHITE);
    Lc.box(0.8, 0.3, 0.8, lx, 2.85, h.d / 2 - 0.5, WHITE);
  }
  Lc.box(h.w - 0.3, 0.35, 0.5, 0, 2.7, h.d / 2 - 0.5, 0xff8f7a);
  Lc.put(archGeo(1.5, 2.4, 0.1), 0x4a2f1c, 0, 0, -h.d / 2 + body + 0.03); // puerta en el fondo de los soportales
  for (const lx of [-h.w / 3, h.w / 3]) Lc.gbox(0.8, 1.1, 0.06, lx, 1.5, -h.d / 2 + body + 0.04, WARM);
  for (const lx of [-h.w / 3, 0, h.w / 3]) { Lc.box(1.02, 1.3, 0.05, lx, 4.6, h.d / 2 + 0.02, WHITE); Lc.gbox(0.8, 1.05, 0.05, lx, 4.6, h.d / 2 + 0.05, WARM); for (const s of [-1, 1]) Lc.box(0.34, 1.1, 0.05, lx + s * 0.68, 4.6, h.d / 2 + 0.07, 0x1f8f8a); }
  const pole = Lc.P(h.w / 2 - 0.4, 0); M.box("solid", 0.1, 3.4, 0.1, pole.x, h.h + 1.8, pole.z, 0x444444);
  M.box("solid", 1.5, 0.9, 0.04, pole.x, h.h + 3.0, pole.z, 0x2fc4b8, h.ry + Math.PI / 2);
  const s = textSprite("Aduana", "#ffe9a0", 0.6); const p = Lc.P(0, h.d / 2 + 0.3); s.position.set(p.x, 5.8, p.z); ROOT.add(s);
  for (let k = 0; k < 2; k++) { const q = Lc.P(-h.w / 2 + 0.1, h.d / 2 - 0.15 - k * 1.5); bouga(M, r, q.x, 3.6, q.z, 1, 4); }
}
function warehouse(M: Merge, glow: Merge, h: PortHouse, r: () => number) {
  M.at(h.x, h.z);
  const Lc = local(M, glow, h), wood = [0xb5835a, 0xa3584a, 0xc79a5f][Math.floor(hash2(h.x, h.z) * 3)]!;
  Lc.box(h.w, h.h, h.d, 0, h.h / 2, 0, wood);
  Lc.box(h.w + 0.12, 0.5, h.d + 0.12, 0, 0.25, 0, 0x6b5a45);
  for (let k = 1; k < 6; k++) for (const sz of [-1, 1]) Lc.box(0.12, h.h, 0.12, -h.w / 2 + (k * h.w) / 6, h.h / 2, sz * (h.d / 2 + 0.02), 0x5a3e24); // tablones verticales
  gable(M, h, h.w, h.d, 2.4, 0.5, h.h, 0xc4552f);
  triFront(M, h, h.w, 2.4, h.h, wood, h.d / 2);
  triFront(M, h, h.w, 2.4, h.h, wood, -h.d / 2);
  for (const s of [-1, 1]) { Lc.put(archGeo(1.5, 3.4, 0.1), 0x3a2616, s * 0.78, 0, h.d / 2 + 0.05); Lc.box(1.5, 0.12, 0.05, s * 0.78, 1.0, h.d / 2 + 0.13, 0x2a2a2a); Lc.box(1.5, 0.12, 0.05, s * 0.78, 2.3, h.d / 2 + 0.13, 0x2a2a2a); }
  Lc.box(3.5, 0.2, 0.2, 0, 3.7, h.d / 2 + 0.1, WHITE);
  Lc.put(archGeo(1.0, 1.2, 0.1), 0x3a2616, 0, h.h + 0.3, h.d / 2 + 0.06); // trampilla del desván
  Lc.box(0.15, 0.15, 1.7, 0, h.h + 1.7, h.d / 2 + 0.5, 0x333333); // pescante con polea
  Lc.box(0.05, 1.3, 0.05, 0, h.h + 1.0, h.d / 2 + 1.25, 0xb59a6a);
  for (const lx of [-h.w / 2 + 1.2, h.w / 2 - 1.2]) { Lc.box(0.75, 1.0, 0.05, lx, 1.7, h.d / 2 + 0.03, WHITE); Lc.gbox(0.55, 0.8, 0.05, lx, 1.7, h.d / 2 + 0.05, WARM); }
  const p = Lc.P(h.w / 2 - 0.1, h.d / 2 + 0.1); bouga(M, r, p.x, h.h - 0.5, p.z, 1.1, 5);
}

// ---------------------------------------------------------------- muralla
function walls(M: Merge, glow: Merge) {
  const W = PORT_WALL, STONE = 0xe6d2a8, STONE_D = 0xc9b283, CAP = 0xd9703c;
  const run = (a0: number, a1: number, fixed: number, alongZ: boolean) => {
    if (a1 - a0 < 0.1) return;
    const mid = (a0 + a1) / 2, len = a1 - a0;
    M.at(alongZ ? fixed : mid, alongZ ? mid : fixed);
    const x = alongZ ? fixed : mid, z = alongZ ? mid : fixed;
    M.box("solid", alongZ ? W.t : len, W.h, alongZ ? len : W.t, x, W.h / 2, z, STONE);
    M.box("solid", alongZ ? W.t + 0.3 : len, 0.7, alongZ ? len : W.t + 0.3, x, 0.35, z, STONE_D); // zócalo
    M.box("solid", alongZ ? W.t + 0.3 : len, 0.35, alongZ ? len : W.t + 0.3, x, W.h - 0.2, z, CAP);
    for (let d = a0 + 1.0; d < a1 - 0.5; d += 2.2) { // almenas
      M.at(alongZ ? fixed : d, alongZ ? d : fixed);
      M.box("solid", alongZ ? W.t + 0.1 : 1.1, 0.95, alongZ ? 1.1 : W.t + 0.1, alongZ ? fixed : d, W.h + 0.45, alongZ ? d : fixed, STONE);
    }
    const slits = Math.floor(len / 14);
    for (let k = 1; k <= slits; k++) { const d = a0 + (k * len) / (slits + 1); M.at(alongZ ? fixed : d, alongZ ? d : fixed); for (const s of [-1, 1]) glow.box("glow", alongZ ? 0.06 : 0.22, 1.1, alongZ ? 0.22 : 0.06, alongZ ? fixed + s * (W.t / 2 + 0.03) : d, W.h - 1.6, alongZ ? d : fixed + s * (W.t / 2 + 0.03), WARM); }
  };
  run(-W.z, -W.mainGate, W.x, true); run(W.mainGate, W.z, W.x, true);
  for (const [sd, gx] of [[-1, W.northGateX], [1, W.southGateX]] as const) { run(W.x, gx - W.sideGate / 2, sd * W.z, false); run(gx + W.sideGate / 2, W.xEnd, sd * W.z, false); }
  const tower = (x: number, z: number) => {
    M.at(x, z);
    M.cyl("solid", 2.0, 2.0, 0.9, 14, x, 0, z, STONE_D);
    M.cyl("solid", 1.9, 2.0, W.h + 3, 14, x, 0.5, z, STONE);
    M.cyl("solid", 2.4, 2.4, 0.5, 14, x, W.h + 2.4, z, STONE_D);
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; M.box("solid", 0.8, 0.8, 0.8, x + Math.cos(a) * 2.2, W.h + 3.3, z + Math.sin(a) * 2.2, STONE, -a); }
    M.put("solid", flareConeGeo(2.3, 3.2, 14), 0x1f9e96, x, W.h + 2.9, z);
    M.box("solid", 0.1, 2.0, 0.1, x, W.h + 6.5, z, 0x444444); M.box("solid", 1.4, 0.8, 0.05, x + 0.7, W.h + 7.0, z, 0xff5f7e);
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) glow.box("glow", 0.22, 1.2, 0.22, x + Math.sin(a) * 2.05, W.h - 0.5, z + Math.cos(a) * 2.05, WARM, a);
  };
  for (const [x, z] of [[W.x, -W.z], [W.x, W.z], [W.x, -W.mainGate - 2.6], [W.x, W.mainGate + 2.6], [W.xEnd, -W.z], [W.xEnd, W.z]] as const) tower(x, z);
  // dinteles de las puertas (a más de 3,8 m: se pasa por debajo) con cornisa y banderas
  const lintel = (x: number, z: number, alongZ: boolean, span: number) => {
    M.at(x, z);
    M.box("solid", alongZ ? W.t + 0.1 : span + 1.4, 2.7, alongZ ? span + 1.4 : W.t + 0.1, x, W.h - 1.35, z, STONE);
    M.box("solid", alongZ ? W.t + 0.3 : span + 1.4, 0.3, alongZ ? span + 1.4 : W.t + 0.3, x, 3.9, z, 0xff8f7a);
    for (const s of [-1, 1]) { const px = alongZ ? x + s * (W.t / 2 + 0.08) : x, pz = alongZ ? z : z + s * (W.t / 2 + 0.08); M.put("solid", bannerGeo(1.2, 3), s > 0 ? 0x2fc4b8 : 0xff5f7e, px, W.h - 0.2, pz, alongZ ? Math.PI / 2 : 0); }
  };
  lintel(W.x, 0, true, 2 * W.mainGate);
  lintel(W.northGateX, -W.z, false, W.sideGate); lintel(W.southGateX, W.z, false, W.sideGate);
  const s = textSprite("Puerta del Almirante", "#ffe9a0", 1.1); s.position.set(W.x - 0.5, W.h + 2.2, 0); ROOT.add(s);
}

// ---------------------------------------------------------------- piezas de la ciudad vieja que no se dibujaban
function oldTown(M: Merge, glow: Merge) {
  // mercadillo de la plaza del Ancla (tres puestos con toldo, mirando al ancla)
  for (const m of PORT_MARKET) {
    M.at(m.x, m.z);
    const Lc = local(M, glow, { x: m.x, z: m.z, ry: m.ry });
    Lc.box(1.9, 0.95, 1.1, 0, 0.475, 0, TIMBER);
    Lc.box(2.0, 0.08, 1.2, 0, 0.97, 0, 0xfff1d6);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) Lc.box(0.07, 2.5, 0.07, sx * 0.95, 1.25, sz * 0.58, TIMBER_D);
    const c1 = m.goods === "fruit" ? 0xff8f3a : m.goods === "spice" ? 0xff5f7e : 0x2fc4b8;
    for (let k = 0; k < 6; k++) { const g = new THREE.BoxGeometry(0.46, 0.05, 1.7); g.translate(0, 0, 0.85); g.rotateX(0.3); Lc.put(g, k % 2 ? WHITE : c1, -1.15 + 0.46 * (k + 0.5), 2.62, -0.8); }
    for (let k = 0; k < 5; k++) {
      const lx = -0.75 + k * 0.38;
      if (m.goods === "fruit") { const p = Lc.P(lx, 0.1 * (k % 2)); blob(M, p.x, 1.15, p.z, 0.17, [0xff8f3a, 0xa8e063, 0xff5f5f, 0xffd23a, 0x8f5a2e][k]!); }
      else if (m.goods === "spice") { const g = new THREE.ConeGeometry(0.2, 0.3, 7); g.translate(0, 0.15, 0); Lc.put(g, [0xd9533f, 0xffc23a, 0x8f5a2e, 0x7aa83a, 0xff8f3a][k]!, lx, 1.01, 0.05); }
      else Lc.box(0.34, 0.14 + (k % 3) * 0.06, 0.5, lx, 1.07 + (k % 3) * 0.03, 0, STRIPES[k]!);
    }
    if (m.goods === "cloth") for (let k = 0; k < 3; k++) Lc.box(0.5, 0.9, 0.03, -0.7 + k * 0.7, 1.9, -0.55, STRIPES[k + 2]!);
  }
  // fuente pequeña de la plaza (al oeste del ancla)
  const F = PORT_FOUNTAIN; M.at(F.x, F.z);
  basin(M, F.x, F.z, F.r + 0.15, 0.8);
  M.cyl("solid", 0.2, 0.28, 1.5, 8, F.x, 0.3, F.z, 0xe9dcc3);
  M.put("solid", bowl(0.8, 0.35), 0xe9dcc3, F.x, 1.45, F.z);
}
function bowl(r: number, d: number) {
  const pts = [new THREE.Vector2(0.001, 0), new THREE.Vector2(r * 0.4, 0.04), new THREE.Vector2(r, d), new THREE.Vector2(r * 1.04, d + 0.06), new THREE.Vector2(r * 0.96, d + 0.08), new THREE.Vector2(r * 0.8, d * 0.6), new THREE.Vector2(0.001, d * 0.5)];
  return new THREE.LatheGeometry(pts, 20);
}
function basin(M: Merge, x: number, z: number, R: number, hh: number) {
  const pts = [new THREE.Vector2(R, 0), new THREE.Vector2(R, hh), new THREE.Vector2(R - 0.5, hh + 0.05), new THREE.Vector2(R - 0.5, 0.45)];
  M.put("solid", new THREE.LatheGeometry(pts, 28), 0xf0e4cc, x, 0, z);
  M.cyl("solid", R - 0.45, R - 0.45, 0.4, 28, x, 0, z, 0x8f8878);
}

// ---------------------------------------------------------------- Palacio del Almirante
function palace(M: Merge, glow: Merge, r: () => number) {
  const P = PALACE, CREAM = 0xfff0d6, WING = 0xffc2ad, GOLD = 0xe8b830, DARK = 0x4a2f1c, PODIUM = 0xeadcc2;
  M.at(P.x, P.z);
  const X = (lx: number) => P.x + lx, Z = (lz: number) => P.z + lz;
  const box = (w: number, h: number, d: number, lx: number, y: number, lz: number, c: number) => M.box("solid", w, h, d, X(lx), y, Z(lz), c);
  const gbox = (w: number, h: number, d: number, lx: number, y: number, lz: number, c: number) => glow.box("glow", w, h, d, X(lx), y, Z(lz), c);
  const PY = P.podium;
  box(P.w + 0.5, PY, 19.4, 0, PY / 2, -1.5, PODIUM);
  box(P.w + 0.6, 0.12, 19.5, 0, PY + 0.02, -1.5, 0xd9c9a8);
  box(10.4, 0.3, 1.6, 0, 0.15, 10.2, PODIUM); box(10.0, 0.6, 1.4, 0, 0.3, 8.7, PODIUM); // escalinata (dos peldaños y el zócalo)
  for (const s of [-1, 1]) { box(0.9, 1.0, 3.4, s * 5.6, 0.5, 9.6, 0xd9c9a8); M.put("solid", new THREE.SphereGeometry(0.5, 8, 6), GOLD, X(s * 5.6), 1.2, Z(9.6)); }
  // cuerpo central
  box(18, 10, 15, 0, PY + 5, -3.5, CREAM);
  box(18.5, 0.5, 15.5, 0, PY + 10.1, -3.5, WHITE); box(18.4, 0.6, 15.4, 0, PY + 3.6, -3.5, WHITE);
  box(18.4, 0.6, 15.4, 0, PY + 6.9, -3.5, WHITE);
  // pórtico: ocho columnas, arquitrabe y frontón con el sol de oro
  for (let k = 0; k < 8; k++) {
    const lx = -8.4 + k * 2.4; M.cyl("solid", 0.4, 0.46, 5.9, 12, X(lx), PY, Z(6.9), WHITE);
    box(1.15, 0.3, 1.15, lx, PY + 0.15, 6.9, 0xd9c9a8); box(1.2, 0.35, 1.2, lx, PY + 6.0, 6.9, WHITE);
  }
  box(19.2, 0.9, 4.6, 0, PY + 6.6, 5.7, WHITE);
  { const sh = new THREE.Shape(); sh.moveTo(-9.8, 0); sh.lineTo(9.8, 0); sh.lineTo(0, 2.7); sh.closePath(); M.put("solid", new THREE.ExtrudeGeometry(sh, { depth: 0.9, bevelEnabled: false }), 0xff8f7a, X(0), PY + 7.0, Z(7.9)); }
  { const g = new THREE.CylinderGeometry(0.85, 0.85, 0.1, 16); g.rotateX(Math.PI / 2); glow.put("glow", g, 0xffd25a, X(0), PY + 8.1, Z(8.82)); }
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; M.box("solid", 0.12, 0.7, 0.06, X(Math.sin(a) * 1.3), PY + 8.1 + Math.cos(a) * 1.3, Z(8.85), GOLD, 0, 0, -a); }
  // gran puerta y ventanas del cuerpo central (entre las columnas)
  M.put("solid", archGeo(3.8, 5.0, 0.15), WHITE, X(0), PY, Z(4.04));
  M.put("solid", archGeo(3.1, 4.5, 0.25), DARK, X(0), PY, Z(4.1));
  M.put("solid", archGeo(1.5, 4.5, 0.12), 0x6b4a2b, X(-0.78), PY, Z(4.2)); M.put("solid", archGeo(1.5, 4.5, 0.12), 0x6b4a2b, X(0.78), PY, Z(4.2));
  for (const lx of [-6.6, -3.6, 3.6, 6.6]) for (const y of [PY + 1.3, PY + 4.3, PY + 8.1]) {
    box(1.3, 1.9, 0.08, lx, y + 0.9, 4.03, WHITE); gbox(1.0, 1.55, 0.08, lx, y + 0.9, 4.07, WARM);
    for (const s of [-1, 1]) box(0.45, 1.6, 0.08, lx + s * 0.88, y + 0.9, 4.1, 0x1f8f8a);
  }
  for (let k = 0; k < 7; k++) M.put("solid", bannerGeo(0.9, 3.2), k % 2 ? 0x2fc4b8 : 0xff5f7e, X(-7.2 + k * 2.4), PY + 6.7, Z(8.1)); // estandartes entre columnas
  // alas con soportales
  for (const s of [-1, 1]) {
    box(10, 7.2, 15, s * 14, PY + 3.6, -3.5, WING);
    box(10.4, 0.5, 15.4, s * 14, PY + 7.3, -3.5, WHITE); box(10.4, 0.5, 15.4, s * 14, PY + 3.7, -3.5, WHITE);
    M.put("solid", hipGeo(10.8, 16, 2.8, 8), TEAL, X(s * 14), PY + 7.5, Z(-3.5));
    for (let k = 0; k < 4; k++) { const lx = s * (10.5 + k * 2.5); M.cyl("solid", 0.28, 0.32, 3.4, 10, X(lx), PY, Z(6.9), WHITE); box(0.8, 0.3, 0.8, lx, PY + 3.4, 6.9, WHITE); }
    box(9.8, 0.55, 3.8, s * 14, PY + 3.7, 6.0, WHITE); box(9.8, 0.7, 0.18, s * 14, PY + 4.3, 7.9, 0xff8f7a);
    for (let k = 0; k < 4; k++) {
      const lx = s * (10.9 + k * 2.4);
      for (const y of [PY + 1.0, PY + 4.8]) { box(1.1, 1.7, 0.08, lx, y + 0.8, 4.03, WHITE); gbox(0.85, 1.4, 0.08, lx, y + 0.8, 4.07, WARM); }
    }
    for (let k = 0; k < 3; k++) for (const y of [PY + 1.0, PY + 4.8]) { box(0.08, 1.7, 1.1, s * 19.03, y + 0.8, -8 + k * 4, WHITE); gbox(0.08, 1.4, 0.85, s * 19.07, y + 0.8, -8 + k * 4, WARM); }
    // torreón
    const tx = X(s * 16.6), tz = Z(-8.5);
    M.cyl("solid", 2.3, 2.4, 11.5, 14, tx, PY, tz, CREAM);
    M.cyl("solid", 2.5, 2.5, 0.5, 14, tx, PY + 10.3, tz, WHITE);
    M.put("solid", flareConeGeo(2.5, 4.2, 14), 0xd9703c, tx, PY + 11.0, tz);
    M.box("solid", 0.1, 3, 0.1, tx, PY + 15.1, tz, GOLD);
    for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; glow.box("glow", 0.5, 1.1, 0.1, tx + Math.sin(a) * 2.35, PY + 7.5, tz + Math.cos(a) * 2.35, WARM, a); }
    M.box("solid", 1.6, 0.9, 0.05, tx + 0.8, PY + 17.4, tz, s > 0 ? 0x2fc4b8 : 0xff5f7e);
    // asta de bandera en el frente de cada ala
    M.cyl("solid", 0.07, 0.09, 8.5, 6, X(s * 18.2), PY, Z(7.4), GOLD);
    M.put("solid", bannerGeo(1.3, 3.4), s > 0 ? 0x2fc4b8 : 0xff5f7e, X(s * 18.2), PY + 8.4, Z(7.5));
    M.box("solid", 0.18, 0.18, 0.18, X(s * 18.2), PY + 8.55, Z(7.4), GOLD);
  }
  for (let k = 0; k < 5; k++) { bouga(M, r, X(-8 + k * 4), PY + 6.1, Z(8.15), 1.4, 6); bouga(M, r, X(-17 + k * 8.5), PY + 3.3, Z(7.95), 1.1, 4); }
  // tambor y cúpula de azulejos, linterna, aguja y bandera del Almirante
  const dy = PY + 10.4;
  M.cyl("solid", 5.4, 5.6, 3.6, 24, X(0), dy, Z(-3.5), CREAM);
  M.cyl("solid", 5.8, 5.8, 0.5, 24, X(0), dy + 3.6, Z(-3.5), WHITE);
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; M.put("solid", archGeo(0.9, 2.0, 0.1), WHITE, X(Math.sin(a) * 5.5), dy + 0.9, Z(-3.5 + Math.cos(a) * 5.5), a); glow.box("glow", 0.55, 1.4, 0.06, X(Math.sin(a) * 5.58), dy + 1.7, Z(-3.5 + Math.cos(a) * 5.58), WARM, a); }
  const dome = new THREE.SphereGeometry(5.7, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  M.put("solid", dome, 0x16b3a6, X(0), dy + 4.0, Z(-3.5));
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; M.put("solid", new THREE.TorusGeometry(5.75, 0.09, 4, 14, Math.PI / 2), GOLD, X(0), dy + 4.0, Z(-3.5), a + Math.PI / 2, 0, 0); }
  M.cyl("solid", 1.2, 1.4, 2.4, 12, X(0), dy + 9.4, Z(-3.5), WHITE);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; glow.box("glow", 0.4, 1.3, 0.08, X(Math.sin(a) * 1.25), dy + 10.0, Z(-3.5 + Math.cos(a) * 1.25), 0xfff0b0, a); }
  M.put("solid", flareConeGeo(1.4, 2.2, 12), GOLD, X(0), dy + 11.8, Z(-3.5));
  M.cyl("solid", 0.06, 0.08, 4.5, 6, X(0), dy + 13.8, Z(-3.5), GOLD);
  M.box("solid", 2.3, 1.2, 0.05, X(1.2), dy + 17.2, Z(-3.5), 0x2fc4b8); M.box("solid", 2.3, 0.4, 0.06, X(1.2), dy + 17.2, Z(-3.5), 0xfff8ec);
  // farolas sobre el zócalo, a ambos lados de la escalinata
  for (const s of [-1, 1]) { const p = new THREE.CylinderGeometry(0.08, 0.1, 3.4, 6); p.translate(0, 1.7, 0); M.put("solid", p, 0x2e2c2b, X(s * 3.3), PY + 0.0, Z(7.5)); glow.box("glow", 0.3, 0.45, 0.3, X(s * 3.3), PY + 3.6, Z(7.5), WARM); }
  const sp = textSprite("Palacio del Almirante", "#ffe9a0", 1.25); sp.position.set(X(0), PY + 13.2, Z(9)); ROOT.add(sp);
}

// ---------------------------------------------------------------- jardines, plaza, mercado, plantas
function gardens(M: Merge, glow: Merge, r: () => number) {
  const C = CAPITAL_PLAZA, FO = CAPITAL_FOUNTAIN;
  M.at(C.x, C.z);
  // fuente grande: pila, pedestal con tres tazas y un remate
  basin(M, FO.x, FO.z, FO.r, 0.95);
  M.cyl("solid", FO.r + 0.35, FO.r + 0.35, 0.18, 28, FO.x, 0, FO.z, 0xd9c9a8);
  M.cyl("solid", 0.55, 0.8, 1.6, 12, FO.x, 0.3, FO.z, 0xf0e4cc);
  M.put("solid", bowl(2.3, 0.7), 0xf0e4cc, FO.x, 1.7, FO.z);
  M.cyl("solid", 0.3, 0.42, 1.5, 10, FO.x, 1.9, FO.z, 0xf0e4cc);
  M.put("solid", bowl(1.2, 0.45), 0xf0e4cc, FO.x, 3.2, FO.z);
  M.cyl("solid", 0.16, 0.22, 1.1, 8, FO.x, 3.3, FO.z, 0xf0e4cc);
  M.put("solid", new THREE.SphereGeometry(0.22, 8, 6), 0x16b3a6, FO.x, 4.55, FO.z);
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4; const g = new THREE.SphereGeometry(0.4, 8, 6); g.scale(1.6, 0.6, 0.6); M.put("solid", g, 0x16b3a6, FO.x + Math.cos(a) * (FO.r - 0.7), 0.95, FO.z + Math.sin(a) * (FO.r - 0.7), -a); } // delfines en el borde
  const water = new THREE.Mesh(new THREE.CircleGeometry(FO.r - 0.5, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x35c9d8, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.88 }));
  water.position.set(FO.x, 0.72, FO.z); ROOT.add(water);
  const w2 = new THREE.Mesh(new THREE.CircleGeometry(2.0, 24).rotateX(-Math.PI / 2), water.material); w2.position.set(FO.x, 2.34, FO.z); ROOT.add(w2);
  const w3 = new THREE.Mesh(new THREE.CircleGeometry(1.05, 20).rotateX(-Math.PI / 2), water.material); w3.position.set(FO.x, 3.62, FO.z); ROOT.add(w3);
  // glorietas de buganvilla del borde de la plaza (dos postes, viga, racimos y farolillo)
  for (const A of ARBORS) {
    M.at(A.x, A.z);
    for (const p of A.posts) { M.cyl("solid", 0.14, 0.18, 3.3, 8, p.x, 0, p.z, 0xffffff); M.box("solid", 0.4, 0.3, 0.4, p.x, 0, p.z, 0xd9c9a8); }
    const ry = -A.a - Math.PI / 2;
    M.box("solid", 3.9, 0.18, 0.34, A.x, 3.35, A.z, TIMBER, ry);
    const tx = -Math.sin(A.a), tz = Math.cos(A.a);
    for (let k = 0; k < 9; k++) { const t = (k - 4) / 4 * 1.7; bouga(M, r, A.x + tx * t, 3.55 + (r() - 0.5) * 0.2, A.z + tz * t, 1.1, 4); }
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const p = A.posts[s > 0 ? 1 : 0]!; bouga(M, r, p.x, 1.2 + k * 0.9, p.z, 0.6, 3); }
    glow.box("glow", 0.26, 0.4, 0.26, A.x, 3.0, A.z, 0xff9f43);
  }
  // parterres a ras de suelo con borde de piedra y flores, a los dos lados de la escalinata y junto al Paseo
  const bed = (cx: number, cz: number, w: number, d: number) => {
    M.at(cx, cz);
    M.box("solid", w + 0.3, 0.3, d + 0.3, cx, 0.15, cz, 0xd9c9a8);
    M.box("solid", w, 0.34, d, cx, 0.17, cz, 0x3f7a2e);
    const n = Math.round(w * d * 0.9);
    for (let i = 0; i < n; i++) M.put("solid", new THREE.IcosahedronGeometry(0.11 + r() * 0.07, 0), [0xff5f7e, 0xffc23a, 0xff8f3a, 0xff9ec7, 0xb7a4f5, 0xffffff][Math.floor(r() * 6)]!, cx + (r() - 0.5) * (w - 0.3), 0.36, cz + (r() - 0.5) * (d - 0.3));
  };
  for (const s of [-1, 1]) { bed(C.x + s * 16.8, -22.2, 4.6, 6.5); bed(C.x + s * 17.4, -11, 3.6, 6); bed(C.x + s * 8.2, -24.6, 3.8, 1.6); }
  // plantas con colisión
  for (const p of CAPITAL_PLANTS) drawPlant(M, p);
  // paseo
  for (const s of [-1, 1]) { M.at(PX - 109, 0); M.box("solid", 66, 0.06, 0.3, PX - 109, 0.03, s * 4.3, s > 0 ? 0xff8f7a : 0x5fd3c8); }
  const sp = textSprite(C.name, "#ffd1ec", 0.7); sp.position.set(FO.x, 8.2, FO.z); ROOT.add(sp);
}
/** Planta con colisión (platanera o hibisco; las palmeras van instanciadas). */
export function drawPlant(M: Merge, p: { x: number; z: number; s: number; kind: string }) {
  {
    M.at(p.x, p.z);
    if (p.kind === "banana") {
      M.cyl("solid", 0.16 * p.s, 0.22 * p.s, 2.9 * p.s, 7, p.x, 0, p.z, 0x6e8f3a);
      for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2 + p.x; leaf(M, p.x, 2.9 * p.s, p.z, 1.5 * p.s, 0.6 * p.s, a, 0.2 + (k % 3) * 0.1, k % 2 ? 0x4aa83a : 0x5fbb44); }
      M.cone("solid", 0.1, 0.35, 5, p.x + 0.2, 2.2 * p.s, p.z, 0x8f2a5a);
    } else if (p.kind === "hibiscus") {
      for (let k = 0; k < 4; k++) blob(M, p.x + Math.cos(k * 1.7) * 0.28, 0.55 * p.s + (k % 2) * 0.25, p.z + Math.sin(k * 1.7) * 0.28, 0.45 * p.s, k % 2 ? LEAF_D : LEAF);
      for (let k = 0; k < 8; k++) blob(M, p.x + Math.cos(k * 2.3) * 0.5 * p.s, 0.6 * p.s + (k % 3) * 0.28, p.z + Math.sin(k * 2.3) * 0.5 * p.s, 0.1, [0xff2a4d, 0xff5f9e, 0xffb02a, 0xff7a2a][k % 4]!);
    }
  }
}

/** Mercado de puestos con toldo (Especias y Mercado Grande). */
export function stallMarket(M: Merge, glow: Merge, r: () => number, stalls: { x: number; z: number; ry: number; w: number; d: number; awning: number; goods: number }[], S: { x0: number; x1: number; z0: number; z1: number; name: string }) {
  const GOODS = [[0xd9533f, 0xffc23a, 0x8f5a2e, 0x7aa83a, 0xff8f3a], [0xffc23a, 0xff8f3a, 0xd9533f, 0xb7742e, 0xf2e2b8], [0x8f2a5a, 0xd9533f, 0xffc23a, 0x66d36e, 0xff9ec7], [0xf2e2b8, 0xb7742e, 0xd9533f, 0x7aa83a, 0xffc23a], [0xff5f7e, 0xffc23a, 0x2fc4b8, 0x8f6df2, 0x66d36e]];
  for (const st of stalls) {
    M.at(st.x, st.z);
    const Lc = local(M, glow, st), colors = GOODS[st.goods]!;
    Lc.box(st.w - 0.2, 0.95, 1.2, 0, 0.475, 0.35, TIMBER);
    Lc.box(st.w - 0.1, 0.08, 1.3, 0, 0.99, 0.35, 0xfff1d6);
    for (const sx of [-1, 1]) { Lc.box(0.09, 3.0, 0.09, sx * (st.w / 2 - 0.1), 1.5, 0.92, TIMBER_D); Lc.box(0.09, 2.6, 0.09, sx * (st.w / 2 - 0.1), 1.3, -0.9, TIMBER_D); }
    Lc.box(st.w - 0.2, 1.9, 0.06, 0, 1.4, -0.95, st.awning); // tela del fondo
    const n = 8, sw = (st.w + 0.2) / n;
    for (let k = 0; k < n; k++) {
      const g = new THREE.BoxGeometry(sw, 0.05, 2.9); g.translate(0, 0, 1.45); g.rotateX(0.14);
      Lc.put(g, k % 2 ? WHITE : st.awning, -st.w / 2 - 0.1 + sw * (k + 0.5), 2.62, -0.95);
      Lc.box(sw, 0.28, 0.04, -st.w / 2 - 0.1 + sw * (k + 0.5), 2.2, 1.95, k % 2 ? WHITE : st.awning); // volante
    }
    for (let k = 0; k < 5; k++) {
      const lx = -st.w / 2 + 0.6 + k * 0.75;
      const g = new THREE.ConeGeometry(0.28, 0.34, 8); g.translate(0, 0.17, 0); Lc.put(g, colors[k]!, lx, 1.03, 0.55);
      Lc.cyl(0.33, 0.28, 0.14, 8, lx, 0.99, 0.55, 0x8f5a2e);
    }
    Lc.box(0.5, 0.45, 0.35, -st.w / 2 + 0.5, 0.22, -0.2, 0xd9c28f); Lc.box(0.5, 0.4, 0.35, st.w / 2 - 0.5, 0.2, -0.2, 0xc7a96a); // sacos
    for (let k = 0; k < 3; k++) Lc.box(0.07, 0.4, 0.07, -0.7 + k * 0.7, 2.0, 1.4, 0xd9231f); // ristras de guindillas
    if (hash2(st.x, st.z) < 0.5) { const p = Lc.P(st.w / 2 - 0.1, 0.9); bouga(M, r, p.x, 3.1, p.z, 0.9, 3); }
  }
  M.at(S.x0, S.z0);
  const sp = textSprite(S.name, "#ffe0a0", 0.7); sp.position.set((S.x0 + S.x1) / 2, 6.0, (S.z0 + S.z1) / 2); ROOT.add(sp);
}

// ---------------------------------------------------------------- guirnaldas
function garlands(M: Merge, glow: Merge, r: () => number) {
  const done = new Set<string>();
  const hs = PORT_HOUSES.filter(h => !h.lod && !h.stilts && h.kind !== "chapel" && h.kind !== "warehouse");
  for (const h of hs) {
    const nz = rotAt(h, 0, 1), fx = nz.x - h.x, fz = nz.z - h.z; // normal de la fachada
    const fa = rotAt(h, 0, h.d / 2);
    for (const o of hs) {
      if (o === h) continue;
      const ow = rotAt(o, 0, 1), ox = ow.x - o.x, oz = ow.z - o.z;
      if (ox * fx + oz * fz > -0.9) continue; // se miran de frente
      const ofa = rotAt(o, 0, o.d / 2), dx = ofa.x - fa.x, dz = ofa.z - fa.z, dn = dx * fx + dz * fz, lat = Math.abs(-dx * fz + dz * fx);
      if (dn < 4 || dn > 12 || lat > 1.8) continue;
      const key = [PORT_HOUSES.indexOf(h), PORT_HOUSES.indexOf(o)].sort().join("-");
      if (done.has(key)) continue; done.add(key);
      // el cordón y las banderitas quedan siempre por encima de 2 m (se pasa por debajo)
      const y = Math.min(5.2, Math.max(2.6, Math.min(h.h, o.h) - 0.25)), sag = Math.max(0.1, Math.min(dn * 0.08, y - 2.5));
      M.at(fa.x, fa.z);
      bunting(M, glow, r, { x: fa.x + fx * 0.15, y, z: fa.z + fz * 0.15 }, { x: ofa.x + ox * 0.15, y, z: ofa.z + oz * 0.15 }, sag);
    }
  }
  // puestos de las Especias: entre las filas que se miran
  for (const s of SPICE_STALLS.filter(q => q.ry === 0)) {
    const o = SPICE_STALLS.find(q => q.ry !== 0 && Math.abs(q.x - s.x) < 0.1)!;
    for (const sx of [-1, 1]) { M.at(s.x, s.z); bunting(M, glow, r, { x: s.x + sx * (s.w / 2 - 0.1), y: 3.0, z: s.z + 0.92 }, { x: o.x + sx * (s.w / 2 - 0.1), y: 3.0, z: o.z - 0.92 }, 0.5); }
  }
  // postes del Paseo (pares) y cordones a lo largo
  for (let i = 0; i < GARLAND_POLES.length; i += 2) {
    const a = GARLAND_POLES[i]!, b = GARLAND_POLES[i + 1]!;
    M.at(a.x, 0); M.cyl("solid", 0.1, 0.13, a.h, 6, a.x, 0, a.z, TIMBER_D); M.cyl("solid", 0.1, 0.13, b.h, 6, b.x, 0, b.z, TIMBER_D);
    M.box("solid", 0.25, 0.25, 0.25, a.x, a.h, a.z, 0xff8f7a); M.box("solid", 0.25, 0.25, 0.25, b.x, b.h, b.z, 0x5fd3c8);
    bunting(M, glow, r, { x: a.x, y: a.h - 0.1, z: a.z }, { x: b.x, y: b.h - 0.1, z: b.z }, 0.9);
  }
  for (const [i, j] of [[0, 2], [2, 4], [4, 6], [1, 3], [3, 5], [5, 7]] as const) {
    const a = GARLAND_POLES[i]!, b = GARLAND_POLES[j]!;
    bunting(M, glow, r, { x: a.x, y: a.h - 0.1, z: a.z }, { x: b.x, y: b.h - 0.1, z: b.z }, Math.abs(a.x - b.x) * 0.04);
  }
}

// ---------------------------------------------------------------- escollera, balizas y playa
function seaside(M: Merge, glow: Merge) {
  for (const k of BREAKWATER_ROCKS) {
    M.at(k.x, k.z);
    const g = new THREE.IcosahedronGeometry(k.r * 0.85, 1), p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) { const s = 0.88 + hash2(p.getX(i) * 7 + k.x, p.getZ(i) * 5 + k.z) * 0.17; p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s); }
    M.put("solid", g, [0x9c9486, 0xb0a794, 0x857e70, 0xa59d8c][Math.floor(hash2(k.x, k.z) * 4)]!, k.x, k.r * 0.35 - 0.1, k.z, hash2(k.z, k.x) * 6, 0, 0, 1, 0.78, 1);
  }
  for (const b of BEACONS) {
    M.at(b.x, b.z);
    M.cyl("solid", b.r + 0.25, b.r + 0.3, 1.2, 10, b.x, -0.2, b.z, 0x9a9488);
    M.cyl("solid", b.r, b.r + 0.2, 4.4, 10, b.x, 1.0, b.z, 0xfff6ea);
    M.cyl("solid", b.r + 0.05, b.r + 0.05, 0.5, 10, b.x, 3.0, b.z, b.color);
    M.cyl("solid", b.r + 0.3, b.r + 0.3, 0.3, 10, b.x, 5.4, b.z, 0x444444);
    glow.cyl("glow", b.r * 0.7, b.r * 0.7, 1.4, 10, b.x, 5.7, b.z, b.color);
    M.cone("solid", b.r + 0.3, 1.1, 10, b.x, 7.1, b.z, 0x444444);
  }
  // playa sur
  for (const b of BEACH) {
    M.at(b.x, b.z);
    const Lc = local(M, glow, b), jy = (hash2(b.x, b.z) - 0.5) * 0.3;
    if (b.kind === "boat") {
      const m = createBoat("skiff"); m.group.position.set(b.x, 0.25, b.z); m.group.rotation.set(0.05, b.ry + jy, 0.12); ROOT.add(m.group);
      Lc.box(0.1, 0.1, 3.4, 1.0, 0.05, 0, TIMBER_D);
    } else if (b.kind === "rack") {
      for (const sx of [-2.4, 2.4]) Lc.cyl(0.07, 0.09, 2.1, 6, sx, 0, 0, TIMBER_D);
      Lc.box(5, 0.09, 0.09, 0, 2.0, 0, TIMBER_D);
      for (let k = 0; k < 4; k++) Lc.box(1.0, 1.2, 0.04, -1.9 + k * 1.25, 1.35, 0, [0x9a8a6a, 0x5f9ea0, 0xb89a6a, 0x7a8f6a][k]!);
    } else {
      Lc.box(4.2, 2.2, 3.2, 0, 1.1, 0, 0xb5835a);
      Lc.put(hipGeo(5.2, 4.2, 2.2, 1.6), 0xcaa35e, 0, 2.2, 0);
      Lc.put(archGeo(0.95, 1.8, 0.1), 0x3a2616, 0.6, 0, 1.62);
      Lc.gbox(0.6, 0.6, 0.05, -1.1, 1.4, 1.62, WARM);
      for (let k = 0; k < 4; k++) Lc.box(0.5, 0.05, 0.6, -1.8 + k * 1.2, 0.25, 1.6, 0xff8f7a); // un tendido de redes en el suelo
    }
  }
  for (const d of BEACH_DECOR) {
    M.at(d.x, d.z);
    if (d.kind === "umbrella") {
      const c1 = STRIPES[Math.floor(hash2(d.x, d.z) * 6)]!;
      M.cyl("solid", 0.05, 0.06, 2.6, 6, d.x, 0, d.z, 0xf0e4cc);
      const g = new THREE.ConeGeometry(1.7, 0.55, 8); g.translate(0, 0.27, 0); M.put("solid", g, c1, d.x, 2.35, d.z, d.ry);
      const g2 = new THREE.ConeGeometry(0.7, 0.58, 8); g2.translate(0, 0.29, 0); M.put("solid", g2, WHITE, d.x, 2.37, d.z, d.ry + Math.PI / 8);
      M.box("solid", 0.55, 0.12, 1.5, d.x + 1.2, 0.22, d.z, c1, d.ry); // tumbona
      M.box("solid", 0.5, 0.05, 1.0, d.x - 1.1, 0.06, d.z + 0.3, [0x5fd3c8, 0xff9ec7, 0xffcf5c][Math.floor(hash2(d.z, d.x) * 3)]!, d.ry); // toalla
    } else if (d.kind === "tiki") {
      M.cyl("solid", 0.1, 0.13, 2.1, 7, d.x, 0, d.z, 0x8a6a3a);
      M.cyl("solid", 0.16, 0.12, 0.25, 8, d.x, 2.1, d.z, 0x5a3e24);
      glow.cone("glow", 0.16, 0.5, 6, d.x, 2.3, d.z, 0xff8f2a);
      for (let k = 0; k < 3; k++) M.box("solid", 0.2, 0.05, 0.05, d.x, 1.2 + k * 0.3, d.z, 0x5a3e24, k);
    } else { // hamaca entre dos palmeras (las dibuja el grupo de palmeras): tela con comba y rayas
      const n = 9;
      for (let k = 0; k < n; k++) {
        const t = k / (n - 1), z = d.z - HAMMOCK_LEN / 2 + 0.3 + t * (HAMMOCK_LEN - 0.6), y = 1.5 - 0.7 * 4 * t * (1 - t);
        M.box("solid", 0.85, 0.05, 0.42, d.x, y, z, k % 2 ? 0xff5f7e : 0xfff1d6);
      }
      M.box("solid", 0.04, 0.04, HAMMOCK_LEN, d.x - 0.3, 1.55, d.z, 0xd9c28f);
    }
  }
}

// ---------------------------------------------------------------- props con colisión
function props(M: Merge) {
  for (const p of PORT_PROPS) {
    M.at(p.x, p.z);
    if (p.kind === "barrel") { M.cyl("solid", p.r, p.r, 0.9, 10, p.x, 0, p.z, 0x7a5634); M.cyl("solid", p.r + 0.02, p.r + 0.02, 0.07, 10, p.x, 0.25, p.z, 0x333333); M.cyl("solid", p.r + 0.02, p.r + 0.02, 0.07, 10, p.x, 0.65, p.z, 0x333333); }
    else if (p.kind === "crate") { M.box("solid", 0.9, 0.9, 0.9, p.x, 0.45, p.z, 0xa3784a, p.x); M.box("solid", 0.94, 0.1, 0.94, p.x, 0.88, p.z, 0x7a5634, p.x); }
    else { M.cyl("solid", p.r, p.r * 0.8, 0.8, 10, p.x, 0, p.z, 0xc4552f); M.cyl("solid", p.r + 0.1, p.r + 0.1, 0.12, 10, p.x, 0.75, p.z, 0xd9703c); for (let k = 0; k < 5; k++) blob(M, p.x + Math.cos(k * 1.3) * 0.35, 1.1 + (k % 2) * 0.2, p.z + Math.sin(k * 1.3) * 0.35, 0.35, k % 2 ? 0xd81b83 : LEAF); }
  }
}

// ---------------------------------------------------------------- pavimentos
function paving() {
  const mk = (color: number, rx: number, ry: number, seed: number, off = -4, lines = 6) => new THREE.MeshStandardMaterial({
    map: (() => { const t = noiseTexture(color, 0.16, { lines: lines || undefined, repeat: 1, seed }); t.repeat.set(rx, ry); return t; })(), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off,
  });
  const rect = (x0: number, x1: number, z0: number, z1: number, mat: THREE.Material, y = 0.03) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), mat); m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true; ROOT.add(m);
  };
  const under = mk(0xd9be97, 22, 17, 90, -2, 0); rect(PX - 143, PX - 11, -50, 50, under, 0.02); // suelo de tierra y arena dentro de la muralla (bajo los enlosados)
  const sand = mk(0xe6c9a8, 28, 3, 91), warm = mk(0xe0b88f, 14, 8, 92), dark = mk(0xc99b78, 20, 4, 93), rose = mk(0xf0cdb6, 10, 10, 94, -6);
  rect(PX - 142, PX - 76, -4.5, 4.5, sand);                   // Paseo de las Palmeras (hasta la calle Mayor)
  const C = CAPITAL_PLAZA;
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(C.r, 48).rotateX(-Math.PI / 2), warm); plaza.position.set(C.x, 0.035, C.z); plaza.receiveShadow = true; ROOT.add(plaza);
  rect(C.x - 5, C.x + 5, -27, -20, warm, 0.035);               // de la escalinata a la plaza
  for (const [r0, r1, c] of [[10.2, 10.8, 0xff8f7a], [7.4, 7.9, 0x5fd3c8], [5.0, 5.5, 0xffcf5c]] as const) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
    ring.position.set(C.x, 0.04, C.z + 0); ROOT.add(ring);
  }
  const S = SPICE_MARKET; rect(S.x0, S.x1, S.z0, S.z1, dark, 0.032);
  rect(PX - 141, PX - 128, -49, -5, rose, 0.03);                // Calle del Almirante (entre las casas del muro y el palacio)
  rect(PX - 90, PX - 84, -49, -5, rose, 0.03);
  rect(PX - 90, PX - 84, 5, 49, rose, 0.03);
  rect(PX - 141, PX - 90, 36, 41.5, rose, 0.03);                // Calle del Mango
  rect(PX - 90, PX - 76, 19.5, 24.5, rose, 0.03); rect(PX - 90, PX - 76, -24.5, -19.5, rose, 0.03); // las Redes llegan al barrio
  rect(PX - 128, PX - 90, 28, 30, rose, 0.03);
  void PASEO;
}

// ---------------------------------------------------------------- chorros de la fuente
function sprays() {
  const N = 220, pos = new Float32Array(N * 3), g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcff6ff, size: 0.13, transparent: true, opacity: 0.8, depthWrite: false })); pts.frustumCulled = false; ROOT.add(pts);
  const FO = CAPITAL_FOUNTAIN, r = rng(31);
  const seed = Array.from({ length: N }, (_, i) => ({ a: r() * Math.PI * 2, v: 0.8 + r() * 1.3, ph: r(), tier: i % 3 }));
  return (t: number) => {
    for (let i = 0; i < N; i++) {
      const s = seed[i]!, life = 1.6, k = ((t / life + s.ph) % 1) * life;
      const base = s.tier === 0 ? { y: 4.6, r0: 0 } : s.tier === 1 ? { y: 3.55, r0: 0.3 } : { y: 2.3, r0: 0.5 };
      const sp = s.tier === 0 ? 0.5 + s.v * 0.35 : s.v * 1.1;
      pos[i * 3] = FO.x + Math.cos(s.a) * (base.r0 + sp * k); pos[i * 3 + 1] = base.y + (s.tier === 0 ? 3.2 : 2.4) * k - 4.5 * k * k; pos[i * 3 + 2] = FO.z + Math.sin(s.a) * (base.r0 + sp * k);
      if (pos[i * 3 + 1]! < 0.75) pos[i * 3 + 1] = -50;
    }
    g.attributes.position!.needsUpdate = true;
  };
}

// ---------------------------------------------------------------- charcos de luz de noche (planos aditivos, sin luces reales)
function lightPools() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,200,110,0.85)"); gr.addColorStop(0.35, "rgba(255,170,80,0.35)"); gr.addColorStop(1, "rgba(255,150,60,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, fog: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 });
  const spots: { x: number; z: number; r: number; y: number }[] = [
    ...PORT_LAMPS.map(l => ({ x: l.x, z: l.z, r: 8, y: l.x > PX + 8 ? 0.12 : 0.06 })),
    ...BEACH_DECOR.filter(d => d.kind === "tiki").map(d => ({ x: d.x, z: d.z, r: 4.5, y: 0.06 })),
  ];
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, spots.length), o = new THREE.Object3D();
  spots.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.scale.setScalar(p.r * 2); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.frustumCulled = false; m.renderOrder = 5; m.visible = false; ROOT.add(m);
  return (n: number) => { mat.opacity = n * 0.8; m.visible = n > 0.02; };
}

// ---------------------------------------------------------------- entrada
/** Dibuja la capital y sus alrededores; lo cuelga de `root` y devuelve la animación (chorros de la fuente) y el interruptor de la noche. */
export function buildPortCity(root: THREE.Group): PortCity {
  const M = new Merge(), glow = new Merge(), r = rng(4711);
  ROOT = root;
  { const gAt = glow.at.bind(glow), mAt = M.at.bind(M); M.at = (x: number, z: number) => { mAt(x, z); gAt(x, z); }; } // las dos mallas se parten en los mismos trozos
  paving();
  for (const h of PORT_HOUSES) {
    if (h.lod) continue; // las casas de la ciudad nueva las dibuja isleCity.ts por tandas
    if (h.kind === "chapel") chapel(M, glow, h, r);
    else if (h.kind === "tavern") tavern(M, glow, h, r);
    else if (h.kind === "guildhall") guildhall(M, glow, h, r);
    else if (h.kind === "customs") customs(M, glow, h, r);
    else if (h.kind === "warehouse") warehouse(M, glow, h, r);
    else house(M, glow, h, r);
  }
  bellTower(M, glow, r);
  walls(M, glow);
  oldTown(M, glow);
  palace(M, glow, r);
  gardens(M, glow, r);
  stallMarket(M, glow, r, SPICE_STALLS, SPICE_MARKET);
  garlands(M, glow, r);
  seaside(M, glow);
  props(M);
  M.build(root); glow.build(root, false);
  const spray = sprays(), fountainPos = CAPITAL_FOUNTAIN, pools = lightPools();
  return { update(t, focus) { if (Math.abs(focus.x - fountainPos.x) < 90 && Math.abs(focus.z - fountainPos.z) < 90) spray(t); }, setNight: pools };
}
