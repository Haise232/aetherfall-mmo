// Recolección: cada oficio recoge un recurso del mundo. Datos y reglas puras, compartidas por cliente y servidor.
import { CITY_R, FIELDS, LAKE, MOB_SPAWNS, ROAD_W, ROCKS, TREES, WINDMILLS, WORLD_HALF, inWater, seededRandom } from "./world";
import { BOCAMINA_HILL, BOCAMINA, CAVERN, HIGHLANDS_X, WORLD_EAST, eastRoadDist } from "./deepforge";
import { CITY_NODES, LANDS, SEA_FISH, coastDist, isleFeatureNear, landAt } from "./isles";
import type { JobId } from "./quests";
import { RARITIES, withRarity } from "./items";

export type GatherKind = "fish" | "ore" | "herb" | "skin";

export interface GatherDef {
  job: JobId;
  /** Segundos de faena a nivel 1 (bajan con el nivel del oficio). En la pesca marcan la espera hasta la picada. */
  time: number;
  /** Distancia máxima al punto (desde la orilla, en la pesca). */
  range: number;
  /** Segundos que tarda el punto en volver a estar disponible. */
  respawn: number;
  verb: string; doing: string; place: string;
  /** Aviso cuando el punto está agotado. */
  empty: string;
}

export const GATHER: Record<GatherKind, GatherDef> = {
  fish: { job: "fisher", time: 4.5, range: 8, respawn: 25, verb: "Pescar", doing: "Pescando", place: "banco de peces", empty: "Este banco de peces está agotado. Vuelve más tarde." },
  ore: { job: "miner", time: 3.5, range: 3.4, respawn: 45, verb: "Picar", doing: "Picando", place: "veta de mineral", empty: "Esta veta está agotada. Vuelve más tarde." },
  herb: { job: "gatherer", time: 2.6, range: 2.8, respawn: 30, verb: "Recoger", doing: "Recogiendo", place: "mata de hierbas", empty: "Esta mata ya está recogida. Vuelve más tarde." },
  skin: { job: "tanner", time: 2.6, range: 3.0, respawn: 0, verb: "Desollar", doing: "Desollando", place: "lobo abatido", empty: "A este lobo ya lo han desollado." },
};
/** Herramienta que hace falta para cada faena. */
export const GATHER_TOOL: Record<GatherKind, string> = { fish: "fishing_rod", ore: "pickaxe", herb: "sickle", skin: "skinning_knife" };
/**
 * Cañas de pescar: cualquiera sirve para pescar; las mejores (tienda de Tobías en Puerto Escama) amplían la ventana de
 * la picada (`window` s más), acortan la espera (`bite` multiplica) y mejoran la rareza (`rarity` niveles de más).
 * Los bancos de altura (`sea: 2`) piden al menos tier 2. Se usa siempre la mejor que lleves en la mochila.
 */
export const RODS: Record<string, { tier: number; window: number; bite: number; rarity: number }> = {
  fishing_rod: { tier: 0, window: 0, bite: 1, rarity: 0 },
  ash_rod: { tier: 1, window: 0.15, bite: 0.85, rarity: 1 },
  deep_rod: { tier: 2, window: 0.3, bite: 0.72, rarity: 2 },
  leviathan_rod: { tier: 3, window: 0.45, bite: 0.6, rarity: 3 },
};
/** Mejor caña de la mochila (id), o undefined si no lleva ninguna. */
export function bestRod(inv: Record<string, number>): string | undefined {
  let best: string | undefined;
  for (const id in RODS) if ((inv[id] ?? 0) > 0 && (!best || RODS[id]!.tier > RODS[best]!.tier)) best = id;
  return best;
}
/** ¿Tiene la herramienta de esa faena? (para la pesca vale cualquier caña). */
export const hasTool = (kind: GatherKind, inv: Record<string, number>) => kind === "fish" ? !!bestRod(inv) : (inv[GATHER_TOOL[kind]] ?? 0) > 0;
export const DEEP_ROD_TIER = 2;
export const gatherOfJob = (job: string | undefined) => (Object.keys(GATHER) as GatherKind[]).find(k => GATHER[k].job === job);
/** Duración real de la faena según el nivel del oficio (un 5 % menos por nivel, hasta un 50 %). */
export const gatherTime = (kind: GatherKind, jobLevel: number) => GATHER[kind].time * Math.max(0.5, 1 - (jobLevel - 1) * 0.05);

/**
 * Pesca con picada (la decide el servidor). Tras lanzar (`cast` s) el pez pica al cabo de un tiempo al azar entre
 * `biteMin` y `biteMax` veces la duración de la faena (baja con el nivel). Desde la picada hay `window` s para tirar
 * (E o clic), más el ida y vuelta de la red que mide el cliente (hasta `maxLag` s) y un tick de margen.
 * Si aciertas, la captura tira la rareza como si tuvieras `rarityBonus` niveles más. Si tiras antes de la picada o no
 * tiras a tiempo, el pez se escapa: el personaje recoge el sedal (`reel` s) y vuelve a lanzar solo.
 */
export const FISHING = { cast: 1.2, reel: 0.7, biteMin: 0.45, biteMax: 1.0, window: 0.9, maxLag: 0.4, rarityBonus: 3 };
/** Segundos desde que empieza el lanzamiento hasta la picada (rand inyectable). */
export const fishBiteDelay = (jobLevel: number, rand = Math.random, rodBite = 1) =>
  FISHING.cast + gatherTime("fish", jobLevel) * rodBite * (FISHING.biteMin + rand() * (FISHING.biteMax - FISHING.biteMin));

/**
 * Ritmo de las faenas de hierbas y mineral: cada golpe dura `period` s y el impacto cae en la fase `hit`. Pulsar E
 * cuando el indicador pasa por la zona dorada [`zone0`, `zone1`] (con `tol` s de margen a cada lado) es un golpe
 * perfecto: la faena termina `bonus` s antes. Solo cuenta la primera pulsación de cada golpe (aporrear no sirve).
 */
export const RHYTHM = { period: 1.0, hit: 0.72, zone0: 0.62, zone1: 0.82, tol: 0.08, bonus: 0.35 };
export const hasRhythm = (kind: GatherKind | undefined): kind is "herb" | "ore" => kind === "herb" || kind === "ore";
/** Golpe (índice) y fase 0..1 de la faena a los `sec` segundos de empezar. */
export const rhythmAt = (sec: number) => { const c = Math.max(0, sec) / RHYTHM.period; return { n: Math.floor(c), ph: c - Math.floor(c) }; };

/** Botín: `chance` sube con el nivel del oficio (`perLevel`); `bonusAt`: a partir de ese nivel, una unidad más. */
export interface GatherLoot { item: string; chance: number; perLevel?: number; min: number; max: number; bonusAt?: number }
export const GATHER_LOOT: Record<GatherKind, GatherLoot[]> = {
  fish: [
    { item: "trout", chance: 0.9, min: 1, max: 1, bonusAt: 4 },
    { item: "carp", chance: 0.25, perLevel: 0.03, min: 1, max: 1 },
    { item: "golden_pike", chance: 0.03, perLevel: 0.01, min: 1, max: 1 },
  ],
  ore: [
    { item: "iron_ore", chance: 1, min: 1, max: 2, bonusAt: 4 },
    { item: "coal", chance: 0.5, perLevel: 0.03, min: 1, max: 1 },
    { item: "silver_nugget", chance: 0.05, perLevel: 0.015, min: 1, max: 1 },
  ],
  herb: [
    { item: "healing_herb", chance: 1, min: 1, max: 2, bonusAt: 4 },
    { item: "wild_berries", chance: 0.5, perLevel: 0.03, min: 1, max: 2 },
    { item: "moonflower", chance: 0.04, perLevel: 0.015, min: 1, max: 1 },
  ],
  skin: [
    { item: "wolf_pelt", chance: 1, min: 1, max: 2, bonusAt: 4 },
    { item: "thick_hide", chance: 0.15, perLevel: 0.03, min: 1, max: 1 },
    { item: "wolf_fang", chance: 0.3, min: 1, max: 1 },
  ],
};
/** Pesca de mar: 1 = bancos de costa, 2 = bancos de altura. */
export const SEA_LOOT: Record<1 | 2, GatherLoot[]> = {
  1: [
    { item: "sardine", chance: 0.9, min: 1, max: 2, bonusAt: 4 },
    { item: "sea_bream", chance: 0.3, perLevel: 0.03, min: 1, max: 1 },
    { item: "octopus", chance: 0.04, perLevel: 0.012, min: 1, max: 1 },
  ],
  2: [
    { item: "tuna", chance: 0.9, min: 1, max: 1, bonusAt: 5 },
    { item: "swordfish", chance: 0.22, perLevel: 0.025, min: 1, max: 1 },
    { item: "black_pearl", chance: 0.025, perLevel: 0.008, min: 1, max: 1 },
  ],
};
/** Objetos raros (dan más experiencia de oficio y se anuncian). */
export const RARE_GATHER = new Set(["golden_pike", "silver_nugget", "moonflower", "thick_hide", "octopus", "swordfish", "black_pearl"]);
export const GATHER_XP = 15, GATHER_RARE_XP = 25;

/**
 * Probabilidades de cada rareza (índices 1..4; el resto, común) según el nivel del oficio.
 * La legendaria solo aparece a partir del nivel 5.
 */
export function rarityChances(jobLevel: number): number[] {
  const L = Math.max(0, jobLevel - 1);
  return [0, Math.min(0.3, 0.15 + 0.015 * L), Math.min(0.14, 0.03 + 0.008 * L), Math.min(0.06, 0.004 + 0.003 * L), L >= 4 ? Math.min(0.025, 0.002 + 0.0015 * (L - 4)) : 0];
}
/** Rareza de un objeto recolectado. `rich`: riqueza del punto (1..3): a menudo garantiza al menos esa rareza. */
export function rollRarity(jobLevel: number, rich = 0, rand = Math.random): number {
  const ch = rarityChances(jobLevel), u = rand();
  let r = 0, acc = 0;
  for (let k = RARITIES.length - 1; k >= 1; k--) { acc += ch[k]! * (1 + rich * 0.8); if (u < acc) { r = k; break; } }
  if (rich > 0 && rand() < 0.6) r = Math.max(r, rich);
  return r;
}
/** Riqueza con la que reaparece un punto: casi siempre normal; a veces poco común, raro o épico (brilla de su color). */
export function rollRichness(rand = Math.random): number {
  const u = rand();
  return u < 0.02 ? 3 : u < 0.1 ? 2 : u < 0.3 ? 1 : 0;
}
/** Tira el botín de una faena (rand inyectable para pruebas). Cada objeto sale con su rareza. */
/** `rarityBonus`: niveles de oficio de más solo para la tirada de rareza (p. ej. una picada bien cobrada). */
export function rollGather(kind: GatherKind, jobLevel: number, rand = Math.random, rich = 0, rarityBonus = 0, sea?: 1 | 2) {
  const out: { item: string; qty: number; rarity: number }[] = [];
  for (const l of kind === "fish" && sea ? SEA_LOOT[sea] : GATHER_LOOT[kind]) {
    if (rand() >= Math.min(0.95, l.chance + (l.perLevel ?? 0) * (jobLevel - 1))) continue;
    const qty = l.min + Math.floor(rand() * (l.max - l.min + 1)) + (l.bonusAt && jobLevel >= l.bonusAt ? 1 : 0);
    const rarity = rollRarity(jobLevel + rarityBonus, rich, rand);
    out.push({ item: withRarity(l.item, rarity), qty, rarity });
  }
  return out;
}

/** Punto de recolección fijo (los lobos para desollar no son puntos: son sus cuerpos). */
export interface GatherNode { id: number; kind: Exclude<GatherKind, "skin">; x: number; z: number; sea?: 1 | 2 }

export const GATHER_NODES: GatherNode[] = (() => {
  const r = seededRandom(9001), out: GatherNode[] = [];
  const add = (kind: GatherNode["kind"], x: number, z: number, sea?: 1 | 2) => out.push({ id: out.length, kind, x, z, ...(sea ? { sea } : {}) });
  // bancos de peces repartidos por el lago, cerca de la orilla
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + 0.2; add("fish", LAKE.x + Math.cos(a) * (LAKE.r - 4), LAKE.z + Math.sin(a) * (LAKE.r - 4)); }
  const free = (x: number, z: number, m: number) =>
    Math.hypot(x, z) > CITY_R + 10 && Math.abs(x) < WORLD_HALF - 10 && Math.abs(z) < WORLD_HALF - 10 &&
    Math.hypot(x - LAKE.x, z - LAKE.z) > LAKE.r + 6 &&
    FIELDS.every(f => !(x > f.x0 - m && x < f.x1 + m && z > f.z0 - m && z < f.z1 + m)) &&
    WINDMILLS.every(w => Math.hypot(x - w.x, z - w.z) > 10) &&
    !(Math.abs(z) < ROAD_W / 2 + m && Math.abs(x) > CITY_R - 2) && !(Math.abs(x) < ROAD_W / 2 + m && z > CITY_R - 2) &&
    TREES.every(t => Math.hypot(x - t.x, z - t.z) > m + 0.8 * t.s) && ROCKS.every(p => Math.hypot(x - p.x, z - p.z) > m + 0.8) &&
    MOB_SPAWNS.every(p => Math.hypot(x - p.x, z - p.z) > 6) &&
    out.every(n => Math.hypot(x - n.x, z - n.z) > 14);
  const scatter = (kind: GatherNode["kind"], n: number, m: number) => {
    for (let i = 0, k = 0; i < 6000 && k < n; i++) {
      const x = (r() * 2 - 1) * WORLD_HALF, z = (r() * 2 - 1) * WORLD_HALF;
      if (free(x, z, m)) { add(kind, x, z); k++; }
    }
  };
  scatter("ore", 16, 2.2);
  scatter("herb", 24, 1.6);
  // Tierras del este (al final, para no cambiar los id de los de siempre): vetas por las cumbres y al pie de la montaña,
  // hierbas de montaña y, dentro de Forjahonda, las vetas ricas de la galería de la mina.
  const rr = seededRandom(9002);
  const freeEast = (x: number, z: number, m: number) =>
    x > HIGHLANDS_X + 8 && Math.abs(z) < WORLD_HALF - 10 && eastRoadDist(x, z) > ROAD_W / 2 + m + 2 &&
    Math.hypot(x - BOCAMINA_HILL.x, z - BOCAMINA_HILL.z) > BOCAMINA.r + 8 && x < WORLD_EAST - 8 &&
    TREES.every(t => Math.hypot(x - t.x, z - t.z) > m + 0.8 * t.s) && ROCKS.every(p => Math.hypot(x - p.x, z - p.z) > m + 0.4 + p.s * 0.6) &&
    out.every(n => Math.hypot(x - n.x, z - n.z) > 14);
  for (const [kind, n, m] of [["ore", 12, 2.2], ["herb", 8, 1.6]] as const)
    for (let i = 0, k = 0; i < 6000 && k < n; i++) {
      const x = HIGHLANDS_X + rr() * (WORLD_EAST - HIGHLANDS_X), z = (rr() * 2 - 1) * WORLD_HALF;
      if (freeEast(x, z, m)) { add(kind, x, z); k++; }
    }
  for (const [dx, dz] of [[53.5, 5.2], [53.5, -5.2], [47, 3], [47, -3]]) add("ore", CAVERN.x + dx!, CAVERN.z + dz!);
  // Aldamar: bancos de peces del mar (de costa y de altura), hierbas por las islas y vetas en las rocosas
  for (const f of SEA_FISH) add("fish", f.x, f.z, f.sea);
  const ri = seededRandom(9003);
  const freeIsle = (x: number, z: number, m: number) => {
    const l = landAt(x, z);
    return !!l && coastDist(l, x, z) < -4 && !isleFeatureNear(x, z, 3) && !inWater(x, z) &&
      out.every(n => Math.hypot(x - n.x, z - n.z) > 16) && m >= 0;
  };
  for (const [kind, n, lands] of [["herb", 12, LANDS], ["ore", 7, LANDS.filter(l => l.rocky || l.id === "main")]] as const)
    for (let i = 0, k = 0; i < 8000 && k < n; i++) {
      const l = lands[Math.floor(ri() * lands.length)]!, a = ri() * Math.PI * 2, d = Math.sqrt(ri()) * l.r * 0.85;
      const x = l.x + Math.cos(a) * d, z = l.z + Math.sin(a) * d;
      if (freeIsle(x, z, 0)) { add(kind, x, z); k++; }
    }
  // Puerto Escama: vetas en la cantera del Monte Vigía y hierbas en el Jardín Botánico (al final: no mueve ningún id)
  for (const n of CITY_NODES) add(n.kind, n.x, n.z);
  return out;
})();
