import * as THREE from "three";
import { CASTLE_ROOMS, PORTAL_DAIS, type CastleRoom, type RoomProp } from "@mmorpg/shared";
import { Merge, STONE, STONE_D, STONE_L, TIMBER, WARM, archGeo, bannerGeo, noiseTexture, rng, textSprite } from "./kit";
import { shieldGeo } from "./buildings";
import { runeTexture } from "./portals";

// Salas interiores del castillo (datos y colisiones en shared/castleRooms.ts): la Sala de los Portales (ala este) y la
// Biblioteca Real (ala oeste). Muros de piedra que se ven por fuera y por dentro, contrafuertes, ventanales, tejado a
// dos aguas, la puerta con su arco y su rótulo, suelo, techo con vigas y cada mueble con la misma caja que su colisión.
// Sin luces reales: cada sala usa una luz de interior del pool de lobby.ts; velas, fuego y cristales son brillo.

const OAK = 0x5e3d22, OAK_D = 0x4a3018, IRON = 0x2b2b30, OR = 0xd9b13b, GULES = 0x7a2f3a, AZURE = 0x2c4a8a, ARCANE = 0x8fb4ff, FIRE = 0xff8a3a;
const BOOKS = [0x7a2f3a, 0x2f4f7a, 0x4f6a3a, 0x8a6a2a, 0x5a3a6a, 0x9a7a52];

export function createCastleRooms(scene: THREE.Scene) {
  const root = new THREE.Group(); scene.add(root);
  const M = new Merge(), glow = new Merge(), r = rng(606);
  for (const room of CASTLE_ROOMS) {
    shell(M, glow, room, root, r); for (const p of room.props) prop(M, glow, room, p, r);
    for (const p of room.props) if (p.kind === "rug") root.add(rugMesh(p, room.id === "portals" ? AZURE : GULES));
  }
  M.build(root); glow.build(root, false);
}

function shell(M: Merge, glow: Merge, R: CastleRoom, root: THREE.Group, r: () => number) {
  const t = R.wall, w = R.x1 - R.x0, d = R.z1 - R.z0, mx = (R.x0 + R.x1) / 2, mz = (R.z0 + R.z1) / 2, H = R.h;
  const dl = R.door.x - R.door.w / 2, dr = R.door.x + R.door.w / 2, ix0 = R.x0 + t, ix1 = R.x1 - t, iz0 = R.z0 + t, iz1 = R.z1 - t;
  M.at(mx, mz);
  // muros (norte, lados, y el sur con el hueco de la puerta y su dintel)
  M.box("solid", w, H, t, mx, H / 2, R.z0 + t / 2, R.wallColor);
  for (const x of [R.x0 + t / 2, R.x1 - t / 2]) M.box("solid", t, H, d, x, H / 2, mz, R.wallColor);
  M.box("solid", dl - R.x0, H, t, (R.x0 + dl) / 2, H / 2, R.z1 - t / 2, R.wallColor);
  M.box("solid", R.x1 - dr, H, t, (dr + R.x1) / 2, H / 2, R.z1 - t / 2, R.wallColor);
  M.box("solid", R.door.w, H - R.door.h, t, R.door.x, R.door.h + (H - R.door.h) / 2, R.z1 - t / 2, R.wallColor);
  // zócalo, cornisa y contrafuertes por fuera
  // (franjas por fuera de cada muro: el suelo de dentro queda libre)
  for (const [bx, bz, bw, bd] of [[mx, R.z0 - 0.1, w + 0.4, 0.4], [R.x0 - 0.1, mz, 0.4, d + 0.4], [R.x1 + 0.1, mz, 0.4, d + 0.4], [(R.x0 + dl) / 2 - 0.1, R.z1 + 0.1, dl - R.x0 + 0.2, 0.4], [(dr + R.x1) / 2 + 0.1, R.z1 + 0.1, R.x1 - dr + 0.2, 0.4]] as const) {
    M.box("solid", bw, 0.8, bd, bx, 0.4, bz, STONE_D);
    if (bw !== dl - R.x0 + 0.2 && bw !== R.x1 - dr + 0.2) M.box("solid", bw + 0.1, 0.5, bd + 0.1, bx, H - 0.1, bz, STONE_D); // cornisa
  }
  M.box("solid", w + 0.5, 0.5, 0.5, mx, H - 0.1, R.z1 + 0.1, STONE_D);
  for (const x of [R.x0 - 0.35, R.x1 + 0.35]) for (let z = R.z0 + 3; z < R.z1 - 1; z += 5) M.box("solid", 0.7, H * 0.75, 1.0, x, H * 0.375, z, STONE_D);
  // ventanales apuntados (de noche brillan) en los muros largos, por fuera y por dentro
  for (const [x, nx] of [[R.x0, -1], [R.x1, 1]] as const) for (let z = R.z0 + 5.5; z < R.z1 - 2; z += 5) {
    glow.arch("glow", 1.2, 3.2, 0.12, x + nx * 0.02, 3.6, z, nx, 0, WARM);
    glow.arch("glow", 1.2, 3.2, 0.12, x - nx * (t + 0.02), 3.6, z, -nx, 0, WARM);
  }
  // rosetón sobre la puerta y en el muro norte
  for (const [z, nz] of [[R.z1 + 0.02, 1], [R.z0 - 0.02, -1]] as const) glow.put("glow", new THREE.CircleGeometry(1.2, 16), R.id === "portals" ? ARCANE : WARM, R.door.x, H - 2.4, z, nz > 0 ? 0 : Math.PI);
  // tejado a dos aguas (cumbrera a lo largo de z) y su remate
  M.prism(w, d, 4.2, 0.6, mx, H + 0.15, mz, R.roofColor, false, 0.5);
  M.cyl("solid", 0.1, 0.1, 2.2, 6, mx, H + 4.2, R.z1 - 1, OR);
  // portada: arco, escalinata, faroles y el rótulo con el nombre
  M.put("solid", archGeo(R.door.w + 1.4, 1.5, 1.0), STONE_L, R.door.x, R.door.h - 0.55, R.z1 + 0.3);
  for (const s of [-1, 1]) { M.box("solid", 0.8, R.door.h, 1.2, R.door.x + s * (R.door.w / 2 + 0.4), R.door.h / 2, R.z1 + 0.2, STONE_L); M.box("glow", 0.35, 0.5, 0.35, R.door.x + s * (R.door.w / 2 + 0.4), R.door.h - 1.1, R.z1 + 1.0, WARM); }
  for (let k = 0; k < 3; k++) M.box("solid", R.door.w + 2.6 - k * 0.5, 0.14, 0.7, R.door.x, 0.07 + k * 0.1, R.z1 + 1.9 - k * 0.6, STONE_D);
  for (const s of [-1, 1]) M.put("solid", bannerGeo(1.4, 4.2), R.id === "portals" ? AZURE : GULES, R.door.x + s * (R.door.w / 2 + 2.6), H - 1.2, R.z1 + 0.12);
  const lab = textSprite(R.name, R.id === "portals" ? "#bcd2ff" : "#ffe9b0", 0.85); lab.position.set(R.door.x, R.door.h + 1.6, R.z1 + 1.2); root.add(lab);

  // ---- dentro ----
  // suelo: losas de piedra (portales, con el gran círculo arcano en el estrado) o tarima de madera (biblioteca)
  // (planos con un desplazamiento de profundidad mayor que el del enlosado del patio, que cubre todo el recinto)
  const floorMat = (map: THREE.Texture, k: number) => new THREE.MeshStandardMaterial({ map, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k });
  const fw = ix1 - ix0, fd = iz1 - iz0;
  const floor = (mat: THREE.Material, y: number) => { const f = new THREE.Mesh(new THREE.PlaneGeometry(fw, fd).rotateX(-Math.PI / 2), mat); f.position.set(mx, y, mz); f.receiveShadow = true; f.renderOrder = 1; root.add(f); };
  if (R.floor === "wood") {
    floor(floorMat(plankTexture(fw, fd), 20), 0.07);
  } else {
    floor(floorMat(checkerTexture(fw, fd), 20), 0.07);
    const c = new THREE.Mesh(new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: runeTexture(), roughness: 0.8, transparent: true, opacity: 0.95, polygonOffset: true, polygonOffsetFactor: -24, polygonOffsetUnits: -24 }));
    c.position.set(PORTAL_DAIS.x, 0.09, PORTAL_DAIS.z); c.receiveShadow = true; c.renderOrder = 2; root.add(c);
  }
  // techo con vigas y tirantes, y lámparas colgantes
  M.box("solid", ix1 - ix0, 0.3, iz1 - iz0, mx, H - 0.15, mz, R.id === "portals" ? 0x1c2440 : 0x3a2a1c);
  for (let z = iz0 + 2; z < iz1 - 1; z += 3.5) M.box("solid", ix1 - ix0, 0.45, 0.4, mx, H - 0.55, z, OAK);
  M.box("solid", 0.5, 0.5, iz1 - iz0, mx, H - 0.6, mz, OAK_D);
  if (R.id === "portals") for (let k = 0; k < 40; k++) glow.box("glow", 0.08, 0.02, 0.08, ix0 + r() * (ix1 - ix0), H - 0.31, iz0 + r() * (iz1 - iz0), 0xe8f0ff); // cielo estrellado pintado
  for (const z of [mz - 5, mz + 4]) {
    M.box("solid", 0.04, 2.4, 0.04, mx, H - 1.4, z, IRON);
    M.put("solid", new THREE.TorusGeometry(1.1, 0.06, 5, 16).rotateX(Math.PI / 2), IRON, mx, H - 2.6, z);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; glow.box("glow", 0.08, 0.2, 0.08, mx + Math.cos(a) * 1.1, H - 2.45, z + Math.sin(a) * 1.1, 0xffd27a); }
  }
  // zócalo de madera y tapices
  for (const x of [ix0 + 0.04, ix1 - 0.04]) M.box("solid", 0.08, 1.3, iz1 - iz0, x, 0.65, mz, OAK);
  M.box("solid", ix1 - ix0, 1.3, 0.08, mx, 0.65, iz0 + 0.04, OAK);
  for (const s of [-1, 1]) M.put("solid", bannerGeo(1.3, 3.8), R.id === "portals" ? (s > 0 ? AZURE : 0x3a2c6a) : (s > 0 ? GULES : 0x4f6a3a), mx + s * 3.2, H - 1.3, iz1 - 0.06, Math.PI);
}

/** Tarima: tablones de 0,25 m a lo largo de z, con juntas desplazadas y vetas. */
function plankTexture(w: number, d: number) {
  const px = 24, nx = Math.ceil(w / 0.25), c = document.createElement("canvas"); c.width = nx * 8; c.height = Math.ceil(d) * px;
  const g = c.getContext("2d")!, H = c.height;
  for (let i = 0; i < nx; i++) {
    let y = -Math.random() * px * 3;
    while (y < H) {
      const len = px * (2 + Math.random() * 3), v = 0.8 + Math.random() * 0.35;
      g.fillStyle = `rgb(${Math.round(138 * v)},${Math.round(92 * v)},${Math.round(52 * v)})`; g.fillRect(i * 8, y, 8, len);
      g.fillStyle = "rgba(40,22,10,.6)"; g.fillRect(i * 8, y, 8, 1.2); // junta
      for (let k = 0; k < 3; k++) { g.fillStyle = `rgba(60,34,16,${0.15 + Math.random() * 0.2})`; g.fillRect(i * 8 + 1 + Math.random() * 6, y + Math.random() * len, 0.7, len * 0.4); } // vetas
      y += len;
    }
    g.fillStyle = "rgba(30,16,8,.55)"; g.fillRect(i * 8 + 7.3, 0, 0.7, H);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** Losas en damero (2 m) de piedra azulada para la Sala de los Portales. */
function checkerTexture(w: number, d: number) {
  const nx = Math.ceil(w / 2), nz = Math.ceil(d / 2), px = 32, c = document.createElement("canvas"); c.width = nx * px; c.height = nz * px;
  const g = c.getContext("2d")!;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const v = (i + j) % 2 ? 70 : 150, n = Math.floor(Math.random() * 12);
    g.fillStyle = `rgb(${v - 10 + n},${v - 12 + n},${v + 18 + n})`; g.fillRect(i * px, j * px, px, px);
    g.strokeStyle = "rgba(20,18,30,.5)"; g.lineWidth = 1.5; g.strokeRect(i * px + 0.75, j * px + 0.75, px - 1.5, px - 1.5);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.repeat.set(w / (nx * 2), d / (nz * 2));
  return t;
}

/** Alfombra con orla dorada: un plano por delante del suelo de la sala (mismo truco de profundidad, algo más fuerte). */
function rugMesh(p: RoomProp, color: number) {
  const c = document.createElement("canvas"); c.width = 64; c.height = Math.round(64 * (p.d / p.w));
  const g = c.getContext("2d")!, col = "#" + color.toString(16).padStart(6, "0");
  g.fillStyle = "#d9b13b"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = col; g.fillRect(5, 5, c.width - 10, c.height - 10);
  g.strokeStyle = "#d9b13b"; g.lineWidth = 2; g.strokeRect(10, 10, c.width - 20, c.height - 20);
  for (let y = 24; y < c.height - 20; y += 26) { g.beginPath(); g.moveTo(32, y - 8); g.lineTo(40, y); g.lineTo(32, y + 8); g.lineTo(24, y); g.closePath(); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: -26, polygonOffsetUnits: -26 }));
  m.position.set(p.x, 0.1, p.z); m.receiveShadow = true; m.renderOrder = 2;
  return m;
}

function prop(M: Merge, glow: Merge, R: CastleRoom, p: RoomProp, r: () => number) {
  const ry = p.ry ?? 0;
  switch (p.kind) {
    case "rug": break; // la alfombra va como plano por encima del suelo (ver rugs en createCastleRooms)
    case "dais": {
      M.box("solid", p.w, 0.3, p.d, p.x, 0.15, p.z, 0x8f8a9a);
      M.box("solid", p.w - 0.8, 0.3, p.d - 0.8, p.x, 0.45, p.z, 0xa8a3b4);
      M.cyl("solid", 0.3, 0.42, 1.6, 10, p.x, 0.6, p.z, OR); // pie del orrery
      M.put("solid", new THREE.TorusGeometry(1.25, 0.06, 5, 32).rotateX(Math.PI / 2), OR, p.x, 0.62, p.z);
      break;
    }
    case "arch": { // arco sellado: marco de piedra, losa violácea con runas y cadenas
      M.put("solid", archGeo(p.w + 0.8, p.h, p.d), STONE_L, p.x, 0, p.z);
      M.box("solid", p.w - 0.2, p.h - 1.2, 0.2, p.x, (p.h - 1.2) / 2 + 0.1, p.z + 0.05, 0x2c2440);
      for (let k = 0; k < 4; k++) glow.box("glow", 0.25, 0.08, 0.05, p.x + (k - 1.5) * 0.45, 1.2 + (k % 2) * 1.4, p.z + 0.17, 0x9a7aff);
      for (const s of [-1, 1]) M.box("solid", 0.06, 2.6, 0.06, p.x + s * 0.5, 2.2, p.z + 0.22, IRON, 0, 0, s * 0.5);
      break;
    }
    case "brazier": {
      M.cyl("solid", 0.18, 0.3, p.h - 0.4, 6, p.x, 0, p.z, IRON);
      M.cyl("solid", 0.42, 0.26, 0.3, 8, p.x, p.h - 0.4, p.z, IRON);
      glow.cone("glow", 0.2, 0.7, 5, p.x, p.h - 0.15, p.z, ARCANE);
      break;
    }
    case "shelf": {
      const along = p.d > p.w; // la estantería corre a lo largo de z
      M.box("solid", p.w, p.h, p.d, p.x, p.h / 2, p.z, TIMBER);
      M.box("solid", p.w + 0.12, 0.15, p.d + 0.12, p.x, p.h + 0.07, p.z, OAK_D);
      const len = along ? p.d : p.w, n = Math.floor((len - 0.3) / 0.26);
      for (const side of [-1, 1]) for (let row = 0; row < 4; row++) for (let k = 0; k < n; k++) {
        if (r() < 0.12) continue; // huecos
        const o = -len / 2 + 0.25 + k * 0.26, h = 0.45 + r() * 0.25, y = 0.35 + row * (p.h - 0.5) / 4 + h / 2;
        const off = (along ? p.w : p.d) / 2 + 0.01, c = BOOKS[Math.floor(r() * BOOKS.length)]!;
        if (along) M.box("solid", 0.06, h, 0.2, p.x + side * off, y, p.z + o, c); else M.box("solid", 0.2, h, 0.06, p.x + o, y, p.z + side * off, c);
      }
      break;
    }
    case "table": {
      M.box("solid", p.w, 0.12, p.d, p.x, p.h - 0.06, p.z, OAK);
      for (const a of [-1, 1]) for (const b of [-1, 1]) M.box("solid", 0.14, p.h - 0.1, 0.14, p.x + a * (p.w / 2 - 0.25), (p.h - 0.1) / 2, p.z + b * (p.d / 2 - 0.25), OAK_D);
      for (let k = 0; k < 4; k++) M.box("solid", 0.35, 0.08 + r() * 0.08, 0.25, p.x + (r() - 0.5) * (p.w - 0.6), p.h + 0.05, p.z + (r() - 0.5) * (p.d - 0.6), BOOKS[k % BOOKS.length]!, r());
      M.cyl("solid", 0.04, 0.04, 0.3, 5, p.x, p.h, p.z, 0xefe6d0); glow.box("glow", 0.05, 0.08, 0.05, p.x, p.h + 0.34, p.z, 0xffd27a);
      break;
    }
    case "desk": {
      M.box("solid", p.w, p.h, p.d, p.x, p.h / 2, p.z, OAK);
      M.box("solid", p.w + 0.1, 0.08, p.d + 0.1, p.x, p.h + 0.04, p.z, OAK_D);
      M.box("solid", 0.5, 0.02, 0.35, p.x - 0.4, p.h + 0.09, p.z, 0xe8dcc0); M.cyl("solid", 0.06, 0.06, 0.1, 6, p.x + 0.5, p.h + 0.08, p.z, 0x1a1a22);
      break;
    }
    case "globe": {
      M.cyl("solid", 0.1, 0.35, p.h - 0.6, 8, p.x, 0, p.z, OAK);
      M.put("solid", new THREE.IcosahedronGeometry(0.45, 2), 0x3d6fa8, p.x, p.h - 0.2, p.z);
      M.put("solid", new THREE.TorusGeometry(0.52, 0.03, 4, 20), OR, p.x, p.h - 0.2, p.z, 0, 0, 0.4);
      for (let k = 0; k < 5; k++) M.put("solid", new THREE.IcosahedronGeometry(0.14, 0), 0x6a8a4a, p.x + Math.cos(k * 1.3) * 0.36, p.h - 0.2 + Math.sin(k * 2.1) * 0.25, p.z + Math.sin(k * 1.3) * 0.36);
      break;
    }
    case "lectern": {
      M.cyl("solid", 0.08, 0.25, p.h - 0.2, 6, p.x, 0, p.z, OAK);
      M.box("solid", 0.7, 0.08, 0.5, p.x, p.h, p.z, OAK, ry, -0.35);
      M.box("solid", 0.6, 0.04, 0.42, p.x, p.h + 0.07, p.z, 0xefe6d0, ry, -0.35);
      break;
    }
    case "hearth": { // chimenea contra el muro norte, la boca mirando al sur
      M.box("solid", p.w, p.h, p.d, p.x, p.h / 2, p.z, STONE);
      M.box("solid", p.w + 0.4, 0.3, p.d + 0.3, p.x, p.h - 0.3, p.z + 0.1, STONE_D);
      M.box("solid", p.w - 0.6, R.h - p.h, 1.0, p.x, p.h + (R.h - p.h) / 2, p.z - 0.1, STONE);
      M.box("solid", p.w - 1.0, 1.6, 0.1, p.x, 0.9, p.z + p.d / 2 + 0.01, 0x14100c);
      glow.box("glow", p.w - 1.3, 0.8, 0.1, p.x, 0.55, p.z + p.d / 2 + 0.03, FIRE);
      glow.box("glow", (p.w - 1.3) * 0.5, 0.45, 0.1, p.x, 1.05, p.z + p.d / 2 + 0.05, 0xffc24d);
      M.put("solid", shieldGeo(0.9, 1.0, 0.06), GULES, p.x, 2.3, p.z + p.d / 2 + 0.03);
      break;
    }
    case "statue": { // estatua de un sabio con su báculo
      M.box("solid", p.w, 0.9, p.d, p.x, 0.45, p.z, STONE_D);
      M.cone("solid", 0.62, 2.4, 8, p.x, 0.9, p.z, STONE_L);
      M.put("solid", new THREE.IcosahedronGeometry(0.3, 1), STONE_L, p.x, 3.5, p.z);
      M.cone("solid", 0.36, 0.75, 8, p.x, 3.65, p.z, STONE_L);
      M.cyl("solid", 0.04, 0.04, 3.1, 5, p.x + 0.55, 0.9, p.z + 0.2, STONE);
      glow.put("glow", new THREE.IcosahedronGeometry(0.13, 0), ARCANE, p.x + 0.55, 4.1, p.z + 0.2);
      break;
    }
    case "chest": {
      M.box("solid", p.w, p.h * 0.7, p.d, p.x, p.h * 0.35, p.z, OAK);
      M.box("solid", p.w + 0.05, p.h * 0.3, p.d + 0.05, p.x, p.h * 0.85, p.z, OAK_D);
      for (const s of [-1, 1]) M.box("solid", 0.08, p.h + 0.02, p.d + 0.06, p.x + s * (p.w / 2 - 0.25), p.h / 2, p.z, IRON);
      break;
    }
  }
}
