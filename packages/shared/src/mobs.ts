// Enemigos de fuera de la muralla: un tipo por zona y por nivel (los lobos rodean la ciudad; cuanto más lejos y
// más al norte, más peligro). Datos puros: el servidor los usa para simular y el cliente para dibujar y avisar.
import { DRAGON_LAIR, FIELDS, LAKE, MOB_SPAWNS, MOB_ZONES, WINDMILLS, WORLD_HALF, SAFE_R, inSafeZone, inWater, resolveCollisions } from "./world";
import { ISLE_MOB_ZONES } from "./isles";
import { HIGHLAND_MOB_ZONES } from "./deepforge";
import { LOOT_WOLF, type LootEntry } from "./items";
import type { TeleShape } from "./combat";

export type MobId = "wolf" | "boar" | "spider" | "bandit" | "skeleton" | "troll" | "skeleton_minion" | "skeleton_rogue" | "skeleton_mage";

export interface MobDef {
  id: MobId;
  name: string; // nombre que se ve sobre la criatura
  plural: string; // para avisos ("Jabalíes")
  level: number;
  hp: number; damage: number; speed: number; range: number; cooldown: number; // ataque cuerpo a cuerpo
  aggro: number; leash: number; respawnSec: number; // distancia a la que ataca, hasta dónde persigue y reaparición
  radius: number; // tamaño para las colisiones
  xp: number; // experiencia al matarlo
  skin?: true; // se puede desollar (oficio de peletero)
  loot: LootEntry[];
  /** Ataque fuerte anunciado (ver docs/adr-002-combate.md): se prepara `wind` s con la zona marcada en el suelo y pega ×mult a
   * quien siga dentro. at: "self" la zona sale de la criatura (línea y cono hacia el objetivo, círculo a su alrededor) o
   * "target" círculo donde estaba el objetivo. trigger: distancia máx. al objetivo para empezarlo. dash: tras el golpe
   * recorre la línea (salto del lobo, embestida del jabalí). */
  special: { name: string; shape: TeleShape; at: "self" | "target"; wind: number; cd: number; mult: number; r: number; len?: number; a?: number; trigger: number; dash?: true };
  /** Huye hacia su punto de aparición unos segundos con la vida por debajo de esta fracción (una vez por vida). */
  flee?: number;
  /** Mantiene la distancia: se acerca hasta `max` y retrocede si estás a menos de `min` (ataca de lejos). */
  kite?: { min: number; max: number };
  /** Zona donde viven: centro, radio y cuántos hay. */
  zone: { x: number; z: number; r: number; count: number; label: string };
}

export const MOBS: Record<MobId, MobDef> = {
  wolf: {
    id: "wolf", name: "Lobo", plural: "Lobos", level: 1, hp: 50, damage: 6, speed: 3, range: 1.8, cooldown: 1.5, aggro: 10, leash: 18, respawnSec: 13,
    radius: 0.6, xp: 20, skin: true, loot: LOOT_WOLF, flee: 0.2,
    special: { name: "Salto a la yugular", shape: "line", at: "self", wind: 0.8, cd: 7, mult: 2, r: 0.9, len: 6, trigger: 6, dash: true }, zone: { x: 0, z: 0, r: 0, count: 22, label: "alrededor de la muralla" },
  },
  boar: {
    id: "boar", name: "Jabalí", plural: "Jabalíes", level: 3, hp: 90, damage: 9, speed: 3.4, range: 1.9, cooldown: 1.6, aggro: 8, leash: 16, respawnSec: 18,
    radius: 0.7, xp: 35, skin: true,
    special: { name: "Embestida", shape: "line", at: "self", wind: 1.1, cd: 9, mult: 2.2, r: 1.1, len: 10, trigger: 9, dash: true }, zone: { ...MOB_ZONES.boar, count: 7, label: "entre los campos del sureste" },
    loot: [{ item: "boar_tusk", chance: 0.6, min: 1, max: 2 }, { item: "thick_hide", chance: 0.25, min: 1, max: 1 }, { item: "leather_armor", chance: 0.08, min: 1, max: 1 }, { item: "rusty_sword", chance: 0.05, min: 1, max: 1 }],
  },
  spider: {
    id: "spider", name: "Araña gigante", plural: "Arañas gigantes", level: 5, hp: 120, damage: 10, speed: 4, range: 8, cooldown: 1.6, aggro: 11, leash: 18, respawnSec: 21,
    radius: 0.9, xp: 55, kite: { min: 4.5, max: 7.5 },
    special: { name: "Escupitajo de veneno", shape: "circle", at: "target", wind: 1, cd: 7, mult: 2, r: 2.2, trigger: 12 }, zone: { ...MOB_ZONES.spider, count: 8, label: "en el bosque del este" },
    loot: [{ item: "spider_silk", chance: 0.65, min: 1, max: 3 }, { item: "venom_sac", chance: 0.25, min: 1, max: 1 }, { item: "iron_armor", chance: 0.05, min: 1, max: 1 }, { item: "steel_sword", chance: 0.03, min: 1, max: 1 }],
  },
  bandit: {
    id: "bandit", name: "Bandido", plural: "Bandidos", level: 7, hp: 170, damage: 15, speed: 3.4, range: 2.1, cooldown: 1.4, aggro: 12, leash: 20, respawnSec: 26,
    radius: 0.5, xp: 80, flee: 0.2,
    special: { name: "Tajo amplio", shape: "cone", at: "self", wind: 0.9, cd: 8, mult: 2.2, r: 4, a: 0.75, trigger: 3.5 }, zone: { ...MOB_ZONES.bandit, count: 6, label: "en su campamento del suroeste" },
    loot: [{ item: "bandit_badge", chance: 0.55, min: 1, max: 1 }, { item: "steel_sword", chance: 0.08, min: 1, max: 1 }, { item: "chainmail", chance: 0.07, min: 1, max: 1 }, { item: "iron_armor", chance: 0.1, min: 1, max: 1 }],
  },
  skeleton: {
    id: "skeleton", name: "Esqueleto", plural: "Esqueletos", level: 9, hp: 230, damage: 18, speed: 2.8, range: 2.1, cooldown: 1.5, aggro: 12, leash: 20, respawnSec: 29,
    radius: 0.5, xp: 110,
    special: { name: "Golpe pesado", shape: "circle", at: "target", wind: 1, cd: 7, mult: 2.5, r: 1.6, trigger: 3 }, zone: { ...MOB_ZONES.skeleton, count: 8, label: "en las ruinas del noreste" },
    loot: [{ item: "ancient_bone", chance: 0.65, min: 1, max: 2 }, { item: "chainmail", chance: 0.08, min: 1, max: 1 }, { item: "war_axe", chance: 0.04, min: 1, max: 1 }],
  },
  troll: {
    id: "troll", name: "Trol de las rocas", plural: "Troles de las rocas", level: 12, hp: 420, damage: 28, speed: 2.6, range: 2.8, cooldown: 2.2, aggro: 10, leash: 20, respawnSec: 45,
    radius: 1.2, xp: 180,
    special: { name: "Pisotón", shape: "circle", at: "self", wind: 1.2, cd: 10, mult: 2.2, r: 5, trigger: 4.5 }, zone: { ...MOB_ZONES.troll, count: 4, label: "al norte, detrás del castillo" },
    loot: [{ item: "stone_heart", chance: 0.5, min: 1, max: 1 }, { item: "plate_armor", chance: 0.07, min: 1, max: 1 }, { item: "war_axe", chance: 0.08, min: 1, max: 1 }],
  },
  // ---- KayKit Skeletons 1.1: comparten las ruinas del noreste y las de las Cumbres con el guerrero (mismo claro) ----
  skeleton_minion: {
    id: "skeleton_minion", name: "Esbirro esquelético", plural: "Esbirros esqueléticos", level: 7, hp: 120, damage: 11, speed: 3.3, range: 1.8, cooldown: 1.1, aggro: 13, leash: 22, respawnSec: 20,
    radius: 0.45, xp: 60,
    special: { name: "Acometida", shape: "line", at: "self", wind: 0.7, cd: 6, mult: 1.8, r: 0.8, len: 4, trigger: 4, dash: true }, zone: { ...MOB_ZONES.skeleton, count: 5, label: "en las ruinas del noreste" },
    loot: [{ item: "ancient_bone", chance: 0.5, min: 1, max: 1 }],
  },
  skeleton_rogue: {
    id: "skeleton_rogue", name: "Esqueleto acechador", plural: "Esqueletos acechadores", level: 10, hp: 200, damage: 22, speed: 3.6, range: 1.9, cooldown: 1, aggro: 14, leash: 24, respawnSec: 32,
    radius: 0.45, xp: 125, flee: 0.2,
    special: { name: "Tajo doble", shape: "cone", at: "self", wind: 0.8, cd: 7, mult: 2.2, r: 2.8, a: 1.2, trigger: 2.6 }, zone: { ...MOB_ZONES.skeleton, count: 3, label: "en las ruinas del noreste" },
    loot: [{ item: "ancient_bone", chance: 0.6, min: 1, max: 2 }, { item: "chainmail", chance: 0.06, min: 1, max: 1 }],
  },
  skeleton_mage: {
    id: "skeleton_mage", name: "Esqueleto hechicero", plural: "Esqueletos hechiceros", level: 11, hp: 170, damage: 20, speed: 2.6, range: 9, cooldown: 2, aggro: 15, leash: 22, respawnSec: 36,
    radius: 0.5, xp: 150, kite: { min: 5, max: 8.5 },
    special: { name: "Llama fatua", shape: "circle", at: "target", wind: 1.3, cd: 8, mult: 2.4, r: 2.2, trigger: 10 }, zone: { ...MOB_ZONES.skeleton, count: 3, label: "en las ruinas del noreste" },
    loot: [{ item: "ancient_bone", chance: 0.6, min: 1, max: 2 }, { item: "war_axe", chance: 0.03, min: 1, max: 1 }],
  },
};
export const MOB_IDS = Object.keys(MOBS) as MobId[];
export const mobOf = (id?: string): MobDef => MOBS[(id && id in MOBS ? id : "wolf") as MobId];

/** Distancia mínima entre dos puntos de aparición de criaturas (m). */
export const MOB_SPACING = 5.5;
/** Puntos de aparición de cada tipo: los lobos en el anillo de siempre; el resto repartidos por su zona sin pisar agua, campos ni obstáculos. */
function zoneSpawns(def: MobDef, zone: { x: number; z: number; r: number; count: number } = def.zone, seed = def.level * 7919 + 13, east = false): { x: number; z: number }[] {
  if (def.id === "wolf" && !east) return MOB_SPAWNS.slice(0, def.zone.count);
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < 400 && out.length < zone.count; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * zone.r, x = zone.x + Math.cos(a) * d, z = zone.z + Math.sin(a) * d;
    if ((!east && Math.abs(x) > WORLD_HALF - 5) || (!east && Math.abs(z) > WORLD_HALF - 5) || Math.hypot(x, z) < SAFE_R + 6 || inWater(x, z) || inSafeZone(x, z)) continue;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 4 || Math.hypot(x - DRAGON_LAIR.x, z - DRAGON_LAIR.z) < DRAGON_LAIR.r + 8) continue;
    if (FIELDS.some(f => x > f.x0 - 2 && x < f.x1 + 2 && z > f.z0 - 2 && z < f.z1 + 2) || WINDMILLS.some(w => Math.hypot(x - w.x, z - w.z) < 9)) continue;
    const [cx, cz] = resolveCollisions(x, z, def.radius + 0.3);
    if (Math.hypot(cx - x, cz - z) > 0.01 || out.some(o => Math.hypot(o.x - x, o.z - z) < MOB_SPACING)) continue;
    out.push({ x, z });
  }
  return out;
}
export const MOB_SPAWN_POINTS: Record<MobId, { x: number; z: number }[]> = Object.fromEntries(MOB_IDS.map(id => [id, zoneSpawns(MOBS[id])])) as Record<MobId, { x: number; z: number }[]>;
// Tierras altas del este: más esqueletos y troles, en sus propias zonas (se añaden al final).
for (const [id, z] of Object.entries(HIGHLAND_MOB_ZONES) as [MobId, (typeof HIGHLAND_MOB_ZONES)[keyof typeof HIGHLAND_MOB_ZONES]][])
  MOB_SPAWN_POINTS[id].push(...zoneSpawns(MOBS[id], z, MOBS[id].level * 104729 + 7, true));
// Aldamar: jabalíes y arañas en el continente, contrabandistas en el Islote del Naufragio y ahogados en la Tortuga.
for (const [id, z] of Object.entries(ISLE_MOB_ZONES) as [MobId, (typeof ISLE_MOB_ZONES)[keyof typeof ISLE_MOB_ZONES]][])
  MOB_SPAWN_POINTS[id].push(...zoneSpawns(MOBS[id], z, MOBS[id].level * 7121 + 31, true));
