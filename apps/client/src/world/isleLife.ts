import * as THREE from "three";
import {
  ISLES, ISLES_REGION_X, ISLE_PALMS, LAGOON, LANDS, MAINLAND, OCEAN_R, PORT, PORT_DECKS, PORT_MARKET, PORT_PALMS, PORT_PLAZA, PORT_WALL,
  coastDist, coastPoint, inPortCity, landAt, onDeck, resolveCollisions, seaDist,
} from "@mmorpg/shared";
import { Character, type Kind, type Look } from "../models/character";
import { createBubble } from "./bubble";

// Vida de Aldamar y Puerto Escama (solo visual, se simula en cada cliente; nada viaja por la red).
// Fauna: gaviotas (en bandadas y posadas en los noráis), pelícanos, loros entre las palmeras, flamencos en la laguna,
// cangrejos en las playas, delfines, tortugas, una ballena que asoma de vez en cuando, bancos de peces en aguas someras,
// mariposas y gatos. Gente (con `Character`, como life.ts): vecinos por un grafo de calles validado con las colisiones,
// pescadores, un vendedor, niños en la playa y guardias en las puertas de la muralla.
// Todo lo animal va en mallas instanciadas (cada especie son 2-6 llamadas de dibujo en total, no una por bicho), sin luces
// ni sombras, y solo se simula con el jugador en la región. Se oculta por distancia a la cámara.

const TAU = Math.PI * 2;
const PX = PORT.x;
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = mulberry(20260611);
const rr = (a: number, b: number) => a + R() * (b - a);
const pickOf = <T,>(a: readonly T[]): T => a[Math.floor(R() * a.length)]!;
const dist2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

// ---------------------------------------------------------------------------------------------------------------------
// Geometría: piezas elipsoidales/cónicas fundidas en una sola malla con color por vértice (el color de cada instancia se
// multiplica encima, para variar plumajes). Las mallas se instancian en `Rig`.
// ---------------------------------------------------------------------------------------------------------------------
const _V = new THREE.Vector3(), _S = new THREE.Vector3(), _Q = new THREE.Quaternion(), _E = new THREE.Euler(), _L = new THREE.Matrix4(), _M = new THREE.Matrix4(), _C = new THREE.Color();
const mat4 = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(_V.set(x, y, z), _Q.setFromEuler(_E.set(rx, ry, rz)), _S.set(sx, sy, sz));
interface Piece { g: THREE.BufferGeometry; c: number; m: THREE.Matrix4 }
const SPH = new THREE.SphereGeometry(1, 8, 6), CYL = new THREE.CylinderGeometry(1, 1, 1, 6), CON = new THREE.ConeGeometry(1, 1, 6);
/** Elipsoide de semiejes (sx, sy, sz) centrado en (x, y, z); `rx` inclina su eje largo (z) hacia arriba si es negativo. */
const ell = (c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): Piece => ({ g: SPH, c, m: mat4(x, y, z, rx, ry, rz, sx, sy, sz) });
/** Cilindro (largo `l` a lo largo de y, radio `r`) centrado en (x, y, z). */
const cyl = (c: number, x: number, y: number, z: number, r: number, l: number, rx = 0, rz = 0): Piece => ({ g: CYL, c, m: mat4(x, y, z, rx, 0, rz, r, l, r) });
/** Cono que sale de (x, y, z) hacia +z (con `down` rad de caída): pico, hocico. */
const beak = (c: number, x: number, y: number, z: number, len: number, rad: number, down = 0): Piece =>
  ({ g: CON, c, m: mat4(x, y - Math.sin(down) * len / 2, z + Math.cos(down) * len / 2, Math.PI / 2 + down, 0, 0, rad, len, rad) });
/** Cono que sube desde (x, y, z) (orejas, aletas dorsales). */
const spike = (c: number, x: number, y: number, z: number, h: number, rad: number, rx = 0, rz = 0): Piece => ({ g: CON, c, m: mat4(x, y + h / 2, z, rx, 0, rz, rad, h, rad) });
const merge = (pieces: Piece[]): THREE.BufferGeometry => {
  const pos: number[] = [], col: number[] = [];
  for (const p of pieces) {
    const g = p.g.index ? p.g.toNonIndexed() : p.g.clone();
    g.applyMatrix4(p.m);
    const a = g.attributes.position!; _C.setHex(p.c);
    for (let i = 0; i < a.count; i++) { pos.push(a.getX(i), a.getY(i), a.getZ(i)); col.push(_C.r, _C.g, _C.b); }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
};
/** Geometría a mano (triángulos con color por vértice): [x, y, z, hex]. */
const tris = (v: [number, number, number, number][], idx: number[]): THREE.BufferGeometry => {
  const pos: number[] = [], col: number[] = [];
  for (const i of idx) { const p = v[i]!; _C.setHex(p[3]); pos.push(p[0], p[1], p[2]); col.push(_C.r, _C.g, _C.b); }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
};
/** Ala de pájaro de largo 1 (eje +x) y cuerda 1 (eje z, de -0.5 a 0.5): raíz clara, punta oscura y algo caída y barrida. */
const wingGeo = (root: number, tip: number) => tris(
  [[0, 0, 0.5, root], [0, 0, -0.5, root], [0.55, 0.02, 0.3, root], [0.55, 0, -0.45, root], [1, -0.07, -0.3, tip]],
  [0, 2, 1, 2, 3, 1, 2, 4, 3]);
/** Ala de mariposa (la izquierda; +x): contorno redondeado. */
const butterflyWing = () => {
  const o: [number, number][] = [[0.02, 0.18], [0.5, 0.62], [1, 0.4], [0.96, -0.02], [0.72, -0.52], [0.22, -0.42], [0.02, -0.1]];
  const v: [number, number, number, number][] = [[0, 0, 0, 0xffffff], ...o.map(([x, z]) => [x, 0, z, 0xffffff] as [number, number, number, number])], idx: number[] = [];
  for (let i = 0; i < o.length - 1; i++) idx.push(0, i + 1, i + 2);
  return tris(v, idx);
};
const MAT = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, flatShading: true, side: THREE.DoubleSide, emissive: 0x30343a }); // el emisivo suave evita que el vientre de las aves (a contraluz) se vea negro

/** Varias mallas instanciadas (una por pieza animada) que forman un bicho; instancia i = bicho i. */
class Rig {
  readonly meshes: THREE.InstancedMesh[]; vis = 0;
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  constructor(parent: THREE.Object3D, readonly n: number, geos: THREE.BufferGeometry[], mat: THREE.Material = MAT) {
    this.meshes = geos.map(g => {
      const m = new THREE.InstancedMesh(g, mat, n); m.frustumCulled = false; m.visible = false;
      for (let i = 0; i < n; i++) m.setMatrixAt(i, this.zero);
      parent.add(m); return m;
    });
  }
  tint(k: number, i: number, hex: number) { const m = this.meshes[k]!; m.setColorAt(i, _C.setHex(hex)); m.instanceColor!.needsUpdate = true; }
  /** Pone la pieza `k` del bicho `i` en `root * local(x, y, z, rx, ry, rz, sx, sy, sz)`. */
  put(i: number, k: number, root: THREE.Matrix4, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _L.compose(_V.set(x, y, z), _Q.setFromEuler(_E.set(rx, ry, rz)), _S.set(sx, sy, sz));
    this.meshes[k]!.setMatrixAt(i, _M.multiplyMatrices(root, _L)); this.vis++;
  }
  hide(i: number) { for (const m of this.meshes) m.setMatrixAt(i, this.zero); }
  /** Al final de cada fotograma: sube los cambios y apaga las mallas si no se ve ningún bicho. */
  flush() { for (const m of this.meshes) { m.visible = this.vis > 0 || m.userData.wasVis; if (m.visible) m.instanceMatrix.needsUpdate = true; m.userData.wasVis = this.vis > 0; } this.vis = 0; }
}
const ROOT = new THREE.Matrix4();
/** Matriz de un bicho: posición, rumbo (frente = +z), cabeceo (negativo = morro arriba), alabeo y escala. */
const setRoot = (x: number, y: number, z: number, h: number, pitch: number, roll: number, s: number) =>
  ROOT.compose(_V.set(x, y, z), _Q.setFromEuler(_E.set(pitch, h, roll, "YXZ")), _S.set(s, s, s));

// ---------------------------------------------------------------------------------------------------------------------
// Palmeras (para posar loros y centrar mariposas): corona de cada una, en una rejilla de celdas de 40 m
// ---------------------------------------------------------------------------------------------------------------------
interface Palm { x: number; z: number; y: number; taken: number }
const PALMS: Palm[] = [
  ...ISLE_PALMS.map(p => ({ x: p.x + Math.cos(p.ry) * 1.3 * p.s, z: p.z - Math.sin(p.ry) * 1.3 * p.s, y: 6.2 * p.s + 0.12, taken: 0 })),
  ...PORT_PALMS.map(p => ({ x: p.x, z: p.z, y: 6.0 * p.s + 0.12, taken: 0 })),
];
const PCELL = 40, pkey = (cx: number, cz: number) => cx * 4096 + cz;
const PGRID = new Map<number, Palm[]>();
for (const p of PALMS) { const k = pkey(Math.floor(p.x / PCELL), Math.floor(p.z / PCELL)); const l = PGRID.get(k); if (l) l.push(p); else PGRID.set(k, [p]); }
const palmNear = (x: number, z: number, rmin: number, rmax: number): Palm | undefined => {
  const out: Palm[] = [];
  for (let cx = Math.floor((x - rmax) / PCELL); cx <= Math.floor((x + rmax) / PCELL); cx++) for (let cz = Math.floor((z - rmax) / PCELL); cz <= Math.floor((z + rmax) / PCELL); cz++) {
    const l = PGRID.get(pkey(cx, cz)); if (!l) continue;
    for (const p of l) { const d = dist2(p.x, p.z, x, z); if (d >= rmin && d <= rmax && !p.taken) out.push(p); }
  }
  return out.length ? out[Math.floor(R() * out.length)] : undefined;
};

// ---------------------------------------------------------------------------------------------------------------------
// Pool de gotas (salpicaduras de delfín, chorro de ballena)
// ---------------------------------------------------------------------------------------------------------------------
function dotTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d")!, gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.5, "rgba(255,255,255,0.6)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function createSpray(parent: THREE.Object3D, N: number, size: number, tex: THREE.Texture) {
  const pos = new Float32Array(N * 3).fill(-999), vel = new Float32Array(N * 3), life = new Float32Array(N);
  const geo = new THREE.BufferGeometry(); const attr = new THREE.BufferAttribute(pos, 3); attr.setUsage(THREE.DynamicDrawUsage); geo.setAttribute("position", attr);
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: tex, size, sizeAttenuation: true, transparent: true, depthWrite: false, opacity: 0.85, color: 0xf2fbff }));
  pts.frustumCulled = false; pts.visible = false; parent.add(pts);
  let next = 0, live = 0;
  return {
    emit(x: number, y: number, z: number, n: number, speed: number, spread: number, upK: number) {
      for (let k = 0; k < n; k++) {
        const i = next; next = (next + 1) % N; const a = R() * TAU, s = speed * (0.4 + R() * 0.6);
        pos[i * 3] = x + Math.cos(a) * 0.15 * spread; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z + Math.sin(a) * 0.15 * spread;
        vel[i * 3] = Math.cos(a) * s * spread * 0.45; vel[i * 3 + 1] = s * upK * (0.6 + R() * 0.5); vel[i * 3 + 2] = Math.sin(a) * s * spread * 0.45;
        life[i] = 0.7 + R() * 0.6;
      }
    },
    update(dt: number) {
      live = 0;
      for (let i = 0; i < N; i++) {
        if (life[i]! <= 0) continue;
        life[i]! -= dt; live++;
        if (life[i]! <= 0 || pos[i * 3 + 1]! < 0.02) { life[i] = 0; pos[i * 3 + 1] = -999; continue; }
        vel[i * 3 + 1]! -= 9 * dt; vel[i * 3]! *= 1 - 0.8 * dt; vel[i * 3 + 2]! *= 1 - 0.8 * dt;
        pos[i * 3]! += vel[i * 3]! * dt; pos[i * 3 + 1]! += vel[i * 3 + 1]! * dt; pos[i * 3 + 2]! += vel[i * 3 + 2]! * dt;
      }
      pts.visible = live > 0; if (live > 0) attr.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Aves con estados: posada -> (susto o turno) -> vuelo en círculo -> vuelo al posadero -> posada. Las bandadas de gaviotas
// son aves que no se posan nunca (círculo eterno).
// ---------------------------------------------------------------------------------------------------------------------
type Kind4 = "gull" | "pelican" | "parrot" | "flamingo";
interface Flyer {
  kind: Kind4; i: number; mode: "perch" | "orbit" | "fly"; x: number; y: number; z: number; h: number; pitch: number; roll: number; ph: number; size: number;
  hx: number; hy: number; hz: number; hh: number; // posadero
  cx: number; cz: number; rad: number; alt: number; w: number; a0: number; ot: number; oT: number; oy0: number; // órbita
  tx: number; ty: number; tz: number; d0: number; sy0: number; bump: number; // vuelo hacia (tx, ty, tz)
  wait: number; fear: number; flock: boolean; feed: number; sm: number; feedT: number; // flamenco: `feed` 0/1 (comiendo) y `sm` su valor suavizado
}
const SPEED: Record<Kind4, number> = { gull: 6.5, pelican: 6, parrot: 8, flamingo: 5.5 };
const FEAR: Record<Kind4, number> = { gull: 5, pelican: 6.5, parrot: 6, flamingo: 7.5 };

function createBirds(scene: THREE.Group) {
  const GREY = 0xaab2bb;
  // ---- Gaviota: cuerpo (cabeza, pico y cola) + 2 alas ----
  const gullBody = merge([
    ell(0xf5f5f2, 0, 0, 0, 0.085, 0.08, 0.24), ell(GREY, 0, 0.03, -0.02, 0.088, 0.055, 0.2), ell(0xf5f5f2, 0, 0.05, 0.25, 0.058, 0.058, 0.065),
    beak(0xf2b630, 0, 0.045, 0.3, 0.095, 0.018, 0.15), ell(0xe6e6ea, 0, -0.005, -0.27, 0.05, 0.012, 0.12), ell(0x222222, 0.03, 0.06, 0.29, 0.01, 0.01, 0.01),
  ]);
  const gullWing = wingGeo(GREY, 0x25282c);
  const gullLegs = merge([cyl(0xe6a03a, 0.03, -0.14, 0.01, 0.007, 0.12), cyl(0xe6a03a, -0.03, -0.14, 0.01, 0.007, 0.12)]);
  // ---- Pelícano: cuerpo grande, cuello en S, pico largo con bolsa ----
  const PEL = 0xf1ede2;
  const pelBody = merge([
    ell(PEL, 0, 0, 0, 0.15, 0.13, 0.4), ell(0xdad6ca, 0, 0, -0.42, 0.08, 0.02, 0.16), ell(PEL, 0, 0.2, 0.42, 0.045, 0.045, 0.2, -0.9), ell(0xfaf4d8, 0, 0.32, 0.52, 0.06, 0.06, 0.08),
    beak(0xd9a85c, 0, 0.31, 0.57, 0.42, 0.03, 0.13), ell(0xe9b774, 0, 0.27, 0.76, 0.04, 0.04, 0.18, 0.12), ell(0x222222, 0.045, 0.34, 0.54, 0.012, 0.012, 0.012),
  ]);
  const pelWing = wingGeo(0xf0ece0, 0x3c3a3a);
  const pelLegs = merge([cyl(0x6e6a60, 0.06, -0.28, 0.02, 0.016, 0.3), cyl(0x6e6a60, -0.06, -0.28, 0.02, 0.016, 0.3), ell(0xe0a850, 0.06, -0.43, 0.06, 0.04, 0.012, 0.08), ell(0xe0a850, -0.06, -0.43, 0.06, 0.04, 0.012, 0.08)]);
  // ---- Loro: cuerpo con cola larga, cabeza, pico oscuro; alas teñidas por instancia ----
  const parBody = merge([
    ell(0xffffff, 0, 0, 0, 0.045, 0.048, 0.13), ell(0xffffff, 0, 0.045, 0.115, 0.04, 0.04, 0.042), beak(0x222222, 0, 0.04, 0.15, 0.05, 0.016, 0.5),
    ell(0xffffff, 0, -0.01, -0.26, 0.022, 0.01, 0.16), ell(0xf4eee0, 0.03, 0.055, 0.135, 0.012, 0.012, 0.012),
  ]);
  const parWing = wingGeo(0xffffff, 0xcfd8ff);
  // ---- Flamenco: cuerpo con patas, cuello en dos tramos, cabeza con pico, alas ----
  const PINK = 0xf27d9a, PINK2 = 0xe0597f;
  const flBody = merge([
    ell(PINK, 0, 0, 0, 0.15, 0.16, 0.3), ell(PINK, 0, -0.04, -0.3, 0.07, 0.04, 0.12), cyl(PINK2, 0.05, -0.5, -0.02, 0.011, 0.9), cyl(PINK2, -0.05, -0.5, -0.02, 0.011, 0.9),
    ell(PINK2, 0.05, -0.95, 0.03, 0.025, 0.01, 0.06), ell(PINK2, -0.05, -0.95, 0.03, 0.025, 0.01, 0.06),
  ]);
  const neckGeo = merge([{ g: CYL, c: PINK, m: mat4(0, 0.5, 0, 0, 0, 0, 0.028, 1, 0.028) }]);
  const flHead = merge([ell(PINK, 0, 0, 0, 0.05, 0.045, 0.065), beak(0xefe3dc, 0, -0.01, 0.05, 0.14, 0.03, 0.55), beak(0x2a2024, 0, -0.07, 0.15, 0.05, 0.02, 0.55), ell(0x222222, 0.04, 0.015, 0.03, 0.01, 0.01, 0.01)]);
  const flWing = wingGeo(PINK, 0x1a1418);

  const gulls = new Rig(scene, 34, [gullBody, gullWing, gullWing, gullLegs]);
  const pelicans = new Rig(scene, 4, [pelBody, pelWing, pelWing, pelLegs]);
  const parrots = new Rig(scene, 10, [parBody, parWing, parWing]);
  const flamingos = new Rig(scene, 8, [flBody, neckGeo, neckGeo, flHead, flWing, flWing]);
  const PARROT_COLORS: [number, number][] = [[0xd8282a, 0x2c64d6], [0xf2b21c, 0x2f6fd8], [0x3cb54a, 0x2a8c3c], [0xe8452a, 0x1fa05a]];
  for (let i = 0; i < parrots.n; i++) { const [b, w] = PARROT_COLORS[i % 4]!; parrots.tint(0, i, b); parrots.tint(1, i, w); parrots.tint(2, i, w); }

  const flyers: Flyer[] = [];
  const mk = (kind: Kind4, i: number, size: number, o: Partial<Flyer>): Flyer => {
    const f: Flyer = {
      kind, i, mode: "perch", x: 0, y: 0, z: 0, h: 0, pitch: 0, roll: 0, ph: R() * TAU, size, hx: 0, hy: 0, hz: 0, hh: R() * TAU,
      cx: 0, cz: 0, rad: 10, alt: 15, w: 0.5, a0: 0, ot: 0, oT: 10, oy0: 0, tx: 0, ty: 0, tz: 0, d0: 1, sy0: 0, bump: 0,
      wait: rr(5, 30), fear: FEAR[kind], flock: false, feed: 0, sm: 0, feedT: rr(2, 8), ...o,
    };
    f.x = f.hx; f.y = f.hy; f.z = f.hz; f.h = f.hh;
    flyers.push(f); return f;
  };

  // Bandadas de gaviotas que planean en círculos (puerto, ciudad y cada isla)
  const flocks: { x: number; z: number; rad: number; alt: number; n: number }[] = [
    { x: PX + 36, z: -8, rad: 26, alt: 22, n: 5 }, { x: PX - 50, z: 18, rad: 42, alt: 34, n: 5 }, { x: PX + 95, z: 20, rad: 40, alt: 28, n: 3 },
    ...["gulls", "lighthouse", "wreck", "turtle", "coral"].map(id => { const l = LANDS.find(q => q.id === id)!; return { x: l.x, z: l.z, rad: l.r * 0.8, alt: 26, n: id === "gulls" ? 5 : 3 }; }),
  ];
  let gi = 0;
  for (const fl of flocks) for (let k = 0; k < fl.n; k++) {
    const rad = fl.rad + rr(0, 10), w = (6 / rad) * (0.8 + R() * 0.4) * (k % 2 ? 1 : -1);
    mk("gull", gi++, 1, { mode: "orbit", cx: fl.x, cz: fl.z, rad, alt: fl.alt + rr(-3, 6), w, a0: R() * TAU, ot: 20, oT: Infinity, oy0: fl.alt, flock: true });
  }
  // Noráis de los muelles: allí se posan gaviotas y pelícanos (arriba del noray: y = 0,30)
  const bollards: { x: number; z: number }[] = [];
  for (const r of PORT_DECKS) {
    if (r.x0 < PX + 10 || !(r.x1 - r.x0 > 8 || r.z1 - r.z0 > 8)) continue;
    for (let x = r.x0 + 1.5; x < r.x1; x += 6) for (const z of [r.z0 + 0.25, r.z1 - 0.25]) bollards.push({ x, z });
  }
  for (let k = bollards.length - 1; k > 0; k--) { const j = Math.floor(R() * (k + 1)); [bollards[k], bollards[j]] = [bollards[j]!, bollards[k]!]; }
  const perchOf = (b: { x: number; z: number }) => ({ hx: b.x, hy: 0.3 + 0.17, hz: b.z, hh: b.z < 0 ? Math.PI * 0.9 : Math.PI * 0.1 });
  for (let k = 0; k < 7 && k < bollards.length; k++) mk("gull", gi++, 1, { ...perchOf(bollards[k]!), wait: Infinity });
  for (let k = 0; k < 3 && k + 7 < bollards.length; k++) mk("pelican", k, 1, { ...perchOf(bollards[7 + k]!), hy: 0.3 + 0.42, wait: rr(25, 70) });
  // Loros: se reparten entre las palmeras cerca del jugador al arrancar (ver `homeParrots`)
  for (let i = 0; i < parrots.n; i++) mk("parrot", i, 1, { hy: -50, wait: rr(3, 18) });
  // Flamencos en la laguna: grupo en la orilla sur, con el agua por las rodillas
  for (let i = 0; i < flamingos.n; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 30; tries++) { const a = 0.3 + rr(-1.1, 1.1), r = LAGOON.r * rr(0.45, 0.8); x = LAGOON.x + Math.cos(a) * r; z = LAGOON.z + Math.sin(a) * r; if (seaDist(x, z) > 1.5 && flyers.every(f => f.kind !== "flamingo" || dist2(f.hx, f.hz, x, z) > 1.7)) break; }
    mk("flamingo", i, 1, { hx: x, hy: 0.96, hz: z, hh: R() * TAU, wait: Infinity, feedT: rr(1, 9) });
  }

  const startOrbit = (b: Flyer, dur: number, rad: number, alt: number) => {
    const phi = R() * TAU, s = R() < 0.5 ? 1 : -1;
    b.cx = b.x + Math.cos(phi) * rad; b.cz = b.z + Math.sin(phi) * rad; b.rad = rad; b.alt = alt; b.a0 = phi + Math.PI; b.w = s * (SPEED[b.kind] * 0.85) / rad;
    b.ot = 0; b.oT = dur; b.oy0 = b.y; b.mode = "orbit";
  };
  const startFly = (b: Flyer, x: number, y: number, z: number, bump: number) => {
    b.tx = x; b.ty = y; b.tz = z; b.d0 = Math.max(1, dist2(b.x, b.z, x, z)); b.sy0 = b.y; b.bump = bump; b.mode = "fly";
  };
  const homeParrot = (b: Flyer, p: Palm) => { p.taken = 1; b.hx = p.x; b.hy = p.y; b.hz = p.z; b.hh = R() * TAU; b.x = p.x; b.y = p.y; b.z = p.z; b.mode = "perch"; b.wait = rr(4, 16); };
  const leave = (b: Flyer) => { for (const p of PALMS) if (p.taken && Math.abs(p.x - b.hx) < 0.01 && Math.abs(p.z - b.hz) < 0.01) p.taken = 0; };
  let parrotsHomed = false;

  const burst = (b: Flyer, t: number) => Math.max(0, Math.sin(t * 0.7 + b.ph * 3) * 1.4 - 0.45); // ráfagas de aleteo entre planeos

  function draw(b: Flyer, flap: number, fold: number, neck?: { a1: number; a2: number; head: number; len: number; y: number }) {
    const r = b.kind === "gull" ? gulls : b.kind === "pelican" ? pelicans : b.kind === "parrot" ? parrots : flamingos;
    const sp = (b.kind === "gull" ? 0.62 : b.kind === "pelican" ? 0.95 : b.kind === "parrot" ? 0.27 : 0.6) * lerp(1, 0.38, fold);
    const ch = b.kind === "gull" ? 0.3 : b.kind === "pelican" ? 0.45 : b.kind === "parrot" ? 0.16 : 0.34, wy = b.kind === "flamingo" ? 0.1 : b.kind === "pelican" ? 0.06 : 0.04;
    const wx = b.kind === "pelican" ? 0.12 : b.kind === "flamingo" ? 0.12 : b.kind === "parrot" ? 0.04 : 0.06, wz = b.kind === "parrot" ? 0.0 : 0.02;
    const foldY = fold * (Math.PI / 2 - 0.05), fz = flap * (1 - fold) - 0.35 * fold;
    const wk = b.kind === "flamingo" ? 4 : 1;
    r.put(b.i, 0, ROOT, 0, 0, 0, 0, 0, 0, 1, 1, 1);
    r.put(b.i, wk, ROOT, wx, wy, wz, 0, foldY, fz, sp, 1, ch);
    r.put(b.i, wk + 1, ROOT, -wx, wy, wz, 0, -foldY, -fz, -sp, 1, ch);
    if (b.kind === "gull" || b.kind === "pelican") { if (fold) r.put(b.i, 3, ROOT); else r.put(b.i, 3, ROOT, 0, 0, 0, 0, 0, 0, 0.0001, 0.0001, 0.0001); } // patas: solo posada
    if (neck) { // flamenco: cuello en dos tramos desde el pecho y cabeza al final
      const L1 = 0.32 * neck.len, L2 = 0.3 * neck.len, py = 0.08, pz = 0.27;
      const y1 = py + L1 * Math.cos(neck.a1), z1 = pz + L1 * Math.sin(neck.a1), y2 = y1 + L2 * Math.cos(neck.a2), z2 = z1 + L2 * Math.sin(neck.a2);
      r.put(b.i, 1, ROOT, 0, py, pz, neck.a1, 0, 0, 1, L1, 1);
      r.put(b.i, 2, ROOT, 0, y1, z1, neck.a2, 0, 0, 1, L2, 1);
      r.put(b.i, 3, ROOT, 0, y2, z2, neck.head, 0, 0, 1, 1, 1);
    }
  }

  function update(dt: number, t: number, focus: THREE.Vector3, cam: THREE.Vector3, night: number) {
    if (!parrotsHomed) { // primer fotograma: los loros se reparten entre las palmeras de alrededor del jugador
      parrotsHomed = true;
      for (const b of flyers) if (b.kind === "parrot") { const p = palmNear(focus.x, focus.z, 8, 70) ?? palmNear(focus.x, focus.z, 0, 150); if (p) homeParrot(b, p); }
    }
    for (const b of flyers) {
      const spd = SPEED[b.kind], near = focus.y < 14;
      let flap = 0, fold = 0, flying = true;
      if (b.mode === "perch") {
        flying = false; fold = 1; b.x = b.hx; b.y = b.hy; b.z = b.hz;
        b.h += wrapPi(b.hh - b.h) * Math.min(1, dt * 4); b.roll = 0;
        b.pitch = b.kind === "parrot" ? -1.15 : b.kind === "gull" ? -0.25 : b.kind === "pelican" ? -0.15 : 0;
        // susto: el jugador se acerca
        if (near && b.hy > -40 && Math.abs(focus.x - b.hx) < b.fear && Math.abs(focus.z - b.hz) < b.fear && dist2(focus.x, focus.z, b.hx, b.hz) < b.fear) {
          if (b.kind === "parrot") { leave(b); const p = palmNear(focus.x, focus.z, 22, 80); if (p) { startFly(b, p.x, p.y, p.z, 4); p.taken = 1; b.hx = p.x; b.hy = p.y; b.hz = p.z; } else startOrbit(b, 8, 9, b.y + 9); }
          else startOrbit(b, rr(9, 16), rr(8, 15), b.kind === "pelican" ? rr(8, 12) : rr(12, 20));
          b.hh = Math.atan2(b.hx - focus.x, b.hz - focus.z);
        } else if (b.wait !== Infinity && (b.wait -= dt) <= 0) {
          if (b.kind === "pelican") { startOrbit(b, rr(14, 24), rr(14, 22), rr(7, 11)); b.wait = rr(40, 90); }
          else if (b.kind === "parrot") {
            const p = palmNear(b.x, b.z, 14, 60);
            if (p) { leave(b); p.taken = 1; startFly(b, p.x, p.y, p.z, Math.min(4, 2 + b.d0 * 0.05)); b.hx = p.x; b.hy = p.y; b.hz = p.z; b.hh = R() * TAU; }
            b.wait = rr(7, 22);
          } else b.wait = rr(10, 30);
        }
        if (b.kind === "parrot" && b.hy > -40 && dist2(b.x, b.z, cam.x, cam.z) > 150) { // lejos de todo: se muda a unas palmeras cercanas al jugador
          const p = palmNear(focus.x, focus.z, 25, 110); if (p) { leave(b); homeParrot(b, p); }
        }
        if (b.kind === "flamingo") { // cabeceo de comer: agacha el cuello de vez en cuando
          if ((b.feedT -= dt) <= 0) { b.feed = b.feed > 0.5 ? 0 : 1; b.feedT = b.feed > 0.5 ? rr(3, 8) : rr(5, 16); }
        }
      }
      if (b.mode === "orbit") {
        flying = true; b.ot += dt;
        const a = b.a0 + b.w * b.ot, k = b.flock ? 1 : smooth(0, 5, b.ot), s = Math.sign(b.w);
        b.x = b.cx + Math.cos(a) * b.rad; b.z = b.cz + Math.sin(a) * b.rad;
        b.y = lerp(b.oy0, b.alt, k) + Math.sin(t * 0.7 + b.ph) * (b.flock ? 1.6 : 0.4);
        const want = Math.atan2(-Math.sin(a) * s, Math.cos(a) * s);
        b.h += wrapPi(want - b.h) * Math.min(1, dt * 4); b.roll = s > 0 ? -0.35 : 0.35; b.pitch = -0.3 * (1 - k);
        flap = b.kind === "parrot" ? Math.sin(t * 24 + b.ph) * 0.8 : b.kind === "flamingo" ? Math.sin(t * 7 + b.ph) * 0.6 : Math.sin(t * 9 + b.ph) * (0.12 + 0.5 * burst(b, t)) * (b.kind === "pelican" ? 0.8 : 1);
        if (b.ot >= b.oT) startFly(b, b.hx, b.hy, b.hz, 2);
      } else if (b.mode === "fly") {
        flying = true;
        const dx = b.tx - b.x, dz = b.tz - b.z, dh = Math.hypot(dx, dz), want = Math.atan2(dx, dz);
        b.h = dh < 5 ? want : b.h + wrapPi(want - b.h) * Math.min(1, dt * 3.5);
        const v = Math.min(spd, Math.max(1.4, dh * 1.4)), oy = b.y;
        if (dh > 0.35) { b.x += Math.sin(b.h) * v * dt; b.z += Math.cos(b.h) * v * dt; }
        const k = clamp(1 - dh / b.d0);
        b.y = lerp(b.sy0, b.ty, smooth(0, 1, k)) + b.bump * Math.sin(Math.PI * k);
        const vy = (b.y - oy) / Math.max(dt, 1e-3);
        b.pitch = dh < 2 ? -0.7 : clamp(-Math.atan2(vy, v), -0.6, 0.6); b.roll = clamp(wrapPi(want - b.h) * 0.8, -0.5, 0.5);
        flap = Math.sin(t * (b.kind === "parrot" ? 24 : b.kind === "flamingo" ? 7 : 12) + b.ph) * (dh < 2 ? 0.95 : 0.7);
        if (dh <= 0.35 && Math.abs(b.y - b.ty) < 0.35) { b.mode = "perch"; b.x = b.hx; b.y = b.hy; b.z = b.hz; flying = false; fold = 1; if (b.kind === "parrot") b.wait = rr(7, 22); }
        else if (dh <= 0.35) b.y = lerp(b.y, b.ty, Math.min(1, dt * 4));
      }
      // ---- dibujo ----
      const range = b.flock ? 160 : 110;
      const gone = dist2(b.x, b.z, cam.x, cam.z) > range || (b.flock && night > 0.6) || b.y < -40;
      if (gone) { (b.kind === "gull" ? gulls : b.kind === "pelican" ? pelicans : b.kind === "parrot" ? parrots : flamingos).hide(b.i); continue; }
      if (!flying) fold = 1; else fold = 0;
      setRoot(b.x, b.y, b.z, b.h, b.pitch, b.roll, b.size);
      if (b.kind === "flamingo") {
        b.sm = lerp(b.sm, flying ? 0 : b.feed, Math.min(1, dt * 2.5));
        const e = b.sm;
        const fl = flying ? { a1: 1.4, a2: 1.45, head: 0.0, len: 1.15, y: 0 } : { a1: lerp(0.5, 2.7, e), a2: lerp(-0.45, 2.9, e), head: lerp(0.5, 1.43, e), len: 1 + 0.15 * e, y: 0 };
        if (!flying) { setRoot(b.x, b.y - 0.18 * e, b.z, b.h, b.pitch, b.roll, b.size); }
        draw(b, flap, fold, fl);
      } else draw(b, flap, fold);
    }
    gulls.flush(); pelicans.flush(); parrots.flush(); flamingos.flush();
  }
  return { update };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cangrejos de playa
// ---------------------------------------------------------------------------------------------------------------------
function createCrabs(scene: THREE.Group) {
  const body = merge([
    ell(0xffffff, 0, 0.04, 0, 0.09, 0.04, 0.065), ell(0xffffff, 0.13, 0.05, 0.09, 0.03, 0.025, 0.035), ell(0xffffff, -0.13, 0.05, 0.09, 0.03, 0.025, 0.035),
    cyl(0xffffff, 0.09, 0.05, 0.06, 0.008, 0.07, Math.PI / 2, 0.9), cyl(0xffffff, -0.09, 0.05, 0.06, 0.008, 0.07, Math.PI / 2, -0.9),
    ell(0x111111, 0.03, 0.09, 0.05, 0.01, 0.015, 0.01), ell(0x111111, -0.03, 0.09, 0.05, 0.01, 0.015, 0.01),
  ]);
  const legs = merge([0, 1, 2].flatMap(k => [cyl(0xffffff, 0.11, 0.025, -0.04 + k * 0.035, 0.005, 0.12, 0, Math.PI / 2 - 0.5), cyl(0xffffff, -0.11, 0.025, -0.04 + k * 0.035, 0.005, 0.12, 0, -Math.PI / 2 + 0.5)]));
  const N = 16, rig = new Rig(scene, N, [body, legs]);
  const COL = [0xd9552b, 0xc89a62, 0xe0c690, 0xb84a2a];
  interface Crab { x: number; z: number; hx: number; hz: number; h: number; land: number; mode: "idle" | "scuttle" | "flee" | "burrow" | "gone"; t: number; vx: number; vz: number; sink: number; ph: number; wait: number }
  const crabs: Crab[] = Array.from({ length: N }, (_, i) => { rig.tint(0, i, COL[i % 4]!); rig.tint(1, i, COL[i % 4]!); return { x: 0, z: 0, hx: 0, hz: 0, h: 0, land: 0, mode: "gone" as const, t: 0, vx: 0, vz: 0, sink: 1, ph: R() * TAU, wait: rr(0, 2) }; });
  const beachOk = (land: number, x: number, z: number) => { const d = coastDist(LANDS[land]!, x, z); return d < -0.4 && d > -9; };
  /** Busca una playa cerca del jugador donde cavar su madriguera. */
  const respawn = (c: Crab, f: THREE.Vector3) => {
    const cands: number[] = [];
    LANDS.forEach((l, i) => { if (Math.abs(coastDist(l, f.x, f.z)) < 80) cands.push(i); });
    if (!cands.length) return false;
    for (let tries = 0; tries < 8; tries++) {
      const li = cands[Math.floor(R() * cands.length)]!, l = LANDS[li]!, a = Math.atan2(f.z - l.z, f.x - l.x) + rr(-0.6, 0.6) * (60 / l.r + 0.3);
      const p = coastPoint(l, a, -rr(1.5, 7));
      if (inPortCity(p.x, p.z) || onDeck(p.x, p.z) || seaDist(p.x, p.z) > -1) continue;
      const [rx, rz] = resolveCollisions(p.x, p.z, 0.3); if (Math.hypot(rx - p.x, rz - p.z) > 0.05) continue;
      if (dist2(p.x, p.z, f.x, f.z) < 7) continue;
      c.x = c.hx = p.x; c.z = c.hz = p.z; c.land = li; c.h = R() * TAU; c.mode = "burrow"; c.sink = 1; c.t = rr(0.5, 3); return true;
    }
    return false;
  };
  const crabM = new THREE.Matrix4();
  function update(dt: number, t: number, focus: THREE.Vector3, cam: THREE.Vector3, night: number) {
    crabs.forEach((c, i) => {
      if (c.mode === "gone") { if ((c.wait -= dt) <= 0) { c.wait = rr(1.5, 4); respawn(c, focus); } rig.hide(i); return; }
      const dp = dist2(c.x, c.z, focus.x, focus.z);
      if (dp > 130 && c.mode !== "flee") { c.mode = "gone"; c.wait = 0; rig.hide(i); return; }
      if (c.mode === "burrow") { // escondido: reaparece cuando no hay nadie cerca
        c.sink = Math.min(1, c.sink + dt * 4); if (dp > 8 && (c.t -= dt) <= 0) c.mode = "idle", c.t = rr(0.5, 3);
      } else {
        c.sink = Math.max(0, c.sink - dt * 3);
        if (dp < 4.5 && c.mode !== "flee") { c.mode = "flee"; }
        if (c.mode === "flee") {
          const dx = c.hx - c.x, dz = c.hz - c.z, d = Math.hypot(dx, dz);
          if (d < 0.25) { c.mode = "burrow"; c.t = rr(2, 5); c.x = c.hx; c.z = c.hz; }
          else { c.h = Math.atan2(dz, dx) + Math.PI / 2; c.x += (dx / d) * 2.4 * dt; c.z += (dz / d) * 2.4 * dt; }
        } else if (c.mode === "idle") {
          if ((c.t -= dt) <= 0) { c.mode = "scuttle"; c.t = rr(0.4, 1.3); const a = R() < 0.5 ? c.h + Math.PI / 2 : c.h - Math.PI / 2; c.vx = Math.cos(a) * rr(0.5, 0.9); c.vz = -Math.sin(a) * rr(0.5, 0.9); }
        } else if (c.mode === "scuttle") {
          const nx = c.x + c.vx * dt, nz = c.z + c.vz * dt;
          if (!beachOk(c.land, nx, nz) || dist2(nx, nz, c.hx, c.hz) > 5) { c.vx = -c.vx; c.vz = -c.vz; } else { c.x = nx; c.z = nz; }
          if ((c.t -= dt) <= 0) { c.mode = "idle"; c.t = rr(0.5, 3.5); if (R() < 0.4) c.h += rr(-0.5, 0.5); }
        }
        if (c.mode !== "flee") { const [rx, rz] = resolveCollisions(c.x, c.z, 0.2); c.x = rx; c.z = rz; }
      }
      const far = dist2(c.x, c.z, cam.x, cam.z) > 70 || night > 0.85;
      if (far || c.sink >= 1) { rig.hide(i); return; }
      // las patas se agitan al correr
      const moving = c.mode === "scuttle" || c.mode === "flee", sw = moving ? Math.sin(t * 30 + c.ph) * 0.35 : 0;
      setRoot(c.x, 0.03 - c.sink * 0.1, c.z, c.h, 0, 0, 1);
      crabM.copy(ROOT);
      rig.put(i, 0, crabM, 0, 0, 0, 0, 0, 0, 1, 1, 1);
      rig.put(i, 1, crabM, 0, sw * 0.1, 0, sw * 0.5, 0, 0, 1, 1, 1);
    });
    rig.flush();
  }
  return { update };
}

// ---------------------------------------------------------------------------------------------------------------------
// Mar: delfines que saltan, ballena, tortugas, bancos de peces
// ---------------------------------------------------------------------------------------------------------------------
interface Water { ripple(x: number, z: number, amp?: number): void }
function createSea(scene: THREE.Group, water: Water) {
  const tex = dotTexture();
  const splash = createSpray(scene, 220, 0.24, tex), spout = createSpray(scene, 90, 0.7, tex);

  // ---- Delfín: cabeza con pico, torso con dorsal y aletas, cola y aleta caudal (4 piezas que siguen el arco) ----
  const DOL = 0x6a8aa0, DOLB = 0xd7e0e6;
  const dHead = merge([ell(DOL, 0, 0, 0, 0.26, 0.24, 0.5), beak(0x8aa3b5, 0, -0.06, 0.45, 0.4, 0.07, 0.1), ell(DOLB, 0, -0.1, 0.1, 0.2, 0.15, 0.4)]);
  const dTorso = merge([ell(DOL, 0, 0, 0, 0.34, 0.31, 0.8), ell(DOLB, 0, -0.12, 0, 0.28, 0.2, 0.75), spike(0x5a798f, 0, 0.26, -0.1, 0.4, 0.07, -0.5), ell(0x5a798f, 0.34, -0.15, 0.4, 0.22, 0.03, 0.1, 0, -0.4, 0.5), ell(0x5a798f, -0.34, -0.15, 0.4, 0.22, 0.03, 0.1, 0, 0.4, -0.5)]);
  const dRear = merge([ell(DOL, 0, 0, 0, 0.24, 0.2, 0.65), ell(DOLB, 0, -0.08, 0, 0.18, 0.12, 0.6)]);
  const dFluke = merge([ell(DOL, 0, 0, 0.1, 0.1, 0.1, 0.4), ell(0x5a798f, 0.3, 0, -0.1, 0.34, 0.03, 0.14, 0, 0.4, 0), ell(0x5a798f, -0.3, 0, -0.1, 0.34, 0.03, 0.14, 0, -0.4, 0)]);
  const ND = 8, dol = new Rig(scene, ND, [dHead, dTorso, dRear, dFluke]);
  interface Dol { i: number; delay: number; s: number; x0: number; z0: number; dx: number; dz: number; L: number; H: number; sp: number; in: boolean; out: boolean; live: boolean; size: number }
  interface Pod { x: number; z: number; next: number; members: Dol[] }
  const dols: Dol[] = Array.from({ length: ND }, (_, i) => ({ i, delay: 0, s: 0, x0: 0, z0: 0, dx: 1, dz: 0, L: 10, H: 3, sp: 8, in: false, out: false, live: false, size: 0.9 + R() * 0.25 }));
  const pods: Pod[] = [];
  const podAt = (x: number, z: number, n: number) => { const members = dols.slice(pods.reduce((a, p) => a + p.members.length, 0), pods.reduce((a, p) => a + p.members.length, 0) + n); pods.push({ x, z, next: rr(3, 10), members }); };
  podAt(PX + 125, -28, 2); podAt(PX + 140, 38, 2);
  // Pods de mar abierto: puntos con mar profundo cerca
  const open: [number, number][] = [];
  for (const [a, d] of [[0.3, 290], [1.1, 260], [2.0, 300], [-0.7, 310], [-1.7, 280], [2.9, 250], [0.2, 420], [-1.2, 400]] as const) {
    const x = ISLES.x + Math.cos(a) * d, z = ISLES.z + Math.sin(a) * d;
    if (seaDist(x, z) > 40 && Math.hypot(x - ISLES.x, z - ISLES.z) < OCEAN_R - 80) open.push([x, z]);
  }
  podAt(open[0]?.[0] ?? PX + 200, open[0]?.[1] ?? 0, 2); podAt(open[1]?.[0] ?? PX + 220, open[1]?.[1] ?? 60, 2);
  const seaOk = (x: number, z: number, m: number) => seaDist(x, z) > m && !onDeck(x, z) && !(x > PX - 20 && x < PX + 95 && Math.abs(z) < 62);
  const dolM = new THREE.Matrix4();
  const segAt = (d: Dol, s: number, k: number, off: number) => { // pieza k del delfín a `off` m detrás de la cabeza
    const ss = s - off, u = ss / d.L, y = d.H * 4 * u * (1 - u), slope = (4 * d.H / d.L) * (1 - 2 * u);
    setRoot(d.x0 + d.dx * ss, y, d.z0 + d.dz * ss, Math.atan2(d.dx, d.dz), -Math.atan(slope), 0, d.size);
    dol.put(d.i, k, ROOT); void dolM;
  };
  function updateDolphins(dt: number, t: number, cam: THREE.Vector3, night: number) {
    for (const p of pods) {
      const near = dist2(p.x, p.z, cam.x, cam.z) < 230;
      if (near && (p.next -= dt) <= 0) {
        p.next = rr(7, 18) * (1 + night * 0.6);
        for (let tries = 0; tries < 6; tries++) {
          const a = R() * TAU, x0 = p.x + rr(-14, 14), z0 = p.z + rr(-14, 14), L = rr(9, 13), dx = Math.cos(a), dz = Math.sin(a);
          if (!seaOk(x0, z0, 12) || !seaOk(x0 + dx * L / 2, z0 + dz * L / 2, 12) || !seaOk(x0 + dx * L, z0 + dz * L, 12)) continue;
          p.members.forEach((m, k) => { Object.assign(m, { x0: x0 - dz * 2.2 * k, z0: z0 + dx * 2.2 * k, dx, dz, L, H: rr(2.4, 3.8), sp: rr(7.5, 9.5), delay: k * rr(0.4, 1.0), s: -3.2, in: false, out: false, live: true }); });
          break;
        }
      }
    }
    for (const d of dols) {
      if (!d.live) { dol.hide(d.i); continue; }
      if (d.delay > 0) { d.delay -= dt; dol.hide(d.i); continue; }
      d.s += d.sp * dt;
      const hx = d.x0 + d.dx * d.s, hz = d.z0 + d.dz * d.s;
      if (!d.in && d.s >= 0) { d.in = true; water.ripple(d.x0, d.z0, 1); splash.emit(d.x0, 0.1, d.z0, 12, 4.5, 1, 1.2); }
      if (!d.out && d.s >= d.L) { d.out = true; water.ripple(d.x0 + d.dx * d.L, d.z0 + d.dz * d.L, 1.1); splash.emit(d.x0 + d.dx * d.L, 0.1, d.z0 + d.dz * d.L, 18, 5, 1.2, 1.1); }
      if (d.s - 3.4 > d.L + 0.3) { d.live = false; dol.hide(d.i); continue; }
      if (dist2(hx, hz, cam.x, cam.z) > 240) { dol.hide(d.i); continue; }
      segAt(d, d.s, 0, 0); segAt(d, d.s, 1, 0.95); segAt(d, d.s, 2, 1.85); segAt(d, d.s, 3, 2.6);
    }
    void t;
    dol.flush();
  }

  // ---- Ballena: asoma a lo lejos, sopla dos veces y se sumerge enseñando la cola ----
  const WH = 0x4a5d73;
  const wBody = merge([ell(WH, 0, 0, 0, 1.35, 1.15, 4.2), ell(WH, 0, -0.1, 3.4, 1.1, 0.95, 1.6), ell(0xcfd6dc, 0, -0.6, 0.6, 1.1, 0.5, 3.4), spike(0x3c4d60, 0, 1.0, -1.6, 0.55, 0.22, -0.4)]);
  const wTail = merge([ell(WH, 0, 0, -1.3, 0.6, 0.5, 1.9), ell(0x3c4d60, 1.2, 0, -3.0, 1.3, 0.08, 0.6, 0, 0.5, 0), ell(0x3c4d60, -1.2, 0, -3.0, 1.3, 0.08, 0.6, 0, -0.5, 0)]);
  const whale = new Rig(scene, 1, [wBody, wTail]);
  const W = { t: -1, x: 0, z: 0, h: 0, next: 30, blow1: false, blow2: false };
  const wv = new THREE.Vector3();
  function updateWhale(dt: number, cam: THREE.Vector3) {
    if (W.t < 0) {
      if ((W.next -= dt) <= 0) {
        for (let tries = 0; tries < 14; tries++) {
          const a = R() * TAU, d = rr(90, 150), x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
          if (seaOk(x, z, 45) && Math.hypot(x - ISLES.x, z - ISLES.z) < OCEAN_R - 30) { Object.assign(W, { t: 0, x, z, h: R() * TAU, blow1: false, blow2: false }); break; }
        }
        W.next = W.t >= 0 ? rr(70, 130) : rr(6, 15); // si no hubo sitio, reintenta pronto
      }
      whale.hide(0); whale.flush(); return;
    }
    W.t += dt; const t = W.t;
    // 0-3 s sube, 3-9 s en la superficie (dos chorros), 9-15 s se sumerge con la cola en alto
    const rise = smooth(0, 3, t), dive = smooth(9, 15, t);
    const cy = lerp(-2.7, -0.7, rise) - dive * 4.2 + Math.sin(t * 0.9) * 0.08, pitch = lerp(0.12, -0.04, rise) + dive * 0.75;
    W.x += Math.sin(W.h) * 1.6 * dt; W.z += Math.cos(W.h) * 1.6 * dt;
    setRoot(W.x, cy, W.z, W.h, pitch, 0, 1);
    if (t > 15.5 || dist2(W.x, W.z, cam.x, cam.z) > 260) { W.t = -1; whale.hide(0); whale.flush(); return; }
    whale.put(0, 0, ROOT);
    whale.put(0, 1, ROOT, 0, 0, -3.6, 0.35 * dive + 0.06 * Math.sin(t * 1.3), 0, 0);
    for (const [k, at] of [[1, 3.2], [2, 6.5]] as const) { // chorro por el espiráculo (y = cresta de la espalda)
      if (t > at && !(k === 1 ? W.blow1 : W.blow2)) {
        if (k === 1) W.blow1 = true; else W.blow2 = true;
        wv.set(0, 1.1, 2.4).applyMatrix4(ROOT);
        spout.emit(wv.x, Math.max(0.2, wv.y), wv.z, 40, 7.5, 0.7, 1.5); water.ripple(wv.x, wv.z, 0.8);
      }
    }
    if (t > 9.2 && t < 9.4) splash.emit(W.x, 0.2, W.z, 2, 3, 2, 1);
    whale.flush();
  }

  // ---- Tortugas marinas que nadan en círculos junto a su isla ----
  const SH = 0x7a6a3a, SK = 0x8a9a5a;
  const tBody = merge([ell(SH, 0, 0, 0, 0.45, 0.2, 0.55), ell(0x5d5130, 0, 0.1, 0, 0.35, 0.14, 0.45), ell(SK, 0, 0.02, 0.5, 0.08, 0.07, 0.12), ell(SK, 0, 0.04, 0.68, 0.1, 0.09, 0.12), ell(0x111111, 0.06, 0.07, 0.72, 0.012, 0.012, 0.012)]);
  const tFlip = merge([ell(SK, 0.32, -0.02, 0.2, 0.34, 0.035, 0.12, 0, -0.5, 0), ell(SK, 0.2, -0.02, -0.4, 0.18, 0.03, 0.1, 0, 0.3, 0)]);
  const turtles = new Rig(scene, 2, [tBody, tFlip, tFlip]);
  const tAt: { cx: number; cz: number; r: number; ph: number }[] = [];
  for (const [id, angs] of [["turtle", [-1.0, 2.2, -2.2, 1.0]], ["coral", [0.9, -0.9, 2.4]]] as const) {
    const l = LANDS.find(q => q.id === id)!;
    for (const a of angs) { const p = coastPoint(l, a, 16); if (seaDist(p.x, p.z) > 10) { tAt.push({ cx: p.x, cz: p.z, r: 6, ph: R() * TAU }); break; } }
  }
  function updateTurtles(t: number, cam: THREE.Vector3) {
    for (let i = 0; i < turtles.n; i++) {
      const c = tAt[i]; if (!c || dist2(c.cx, c.cz, cam.x, cam.z) > 150) { turtles.hide(i); continue; }
      const a = c.ph + t * 0.16 * (i ? -1 : 1), s = i ? -1 : 1;
      const x = c.cx + Math.cos(a) * c.r, z = c.cz + Math.sin(a) * c.r;
      setRoot(x, 0.0 + Math.sin(t * 0.9 + c.ph) * 0.03, z, Math.atan2(-Math.sin(a) * s, Math.cos(a) * s), Math.sin(t * 0.7 + c.ph) * 0.04, 0.05 * s, 1);
      const fl = Math.sin(t * 1.6 + c.ph) * 0.45;
      turtles.put(i, 0, ROOT); turtles.put(i, 1, ROOT, 0.05, 0, 0, 0, 0, fl, 1, 1, 1); turtles.put(i, 2, ROOT, -0.05, 0, 0, 0, 0, -fl, -1, 1, 1);
    }
    turtles.flush();
  }

  // ---- Bancos de peces: sombras oscuras que se ven en aguas someras, con destellos plateados ----
  const fishGeo = (() => {
    const g = new THREE.BufferGeometry();
    const P: [number, number][] = [[0, 0.5], [0.15, 0.2], [0.17, -0.1], [0.07, -0.3], [0.2, -0.55], [0, -0.42], [-0.2, -0.55], [-0.07, -0.3], [-0.17, -0.1], [-0.15, 0.2]];
    const v: number[] = [];
    for (let i = 0; i < P.length; i++) { const a = P[i]!, b = P[(i + 1) % P.length]!; v.push(0, 0, 0, a[0], 0, a[1], b[0], 0, b[1]); }
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); return g;
  })();
  const NS = 7, NF = 11;
  const shadow = new THREE.InstancedMesh(fishGeo, new THREE.MeshBasicMaterial({ color: 0x08303d, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide }), NS * NF);
  const glintGeo = new THREE.PlaneGeometry(0.16, 0.16).rotateX(-Math.PI / 2);
  const glint = new THREE.InstancedMesh(glintGeo, new THREE.MeshBasicMaterial({ color: 0xdffcff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), NS * NF);
  for (const m of [shadow, glint]) { m.frustumCulled = false; m.visible = false; scene.add(m); }
  const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  interface Shoal { x: number; z: number; h: number; sp: number; live: boolean; wait: number; ph: number; hop: number; ox: number[]; oz: number[]; fp: number[] }
  const shoals: Shoal[] = Array.from({ length: NS }, () => ({ x: 0, z: 0, h: R() * TAU, sp: rr(0.8, 1.5), live: false, wait: rr(0, 3), ph: R() * TAU, hop: rr(2, 8), ox: Array.from({ length: NF }, () => rr(-2.2, 2.2)), oz: Array.from({ length: NF }, () => rr(-2.4, 2.4)), fp: Array.from({ length: NF }, () => R() * TAU) }));
  const shallow = (x: number, z: number) => { const d = seaDist(x, z); return d > 5 && d < 24 && !onDeck(x, z) && !inPortCity(x, z); };
  const fm = new THREE.Matrix4();
  function updateShoals(dt: number, t: number, focus: THREE.Vector3, cam: THREE.Vector3) {
    let any = false;
    shoals.forEach((s, si) => {
      if (!s.live || dist2(s.x, s.z, focus.x, focus.z) > 110) {
        s.live = false; if ((s.wait -= dt) > 0) { for (let k = 0; k < NF; k++) { shadow.setMatrixAt(si * NF + k, zeroM); glint.setMatrixAt(si * NF + k, zeroM); } return; }
        s.wait = rr(0.5, 2);
        for (let tries = 0; tries < 20; tries++) { const a = R() * TAU, d = rr(14, 85), x = focus.x + Math.cos(a) * d, z = focus.z + Math.sin(a) * d; if (shallow(x, z)) { s.x = x; s.z = z; s.live = true; break; } }
        if (!s.live) { for (let k = 0; k < NF; k++) { shadow.setMatrixAt(si * NF + k, zeroM); glint.setMatrixAt(si * NF + k, zeroM); } return; }
      }
      // rumbo: sigue recto, gira suave y se aparta de la costa y de aguas hondas
      s.h += Math.sin(t * 0.3 + s.ph) * dt * 0.5;
      const nx = s.x + Math.sin(s.h) * s.sp * dt, nz = s.z + Math.cos(s.h) * s.sp * dt;
      if (shallow(nx, nz)) { s.x = nx; s.z = nz; } else s.h += Math.PI * 0.6 + rr(-0.4, 0.4);
      if ((s.hop -= dt) <= 0) { s.hop = rr(3, 9); water.ripple(s.x + rr(-1.5, 1.5), s.z + rr(-1.5, 1.5), 0.25); }
      const far = dist2(s.x, s.z, cam.x, cam.z) > 95;
      for (let k = 0; k < NF; k++) {
        const j = si * NF + k, fx = s.x + Math.cos(s.h) * s.ox[k]! + Math.sin(s.h) * s.oz[k]! + Math.sin(t * 0.9 + s.fp[k]!) * 0.3, fz = s.z - Math.sin(s.h) * s.ox[k]! + Math.cos(s.h) * s.oz[k]! + Math.cos(t * 0.8 + s.fp[k]!) * 0.3;
        if (far || onDeck(fx, fz) || seaDist(fx, fz) < 2) { shadow.setMatrixAt(j, zeroM); glint.setMatrixAt(j, zeroM); continue; }
        const hd = s.h + Math.sin(t * 2 + s.fp[k]!) * 0.15, sc = 0.55 + (k % 3) * 0.12;
        fm.compose(_V.set(fx, 0.1, fz), _Q.setFromEuler(_E.set(0, hd, 0)), _S.set(sc * 0.9, 1, sc)); shadow.setMatrixAt(j, fm); any = true;
        const g = Math.pow(Math.max(0, Math.sin(t * 2.3 + s.fp[k]! * 3)), 24); // destello plateado cuando el pez se gira
        fm.compose(_V.set(fx, 0.105, fz), _Q.identity(), _S.set(g, 1, g)); glint.setMatrixAt(j, fm);
      }
    });
    shadow.visible = glint.visible = any; if (any) { shadow.instanceMatrix.needsUpdate = true; glint.instanceMatrix.needsUpdate = true; }
  }

  return {
    update(dt: number, t: number, focus: THREE.Vector3, cam: THREE.Vector3, night: number) {
      updateDolphins(dt, t, cam, night); updateWhale(dt, cam); updateTurtles(t, cam); updateShoals(dt, t, focus, cam);
      splash.update(dt); spout.update(dt);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Mariposas y gatos
// ---------------------------------------------------------------------------------------------------------------------
function createSmall(scene: THREE.Group) {
  // ---- Mariposas: dos alas que baten, teñidas por instancia ----
  const NB = 28, bw = butterflyWing(), bf = new Rig(scene, NB, [bw, bw]);
  const BC = [0xff8a1f, 0xffd23a, 0x3ea0ff, 0xff5fa8, 0xf4f4f4, 0x9b5de5, 0xffa63a];
  interface Bf { cx: number; cz: number; r1: number; r2: number; w1: number; w2: number; ph: number; hy: number; set: boolean }
  const bfs: Bf[] = Array.from({ length: NB }, (_, i) => { bf.tint(0, i, BC[i % BC.length]!); bf.tint(1, i, BC[i % BC.length]!); return { cx: 0, cz: 0, r1: rr(1.5, 4), r2: rr(1.5, 4), w1: rr(0.3, 0.7), w2: rr(0.3, 0.8), ph: R() * TAU, hy: rr(0.7, 1.9), set: false }; });
  const bfM = new THREE.Matrix4();
  // ---- Gatos: tronco con cabeza, orejas y cola, y dos pares de patas que se mecen ----
  const CAT = 0xf0ede6;
  const cTorso = merge([ell(CAT, 0, 0.17, 0, 0.075, 0.075, 0.17), ell(CAT, 0, 0.25, 0.2, 0.065, 0.06, 0.06), spike(CAT, 0.04, 0.29, 0.2, 0.05, 0.024), spike(CAT, -0.04, 0.29, 0.2, 0.05, 0.024), cyl(CAT, 0, 0.3, -0.27, 0.012, 0.3, -0.9), ell(0x222222, 0.03, 0.265, 0.255, 0.008, 0.008, 0.008), ell(0x222222, -0.03, 0.265, 0.255, 0.008, 0.008, 0.008)]);
  const cLegs = merge([cyl(CAT, 0.045, -0.07, 0, 0.016, 0.14), cyl(CAT, -0.045, -0.07, 0, 0.016, 0.14), ell(CAT, 0.045, -0.14, 0.012, 0.022, 0.014, 0.03), ell(CAT, -0.045, -0.14, 0.012, 0.022, 0.014, 0.03)]);
  const cats = new Rig(scene, 3, [cTorso, cLegs, cLegs]);
  const CATC = [0xe08a3c, 0x8f949c, 0x35363a];
  interface Cat { x: number; z: number; hx: number; hz: number; h: number; mode: "sit" | "walk" | "run"; t: number; tx: number; tz: number; ph: number; ok: boolean }
  const free = (x: number, z: number) => { const [rx, rz] = resolveCollisions(x, z, 0.25); return Math.hypot(rx - x, rz - z) < 0.03; };
  const catSpots: [number, number][] = [[PX + 3.5, -20], [PORT_PLAZA.x + 7, -3.5], [PX + 14.5, -15.5]];
  const catList: Cat[] = catSpots.map(([x, z], i) => {
    let hx = x, hz = z, ok = false;
    for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1.5], [0, -1.5], [2, 2], [-2, 2], [2, -2], [-2, -2], [3, 0], [-3, 0]] as const) if (free(x + ox, z + oz)) { hx = x + ox; hz = z + oz; ok = true; break; }
    cats.tint(0, i, CATC[i]!); cats.tint(1, i, CATC[i]!); cats.tint(2, i, CATC[i]!);
    return { x: hx, z: hz, hx, hz, h: R() * TAU, mode: "sit", t: rr(1, 8), tx: hx, tz: hz, ph: R() * TAU, ok };
  });

  function update(dt: number, t: number, focus: THREE.Vector3, cam: THREE.Vector3, night: number) {
    // mariposas: de día, alrededor de palmeras cercanas al jugador
    const day = night < 0.5;
    bfs.forEach((b, i) => {
      if (!day) { bf.hide(i); return; }
      if (!b.set || dist2(b.cx, b.cz, focus.x, focus.z) > 90) {
        const p = palmNear(focus.x, focus.z, 4, 70);
        if (p) { b.cx = p.x + rr(-3, 3); b.cz = p.z + rr(-3, 3); b.set = true; } else if (b.set) b.set = false;
      }
      if (!b.set || dist2(b.cx, b.cz, cam.x, cam.z) > 55) { bf.hide(i); return; }
      const a1 = t * b.w1 + b.ph, a2 = t * b.w2 + b.ph * 1.7;
      const x = b.cx + Math.cos(a1) * b.r1, z = b.cz + Math.sin(a2) * b.r2, y = b.hy + Math.sin(t * 0.9 + b.ph) * 0.45 + Math.sin(t * 6 + b.ph) * 0.06;
      const vx = -Math.sin(a1) * b.r1 * b.w1, vz = Math.cos(a2) * b.r2 * b.w2, fl = Math.sin(t * 52 + b.ph * 9) * 0.9 + 0.5; // ~8 aleteos por segundo
      setRoot(x, y, z, Math.atan2(vx, vz), 0, Math.sin(t * 1.3 + b.ph) * 0.2, 0.16 + (i % 4) * 0.015);
      bfM.copy(ROOT);
      bf.put(i, 0, bfM, 0.012, 0, 0, 0, 0, fl, 1, 1, 1); bf.put(i, 1, bfM, -0.012, 0, 0, 0, 0, -fl, -1, 1, 1);
    });
    bf.flush();
    // gatos
    catList.forEach((c, i) => {
      if (!c.ok) { cats.hide(i); return; }
      const dp = dist2(c.x, c.z, focus.x, focus.z);
      let moving = false;
      if (dp < 2.4 && c.mode !== "run") { // se asusta: trota lejos del jugador
        for (let tries = 0; tries < 6; tries++) {
          const a = Math.atan2(c.x - focus.x, c.z - focus.z) + rr(-1.1, 1.1), d = rr(3, 5), tx = c.x + Math.sin(a) * d, tz = c.z + Math.cos(a) * d;
          if (dist2(tx, tz, c.hx, c.hz) < 8 && free(tx, tz)) { c.tx = tx; c.tz = tz; c.mode = "run"; break; }
        }
      }
      if (c.mode === "sit") {
        if ((c.t -= dt) <= 0) {
          for (let tries = 0; tries < 6; tries++) { const a = R() * TAU, d = rr(1, 3.5), tx = c.hx + Math.cos(a) * d, tz = c.hz + Math.sin(a) * d; if (free(tx, tz)) { c.tx = tx; c.tz = tz; c.mode = "walk"; break; } }
          c.t = rr(6, 16);
        }
      } else {
        const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz), v = c.mode === "run" ? 2.6 : 0.7;
        if (d < 0.2) { c.mode = "sit"; c.t = rr(6, 16); } else {
          c.h += wrapPi(Math.atan2(dx, dz) - c.h) * Math.min(1, dt * 8); c.x += (dx / d) * v * dt; c.z += (dz / d) * v * dt;
          const [rx, rz] = resolveCollisions(c.x, c.z, 0.2); if (Math.hypot(rx - c.x, rz - c.z) > 0.2) { c.mode = "sit"; c.t = 3; } c.x = rx; c.z = rz; moving = true;
        }
      }
      if (dist2(c.x, c.z, cam.x, cam.z) > 70) { cats.hide(i); return; }
      const sitting = c.mode === "sit", run = c.mode === "run", sw = moving ? Math.sin(t * (run ? 16 : 7) + c.ph) * (run ? 0.7 : 0.45) : 0;
      setRoot(c.x, 0.04, c.z, c.h, 0, 0, 1);
      const th = sitting ? -0.85 : 0, bob = moving ? Math.abs(Math.sin(t * (run ? 16 : 7) + c.ph)) * 0.015 : 0;
      { const c = Math.cos(th), sn = Math.sin(th), py = 0.12, pz = -0.15; cats.put(i, 0, ROOT, 0, py - (py * c - pz * sn) + bob, pz - (py * sn + pz * c), th, 0, 0, 1, 1, 1); } // el torso se incorpora girando sobre las ancas
      cats.put(i, 1, ROOT, 0, sitting ? 0.15 : 0.13, sitting ? 0.07 : 0.12, sw, 0, 0, 1, 1, 1);
      if (!sitting) cats.put(i, 2, ROOT, 0, 0.13, -0.12, -sw, 0, 0, 1, 1, 1); else cats.put(i, 2, ROOT, 0, -1, -0.12, 0, 0, 0, 0.001, 0.001, 0.001);
    });
    cats.flush();
  }
  return { update };
}

// ---------------------------------------------------------------------------------------------------------------------
// Gente (Character, como life.ts): grafo de paseo validado con las colisiones
// ---------------------------------------------------------------------------------------------------------------------
const NODES: [number, number][] = [];
interface Edge { to: number; hw: number }
const ADJ: Edge[][] = [];
const CAND: { a: number; b: number; hw: number }[] = [];
const node = (x: number, z: number) => { NODES.push([x, z]); ADJ.push([]); return NODES.length - 1; };
const clink = (a: number, b: number, hw: number) => { CAND.push({ a, b, hw }); };
const chain = (from: number, pts: [number, number][], hw: number) => { let p = from; for (const [x, z] of pts) { const n = node(x, z); clink(p, n, hw); p = n; } return p; };
/** ¿Se puede andar de (ax, az) a (bx, bz) con un cuerpo de 0,4 m, sobre el eje y a `off` m de él a cada lado? */
function segFree(ax: number, az: number, bx: number, bz: number, off: number): boolean {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L)), px = -(bz - az) / L, pz = (bx - ax) / L;
  for (const o of off ? [-off, 0, off] : [0]) for (let k = 0; k <= n; k++) {
    const x = ax + ((bx - ax) * k) / n + px * o, z = az + ((bz - az) * k) / n + pz * o, [rx, rz] = resolveCollisions(x, z, 0.4);
    if (Math.hypot(rx - x, rz - z) > 0.04) return false;
  }
  return true;
}
let COMP: number[] = [];
function buildGraph() {
  if (NODES.length) return;
  const PZ = PORT_PLAZA, RR = PZ.r - 1.5; // anillo de la plaza (alrededor del ancla, con los puestos y la fuente por fuera/dentro: lo que choque se descarta)
  // 1) Paseo de las Palmeras y calle Mayor (z = 0) del oeste hasta el anillo; anillo; y de allí al malecón y al muelle mayor
  const ring: number[] = []; for (let k = 0; k < 16; k++) ring.push(node(PZ.x + Math.cos((k * TAU) / 16) * RR, PZ.z + Math.sin((k * TAU) / 16) * RR));
  for (let k = 0; k < 16; k++) clink(ring[k]!, ring[(k + 1) % 16]!, 0.5);
  const west = node(PX - 140, 0), pts: [number, number][] = []; for (let x = PX - 128; x < PZ.x - RR - 1; x += 12) pts.push([x, 0]);
  const last = chain(west, pts, 2.0); clink(last, ring[8]!, 1.0);
  const east = chain(ring[0]!, [[PX - 13, 0], [PX + 2.5, 0]], 2.0); // malecón
  const mal = east;
  let n = mal; for (let z = 8; z <= 48; z += 8) n = chain(n, [[PX + 2.5, z]], 1.5);
  n = mal; for (let z = -8; z >= -48; z -= 8) n = chain(n, [[PX + 2.5, z]], 1.5);
  const pier: [number, number][] = []; for (let x = PX + 12; x <= PX + 66; x += 9) pier.push([x, 0]);
  chain(mal, pier, 1.4);
  // 2) calles de las Redes (z = ±22): comunidades aparte, aunque se unan si algún cruce queda libre
  for (const s of [-1, 1]) { const q: [number, number][] = []; for (let x = PX - 64; x <= PX - 14; x += 10) q.push([x, s * 22]); chain(node(PX - 74, s * 22), q, 1.5); }
  // validación: un tramo con algo que choque (muro, puesto, fuente, ancla...) se descarta; el ancho útil se reduce hasta que quepa
  for (const c of CAND) {
    const [ax, az] = NODES[c.a]!, [bx, bz] = NODES[c.b]!;
    if (!segFree(ax, az, bx, bz, 0)) continue;
    let hw = 0; for (const k of [1, 0.6, 0.3]) if (segFree(ax, az, bx, bz, c.hw * k * 0.7)) { hw = c.hw * k * 0.7; break; }
    ADJ[c.a]!.push({ to: c.b, hw }); ADJ[c.b]!.push({ to: c.a, hw });
  }
  // componentes conexos (para que cada vecino escoja destino entre los que alcanza)
  COMP = NODES.map(() => -1); let id = 0;
  for (let s = 0; s < NODES.length; s++) { if (COMP[s]! >= 0) continue; const q = [s]; COMP[s] = id; while (q.length) { const a = q.pop()!; for (const e of ADJ[a]!) if (COMP[e.to]! < 0) { COMP[e.to] = id; q.push(e.to); } } id++; }
}
function route(from: number, to: number): number[] {
  const prev = new Map<number, number>([[from, -1]]), q = [from];
  while (q.length) { const n = q.shift()!; if (n === to) break; for (const e of ADJ[n]!) if (!prev.has(e.to)) { prev.set(e.to, n); q.push(e.to); } }
  const path: number[] = [];
  for (let n = to; n !== -1 && n !== from; n = prev.get(n) ?? -1) { path.unshift(n); if (!prev.has(n)) return []; }
  return path;
}

type Role = "walker" | "fisher" | "vendor" | "kid" | "guard";
interface Npc {
  role: Role; x: number; z: number; heading: number; speed: number; at: number; comp: number; path: number[]; lane: number; wait: number; body: Character;
  hidden: boolean; idx: number; tx: number; tz: number;
}

function createHumans(scene: THREE.Scene) {
  buildGraph();
  const npcs: Npc[] = [];
  const TINTS = [0xffffff, 0xffe9c4, 0xd9f0ff, 0xe6ffd9, 0xffd9d9, 0xfff2b8, 0xcfe8e0, 0xffe0a8, 0xf0d8f0, 0xbfe8ff];
  const islander = (): Look => {
    const roll = R(), tint = pickOf(TINTS);
    if (roll < 0.28) return { kind: "Rogue", show: R() < 0.3 ? ["Rogue_Cape"] : [], tint };
    if (roll < 0.5) return { kind: "Rogue_Hooded", show: [], tint };
    if (roll < 0.82) return { kind: "Barbarian", show: R() < 0.5 ? ["Barbarian_Hat"] : R() < 0.25 ? ["Mug"] : [], tint };
    if (roll < 0.94) return { kind: "Mage", show: R() < 0.6 ? ["Mage_Hat"] : [], tint };
    return { kind: "Knight", show: ["Knight_Cape"], tint };
  };
  const mk = (role: Role, x: number, z: number, heading: number, look: Look, scale = 0.94 + R() * 0.12): Npc => {
    const body = new Character(look, { shadow: false, scale, gait: (["A", "B", "C"] as const)[Math.floor(Math.random() * 3)] });
    body.group.visible = false; scene.add(body.group);
    const n: Npc = { role, x, z, heading, speed: 1.1 + R() * 0.6, at: 0, comp: -1, path: [], lane: R() * 2 - 1, wait: R() * 4, body, hidden: false, idx: npcs.length, tx: x, tz: z };
    npcs.push(n); return n;
  };
  const freeAt = (x: number, z: number, rad = 0.35) => { const [rx, rz] = resolveCollisions(x, z, rad); return Math.hypot(rx - x, rz - z) < 0.03; };
  /** Primer punto libre de la lista de candidatos (si ninguno, null). */
  const firstFree = (c: [number, number][]) => c.find(([x, z]) => freeAt(x, z)) ?? null;

  // Vecinos que pasean: 6 por la calle Mayor/malecón/muelle/anillo, el resto por las calles de las Redes
  const bigComp = (() => { const cnt = new Map<number, number>(); for (const c of COMP) cnt.set(c, (cnt.get(c) ?? 0) + 1); return [...cnt.entries()].sort((a, b) => b[1] - a[1]).filter(e => e[1] >= 3).map(e => e[0]); })();
  const WALKERS = 9;
  for (let i = 0; i < WALKERS && bigComp.length; i++) {
    const comp = i < 6 ? bigComp[0]! : bigComp[1 + ((i - 6) % Math.max(1, bigComp.length - 1))] ?? bigComp[0]!;
    const nodes = NODES.map((_, k) => k).filter(k => COMP[k] === comp);
    const at = pickOf(nodes), [x, z] = NODES[at]!, n = mk("walker", x, z, R() * TAU, islander());
    n.at = at; n.comp = comp;
  }
  // Pescadores sentados al borde de los muelles con caña
  const FISHERS: [number, number, number][] = [[PX + 50, -11.4, Math.PI], [PX + 43, 11.4, 0], [PX + 58, -1.25, Math.PI]];
  for (const [x, z, h] of FISHERS) {
    const spot = firstFree([[x, z], [x, z * 0.96], [x + 1.5, z], [x - 1.5, z]]); if (!spot) continue;
    const n = mk("fisher", spot[0], spot[1], h, { kind: pickOf<Kind>(["Rogue_Hooded", "Barbarian"]), show: ["Barbarian_Hat"].filter(() => R() < 0.5), tint: pickOf(TINTS) });
    n.body.setTool("fish"); n.body.setPose("floor"); void n;
  }
  // Vendedor de fruta pregonando tras el puesto de en medio del mercado de la plaza
  let vendor: Npc | null = null;
  const stall = PORT_MARKET[1]!, out = { x: stall.x - PORT_PLAZA.x, z: stall.z - PORT_PLAZA.z }, ol = Math.hypot(out.x, out.z) || 1;
  const vp = firstFree([1.6, 2.0, -1.8, -2.4, 2.6].map(k => [stall.x + (out.x / ol) * k, stall.z + (out.z / ol) * k] as [number, number]));
  if (vp) vendor = mk("vendor", vp[0], vp[1], stall.ry, { kind: "Barbarian", show: ["Barbarian_Hat"], tint: 0xfff2b8 });
  const bubble = createBubble({ scale: 0.9 }); scene.add(bubble.sprite);
  const CRIES = ["¡Fruta fresca del trópico!", "¡Mangos y piñas, recién cogidos!", "¡Cocos dulces para el calor!", "¡Especias de las islas lejanas!", "¡Plátanos, a buen precio!"];
  let cryAt = 4, cryI = 0;
  // Niños que corren por la playa del sur
  const beach: [number, number][] = [];
  for (let a = 0.28; a < 0.52; a += 0.03) { const p = coastPoint(MAINLAND, a, -9); beach.push([p.x, p.z]); }
  const kidSpots = beach.filter(([x, z]) => freeAt(x, z, 0.5) && !inPortCity(x, z) && coastDist(MAINLAND, x, z) < -3);
  const kids: Npc[] = [];
  for (let i = 0; i < 3 && kidSpots.length; i++) { const [x, z] = kidSpots[i % kidSpots.length]!; const k = mk("kid", x, z, R() * TAU, islander(), 0.7 + R() * 0.06); k.speed = 3 + R() * 0.8; k.wait = R() * 2; kids.push(k); }
  // Guardias: a ambos lados de la puerta mayor (oeste) y en las puertas norte y sur de la muralla
  const guardLook: Look = { kind: "Knight", show: ["Knight_Helmet", "Knight_Cape", "1H_Sword", "Rectangle_Shield"] };
  const gx = PORT_WALL.x + 3;
  const gm: [number, number][] = [];
  for (const s of [-1, 1]) { const p = firstFree([PORT_WALL.mainGate + 0.8, PORT_WALL.mainGate - 0.8, PORT_WALL.mainGate + 1.8, 3.4].map(zz => [gx, s * zz] as [number, number])); if (p) gm.push(p); }
  for (const [x, z] of gm) mk("guard", x, z, -Math.PI / 2, guardLook);
  const gn = firstFree([[PORT_WALL.northGateX + 4.4, -PORT_WALL.z + 2.2], [PORT_WALL.northGateX + 4.4, -PORT_WALL.z + 3.2], [PORT_WALL.northGateX - 4.4, -PORT_WALL.z + 2.2]]);
  if (gn) mk("guard", gn[0], gn[1], Math.PI, guardLook);
  const gs = firstFree([[PORT_WALL.southGateX + 4.4, PORT_WALL.z - 2.2], [PORT_WALL.southGateX + 4.4, PORT_WALL.z - 3.2], [PORT_WALL.southGateX - 4.4, PORT_WALL.z - 2.2]]);
  if (gs) mk("guard", gs[0], gs[1], 0, guardLook);

  const RANGE = 60;
  let nightS = 0;
  function update(dt: number, t: number, focus: THREE.Vector3, night: number) {
    nightS += (night - nightS) * Math.min(1, dt * 0.5);
    const walkersWanted = Math.round(WALKERS * (1 - 0.7 * nightS)), kidsOn = nightS < 0.55, vendorOn = nightS < 0.7;
    let walkerIdx = 0;
    for (const n of npcs) {
      let moving = false, active = true;
      if (n.role === "walker") active = walkerIdx++ < walkersWanted;
      else if (n.role === "kid") active = kidsOn; else if (n.role === "vendor") active = vendorOn;
      const dp = Math.max(Math.abs(n.x - focus.x), Math.abs(n.z - focus.z));
      if (!active) { // de noche se retiran cuando nadie los ve (y vuelven a salir lejos del jugador)
        if (dp > 22 && !n.hidden) n.hidden = true;
        if (n.hidden) { n.body.group.visible = false; continue; }
      } else if (n.hidden) {
        n.hidden = false;
        if (n.role === "walker") { const cand = NODES.map((_, k) => k).filter(k => COMP[k] === n.comp && dist2(NODES[k]![0], NODES[k]![1], focus.x, focus.z) > 35); if (cand.length) { n.at = pickOf(cand); n.x = NODES[n.at]![0]; n.z = NODES[n.at]![1]; n.path = []; } }
      }
      if (n.role === "walker") {
        if (n.wait > 0) n.wait -= dt;
        else {
          if (!n.path.length) { const cand = NODES.map((_, k) => k).filter(k => COMP[k] === n.comp && k !== n.at); n.path = cand.length ? route(n.at, pickOf(cand)) : []; if (!n.path.length) n.wait = 3; }
          if (n.path.length) {
            const next = n.path[0]!, [ax, az] = NODES[n.at]!, [bx, bz] = NODES[next]!, e = ADJ[n.at]!.find(q => q.to === next);
            const dl = Math.hypot(bx - ax, bz - az) || 1, px = -(bz - az) / dl, pz = (bx - ax) / dl, lane = n.lane * (e?.hw ?? 0);
            const tx = bx + px * lane, tz = bz + pz * lane, dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
            if (d < 1.1) { n.at = next; n.path.shift(); if (!n.path.length) n.wait = 2 + R() * 9; }
            else {
              const want = Math.atan2(dx, dz); n.heading += wrapPi(want - n.heading) * Math.min(1, dt * 5);
              n.x += Math.sin(n.heading) * n.speed * dt; n.z += Math.cos(n.heading) * n.speed * dt;
              [n.x, n.z] = resolveCollisions(n.x, n.z, 0.35); moving = true;
            }
          }
        }
      } else if (n.role === "kid") { // juegan a perseguirse en un trozo de playa
        const dx = n.tx - n.x, dz = n.tz - n.z, d = Math.hypot(dx, dz);
        if (n.wait > 0) n.wait -= dt;
        else if (d < 0.6) {
          n.wait = 0.5 + R() * 2.5; if (R() < 0.4) n.body.emote("Cheer");
          const c = pickOf(kidSpots), tx = c[0] + rr(-3, 3), tz = c[1] + rr(-3, 3);
          if (coastDist(MAINLAND, tx, tz) < -2.5 && freeAt(tx, tz, 0.5)) { n.tx = tx; n.tz = tz; }
        } else {
          n.heading += wrapPi(Math.atan2(dx, dz) - n.heading) * Math.min(1, dt * 8);
          n.x += Math.sin(n.heading) * n.speed * dt; n.z += Math.cos(n.heading) * n.speed * dt;
          [n.x, n.z] = resolveCollisions(n.x, n.z, 0.35); moving = true;
          if (coastDist(MAINLAND, n.x, n.z) > -1.5) { n.tx = n.x - 3; n.tz = n.z - 3; }
        }
      }
      const near = dp < RANGE;
      n.body.group.visible = near;
      if (!near) continue;
      const g = n.body.group; g.position.set(n.x, n.role === "fisher" ? 0.04 : 0, n.z); g.rotation.y = n.heading;
      n.body.update(dt, moving ? n.speed : 0);
    }
    if (vendor) {
      bubble.sprite.position.set(vendor.x, 2.35, vendor.z);
      const close = dist2(vendor.x, vendor.z, focus.x, focus.z) < 26 && vendorOn && !vendor.hidden;
      bubble.update(dt, close);
      if (close && t > cryAt) { cryAt = t + 8 + R() * 10; bubble.show(CRIES[cryI++ % CRIES.length]!, 3.4); vendor.body.emote("Cheer"); }
    }
  }
  function hideAll() { for (const n of npcs) n.body.group.visible = false; bubble.hide(); }
  return { update, hideAll, count: npcs.length, stats: () => npcs.reduce<Record<string, number>>((a, n) => { a[n.role] = (a[n.role] ?? 0) + 1; return a; }, {}) };
}

// ---------------------------------------------------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------------------------------------------------
export function createIsleLife(scene: THREE.Scene, water: { ripple(x: number, z: number, amp?: number): void }): {
  update(dt: number, t: number, focus: THREE.Vector3, camPos: THREE.Vector3, night: number): void;
  /** Número de Character creados y por rol (para diagnóstico). */
  stats(): Record<string, number>;
} {
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  const birds = createBirds(root), crabs = createCrabs(root), sea = createSea(root, water), small = createSmall(root);
  let humans: ReturnType<typeof createHumans> | null = null; // se crean al pisar la región por primera vez (cargan modelos)
  return {
    update(dt, t, focus, camPos, night) {
      const on = focus.x > ISLES_REGION_X || camPos.x > ISLES_REGION_X;
      root.visible = on;
      if (!on) { humans?.hideAll(); return; }
      dt = Math.min(dt, 0.1);
      if (!humans) humans = createHumans(scene);
      birds.update(dt, t, focus, camPos, night); crabs.update(dt, t, focus, camPos, night); sea.update(dt, t, focus, camPos, night); small.update(dt, t, focus, camPos, night);
      humans.update(dt, t, focus, night);
    },
    stats: () => humans?.stats() ?? {},
  };
}
void landAt;
