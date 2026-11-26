// Salas interiores del castillo de Valdoria (además del gran salón): dos alas huecas a los lados del patio, con la
// puerta al patio delantero. Ala este: la Sala de los Portales (los portales de viaje de travel.ts y el archimago);
// ala oeste: la Biblioteca Real. Datos compartidos: el servidor saca de aquí las colisiones (world.ts) y el cliente
// dibuja la sala y sus muebles con el mismo dato (world/castleRooms.ts). Sin dependencias.

export type RoomPropKind = "dais" | "shelf" | "table" | "desk" | "globe" | "lectern" | "brazier" | "hearth" | "statue" | "arch" | "chest" | "rug";
/** Mueble: caja (x, z) de w × d (w a lo largo de x salvo `ry` = ±π/2) y alto h. Las alfombras (`rug`) no chocan. */
export interface RoomProp { kind: RoomPropKind; x: number; z: number; w: number; d: number; h: number; ry?: number }
export interface CastleRoom {
  id: "portals" | "library"; name: string;
  /** Rectángulo exterior de los muros, alto de los muros y grosor. */
  x0: number; x1: number; z0: number; z1: number; h: number; wall: number;
  /** Puerta en el muro sur (z1): centro x, ancho y alto. */
  door: { x: number; w: number; h: number };
  wallColor: number; roofColor: number; floor: "runes" | "wood";
  props: RoomProp[];
}

const PORTALS_ROOM = { x0: 31, x1: 48.4, z0: -79, z1: -56 };
const LIB_ROOM = { x0: -48.4, x1: -31, z0: -79, z1: -56 };
const cx = (r: { x0: number; x1: number }) => (r.x0 + r.x1) / 2;

/** Estrado del orrery en el centro de la Sala de los Portales. */
export const PORTAL_DAIS = { x: cx(PORTALS_ROOM), z: -69, r: 1.7 } as const;
/** Umbrales de los portales de la sala: en el muro norte, mirando al sur (a la puerta). */
export const CASTLE_PORTALS = [{ x: cx(PORTALS_ROOM) - 4.6, z: PORTALS_ROOM.z0 + 2.0, ry: 0 }, { x: cx(PORTALS_ROOM) + 4.6, z: PORTALS_ROOM.z0 + 2.0, ry: 0 }] as const;

export const CASTLE_ROOMS: CastleRoom[] = [
  {
    id: "portals", name: "Sala de los Portales", ...PORTALS_ROOM, h: 10, wall: 1.0,
    door: { x: cx(PORTALS_ROOM), w: 3.6, h: 5.2 }, wallColor: 0xb8b0a0, roofColor: 0x2c3f7a, floor: "runes",
    props: [
      { kind: "dais", x: PORTAL_DAIS.x, z: PORTAL_DAIS.z, w: 3.4, d: 3.4, h: 0.6 },
      { kind: "arch", x: cx(PORTALS_ROOM), z: PORTALS_ROOM.z0 + 1.6, w: 2.6, d: 1.2, h: 5 }, // arco sellado entre los dos portales
      // braseros de cristal en las esquinas del estrado
      ...[-1, 1].flatMap(sx => [-1, 1].map(sz => ({ kind: "brazier" as const, x: PORTAL_DAIS.x + sx * 4, z: PORTAL_DAIS.z + sz * 3.4, w: 0.8, d: 0.8, h: 1.6 }))),
      // estanterías contra los muros este y oeste
      ...[-1, 1].flatMap(s => [-74.5, -69.5, -64.5].map(z => ({ kind: "shelf" as const, x: (s < 0 ? PORTALS_ROOM.x0 + 1.0 : PORTALS_ROOM.x1 - 1.0) + s * 0.05, z, w: 0.7, d: 3.4, h: 3.4 }))),
      { kind: "statue", x: PORTALS_ROOM.x0 + 2.2, z: -60.2, w: 1.4, d: 1.4, h: 4.2 }, { kind: "statue", x: PORTALS_ROOM.x1 - 2.2, z: -60.2, w: 1.4, d: 1.4, h: 4.2 },
      { kind: "rug", x: cx(PORTALS_ROOM), z: -62, w: 2.6, d: 9.5, h: 0 },
      { kind: "chest", x: PORTALS_ROOM.x1 - 1.3, z: -77.2, w: 1.4, d: 0.9, h: 0.9 },
    ],
  },
  {
    id: "library", name: "Biblioteca Real", ...LIB_ROOM, h: 10, wall: 1.0,
    door: { x: cx(LIB_ROOM), w: 3.6, h: 5.2 }, wallColor: 0xc4b89c, roofColor: 0x7a2f3a, floor: "wood",
    props: [
      // dos hileras de estanterías dobles a los lados del pasillo central, y más contra los muros
      ...[-1, 1].flatMap(s => [-75, -71, -67].map(z => ({ kind: "shelf" as const, x: cx(LIB_ROOM) + s * 4.6, z, w: 4.4, d: 1.0, h: 3.6 }))),
      ...[-1, 1].flatMap(s => [-74, -68, -62.5].map(z => ({ kind: "shelf" as const, x: (s < 0 ? LIB_ROOM.x0 + 1.0 : LIB_ROOM.x1 - 1.0), z, w: 0.7, d: 3.6, h: 3.8 }))),
      { kind: "hearth", x: cx(LIB_ROOM), z: LIB_ROOM.z0 + 1.6, w: 3.2, d: 1.2, h: 3.4 },
      { kind: "table", x: cx(LIB_ROOM), z: -72.5, w: 2.2, d: 4.2, h: 0.9 },
      { kind: "table", x: cx(LIB_ROOM) - 3.6, z: -61.5, w: 3.2, d: 1.6, h: 0.9 },
      { kind: "globe", x: cx(LIB_ROOM) + 3.4, z: -62, w: 1.2, d: 1.2, h: 1.6 },
      { kind: "lectern", x: cx(LIB_ROOM), z: -66.2, w: 0.8, d: 0.8, h: 1.3 },
      { kind: "desk", x: LIB_ROOM.x1 - 3.4, z: -58.6, w: 2.6, d: 1.1, h: 1.0 }, // mostrador de la archivera, junto a la puerta
      { kind: "rug", x: cx(LIB_ROOM), z: -64, w: 3, d: 13, h: 0 },
      { kind: "chest", x: LIB_ROOM.x0 + 1.4, z: -58.4, w: 1.4, d: 0.9, h: 0.9 },
    ],
  },
];
export const castleRoomOf = (id: CastleRoom["id"]) => CASTLE_ROOMS.find(r => r.id === id)!;
/** ¿Está (x, z) dentro de una sala del castillo? */
export const castleRoomAt = (x: number, z: number) => CASTLE_ROOMS.find(r => x > r.x0 + r.wall && x < r.x1 - r.wall && z > r.z0 + r.wall && z < r.z1 - r.wall);
