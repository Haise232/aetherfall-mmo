// Tierras del este y Forjahonda, la capital minera bajo tierra.
// Datos deterministas compartidos (cliente: dibujo; servidor: colisiones, zona segura y techo de vuelo).
// Sin dependencias: world.ts importa de aquí.
//
// Geometría (el suelo de todo el juego es plano, y = 0; "bajo tierra" = una región aparte, cerrada por la roca):
// - En la superficie, el camino de la Puerta Este cruza las Cumbres de Hierro y tuerce al noreste hasta la Bocamina,
//   una boca de piedra en un risco con una escalera que baja a la oscuridad (no está alineada con la puerta).
// - Al entrar en la escalera se baja (transición con fundido, ver travel.ts) a la región subterránea, lejos al oeste
//   (x < DEEP_REGION_X): una galería recta (`TUNNEL`) que nace al pie de la escalera y desemboca en la gran caverna.
// - La caverna es circular, con paredes casi verticales que se cierran en bóveda (`domeH`). No hay cielo.

export const DEEP_NAME = "Forjahonda";
/** Nuevo límite este del mundo (el oeste, norte y sur siguen en ±WORLD_HALF). */
export const WORLD_EAST = 540;
/** Tierras altas entre Valdoria y la Bocamina: a partir de esta x. */
export const HIGHLANDS_X = 206;
/** Todo lo que está al oeste de esta x es la región subterránea (Forjahonda). */
export const DEEP_REGION_X = -1500;
/** Gran caverna, en su propia región (bajo tierra). */
export const CAVERN = { x: -2600, z: 0, r: 58, h: 27 } as const;
/** Galería de entrada: del pie de la escalera (x0) a la caverna (x1), ancho 2·hw. */
export const TUNNEL = { x0: CAVERN.x - 96, x1: CAVERN.x - CAVERN.r + 3, hw: 4.5, h: 8.5 } as const;
/** Escalera que sube a la superficie: ocupa de TUNNEL.x0 a x0 + len (maciza: se ve, no se pisa). */
export const DEEP_STAIRS = { x0: TUNNEL.x0, len: 10 } as const;
/**
 * La Bocamina, en las Cumbres: (x, z) es el centro del umbral de la boca, `ry` hacia dónde mira (de dentro afuera).
 * Detrás se alza un risco (círculo de radio r, altura h) que tapa la escalera.
 */
export const BOCAMINA = { x: 452, z: 118, ry: Math.atan2(-0.93, -0.37), r: 15, h: 13, hw: 3.2 } as const;
/** Centro del risco de la Bocamina (detrás de la boca). */
export const BOCAMINA_HILL = { x: BOCAMINA.x - Math.sin(BOCAMINA.ry) * BOCAMINA.r, z: BOCAMINA.z - Math.cos(BOCAMINA.ry) * BOCAMINA.r } as const;
/** Camino de la Puerta Este a la Bocamina (polilínea en la superficie; ancho ROAD_W). */
export const EAST_ROAD: { x: number; z: number }[] = [
  { x: 128, z: 0 }, { x: 250, z: 0 }, { x: 318, z: 30 }, { x: 372, z: 82 },
  { x: BOCAMINA.x + Math.sin(BOCAMINA.ry) * 9, z: BOCAMINA.z + Math.cos(BOCAMINA.ry) * 9 },
];
/** Distancia de (x, z) al camino del este. */
export function eastRoadDist(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < EAST_ROAD.length - 1; i++) {
    const a = EAST_ROAD[i]!, b = EAST_ROAD[i + 1]!, sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz;
    const k = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / l2));
    best = Math.min(best, Math.hypot(x - a.x - sx * k, z - a.z - sz * k));
  }
  return best;
}
/** Donde reaparece quien muere en las tierras del este: la plaza de la entrada, ya dentro de la caverna. */
export const DEEP_SPAWN = { x: CAVERN.x - CAVERN.r + 10, z: 0 } as const;

/** Altura del techo de la caverna a distancia `rho` del centro: paredes casi verticales y bóveda arriba. */
export function domeH(rho: number): number {
  const k = rho / CAVERN.r;
  return k >= 1 ? 0 : CAVERN.h * Math.sqrt(1 - k ** 10);
}

export const inDeepRegion = (x: number) => x < DEEP_REGION_X;
export const inTunnel = (x: number, z: number) => x >= TUNNEL.x0 - 0.5 && x <= TUNNEL.x1 + 1 && Math.abs(z - CAVERN.z) < TUNNEL.hw + 0.5;
export const inCavern = (x: number, z: number) => Math.hypot(x - CAVERN.x, z - CAVERN.z) < CAVERN.r;
/** Ciudad (zona segura): la caverna y la galería. */
export const inDeepCity = (x: number, z: number) => inCavern(x, z) || inTunnel(x, z);
/** 0 en la superficie, 1 bajo tierra: luz, niebla y sonido. */
export const undergroundAt = (x: number, _z: number): number => (x < DEEP_REGION_X ? 1 : 0);

/** Altura de vuelo permitida en (x, z) para quien está a altura y: bajo tierra, por debajo del techo. Arriba no cambia nada. */
export function clampFlyY(x: number, z: number, y: number): number {
  if (x >= DEEP_REGION_X) return y;
  const rc = Math.hypot(x - CAVERN.x, z - CAVERN.z);
  if (rc < CAVERN.r && !inTunnel(x, z)) return Math.min(y, Math.max(2, domeH(rc) - 2.5));
  return Math.min(y, TUNNEL.h - 1.2);
}

// ---- La ciudad ----
export interface DeepHouse { x: number; z: number; w: number; d: number; h: number; ry: number; tower: boolean; color: number }
/** Calles libres (ángulo desde el centro de la caverna, rad): la de la entrada (oeste), la de la mina (este) y la transversal. */
const STREETS = [Math.PI, 0, Math.PI / 2, -Math.PI / 2];
const angGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** Gran Forja en el centro y las balsas de lava. */
export const GREAT_FORGE = { x: CAVERN.x, z: CAVERN.z, r: 6.5, h: 8 } as const;
/** Cuatro balsas de lava en diagonal alrededor de la Gran Forja (chocan). */
export const LAVA_POOLS = [Math.PI / 4, (3 * Math.PI) / 4, -Math.PI / 4, (-3 * Math.PI) / 4].map(a => ({ x: CAVERN.x + Math.cos(a) * 11.5, z: CAVERN.z + Math.sin(a) * 11.5, r: 2.1 }));
/** Pilares de roca que sostienen la bóveda (ocupan el sitio de alguna casa). */
export const CAVE_PILLARS = [
  { x: CAVERN.x + Math.cos(2.3) * 37, z: CAVERN.z + Math.sin(2.3) * 37, r: 3.2 }, { x: CAVERN.x + Math.cos(-0.95) * 37, z: CAVERN.z + Math.sin(-0.95) * 37, r: 3 },
  { x: CAVERN.x + Math.cos(-2.5) * 28, z: CAVERN.z + Math.sin(-2.5) * 28, r: 2.6 },
] as const;
/** Boca de la galería de la mina (pared este) y el par de vagonetas de la calle de la mina. */
export const MINE_GALLERY = { x: CAVERN.x + CAVERN.r - 1.5, z: CAVERN.z, w: 7, h: 6 } as const;
export const MINE_CARTS = [{ x: CAVERN.x + 38, z: CAVERN.z + 2.6 }, { x: CAVERN.x + 27, z: CAVERN.z - 2.6 }] as const;
/** Estatuas de los dos mineros guardianes a la salida del túnel. */
export const DEEP_STATUES = [{ x: TUNNEL.x1 + 4, z: CAVERN.z - 7.5 }, { x: TUNNEL.x1 + 4, z: CAVERN.z + 7.5 }] as const;

export const DEEP_HOUSES: DeepHouse[] = (() => {
  let s = 4711; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out: DeepHouse[] = [];
  const pal = [0x8a7f70, 0x7a7266, 0x958a78, 0x6f675d, 0x9a8f7e];
  const blocked = (x: number, z: number, rad: number) =>
    Math.hypot(x - GREAT_FORGE.x, z - GREAT_FORGE.z) < GREAT_FORGE.r + 6 + rad ||
    LAVA_POOLS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 1.5 + rad) ||
    CAVE_PILLARS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 1.5 + rad);
  for (const [ring, n] of [[19, 10], [28, 14], [37, 18], [46, 22]] as const) { // anillos a 9 m: callejas de ~3 m entre la trasera de uno y la fachada del siguiente
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.01;
      if (STREETS.some(g => angGap(a, g) * ring < (g === Math.PI ? 13 : 8))) continue; // la calle de la entrada es más ancha: plaza de llegada
      const w = 6 + Math.floor(r() * 3), d = 5 + Math.floor(r() * 2), x = CAVERN.x + Math.cos(a) * ring, z = CAVERN.z + Math.sin(a) * ring;
      const rad = (w + d) / 4; // radio aproximado (las casas se alinean en anillos: lo que choca es lo que queda delante y detrás)
      if (blocked(x, z, rad)) { r(); r(); continue; }
      const tall = ring >= 46 ? 0.45 : ring >= 37 ? 0.25 : 0.12, tower = r() < tall;
      const floors = tower ? 3 + Math.floor(r() * 2) : 1 + Math.floor(r() * 2);
      // la fachada mira al centro (+z local hacia dentro)
      out.push({ x, z, w, d, h: floors * 3, ry: Math.atan2(CAVERN.x - x, CAVERN.z - z), tower, color: pal[Math.floor(r() * pal.length)]! });
    }
  }
  return out;
})();
/** Estalagmitas sueltas al pie de las paredes (chocan). */
export const STALAGMITES: { x: number; z: number; r: number; h: number }[] = (() => {
  let s = 977; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out: { x: number; z: number; r: number; h: number }[] = [];
  for (let i = 0; i < 400 && out.length < 34; i++) {
    const a = r() * Math.PI * 2, rho = 51 + r() * 4, x = CAVERN.x + Math.cos(a) * rho, z = CAVERN.z + Math.sin(a) * rho, rad = 0.6 + r() * 0.9;
    if (STREETS.some(g => angGap(a, g) * rho < 9)) continue;
    if (DEEP_HOUSES.some(o => Math.hypot(x - o.x, z - o.z) < Math.max(o.w, o.d) / 2 + rad + 1.2) || out.some(o => Math.hypot(x - o.x, z - o.z) < o.r + rad + 1.5)) continue;
    out.push({ x, z, r: rad, h: 1.6 + r() * 3.4 });
  }
  return out;
})();
/** Farolas de la ciudad (postes que chocan), a ambos lados de las calles. */
export const DEEP_LAMPS: { x: number; z: number }[] = (() => {
  const out: { x: number; z: number }[] = [];
  for (const g of STREETS) for (let rho = 13; rho <= 50; rho += 9.5) for (const sd of [-1, 1]) {
    const x = CAVERN.x + Math.cos(g) * rho - Math.sin(g) * sd * 3.5, z = CAVERN.z + Math.sin(g) * rho + Math.cos(g) * sd * 3.5;
    if (MINE_CARTS.some(c => Math.hypot(c.x - x, c.z - z) < 2.5) || DEEP_STATUES.some(c => Math.hypot(c.x - x, c.z - z) < 3)) continue;
    if (DEEP_HOUSES.some(o => Math.hypot(x - o.x, z - o.z) < Math.max(o.w, o.d) / 2 + 0.8)) continue;
    out.push({ x, z });
  }
  return out;
})();
/** Faroles colgados de las paredes del túnel (no chocan). `side`: -1 pared norte, 1 pared sur. */
export const TUNNEL_SCONCES: { x: number; side: number }[] = [];
for (let x = DEEP_STAIRS.x0 + DEEP_STAIRS.len + 4; x < TUNNEL.x1 - 1; x += 8) for (const side of [-1, 1]) TUNNEL_SCONCES.push({ x, side });

/** Puntos de aparición extra de criaturas en las tierras altas (además de su zona de siempre). */
export const HIGHLAND_MOB_ZONES = {
  skeleton: { x: 268, z: -86, r: 15, count: 6 },
  // (mismo claro que el guerrero: no cambia el bosque ni los índices de TREES)
  skeleton_rogue: { x: 268, z: -86, r: 15, count: 2 }, skeleton_mage: { x: 268, z: -86, r: 15, count: 2 }, skeleton_minion: { x: 268, z: -86, r: 15, count: 3 },
  troll: { x: 300, z: 84, r: 16, count: 4 },
} as const;
