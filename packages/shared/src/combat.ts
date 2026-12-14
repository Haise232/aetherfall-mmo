// Reglas de combate compartidas: esquiva (rodada), combo del auto-ataque y forma de los ataques anunciados.
// Cliente (predicción) y servidor (autoridad) usan las mismas funciones. Números: primer ajuste (ver docs/adr-002-combate.md).
import { resolveCollisions } from "./world";

/** Esquiva: `dist` m en `dur` s (curva que frena al final), invulnerable a golpes los primeros `iframes` s, recarga `cd` s. */
export const DODGE = { dist: 5, dur: 0.35, iframes: 0.3, cd: 4 };
/** Combo del auto-ataque: el `hits`.º golpe seguido al mismo objetivo pega `mult` y empuja `push` m. Se rompe si te mueves con
 * WASD más de `moveTol` s entre golpes o si pasan `gap` s sin golpear. */
/** Combate entre jugadores: solo si los dos llevan el modo PvP (/pvp) y ninguno está en zona segura. El daño entre
 * jugadores se reduce (`dmgMult`), y para quitarse el modo hay que llevar `offAfter` s sin golpear ni recibir golpes de
 * otro jugador (no sirve para escapar a mitad de pelea). Matar a otro jugador no da recompensa. */
export const PVP = { dmgMult: 0.6, offAfter: 10 };
export const COMBO = { hits: 3, mult: 1.5, push: 1.2, moveTol: 0.5, gap: 2.5 };

/** Fracción del recorrido de la rodada hecha a los `t` s (sale rápido y frena: 1 − (1 − u)²). */
export function dodgeFrac(t: number): number {
  const u = Math.max(0, Math.min(1, t / DODGE.dur));
  return 1 - (1 - u) * (1 - u);
}
/** Avanza una rodada de t0 a t1 (s) en la dirección unitaria (dx, dz) con colisiones, a pasos cortos (no atraviesa muros). */
export function dodgeStep(x: number, z: number, dx: number, dz: number, t0: number, t1: number, y = 0): [number, number] {
  let d = (dodgeFrac(t1) - dodgeFrac(t0)) * DODGE.dist;
  while (d > 1e-6) {
    const s = Math.min(0.3, d); d -= s;
    [x, z] = resolveCollisions(x + dx * s, z + dz * s, 0.4, y);
  }
  return [x, z];
}

export type TeleShape = "line" | "circle" | "cone";
/** Zona de un ataque anunciado ya colocada en el mundo. line: de (x, z) hacia ry, largo len y medio ancho r · circle: centro
 * (x, z) y radio r · cone: vértice (x, z), hacia ry, radio r y medio ángulo a. */
export interface TeleZone { shape: TeleShape; x: number; z: number; ry: number; r: number; len?: number; a?: number }
/** ¿El punto (px, pz) con radio `rad` está dentro de la zona? */
export function inTeleZone(z: TeleZone, px: number, pz: number, rad = 0.4): boolean {
  const dx = px - z.x, dz = pz - z.z;
  if (z.shape === "circle") return Math.hypot(dx, dz) <= z.r + rad;
  const fx = Math.sin(z.ry), fz = Math.cos(z.ry);
  const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
  if (z.shape === "line") return along >= -rad && along <= (z.len ?? 0) + rad && side <= z.r + rad;
  const d = Math.hypot(dx, dz);
  if (d > z.r + rad) return false;
  if (d < 1) return true; // pegado al vértice
  return Math.abs(Math.atan2(side, along)) <= (z.a ?? 0.6) + Math.asin(Math.min(1, rad / d));
}
