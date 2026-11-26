// Viajes: las "puertas" que llevan de un sitio a otro del mundo: los portales mágicos (en la Sala de los Portales del
// castillo de Valdoria y los de vuelta en cada ciudad) y la escalera de la Bocamina que baja a Forjahonda.
// Datos compartidos: el servidor decide el salto (al pisar la zona de la puerta) y el cliente dibuja el portal y el fundido.
import { BOCAMINA, CAVERN, DEEP_STAIRS, TUNNEL } from "./deepforge";
import { PORT_PLAZA } from "./isles";
import { CASTLE_PORTALS } from "./castleRooms";

export type GateKind = "portal" | "stairs";
export interface TravelGate {
  id: string; kind: GateKind;
  /** Rótulo sobre el portal y aviso al cruzarlo. */
  name: string; to: string;
  /** Centro del umbral y hacia dónde mira (de dentro afuera: por ahí se entra). Zona: |lado| < hw y 0 ≤ delante < hd. */
  x: number; z: number; ry: number; hw: number; hd: number;
  /** Cota del suelo de la puerta; por defecto 0 (todas están a ras de suelo; se deja para puertas en alto). */
  y?: number;
  /** Llegada (fuera de cualquier otra zona), su cota y hacia dónde mira el viajero al llegar. */
  dest: { x: number; z: number; ry: number; y?: number };
  color: number;
}
const fwd = (ry: number, d: number) => ({ x: Math.sin(ry) * d, z: Math.cos(ry) * d });

/** Portales de la Sala de los Portales (ala este del castillo): en su muro norte, mirando a la puerta. */
const P_DEEP = { x: CASTLE_PORTALS[0].x, z: CASTLE_PORTALS[0].z, face: CASTLE_PORTALS[0].ry }, P_ISLES = { x: CASTLE_PORTALS[1].x, z: CASTLE_PORTALS[1].z, face: CASTLE_PORTALS[1].ry };
/** Portal de vuelta en Forjahonda: en la plaza de llegada, junto a la pared norte de la galería. */
export const DEEP_PORTAL = { x: TUNNEL.x1 - 6, z: CAVERN.z - TUNNEL.hw + 0.9, ry: 0 } as const;
/** Portal de vuelta en Puerto Escama: en el borde norte de la Plaza del Ancla, mirando a la plaza. */
export const PORT_PORTAL = { x: PORT_PLAZA.x, z: PORT_PLAZA.z - PORT_PLAZA.r - 1.5, ry: 0 } as const;

const arrive = (p: { x: number; z: number; ry: number }, d: number, y?: number) => { const o = fwd(p.ry, d); return { x: p.x + o.x, z: p.z + o.z, ry: p.ry, y }; };

export const TRAVEL_GATES: TravelGate[] = [
  { id: "castle_deep", kind: "portal", name: "Portal a Forjahonda", to: "Forjahonda", x: P_DEEP.x, z: P_DEEP.z, ry: P_DEEP.face, hw: 1.0, hd: 0.7, dest: arrive(DEEP_PORTAL, 3), color: 0xff8a3a },
  { id: "castle_isles", kind: "portal", name: "Portal a Puerto Escama", to: "Puerto Escama", x: P_ISLES.x, z: P_ISLES.z, ry: P_ISLES.face, hw: 1.0, hd: 0.7, dest: arrive(PORT_PORTAL, 3), color: 0x3ad6ff },
  { id: "deep_castle", kind: "portal", name: "Portal a Valdoria", to: "la Sala de los Portales de Valdoria", ...DEEP_PORTAL, hw: 1.0, hd: 0.7, dest: arrive({ x: P_DEEP.x, z: P_DEEP.z, ry: P_DEEP.face }, 2.6), color: 0xb98cff },
  { id: "port_castle", kind: "portal", name: "Portal a Valdoria", to: "la Sala de los Portales de Valdoria", ...PORT_PORTAL, hw: 1.0, hd: 0.7, dest: arrive({ x: P_ISLES.x, z: P_ISLES.z, ry: P_ISLES.face }, 2.6), color: 0xb98cff },
  // la Bocamina: bajar la escalera (superficie) y subirla (al pie, bajo tierra)
  { id: "mine_down", kind: "stairs", name: "Bocamina", to: "Forjahonda", x: BOCAMINA.x, z: BOCAMINA.z, ry: BOCAMINA.ry, hw: BOCAMINA.hw - 0.4, hd: 1.3,
    dest: { x: DEEP_STAIRS.x0 + DEEP_STAIRS.len + 4, z: CAVERN.z, ry: Math.PI / 2 }, color: 0xffb45a },
  { id: "mine_up", kind: "stairs", name: "Escalera a la superficie", to: "las Cumbres de Hierro", x: DEEP_STAIRS.x0 + DEEP_STAIRS.len, z: CAVERN.z, ry: Math.PI / 2, hw: TUNNEL.hw - 0.3, hd: 1.3,
    dest: arrive(BOCAMINA, 4.5), color: 0xffb45a },
];
export const gateOf = (id: string | undefined) => TRAVEL_GATES.find(g => g.id === id);
/** Puerta en cuya zona está (x, z) a la altura y (cerca de la cota de la puerta: se puede llegar volando bajo), si hay alguna. */
export function gateAt(x: number, z: number, y = 0): TravelGate | undefined {
  for (const g of TRAVEL_GATES) {
    const dx = x - g.x, dz = z - g.z;
    if (dx * dx + dz * dz > 16 || y < (g.y ?? 0) - 0.5 || y > (g.y ?? 0) + 2.5) continue;
    const f = dx * Math.sin(g.ry) + dz * Math.cos(g.ry), s = dx * Math.cos(g.ry) - dz * Math.sin(g.ry);
    if (Math.abs(s) < g.hw && f >= -0.2 && f < g.hd) return g;
  }
  return undefined;
}
/** Segundos sin poder volver a cruzar una puerta tras un viaje (que no rebote). */
export const TRAVEL_COOLDOWN = 2;
