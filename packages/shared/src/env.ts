// Entorno que reacciona a las habilidades: qué marca deja cada una en el suelo y qué árboles derriba o quema.
// Lo de los árboles lo decide el servidor (cambia las colisiones: `TREE_COLLIDERS[i].off`) y viaja en el snapshot
// (`felled`) y en el evento `fell`; las marcas del suelo, la hierba y los daños en muros son solo presentación y
// el cliente los saca del evento `cast` con estas mismas reglas (todos ven lo mismo).
import type { SkillDef } from "./classes";
import { elementOf } from "./elements";
import { epicRadius } from "./epic";
import { TREES, TREE_COLLIDERS } from "./world";

/** Huella en el suelo: quemadura, escarcha, cráter, chamuscado de rayo, charco, runas de luz, flechas clavadas. */
export type EnvMark = "scorch" | "frost" | "crater" | "shock" | "wet" | "holy" | "arrows";
/** 1: derriba (golpe o ola) · 2: quema y derriba carbonizado. */
export type FellHow = 1 | 2;
export interface EnvImpact {
  mark: EnvMark | null;
  /** Radio de la marca (m). */
  r: number;
  /** Árboles: 0 nada; si no, cómo caen y hasta qué fracción del radio llega. */
  fell: 0 | FellHow; fellR: number;
  /** 0..1: fuerza contra muros y estructuras cercanas (cascotes, grietas). 0 = no les hace nada. */
  power: number;
  /** Agujeros en el suelo: cuántos, radio y hondura (m). n = 1 va en el centro; si hay más, se reparten por el área. */
  holes?: { n: number; r: number; d: number };
}
/** Segundos que tarda en volver a crecer un árbol derribado. */
export const TREE_REGROW_SEC = 240;

/** Lo que una habilidad de área le hace al entorno alrededor de su centro. */
export function envOfArea(sk: SkillDef): EnvImpact {
  const r = epicRadius(sk) || sk.radius || 0, el = elementOf(sk), mult = sk.mult ?? 1, ult = r >= 7;
  const none: EnvImpact = { mark: null, r: 0, fell: 0, fellR: 0, power: 0 };
  if (sk.kind !== "aoe" || r <= 0) return none;
  const power = Math.min(1, (mult * r) / 22);
  switch (el) {
    case "fire": return { mark: "scorch", r: r * 0.85, fell: mult >= 1.3 ? 2 : 0, fellR: r * 0.8, power: power * 0.8, holes: ult && mult >= 2 ? { n: 5, r: 1.05, d: 0.6 } : undefined }; // meteoros: un hoyo por roca
    case "frost": return { mark: "frost", r: r * 0.9, fell: 0, fellR: 0, power: power * 0.4 };
    case "lightning": return { mark: "shock", r: r * 0.7, fell: ult ? 2 : 0, fellR: r * 0.6, power, holes: ult ? { n: 3, r: 0.75, d: 0.4 } : undefined };
    case "water": return { mark: "wet", r: r * 0.9, fell: ult ? 1 : 0, fellR: r * 0.7, power: power * 0.7 };
    case "light": return { mark: "holy", r: r * 0.7, fell: 0, fellR: 0, power: power * 0.3 };
    case "physical":
      if (sk.vfx === "slam") return { mark: "crater", r: Math.min(5, r * 0.75), fell: 1, fellR: r * 0.7, power, holes: mult >= 1.5 ? { n: 1, r: Math.min(3.4, r * 0.5), d: Math.min(1, r * 0.16) } : undefined };
      if (/Ranged_Bow|Throw/.test(sk.anim)) return { mark: "arrows", r: r * 0.85, fell: 0, fellR: 0, power: power * 0.25 };
      return { mark: null, r: 0, fell: 0, fellR: 0, power: power * 0.5 };
    default: return none;
  }
}
/** Marca pequeña donde impacta una habilidad dirigida (flecha ígnea, lanza de hielo, trueno...). */
export function envOfStrike(sk: SkillDef): EnvImpact | null {
  if (sk.kind !== "strike") return null;
  const el = elementOf(sk), mult = sk.mult ?? 1;
  const mark: EnvMark | null = el === "fire" ? "scorch" : el === "frost" ? "frost" : el === "lightning" ? "shock" : el === "water" ? "wet" : null;
  return mark ? { mark, r: 0.9 + mult * 0.5, fell: 0, fellR: 0, power: 0 } : null;
}

// Rejilla de árboles para buscar rápido los que caen dentro de un área.
const CELL = 16, grid = new Map<string, number[]>();
TREES.forEach((t, i) => { const k = Math.floor(t.x / CELL) + "," + Math.floor(t.z / CELL); const a = grid.get(k); if (a) a.push(i); else grid.set(k, [i]); });
/** Índices de TREES dentro del círculo (x, z, r), de pie (sin contar los ya derribados). */
export function treesIn(x: number, z: number, r: number): number[] {
  const out: number[] = [];
  for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
    for (const i of grid.get(ix + "," + iz) ?? []) { const t = TREES[i]!; if (!TREE_COLLIDERS[i]!.off && (t.x - x) ** 2 + (t.z - z) ** 2 <= r * r) out.push(i); }
  }
  return out;
}
/** Marca un árbol como derribado (o de pie otra vez): su colisión deja de contar. Lo usan servidor y predicción. */
export function setTreeDown(i: number, down: boolean) { const c = TREE_COLLIDERS[i]; if (c) c.off = down; }
