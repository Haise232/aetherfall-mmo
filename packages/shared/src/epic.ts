// Definitivas «épicas»: conjuro con tiempo de casteo, radio ampliado, recitado y efectos que cambian el cielo.
// Reglas puras compartidas: el servidor (zone.ts) lleva el conjuro (si te mueves, te aturden o te subes a la montura
// se rompe) y aplica el radio; el cliente dibuja el conjuro, la cámara de cine y el golpe (world/epic.ts).
// Portado del cliente Godot (scripts/spell_epic.gd).
import type { SkillDef } from "./classes";

/** Clave de cada definitiva épica (la escena que se dibuja). */
export type EpicKey = "purgatory" | "ecatombe" | "blizzard" | "deluge" | "divine_sword" | "yggdrasil" | "creation" | "tornado" | "starfall";
/** Clima que deja el hechizo en todo el mapa durante `weatherSec` s (solo visual). */
export type WeatherKind = "sun" | "storm" | "snow" | "rain" | "clear";

export interface EpicDef {
  /** Segundos de conjuro (0: se lanza al momento). */
  cast?: number;
  /** Radio del golpe (sustituye al de la habilidad). */
  radius?: number;
  /** Frases del conjuro, repartidas a lo largo del casteo (la última, al soltarlo). */
  chant?: string[];
  weather?: WeatherKind; weatherSec?: number; weatherMsg?: string;
  /** Destrozo que deja en el suelo (quemadura, escarcha, rayo o charcos) y cuándo aparece tras el golpe. */
  scar?: "fire" | "frost" | "lightning" | "water"; scarDelay?: number;
  /** Puesta en escena del conjuro. */
  kneel?: boolean; // el paladín se arrodilla a rezar y al final señala al pecador
  roar?: boolean; // el bárbaro ruge mientras crece el árbol del mundo
  storm?: boolean; // durante el casteo se forma la tormenta sobre el mago
  creation?: boolean; // el mago levita y tiende la mano al Creador
  daySec?: number; // La Creación: segundos de mediodía forzado
  /** Torbellino: radio desde el que arrastra a las criaturas hacia el mago y cuánto dura. */
  pull?: number; pullSec?: number;
  shout?: string; // grito al lanzarla (sin conjuro)
  /** Campo que se queda tras el golpe: cada `every` s daña (×`mult` del daño del lanzador) y ralentiza a los enemigos dentro del radio, durante `sec` s. */
  field?: { sec: number; every: number; mult: number; slow?: boolean };
}

export const EPICS: Record<EpicKey, EpicDef> = {
  purgatory: {
    cast: 5, radius: 18, weather: "sun", weatherSec: 240, scar: "fire", scarDelay: 1,
    weatherMsg: "El fuego del infierno calcina el cielo: un sol abrasador cae sobre todo Valdoria.",
    chant: [
      "Rey de las llamas que reinas bajo la tierra… escucha mi súplica…",
      "…ábreme las puertas del infierno y préstame tu poder…",
      "…a cambio te ofrezco las cenizas de mis enemigos.",
      "Rey del infierno: «Toma mi fuego, mortal… y calcínalo todo.»",
      "¡¡PURGATORIO!!",
    ],
  },
  ecatombe: {
    cast: 5, radius: 28, weather: "storm", weatherSec: 240, scar: "lightning", scarDelay: 0.4, storm: true,
    weatherMsg: "La tormenta se extiende por todo Valdoria.",
    chant: [
      "¡Oh, cielos que rugís sobre el mundo, escuchad mi llamada…!",
      "…nubes de tormenta, girad y reuníos sobre mí…",
      "…que caiga la lluvia y despierte el trueno…",
      "¡Señor del rayo, abre tu ojo y desciende!",
      "¡¡ECATOMBE!!",
    ],
  },
  blizzard: {
    cast: 4.5, radius: 34, weather: "snow", weatherSec: 240, scar: "frost", scarDelay: 0.4, field: { sec: 45, every: 1, mult: 0.3 },
    weatherMsg: "Un invierno eterno cae sobre todo Valdoria: empieza a nevar.",
    chant: [
      "Viento del norte, aliento de los glaciares eternos…",
      "…detén el latido del mundo y congela el tiempo…",
      "…que la nieve cubra la tierra y el hielo devore la vida…",
      "¡Despierta, invierno sin fin!",
      "¡¡ERA DE HIELO!!",
    ],
  },
  deluge: {
    cast: 4.5, radius: 26, weather: "rain", weatherSec: 240, scar: "water", scarDelay: 3,
    weatherMsg: "Las aguas no se calman: la lluvia cubre todo Valdoria.",
    chant: [
      "Madre de los océanos, señora de las profundidades…",
      "…escucha el rugido de las mareas en mi sangre…",
      "…alza tus aguas por encima de las montañas…",
      "¡Que el mar se trague la tierra!",
      "¡¡TSUNAMI!!",
    ],
  },
  divine_sword: {
    cast: 5, radius: 16, kneel: true,
    chant: [
      "Por favor, Dios… escucha a tu humilde siervo…",
      "…ayúdame a castigar a este pecador…",
      "…que tu justicia descienda de los cielos…",
      "¡Yo te señalo, pecador!",
      "¡¡ESPADA DEL JUICIO!!",
    ],
  },
  yggdrasil: {
    cast: 5, radius: 14, roar: true,
    chant: [
      "¡Raíces del mundo, despertad bajo mis pies!",
      "…este cobarde no merece volver a ver la luz del sol…",
      "¡Arrastradlo a las profundidades de la tierra!",
      "¡Yggdrasil, despierta!",
      "¡¡PRISIÓN DE YGGDRASIL!!",
    ],
  },
  creation: {
    // La cura usa el radio de la habilidad (150): aquí no se cambia.
    cast: 6, creation: true, daySec: 240, weather: "clear", weatherSec: 240,
    weatherMsg: "La mano del Creador roza el mundo: todos los presentes sanan y un sol radiante hace de día en todo Valdoria.",
    chant: [
      "Creador de todo cuanto existe… mira a tu criatura…",
      "…desde el principio de los tiempos tiendes tu mano hacia nosotros…",
      "…tócanos una vez más y devuélvenos el aliento de la vida…",
      "¡Que se haga la luz!",
      "¡¡LA CREACIÓN!!",
    ],
  },
  starfall: {
    cast: 4, radius: 26, field: { sec: 15, every: 1, mult: 0.35, slow: true },
    chant: [
      "Estrellas que veláis desde el principio del mundo…",
      "…abrid vuestra puerta y escuchad mi voz…",
      "…que vuestra luz juzgue a quien camina en la sombra…",
      "¡Descended!",
      "¡¡EL JUICIO DE LAS ESTRELLAS!!",
    ],
  },
  tornado: { pull: 14, pullSec: 2.6, shout: "¡Llamas, girad y devoradlo todo! ¡Torbellino de fuego!" },
};

/** Definitivas sin `vfx` propio que se reconocen por su nombre. */
const BY_NAME: Record<string, EpicKey> = { "Juicio divino": "divine_sword", "Terremoto": "yggdrasil" };

/** Clave épica de una habilidad (o undefined si no es épica). */
export function epicKey(sk: Pick<SkillDef, "name" | "vfx"> | undefined): EpicKey | undefined {
  if (!sk) return undefined;
  const k = BY_NAME[sk.name] ?? sk.vfx;
  return k && k in EPICS ? (k as EpicKey) : undefined;
}
export const epicOf = (sk: Pick<SkillDef, "name" | "vfx"> | undefined): EpicDef | undefined => { const k = epicKey(sk); return k ? EPICS[k] : undefined; };
/** Radio con el que golpea la habilidad (el épico si lo tiene). */
export const epicRadius = (sk: SkillDef) => epicOf(sk)?.radius ?? sk.radius ?? 0;
/** Segundos de conjuro (0: instantánea). */
export const castTime = (sk: Pick<SkillDef, "name" | "vfx"> | undefined) => epicOf(sk)?.cast ?? 0;
/** Frase del conjuro que toca a los `t` s de un casteo de `dur` s. */
export function chantLine(e: EpicDef | undefined, t: number, dur: number): string | undefined {
  const c = e?.chant; if (!c?.length) return undefined;
  return c[Math.min(c.length - 1, Math.max(0, Math.floor((t / Math.max(0.01, dur)) * c.length)))];
}
