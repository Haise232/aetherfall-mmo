// Elementos de las habilidades y sus efectos (quemadura, ralentización, cadena, bonificación arcana).
// Reglas puras compartidas: el servidor las aplica (zone.ts) y el cliente las usa para textos, colores y efectos.
// Decisiones y cifras (primer ajuste, opinión de diseño): docs/adr/002-combate.md, sección «Habilidades y elementos».
// No importa nada del resto de shared (classes.ts importa de aquí) para evitar ciclos.

export type ElementId = "fire" | "frost" | "lightning" | "water" | "arcane" | "light" | "shadow" | "physical";

export interface ElementDef {
  name: string; // como se muestra («Fuego»)
  color: number; // color principal de sus efectos y del borde del icono
  glow: number; // color claro del núcleo (destellos)
  desc: string; // qué hace además del daño
}
export const ELEMENTS: Record<ElementId, ElementDef> = {
  fire: { name: "Fuego", color: 0xff6a1f, glow: 0xffd27a, desc: "Quema: 30 % más del golpe en 3 s (no se acumula, se renueva)." },
  frost: { name: "Escarcha", color: 0x7cc8ff, glow: 0xe6f6ff, desc: "Ralentiza un 40 % a las criaturas durante 3 s (si además congela, al descongelarse)." },
  lightning: { name: "Rayo", color: 0x9fb4ff, glow: 0xf4f6ff, desc: "Salta a 2 enemigos más a menos de 6 m con el 60 % del daño." },
  water: { name: "Agua", color: 0x3c8fc4, glow: 0xbfe5ff, desc: "Empapa y ralentiza un 40 % a las criaturas durante 3 s: las olas golpean y desestabilizan." },
  arcane: { name: "Arcano", color: 0xb36bff, glow: 0xf0dcff, desc: "+15 % de daño a objetivos quemados, ralentizados o aturdidos." },
  light: { name: "Luz", color: 0xffd36a, glow: 0xfff6da, desc: "Luz sagrada: cura y deslumbra." },
  shadow: { name: "Sombra", color: 0x6a5a8f, glow: 0xcfc4ff, desc: "Golpe desde las sombras." },
  physical: { name: "Físico", color: 0xd9cdb4, glow: 0xfff2d0, desc: "Acero y fuerza bruta." },
};
export const elementOf = (sk: { element?: ElementId } | undefined): ElementId => sk?.element ?? "physical";

/** Quemadura: `ticks` golpes cada `every` s que suman `frac` del golpe que la causó. Renovar reinicia la cuenta. */
export const BURN = { ticks: 3, every: 1, frac: 0.3 };
/** Daño de cada tic de quemadura a partir del golpe que la causó. */
export const burnTickDmg = (hit: number) => Math.max(1, Math.round((hit * BURN.frac) / BURN.ticks));
/** Ralentización de la escarcha (criaturas): velocidad × `mult` durante `dur` s; el tiempo no corre mientras está aturdida. */
export const SLOW = { mult: 0.6, dur: 3 };
/** Cadena del rayo: salta `jumps` veces al enemigo más cercano a menos de `range` m del último, con `frac` del daño. */
export const CHAIN = { jumps: 2, range: 6, frac: 0.6 };
/** Arcano: multiplicador de daño contra objetivos con estado (quemado, ralentizado o aturdido). */
export const ARCANE_BONUS = 1.15;

/** Estado visible en el snapshot (`EntityState.fx`, máscara de bits). */
export const FX_BURN = 1, FX_SLOW = 2;

/**
 * Objetivos de la cadena: desde `first`, salta al candidato más cercano (a ≤ range m del último alcanzado) que no se
 * haya alcanzado ya, hasta `jumps` veces. Devuelve los ids en orden (sin repetir ni incluir a `first`).
 */
export function chainTargets(first: { id: number; x: number; z: number }, cands: Iterable<{ id: number; x: number; z: number }>, jumps = CHAIN.jumps, range = CHAIN.range): number[] {
  const pool = [...cands].filter(c => c.id !== first.id), out: number[] = [], used = new Set<number>([first.id]);
  let cur = first;
  for (let j = 0; j < jumps; j++) {
    let best: { id: number; x: number; z: number } | undefined, bd = range;
    for (const c of pool) { if (used.has(c.id)) continue; const d = Math.hypot(c.x - cur.x, c.z - cur.z); if (d <= bd) { bd = d; best = c; } }
    if (!best) break;
    used.add(best.id); out.push(best.id); cur = best;
  }
  return out;
}
