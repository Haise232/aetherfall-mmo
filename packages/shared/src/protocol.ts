// Protocolo v2 (JSON). El cliente envía intenciones, nunca estado.
import type { InvState, Slot } from "./items";
import type { BoatId, BuffId, LookSel, MountId } from "./classes";
import type { GatherKind } from "./gather";
import type { MobId } from "./mobs";
import type { Pose } from "./parks";
import type { TeleShape } from "./combat";
import type { ElementId } from "./elements";
import type { WeatherKind } from "./epic";

export const TICK_HZ = 20;
export const TICK_MS = 1000 / TICK_HZ;

// ---- Cuentas (beta) ----
/** Usuario: 3–16 letras, números o guion bajo. */
export const USER_RE = /^[\p{L}\p{N}_]{3,16}$/u;
export const PASS_MIN = 8;
/** Personajes por cuenta. */
export const MAX_CHARS = 3;
export type AuthError = "invalid" | "weak" | "exists" | "wrong" | "locked" | "expired" | "pending" | "banned";

// ---- Eventos del mundo (los activa un administrador) ----
export type WorldEventId = "xp2" | "gather2" | "wolfmoon" | "dragon";
export const WORLD_EVENTS: Record<WorldEventId, { name: string; desc: string }> = {
  xp2: { name: "Doble experiencia", desc: "Toda la experiencia (combate, misiones y oficios) vale el doble." },
  gather2: { name: "Doble recolección", desc: "Cada faena de oficio da el doble de recursos." },
  wolfmoon: { name: "Luna de lobos", desc: "Salen el doble de lobos fuera de la muralla y huelen a los viajeros desde más lejos." },
  dragon: { name: "Ataque del dragón", desc: "Vermithrax despierta en su guarida, al noroeste fuera de la muralla. Quien ayude a derrotarlo lo gana como montura voladora." },
};
export interface ActiveEvent { id: WorldEventId; until: number } // until: fecha (ms) en que termina
/** Cuenta vista desde el panel de administración. */
export interface AdminAccount { user: string; email?: string; note?: string; status: "pending" | "active" | "banned"; role: "player" | "admin"; created: number; lastLogin?: number; chars: string[] }
export type AdminOp =
  | { op: "refresh" }
  | { op: "approve"; user: string } // acepta la solicitud y genera una contraseña temporal
  | { op: "reject"; user: string } // borra la solicitud
  | { op: "resetPass"; user: string } // nueva contraseña temporal (el jugador tendrá que cambiarla)
  | { op: "ban"; user: string } | { op: "unban"; user: string }
  | { op: "kick"; name: string } // expulsar a un personaje conectado
  | { op: "event"; id: WorldEventId; minutes: number } // minutes 0: terminarlo
  | { op: "announce"; text: string }; // aviso para todos los jugadores
export interface CharSummary { name: string; level: number; look?: LookSel }

export type ClientMsg =
  | { t: "register"; user: string; email?: string; note?: string } // solicitar una cuenta: un administrador la aprueba y da una contraseña temporal
  | { t: "changePass"; pass: string } // poner contraseña nueva (obligatorio tras una temporal)
  | ({ t: "admin" } & AdminOp) // solo cuentas de administrador
  | { t: "login"; user: string; pass: string; remember?: boolean } // iniciar sesión; remember: el servidor devuelve un token de sesión
  | { t: "resume"; token: string } // entrar con la sesión recordada
  | { t: "logout"; token?: string } // cerrar sesión (y olvidar el token)
  | { t: "join"; name: string } // jugar con un personaje de tu cuenta (o crear uno nuevo con ese nombre)
  | { t: "create"; cls: string; style: number; tone: number } // tras "needLook": elegir clase y aspecto
  | { t: "moveTo"; x: number; z: number } // intención: ir hacia un punto (cancela el objetivo)
  | { t: "input"; dx: number; dz: number; ry: number; dy?: number } // dy: subir/bajar (-1..1) cuando vuela
  | { t: "pickMount"; id: MountId | null } // elegir montura ganada (null: la de la clase)
  | { t: "mount"; on: boolean } // subirse o bajarse de la montura (escoba, caballo, cabra...) // WASD: dirección en el mundo (|d|<=1) y hacia dónde mira
  | { t: "boat"; on: boolean } // subir a tu mejor barca (en el agua o junto a ella) o bajar a tierra (o al agua)
  | { t: "shopBuy"; npc: string; id: string } // comprar en una tienda de SHOPS (junto a su tendero)
  | { t: "shopSell"; npc: string; item: string; qty: number } // vender a un tendero que compra (la lonja: pescado)
  | { t: "jump" }
  | { t: "dodge"; dx: number; dz: number } // esquiva (rodada) hacia (dx, dz); (0, 0): hacia atrás de donde mira
  | { t: "ping"; n: number; rtt?: number } // medir la latencia: el servidor responde "pong" con el mismo n al momento (fuera del tick); rtt: la medida (ms), da margen a la picada
  | { t: "attack"; target: number } // intención: perseguir y atacar a una entidad
  | { t: "select"; target: number | null } // marcar sin atacar: las habilidades lo usan como objetivo
  | { t: "skill"; slot: number } // habilidad 0-2 de tu clase (teclas 1-2-3)
  | { t: "job"; job: string } // elegir o cambiar de oficio junto al maestro del gremio
  | { t: "changeClass"; cls: string; style: number; tone: number } // cambiar de clase en el gremio
  | { t: "questTalk"; npc: string } // hablar con un NPC de misión
  | { t: "questProgress"; kind: "pray" } // progresar misión de rezar
  | { t: "questAccept"; id: string } // aceptar una secundaria (junto al NPC que la da)
  | { t: "questAbandon"; id: string } // abandonar una secundaria
  | { t: "gather"; node?: number; corpse?: number } // empezar a recolectar en un punto (o desollar un lobo abatido)
  | { t: "hook" } // durante la faena (E o clic): tirar de la caña al picar o golpe a ritmo (hierbas y mineral)
  | { t: "pvp"; on: boolean } // modo PvP (combate entre jugadores, ver PVP en combat.ts)
  | { t: "sit"; seat: number } // sentarse en un asiento de SEATS (cualquier movimiento te levanta)
  | { t: "skillUp"; slot: number; opt: number } // aprender o mejorar la opción `opt` de la casilla `slot` (0..3; la definitiva es la 3: opción 0 la suya, 1.. las de ALT_ULTIMATES)
  | { t: "skillPick"; slot: number; opt: number } // equipar en la casilla `slot` (0..2) una habilidad ya aprendida
  | { t: "adminForm"; form?: number } // administrador (Ñ): la forma `form` de ADMIN_FORMS (sin ella, la siguiente), todo al máximo
  | { t: "skillReset" } // recuperar todos los puntos (fuera de combate)
  // casa de subastas (todos exigen estar a MARKET_RANGE del subastador; el servidor recalcula todo)
  | { t: "mkOpen" } // abrir la ventana: el servidor responde con mkState (y entrega lo comprado pendiente)
  | { t: "mkBook"; item: string } // pedir el libro de órdenes de un objeto
  | { t: "mkPlace"; side: OrderSide; item: string; price: number; qty: number } // publicar orden de venta o compra
  | { t: "mkCancel"; order: number } // cancelar una orden propia
  | { t: "mkClaim" } // recoger lo comprado
  | { t: "mkSellNpc"; item: string; qty: number } // vender al subastador al contado (npcBuyPrice)
  | { t: "chat"; text: string }
  | { t: "equip"; item: string }
  | { t: "unequip"; slot: Slot };

export type EntityKind = "player" | "mob" | "boss";

// ---- Casa de subastas ----
export type OrderSide = "buy" | "sell";
export interface MarketOrder {
  id: number; side: OrderSide; item: string;
  price: number; // por unidad
  qty: number; // unidades que quedan por ejecutar
  total: number; // unidades al publicar
  got?: number; // solo órdenes de compra propias: compradas y sin recoger
}
export interface BookLevel { price: number; qty: number }
/** Libro de un objeto: mejores BOOK_LEVELS precios por lado, sumados por precio (compras de mayor a menor, ventas de menor a mayor). */
export interface ItemBook { item: string; buys: BookLevel[]; sells: BookLevel[] }
export interface BoardRow { item: string; bestBuy?: number; bestSell?: number }
export type MkError = "far" | "invalid" | "notTradable" | "noItems" | "noCoins" | "tooMany" | "notFound" | "rate";

export interface EntityState {
  id: number;
  kind: EntityKind;
  name: string;
  level: number;
  x: number;
  z: number;
  ry: number; // orientación (rad, 0 = +Z)
  y?: number; // altura sobre el suelo (vuelo o caída)
  fly?: boolean; // montado (en escoba vuela; en las demás monturas va por el suelo)
  hp: number;
  maxHp: number;
  dead: boolean;
  weapon?: string; // equipo visible (público, como en Albion)
  armor?: string;
  look?: LookSel; // clase y aspecto elegidos (solo jugadores)
  buff?: BuffId; // efecto temporal activo
  stun?: boolean; // aturdido: no se mueve ni ataca
  act?: GatherKind; // recolectando (pesca, mina, hierbas o desuello)
  skinned?: true; // lobo abatido ya desollado
  swim?: true; // nadando (lago o mar)
  boat?: BoatId; // navegando en esta barca
  pose?: Pose; // sentado en un banco, en el suelo o tumbado
  pvp?: true; // jugador con el modo PvP: otro jugador con el modo puede atacarlo fuera de la ciudad
  mount?: MountId; // montura elegida si no es la de su clase (p. ej. el dragón)
  mob?: MobId; // tipo de criatura (solo kind "mob")
  tgt?: number; // criaturas y jefe: a quién persiguen o atacan (id)
  fx?: number; // estados de elemento (máscara: FX_BURN quemándose, FX_SLOW ralentizada; ver elements.ts)
}

/** Campos que casi nunca cambian: se omiten en el snapshot mientras el receptor ya los tenga. */
export const ENTITY_STATIC_KEYS = ["kind", "name", "level", "maxHp", "weapon", "armor", "look", "mount", "mob"] as const;
export type EntityStaticKey = (typeof ENTITY_STATIC_KEYS)[number];
/** Entidad tal como viaja: completa (EntityState) o sin los campos fijos. Los campos dinámicos opcionales van siempre
 * que tengan valor (si faltan, valen "no": no vuela, no nada, sin pose...). */
export type EntityWire = EntityState | Omit<EntityState, EntityStaticKey>;
/** Radio de interés (m): solo se envía lo que está a esta distancia del receptor (el jefe dragón, siempre). */
export const VIEW_RADIUS = 110;
/** Completa una entidad recibida con los campos fijos que ya se tenían. Sin datos previos y sin campos fijos: undefined (ignorar). */
export function mergeEntity(prev: EntityState | undefined, w: EntityWire): EntityState | undefined {
  if ("kind" in w) return w;
  if (!prev || prev.id !== w.id) return undefined;
  const out = { ...w } as EntityState;
  for (const k of ENTITY_STATIC_KEYS) (out as unknown as Record<string, unknown>)[k] = prev[k];
  return out;
}

export type GameEvent =
  // sk: habilidad · crit: crítico · block: bloqueado · combo: 3.er golpe seguido (+50 % y empujón) · el: elemento de la habilidad
  // (sin él: físico) · dot: tic de quemadura · chain: salto de una cadena de rayo
  | { e: "hit"; from: number; to: number; dmg: number; sk?: true; crit?: true; block?: true; combo?: true; el?: ElementId; dot?: true; chain?: true }
  | { e: "death"; id: number; killer: number }
  | { e: "chat"; from: number; name: string; text: string }
  | { e: "loot"; to: number; item: string; qty: number }
  | { e: "levelup"; id: number; level: number }
  | { e: "jobLevelUp"; id: number; level: number; job: string }
  | { e: "jump"; id: number }
  | { e: "cast"; id: number; slot: number; k?: string; to?: number; chain?: number[] } // habilidad lanzada con éxito (k: su clave, ver skillKey; to: objetivo; chain: saltos del rayo en orden)
  | { e: "heal"; id: number; amount: number }
  // definitiva épica (ver epic.ts): `id` empieza a conjurar la habilidad `k` de la casilla `slot` durante `dur` s desde (x, z),
  // mirando a `ry`; `at`: punto que señala (pecador del paladín, árbol del bárbaro). Al acabar llega su «cast»; si se rompe, «chantEnd».
  | { e: "chant"; id: number; slot: number; k: string; dur: number; x: number; z: number; ry: number; at?: [number, number] }
  | { e: "chantEnd"; id: number }
  | { e: "weather"; kind: WeatherKind; sec: number; text?: string } // un hechizo cambia el cielo de todo el mapa (para todos)
  | { e: "bless"; id: number; transformed?: true } // la diosa bendice a quien reza (transformed: cambió de forma)
  | { e: "note"; to: number; text: string } // aviso privado (p. ej. "este banco de peces está agotado")
  | { e: "emote"; id: number; anim: string; text?: string } // gesto (/saludar...); text: "saluda" para el chat
  | { e: "announce"; text: string } // aviso de un administrador para todos
  | { e: "breath"; id: number; ry: number } // el dragón escupe fuego hacia ry
  | { e: "fell"; trees: number[]; x: number; z: number; how: 1 | 2 } // árboles de TREES que caen (1 derribados, 2 quemados) desde el golpe en (x, z)
  | { e: "dodge"; id: number; dx: number; dz: number } // alguien esquiva (rodada) en esa dirección
  | { e: "evade"; id: number; from: number } // un golpe de `from` no alcanza a `id` porque estaba esquivando
  // ataque fuerte anunciado de una criatura: zona en el suelo (ver TeleZone en combat.ts) que golpea al cabo de ms
  | { e: "telegraph"; id: number; shape: TeleShape; x: number; z: number; ry: number; r: number; len?: number; a?: number; ms: number }
  | { e: "gathered"; id: number; kind: GatherKind; rare?: true; rarity?: number } // terminó una faena (rarity: la mejor obtenida)
  | { e: "bite"; id: number } // un pez pica el anzuelo de `id` (el pescador tiene FISHING.window s para tirar)
  | { e: "fishMiss"; id: number; early?: true } // el pez se escapa (early: tiró antes de la picada); vuelve a lanzar solo
  | { e: "travel"; id: number; gate: string } // `id` cruza una puerta de TRAVEL_GATES (portal o escalera): ya está en su destino
  | { e: "perfect"; id: number } // golpe a ritmo perfecto (hierbas o mineral): la faena se acorta
  | { e: "sold"; to: number; item: string; qty: number; gross: number; net: number } // una orden de venta tuya se ha ejecutado (net: tras impuesto)
  | { e: "bought"; to: number; item: string; qty: number; price: number }; // una orden de compra tuya se ha ejecutado (recógelo en la subasta)

export type ServerMsg =
  | { t: "welcome"; id: number; tickHz: number }
  | { t: "needLook"; name: string } // nombre aceptado, falta elegir clase y aspecto
  | { t: "joined"; name: string }
  | { t: "joinError"; reason: "taken" | "invalid" | "auth" | "notYours" | "limit" }
  | { t: "auth"; user: string; token?: string; chars: CharSummary[]; admin?: true; mustChange?: true } // sesión iniciada (mustChange: antes hay que cambiar la contraseña)
  | { t: "registered"; text: string } // solicitud de cuenta recibida
  | { t: "adminState"; accounts: AdminAccount[]; online: { name: string; user: string; level: number }[]; events: ActiveEvent[] }
  | { t: "adminResult"; ok: boolean; text: string; tempPass?: string; user?: string }
  | { t: "world"; events: ActiveEvent[] } // eventos activos (se envía al entrar y cuando cambian)
  | { t: "kicked"; text: string } // te han sacado del juego (expulsión, bloqueo o contraseña cambiada)
  | { t: "authError"; reason: AuthError; text: string }
  | { t: "pong"; n: number }
  | { t: "shopResult"; ok: boolean; text: string } // resultado de una compra o venta en una tienda
  // Solo lo cercano a quien lo recibe (ver VIEW_RADIUS). Cada entidad va entera (EntityState) la primera vez que el
  // receptor la ve o cuando cambia algún campo fijo; el resto de ticks solo con lo que se mueve (EntityWire sin campos
  // fijos): el cliente los completa con mergeEntity. online: jugadores conectados en todo el mundo.
  | { t: "snapshot"; tick: number; entities: EntityWire[]; events: GameEvent[]; down?: number[]; rich?: number[]; felled?: number[]; online?: number } // felled: pares [árbol, cómo 1|2] aplanados de los derribados · down: puntos agotados · rich: pares [id, riqueza 1..3] aplanados
  | ({ t: "inv" } & InvState) // estado privado: solo se envía a su dueño
  // casa de subastas
  | { t: "mkState"; coins: number; orders: MarketOrder[]; npcBuy: Record<string, number> } // tus órdenes y precios del subastador
  | { t: "mkBook"; book: ItemBook }
  | { t: "mkBoard"; rows: BoardRow[] } // tablón de precios (se envía al abrir y cada vez que cambia el libro de BOARD_ITEMS)
  | { t: "mkResult"; ok: boolean; reason?: MkError; text?: string }; // resultado de la última operación (text: mensaje para el jugador)
