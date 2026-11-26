import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  BOCAMINA, BOCAMINA_HILL, CAVERN, CAVE_PILLARS, DEEP_HOUSES, DEEP_LAMPS, DEEP_NAME, DEEP_REGION_X, DEEP_STAIRS, DEEP_STATUES, GREAT_FORGE, ISLES_REGION_X, LAVA_POOLS, MINE_CARTS, MINE_GALLERY,
  STALAGMITES, TUNNEL, TUNNEL_SCONCES, domeH, type DeepHouse,
} from "@mmorpg/shared";
import { Merge, archGeo, noiseTexture, rng } from "./kit";

// Forjahonda, la capital minera bajo la montaña (datos y colisiones en shared/deepforge.ts).
// La montaña y la portada se ven siempre; el túnel y la caverna solo se dibujan cuando la cámara está cerca
// (desde fuera no se ven: la roca los tapa). Nada de luces reales nuevas: brillo con materiales básicos y halos
// aditivos; las dos luces de interiores de lobby.ts se colocan en los puntos de `DEEP_ROOM_LIGHTS`.

const C = CAVERN, T = TUNNEL, S = DEEP_STAIRS, B = BOCAMINA;
/** Pie de la escalera (allí empieza la galería transitable). */
const FOOT = S.x0 + S.len;
const ROCK = 0x5a524a, ROCK_D = 0x3c3631, ROCK_L = 0x7a7064, IRON = 0x2e2c2b, TIMBER = 0x4a3320, BRASS = 0xc9973a;
const EMBER = 0xff8a2a, LAMP = 0xffb45a, CRYSTAL = [0x5ff2ff, 0xb070ff, 0x7fd0ff, 0xffd27a];

/** Luces de interior (pool de lobby.ts): la Gran Forja, la salida del túnel y la mina. */
export const DEEP_ROOM_LIGHTS = [
  { x: GREAT_FORGE.x - 8, y: 4, z: GREAT_FORGE.z, big: true }, { x: GREAT_FORGE.x + 8, y: 4, z: GREAT_FORGE.z, big: true },
  { x: GREAT_FORGE.x, y: 4, z: GREAT_FORGE.z - 8, big: true }, { x: GREAT_FORGE.x, y: 4, z: GREAT_FORGE.z + 8, big: true },
  { x: T.x1 + 5, y: 6, z: C.z, big: true }, { x: MINE_GALLERY.x - 6, y: 5, z: C.z, big: false },
  ...LAVA_POOLS.map(p => ({ x: p.x, y: 2.5, z: p.z, big: false })),
];

/** Ruido barato con frecuencias enteras en el ángulo (sin costuras al dar la vuelta). */
const ang = (a: number, y: number, s: number) =>
  Math.sin(a * 7 + y * 0.11 + s) * 0.5 + Math.sin(a * 13 - y * 0.23 + s * 2.1) * 0.3 + Math.sin(a * 29 + y * 0.5 + s * 0.7) * 0.2;

function radialTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function lavaTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, r = rng(77);
  g.fillStyle = "#c2360c"; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 90; i++) {
    const x = r() * 128, y = r() * 128, s = 4 + r() * 16, gr = g.createRadialGradient(x, y, 0, x, y, s);
    const hot = r() < 0.5;
    gr.addColorStop(0, hot ? "rgba(255,230,120,.95)" : "rgba(255,140,40,.8)"); gr.addColorStop(1, "rgba(255,120,30,0)");
    g.fillStyle = gr;
    for (const dx of [-128, 0, 128]) for (const dy of [-128, 0, 128]) { g.save(); g.translate(dx, dy); g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); g.restore(); }
  }
  for (let i = 0; i < 26; i++) { g.fillStyle = "rgba(60,14,6,.55)"; g.beginPath(); g.arc(r() * 128, r() * 128, 2 + r() * 7, 0, 7); g.fill(); } // costra
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function plaqueTexture(text: string) {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 160;
  const g = c.getContext("2d")!;
  g.fillStyle = "#3a332c"; g.fillRect(0, 0, 1024, 160);
  g.strokeStyle = "#c9973a"; g.lineWidth = 8; g.strokeRect(12, 12, 1000, 136);
  g.font = 'bold 96px "Alegreya Sans", Georgia, serif'; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#1c1814"; g.fillText(text.toUpperCase(), 515, 86); // sombra del tallado
  g.fillStyle = "#e7b45a"; g.fillText(text.toUpperCase(), 512, 82);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Quita de una geometría (sin índices) los triángulos cuyo centro cumple `cut`. */
function cutTris(g: THREE.BufferGeometry, cut: (x: number, y: number, z: number) => boolean) {
  const pos = g.attributes.position!, col = g.attributes.color, keep: number[] = [], kc: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3, cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    if (cut(cx, cy, cz)) continue;
    for (let k = 0; k < 3; k++) { keep.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)); if (col) kc.push(col.getX(i + k), col.getY(i + k), col.getZ(i + k)); }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(keep, 3));
  if (col) out.setAttribute("color", new THREE.Float32BufferAttribute(kc, 3));
  out.computeVertexNormals();
  return out;
}
const rockMat = (extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, ...extra });

// ---------------- La Bocamina (superficie) ----------------
// Un risco de roca en las Cumbres con una boca de piedra tallada; detrás de la boca, la escalera baja a la oscuridad.
function bocaminaHill(root: THREE.Object3D) {
  const H = BOCAMINA_HILL;
  const base = new THREE.ConeGeometry(B.r + 0.4, B.h, 56, 8, true); base.translate(0, B.h / 2, 0);
  const g = base.toNonIndexed(); base.dispose(); g.deleteAttribute("uv");
  const pos = g.attributes.position!, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  const grass = new THREE.Color(0x4a5f38), rock = new THREE.Color(0x6a6158), dark = new THREE.Color(0x4a443e);
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const rho = Math.hypot(x, z), a = Math.atan2(z, x), k = y / B.h, n = ang(a, y * 2, 2.1);
    if (rho > 0.01 && k > 0.03) { const nr = Math.max(0, rho + n * 1.6 * Math.sin(Math.PI * Math.min(1, k * 1.2))); x = (x / rho) * nr; z = (z / rho) * nr; }
    y = Math.max(0, y + n * 1.2 * k);
    pos.setXYZ(i, x + H.x, y, z + H.z);
    c.copy(grass).lerp(rock, THREE.MathUtils.smoothstep(k, 0.05, 0.3)).lerp(dark, Math.max(0, n) * 0.5);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, rockMat()); mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; root.add(mesh);
  // peñascos alrededor
  const r = rng(91), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2, rel = Math.atan2(Math.sin(a - (Math.PI / 2 - B.ry)), Math.cos(a - (Math.PI / 2 - B.ry)));
    if (Math.abs(rel) < 0.6) continue; // delante de la boca, despejado
    const s = 1 + r() * 2.2, b2 = new THREE.IcosahedronGeometry(s, 0).toNonIndexed(); b2.deleteAttribute("uv");
    const p = b2.attributes.position!, cc = new Float32Array(p.count * 3); c.copy(rock).multiplyScalar(0.8 + r() * 0.35);
    for (let v = 0; v < p.count; v++) { cc[v * 3] = c.r; cc[v * 3 + 1] = c.g; cc[v * 3 + 2] = c.b; }
    b2.setAttribute("color", new THREE.BufferAttribute(cc, 3)); b2.scale(1, 0.65, 1); b2.rotateY(r() * 6);
    const rho = B.r - 1 + r() * 2; b2.translate(H.x + Math.cos(a) * rho, s * 0.3, H.z + Math.sin(a) * rho);
    parts.push(b2);
  }
  const extra = new THREE.Mesh(mergeGeometries(parts)!, rockMat()); extra.castShadow = true; extra.receiveShadow = true; extra.matrixAutoUpdate = false; root.add(extra);
}
/** Boca tallada de la Bocamina: jambas, dintel con el nombre, escalones que bajan a lo oscuro y dos braseros. */
function bocaminaGate(M: Merge, glow: Merge, root: THREE.Object3D) {
  const fx = Math.sin(B.ry), fz = Math.cos(B.ry), sx = Math.cos(B.ry), sz = -Math.sin(B.ry);
  const at = (side: number, fwd: number) => ({ x: B.x + sx * side + fx * fwd, z: B.z + sz * side + fz * fwd });
  const STONE = 0x948a7b, STONE_D = 0x6c645a, STONE_L = 0xb0a592, hw = B.hw, h = 5.6;
  const put = (w: number, hh: number, d: number, side: number, fwd: number, y: number, color: number, g: Merge = M, mat: "solid" | "glow" = "solid") => {
    const p = at(side, fwd); g.box(mat, w, hh, d, p.x, y, p.z, color, B.ry);
  };
  // fachada: un muro tallado ante el risco con el hueco de la boca
  for (const k of [-1, 1]) put(4.2, h + 2.5, 3, k * (hw + 2.1), -1.2, (h + 2.5) / 2, STONE);
  put(2 * hw + 8.4, 2.6, 3, 0, -1.2, h + 1.3, STONE);
  put(2 * hw + 9.4, 0.8, 3.6, 0, -1.2, h + 3, STONE_D); // cornisa
  for (const k of [-1, 1]) { put(1.4, h + 0.6, 1.4, k * (hw + 0.9), 0.6, (h + 0.6) / 2, STONE_L); put(1.9, 0.6, 1.9, k * (hw + 0.9), 0.6, 0.3, STONE_D); } // pilares
  put(2 * hw + 3.4, 1.2, 1.6, 0, 0.6, h + 0.6, STONE_D); // dintel
  put(1.3, 1.3, 1.3, 0, 1.2, h + 0.7, STONE_L); // clave
  // la boca: oscuridad que se traga los escalones
  const hole = new THREE.Mesh(new THREE.BoxGeometry(2 * hw, h, 6), new THREE.MeshBasicMaterial({ color: 0x050403 }));
  const hp = at(0, -3.4); hole.position.set(hp.x, h / 2, hp.z); hole.rotation.y = B.ry; root.add(hole);
  for (let i = 0; i < 6; i++) { const k = 1 - i / 6; put(2 * hw - 0.1, 0.18, 0.55, 0, -0.3 - i * 0.55, 0.12 - i * 0.02, new THREE.Color(0x6c645a).multiplyScalar(k * k).getHex()); }
  // rótulo con el nombre
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.25), new THREE.MeshStandardMaterial({ map: plaqueTexture(DEEP_NAME), roughness: 0.9 }));
  const pp = at(0, 0.32); plaque.position.set(pp.x, h + 1.4, pp.z); plaque.rotation.y = B.ry; root.add(plaque);
  // emblema: martillo y pico cruzados en bronce sobre la cornisa
  for (const k of [-1, 1]) { const p = at(0, -0.3); M.box("solid", 0.3, 4, 0.3, p.x, h + 5, p.z, BRASS, B.ry, k * 0.62); }
  // braseros y runas
  for (const k of [-1, 1]) {
    const p = at(k * (hw + 3.4), 2.6);
    M.cyl("solid", 0.45, 0.3, 1, 8, p.x, 0, p.z, IRON); M.cyl("solid", 0.65, 0.45, 0.4, 8, p.x, 1, p.z, IRON);
    glow.cone("glow", 0.45, 0.8, 6, p.x, 1.35, p.z, EMBER);
    for (let j = 0; j < 3; j++) put(0.4, 0.6, 0.08, k * (hw + 0.9), 1.33, 1.6 + j * 1.3, 0x6fe0ff, glow, "glow");
  }
  // losas del camino ante la boca
  put(2 * hw + 6, 0.12, 6, 0, 3.2, 0.06, STONE_D);
}
/** Cordillera de fondo al este, fuera del límite del mundo: que las Cumbres se vean al pie de montañas de verdad. */
function farRange(root: THREE.Object3D) {
  const M = { x: 432, z: 0 }, c = new THREE.Color(), parts: THREE.BufferGeometry[] = [];
  const scree = new THREE.Color(0x6e665a), rock = new THREE.Color(0x5d564f), snow = new THREE.Color(0xeeeee8);
  for (const [dx, dz, h, rad] of [[255, -30, 160, 110], [290, 85, 180, 125], [230, 165, 120, 85], [240, -150, 140, 95], [320, -80, 200, 140], [215, 60, 110, 70]] as const) {
    const pk = new THREE.ConeGeometry(rad, h, 9, 5).toNonIndexed(); pk.deleteAttribute("uv");
    const p = pk.attributes.position!, cc = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v), ky = (y + h / 2) / h, n = Math.sin(x * 0.07 + dz) * Math.cos(z * 0.06 + dx) * (1 - ky);
      p.setXYZ(v, x * (1 + n * 0.25), y, z * (1 - n * 0.2));
      c.copy(scree).lerp(rock, THREE.MathUtils.smoothstep(ky, 0.1, 0.4)); if (ky + n * 0.1 > 0.62) c.copy(snow);
      cc[v * 3] = c.r; cc[v * 3 + 1] = c.g; cc[v * 3 + 2] = c.b;
    }
    pk.setAttribute("color", new THREE.BufferAttribute(cc, 3)); pk.rotateY(dx * 0.1); pk.translate(M.x + dx, h / 2 - 4, M.z + dz);
    parts.push(pk);
  }
  const extra = new THREE.Mesh(mergeGeometries(parts)!, rockMat()); extra.castShadow = true; extra.receiveShadow = true; extra.matrixAutoUpdate = false; root.add(extra);
  for (const p of parts) p.dispose();
}

// ---------------- El túnel ----------------
function rockPlane(len: number, h: number, sx: number, sy: number, amp: number, seed: number) {
  const g = new THREE.PlaneGeometry(len, h, sx, sy), p = g.attributes.position!, c = new THREE.Color(), col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), n = Math.sin(x * 0.9 + seed) * Math.cos(y * 1.3 + seed) * 0.5 + Math.sin(x * 2.3 - y * 1.7 + seed * 3) * 0.5;
    p.setZ(i, -Math.abs(n) * amp); // hacia fuera (detrás del plano)
    c.set(ROCK).multiplyScalar(0.75 + n * 0.18);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.deleteAttribute("uv");
  return g;
}
function tunnel(M: Merge, glow: Merge, root: THREE.Object3D) {
  const len = T.x1 + 2 - T.x0, mid = (T.x0 + T.x1 + 2) / 2, mat = rockMat({ side: THREE.FrontSide });
  for (const s of [-1, 1]) {
    const w = rockPlane(len, T.h + 0.8, 60, 8, 0.6, s * 5); if (s > 0) w.rotateY(Math.PI);
    w.translate(mid, (T.h + 0.8) / 2, C.z + s * T.hw);
    const m = new THREE.Mesh(w, mat); m.receiveShadow = true; root.add(m);
  }
  const ceil = rockPlane(len, 2 * T.hw + 1, 60, 10, 0.8, 9); ceil.rotateX(Math.PI / 2); ceil.translate(mid, T.h, C.z);
  root.add(new THREE.Mesh(ceil, mat));
  // entibado: postes y travesaños cada 5 m; raíles con traviesas
  for (let x = FOOT + 2; x < T.x1; x += 5) {
    for (const s of [-1, 1]) M.box("solid", 0.38, T.h - 0.2, 0.38, x, (T.h - 0.2) / 2, C.z + s * (T.hw - 0.12), TIMBER);
    M.box("solid", 0.42, 0.45, 2 * T.hw, x, T.h - 0.45, C.z, TIMBER);
  }
  rails(M, FOOT + 1, T.x1 + 6, C.z + 2.2);
  // la escalera: sube hacia el oeste hasta un pozo por el que baja la luz del día; pared de roca al fondo
  const n = 22, step = S.len / n;
  for (let i = 0; i < n; i++) {
    const y = (i + 1) * ((T.h - 0.8) / n), x = FOOT - (i + 0.5) * step;
    M.box("solid", step + 0.02, y, 2 * T.hw, x, y / 2, C.z, i % 2 ? 0x7a7064 : 0x6f665b);
  }
  for (const s2 of [-1, 1]) M.box("solid", S.len, 0.25, 0.3, FOOT - S.len / 2, 1.1 + (T.h - 0.8) / 2, C.z + s2 * (T.hw - 0.35), TIMBER, 0, s2 * 0); // pasamanos
  const back = rockPlane(2 * T.hw + 1, T.h + 6, 10, 10, 0.5, 13); back.rotateY(Math.PI / 2); back.translate(T.x0 - 0.2, (T.h + 6) / 2, C.z);
  root.add(new THREE.Mesh(back, mat));
  // luz que entra por arriba: un pozo con un resplandor cálido
  glow.box("glow", 2.4, 0.1, 2 * T.hw - 1, T.x0 + 1.4, T.h + 3.9, C.z, 0xffe2a8);
  for (const s2 of [-1, 1]) M.box("solid", 3, 4, 0.4, T.x0 + 1.4, T.h + 2, C.z + s2 * (T.hw - 0.2), ROCK_D);
  M.box("solid", 0.4, 4, 2 * T.hw, T.x0 + 2.9, T.h + 2, C.z, ROCK_D);
  for (const sc of TUNNEL_SCONCES) {
    const z = C.z + sc.side * (T.hw - 0.3);
    M.box("solid", 0.1, 0.1, 0.5, sc.x, 3.4, C.z + sc.side * (T.hw - 0.2), IRON);
    glow.box("glow", 0.3, 0.42, 0.3, sc.x, 3.15, z, LAMP);
  }
}
function rails(M: Merge, x0: number, x1: number, z: number) {
  const len = x1 - x0, mid = (x0 + x1) / 2;
  for (const s of [-1, 1]) M.box("solid", len, 0.1, 0.1, mid, 0.13, z + s * 0.55, 0x6a6560);
  for (let x = x0 + 0.4; x < x1; x += 0.9) M.box("solid", 0.28, 0.07, 1.6, x, 0.05, z, 0x4a3524);
}

// ---------------- La caverna ----------------
function cavernShell(root: THREE.Object3D) {
  // perfil de la bóveda: pared casi vertical muestreada por alturas y cúpula por radios
  const pts: THREE.Vector2[] = [new THREE.Vector2(C.r + 1, -0.3)];
  for (let y = 0.6; y < C.h * 0.75; y += 1.2) pts.push(new THREE.Vector2(C.r * (1 - (y / C.h) ** 2) ** 0.1, y));
  const last = pts[pts.length - 1]!.x;
  for (let rho = last - 3; rho > 0; rho -= 3) pts.push(new THREE.Vector2(rho, domeH(rho)));
  pts.push(new THREE.Vector2(0, C.h));
  pts.reverse(); // de la cima al suelo: las normales de la cara exterior quedan hacia fuera
  const lathe = new THREE.LatheGeometry(pts, 128);
  const g = lathe.toNonIndexed(); lathe.dispose(); g.deleteAttribute("uv"); g.deleteAttribute("normal");
  const p = g.attributes.position!, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rho = Math.hypot(x, z), a = Math.atan2(z, x), n = ang(a, y * 3, 4.2), k = y / C.h;
    const wall = 1 - THREE.MathUtils.smoothstep(k, 0.4, 0.8); // en la pared se mete hacia dentro; arriba baja
    if (rho > 0.01 && y > 0.2) { const nr = rho - (0.15 + Math.abs(n) * 0.6) * wall - Math.abs(n) * 1.6 * (1 - wall); x = (x / rho) * nr; z = (z / rho) * nr; }
    y -= Math.abs(n) * 1.4 * (1 - wall);
    p.setXYZ(i, x + C.x, y, z + C.z);
    c.set(ROCK).lerp(new THREE.Color(ROCK_D), THREE.MathUtils.smoothstep(k, 0.3, 1)).multiplyScalar(0.8 + n * 0.25);
    if (n > 0.55 && k > 0.2) c.lerp(new THREE.Color(0x3a5a7a), 0.35); // vetas azuladas
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const cut = cutTris(g, (x, y, z) =>
    (x < C.x - C.r + 6 && Math.abs(z - C.z) < T.hw + 0.3 && y < T.h + 0.3) || // salida del túnel
    (x > C.x + C.r - 6 && Math.abs(z - C.z) < MINE_GALLERY.w / 2 - 0.2 && y < MINE_GALLERY.h - 0.4)); // boca de la mina
  g.dispose();
  const mesh = new THREE.Mesh(cut, rockMat({ side: THREE.DoubleSide })); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; root.add(mesh);
}

function floors(root: THREE.Object3D) {
  const flat = (geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, x: number, y: number, z: number, ry = 0) => {
    mat.polygonOffset = true; mat.polygonOffsetFactor = mat.polygonOffsetUnits = -Math.round(y * 100);
    const m = new THREE.Mesh(geo, mat); m.rotation.set(-Math.PI / 2, 0, ry); m.position.set(x, y, z); m.receiveShadow = true; m.renderOrder = y; root.add(m); return m;
  };
  flat(new THREE.CircleGeometry(C.r + 1.5, 72), new THREE.MeshStandardMaterial({ map: noiseTexture(0x4d4741, 0.28, { cell: 4, repeat: 24, seed: 61 }), roughness: 1 }), C.x, 0.06, C.z);
  const paved = (len: number) => { const t = noiseTexture(0x77706a, 0.18, { lines: 6, repeat: 1, seed: 62 }); t.repeat.set(len / 4, 2); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }); };
  for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const len = C.r - 9; flat(new THREE.PlaneGeometry(len, 7), paved(len), C.x + ax * (8 + len / 2), 0.075, C.z + az * (8 + len / 2), az ? Math.PI / 2 : 0);
  }
  const ring = new THREE.MeshStandardMaterial({ map: noiseTexture(0x857b70, 0.16, { lines: 6, repeat: 10, seed: 63 }), roughness: 0.95 });
  flat(new THREE.RingGeometry(GREAT_FORGE.r - 0.5, 15.5, 64), ring, C.x, 0.08, C.z);
  // suelo de la galería
  const tl = T.x1 + 3 - T.x0, tm = (T.x1 + 3 + T.x0) / 2;
  flat(new THREE.PlaneGeometry(tl, 2 * T.hw + 0.4), paved(tl), tm, 0.07, C.z);
}

/** Una casa de piedra con azotea almenada; las torres suben un piso más estrecho con chapitel. */
function house(M: Merge, glow: Merge, h: DeepHouse, r: () => number) {
  const cs = Math.cos(h.ry), sn = Math.sin(h.ry);
  const at = (lx: number, lz: number) => ({ x: h.x + lx * cs + lz * sn, z: h.z - lx * sn + lz * cs });
  const box = (g: "solid" | "glow", w: number, hh: number, d: number, lx: number, y: number, lz: number, color: number) => {
    const p = at(lx, lz); (g === "glow" ? glow : M).box(g, w, hh, d, p.x, y, p.z, color, h.ry);
  };
  const dark = new THREE.Color(h.color).multiplyScalar(0.72).getHex();
  box("solid", h.w, h.h, h.d, 0, h.h / 2, 0, h.color);
  box("solid", h.w + 0.3, 0.8, h.d + 0.3, 0, 0.4, 0, dark);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box("solid", 0.55, h.h, 0.55, sx * h.w / 2, h.h / 2, sz * h.d / 2, dark);
  box("solid", h.w + 0.7, 0.4, h.d + 0.7, 0, h.h + 0.2, 0, dark);
  for (let x = -h.w / 2; x <= h.w / 2 + 0.01; x += 1.15) for (const sz of [-1, 1]) box("solid", 0.5, 0.6, 0.35, x, h.h + 0.7, sz * (h.d / 2 + 0.2), dark);
  // puerta (arco) y ventanas encendidas en la fachada (+z local, hacia el centro)
  const door = at((r() - 0.5) * (h.w * 0.4), h.d / 2 + 0.02), fz = h.d / 2 + 0.06;
  M.put("solid", archGeo(1.5, 2.5, 0.16), 0x2a1d12, door.x, 0, door.z, h.ry);
  glow.put("glow", new THREE.BoxGeometry(0.7, 0.22, 0.05), LAMP, door.x, 2.65, door.z, h.ry);
  const floorsN = Math.round(h.h / 3);
  for (let f = 0; f < floorsN; f++) for (const lx of [-h.w / 3.2, h.w / 3.2]) {
    if (f === 0 && Math.abs(lx - ((door.x - h.x) * cs - (door.z - h.z) * sn)) < 1.4) continue;
    const p = at(lx, fz), lit = r() < 0.75;
    (lit ? glow : M).put(lit ? "glow" : "solid", archGeo(0.75, 1.2, 0.08), lit ? LAMP : 0x1f1a16, p.x, f * 3 + 1.3, p.z, h.ry);
  }
  for (let f = 0; f < floorsN; f++) for (const sx of [-1, 1]) if (r() < 0.5) { // ventanas laterales
    const p = at(sx * (h.w / 2 + 0.06), 0); glow.put("glow", archGeo(0.6, 1, 0.08), LAMP, p.x, f * 3 + 1.4, p.z, h.ry + Math.PI / 2);
  }
  if (h.tower) {
    const tw = h.w * 0.55, td = h.d * 0.6, th = 3.2;
    box("solid", tw, th, td, 0, h.h + th / 2 + 0.4, 0, h.color);
    const p = at(0, 0); M.put("solid", new THREE.ConeGeometry(Math.hypot(tw, td) / 2 + 0.35, 2.6, 4), 0x3d3a40, p.x, h.h + th + 0.4 + 1.3, p.z, h.ry + Math.PI / 4);
    glow.put("glow", archGeo(0.6, 1, 0.08), LAMP, at(0, td / 2 + 0.05).x, h.h + 1.6, at(0, td / 2 + 0.05).z, h.ry);
  } else if (r() < 0.6) { // chimenea con brasas
    const p = at((r() - 0.5) * h.w * 0.6, -h.d / 4);
    M.box("solid", 0.8, 1.6, 0.8, p.x, h.h + 1.2, p.z, dark, h.ry);
    glow.box("glow", 0.5, 0.12, 0.5, p.x, h.h + 2.05, p.z, EMBER, h.ry);
  }
}

/** Fachadas talladas en la propia pared de la caverna: puertas y ventanas en dos alturas. */
function wallFacades(M: Merge, glow: Merge, r: () => number) {
  const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  for (let a = 0.07; a < Math.PI * 2; a += 0.125) {
    if ([0, Math.PI / 2, Math.PI, -Math.PI / 2].some(s => gap(a, s) < 0.17)) continue;
    const rho = C.r - 0.9, x = C.x + Math.cos(a) * rho, z = C.z + Math.sin(a) * rho, ry = Math.atan2(C.x - x, C.z - z);
    const w = 4.6 + r() * 1.4, h = 8 + r() * 2.5, col = r() < 0.5 ? 0x7a7064 : 0x6a6258;
    M.box("solid", w, h, 1.6, x, h / 2, z, col, ry);
    M.box("solid", w + 0.6, 0.35, 2.1, x, 3.9, z, ROCK_D, ry); // balconada
    const fx = (lx: number, lz: number) => ({ x: x + lx * Math.cos(ry) + lz * Math.sin(ry), z: z - lx * Math.sin(ry) + lz * Math.cos(ry) });
    const d = fx(0, 0.82); M.put("solid", archGeo(1.4, 2.4, 0.1), 0x241a12, d.x, 0, d.z, ry);
    if (r() < 0.6) glow.put("glow", archGeo(0.6, 0.9, 0.06), LAMP, d.x, 2.5, d.z, ry);
    for (const lx of [-w / 4, w / 4]) { const q = fx(lx, 0.82); if (r() < 0.8) glow.put("glow", archGeo(0.7, 1.1, 0.06), r() < 0.85 ? LAMP : 0x8fe6ff, q.x, 5, q.z, ry); }
    if (h > 9) { const q = fx(0, 0.82); glow.put("glow", archGeo(0.5, 0.8, 0.06), LAMP, q.x, 7.6, q.z, ry); }
  }
}

function forge(M: Merge, glow: Merge) {
  const F = GREAT_FORGE, x = F.x, z = F.z;
  M.cyl("solid", F.r, F.r + 0.3, 1.2, 16, x, 0, z, 0x4a443e);
  M.cyl("solid", 4.6, 5.6, 6, 12, x, 1.2, z, 0x6a6157);
  for (const y of [2.2, 4.6, 7]) M.cyl("solid", 5.7 - (y - 1.2) * 0.17, 5.75 - (y - 1.2) * 0.17, 0.35, 12, x, y, z, IRON);
  M.cyl("solid", 2.4, 4.6, 2.2, 12, x, 7.2, z, 0x5a524a);
  M.cyl("solid", 2, 2.2, C.h + 2 - 9.4, 10, x, 9.4, z, 0x4f4943); // chimenea hasta la bóveda
  for (let y = 11; y < C.h; y += 3.2) M.cyl("solid", 2.25, 2.25, 0.3, 10, x, y, z, IRON);
  for (let k = 0; k < 4; k++) { // bocas del horno y yunques entre ellas
    const a = k * Math.PI / 2, nx = Math.cos(a), nz = Math.sin(a), ry = Math.atan2(nx, nz);
    glow.put("glow", archGeo(2.2, 2.8, 0.3), 0xffb040, x + nx * 5.45, 1.25, z + nz * 5.45, ry);
    glow.put("glow", new THREE.BoxGeometry(1.8, 0.15, 0.9), 0xff6a1a, x + nx * 5.9, 1.25, z + nz * 5.9, ry);
    const b = a + Math.PI / 4, ax = x + Math.cos(b) * 5.9, az = z + Math.sin(b) * 5.9;
    M.box("solid", 0.7, 0.55, 0.5, ax, 1.45, az, 0x3a3836, b);
    M.box("solid", 1.2, 0.3, 0.55, ax, 1.85, az, 0x2f2d2c, b);
  }
  // balsas de lava: borde de piedra (la lava es aparte, animada)
  for (const p of LAVA_POOLS) {
    const t = new THREE.TorusGeometry(p.r + 0.15, 0.4, 6, 20); t.rotateX(Math.PI / 2); M.put("solid", t, 0x3a3430, p.x, 0.3, p.z);
  }
}

function pillars(root: THREE.Object3D) {
  const parts: THREE.BufferGeometry[] = [], c = new THREE.Color();
  for (const [i, p] of CAVE_PILLARS.entries()) {
    const rho = Math.hypot(p.x - C.x, p.z - C.z), H = domeH(rho) + 1.5;
    const g = new THREE.CylinderGeometry(p.r * 0.7, p.r, H, 10, 8).toNonIndexed(); g.deleteAttribute("uv");
    const pos = g.attributes.position!, col = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v), a = Math.atan2(z, x), n = ang(a, y * 2, i * 3);
      const k = (y + H / 2) / H, flare = 1 + 0.6 * (1 - THREE.MathUtils.smoothstep(k, 0, 0.18)) + 0.5 * THREE.MathUtils.smoothstep(k, 0.8, 1);
      const s = flare * (1 + n * 0.12); pos.setXYZ(v, x * s, y, z * s);
      c.set(ROCK).multiplyScalar(0.75 + n * 0.2); col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.translate(p.x, H / 2, p.z); parts.push(g);
  }
  for (const s of STALAGMITES) {
    const g = new THREE.ConeGeometry(s.r, s.h, 6, 2).toNonIndexed(); g.deleteAttribute("uv");
    const pos = g.attributes.position!, col = new Float32Array(pos.count * 3); c.set(ROCK_L).multiplyScalar(0.7 + (s.h % 1) * 0.3);
    for (let v = 0; v < pos.count; v++) { col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.translate(s.x, s.h / 2, s.z); parts.push(g);
  }
  const m = new THREE.Mesh(mergeGeometries(parts)!, rockMat()); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m);
  for (const p of parts) p.dispose();
}

function city(M: Merge, glow: Merge) {
  const r = rng(321);
  for (const h of DEEP_HOUSES) house(M, glow, h, r);
  wallFacades(M, glow, r);
  forge(M, glow);
  for (const l of DEEP_LAMPS) { // farolas de hierro
    M.cyl("solid", 0.1, 0.14, 3.4, 6, l.x, 0, l.z, IRON);
    M.box("solid", 0.5, 0.12, 0.5, l.x, 3.45, l.z, IRON);
    glow.box("glow", 0.32, 0.45, 0.32, l.x, 3.2, l.z, LAMP);
  }
  for (const st of DEEP_STATUES) { // mineros guardianes mirando al túnel
    const ry = -Math.PI / 2, S = 2.1, x = st.x, z = st.z;
    M.box("solid", 2.8, 1.2, 2.8, x, 0.6, z, 0x4f4943);
    const b = (w: number, hh: number, d: number, lx: number, y: number, lz: number, col: number, rz = 0) =>
      M.box("solid", w * S, hh * S, d * S, x + lz * S * Math.sin(ry) + lx * S * Math.cos(ry), 1.2 + y * S, z + lz * S * Math.cos(ry) - lx * S * Math.sin(ry), col, ry, 0, rz);
    const stone = 0x8a8072;
    for (const s of [-1, 1]) b(0.32, 0.9, 0.38, s * 0.2, 0.45, 0, stone);
    b(0.9, 1.0, 0.6, 0, 1.4, 0, stone); b(1.0, 0.25, 0.65, 0, 1.0, 0, 0x6f665a); // cuerpo y cinturón
    b(0.5, 0.5, 0.5, 0, 2.15, 0.02, stone); b(0.55, 0.6, 0.2, 0, 1.75, 0.28, 0x6f665a); // cabeza y barba
    b(0.62, 0.22, 0.62, 0, 2.45, 0, BRASS); // casco
    for (const s of [-1, 1]) b(0.26, 0.85, 0.3, s * 0.6, 1.45, 0.05, stone);
    b(0.1, 1.8, 0.1, 0.55, 1.6, 0.35, TIMBER, 0.2); b(0.9, 0.16, 0.16, 0.65, 2.45, 0.35, 0x8d8a85, 0.2); // pico al hombro
  }
  // vagonetas y raíles de la mina
  rails(M, GREAT_FORGE.x + 9, MINE_GALLERY.x + 8, C.z);
  for (const k of MINE_CARTS) {
    M.box("solid", 2.5, 0.95, 1.5, k.x, 0.9, k.z, 0x5a4a3a);
    M.box("solid", 2.6, 0.12, 1.6, k.x, 1.4, k.z, IRON);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const w = new THREE.CylinderGeometry(0.32, 0.32, 0.14, 10); w.rotateX(Math.PI / 2); M.put("solid", w, IRON, k.x + sx * 0.8, 0.32, k.z + sz * 0.78); }
    for (let i = 0; i < 6; i++) M.put("solid", new THREE.IcosahedronGeometry(0.32, 0), [0x6b6560, 0x9a6a3a, 0x5a5f6a][i % 3]!, k.x - 0.8 + (i % 3) * 0.8, 1.45, k.z + (i < 3 ? -0.3 : 0.3));
  }
  // boca de la galería: marco de madera y el hueco oscuro detrás
  const gx = C.x + C.r - 4.2, gw = MINE_GALLERY.w, gh = MINE_GALLERY.h;
  for (const s of [-1, 1]) M.box("solid", 0.6, gh, 0.6, gx, gh / 2, C.z + s * (gw / 2 - 0.1), TIMBER);
  M.box("solid", 0.7, 0.7, gw + 0.8, gx, gh - 0.1, C.z, TIMBER);
  glow.box("glow", 0.3, 0.42, 0.3, gx - 0.5, gh - 1.1, C.z + gw / 2 - 0.9, LAMP);
}

/** Cristales en techo y paredes, y estalactitas. */
function crystals(root: THREE.Object3D) {
  const r = rng(555), dummy = new THREE.Object3D(), c = new THREE.Color();
  const xs: { x: number; y: number; z: number; s: number; rx: number; rz: number; col: number }[] = [];
  for (let i = 0; i < 70; i++) { // racimos del techo
    const rho = Math.sqrt(r()) * C.r * 0.85, a = r() * Math.PI * 2, x = C.x + Math.cos(a) * rho, z = C.z + Math.sin(a) * rho;
    if (rho < 4) continue;
    const col = CRYSTAL[Math.floor(r() * CRYSTAL.length)]!;
    for (let k = 0; k < 3; k++) xs.push({ x: x + (r() - 0.5) * 1.2, y: domeH(rho) - 1.6, z: z + (r() - 0.5) * 1.2, s: 0.6 + r() * 0.9, rx: Math.PI + (r() - 0.5) * 0.8, rz: (r() - 0.5) * 0.8, col });
  }
  for (let i = 0; i < 46; i++) { // en las paredes, entre las fachadas
    const a = r() * Math.PI * 2, y = 9 + r() * 5, rho = C.r * (1 - (y / C.h) ** 2) ** 0.1 - 1.8;
    const x = C.x + Math.cos(a) * rho, z = C.z + Math.sin(a) * rho, col = CRYSTAL[Math.floor(r() * CRYSTAL.length)]!;
    for (let k = 0; k < 3; k++) xs.push({ x: x + (r() - 0.5), y: y + (r() - 0.5), z: z + (r() - 0.5), s: 0.5 + r() * 0.8, rx: (r() - 0.5) * 1.2, rz: (r() - 0.5) * 1.2, col });
  }
  const geo = new THREE.OctahedronGeometry(1, 0); geo.scale(0.32, 1.2, 0.32);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), xs.length);
  xs.forEach((q, i) => { dummy.position.set(q.x, q.y, q.z); dummy.rotation.set(q.rx, r() * 6, q.rz); dummy.scale.setScalar(q.s); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, c.set(q.col)); });
  mesh.computeBoundingSphere(); root.add(mesh);
  // estalactitas
  const st: THREE.Matrix4[] = [];
  for (let i = 0; i < 180; i++) {
    const rho = Math.sqrt(r()) * C.r * 0.93, a = r() * Math.PI * 2, x = C.x + Math.cos(a) * rho, z = C.z + Math.sin(a) * rho;
    if (rho < 3.5) continue;
    const len = 1.2 + r() * (rho < 40 ? 5 : 2.5), w = 0.25 + r() * 0.5;
    dummy.position.set(x, domeH(rho) - 0.8 - len / 2, z); dummy.rotation.set(Math.PI, r() * 6, 0); dummy.scale.set(w, len, w); dummy.updateMatrix(); st.push(dummy.matrix.clone());
  }
  const sg = new THREE.ConeGeometry(1, 1, 5);
  const sm = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: 0x5a524a, flatShading: true, roughness: 1 }), st.length);
  st.forEach((m, i) => sm.setMatrixAt(i, m)); sm.computeBoundingSphere(); root.add(sm);
  return xs;
}

export interface Deepforge { update(dt: number, t: number, cam: THREE.Vector3): void }

export function buildDeepforge(scene: THREE.Scene): Deepforge {
  const outside = new THREE.Group(), inside = new THREE.Group(); scene.add(outside, inside);
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const glowRoot = (parent: THREE.Object3D) => { const g = new THREE.Group(); parent.add(g); return g; };
  const ownGlow = (g: THREE.Object3D) => g.traverse(o => { if (o instanceof THREE.Mesh) o.material = glowMat; });

  bocaminaHill(outside); farRange(outside);
  { const M = new Merge(), gl = new Merge(), gr = glowRoot(outside); bocaminaGate(M, gl, outside); M.build(outside); gl.build(gr, false); ownGlow(gr); }

  cavernShell(inside); floors(inside); pillars(inside);
  const cr = crystals(inside);
  { const M = new Merge(), gl = new Merge(), gr = glowRoot(inside); tunnel(M, gl, inside); city(M, gl); M.build(inside); gl.build(gr, false); ownGlow(gr); }
  // hueco negro de la galería de la mina
  const hole = new THREE.Mesh(new THREE.BoxGeometry(8, MINE_GALLERY.h, MINE_GALLERY.w), new THREE.MeshBasicMaterial({ color: 0x050403 }));
  hole.position.set(C.x + C.r + 2.5, MINE_GALLERY.h / 2, C.z); inside.add(hole);

  // lava animada
  const lava = lavaTexture();
  const lavaMat = new THREE.MeshBasicMaterial({ map: lava, color: 0xffffff });
  for (const p of LAVA_POOLS) { const m = new THREE.Mesh(new THREE.CircleGeometry(p.r, 24), lavaMat); m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.32, p.z); inside.add(m); }

  // halos (puntos aditivos): farolas, braseros, bocas de la forja, lava y algunos cristales
  const halo: number[] = [], hc: number[] = [], tc = new THREE.Color();
  const addHalo = (x: number, y: number, z: number, col: number, k = 1) => { halo.push(x, y, z); tc.set(col).multiplyScalar(k); hc.push(tc.r, tc.g, tc.b); };
  for (const l of DEEP_LAMPS) addHalo(l.x, 3.2, l.z, LAMP, 0.8);
  for (const sc of TUNNEL_SCONCES) addHalo(sc.x, 3.15, C.z + sc.side * (T.hw - 0.4), LAMP, 0.8);
  for (let k = 0; k < 4; k++) addHalo(GREAT_FORGE.x + Math.cos(k * Math.PI / 2) * 6.2, 2.4, GREAT_FORGE.z + Math.sin(k * Math.PI / 2) * 6.2, EMBER, 1);
  for (const p of LAVA_POOLS) addHalo(p.x, 0.9, p.z, EMBER, 0.9);
  cr.forEach((q, i) => { if (i % 3 === 0) addHalo(q.x, q.y, q.z, q.col, 0.55); });
  const hg = new THREE.BufferGeometry(); hg.setAttribute("position", new THREE.Float32BufferAttribute(halo, 3)); hg.setAttribute("color", new THREE.Float32BufferAttribute(hc, 3));
  const tex = radialTexture();
  const halos = new THREE.Points(hg, new THREE.PointsMaterial({ map: tex, size: 3.2, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  inside.add(halos);
  const outerHalo = new THREE.BufferGeometry(); // braseros de la Bocamina (se ven desde el camino)
  const bh = [-1, 1].flatMap(k => [B.x + Math.cos(B.ry) * k * (B.hw + 3.4) + Math.sin(B.ry) * 2.6, 1.8, B.z - Math.sin(B.ry) * k * (B.hw + 3.4) + Math.cos(B.ry) * 2.6]);
  outerHalo.setAttribute("position", new THREE.Float32BufferAttribute(bh, 3));
  outside.add(new THREE.Points(outerHalo, new THREE.PointsMaterial({ map: tex, size: 4, color: EMBER, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));

  // chispas que suben de la forja
  const N = 70, sp = new Float32Array(N * 3), sv = new Float32Array(N), sr = rng(9);
  const respawn = (i: number) => { const a = sr() * Math.PI * 2; sp[i * 3] = GREAT_FORGE.x + Math.cos(a) * 5.6; sp[i * 3 + 1] = 1.5 + sr() * 2; sp[i * 3 + 2] = GREAT_FORGE.z + Math.sin(a) * 5.6; sv[i] = 1 + sr() * 2.5; };
  for (let i = 0; i < N; i++) { respawn(i); sp[i * 3 + 1] = 1.5 + sr() * 10; }
  const sgeo = new THREE.BufferGeometry(); sgeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  const sparks = new THREE.Points(sgeo, new THREE.PointsMaterial({ map: tex, size: 0.35, color: 0xffb050, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false; inside.add(sparks);

  const tmp = new THREE.Vector3();
  return {
    update(dt, t, cam) {
      inside.visible = cam.x < DEEP_REGION_X; // bajo tierra: nada de la superficie se ve, ni al revés
      outside.visible = cam.x >= DEEP_REGION_X && cam.x <= ISLES_REGION_X;
      if (!inside.visible) return;
      lava.offset.set(Math.sin(t * 0.13) * 0.08, t * 0.025);
      lavaMat.color.setScalar(0.9 + Math.sin(t * 1.7) * 0.1);
      for (let i = 0; i < N; i++) {
        sp[i * 3 + 1] = sp[i * 3 + 1]! + sv[i]! * dt; sp[i * 3] = sp[i * 3]! + Math.sin(t * 2 + i) * dt * 0.4;
        if (sp[i * 3 + 1]! > 14) respawn(i);
      }
      sgeo.attributes.position!.needsUpdate = true;
    },
  };
}
