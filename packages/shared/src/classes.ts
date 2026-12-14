// Clases y aspectos de personaje. La clase decide el modelo; cada clase tiene sus propios aspectos.
// Por ahora es solo apariencia: las estadísticas no cambian con la clase.
// Habilidades (teclas 1-2-3). Cinco mecánicas básicas; los números son un primer ajuste, no un balance definitivo.
//  strike: golpe al objetivo · charge: salta hasta el objetivo y golpea · aoe: daña alrededor de ti
//  buff: efecto temporal sobre ti · blink: te teletransporta hacia delante · heal: te cura
// Cualquier habilidad puede además curar (`heal`: fracción de tu vida máxima).
// Cada habilidad tiene un elemento (`element`, ver elements.ts): decide sus efectos extra y cómo se ve.
import type { ElementId } from "./elements";
export type BuffId = "guard" | "rage" | "aegis" | "tension";
/** taken/dealt: multiplicadores del daño recibido y hecho · speed: de la velocidad a pie. */
export const BUFFS: Record<BuffId, { name: string; taken: number; dealt: number; speed?: number }> = {
  guard: { name: "En guardia", taken: 0.4, dealt: 1 }, // recibes el 40 % del daño
  rage: { name: "Furia", taken: 1, dealt: 1.5 }, // haces un 50 % más de daño
  aegis: { name: "Égida sagrada", taken: 0.3, dealt: 1.2 }, // recibes el 30 % del daño y pegas un 20 % más
  tension: { name: "Subida de tensión", taken: 0.7, dealt: 1, speed: 1.25 }, // electrizado: 30 % menos de daño y 25 % más rápido
};
export interface SkillDef {
  name: string; desc: string; cd: number; // enfriamiento en segundos
  kind: "strike" | "charge" | "aoe" | "buff" | "blink" | "heal";
  range?: number; // strike/charge: distancia al objetivo · blink: metros que avanza
  radius?: number; // aoe
  mult?: number; // multiplicador sobre tu daño
  stun?: number; // segundos que deja aturdido (solo afecta a criaturas)
  buff?: BuffId; dur?: number;
  heal?: number; // fracción de la vida máxima que te cura al lanzarla (con `radius` en heal/buff: también a los jugadores cercanos)
  chain?: number; // rayo: saltos de la cadena (sin él, los de CHAIN)
  anim: string; // animación del modelo
  element?: ElementId; // fuego, escarcha, rayo, arcano, luz, sombra o físico (sin él: físico)
  /** Solo presentación (y, para las definitivas épicas, su conjuro: ver epic.ts). slam: golpe contra el suelo en vez de tajo en remolino. */
  vfx?: SkillVfx;
}
export type SkillVfx = "starfall" | "slam" | "flame" | "tornado" | "wisp" | "ice" | "frost" | "thunder" | "chain" | "tension" | "water" | "wave"
  | "purgatory" | "blizzard" | "ecatombe" | "deluge" | "creation";
export type ClassId = "knight" | "barbarian" | "mage" | "rogue" | "ranger";
// Pasiva: siempre activa, la aplica el servidor. Cada clase (y cada forma bendecida) tiene la suya.
export interface PassiveDef {
  name: string; desc: string;
  block?: number; // probabilidad de bloquear por completo un golpe recibido
  taken?: number; // multiplicador del daño recibido
  rage?: number; // daño extra máximo (con la vida a cero), crece al perder vida
  killHeal?: number; // fracción de vida máxima que recuperas al matar
  cdMult?: number; // multiplicador de los enfriamientos de habilidades
  crit?: number; critMult?: number; // probabilidad y multiplicador de crítico
  speed?: number; // multiplicador de velocidad a pie
  regen?: number; // fracción de vida máxima por segundo
  lifesteal?: number; // fracción del daño hecho que te cura
  burn?: number; burnSec?: number; // tu fuego quema `burn` del golpe por segundo durante `burnSec` s (sin ellos: BURN)
}
// Monturas (tecla R). Solo la escoba vuela; las demás corren por el suelo y chocan con los muros como a pie.
export type MountId = "broom" | "horse" | "warhorse" | "goat" | "panther" | "dragon" | BoatId;
/** Embarcaciones (se compran al carpintero de ribera de Puerto Escama): solo navegan, nunca pisan tierra. */
export type BoatId = "rowboat" | "sailboat" | "carrack";
export const BOAT_IDS: BoatId[] = ["rowboat", "sailboat", "carrack"];
/** Casco de cada barca (m): cuánto sobresale la proa por delante del jugador y media manga. Todo tiene que estar en el agua (ver boatFits). */
export const BOAT_BOW: Record<BoatId, number> = { rowboat: 1.6, sailboat: 2.4, carrack: 3.6 };
export const BOAT_BEAM: Record<BoatId, number> = { rowboat: 0.8, sailboat: 1.05, carrack: 1.9 };
export const isBoat = (m: string | null | undefined): m is BoatId => !!m && (BOAT_IDS as string[]).includes(m);
export const MOUNTS: Record<MountId, { name: string; flies: boolean; speedMult: number; boat?: boolean }> = {
  rowboat: { name: "Bote de remos", flies: false, speedMult: 1.5, boat: true },
  sailboat: { name: "Velero", flies: false, speedMult: 2.3, boat: true },
  carrack: { name: "Carabela", flies: false, speedMult: 2.9, boat: true },
  broom: { name: "Escoba voladora", flies: true, speedMult: 2.6 },
  horse: { name: "Caballo", flies: false, speedMult: 2.3 },
  warhorse: { name: "Corcel sagrado", flies: false, speedMult: 2.4 },
  goat: { name: "Cabra montesa", flies: false, speedMult: 2.1 },
  panther: { name: "Pantera sombría", flies: false, speedMult: 2.4 },
  dragon: { name: "Dragón", flies: true, speedMult: 3.2 }, // se gana derrotando al jefe dragón
};
export interface StyleDef {
  name: string;
  kind: "Knight" | "Barbarian" | "Mage" | "Rogue" | "Rogue_Hooded" | "Ranger"; // modelo (.glb)
  show: string[]; // accesorios visibles
  hidden?: boolean; // no se muestra en la creación inicial
  tint?: number; // tinte opcional del modelo
  // --- formas bendecidas por la diosa: son casi una clase propia ---
  title?: string; // nombre de clase que se muestra (también elige la definitiva: ULTIMATES[title])
  element?: ElementId; // escuela de magia (magos elementales)
  desc?: string; // descripción en la creación de personaje
  color?: number; // color de sus efectos y de la barra de habilidades
  glow?: number; // resplandor suave propio del modelo
  palette?: Record<number, number>; // recoloreado de la textura: casilla del atlas (fila*8+columna) -> color
  aura?: "light" | "paladin"; // adornos de luz (halo, orbes, alas)
  unarmed?: string[]; // sustituye a lo que lleva la clase en las manos
  shield?: string; // escudo que acompaña al arma equipada
  skills?: [SkillDef, SkillDef, SkillDef]; // sustituyen a las de la clase
  mount?: MountId; // sustituye a la montura de la clase
  passive?: PassiveDef; // sustituye a la pasiva de la clase
}
export interface ClassDef {
  id: ClassId; name: string; blurb: string; color: number;
  unarmed: string[]; // lo que lleva en las manos sin arma equipada
  range?: number; // alcance del ataque básico; sin él, cuerpo a cuerpo (PLAYER.range)
  styles: StyleDef[];
  skills: [SkillDef, SkillDef, SkillDef];
  mount: MountId;
  passive: PassiveDef;
}
export const CLASSES: ClassDef[] = [
  {
    id: "knight", name: "Caballero", blurb: "Acero, escudo y juramento. Guarda las puertas de la ciudad.", color: 0x3d6fa8, unarmed: ["Round_Shield"], mount: "horse",
    passive: { name: "Escudo firme", desc: "20 % de probabilidad de bloquear por completo un golpe y recibes un 10 % menos de daño.", block: 0.2, taken: 0.9 },
    styles: [
      { name: "Yelmo y capa", kind: "Knight", show: ["Knight_Helmet", "Knight_Cape"] },
      { name: "Solo yelmo", kind: "Knight", show: ["Knight_Helmet"] },
      { name: "Cara descubierta", kind: "Knight", show: ["Knight_Cape"] },
      {
        name: "Paladín", kind: "Knight", show: ["Knight_Helmet", "Knight_Cape"], hidden: true,
        title: "Paladín", color: 0xf2c94c, glow: 0x6a5420,
        palette: { 3: 0xe8ecf2, 7: 0xe8ecf2, 10: 0xdfe4ec, 11: 0xdfe4ec, 4: 0xd6a838, 15: 0xd6a838, 8: 0x2f5fb0, 18: 0x2f5fb0, 12: 0xf4c84a, 6: 0xd6a838, 13: 0x2f5fb0, 19: 0x2f5fb0 }, aura: "paladin", unarmed: ["1H_Sword", "Rectangle_Shield"], shield: "Rectangle_Shield", mount: "warhorse",
        passive: { name: "Juramento de luz", desc: "Bloqueas el 25 % de los golpes, recibes un 15 % menos de daño y recuperas un 1 % de vida por segundo.", block: 0.25, taken: 0.85, regen: 0.01 },
        skills: [
          { name: "Martillo de justicia", desc: "Golpe sagrado que aturde 2,5 s al objetivo.", cd: 8, kind: "strike", range: 3.5, mult: 1.8, stun: 2.5, anim: "1H_Melee_Attack_Chop", element: "light" },
          { name: "Égida sagrada", desc: "6 s: recibes un 70 % menos de daño, pegas un 20 % más y recuperas un 15 % de vida.", cd: 16, kind: "buff", buff: "aegis", dur: 6, heal: 0.15, anim: "Block", element: "light" },
          { name: "Consagración", desc: "La luz estalla a tu alrededor: daña a los enemigos cercanos y te cura un 12 %.", cd: 11, kind: "aoe", radius: 5, mult: 1.7, heal: 0.12, anim: "1H_Melee_Attack_Slice_Horizontal", element: "light" },
        ],
      },
    ],
    skills: [
      { name: "Golpe de escudo", desc: "Golpea al objetivo y lo aturde 2 s.", cd: 8, kind: "strike", range: 3, mult: 1.2, stun: 2, anim: "Block_Attack", element: "physical" },
      { name: "En guardia", desc: "Durante 5 s recibes menos de la mitad del daño.", cd: 14, kind: "buff", buff: "guard", dur: 5, anim: "Block", element: "physical" },
      { name: "Barrido", desc: "Tajo amplio que daña a todos los enemigos cercanos.", cd: 10, kind: "aoe", radius: 4, mult: 1.5, anim: "1H_Melee_Attack_Slice_Horizontal", element: "physical" },
    ],
  },
  {
    id: "barbarian", name: "Bárbaro", blurb: "Bajó de la sierra con una piel de oso y pocas palabras.", color: 0x9b2f3d, unarmed: [], mount: "goat",
    passive: { name: "Sangre caliente", desc: "Cuanta menos vida te queda, más daño haces (hasta +50 %). Cada enemigo que matas te devuelve un 10 % de vida.", rage: 0.5, killHeal: 0.1 },
    styles: [
      { name: "Gorro de oso y capa", kind: "Barbarian", show: ["Barbarian_Hat", "Barbarian_Cape"] },
      { name: "Gorro de oso", kind: "Barbarian", show: ["Barbarian_Hat"] },
      { name: "Cabeza descubierta", kind: "Barbarian", show: [] },
    ],
    skills: [
      { name: "Hachazo", desc: "Un golpe brutal al objetivo.", cd: 6, kind: "strike", range: 3, mult: 2.2, anim: "2H_Melee_Attack_Chop", element: "physical" },
      { name: "Torbellino", desc: "Giras y dañas a todos los enemigos a tu alrededor.", cd: 9, kind: "aoe", radius: 4.5, mult: 1.4, anim: "2H_Melee_Attack_Spin", element: "physical" },
      { name: "Furia", desc: "Durante 6 s haces un 50 % más de daño.", cd: 18, kind: "buff", buff: "rage", dur: 6, anim: "Cheer", element: "physical" },
    ],
  },
  {
    id: "mage", name: "Mago", blurb: "Estudió en la torre del castillo. Varita en mano y sombrero de pico.", color: 0x6b4a8f, unarmed: ["1H_Wand"], range: 12, mount: "broom",
    passive: { name: "Mente arcana", desc: "Tus habilidades se recargan un 25 % más rápido.", cdMult: 0.75 },
    styles: [
      { name: "Sombrero y capa", kind: "Mage", show: ["Mage_Hat", "Mage_Cape"] },
      { name: "Solo sombrero", kind: "Mage", show: ["Mage_Hat"] },
      { name: "Capa sin sombrero", kind: "Mage", show: ["Mage_Cape"] },
      {
        name: "Mago de la Luz", kind: "Mage", show: ["Mage_Hat", "Mage_Cape"], hidden: true,
        title: "Mago de la Luz", color: 0xffe08a, glow: 0x5a4a20,
        passive: { name: "Gracia divina", desc: "Tus habilidades se recargan un 30 % más rápido y el daño que haces te cura un 15 %.", cdMult: 0.7, lifesteal: 0.15 },
        palette: { 8: 0xf6f1e4, 9: 0xf6f1e4, 15: 0xe9d7a0, 10: 0xe8c66a, 17: 0xe8c66a, 5: 0xf0c450, 24: 0xf0c450, 18: 0x8fd4ff, 22: 0xbfe8ff }, aura: "light", unarmed: ["2H_Staff"],
        skills: [
          { name: "Lanza de luz", desc: "Un rayo de luz atraviesa al objetivo desde muy lejos.", cd: 4, kind: "strike", range: 16, mult: 2.2, anim: "Spellcast_Shoot", element: "light" },
          { name: "Sol naciente", desc: "Un estallido cegador daña y deslumbra 2 s a los enemigos cercanos.", cd: 12, kind: "aoe", radius: 7, mult: 1.5, stun: 2, anim: "Spellcast_Raise", element: "light" },
          { name: "Plegaria sanadora", desc: "La diosa te devuelve un 35 % de tu vida.", cd: 16, kind: "heal", heal: 0.35, anim: "Spellcast_Long", element: "light" },
        ],
      },
      // ---- escuelas elementales (después de la forma bendecida: los índices guardados no cambian) ----
      {
        name: "Escuela de Fuego", title: "Mago de Fuego", kind: "Mage", element: "fire", desc: "Escuela de fuego: llamas que prenden, torbellinos y un purgatorio que arrasa.", show: ["Mage_Hat", "Mage_Cape"], color: 0xd95a2b, unarmed: ["2H_Staff"],
        palette: { 8: 0xa8231b, 9: 0xa8231b, 15: 0x2a1410, 10: 0xff7a1a, 17: 0xff7a1a, 5: 0xffb020, 24: 0xe8b23a, 18: 0xff5a10, 22: 0xffb347 }, // túnica carmesí, ribetes de brasa y oro
        passive: { name: "Pira viva", desc: "Tus hechizos se recargan un 20 % más rápido y tus llamas prenden: los enemigos pierden un 10 % del golpe por segundo durante 5 s.", cdMult: 0.8, burn: 0.1, burnSec: 5 },
        skills: [
          { name: "Lanzar llama", desc: "Lanzas una lengua de fuego que golpea desde lejos y prende al objetivo.", cd: 5, kind: "strike", range: 13, mult: 1.7, anim: "Spellcast_Shoot", element: "fire", vfx: "flame" },
          { name: "Torbellino de fuego", desc: "Un torbellino de llamas arrastra hacia ti a las criaturas cercanas, las quema y las aturde brevemente.", cd: 10, kind: "aoe", radius: 5.5, mult: 1.4, stun: 0.8, anim: "Spellcast_Raise", element: "fire", vfx: "tornado" },
          { name: "Fuego fatuo", desc: "Un fuego fatuo te cura a ti y a los aliados cercanos un 28 %.", cd: 16, kind: "heal", heal: 0.28, radius: 8, anim: "Spellcast_Long", element: "fire", vfx: "wisp" },
        ],
      },
      {
        name: "Escuela de Hielo", title: "Mago de Hielo", kind: "Mage", element: "frost", desc: "Escuela de escarcha: hielo que congela, frena y protege.", show: ["Mage_Hat", "Mage_Cape"], color: 0x6fb7e8, unarmed: ["2H_Staff"],
        palette: { 8: 0xa9d8f5, 9: 0xa9d8f5, 15: 0x2b4a6e, 10: 0xf4fbff, 17: 0xf4fbff, 5: 0xc6d6e6, 24: 0xd8e6f2, 18: 0x8fe6ff, 22: 0xd9f6ff }, // escarcha: azul pálido, blanco y plata
        passive: { name: "Sangre helada", desc: "Tus hechizos se recargan un 25 % más rápido.", cdMult: 0.75 },
        skills: [
          { name: "Lanza de hielo", desc: "Una lanza de hielo atraviesa al objetivo desde muy lejos y lo congela un instante.", cd: 6, kind: "strike", range: 14, mult: 1.7, stun: 1.4, anim: "Spellcast_Shoot", element: "frost", vfx: "ice" },
          { name: "Nova de escarcha", desc: "Una explosión de hielo daña y congela a los enemigos cercanos.", cd: 12, kind: "aoe", radius: 6, mult: 1.2, stun: 2.5, anim: "Spellcast_Raise", element: "frost", vfx: "frost" },
          { name: "Refugio glacial", desc: "Un manto de hielo reduce el daño que recibes durante 5 s.", cd: 16, kind: "buff", buff: "guard", dur: 5, anim: "Spellcast_Long", element: "frost", vfx: "ice" },
        ],
      },
      {
        name: "Escuela de Rayo", title: "Mago de Rayo", kind: "Mage", element: "lightning", desc: "Escuela de tormenta: rayos rectos, rebotes eléctricos y una ecatombe desde las nubes.", show: ["Mage_Hat", "Mage_Cape"], color: 0xd9c65a, unarmed: ["1H_Wand", "Spellbook"],
        palette: { 8: 0x262b48, 9: 0x262b48, 15: 0x12142a, 10: 0xf2d43a, 17: 0xf2d43a, 5: 0xfff07a, 24: 0xffe14d, 18: 0xbfe0ff, 22: 0xfff6a0 }, // tormenta: azul noche con rayos amarillos
        passive: { name: "Pulso eléctrico", desc: "Tus hechizos se recargan un 30 % más rápido.", cdMult: 0.7 },
        skills: [
          { name: "Trueno", desc: "Lanzas un rayo recto que golpea al objetivo desde lejos.", cd: 5, kind: "strike", range: 14, mult: 1.8, chain: 0, anim: "Spellcast_Shoot", element: "lightning", vfx: "thunder" },
          { name: "Zap", desc: "Un rayo rebota entre los enemigos cercanos haciendo daño a cada uno.", cd: 9, kind: "strike", range: 12, mult: 1.4, chain: 2, anim: "Spellcast_Shoot", element: "lightning", vfx: "chain" },
          { name: "Subida de tensión", desc: "Te electrizas durante 8 s: corres un 25 % más rápido, recibes un 30 % menos de daño y recuperas un 25 % de vida.", cd: 16, kind: "buff", buff: "tension", dur: 8, heal: 0.25, anim: "Spellcast_Long", element: "lightning", vfx: "tension" },
        ],
      },
      {
        name: "Escuela de Agua", title: "Mago de Agua", kind: "Mage", element: "water", desc: "Escuela de las olas: chorros, mareas y bendiciones que curan.", show: ["Mage_Hat", "Mage_Cape"], color: 0x3c8fc4, unarmed: ["2H_Staff"],
        palette: { 8: 0x1d8a8c, 9: 0x1d8a8c, 15: 0x123f5c, 10: 0x6fe3d6, 17: 0x6fe3d6, 5: 0xeef6f2, 24: 0xc9e8e0, 18: 0x3cc8ff, 22: 0x9ff0ff }, // mar: turquesa, espuma y perla
        passive: { name: "Marea viva", desc: "Tus hechizos se recargan un 25 % más rápido.", cdMult: 0.75 },
        skills: [
          { name: "Chorro de agua", desc: "Un chorro a presión golpea desde lejos y desestabiliza al objetivo.", cd: 6, kind: "strike", range: 13, mult: 1.6, stun: 0.6, anim: "Spellcast_Shoot", element: "water", vfx: "water" },
          { name: "Marea", desc: "Una ola arrasa a los enemigos cercanos y los ralentiza.", cd: 11, kind: "aoe", radius: 6.5, mult: 1.2, stun: 1, anim: "Spellcast_Raise", element: "water", vfx: "wave" },
          { name: "Bendición de las olas", desc: "El agua bendita cura un 26 % a ti y a los aliados cercanos.", cd: 16, kind: "heal", heal: 0.26, radius: 7, anim: "Spellcast_Long", element: "water", vfx: "wisp" },
        ],
      },
    ],
    skills: [
      { name: "Descarga arcana", desc: "Orbe arcano que golpea desde lejos; pega más fuerte a quien está quemado, helado o aturdido.", cd: 4, kind: "strike", range: 14, mult: 1.8, anim: "Spellcast_Shoot", element: "arcane" },
      { name: "Nova de escarcha", desc: "Daña y congela 2,5 s a los enemigos cercanos; al descongelarse siguen ralentizados.", cd: 12, kind: "aoe", radius: 6, mult: 1.2, stun: 2.5, anim: "Spellcast_Raise", element: "frost" },
      { name: "Parpadeo", desc: "Te teletransportas 8 m hacia delante.", cd: 10, kind: "blink", range: 8, anim: "Dodge_Forward", element: "arcane" },
    ],
  },
  {
    id: "rogue", name: "Pícaro", blurb: "Conoce cada callejón. Cuchillo corto y paso ligero.", color: 0x4f8a4c, unarmed: ["Knife"], mount: "panther",
    passive: { name: "Golpe certero", desc: "25 % de probabilidad de asestar un crítico de daño doble. Corres un 12 % más rápido.", crit: 0.25, critMult: 2, speed: 1.12 },
    styles: [
      { name: "Encapuchado", kind: "Rogue_Hooded", show: ["Rogue_Cape"] },
      { name: "Con capa", kind: "Rogue", show: ["Rogue_Cape"] },
      { name: "Sin capa", kind: "Rogue", show: [] },
    ],
    skills: [
      { name: "Puñalada", desc: "Estocada rápida y fuerte al objetivo.", cd: 5, kind: "strike", range: 3, mult: 2, anim: "1H_Melee_Attack_Stab", element: "physical" },
      { name: "Paso sombrío", desc: "Apareces junto a un objetivo lejano y lo golpeas.", cd: 10, kind: "charge", range: 12, mult: 1.5, anim: "Dualwield_Melee_Attack_Stab", element: "shadow" },
      { name: "Bomba de humo", desc: "Aturde 3 s a los enemigos cercanos.", cd: 14, kind: "aoe", radius: 4, mult: 0.5, stun: 3, anim: "Throw", element: "shadow" },
    ],
  },
  {
    // Explorador: modelo Ranger de KayKit Adventurers 2.0 (CC0) con las animaciones de arco de KayKit Character Animations 1.1
    id: "ranger", name: "Explorador", blurb: "Vigila los caminos desde los bosques. Arco largo y vista de halcón.", color: 0x7a9a3c, unarmed: ["Bow"], range: 15, mount: "horse",
    passive: { name: "Ojo de halcón", desc: "20 % de probabilidad de un crítico de daño ×1,8. Corres un 8 % más rápido.", crit: 0.2, critMult: 1.8, speed: 1.08 },
    styles: [
      { name: "Montaraz", kind: "Ranger", show: [] },
      { name: "Cazador del norte", kind: "Ranger", show: [], tint: 0xd8e2ff },
      { name: "Guarda del bosque", kind: "Ranger", show: [], tint: 0xd9f0c8 },
    ],
    skills: [
      { name: "Disparo certero", desc: "Una flecha tensada al máximo golpea muy fuerte desde muy lejos.", cd: 5, kind: "strike", range: 17, mult: 2, anim: "Ranged_Bow_Release", element: "physical" },
      { name: "Andanada", desc: "Disparas a quemarropa a todos los enemigos que te rodean.", cd: 10, kind: "aoe", radius: 5, mult: 1.3, anim: "Ranged_Bow_Release_Up", element: "physical" },
      { name: "Concentración", desc: "Contienes la respiración: durante 6 s haces un 50 % más de daño.", cd: 18, kind: "buff", buff: "rage", dur: 6, anim: "Ranged_Bow_Aiming_Idle", element: "physical" },
    ],
  },
];
/** Tono que multiplica el color del personaje (el primero lo deja tal cual). */
export const TONES = [
  { name: "Natural", color: 0xffffff }, { name: "Cálido", color: 0xffdcb8 }, { name: "Frío", color: 0xcfdcff },
  { name: "Musgo", color: 0xdcf5c8 }, { name: "Rosado", color: 0xffcfd6 }, { name: "Ceniza", color: 0xc4c4d2 },
];

/** Elección del jugador: [clase, índice de aspecto dentro de la clase, índice de tono]. */
export type LookSel = [cls: ClassId, style: number, tone: number];
export const classOf = (id: string) => CLASSES.find(c => c.id === id);
/** Valida una elección llegada de fuera (red o base de datos). */
export function validLook(cls: unknown, style: unknown, tone: unknown): LookSel | null {
  const c = typeof cls === "string" ? classOf(cls) : undefined;
  if (!c || !Number.isInteger(style) || !Number.isInteger(tone)) return null;
  if ((style as number) < 0 || (style as number) >= c.styles.length || (tone as number) < 0 || (tone as number) >= TONES.length) return null;
  return [c.id, style as number, tone as number];
}
/** Aspecto transformado por la bendición de la diosa: mago -> mago de la luz, caballero -> paladín. */
export function blessedLook(look: LookSel): LookSel {
  const [cls, , tone] = look;
  if (cls === "mage") return ["mage", 3, tone];
  if (cls === "knight") return ["knight", 3, tone];
  return look;
}
export const styleOf = (look?: LookSel) => (look ? classOf(look[0])?.styles[look[1]] : undefined);
/** Habilidades del personaje: las de su aspecto (formas bendecidas) o, si no tiene, las de su clase. */
export const skillsOf = (look?: LookSel) => styleOf(look)?.skills ?? (look ? classOf(look[0])?.skills : undefined);
/** Pasiva del personaje: la de su forma bendecida o la de su clase. */
export const passiveOf = (look?: LookSel): PassiveDef | undefined => styleOf(look)?.passive ?? (look ? classOf(look[0])?.passive : undefined);
/** Montura del personaje (R). */
export const mountOf = (look?: LookSel): MountId => styleOf(look)?.mount ?? (look ? classOf(look[0])?.mount : undefined) ?? "horse";
/** Color de los efectos del personaje. */
export const lookColor = (look?: LookSel) => styleOf(look)?.color ?? (look ? classOf(look[0])?.color : undefined) ?? 0xefe6d0;
/** Devuelve true si el personaje está en su forma bendecida por la diosa. */
export function isBlessed(look?: LookSel): boolean {
  return !!look && (look[0] === "mage" || look[0] === "knight") && look[1] === 3;
}
