// Aldamar: un continente lejano rodeado de mar, con su archipiélago y Puerto Escama, la ciudad pesquera.
// Región aparte (x > ISLES_REGION_X): se llega por el portal de la torre del mago (travel.ts). El límite no son
// montañas: es el mar abierto (círculo OCEAN_R alrededor de ISLES); las corrientes no dejan pasar de ahí.
// Datos deterministas compartidos (cliente: dibujo; servidor: agua, colisiones, zona segura). Sin dependencias.
//
// Todo a ras de suelo (y = 0). Las tierras son "manchas" con costa irregular: radio base + armónicos (`landR`).
// El mar está a la misma cota que el lago: quien entra nada; en barca se navega (ver MOUNTS y `boat` en el servidor).

export const ISLES_NAME = "Aldamar";
export const PORT_NAME = "Puerto Escama";
export const ISLES_REGION_X = 1500;
/** Centro de la región y radio del mar navegable (más allá, las corrientes te devuelven). */
export const ISLES = { x: 3000, z: 0 } as const;
export const OCEAN_R = 640;
export const inIslesRegion = (x: number) => x > ISLES_REGION_X;

/** Tierra firme: radio base `r` deformado con armónicos `h[i] = [amplitud, fase]` (k = i + 2). */
export interface Land { id: string; name: string; x: number; z: number; r: number; h: [number, number][]; rocky?: boolean }
export const LANDS: Land[] = [
  { id: "main", name: "Tierra de Aldamar", x: 2830, z: 0, r: 225, h: [[0.07, 1.9], [0.05, 0.4], [0.035, 2.8], [0.025, 4.1], [0.012, 0.7]] },
  { id: "gulls", name: "Isla de las Gaviotas", x: 3215, z: -178, r: 46, h: [[0.12, 0.3], [0.08, 2.2], [0.05, 1.1]], rocky: true },
  { id: "lighthouse", name: "Isla del Faro", x: 3335, z: 66, r: 34, h: [[0.1, 1.4], [0.07, 3.0], [0.04, 0.2]] },
  { id: "wreck", name: "Islote del Naufragio", x: 3172, z: 252, r: 30, h: [[0.14, 2.6], [0.06, 0.9]] },
  { id: "turtle", name: "Isla de la Tortuga", x: 2965, z: 345, r: 42, h: [[0.09, 0.2], [0.07, 1.7], [0.05, 3.3]], rocky: true },
  { id: "coral", name: "Atolón de Coral", x: 3440, z: -118, r: 27, h: [[0.11, 2.0], [0.05, 0.6]] },
];
export const MAINLAND = LANDS[0]!;
/** Radio de la costa de `l` en el ángulo `a` (rad, atan2(dz, dx)). */
export function landR(l: Land, a: number): number {
  let k = 1;
  for (let i = 0; i < l.h.length; i++) k += l.h[i]![0] * Math.cos((i + 2) * a + l.h[i]![1]);
  return l.r * k;
}
/** Distancia (radial, aproximada) de (x, z) a la costa de `l`: negativa en tierra. */
export function coastDist(l: Land, x: number, z: number): number {
  const dx = x - l.x, dz = z - l.z;
  return Math.hypot(dx, dz) - landR(l, Math.atan2(dz, dx));
}
/** Laguna de agua dulce en el interior del continente (es agua: se nada y se pesca; se dibuja con el mismo mar). */
export const LAGOON = { x: 2800, z: 96, r: 15, name: "Laguna de las Garzas" } as const;
/** La menor distancia a cualquier costa (negativa: en tierra). Fuera de la región, Infinity. La laguna cuenta como mar. */
export function seaDist(x: number, z: number): number {
  if (x <= ISLES_REGION_X) return Infinity;
  const lg = LAGOON.r * (1 + 0.08 * Math.cos(3 * Math.atan2(z - LAGOON.z, x - LAGOON.x) + 1)) - Math.hypot(x - LAGOON.x, z - LAGOON.z);
  if (lg > -40) return Math.max(lg, seaDistLand(x, z)); // dentro de la laguna, positivo (agua)
  return seaDistLand(x, z);
}
function seaDistLand(x: number, z: number): number {
  let best = Infinity;
  for (const l of LANDS) {
    const dx = x - l.x, dz = z - l.z;
    if (dx * dx + dz * dz > (l.r * 1.6 + 400) ** 2 && best < 300) continue;
    const d = Math.hypot(dx, dz) - landR(l, Math.atan2(dz, dx));
    if (d < best) best = d;
  }
  return best;
}
export function landAt(x: number, z: number): Land | undefined {
  if (x <= ISLES_REGION_X) return undefined;
  return LANDS.find(l => coastDist(l, x, z) < 0);
}
/** Punto de la costa de `l` en el ángulo `a`, desplazado `off` metros hacia el mar. */
export const coastPoint = (l: Land, a: number, off = 0) => { const r = landR(l, a) + off; return { x: l.x + Math.cos(a) * r, z: l.z + Math.sin(a) * r }; };

// ---- Puerto Escama ----
/** Punto de la costa este del continente donde está el puerto (todo lo demás se mide desde aquí). */
export const PORT = coastPoint(MAINLAND, 0);
const PX = PORT.x;
export interface Rect { x0: number; x1: number; z0: number; z1: number }
/**
 * Tablados sobre el mar (se camina por encima: no son agua). Malecón a lo largo de la costa, la Lonja (plataforma
 * sobre pilotes), tres muelles, dos barrios de palafitos y los dos diques de escollera que cierran la dársena.
 */
export const PORT_DECKS: Rect[] = [
  { x0: PX - 12, x1: PX + 10, z0: -54, z1: 54 }, // malecón
  { x0: PX + 10, x1: PX + 30, z0: -14, z1: 14 }, // plataforma de la Lonja
  { x0: PX + 30, x1: PX + 62, z0: -12, z1: -9 }, // muelle norte
  { x0: PX + 30, x1: PX + 72, z0: -1.6, z1: 1.6 }, // muelle mayor
  { x0: PX + 72, x1: PX + 75, z0: -13, z1: 13 }, // Muelle de Ultramar: cabeza en T del muelle mayor, donde atracan los barcos de línea (ships.ts)
  { x0: PX + 30, x1: PX + 62, z0: 9, z1: 12 }, // muelle sur
  { x0: PX + 10, x1: PX + 28, z0: -42, z1: -22 }, // palafitos del norte
  { x0: PX + 10, x1: PX + 28, z0: 22, z1: 42 }, // palafitos del sur (y la grada del carpintero)
  { x0: PX - 14, x1: PX + 88, z0: -58, z1: -54 }, // dique norte
  { x0: PX - 14, x1: PX + 88, z0: 54, z1: 58 }, // dique sur
];
/** Tablados girados (embarcaderos de las islas): centro, giro (su largo va en la dirección `ry`) y semimedidas. */
export interface Pier { x: number; z: number; ry: number; hw: number; hd: number }
/** Paradas de los barcos de línea en las islas: embarcadero que sale de la costa (`land`, ángulo `a`) con su cabeza en T.
 * El barco atraca por fuera de la T, paralelo a ella, mirando hacia `side` (1: sentido antihorario de la costa, -1: horario). */
export interface IsleStop { id: string; name: string; land: string; a: number; side: 1 | -1 }
export const ISLE_STOPS: IsleStop[] = [
  { id: "gulls", name: "Embarcadero de las Gaviotas", land: "gulls", a: Math.PI / 2, side: -1 },
  { id: "coral", name: "Embarcadero del Atolón", land: "coral", a: Math.PI, side: -1 },
  { id: "faro", name: "Embarcadero del Faro", land: "lighthouse", a: -Math.PI / 2, side: -1 },
  { id: "tortuga", name: "Embarcadero de la Tortuga", land: "turtle", a: 0, side: 1 },
  { id: "naufragio", name: "Embarcadero del Naufragio", land: "wreck", a: Math.PI / 2, side: -1 },
];
/** Largo del embarcadero desde la costa (sin la T), fondo de la T y su anchura. */
export const PIER_LEN = 11, PIER_HEAD = 3, PIER_HEAD_W = 15;
/** Geometría de cada parada: el embarcadero, su T y el punto exterior de la T (donde arrima el costado el barco). */
export const STOP_PIERS: { stop: IsleStop; walk: Pier; head: Pier; edge: { x: number; z: number }; n: { x: number; z: number }; t: { x: number; z: number } }[] = ISLE_STOPS.map(stop => {
  const l = LANDS.find(q => q.id === stop.land)!, c = coastPoint(l, stop.a, 0);
  const n = { x: Math.cos(stop.a), z: Math.sin(stop.a) }, t = { x: -n.z * stop.side, z: n.x * stop.side }, ry = Math.atan2(n.x, n.z);
  const at = (d: number) => ({ x: c.x + n.x * d, z: c.z + n.z * d });
  return {
    stop, n, t,
    walk: { ...at((PIER_LEN - 4) / 2), ry, hw: 1.4, hd: (PIER_LEN + 4) / 2 }, // empieza 4 m tierra adentro
    head: { ...at(PIER_LEN + PIER_HEAD / 2), ry, hw: PIER_HEAD_W / 2, hd: PIER_HEAD / 2 },
    edge: at(PIER_LEN + PIER_HEAD),
  };
});
export const ISLE_PIERS: Pier[] = STOP_PIERS.flatMap(s => [s.walk, s.head]);
const inPier = (p: Pier, x: number, z: number) => {
  const dx = x - p.x, dz = z - p.z, s = Math.sin(p.ry), c = Math.cos(p.ry);
  return Math.abs(dx * c - dz * s) <= p.hw && Math.abs(dx * s + dz * c) <= p.hd;
};
export const onDeck = (x: number, z: number) => (x > PX - 15 && x < PX + 89 && PORT_DECKS.some(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1))
  || ISLE_PIERS.some(p => Math.abs(x - p.x) < 12 && Math.abs(z - p.z) < 12 && inPier(p, x, z));
/** Ciudad (zona segura): de la muralla a la punta de los diques. La capital creció hacia el oeste (barrio del Almirante). */
export const PORT_AREA: Rect = { x0: PX - 146, x1: PX + 92, z0: -62, z1: 62 };
/** Toda la Tierra de Aldamar es la capital (zona segura), además del puerto viejo y sus tablados. */
export const inPortCity = (x: number, z: number) => x > ISLES_REGION_X && ((x >= PORT_AREA.x0 && x <= PORT_AREA.x1 && z >= PORT_AREA.z0 && z <= PORT_AREA.z1) || coastDist(MAINLAND, x, z) < 0 || (x > PX - 15 && x < PX + 89 && PORT_DECKS.some(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)));
/** Plaza del Ancla (en tierra) y donde reaparece quien muere en Aldamar. */
export const PORT_PLAZA = { x: PX - 26, z: 0, r: 11 } as const;
export const PORT_SPAWN = { x: PX - 18, z: 0 } as const;
/** Ancla gigante en el centro de la plaza (choca). */
export const PORT_ANCHOR = { x: PORT_PLAZA.x, z: PORT_PLAZA.z, r: 1.7 } as const;
/** Calles: la Mayor (z = 0, de la puerta de la muralla al muelle) y las dos de las Redes (z = ±22). */
export const PORT_STREETS = { main: { z: 0, hw: 4 }, nets: { z: 22, hw: 2.5 }, x0: PX - 76, x1: PX - 12 } as const; // (la calle Mayor sigue hacia el oeste como Paseo de las Palmeras hasta la puerta nueva)
/** Muralla del lado de tierra (x = x) y sus lados norte y sur (z = ±z) hasta la costa; puertas: la mayor (oeste), la del norte y la de la playa (sur). */
export const PORT_WALL = { x: PX - 142, z: 50, t: 1.6, h: 6.5, xEnd: PX - 14, gateW: 0, mainGate: 5.4, northGateX: PX - 40, southGateX: PX - 30, sideGate: 3.2 } as const;

/** Paleta colonial-tropical: pasteles saturados (turquesa, coral, mango, lima, lavanda, rosa, crema) y tejas. */
export const TROPIC_WALLS = [0x5fd3c8, 0xff8f7a, 0xffcf5c, 0xa8e063, 0xb7a4f5, 0xff9ec7, 0xfff1d6, 0x7fd8f0];
export const TROPIC_ROOFS = [0xc4552f, 0xd9703c, 0x1f8f8a, 0xa23e2f, 0xe0824a, 0x2f7fa8];
export type PortKind = "house" | "stilt" | "chapel" | "tavern" | "warehouse" | "customs" | "guildhall";
export interface PortHouse { lod?: boolean; x: number; z: number; w: number; d: number; h: number; ry: number; wall: number; roof: number; stilts: boolean; kind: PortKind }
/** Edificios: manzanas de casas encaladas a lo largo de las calles, la ermita, la taberna, la casa del gremio de
 * pescadores, la aduana, los almacenes del malecón y los palafitos. `ry` 0: la fachada (puerta) mira a +z. */
export const PORT_HOUSES: PortHouse[] = (() => {
  let s = 8086; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const walls = TROPIC_WALLS, roofs = TROPIC_ROOFS;
  const out: PortHouse[] = [];
  const add = (kind: PortKind, x: number, z: number, w: number, d: number, ry: number, floors?: number) => {
    const stilts = kind === "stilt";
    out.push({ kind, x, z, w, d, h: (floors ?? (stilts ? 1 : 1 + Math.floor(r() * 2.4))) * 2.8, ry, wall: walls[Math.floor(r() * walls.length)]!, roof: roofs[Math.floor(r() * roofs.length)]!, stilts });
  };
  for (const sd of [-1, 1]) {
    const face = sd > 0 ? Math.PI : 0; // las de z > 0 miran a -z (hacia la calle que tienen al norte) y al revés
    // manzana entre la calle Mayor y la de las Redes: casas hacia la Mayor y, espalda con espalda, hacia las Redes
    for (const x of [PX - 64, PX - 56.5, PX - 49]) add("house", x + (r() - 0.5) * 0.6, sd * 8, 6.6 + Math.floor(r() * 2) * 0.6, 6, face);
    for (const x of [PX - 64, PX - 56.5, PX - 49, PX - 41.5]) add("house", x + (r() - 0.5) * 0.6, sd * 16.5, 6.6, 6, sd > 0 ? 0 : Math.PI);
    // al norte de la plaza, la casa del gremio de pescadores (detrás del portal); al sur, la taberna
    if (sd < 0) add("guildhall", PORT_PLAZA.x, -16.75, 13, 5.5, 0, 2); else add("tavern", PORT_PLAZA.x, 15.2, 12, 8.4, Math.PI, 2);
    add("house", PX - 15.5, sd * 16.5, 6, 6, sd > 0 ? 0 : Math.PI);
    // al otro lado de la calle de las Redes, una hilera mirándola y otra detrás
    for (const x of [PX - 64, PX - 56.5, PX - 49, PX - 41.5, PX - 34, PX - 26.5, PX - 19]) add("house", x + (r() - 0.5) * 0.6, sd * 27.5, 6.6, 6, sd > 0 ? Math.PI : 0);
    for (const x of [PX - 41.5, PX - 34, PX - 26.5, PX - 19]) add("house", x + (r() - 0.5) * 0.6, sd * 37.2, 6.6, 6.4, sd > 0 ? 0 : Math.PI);
  }
  add("chapel", PX - 60, -42, 10, 13, 0, 3); // ermita de Nuestra Señora del Mar (y su campanario), en el rincón noroeste
  add("warehouse", PX - 58, 42, 14, 9, Math.PI, 2); // almacén de salazones, en el rincón suroeste
  add("customs", PX - 5, -27, 9, 9, Math.PI / 2, 2); // aduana, en el malecón
  for (const sd of [-1, 1]) add("warehouse", PX - 5, sd * 40, 10, 9, Math.PI / 2, 2); // almacenes del malecón
  // palafitos: dos filas de cabañas sobre el agua a cada lado
  for (const sd of [-1, 1]) for (const lx of [PX + 14.5, PX + 23.5]) for (const lz of [27.5, 37]) {
    if (sd > 0 && lx > PX + 20 && lz > 30) continue; // grada del carpintero de ribera
    add("stilt", lx, sd * lz, 6, 5, sd < 0 ? 0 : Math.PI, 1);
  }
  // ---- barrio del Almirante (capital): casas pastel junto a la muralla, la Calle del Mango y el mercado ----
  {
    let q = 6677; const r2 = () => ((q = (q * 16807) % 2147483647) / 2147483647);
    const addC = (x: number, z: number, w: number, d: number, ry: number, floors: number) =>
      out.push({ kind: "house", x, z, w, d, h: floors * 2.8, ry, wall: walls[Math.floor(r2() * walls.length)]!, roof: roofs[Math.floor(r2() * roofs.length)]!, stilts: false });
    for (const z of [-9, -16.3, -23.6, -30.9, -38.2, -45.5]) addC(PX - 137, z, 6.6, 6, Math.PI / 2, 1 + Math.floor(r2() * 2.6)); // junto a la muralla, mirando a la Calle del Almirante
    for (const z of [-9.5, -16.2, -27.7, -34.3, -40.9]) addC(PX - 80.5, z, 6.4, 6, -Math.PI / 2, 1 + Math.floor(r2() * 2.6)); // al este del palacio
    for (const z of [9.5, 16.2, 27.7, 34.3, 40.9]) addC(PX - 80.5, z, 6.4, 6, -Math.PI / 2, 1 + Math.floor(r2() * 2.6));
    for (let k = 0; k < 7; k++) { addC(PX - 136.7 + 7.4 * k, 33, 6.6, 6, Math.PI, 1 + Math.floor(r2() * 2.6)); addC(PX - 136.7 + 7.4 * k, 44.5, 6.6, 6, Math.PI, 1 + Math.floor(r2() * 2.6)); }
  }
  return out;
})();
/** Palmeras de la plaza y del malecón (chocan). */
export const PORT_PALMS: { x: number; z: number; s: number }[] = [
  ...[Math.PI * 0.82, Math.PI * 1.18, -Math.PI * 0.17, Math.PI * 0.17].map((a, i) => ({ x: PORT_PLAZA.x + Math.cos(a) * 10.2, z: PORT_PLAZA.z + Math.sin(a) * 10.2, s: 0.9 + (i % 2) * 0.15 })),
  ...[-34, -22, 22, 34].map(z => ({ x: PX - 10.5, z, s: 0.85 })),
];
/** Campanario de la ermita (choca y se ve de lejos). */
export const BELL_TOWER = { x: PX - 54, z: -47, r: 2.2, h: 17 } as const;
/** Grada del carpintero de ribera: un casco a medio hacer sobre el tablado sur. */
export const SHIPYARD = { x: PX + 23.5, z: 37, len: 9, w: 3.6 } as const;
/** Puestos de pescado de la Lonja (chocan). */
export const FISH_STALLS = [-9, -3, 3, 9].map((dz, i) => ({ x: PX + (i % 2 ? 24 : 16), z: dz, w: 3.4, d: 1.6 }));
/** Mercado de la plaza: tres puestos con toldo en el lado sur, mirando al ancla. */
export const PORT_MARKET = [0.28, 0.5, 0.72].map((k, i) => { const a = Math.PI * k; return { x: PORT_PLAZA.x + Math.cos(a) * 8.2, z: PORT_PLAZA.z + Math.sin(a) * 8.2, ry: Math.atan2(-Math.cos(a), -Math.sin(a)), goods: (["fruit", "spice", "cloth"] as const)[i]! }; });
/** Fuente de la plaza (al oeste del ancla, en la calle Mayor). */
export const PORT_FOUNTAIN = { x: PORT_PLAZA.x - 7.5, z: -6.9, r: 1.5 } as const;
/** Grúas de carga en el malecón y barcas amarradas (decorado; las grúas chocan). */
export const PORT_CRANES = [{ x: PX + 6.7, z: -18 }, { x: PX + 6.7, z: 18 }];
export const MOORED_BOATS = [
  { x: PX + 46, z: -14.5, ry: Math.PI / 2, kind: 0 }, { x: PX + 56, z: -6.8, ry: Math.PI / 2, kind: 1 },
  { x: PX + 40, z: 6.8, ry: Math.PI / 2, kind: 0 }, { x: PX + 52, z: 14.5, ry: Math.PI / 2, kind: 2 },
  { x: PX + 66, z: -4.6, ry: Math.PI / 2, kind: 0 }, { x: PX + 44, z: -50, ry: Math.PI / 2, kind: 1 }, { x: PX + 60, z: 50.5, ry: Math.PI / 2, kind: 2 },
  { x: PX + 32, z: 48, ry: -Math.PI / 2, kind: 0 }, { x: PX + 75, z: -49, ry: Math.PI / 2, kind: 0 },
];
/** Escollera: bloques de roca por fuera de cada dique (chocan) y la baliza de la punta. */
export const BREAKWATER_ROCKS: { x: number; z: number; r: number }[] = (() => {
  let s = 4242; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out: { x: number; z: number; r: number }[] = [];
  for (const sd of [-1, 1]) {
    for (let x = PX - 8; x < PX + 90; x += 2.3 + r()) out.push({ x, z: sd * (59.3 + r() * 0.8), r: 1.1 + r() * 0.7 });
    for (let x = PX + 30; x < PX + 86; x += 9 + r() * 6) out.push({ x, z: sd * (52.6 - r() * 0.4), r: 0.7 + r() * 0.4 }); // algún bloque por dentro
    out.push({ x: PX + 89.8, z: sd * 56, r: 1.6 });
  }
  return out;
})();
export const BEACONS = [{ x: PX + 86, z: -56, r: 1.2, h: 7, color: 0x3fb950 }, { x: PX + 86, z: 56, r: 1.2, h: 7, color: 0xe5534b }] as const;
/** Playa al sur de la muralla: barcas varadas, tendederos de redes y chozas de pescadores (chocan). */
export const BEACH: { kind: "boat" | "rack" | "hut"; x: number; z: number; ry: number }[] = (() => {
  const out: { kind: "boat" | "rack" | "hut"; x: number; z: number; ry: number }[] = [];
  const snap = (a: number) => Math.round(a / (Math.PI / 2)) * (Math.PI / 2); // giro múltiplo de π/2: el dibujo y la caja de colisión (alineada) coinciden
  const tang = (a: number) => snap(Math.atan2(-Math.sin(a), Math.cos(a)) + Math.PI / 2); // de cara al mar
  for (const a of [0.31, 0.36, 0.43, 0.5]) { const p = coastPoint(MAINLAND, a, -3.5); out.push({ kind: "boat", ...p, ry: tang(a) }); }
  for (const a of [0.33, 0.4, 0.47]) { const p = coastPoint(MAINLAND, a, -10); out.push({ kind: "rack", ...p, ry: tang(a) + Math.PI / 2 }); }
  for (const a of [0.37, 0.52]) { const p = coastPoint(MAINLAND, a, -18); out.push({ kind: "hut", ...p, ry: tang(a) }); }
  return out;
})();
/** Farolas del puerto (postes que chocan). */
export const PORT_LAMPS: { x: number; z: number }[] = [
  ...[PX - 70, PX - 60, PX - 52.5, PX - 45].flatMap(x => [{ x, z: -4.9 }, { x, z: 4.9 }]),
  ...[PX - 60, PX - 45, PX - 30, PX - 17].flatMap(x => [{ x, z: -24.6 }, { x, z: 24.6 }]),
  ...[-48, -40, -28, -16, 16, 28, 48].map(z => ({ x: PX + 9, z })),
  { x: PX + 29, z: -13 }, { x: PX + 29, z: 13 }, { x: PX + 71, z: -1.2 }, { x: PX + 61, z: -11.6 }, { x: PX + 61, z: 11.6 },
  ...[PX + 20, PX + 45, PX + 70].flatMap(x => [{ x, z: -54.4 }, { x, z: 54.4 }]),
  // barrio del Almirante: Paseo (a su borde), plaza de las Buganvillas, palacio, mercado y calle del Mango
  ...[-126, -110, -94].flatMap(dx => [{ x: PX + dx, z: -4.9 }, { x: PX + dx, z: 4.9 }]),
  ...[[-116.5, -24.5], [-101.5, -24.5], [-119.5, -19], [-98.5, -19], [-120.9, -9.5], [-97.1, -9.5], [-125.5, -24.8], [-92.5, -24.8], [-134.5, 19], [-92, 19], [-125, 38.7], [-110, 38.7], [-98, 38.7]].map(([dx, z]) => ({ x: PX + dx!, z: z! })),
];
/** Faro de la Isla del Faro y pecio del Islote del Naufragio (chocan). */
export const LIGHTHOUSE = { ...coastPoint(LANDS[2]!, 0.5, -10), r: 3.4, h: 24 };
export const WRECK = { ...coastPoint(LANDS[3]!, -1.9, -6), len: 16, w: 5, ry: 0.7 };

// ---- Capital ----
// Puerto Escama es la capital de Aldamar. Al oeste de la ciudad vieja (entre la muralla, x = PX-142, y x = PX-76) está el
// barrio del Almirante: el palacio, la Plaza de las Buganvillas, el mercado de las Especias y manzanas de casas pastel.
// Trazado reservado (lo usan los vecinos que pasean y los barcos): el Paseo de las Palmeras (z en ±4,5 de la puerta
// oeste a PX-12) no tiene ningún obstáculo salvo el ancla de la plaza (que se rodea).
export const PASEO = { x0: PX - 142, x1: PX - 12, hw: 4.5, name: "Paseo de las Palmeras" } as const;
export const CAPITAL_AREA: Rect = { x0: PX - 142, x1: PX - 76, z0: -50, z1: 50 };
/** Giro 0/π/±π/2 de una pieza: pasa un punto local (lx a la derecha, lz hacia la fachada) a mundo. */
export const rotAt = (c: { x: number; z: number; ry: number }, lx: number, lz: number) => ({ x: c.x + lx * Math.cos(c.ry) + lz * Math.sin(c.ry), z: c.z - lx * Math.sin(c.ry) + lz * Math.cos(c.ry) });
/** Caja alineada (rect local [lx0,lx1]×[lz0,lz1] de una pieza girada un múltiplo de π/2) como colisionador {x,z,hw,hd}. */
export function rotBox(c: { x: number; z: number; ry: number }, lx0: number, lx1: number, lz0: number, lz1: number) {
  const a = rotAt(c, lx0, lz0), b = rotAt(c, lx1, lz1);
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hw: Math.abs(a.x - b.x) / 2, hd: Math.abs(a.z - b.z) / 2 };
}
/** Palacio del Almirante: fachada al sur (+z). Marco local: zócalo de z -11..+8 (escalinata central hasta +11); cuerpo central
 * (x ±9, z -11..+4, 3 plantas) con pórtico de columnas y cúpula, dos alas con soportales y dos torreones. Macizo (la escalinata tampoco se sube). */
export const PALACE = { x: PX - 109, z: -37, ry: 0, w: 38, d: 22, podium: 0.9, name: "Palacio del Almirante" } as const;
export const PALACE_COLLIDERS = [rotBox(PALACE, -19, 19, -11, 8), rotBox(PALACE, -6.1, 6.1, 8, 11.3)];
/** Plaza de las Buganvillas (delante del palacio) y su fuente grande; las cuatro glorietas de buganvilla del borde (dos postes cada una). */
export const CAPITAL_PLAZA = { x: PX - 109, z: -13.5, r: 12.5, name: "Plaza de las Buganvillas" } as const;
export const CAPITAL_FOUNTAIN = { x: CAPITAL_PLAZA.x, z: CAPITAL_PLAZA.z, r: 4.4 } as const;
export const ARBORS: { x: number; z: number; a: number; posts: { x: number; z: number }[] }[] = [0, -0.2 * Math.PI, -0.8 * Math.PI, Math.PI].map(a => {
  const x = CAPITAL_PLAZA.x + Math.cos(a) * (CAPITAL_PLAZA.r - 0.8), z = CAPITAL_PLAZA.z + Math.sin(a) * (CAPITAL_PLAZA.r - 0.8), tx = -Math.sin(a), tz = Math.cos(a);
  return { x, z, a, posts: [-1, 1].map(k => ({ x: x + tx * k * 1.5, z: z + tz * k * 1.5 })) };
});
/** Mercado de las Especias (al sur del Paseo): dos hileras de puestos con toldos de colores, mirándose por un pasillo central. */
export const SPICE_MARKET: Rect & { name: string } = { x0: PX - 137, x1: PX - 91, z0: 9, z1: 29, name: "Mercado de las Especias" };
export const SPICE_STALLS: { x: number; z: number; ry: number; w: number; d: number; awning: number; goods: number }[] = [0, 1].flatMap(row => [0, 1, 2, 3, 4, 5].map(k => ({
  x: PX - 131.5 + 7 * k, z: row ? 25 : 13, ry: row ? Math.PI : 0, w: 4.2, d: 2, awning: [0xff5f7e, 0x2fc4b8, 0xffc23a, 0x8f6df2, 0x66d36e, 0xff8f3a][(k + row * 3) % 6]!, goods: (k * 2 + row) % 5,
})));
/** Plantas del barrio (chocan): palmeras del Paseo, plataneras y hibiscos de los jardines del palacio. */
export type PlantKind = "palm" | "banana" | "hibiscus";
export const CAPITAL_PLANTS: { x: number; z: number; s: number; kind: PlantKind }[] = (() => {
  let q = 2468; const r = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  const out: { x: number; z: number; s: number; kind: PlantKind }[] = [];
  for (let k = 0; k < 7; k++) for (const sd of [-1, 1]) out.push({ x: PX - 138 + 8 * k, z: sd * 5.9, s: 0.95 + r() * 0.25, kind: "palm" });
  const C = CAPITAL_PLAZA;
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) for (const z of [-24.5, -20, -15.5, -11, -7]) {
    const x = C.x + sx * (14.2 + i * 1.7 + (r() - 0.5) * 0.6);
    if (x < PX - 133 || x > PX - 86) continue;
    if (r() < 0.45) continue;
    out.push({ x, z: z + (r() - 0.5) * 1.4, s: 0.9 + r() * 0.4, kind: r() < 0.5 ? "hibiscus" : "banana" });
  }
  for (const sx of [-1, 1]) for (const z of [-27.2, -9]) out.push({ x: C.x + sx * 8.6, z, s: 1.1, kind: "hibiscus" }); // a los pies de la escalinata y junto al Paseo
  return out;
})();
/** Postes de las guirnaldas que cruzan el Paseo (pares a cada lado; el resto de guirnaldas cuelga de fachadas y puestos). */
export const GARLAND_POLES: { x: number; z: number; h: number }[] = [-132, -122, -96, -86].flatMap(dx => [-1, 1].map(sd => ({ x: PX + dx, z: sd * 5.2, h: 4.6 })));
/** Barriles, cajas y tiestos grandes con colisión (círculos). */
export const PORT_PROPS: { kind: "barrel" | "crate" | "planter"; x: number; z: number; r: number; h: number }[] = [
  { kind: "barrel", x: PORT_PLAZA.x - 6.6, z: 10.4, r: 0.42, h: 1.3 }, { kind: "barrel", x: PORT_PLAZA.x - 5.6, z: 10.3, r: 0.42, h: 1.3 }, { kind: "barrel", x: PORT_PLAZA.x + 6.4, z: 10.4, r: 0.42, h: 1.3 },
  { kind: "crate", x: PX - 56.6, z: 36.9, r: 0.5, h: 1.3 }, { kind: "crate", x: PX - 55.6, z: 36.8, r: 0.5, h: 1.3 }, { kind: "crate", x: PX - 60.2, z: 36.9, r: 0.5, h: 1.3 },
  { kind: "planter", x: PALACE.x - 6.5, z: PALACE.z + 12.4, r: 0.8, h: 2.2 }, { kind: "planter", x: PALACE.x + 6.5, z: PALACE.z + 12.4, r: 0.8, h: 2.2 },
];
/** Playa sur: sombrillas, antorchas tiki y hamacas colgadas entre dos palmeras (su tela choca: caja alineada). */
export const BEACH_DECOR: { kind: "umbrella" | "tiki" | "hammock"; x: number; z: number; ry: number }[] = [];
export const BEACH_PALMS: { x: number; z: number; s: number; ry: number }[] = [];
export const HAMMOCK_LEN = 3.8;
{
  let q = 1357; const r = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  const near = (x: number, z: number, d: number) => BEACH.some(b => Math.hypot(b.x - x, b.z - z) < d) || BEACH_DECOR.some(b => Math.hypot(b.x - x, b.z - z) < d);
  for (const [a, off] of [[0.34, -7], [0.38, -8], [0.42, -6.5], [0.46, -8], [0.52, -6], [0.56, -7], [0.6, -6], [0.66, -7], [0.72, -8], [0.4, -13], [0.5, -14], [0.58, -14]] as const) {
    const p = coastPoint(MAINLAND, a, off); if (near(p.x, p.z, 4)) continue; BEACH_DECOR.push({ kind: "umbrella", ...p, ry: r() * 6 });
  }
  for (const [a, off] of [0.33, 0.37, 0.41, 0.45, 0.49, 0.53, 0.57, 0.61, 0.65, 0.69, 0.73, 0.77].map(a => [a, -2.8] as const)) {
    const p = coastPoint(MAINLAND, a, off); if (near(p.x, p.z, 3)) continue; BEACH_DECOR.push({ kind: "tiki", ...p, ry: 0 });
  }
  for (const [a, off] of [[0.62, -12], [0.7, -10.5], [0.78, -11]] as const) {
    const c = coastPoint(MAINLAND, a, off); if (near(c.x, c.z, 4)) continue;
    BEACH_DECOR.push({ kind: "hammock", ...c, ry: 0 });
    for (const k of [-1, 1]) BEACH_PALMS.push({ x: c.x, z: c.z + k * HAMMOCK_LEN / 2, s: 0.95 + r() * 0.2, ry: r() * 6 });
  }
}

// ---- El interior del continente: relieve, aldea, ruinas y caminos ----
/** Colinas y el Monte Vigía (macizos: chocan; quien vuela pasa por encima). */
export const ISLE_HILLS: { x: number; z: number; r: number; h: number; name?: string }[] = [
  { x: 2736, z: -96, r: 24, h: 28, name: "Monte Vigía" },
];
/** Aldea del Olivar: casas de labor, el molino, el olivar y el viñedo. */
export const HAMLET = { x: 2857, z: 96, name: "Huertas del Olivar" } as const;
export const FARMS: { x: number; z: number; w: number; d: number; h: number; ry: number; wall: number; roof: number }[] = [
  { x: 2849, z: 84, w: 8, d: 6, h: 5.6, ry: 0, wall: 0xffd9a0, roof: 0xb4533a }, { x: 2867, z: 83, w: 6, d: 5, h: 2.8, ry: 0, wall: 0xa8e063, roof: 0x8f4a2e },
  { x: 2845, z: 108, w: 7, d: 6, h: 2.8, ry: Math.PI, wall: 0xff9ec7, roof: 0xa0452e }, { x: 2870, z: 110, w: 10, d: 7, h: 5, ry: Math.PI, wall: 0xf2d9a0, roof: 0x6b4a2e },
];
export const WINDMILL = { x: 2884, z: 92, r: 2.6, h: 11 } as const;
export const OLIVE_TREES: { x: number; z: number; s: number }[] = (() => {
  const out: { x: number; z: number; s: number }[] = []; let s = 1717; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) out.push({ x: 2848 + i * 6.5 + (r() - 0.5) * 1.2, z: 140 + j * 6.5 + (r() - 0.5) * 1.2, s: 0.8 + r() * 0.4 });
  return out;
})();
export const VINEYARD = { x0: 2784, x1: 2816, z0: 142, z1: 168, rows: 8 } as const;
/** Ruinas del Templo del Mar, en el promontorio norte: columnas (algunas caídas), muros rotos y el altar. */
export const TEMPLE = { x: 2864, z: -158, name: "Ruinas del Templo del Mar" } as const;
export const TEMPLE_COLUMNS: { x: number; z: number; h: number; fallen: boolean }[] = (() => {
  const out: { x: number; z: number; h: number; fallen: boolean }[] = []; let s = 909; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) out.push({ x: TEMPLE.x + sx * 6, z: TEMPLE.z - 8 + k * 4, h: r() < 0.3 ? 1.2 + r() * 1.5 : 5 + r() * 2, fallen: r() < 0.2 });
  for (const sx of [-1, 1]) out.push({ x: TEMPLE.x + sx * 2.5, z: TEMPLE.z - 8, h: 6.5, fallen: false });
  return out;
})();
export const TEMPLE_ALTAR = { x: TEMPLE.x, z: TEMPLE.z - 3, w: 3, d: 2, h: 1.1 } as const;
/** Círculo de menhires y la atalaya de la costa oeste. */
export const MENHIRS = { x: 2800, z: -160, r: 8, n: 9 } as const;
export const WATCHTOWER = { ...coastPoint(MAINLAND, Math.PI + 0.12, -9), r: 3, h: 15, name: "Atalaya del Oeste" };
/** Caminos de tierra (polilíneas; ancho 3,5 m): de las puertas de la muralla a la aldea, la laguna, el monte, los menhires, la atalaya y las ruinas. */
export const ISLE_PATHS: { x: number; z: number }[][] = []; // (los caminos de tierra del continente son ahora las calles: CITY_STREETS)
export const ISLE_PATH_W = 3.5;
export function islePathDist(x: number, z: number): number {
  let best = Infinity;
  for (const pl of ISLE_PATHS) for (let i = 0; i < pl.length - 1; i++) {
    const a = pl[i]!, b = pl[i + 1]!, sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz;
    const k = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / l2));
    best = Math.min(best, Math.hypot(x - a.x - sx * k, z - a.z - sz * k));
  }
  return best;
}
/** Cipreses (chocan): en hilera junto a los caminos de la aldea y la ermita, y alrededor de las ruinas. */
export const CYPRESSES: { x: number; z: number; s: number }[] = (() => {
  const out: { x: number; z: number; s: number }[] = []; let s = 3301; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2 + 0.3; out.push({ x: TEMPLE.x + Math.cos(a) * 15, z: TEMPLE.z + Math.sin(a) * 13, s: 0.9 + r() * 0.3 }); }
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; out.push({ x: HAMLET.x + Math.cos(a) * 24, z: HAMLET.z + Math.sin(a) * 23, s: 0.9 + r() * 0.3 }); }
  return out;
})();
/** ¿Hay algo construido o señalado cerca de (x, z)? (`m`: margen). Para no plantar árboles, rocas ni recursos encima. */
export function isleFeatureNear(x: number, z: number, m: number): boolean {
  if (x > ISLES_REGION_X && coastDist(MAINLAND, x, z) < 2 + m) return true; // la isla grande entera es ciudad
  if (x > PORT_AREA.x0 - m && x < PORT_AREA.x1 + m && z > PORT_AREA.z0 - m && z < PORT_AREA.z1 + m) return true;
  if (ISLE_HILLS.some(h => Math.hypot(x - h.x, z - h.z) < h.r + m)) return true;
  if (Math.hypot(x - LAGOON.x, z - LAGOON.z) < LAGOON.r * 1.1 + 4 + m) return true;
  if (x > VINEYARD.x0 - 3 - m && x < VINEYARD.x1 + 3 + m && z > VINEYARD.z0 - 3 - m && z < VINEYARD.z1 + 3 + m) return true;
  if (Math.hypot(x - TEMPLE.x, z - TEMPLE.z) < 18 + m || Math.hypot(x - MENHIRS.x, z - MENHIRS.z) < MENHIRS.r + 4 + m || Math.hypot(x - WATCHTOWER.x, z - WATCHTOWER.z) < 8 + m) return true;
  if (BEACH.some(b => Math.hypot(x - b.x, z - b.z) < 4 + m)) return true;
  if (STOP_PIERS.some(p => Math.hypot(x - p.edge.x, z - p.edge.z) < 16 + m || Math.hypot(x - p.walk.x, z - p.walk.z) < 9 + m)) return true;
  return islePathDist(x, z) < ISLE_PATH_W / 2 + 1 + m;
}

// ---- Naturaleza ----
/** Palmeras de las costas (chocan). Deterministas; lejos del puerto y de los tablados. */
export const ISLE_PALMS: { x: number; z: number; s: number; ry: number }[] = (() => {
  let s = 3131; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out: { x: number; z: number; s: number; ry: number }[] = [];
  for (const l of LANDS) {
    const n = Math.round(l.r * (l.id === "main" ? 1.1 : 0.9));
    for (let i = 0, k = 0; i < n * 8 && k < n; i++) {
      const a = r() * Math.PI * 2, off = -(2.5 + r() * (l.id === "main" ? 20 : Math.min(18, l.r * 0.6)));
      const p = coastPoint(l, a, off);
      if (isleFeatureNear(p.x, p.z, 2)) continue;
      if (Math.hypot(p.x - LIGHTHOUSE.x, p.z - LIGHTHOUSE.z) < 9 || Math.hypot(p.x - WRECK.x, p.z - WRECK.z) < 12) continue;
      if (out.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 4)) continue;
      out.push({ x: p.x, z: p.z, s: 0.85 + r() * 0.5, ry: r() * Math.PI * 2 }); k++;
    }
  }
  return out;
})();

/** Criaturas de Aldamar (tipos de siempre en sus propias zonas; ver mobs.ts). */
export const ISLE_MOB_ZONES = {
  boar: { x: 3215, z: -192, r: 14, count: 5 }, // Isla de las Gaviotas (lado norte, lejos del embarcadero del sur)
  spider: { x: 3446, z: -122, r: 10, count: 4 }, // Atolón de Coral (lado este, lejos del embarcadero del oeste)
  bandit: { x: LANDS[3]!.x, z: LANDS[3]!.z, r: 14, count: 5 }, // contrabandistas del Islote del Naufragio
  skeleton: { x: LANDS[4]!.x, z: LANDS[4]!.z, r: 20, count: 5 }, // ahogados de la Isla de la Tortuga
} as const;

// ---- Ciudad completa ----
// Puerto Escama ocupa toda la Tierra de Aldamar. El núcleo (puerto viejo, muralla, barrio del Almirante) no cambia; alrededor,
// una cuadrícula de avenidas de 8 m (ejes en CITY_X/CITY_Z) deja manzanas de 52 m: las manzanas normales son casas por fuera y
// un patio ajardinado dentro; las demás son parques y barrios con carácter (CITY_PARKS). Un paseo marítimo rodea la costa
// (a 25 m de ella, con palmeras entre la arena y el paseo). Las casas de aquí son "lod": se dibujan con menos piezas.
const rndC = (seed: number) => { let q = seed; return () => ((q = (q * 16807) % 2147483647) / 2147483647); };
export const CITY_X = [2704, 2768, 2832, 2896, 2960, PX - 30];
export const CITY_Z = [-192, -128, -64, 0, 64, 128, 192];
export const CITY_AVENUE_W = 8, RING_OFF = -25;
/** Barrios con nombre (rótulos del minimapa). */
export const CITY_DISTRICTS: { name: string; x: number; z: number }[] = [
  { name: "Barrio Alto", x: 2736, z: -36 }, { name: "Monte Vigía", x: 2736, z: -96 }, { name: "Cantera del Vigía", x: 2672, z: -32 },
  { name: "Barrio del Templo", x: 2832, z: -128 }, { name: "Plaza del Templo", x: 2864, z: -158 }, { name: "Círculo de Piedras", x: 2800, z: -160 },
  { name: "Jardín Botánico", x: 2800, z: 96 }, { name: "Huertas del Olivar", x: 2864, z: 96 }, { name: "Mercado Grande", x: 2736, z: 32 },
  { name: "Anfiteatro", x: 2672, z: 32 }, { name: "Barrio de Artesanos", x: 2768, z: 64 }, { name: "Barrio de Pescadores", x: 2992, z: 100 },
  { name: "Atalaya del Oeste", x: WATCHTOWER.x + 18, z: WATCHTOWER.z },
];
/** Parques y lugares de las manzanas (índices [i, j] de la cuadrícula). */
const PARK_BLOCKS: Record<string, string> = { "0,2": "quarry", "0,3": "amphi", "1,1": "hill", "1,3": "market", "2,0": "menhirs", "2,4": "garden", "2,5": "vines", "3,0": "temple", "3,4": "farms", "3,5": "olives" };
export interface CityBlock { i: number; j: number; x0: number; x1: number; z0: number; z1: number; park?: string }
const XE = [2640, ...CITY_X];
const inOldCore = (x: number, z: number, m = 0) => x > PORT_AREA.x0 - m && z > PORT_AREA.z0 - m && z < PORT_AREA.z1 + m;
export const CITY_BLOCKS: CityBlock[] = (() => {
  const out: CityBlock[] = [];
  for (let i = 0; i < XE.length - 1; i++) for (let j = 0; j < CITY_Z.length - 1; j++) {
    const b: CityBlock = { i, j, x0: XE[i]! + 6, x1: XE[i + 1]! - 6, z0: CITY_Z[j]! + 6, z1: CITY_Z[j + 1]! - 6 };
    const key = i + "," + j; if (PARK_BLOCKS[key]) b.park = PARK_BLOCKS[key];
    if (b.x1 > PORT_AREA.x0 - 4 && b.z1 > PORT_AREA.z0 - 4 && b.z0 < PORT_AREA.z1 + 4) continue; // el puerto viejo
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    if (!b.park && coastDist(MAINLAND, cx, cz) > -40) continue; // fuera de la tierra
    out.push(b);
  }
  return out;
})();
/** Zonas verdes (césped permitido): patios de manzana y parques. */
export const CITY_GREEN: { x0: number; x1: number; z0: number; z1: number }[] = [];
const insideLand = (x0: number, x1: number, z0: number, z1: number, m: number) => [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].every(([x, z]) => coastDist(MAINLAND, x!, z!) < -m);
// casas: filas por fuera de cada manzana normal, mirando a la avenida
{
  const r = rndC(5151), walls = TROPIC_WALLS, roofs = TROPIC_ROOFS;
  const add = (x: number, z: number, w: number, d: number, ry: number) => {
    const sw = Math.abs(Math.sin(ry)) > 0.5, hw = (sw ? d : w) / 2, hd = (sw ? w : d) / 2;
    const fl = 1 + Math.floor(r() * 3), wl = walls[Math.floor(r() * walls.length)]!, rf = roofs[Math.floor(r() * roofs.length)]!;
    if (!insideLand(x - hw, x + hw, z - hd, z + hd, 30)) return;
    PORT_HOUSES.push({ kind: "house", lod: true, x, z, w, d, h: fl * 2.8, ry, wall: wl, roof: rf, stilts: false });
  };
  for (const b of CITY_BLOCKS) {
    if (b.park) { CITY_GREEN.push({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1 }); continue; }
    const lenX = b.x1 - b.x0, nX = Math.floor((lenX + 0.8) / 7.4), offX = (lenX - nX * 7.4 + 0.8) / 2;
    for (let k = 0; k < nX; k++) { const x = b.x0 + offX + 3.3 + k * 7.4; add(x, b.z0 + 3, 6.6, 6, Math.PI); add(x, b.z1 - 3, 6.6, 6, 0); }
    const lenZ = b.z1 - b.z0 - 12, nZ = Math.floor((lenZ + 0.8) / 7.4), offZ = (lenZ - nZ * 7.4 + 0.8) / 2;
    for (let k = 0; k < nZ; k++) { const z = b.z0 + 6 + offZ + 3.3 + k * 7.4; if (b.i > 0) add(b.x0 + 3, z, 6.6, 6, -Math.PI / 2); add(b.x1 - 3, z, 6.6, 6, Math.PI / 2); }
    if (insideLand(b.x0 + 6, b.x1 - 6, b.z0 + 6, b.z1 - 6, 34)) CITY_GREEN.push({ x0: b.x0 + 6, x1: b.x1 - 6, z0: b.z0 + 6, z1: b.z1 - 6 });
  }
}
/** Calles: polilíneas por el eje. Las avenidas miden 8 m (sin obstáculos a ±4 m del eje salvo los troncos de los lados a ±4,9). */
export const CITY_STREET_DEFS: { pts: { x: number; z: number }[]; w: number; kind: "avenue" | "ring" | "link" }[] = [];
{
  const ok = (x: number, z: number) => coastDist(MAINLAND, x, z) < RING_OFF + 1 && !inOldCore(x, z, 2);
  const run = (fixed: number, alongX: boolean, from: number, to: number) => {
    let start: number | null = null, last = 0;
    const emit = (a: number, b: number) => { if (b - a > 8) CITY_STREET_DEFS.push({ w: CITY_AVENUE_W, kind: "avenue", pts: alongX ? [{ x: a, z: fixed }, { x: b, z: fixed }] : [{ x: fixed, z: a }, { x: fixed, z: b }] }); };
    for (let t = from; t <= to; t += 2) {
      const good = alongX ? ok(t, fixed) : ok(fixed, t);
      if (good) { if (start === null) start = t; last = t; } else if (start !== null) { emit(start, last); start = null; }
    }
    if (start !== null) emit(start, last);
  };
  for (const x of CITY_X) run(x, false, -240, 240);
  for (const z of CITY_Z) run(z, true, 2600, 3050);
  const ring: { x: number; z: number }[] = [];
  for (let a = 0.45; a <= Math.PI * 2 - 0.45; a += 0.03) ring.push(coastPoint(MAINLAND, a, RING_OFF));
  CITY_STREET_DEFS.push({ pts: ring, w: 6, kind: "ring" });
  CITY_STREET_DEFS.push({ pts: [{ x: PX - 150, z: 0 }, { x: PX + 2.5, z: 0 }], w: 9, kind: "link" }); // Paseo de las Palmeras
  CITY_STREET_DEFS.push({ pts: [{ x: PX + 2.5, z: -48 }, { x: PX + 2.5, z: 48 }], w: 5, kind: "link" }); // malecón
  CITY_STREET_DEFS.push({ pts: [{ x: PORT_WALL.northGateX, z: -52 }, { x: PORT_WALL.northGateX, z: -64 }], w: 5, kind: "link" });
  CITY_STREET_DEFS.push({ pts: [{ x: PORT_WALL.southGateX, z: 52 }, { x: PORT_WALL.southGateX, z: 64 }], w: 5, kind: "link" });
}
export const CITY_STREETS: { x: number; z: number }[][] = CITY_STREET_DEFS.map(d => d.pts);
/** Plantas urbanas (chocan): palmeras y farolas en las avenidas, y el jardín de cada patio. Las farolas se añaden a PORT_LAMPS. */
export const CITY_PLANTS: { x: number; z: number; s: number; kind: "palm" | "banana" | "hibiscus" }[] = [];
{
  const r = rndC(8181);
  const nearCross = (t: number, lines: number[]) => lines.some(l => Math.abs(t - l) < 8);
  let side = 1;
  for (const d of CITY_STREET_DEFS) if (d.kind === "avenue") {
    const [a, b] = d.pts as [{ x: number; z: number }, { x: number; z: number }], alongX = a.z === b.z, t0 = alongX ? a.x : a.z, t1 = alongX ? b.x : b.z, fixed = alongX ? a.z : a.x;
    for (let t = Math.ceil((t0 + 6) / 24) * 24; t < t1 - 6; t += 24) {
      if (nearCross(t, alongX ? CITY_X : CITY_Z)) continue;
      const p = (u: number, off: number) => alongX ? { x: u, z: fixed + off } : { x: fixed + off, z: u };
      if (inOldCore(p(t, 0).x, p(t, 0).z, 3)) continue;
      for (const sd of [-1, 1]) { const q = p(t + 12, sd * 4.9); if (!inOldCore(q.x, q.z, 3)) CITY_PLANTS.push({ ...q, s: 0.9 + r() * 0.3, kind: "palm" }); }
      side = -side; const l = p(t, side * 4.9); PORT_LAMPS.push({ x: l.x, z: l.z });
    }
  }
  for (const b of CITY_BLOCKS) if (!b.park && CITY_GREEN.some(g => g.x0 === b.x0 + 6 && g.z0 === b.z0 + 6)) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    for (const [dx, dz, k] of [[-9, -9, "palm"], [9, 9, "palm"], [9, -9, "banana"], [-9, 9, "hibiscus"], [0, 0, "hibiscus"], [-14, 0, "banana"], [14, 0, "palm"]] as const)
      CITY_PLANTS.push({ x: cx + dx + (r() - 0.5) * 3, z: cz + dz + (r() - 0.5) * 3, s: 0.9 + r() * 0.3, kind: k });
  }
  // palmeras de la costa entre la arena y el paseo marítimo
  for (let a = 0; a < Math.PI * 2; a += 0.04) {
    const p = coastPoint(MAINLAND, a, -7 - r() * 2);
    if (inOldCore(p.x, p.z, 8) || p.x > PORT.x - 40 && Math.abs(p.z) < 75) continue;
    if (BEACH.some(b => Math.hypot(b.x - p.x, b.z - p.z) < 4) || BEACH_DECOR.some(b => Math.hypot(b.x - p.x, b.z - p.z) < 3.5) || Math.hypot(p.x - WATCHTOWER.x, p.z - WATCHTOWER.z) < 7) continue;
    ISLE_PALMS.push({ x: p.x, z: p.z, s: 0.85 + r() * 0.5, ry: r() * 6.28 });
  }
}
/** Mercado Grande: dos hileras de puestos con toldo (manzana [1,3]). */
export const GRAND_MARKET: Rect & { name: string } = { x0: 2712, x1: 2760, z0: 6, z1: 58, name: "Mercado Grande" };
export const GRAND_STALLS: { x: number; z: number; ry: number; w: number; d: number; awning: number; goods: number }[] = [0, 1, 2].flatMap(row => [0, 1, 2, 3, 4, 5].map(k => ({
  x: 2716.5 + 8 * k, z: [14, 32, 50][row]!, ry: row === 1 ? Math.PI : 0, w: 4.2, d: 2, awning: [0xff5f7e, 0x2fc4b8, 0xffc23a, 0x8f6df2, 0x66d36e, 0xff8f3a][(k + row * 2) % 6]!, goods: (k + row) % 5,
})));
/** Anfiteatro (manzana [0,3]): edificio macizo circular con arcadas. */
export const AMPHI = { x: 2672, z: 32, r: 21, h: 8, name: "Anfiteatro de Aldamar" } as const;
/** Cantera del Monte Vigía (manzana [0,2]): peñascos en corro con la entrada al este, y las vetas de mineral dentro. */
export const QUARRY = { x: 2672, z: -32, r: 19, name: "Cantera del Vigía" } as const;
export const QUARRY_ROCKS: { x: number; z: number; r: number; h: number }[] = Array.from({ length: 12 }, (_, k) => { const a = 0.5 + (k / 12) * (Math.PI * 2 - 1.0); return { x: QUARRY.x + Math.cos(a) * QUARRY.r, z: QUARRY.z + Math.sin(a) * QUARRY.r, r: 2.2 + (k % 3) * 0.5, h: 4 + (k % 4) }; });
/** Vetas y hierbas de oficio dentro de la ciudad (se añaden al final de GATHER_NODES). */
export const CITY_NODES: { kind: "ore" | "herb"; x: number; z: number }[] = [
  ...[0, 1, 2, 3].map(k => ({ kind: "ore" as const, x: QUARRY.x + Math.cos(k * 1.7 + 0.8) * 8, z: QUARRY.z + Math.sin(k * 1.7 + 0.8) * 8 })),
  ...[0, 1, 2, 3].map(k => ({ kind: "herb" as const, x: LAGOON.x + Math.cos(Math.PI / 4 + k * Math.PI / 2 - Math.PI / 4 + 0.39) * 21, z: LAGOON.z + Math.sin(Math.PI / 4 + k * Math.PI / 2 - Math.PI / 4 + 0.39) * 21 })),
];
/** Plantas del Jardín Botánico (alrededor de la laguna). */
for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; CITY_PLANTS.push({ x: LAGOON.x + Math.cos(a) * 19, z: LAGOON.z + Math.sin(a) * 19, s: 1, kind: k % 2 ? "banana" : "hibiscus" }); }
for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + Math.PI / 4; CITY_PLANTS.push({ x: LAGOON.x + Math.cos(a) * 24, z: LAGOON.z + Math.sin(a) * 24, s: 1.1, kind: "palm" }); }

/**
 * Bancos de peces del mar: `sea` 1 = costeros (se pescan desde la orilla o un muelle), 2 = de altura
 * (lejos de toda costa: hace falta barca y una caña de altura, ver RODS en gather.ts).
 */
export const SEA_FISH: { x: number; z: number; sea: 1 | 2 }[] = (() => {
  let s = 5501; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out: { x: number; z: number; sea: 1 | 2 }[] = [];
  // al final de los muelles, y dos en la laguna (cerca de su orilla)
  out.push({ x: PX + 66, z: -10.5, sea: 1 }, { x: PX + 66, z: -30, sea: 1 }, { x: PX + 66, z: 10.5, sea: 1 }); // (el de la punta del muelle mayor se movió: ahí atracan los barcos de línea)
  out.push({ x: LAGOON.x + 9, z: LAGOON.z + 3, sea: 1 }, { x: LAGOON.x - 8, z: LAGOON.z - 5, sea: 1 });
  for (const l of LANDS) {
    const n = l.id === "main" ? 9 : 3;
    for (let i = 0, k = 0; i < 200 && k < n; i++) {
      const p = coastPoint(l, r() * Math.PI * 2, 4.5);
      if (p.x > PORT_AREA.x0 - 10 && p.x < PORT_AREA.x1 + 10 && Math.abs(p.z) < PORT_AREA.z1 + 10) continue;
      if (seaDist(p.x, p.z) < 3.5 || out.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 30)) continue;
      out.push({ ...p, sea: 1 }); k++;
    }
  }
  for (let i = 0, k = 0; i < 4000 && k < 12; i++) {
    const a = r() * Math.PI * 2, d = 120 + r() * (OCEAN_R - 170), x = ISLES.x + Math.cos(a) * d, z = ISLES.z + Math.sin(a) * d;
    if (seaDist(x, z) < 45 || out.some(o => Math.hypot(o.x - x, o.z - z) < 60)) continue;
    out.push({ x, z, sea: 2 }); k++;
  }
  return out;
})();
