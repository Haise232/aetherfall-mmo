// Misiones y NPCs del mundo. El servidor valida la distancia y guarda el progreso.
import type { LookSel } from "./classes";
import { BOCAMINA, CAVERN, TUNNEL } from "./deepforge";
import { FISH_STALLS, LANDS, LIGHTHOUSE, PORT, PORT_NAME, PORT_PLAZA, SHIPYARD, STOP_PIERS } from "./isles";
import { PORTAL_DAIS, castleRoomOf } from "./castleRooms";

export const TALK_RANGE = 5; // metros para hablar con un personaje

// Oficios de recolección: cada uno saca un recurso del mundo (ver gather.ts).
export type JobId = "fisher" | "tanner" | "gatherer" | "miner";
export interface JobDef { id: JobId; name: string; desc: string; gets: string; where: string; color: number }
export const JOBS: JobDef[] = [
  { id: "fisher", name: "Pescador", desc: "Echa la caña en los bancos de peces del lago.", gets: "Truchas, carpas y algún lucio dorado", where: "Los bancos de peces están en el lago, al oeste, fuera de la muralla.", color: 0x3f8fc0 },
  { id: "tanner", name: "Peletero", desc: "Desuella a los lobos abatidos y aprovecha su piel.", gets: "Pieles, cuero grueso y colmillos", where: "Los lobos rondan fuera de la muralla. Desuéllalos antes de que se los lleve el bosque.", color: 0xa0703c },
  { id: "gatherer", name: "Recolector", desc: "Recoge hierbas y bayas de las matas silvestres.", gets: "Hierba curativa, bayas y flor de luna", where: "Las matas de hierbas crecen en los prados de fuera de la muralla.", color: 0x4fbf8a },
  { id: "miner", name: "Minero", desc: "Pica las vetas de mineral que asoman entre las rocas.", gets: "Mineral de hierro, carbón y plata", where: "Las vetas brillan entre las rocas de los campos, fuera de la muralla.", color: 0x8d949c },
];
export const jobOf = (id: string | undefined) => JOBS.find(j => j.id === id);

/** NPCs con los que se puede hablar. */
export interface NpcDef {
  id: string;
  name: string;
  title: string;
  x: number; z: number; ry: number;
  look: LookSel;
  /** Frases de conversación; el diálogo las recorre con "Seguir hablando". */
  dialog: string[];
  /** Saludos cortos que dice en un bocadillo al acercarse alguien. */
  greet: string[];
}

export const NPCS: NpcDef[] = [
  {
    id: "guild_master",
    name: "Maese Albor",
    title: "Maestro del gremio",
    x: 36.7, z: -22, ry: -Math.PI / 2, // tras el mostrador, dentro del Gremio
    look: ["mage", 0, 0],
    dialog: [
      "Bienvenido al Gremio de Mercaderes. Aquí nadie vive solo de la espada.",
      "Cada puesto de la plaza paga su cuota al gremio. A cambio, nadie le quita el sitio a nadie.",
      "Los caminos fuera de la muralla están llenos de lobos. Los oficios no se aprenden de brazos cruzados.",
    ],
    greet: ["Pasa, pasa.", "¿Buscas oficio?", "El gremio te saluda."],
  },
  {
    id: "tanner",
    name: "Ulfric",
    title: "Peletero",
    x: 30.6, z: -16.2, ry: Math.PI, // en su puesto de pieles, dentro del Gremio
    look: ["rogue", 1, 1],
    dialog: [
      "Los lobos acechan fuera de la muralla. Si me traes pieles, te coso una buena armadura de cuero.",
      "Una piel bien curtida aguanta más que muchas cotas de malla mal forjadas. No se lo digas al herrero.",
      "Sal por cualquier puerta y no te alejes del camino hasta que sepas pelear.",
    ],
    greet: ["Huele a lobo por aquí…", "¿Traes pieles?", "Buenas, forastero."],
  },
  {
    id: "priestess",
    name: "Iris",
    title: "Sacerdotisa de la Diosa",
    x: -58.2, z: -29, ry: 0, // dentro de la catedral, junto a la estatua
    look: ["mage", 2, 2],
    dialog: [
      "La diosa bendice a quien reza con devoción ante su estatua, aquí en la catedral. Acércate a ella.",
      "Dicen que a algunos magos y caballeros la luz los cambia para siempre.",
      "Habla bajo, por favor. Esta casa es de todos, pero el silencio es de ella.",
    ],
    greet: ["Que la luz te guarde.", "Bienvenido a la casa de la diosa.", "Paz contigo."],
  },
  // casa de subastas (plaza del mercado, delante del Mercado Cubierto)
  {
    id: "auctioneer",
    name: "Odalric",
    title: "Subastador del gremio",
    x: -18.6, z: -24, ry: Math.PI / 2, // = AUCTIONEER en world.ts
    look: ["mage", 2, 0],
    dialog: [
      "Bienvenido a la casa de subastas de Valdoria. Aquí cada cual pone su precio, y el gremio cobra su parte.",
      "Si tienes prisa, te compro yo al contado. Pago poco, eso sí: los de la plaza pagan mejor si esperas.",
      "Pon una orden de compra y, cuando alguien venda a ese precio, la mercancía es tuya. Pasa a recogerla por aquí.",
    ],
    greet: ["¡Se compra y se vende!", "Precios justos… casi.", "¿Vendes o compras?"],
  },
  // salón del trono del castillo
  {
    id: "queen",
    name: "Reina Isolda",
    title: "Soberana de Valdoria",
    x: 0, z: -84.4, ry: 0, // al pie de la tarima del trono
    look: ["rogue", 1, 3],
    dialog: [
      "Bienvenido a mi salón. Valdoria se sostiene sobre sus gremios, su fe y la espada de quien la defiende.",
      "Los lobos se acercan más cada invierno. Quien limpie los caminos tendrá el agradecimiento de la corona.",
      "Este salón lo levantó mi bisabuelo con piedra de la sierra. Cada estandarte es una casa que juró lealtad.",
    ],
    greet: ["Acércate.", "Bienvenido a la corte.", "La corona te escucha."],
  },
  {
    id: "steward",
    name: "Bertrand",
    title: "Senescal del castillo",
    x: 2.4, z: -77.4, ry: 0, // junto a la alfombra, a la entrada
    look: ["mage", 1, 1],
    dialog: [
      "Bienvenido al gran salón. La reina recibe al fondo, ante el trono. Habla con respeto.",
      "Las mesas se preparan para el banquete de la cosecha. Si traes caza, la cocina siempre la agradece.",
      "No toques las armaduras de la tarima: eran del primer rey y pesan más que tú.",
    ],
    greet: ["Adelante, adelante.", "¿Audiencia con la reina?", "Limpia esas botas."],
  },
  {
    id: "bard",
    name: "Lira",
    title: "Juglar de la corte",
    x: -15.9, z: -82, ry: Math.PI / 2, // junto a la chimenea oeste
    look: ["rogue", 0, 2],
    dialog: [
      "¿Una canción? Tengo una sobre un caballero que confundió a un lobo con su suegra.",
      "Dicen que bajo el castillo hay bodegas que ni el senescal conoce. Yo no he dicho nada.",
      "Junto al fuego se cuentan las mejores historias. Y se roban los mejores trozos de asado.",
    ],
    greet: ["¡Un público!", "Siéntate al fuego.", "¿Hoy una balada?"],
  },
  // ---- Forjahonda, la capital minera ----
  {
    id: "deep_sentinel",
    name: "Hilda",
    title: "Centinela de la Puerta Honda",
    x: TUNNEL.x1 + 8, z: CAVERN.z - 5, ry: -Math.PI / 2, // a la salida del túnel, mirando a quien llega
    look: ["knight", 0, 1],
    dialog: [
      "Bienvenido a Forjahonda, forastero. Aquí abajo no hay día ni noche: solo turnos de forja.",
      "Aquí abajo no se pelea. Los troles y los esqueletos se quedan arriba, en las cumbres.",
      "Si caes en las Cumbres de Hierro, te bajamos aquí y no a Valdoria. Que el camino es largo.",
      "Para volver arriba, sube la escalera de la galería. O usa el portal: los magos de Valdoria nos lo dejaron aquí al lado.",
    ],
    greet: ["Bajo la roca, a salvo.", "¡Paso a la capital!", "Cuidado con la lava."],
  },
  {
    id: "forgemaster",
    name: "Brunilda",
    title: "Gran Forjadora",
    x: CAVERN.x - 8.4, z: CAVERN.z + 1.5, ry: -Math.PI / 2, // ante la boca oeste de la Gran Forja
    look: ["barbarian", 0, 0],
    dialog: [
      "Este horno no se ha apagado en trescientos años. Lo encendió mi tatarabuela con un rayo y mucha paciencia.",
      "Valdoria tiene castillo; nosotros tenemos la Gran Forja. Cada espada del reino pasó alguna vez por aquí.",
      "¿Ves la chimenea? Sube por la roca hasta las Cumbres. Cuando nieva arriba, el humo sale entre los pinos y asusta a los troles.",
    ],
    greet: ["¡Más carbón!", "El hierro no espera.", "Calor de forja, buen día."],
  },
  {
    id: "foreman",
    name: "Bruno",
    title: "Capataz de la mina",
    x: CAVERN.x + 43, z: CAVERN.z - 5.5, ry: -Math.PI / 2, // junto a las vetas de la galería
    look: ["barbarian", 1, 1],
    dialog: [
      "La galería sigue hacia el este más de lo que nadie ha bajado. Las vetas de aquí al lado dan buen mineral.",
      "Si eres minero, pica en las vetas junto a la boca de la mina. Y lleva siempre tu pico: aquí nadie presta herramientas.",
      "Ahí fuera, en las Cumbres de Hierro, hay vetas sueltas entre los pinos. Vigila a los troles: se comen a los mineros despistados.",
    ],
    greet: ["¡Pico y pala!", "¿Vienes a picar?", "Mineral del bueno."],
  },
];

// ---- Salas del castillo (Valdoria) y Puerto Escama (Aldamar) ----
const LIB = castleRoomOf("library"), PX = PORT.x;
NPCS.push(
  {
    id: "archmage", name: "Eldrin", title: "Archimago de la corte", x: PORTAL_DAIS.x - 2.6, z: PORTAL_DAIS.z + 3.0, ry: 0, // junto al estrado de la Sala de los Portales, mirando a la puerta
    look: ["mage", 1, 3],
    dialog: [
      "Bienvenido a la Sala de los Portales. La reina me deja tener aquí mis arcos, a cambio de que no vuele el castillo.",
      "El arco de fuego baja a Forjahonda, bajo las Cumbres de Hierro. El de mar cruza el océano hasta Puerto Escama, en Aldamar.",
      "No hace falta pagar ni decir palabras raras: cruza el arco y ya. Para volver, busca el portal violeta en cada ciudad: te deja en esta sala.",
      "¿El arco del centro? Sellado. Todavía no sé adónde lleva, y prefiero no averiguarlo un martes.",
    ],
    greet: ["Los arcos zumban hoy.", "¿Adónde viajas?", "Cuidado con el orrery."],
  },
  {
    id: "librarian", name: "Sabina", title: "Archivera real", x: LIB.x1 - 3.4, z: -60.2, ry: 0, // tras el mostrador, junto a la puerta de la Biblioteca Real, mirando a quien entra
    look: ["mage", 2, 1],
    dialog: [
      "Silencio, por favor. Esto es la Biblioteca Real: aquí se guarda todo lo que el reino ha escrito, y algo que no debería.",
      "En aquella estantería están las crónicas del dragón Vermithrax. Dicen que la primera vez quemó media Valdoria.",
      "Si traes mapas o libros de tus viajes, tráemelos. Forjahonda y Aldamar apenas tienen un par de páginas.",
    ],
    greet: ["Shhh.", "Bienvenido a la biblioteca.", "No toques los incunables."],
  },
  {
    id: "harbor_master", name: "Marea", title: "Capitana del puerto", x: PX + 6, z: -5.5, ry: -Math.PI / 2,
    look: ["knight", 2, 4],
    dialog: [
      `Bienvenido a ${PORT_NAME}. Aquí todo huele a sal, a brea y a dinero: el pescado manda.`,
      "Desde los muelles se pesca sardina y dorada. Lo bueno, el atún y el pez espada, está mar adentro: hace falta barca.",
      "Más allá del Atolón de Coral solo hay corrientes que te devuelven a la costa. Nadie ha cruzado el mar abierto.",
    ],
    greet: ["¡Buen viento!", "¿Vienes a pescar?", "Cuidado con las corrientes."],
  },
  {
    id: "ferry_master", name: "Nácar", title: "Contramaestre del Muelle de Ultramar", x: PX + 73.2, z: -9.5, ry: Math.PI / 2,
    look: ["rogue", 1, 3],
    dialog: [
      "Dos navíos de línea salen de este muelle: La Sirena hace la ruta del norte (Gaviotas, Atolón de Coral y el Faro) y La Estrella del Sur la del sur (Tortuga y Naufragio).",
      "No se paga pasaje: el Almirantazgo lo costea para que las islas no se queden solas. Sube a cubierta mientras el barco esté atracado y no te bajes en alta mar.",
      "Cuando suena la campana, faltan diez segundos para zarpar. El horario está en el tablón y arriba en tu pantalla, si estás en el muelle.",
    ],
    greet: ["¡Todos a bordo!", "¿Norte o sur?", "Cuidado con la pasarela."],
  },
  {
    id: "fishmonger", name: "Rosalba", title: "Pescadera de la Lonja", x: FISH_STALLS[1]!.x - 1.6, z: FISH_STALLS[1]!.z + 2.6, ry: -Math.PI / 2,
    look: ["rogue", 0, 2],
    dialog: [
      "¡Pescado fresco! Compro todo lo que saques del agua, y pago mejor que el subastador de Valdoria.",
      "Cuanto más rara la pieza, más pago. Una perla negra me alegra la semana entera.",
    ],
    greet: ["¡Sardina fresca!", "¿Qué traes en la cesta?", "Pago bien, pago ya."],
  },
  {
    id: "rodmaker", name: "Tobías", title: "Aparejos de pesca", x: PORT_PLAZA.x + 9, z: PORT_PLAZA.z + 9.5, ry: Math.atan2(-9, -9.5),
    look: ["barbarian", 2, 1],
    dialog: [
      "Una buena caña es media captura. La otra media es paciencia, y esa no la vendo.",
      "Con la caña de altura podrás sacar atún y pez espada en los bancos de mar abierto. Sin ella, ni lo intentes.",
    ],
    greet: ["¡Cañas y anzuelos!", "¿Te pica el gusanillo?", "Hilo fino, pez gordo."],
  },
  {
    id: "shipwright", name: "Quilla", title: "Carpintera de ribera", x: SHIPYARD.x - SHIPYARD.len / 2 - 1.6, z: SHIPYARD.z - 3.2, ry: Math.PI,
    look: ["barbarian", 0, 3],
    dialog: [
      "Bote, velero o carabela: lo que tu bolsa aguante. Todas salen de esta grada.",
      "Para subir a tu barca, métete en el agua o acércate al borde de un muelle y pulsa R. Para bajar, R otra vez junto a tierra.",
      "En barca no se puede luchar, pero sí pescar. Los mejores bancos están lejos de toda costa.",
    ],
    greet: ["¡Brea y cuaderna!", "¿Buscas barco?", "Madera de la buena."],
  },
);

export const npcOf = (id: string | undefined) => NPCS.find(n => n.id === id);

// ---- Misiones ----
// Dos clases: la historia principal (una sola activa, en cadena, no se abandona) y las secundarias (las ofrecen los
// NPC con "!", se aceptan, varias a la vez, se pueden abandonar). Al completar una misión con `next`, la siguiente
// se acepta sola: las cadenas se encadenan así, y cuando hay que ir a otro NPC la siguiente es de tipo "talk".
// El guiado (adónde ir para cada paso) está en questGuide.ts.
export type QuestType = "talk" | "kill" | "collect" | "pray" | "visit";
export type QuestKind = "main" | "side";

export interface QuestReward {
  xp?: number;
  coins?: number;
  items?: { item: string; qty: number }[];
  job?: boolean; // el jugador elige un oficio como recompensa
}
export interface QuestPlace { x: number; z: number; r: number; name: string }

export interface QuestDef {
  id: string;
  kind: QuestKind;
  /** Capítulo de la historia (solo principales). */
  chapter?: string;
  title: string;
  giver: string; // npc que la da
  description: string;
  type: QuestType;
  /** talk: npc con quien hablar · kill: tipo de criatura · collect: objeto (cualquier rareza) · pray: "goddess" · visit: id del lugar. */
  target: string;
  count: number; // para kill/collect
  /** A quién se entrega (kill/collect). Por defecto, a quien la dio. */
  turnIn?: string;
  /** visit: el lugar al que hay que llegar. */
  place?: QuestPlace;
  /** Requisitos para poder hacerla (o, en las secundarias, para que se ofrezca). */
  minLevel?: number;
  job?: JobId;
  requires?: string[];
  reward: QuestReward;
  next?: string; // siguiente misión de la cadena (se acepta sola)
  /** Lo que dice el NPC al entregarla (opcional). */
  thanks?: string;
}

/** Progreso de una misión activa. */
export interface QuestProgress { id: string; n: number }
export const MAX_SIDE_QUESTS = 6;

const PLACES = {
  forgeGate: { x: BOCAMINA.x + Math.sin(BOCAMINA.ry) * 6, z: BOCAMINA.z + Math.cos(BOCAMINA.ry) * 6, r: 9, name: "la Bocamina de Forjahonda" },
  portals: { x: PORTAL_DAIS.x, z: PORTAL_DAIS.z, r: 7, name: "la Sala de los Portales" },
  port: { x: PORT_PLAZA.x, z: PORT_PLAZA.z, r: 12, name: PORT_NAME },
  lighthouse: { x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, r: 12, name: "el faro de la Isla del Faro" },
  gullsPier: { x: STOP_PIERS[0]!.walk.x, z: STOP_PIERS[0]!.walk.z, r: 9, name: "el Embarcadero de las Gaviotas" },
  wreck: { x: LANDS[3]!.x, z: LANDS[3]!.z, r: 20, name: "el Islote del Naufragio" },
  pier: { x: -168 + 30 + 3.5 - 6, z: 72, r: 6, name: "el embarcadero del lago" },
  trollPass: { x: 300, z: 62, r: 12, name: "el paso de los troles" },
} satisfies Record<string, QuestPlace>;

const Q: QuestDef[] = [
  // ======== Historia principal ========
  // Capítulo I: Valdoria
  { id: "guild", kind: "main", chapter: "I · Recién llegado", title: "Un oficio en Valdoria", giver: "guild_master", type: "talk", target: "guild_master", count: 1,
    description: "Habla con el maestro del gremio y elige un oficio.", reward: { xp: 50, job: true }, next: "pelts" },
  { id: "pelts", kind: "main", chapter: "I · Recién llegado", title: "Pieles para el peletero", giver: "tanner", type: "collect", target: "wolf_pelt", count: 3,
    description: "Caza lobos fuera de la muralla y trae 3 pieles de lobo a Ulfric.", reward: { xp: 100, items: [{ item: "leather_armor", qty: 1 }] }, next: "pray",
    thanks: "Buenas pieles. Con esto te coso una armadura que aguanta mordiscos." },
  { id: "pray", kind: "main", chapter: "I · Recién llegado", title: "Bendición de la diosa", giver: "priestess", type: "pray", target: "goddess", count: 1,
    description: "Reza ante la estatua de la diosa al fondo de la catedral.", reward: { xp: 75 }, next: "audience" },
  { id: "audience", kind: "main", chapter: "II · Al servicio de la corona", title: "Audiencia con la reina", giver: "priestess", type: "talk", target: "queen", count: 1,
    description: "Iris dice que la reina Isolda busca gente valiente. Ve al salón del trono del castillo y habla con ella.", reward: { xp: 60, coins: 20 }, next: "boars" },
  { id: "boars", kind: "main", chapter: "II · Al servicio de la corona", title: "Los campos del sureste", giver: "queen", type: "kill", target: "boar", count: 4, turnIn: "steward", minLevel: 2,
    description: "Los jabalíes destrozan las cosechas. Abate 4 en los campos del sureste e informa al senescal Bertrand.", reward: { xp: 180, coins: 30 }, next: "silk",
    thanks: "Los granjeros dormirán tranquilos. La corona no olvida." },
  { id: "silk", kind: "main", chapter: "II · Al servicio de la corona", title: "Seda para los estandartes", giver: "steward", type: "collect", target: "spider_silk", count: 4, minLevel: 4,
    description: "El senescal necesita seda de araña del bosque del este para los nuevos estandartes.", reward: { xp: 260, coins: 40 }, next: "badges",
    thanks: "Seda fina como la niebla. Los tejedores estarán contentos." },
  { id: "badges", kind: "main", chapter: "II · Al servicio de la corona", title: "Las insignias de los bandidos", giver: "steward", type: "collect", target: "bandit_badge", count: 3, turnIn: "queen", minLevel: 6,
    description: "Los bandidos del suroeste asaltan las caravanas. Trae 3 de sus insignias a la reina: quiere saber quién los manda.", reward: { xp: 380, coins: 60, items: [{ item: "iron_armor", qty: 1 }] }, next: "east_road",
    thanks: "Estas insignias llevan polvo de hierro de las Cumbres. Algo pasa en el este." },
  // Capítulo III: las Cumbres de Hierro y Forjahonda
  { id: "east_road", kind: "main", chapter: "III · Bajo las Cumbres", title: "El camino del este", giver: "queen", type: "visit", target: "forgeGate", place: PLACES.forgeGate, count: 1,
    description: "Sal por la Puerta Este y sigue el camino por las Cumbres hasta la Bocamina: la escalera baja a Forjahonda, la capital minera bajo tierra.", reward: { xp: 150 }, next: "deep_welcome" },
  { id: "deep_welcome", kind: "main", chapter: "III · Bajo las Cumbres", title: "La Puerta Honda", giver: "queen", type: "talk", target: "deep_sentinel", count: 1,
    description: "Baja la escalera de la Bocamina, recorre la galería y preséntate ante Hilda, la centinela de Forjahonda.", reward: { xp: 120, coins: 30 }, next: "skeletons" },
  { id: "skeletons", kind: "main", chapter: "III · Bajo las Cumbres", title: "Huesos en las Cumbres", giver: "deep_sentinel", type: "kill", target: "skeleton", count: 6, minLevel: 8,
    description: "Los esqueletos se han despertado en las ruinas de las Cumbres. Abate 6 y vuelve con Hilda.", reward: { xp: 600, coins: 80 }, next: "forge_talk",
    thanks: "Menos huesos sueltos, menos sustos en el camino. La Gran Forjadora quiere conocerte." },
  { id: "forge_talk", kind: "main", chapter: "III · Bajo las Cumbres", title: "La Gran Forjadora", giver: "deep_sentinel", type: "talk", target: "forgemaster", count: 1,
    description: "Ve a la Gran Forja, en el centro de la caverna, y habla con Brunilda.", reward: { xp: 150 }, next: "stone_hearts" },
  { id: "stone_hearts", kind: "main", chapter: "III · Bajo las Cumbres", title: "Corazones de piedra", giver: "forgemaster", type: "collect", target: "stone_heart", count: 3, minLevel: 11,
    description: "La Gran Forja se apaga: solo el corazón de un trol de las rocas la aviva. Trae 3 a Brunilda.", reward: { xp: 1100, coins: 150, items: [{ item: "plate_armor", qty: 1 }] }, next: "dragon_news",
    thanks: "¡Mira cómo ruge el horno! Pero en las brasas he visto algo… escamas verdes. El dragón ha despertado." },
  { id: "dragon_news", kind: "main", chapter: "III · Bajo las Cumbres", title: "Escamas en las brasas", giver: "forgemaster", type: "talk", target: "queen", count: 1,
    description: "Brunilda ha visto señales del dragón. Lleva la noticia a la reina Isolda, en Valdoria.", reward: { xp: 300, coins: 100 },
    thanks: "Así que Vermithrax ha vuelto. Prepararemos la defensa… y tú serás nuestra mejor espada." },

  // ======== Secundarias ========
  { id: "s_wolves", kind: "side", title: "Lobos en el camino", giver: "steward", type: "kill", target: "wolf", count: 6,
    description: "Los lobos acosan a los mercaderes junto a la muralla. Abate 6.", reward: { xp: 90, coins: 25 } },
  { id: "s_tusks", kind: "side", title: "Colmillos de jabalí", giver: "tanner", type: "collect", target: "boar_tusk", count: 4, minLevel: 3,
    description: "Ulfric hace botones de colmillo. Tráele 4 de los jabalíes del sureste.", reward: { xp: 160, coins: 30 }, next: "s_venom" },
  { id: "s_venom", kind: "side", title: "Veneno para curtir", giver: "tanner", type: "collect", target: "venom_sac", count: 2, minLevel: 5,
    description: "Un truco de peletero: el veneno de araña ablanda el cuero. Trae 2 sacos de veneno.", reward: { xp: 260, coins: 45, items: [{ item: "chainmail", qty: 1 }] } },
  { id: "s_pier", kind: "side", title: "Inspiración junto al lago", giver: "bard", type: "visit", target: "pier", place: PLACES.pier, count: 1,
    description: "Lira busca una canción nueva. Ve al embarcadero del lago y escucha el agua.", reward: { xp: 60 }, next: "s_legend" },
  { id: "s_legend", kind: "side", title: "La leyenda del lago", giver: "bard", type: "talk", target: "priestess", count: 1,
    description: "En el lago se cuenta una leyenda. Pregunta a Iris, la sacerdotisa, en la catedral.", reward: { xp: 80, coins: 15 }, next: "s_bones",
    thanks: "La leyenda habla de huesos antiguos que cantan… dile a Lira que busque en las ruinas." },
  { id: "s_bones", kind: "side", title: "Una balada de huesos", giver: "priestess", type: "collect", target: "ancient_bone", count: 3, turnIn: "bard", minLevel: 8,
    description: "Trae a Lira 3 huesos antiguos de los esqueletos: dice que con ellos se hace una flauta que canta sola.", reward: { xp: 520, coins: 70 } },
  { id: "s_herbs", kind: "side", title: "Hierbas para el hospital", giver: "priestess", type: "collect", target: "healing_herb", count: 5, job: "gatherer",
    description: "El hospital de la catedral necesita hierba curativa. Recoge 5.", reward: { xp: 120, coins: 35 } },
  { id: "s_fish", kind: "side", title: "Pescado fresco", giver: "auctioneer", type: "collect", target: "trout", count: 5, job: "fisher",
    description: "Odalric tiene clientes esperando trucha del lago. Pesca 5.", reward: { xp: 120, coins: 40 } },
  { id: "s_ore", kind: "side", title: "Hierro para la subasta", giver: "auctioneer", type: "collect", target: "iron_ore", count: 6, job: "miner",
    description: "El hierro se vende solo. Trae 6 de mineral de hierro a Odalric.", reward: { xp: 140, coins: 45 } },
  { id: "s_gallery", kind: "side", title: "Las vetas de la galería", giver: "foreman", type: "collect", target: "iron_ore", count: 8, job: "miner",
    description: "Bruno quiere ver cómo picas. Saca 8 de mineral de hierro de las vetas junto a la boca de la mina.", reward: { xp: 260, coins: 60 }, next: "s_coal" },
  { id: "s_coal", kind: "side", title: "Carbón para la forja", giver: "foreman", type: "collect", target: "coal", count: 4, job: "miner",
    description: "Sin carbón no hay forja. Trae 4 a Bruno.", reward: { xp: 300, coins: 70 }, next: "s_coal_forge" },
  { id: "s_coal_forge", kind: "side", title: "Entrega en la Gran Forja", giver: "foreman", type: "talk", target: "forgemaster", count: 1,
    description: "Lleva el aviso de Bruno a Brunilda: el carbón ya está en camino.", reward: { xp: 120, coins: 40, items: [{ item: "war_axe", qty: 1 }] } },
  { id: "s_trollpass", kind: "side", title: "La exploradora perdida", giver: "deep_sentinel", type: "visit", target: "trollPass", place: PLACES.trollPass, count: 1, minLevel: 10,
    description: "Una exploradora no volvió del paso de los troles, al norte del camino. Ve a echar un vistazo.", reward: { xp: 200 }, next: "s_trolls" },
  { id: "s_trolls", kind: "side", title: "Despejar el paso", giver: "deep_sentinel", type: "kill", target: "troll", count: 3, minLevel: 10,
    description: "Solo hay rastros y troles. Abate 3 y vuelve con Hilda.", reward: { xp: 900, coins: 120 },
    thanks: "Gracias. Si la exploradora sigue viva, ahora podrá volver." },
  // Torre del mago y Aldamar
  { id: "s_portals", kind: "side", title: "La sala de portales", giver: "archmage", type: "visit", target: "port", place: PLACES.port, count: 1,
    description: "Ve a la Sala de los Portales (ala este del patio del castillo), cruza el portal azul y visita Puerto Escama, la ciudad pesquera de Aldamar, al otro lado del mar.", reward: { xp: 80 }, next: "s_harbor" },
  { id: "s_harbor", kind: "side", title: "La capitana del puerto", giver: "archmage", type: "talk", target: "harbor_master", count: 1,
    description: "Preséntate a Marea, la capitana del puerto, en el malecón.", reward: { xp: 60, coins: 15 } },
  { id: "s_sardines", kind: "side", title: "Sardinas para la Lonja", giver: "fishmonger", type: "collect", target: "sardine", count: 6, job: "fisher",
    description: "Rosalba se ha quedado sin sardinas. Pesca 6 desde los muelles o la orilla.", reward: { xp: 160, coins: 50 }, next: "s_tuna" },
  { id: "s_tuna", kind: "side", title: "Atún de altura", giver: "fishmonger", type: "collect", target: "tuna", count: 3, job: "fisher", minLevel: 4,
    description: "Un banquete en Valdoria pide atún. Hace falta barca y caña de altura: busca los bancos lejos de la costa.", reward: { xp: 450, coins: 160 } },
  { id: "s_lighthouse", kind: "side", title: "La luz del faro", giver: "harbor_master", type: "visit", target: "lighthouse", place: PLACES.lighthouse, count: 1,
    description: "El farero no responde. Llega a la Isla del Faro (en La Sirena, desde el Muelle de Ultramar, o en tu barca) y mira qué pasa.", reward: { xp: 140, coins: 30 }, next: "s_smugglers" },
  { id: "s_smugglers", kind: "side", title: "Contrabandistas", giver: "harbor_master", type: "kill", target: "bandit", count: 5, minLevel: 7,
    description: "El farero vio luces en el Islote del Naufragio: contrabandistas. Abate a 5 y vuelve con Marea.", reward: { xp: 700, coins: 140 },
    thanks: "Buen trabajo. Esta noche el faro volverá a brillar sin miedo." },
  { id: "s_ferry", kind: "side", title: "Pasaje a las Gaviotas", giver: "ferry_master", type: "visit", target: "gullsPier", place: PLACES.gullsPier, count: 1,
    description: "Sube a La Sirena en el Muelle de Ultramar (la cabeza del muelle mayor) mientras está atracada y baja en el Embarcadero de las Gaviotas.", reward: { xp: 90, coins: 20 } },
];
export const QUESTS: Record<string, QuestDef> = Object.fromEntries(Q.map(q => [q.id, q]));
export const questOf = (id: string | undefined) => id ? QUESTS[id] : undefined;
export const turnInOf = (q: QuestDef) => q.turnIn ?? q.giver;
/** Orden de la historia principal (siguiendo `next` desde la primera). */
export const MAIN_CHAIN: string[] = (() => { const out: string[] = []; let id: string | undefined = "guild"; while (id && !out.includes(id)) { out.push(id); id = QUESTS[id]?.next; } return out; })();
/** Misión principal en curso según las completadas (para partidas guardadas antes de añadir capítulos). */
export function resumeMain(completed: string[]): string | undefined { return MAIN_CHAIN.find(id => !completed.includes(id)); }

export interface QuestPlayer { level: number; job?: string; completed: string[] }
/** Qué le falta a un jugador para poder hacer una misión ("" si nada). */
export function questLock(q: QuestDef, p: QuestPlayer): string {
  if (q.minLevel && p.level < q.minLevel) return `Necesitas nivel ${q.minLevel}`;
  if (q.job && p.job !== q.job) return `Solo con el oficio de ${jobOf(q.job)?.name.toLowerCase() ?? q.job}`;
  const miss = q.requires?.find(r => !p.completed.includes(r));
  if (miss) return `Antes: ${QUESTS[miss]?.title ?? miss}`;
  return "";
}
/** Misión anterior de cada continuación de una cadena. */
const PREV = new Map(Q.filter(q => q.next).map(q => [q.next!, q.id]));
/**
 * Secundarias que ofrece un NPC: sin las hechas ni las activas. Las continuaciones de una cadena solo si ya hiciste
 * la anterior (normalmente empiezan solas; así se pueden retomar si se abandonaron).
 */
export function offersOf(npcId: string, p: QuestPlayer, active: string[]): { q: QuestDef; lock: string }[] {
  return Q.filter(q => q.kind === "side" && q.giver === npcId && !p.completed.includes(q.id) && !active.includes(q.id) && (!PREV.has(q.id) || p.completed.includes(PREV.get(q.id)!)))
    .map(q => ({ q, lock: questLock(q, p) }));
}
/** ¿El paso actual está hecho y solo falta entregarla? */
export const questDone = (q: QuestDef, n: number) => (q.type === "kill" || q.type === "collect") && n >= q.count;
