import { createFormPicker } from "./ui/formPicker";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ClientMsg, EntityState, GameEvent, InvState, ServerMsg, Slot } from "@mmorpg/shared";
import { DODGE, dodgeStep } from "@mmorpg/shared";
import { MARKET_RANGE, TICK_MS, clampFlyY, clampXZ, fmtCoins, mergeEntity, undergroundAt } from "@mmorpg/shared";
import { BOAT_BOW, BOAT_BEAM, SHOPS, SHOP_RANGE, ISLES_REGION_X, boatFits, gateOf, isBoat, type BoatId } from "@mmorpg/shared";
import { GATHER, GATHER_NODES, RARITIES, gatherOfJob, gatherTime, hasRhythm, rarityOf, type GatherKind } from "@mmorpg/shared";
import { START_SKILLS, equippedSkills, freePoints, rankedSkill, skillByKey, BUFFS, castTime, epicKey, ULTIMATES, ALT_ULTIMATES } from "@mmorpg/shared";
import type { CharSummary } from "@mmorpg/shared";
import { DISTRICTS, SEATS, SEAT_RANGE, TOWNSFOLK_SEATS, districtAt, type DistrictId } from "@mmorpg/shared";
import { createGatherNodes } from "./world/nodes";
import { createGatherBar } from "./ui/gather";
import { createGatherFx } from "./world/gatherFx";
import { createGatherSound } from "./world/gatherSound";
import { createInventory } from "./ui/inventory";
import { createSkillsWindow } from "./ui/progression";
import { createTopbar } from "./ui/topbar";
import { createAdminPanel } from "./ui/admin";
import { createWorldBanner } from "./ui/worldEvents";
import { rayBlockDist } from "@mmorpg/shared";
import { INTERIOR_ROOMS, CITY_NAME, FLY, GODDESS_STATUE, PRAY_RANGE, ITEMS, mobOf, NPCS, PLAYER, QUESTS, TALK_RANGE, classOf, inSafeZone, isBlessed, jobOf, lookColor, MOUNTS, SWIM, inWater, mountOf, npcOf, passiveOf, questOf, questStep, npcsWithOffers, offersOf, turnInOf, type QuestStep, type LookSel, resolveCollisions, skillsOf, styleOf } from "@mmorpg/shared";
import { createMobModel, type MobModel } from "./models/mobs";
import { SNOW as SNOW_COVER } from "./world/snowCover";
import { Character, playerLook, preloadCharacters } from "./models/character";
import { cullAll, cullStats } from "./models/cull";
import { Broom } from "./models/broom";
import { Steed } from "./models/steed";
import { Dragon, createLair, preloadDragon } from "./models/dragon";
import { DragonSaddle } from "./models/dragonSaddle";
import { createDragonSound, type DragonSrc } from "./world/dragonSound";
import { buildLobby } from "./world/lobby";
import { buildDeepforge } from "./world/deepforge";
import { createPortals } from "./world/portals";
import { createCastleRooms } from "./world/castleRooms";
import { createGrass } from "./world/grass";
import { createEnvFx } from "./world/envFx";
import { createIsles } from "./world/isles";
import { createBoat, type BoatModel } from "./models/boats";
import { createShop } from "./ui/shop";
import type { Lake } from "./world/lake";
import { createSky } from "./world/sky";
import { createNightLights } from "./world/nightLights";
import { createFireflies } from "./world/fireflies";
import { buildLife } from "./world/life";
import "@fontsource-variable/grenze-gotisch";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "@fontsource/alegreya-sans/800.css";
import "./ui/hud.css";
import { createMinimap } from "./ui/minimap";
import { createLogin } from "./ui/login";
import { createCreator } from "./ui/create";
import { createSkillBar } from "./ui/skills";
import { createTargetFrame } from "./ui/target";
import { createFx, type ImpactKind } from "./world/fx";
import { createCombatSound, type CombatSfx } from "./world/combatSound";
import { createHitDir } from "./ui/hitDir";
import { createNpcs, type NpcMark } from "./world/npcs";
import { createBubble } from "./world/bubble";
import { createQuestUi, type TalkContext, type TrackEntry } from "./ui/quest";
import { createMarket } from "./ui/market";
import { createMarket as createMarketWorld } from "./world/market";
import { createParks } from "./world/parks";
import { createMountSound } from "./world/mountSound";
import { createAmbience } from "./world/ambience";
import { createSwimFx } from "./world/swimFx";
import { createTelegraphs } from "./world/telegraph";
import { createSpellFx, type StatusView } from "./world/spellFx";
import { createEpic } from "./world/epic";
import { createWeather } from "./world/weather";
import { createFlash } from "./world/epicKit";
import { ELEMENTS, type ElementId } from "@mmorpg/shared";
import { SHIP, SHIP_LINES, aboardShip, carryPoint, shipConstrain, shipPoses, shipTurn, stopPlace, type ShipPose } from "@mmorpg/shared";
import { createShips } from "./world/ships";
import { createIsleLife } from "./world/isleLife";
import { createIsleSound } from "./world/isleSound";
import { createLoading } from "./ui/loading";
import { gltfProgress, onGltfProgress } from "./models/gltf";
import { createLightBudget } from "./world/lightBudget";
import { createAdaptiveRes } from "./world/adaptiveRes";
import { ADMIN_FORMS, MOBS, type MobId } from "@mmorpg/shared";

// ---- Arranque ----
// Pantalla de carga (index.html + ui/loading.ts). El mundo se monta por bloques con una pausa entre ellos para que la
// barra avance; luego se esperan los modelos y se compilan TODOS los sombreadores antes del primer fotograma (antes el
// primer fotograma los compilaba de golpe y la página se quedaba congelada y en blanco varios segundos).
const loading = createLoading();
/** Cede el hilo hasta que el navegador pinte (con la pestaña oculta no hay fotogramas: entonces basta un instante). */
const paint = () => new Promise<void>(r => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 120); });
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
async function step(text: string, a: number, b: number) { loading.stage(text, a, b); await paint(); }
await step("Levantando las murallas…", 0.04, 0.3);
const minimap = createMinimap();

const $ = (id: string) => document.getElementById(id)!;
const info = $("info"), hpfill = $("hpfill"), hptxt = $("hptxt"), log = $("log"), chatin = $("chatin") as HTMLInputElement, deadEl = $("dead"), panel = $("panel"), xpfill = $("xpfill"), pname = $("pname"), lvl = $("lvl");

let renderer: THREE.WebGLRenderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true }); } // (plantilla: agujeros en el suelo, world/stencil.ts)
catch (e) {
  loading.fail("Tu navegador no puede mostrar gráficos 3D (WebGL 2). Activa la aceleración por hardware en sus ajustes, actualiza el navegador o prueba con otro.");
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 900);
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener("resize", resize); resize();

void preloadCharacters(); void preloadDragon();
createLair(scene); // guarida del dragón (claro quemado con rocas y huesos)
loading.progress(0.1);
const lobby = buildLobby(scene);
await step("Llenando el lago y los mares…", 0.3, 0.4);
// Aldamar (el mar y sus islas) se construye la primera vez que te acercas; el agua (ondas, color de las gotas) es la del
// lago en Valdoria y la del mar allí: swimFx y gatherFx usan este intermediario.
const isles = createIsles(scene, lobby.lights.sun, lobby.lights.hemi);
const inSea = (x: number) => x > ISLES_REGION_X;
const water: Lake = {
  ripple: (x, z, amp) => (inSea(x) ? isles : lobby.lake).ripple(x, z, amp),
  get tone() { return (inSea(camera.position.x) ? isles : lobby.lake).tone; },
  level: t => (inSea(camera.position.x) ? isles : lobby.lake).level(t),
  update: () => {},
};
const ships = createShips(scene, water); // barcos de línea de Aldamar (horario en shared/ships.ts)
const isleLife = createIsleLife(scene, water); // fauna y vecinos de Aldamar (solo visual, en cada cliente)
const isleSound = createIsleSound(); // oleaje, gaviotas, loros, ranas... (solo en Aldamar)
// Aviso de los barcos de línea (arriba): a bordo, adónde vas y cuánto falta; en un embarcadero, cuándo sale o llega.
const shipEl = document.createElement("div"); shipEl.id = "shipinfo"; shipEl.hidden = true; document.body.append(shipEl);
let shipInfoAt = 0;
const mmss = (s: number) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
/** Segundos hasta que el barco `li` atraque en su parada `k` (a saltos de 10 s y luego el minuto exacto: barato). */
function shipArrives(li: number, k: number, ms: number) {
  for (let s = 0; s < 1200; s += 10) if (shipPoses(ms + s * 1000)[li]!.docked === k) {
    for (let f = Math.max(0, s - 10); f <= s; f++) if (shipPoses(ms + f * 1000)[li]!.docked === k) return f;
    return s;
  }
  return Infinity;
}
function shipInfo(now: number, me: View) {
  if (now - shipInfoAt < 250) return;
  shipInfoAt = now;
  const ms = shipClock(now), sp = shipNow ?? shipPoses(ms), x = me.group.position.x, z = me.group.position.z;
  let html = "";
  if (myShip >= 0) {
    const p = sp[myShip]!, l = SHIP_LINES[myShip]!;
    html = p.docked >= 0
      ? `<strong>A bordo de ${l.ship}</strong><span>Zarpa hacia ${stopPlace(l.stops[p.to]!.id)} en ${mmss(p.eta)}</span>`
      : `<strong>A bordo de ${l.ship}</strong><span>Rumbo a ${stopPlace(l.stops[p.to]!.id)} · llegada en ${mmss(p.eta)}</span>`;
  } else if (!me.state.dead && !me.state.boat) {
    const rows: string[] = [];
    SHIP_LINES.forEach((l, li) => l.stops.forEach((st, k) => {
      if (Math.hypot(x - st.x, z - st.z) > 26) return;
      const p = sp[li]!;
      if (p.docked === k) rows.push(`<span><b>${l.ship}</b> → ${stopPlace(l.stops[(k + 1) % l.stops.length]!.id)} · zarpa en ${mmss(p.eta)}</span>`);
      else rows.push(`<span><b>${l.ship}</b> · llega en ${mmss(shipArrives(li, k, ms))}</span>`);
    }));
    if (rows.length) html = `<strong>Barcos de línea</strong>${rows.join("")}`;
  }
  if (html !== shipEl.innerHTML) shipEl.innerHTML = html;
  shipEl.hidden = !html;
}
await step("Abriendo las minas y los portales…", 0.4, 0.45);
const swimFx = createSwimFx(scene, water); lobby.onSplash(swimFx);
const portals = createPortals(scene); // portales de viaje y el orrery de la Sala de los Portales
createCastleRooms(scene); // Sala de los Portales y Biblioteca Real (alas del patio del castillo)
const grass = createGrass(scene); // matas de hierba alrededor de la cámara
const life = buildLife(scene);
// Cielo con sol, luna, estrellas y nubes, y ciclo de día y noche (la misma hora para todos).
const deepforge = buildDeepforge(scene); // Forjahonda: montaña, túnel y ciudad bajo tierra
const sky = createSky(scene, lobby.lights);
const nightLights = createNightLights(scene); // charcos de luz de farolas, halos y linterna del jugador
const fireflies = createFireflies(scene);
await step("Despertando a los vecinos…", 0.45, 0.5);
const clockEl = $("mm-time");
let clockShown = "";
/** "14:20 · Tarde": hora del juego redondeada a 10 minutos. */
function clockText(h: number) {
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 6) * 10;
  const part = h < 5 || h >= 21 ? "Noche" : h < 7 ? "Amanecer" : h < 12 ? "Mañana" : h < 18 ? "Tarde" : h < 21 ? "Atardecer" : "Noche";
  const s = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} · ${part}`;
  return s;
}

// ---- Entidades ----
interface View {
  deck?: number; // altura de la cubierta del barco de línea en que va (0 en tierra), suavizada
  onShip?: number; // barco de línea en que se le dibuja (-1 ninguno)
  group: THREE.Group; // posición en el mundo
  rot: THREE.Group; // orientación (yaw) y altura de salto
  body: THREE.Mesh; // volumen para picking
  bar: THREE.Mesh;
  lag: THREE.Mesh; lagW: number; lagHold: number; // tramo de vida perdido que se vacía con retraso
  stars?: THREE.Group; // aturdido
  bars: THREE.Group;
  wolf?: MobModel; // criatura enemiga (lobo, jabalí, araña, bandido, esqueleto o trol)
  player?: Character;
  label?: THREE.Sprite; labelText?: string;
  bubble?: ReturnType<typeof createBubble>; // último mensaje de chat sobre la cabeza
  turnRate?: number; prevHeading?: number; // velocidad de giro (rad/s): la montura se inclina en las curvas
  aura?: THREE.Mesh; // anillo a los pies mientras dura un efecto
  tx: number; tz: number; state: EntityState;
  heading: number; // rad, 0 = +Z
  deadFor: number; // seg desde que murió
  jumpT: number; // seg desde que saltó; <0 si está en el suelo
  alt: number; // altura mostrada (vuelo en escoba)
  lean: number; // inclinación al volar
  barsY: number;
  dragon?: Dragon; // jefe dragón
  phase?: number; // jefe: 0 entero · 1 por debajo del 50 % de vida · 2 muerto (ruge al pasar a la siguiente)
  saddle?: DragonSaddle; // silla y arreos de la montura de dragón
  dAlt?: number; // montura de dragón: altura a la que volabas (el dragón remonta desde ahí al desmontar)
  dRoar?: boolean; // ya ha rugido en este montaje
  steed?: Broom | Steed | Dragon; steedId?: string; // montura actual (se rehace si cambia la clase)
  mount?: number; // 0 a pie · 1 montado (transición animada)
  sw?: number; // 0 en tierra, 1 nadando (suave): baja etiquetas y barras con el cuerpo hundido
  seatY?: number; // cuánto se eleva el jinete sobre una montura de tierra
  boat?: BoatModel; boatId?: BoatId; wakeT?: number; // barca en la que navega (y última onda de su estela)
  bank?: number; // alabeo al girar volando
  samples: Sample[]; // posiciones recibidas (hora del servidor) para interpolar a los demás
  iry: number; // orientación interpolada
  ex: number; ez: number; // desvío visual que se disipa (al llegar un snapshot tras extrapolar)
  hole?: number; // hondura del agujero del suelo que pisa (world/envFx.ts)
  sink?: number; // hundida bajo tierra (las raíces de Yggdrasil la arrastran: world/epic.ts)
}
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// ---- Interpolación de los demás ----
// Cada vista guarda las posiciones recibidas con su hora del servidor (tick·TICK_MS) y se dibuja INTERP_MS en el pasado,
// entre las dos muestras que rodean ese instante: así no acelera ni se para cuando los snapshots llegan a trompicones
// (normal por TCP y el túnel). Si se acaba el búfer, extrapola como mucho EXTRAP_MS y luego se queda quieta.
interface Sample { t: number; x: number; z: number; ry: number }
const INTERP_MS = 100, EXTRAP_MS = 100, TELEPORT = 8; // a más de TELEPORT m entre muestras: salta sin interpolar
// Desfase reloj local − reloj del servidor: la llegada más rápida vista (la de menos retraso), con una deriva lenta
// hacia arriba para no quedarse anclado a un valor viejo si la red empeora o los relojes se separan.
let clockOff: number | undefined, clockAt = 0;
function syncClock(tick: number, arrive: number) {
  const s = arrive - tick * TICK_MS;
  if (clockOff === undefined || Math.abs(s - clockOff) > 2000) clockOff = s; // la primera vez o el servidor se reinició
  else { clockOff += Math.max(0, arrive - clockAt) * 0.004; if (s < clockOff) clockOff = s; } // deriva: 4 ms por segundo
  clockAt = arrive;
}
/** Instante (hora del servidor, ms) que se dibuja ahora para los demás. */
const renderTime = (now: number) => now - (clockOff ?? now) - INTERP_MS;
/** Hora del servidor ahora (ms): la de los barcos de línea con la que se predice a quien va a bordo (clockOff ya
 * lleva dentro el retardo de ida mínimo, que se descuenta con medio rtt). */
const shipClock = (now: number) => now - (clockOff ?? now) + rtt / 2;
const ip = { x: 0, z: 0, ry: 0 };
/** Deja en `ip` la posición y orientación de las muestras en el instante rt (y descarta las ya pasadas). */
function sampleAt(s: Sample[], rt: number) {
  while (s.length > 2 && s[1]!.t <= rt) s.shift();
  const a = s[0]!, b = s[1];
  if (!b || rt <= a.t) { ip.x = a.x; ip.z = a.z; ip.ry = a.ry; return; }
  const jump = Math.hypot(b.x - a.x, b.z - a.z) > TELEPORT || b.t <= a.t;
  if (rt <= b.t) {
    if (jump) { ip.x = a.x; ip.z = a.z; ip.ry = a.ry; return; }
    const k = (rt - a.t) / (b.t - a.t);
    ip.x = a.x + (b.x - a.x) * k; ip.z = a.z + (b.z - a.z) * k; ip.ry = a.ry + angDiff(a.ry, b.ry) * k;
    return;
  }
  // sin muestra nueva todavía: sigue con la última velocidad un momento
  const e = jump ? 0 : Math.min(rt - b.t, EXTRAP_MS) / (b.t - a.t);
  ip.x = b.x + (b.x - a.x) * e; ip.z = b.z + (b.z - a.z) * e; ip.ry = b.ry;
}
/** Segundos que se ve un cadáver: las criaturas que se desuellan siguen ahí hasta poco antes de reaparecer (mientras
 * no estén desolladas), para que se pueda desollar lo que se ve; el resto, 3 s. */
function corpseSecs(st: EntityState) {
  if (st.kind !== "mob") return 3;
  const md = mobOf(st.mob);
  return md.skin && !st.skinned ? Math.max(3, md.respawnSec - 1) : 3;
}
const views = new Map<number, View>();
let myId = -1;
const barBg = new THREE.PlaneGeometry(1.3, 0.22), barFg = new THREE.PlaneGeometry(1.2, 0.13);
barFg.translate(0.6, 0, 0); // ancla a la izquierda para escalar en x
const barMat = (color: number) => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true });
const FOE = 0xd8434f, FRIEND = 0x5fae55;
const BOSS_SCALE = 0.75, BOSS_HOVER = 2.2, BOSS_BARS_Y = 7.6; // el jefe dragón: tamaño, altura a la que vuela y su barra
const DRAGON_MOUNT_SCALE = 0.55; // envergadura ~8 m: el jinete va sentado entre los hombros
/** Se le puede atacar: criaturas, el jefe y, si los dos llevamos el modo PvP, otro jugador. */
const isFoe = (s: EntityState) => s.kind === "mob" || s.kind === "boss" || isPvpFoe(s);
const isPvpFoe = (s: EntityState) => s.kind === "player" && !!s.pvp && s.id !== myId && !!views.get(myId)?.state.pvp;

function nameSprite(text: string, color: string) {
  const c = document.createElement("canvas"); c.width = 320; c.height = 56;
  const g = c.getContext("2d")!; g.font = "bold 28px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.lineWidth = 6; g.strokeStyle = "rgba(0,0,0,0.9)"; g.strokeText(text, 160, 30); g.fillStyle = color; g.fillText(text, 160, 30);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(2.9, 0.5, 1); sp.renderOrder = 12;
  return sp;
}
/** Sonido y polvo del dragón: cada aletazo (grave y, cerca del suelo, un anillo de polvo), rugido y aliento. */
function wireDragon(d: Dragon, src: () => DragonSrc) {
  const at = () => { const m = d.group.matrixWorld.elements; return [m[12]!, m[13]!, m[14]!] as const; };
  d.onWingbeat = k => {
    const [x, y, z] = at(); dragonSound.play("wing", src(), x, y, z, k);
    if (y < 4.5 && k > 0.15 && src() !== "other") fx.ring(x, z, (3.2 + 3 * k) * (d.scale / 0.75), 0xbfae8c, 0.6, 0.12); // polvo que levanta el aleteo
  };
  d.onRoar = () => { const [x, y, z] = at(); dragonSound.play("roar", src(), x, y + d.seat, z); };
  d.onBreath = () => { const [x, y, z] = at(); dragonSound.play("breath", src(), x, y + d.seat, z); };
}
function upsert(e: EntityState, tick: number, arrive: number) {
  let v = views.get(e.id);
  const st = tick * TICK_MS;
  if (v) {
    if (e.id === myId) reconcile(e, arrive, st);
    else {
      // nueva muestra; si se estaba extrapolando, el salto que provoca se reparte (ex, ez) en vez de verse de golpe
      const s = v.samples, rt = renderTime(arrive);
      sampleAt(s, rt); const bx = ip.x, bz = ip.z;
      const last = s[s.length - 1]!;
      if (st > last.t) s.push({ t: st, x: e.x, z: e.z, ry: e.ry }); else if (st === last.t) { last.x = e.x; last.z = e.z; last.ry = e.ry; }
      while (s.length > 40) s.shift();
      sampleAt(s, rt);
      const ex = v.ex + bx - ip.x, ez = v.ez + bz - ip.z;
      if (Math.hypot(ex, ez) < 2) { v.ex = ex; v.ez = ez; } else { v.ex = 0; v.ez = 0; }
    }
  } else {
    const group = new THREE.Group();
    const rot = new THREE.Group();
    let body: THREE.Mesh, wolf: MobModel | undefined, player: Character | undefined;
    let dragon: Dragon | undefined;
    if (e.kind === "mob") {
      wolf = createMobModel(e.mob); body = wolf.hitbox; rot.add(wolf.group);
    } else if (e.kind === "boss") {
      dragon = new Dragon(BOSS_SCALE, { shadow: true }); body = dragon.hitbox; rot.add(dragon.group); wireDragon(dragon, () => "boss");
    } else {
      player = new Character(playerLook(e.look, e.weapon), { shadow: true }); body = player.hitbox; rot.add(player.group);
    }
    body.userData.id = e.id;
    const bg = new THREE.Mesh(barBg, barMat(0x111a29));
    const lag = new THREE.Mesh(barFg, barMat(0xf5d76a));
    const bar = new THREE.Mesh(barFg, barMat(e.kind === "mob" ? FOE : FRIEND));
    const bars = new THREE.Group(); bars.position.set(0, e.kind === "mob" ? wolf!.height : e.kind === "boss" ? BOSS_BARS_Y : 2.55, 0);
    if (e.kind === "boss") bars.scale.set(3, 1.6, 1);
    for (const m of [lag, bar]) m.position.x = -0.6;
    lag.position.z = 0.001; bar.position.z = 0.002;
    bg.renderOrder = 10; lag.renderOrder = 11; bar.renderOrder = 12;
    bars.add(bg, lag, bar);
    group.add(rot, bars);
    if (player) group.add(player.blob); // la sombra de contacto se queda en el suelo aunque el personaje salte o vuele
    group.position.set(e.x, 0, e.z);
    rot.rotation.order = "YXZ"; // primero el rumbo, luego la inclinación
    rot.rotation.y = e.ry;
    scene.add(group);
    v = { group, rot, body, bar, lag, lagW: e.hp / e.maxHp, lagHold: 0, bars, wolf, player, dragon, tx: e.x, tz: e.z, state: e, heading: e.ry, deadFor: 0, jumpT: -1, alt: e.y ?? 0, lean: 0, barsY: bars.position.y,
      samples: [{ t: st, x: e.x, z: e.z, ry: e.ry }], iry: e.ry, ex: 0, ez: 0 };
    views.set(e.id, v);
    if (e.id === myId) { pred.x = e.x; pred.z = e.z; pred.y = e.y ?? 0; pred.ready = true; flying = !!e.fly; hist.length = 0; corr.x = corr.z = 0; }
  }
  if (e.stun && !v.state.stun) floatText(e.id, "Aturdido", "note stun");
  // cambio de clase o forma: la nueva llega en el snapshot. Tu Ñ (formSentAt) se anuncia por todo lo alto;
  // el de otro (gremio, bendición), con un destello suave (la bendición en sí ya tiene su propio efecto).
  const wasLook = v.state.look;
  v.state = e; v.tx = e.x; v.tz = e.z;
  if (e.look && wasLook && (e.look[0] !== wasLook[0] || e.look[1] !== wasLook[1]) && arrive - (lastBlessAt.get(e.id) ?? -1e9) > 4000) onLookChange(e.id, e.look);
  if (!e.dead) { v.deadFor = 0; v.group.visible = true; }
  v.wolf?.setDead(e.dead);
  if (v.player) {
    v.player.setDead(e.dead);
    v.player.setLook(playerLook(e.look, e.weapon));
    const text = (e.pvp ? "⚔ " : "") + "Nv" + e.level + " " + e.name; // ⚔ y nombre rojizo: lleva el modo PvP
    if (v.labelText !== text) {
      v.label?.removeFromParent();
      v.label = nameSprite(text, e.pvp ? (e.id === myId ? "#ffb08f" : "#ff7a66") : e.id === myId ? "#9fd0ff" : "#ffffff"); v.label.position.y = 2.9; v.labelText = text;
      v.group.add(v.label);
    }
  }
  if (v.dragon) {
    // el jefe ruge al aparecer, al bajar del 50 % de vida y al morir
    const ph = e.dead ? 2 : e.hp / e.maxHp < 0.5 ? 1 : 0;
    if (v.phase === undefined) { v.phase = ph; if (ph === 0) setTimeout(() => v!.dragon?.roar(), 400); } else if (ph > v.phase) { v.phase = ph; v.dragon.roar(); }
    const text = "Nv" + e.level + " " + e.name;
    if (v.labelText !== text) {
      v.label?.removeFromParent();
      v.label = nameSprite(text, "#ff9c6b"); v.label.scale.set(5.8, 1, 1); v.label.position.y = BOSS_BARS_Y + 0.9; v.labelText = text;
      v.group.add(v.label);
    }
  }
  v.bar.scale.x = Math.max(0.001, e.hp / e.maxHp);
}

// ---- HUD ----
function say(text: string, color = "#efe6d0") {
  const d = document.createElement("div"); d.textContent = text; d.style.color = color; log.appendChild(d);
  while (log.childElementCount > 8) log.firstElementChild!.remove();
}
// Números y avisos flotantes: siguen a la entidad mientras suben y se desvanecen.
// Clases: out (daño que haces), in (daño que recibes), other (daño entre terceros), note (avisos); sk = golpe de habilidad.
interface Float { el: HTMLElement; id: number; x: number; z: number; y: number; t: number; life: number; ox: number; oy: number; dx: number; lane: number; s: number; bounce: number; bt: number; key?: string; n?: number; fmt?: (n: number) => string; tag?: string }
const floats: Float[] = [];
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
/**
 * Número o aviso flotante sobre la entidad `id`. Opciones: `scale` (tamaño según el daño relativo), `bounce` (rebote de
 * crítico), `tag` (rótulo pequeño delante, p. ej. CRÍTICO) y `key`+`n`+`fmt` para agrupar: si sobre el mismo objetivo hay
 * un número con la misma clave de hace menos de 0,35 s, se suma a ese en vez de crear otro.
 */
function floatText(id: number, text: string, cls: string, o: { scale?: number; bounce?: boolean; tag?: string; key?: string; n?: number; fmt?: (n: number) => string } = {}) {
  const v = views.get(id); if (!v) return;
  const paint = (el: HTMLElement, txt: string, tag?: string) => { el.textContent = ""; if (tag) { const sm = document.createElement("small"); sm.textContent = tag; el.append(sm); } el.append(txt); };
  if (o.key && o.n !== undefined) {
    const f = floats.find(f => f.id === id && f.key === o.key && f.t < 0.35);
    if (f) { f.n! += o.n; paint(f.el, f.fmt!(f.n!), f.tag); f.t = Math.min(f.t, 0.08); f.s = Math.min(1.6, Math.max(f.s, o.scale ?? 1) + 0.06); f.bt = 0; f.bounce = Math.max(f.bounce, 0.18); return; }
  }
  // carril libre: los números recientes del mismo objetivo se reparten a los lados y un poco más arriba
  const busy = new Set<number>(); for (const f of floats) if (f.id === id && f.t < 0.6) busy.add(f.lane);
  let lane = 0; while (busy.has(lane)) lane++;
  const side = lane === 0 ? 0 : (lane % 2 ? 1 : -1) * Math.ceil(lane / 2);
  const el = document.createElement("div"); el.className = "dmg " + cls; paint(el, o.n !== undefined && o.fmt ? o.fmt(o.n) : text, o.tag);
  document.body.appendChild(el);
  floats.push({ el, id, x: v.group.position.x, z: v.group.position.z, y: (v.wolf ? v.wolf.height - 0.2 : v.dragon ? BOSS_BARS_Y - 0.6 : 2.4) + v.alt, t: 0, life: o.bounce ? 1.35 : 1.1,
    ox: side * 54 + (Math.random() - 0.5) * 10, oy: -Math.ceil(lane / 2) * 20, dx: (Math.random() - 0.5) * 30 + side * 12, lane, s: o.scale ?? 1, bounce: o.bounce ? 0.6 : 0.3, bt: 0, key: o.key, n: o.n, fmt: o.fmt, tag: o.tag });
  while (floats.length > 40) floats.shift()!.el.remove();
}
const fv3 = new THREE.Vector3(), dragonLook = new THREE.Vector3();
function updateFloats(dt: number) {
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i]!; f.t += dt; f.bt += dt;
    const v = views.get(f.id); if (v) { f.x = v.group.position.x; f.z = v.group.position.z; }
    fv3.set(f.x, f.y, f.z).project(camera);
    if (f.t > f.life || fv3.z > 1) { f.el.remove(); floats.splice(i, 1); continue; }
    const k = f.t / f.life, rise = (1 - (1 - k) * (1 - k)) * (still ? 20 : 60);
    // golpe de entrada: crece de golpe y rebota amortiguado (más en los críticos)
    const pop = still ? f.s : f.s * (1 + f.bounce * Math.exp(-f.bt * 10) * Math.cos(f.bt * 22));
    f.el.style.transform = `translate(calc(-50% + ${f.ox + f.dx * k}px), ${f.oy - rise}px) scale(${pop.toFixed(3)})`;
    f.el.style.left = ((fv3.x + 1) / 2) * innerWidth + "px"; f.el.style.top = ((1 - fv3.y) / 2) * innerHeight + "px";
    f.el.style.opacity = String(k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35);
  }
}

// Al recibir daño: borde rojo que late y una sacudida corta de la cámara.
const hurtEl = document.createElement("div"); hurtEl.id = "hurt"; document.body.appendChild(hurtEl);
let hurtLevel = 0, shake = 0;

// ---- Sensación de golpe: sonido, partículas, retroceso visual, parón de impacto y de dónde vino el golpe ----
const combatSound = createCombatSound(camera);
const hitDir = createHitDir();
const IMPACT: Record<string, ImpactKind> = { wolf: "beast", boar: "beast", spider: "ichor", bandit: "beast", skeleton: "bone", troll: "stone", skeleton_minion: "bone", skeleton_rogue: "bone", skeleton_mage: "bone" };
const DIE_SFX: Record<string, CombatSfx> = { wolf: "dieBeast", boar: "dieBeast", spider: "dieSpider", bandit: "dieHuman", skeleton: "dieBone", troll: "dieHeavy", skeleton_minion: "dieBone", skeleton_rogue: "dieBone", skeleton_mage: "dieBone" };
/** Sonido del arma de quien golpea. */
function weaponSfx(a: View | undefined): CombatSfx {
  if (!a) return "slash";
  if (a.dragon) return "blunt";
  if (a.state.kind === "mob") return a.state.mob === "troll" || a.state.mob === "boar" ? "blunt" : "slash";
  const c = a.state.look?.[0]; return c === "mage" ? "magic" : c === "barbarian" ? "blunt" : "slash";
}
const chestY = (v: View) => (v.wolf ? v.wolf.height * 0.45 : v.dragon ? 3.2 : 1.25) + v.alt;
const animOf = (v: View | undefined) => v?.wolf ?? v?.player ?? v?.dragon;
/** Vuelo del escupitajo de araña (s) según la distancia. */
const spitTime = (d: number) => Math.min(0.5, 0.15 + d * 0.04);
/** Todo lo que se ve y se oye al encajar un golpe (solo presentación: no toca posiciones de red ni el juego). */
function hitFeel(ev: { from: number; to: number; dmg: number; sk?: true; crit?: true; combo?: true; el?: ElementId }, a: View | undefined, b: View) {
  const own = ev.from === myId || ev.to === myId, rel = Math.min(1, ev.dmg / Math.max(1, b.state.maxHp));
  const ax = a ? a.group.position.x : b.group.position.x - Math.sin(b.rot.rotation.y), az = a ? a.group.position.z : b.group.position.z - Math.cos(b.rot.rotation.y);
  const dx = b.group.position.x - ax, dz = b.group.position.z - az, dist = Math.hypot(dx, dz);
  const ranged = !!a?.state.look && !!classOf(a.state.look[0])?.range && dist > 3.5;
  const spit = (a?.state.mob === "spider" || a?.state.mob === "skeleton_mage") && !ev.sk && dist > 2.5; // el impacto espera a que llegue el escupitajo (o la llama fatua)
  const magic = ev.el ? ELEMENTS[ev.el].color : a?.state.look?.[0] === "mage" ? lookColor(a.state.look) : undefined; // color del elemento de la habilidad
  // de dónde vino: arco en el borde de la pantalla (atacante respecto a la cámara, en sentido horario desde delante)
  if (ev.to === myId && a) {
    const fx_ = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), vx = -dx, vz = -dz;
    hitDir.show(Math.atan2(vx * -fz + vz * fx_, vx * fx_ + vz * fz), 0.35 + rel * 4);
  }
  const run = () => {
    if (views.get(b.state.id) !== b) return;
    const bx = b.group.position.x, bz = b.group.position.z, y = chestY(b), L = dist || 1;
    const rad = b.wolf ? b.wolf.ring * 0.35 : b.dragon ? 2.2 : 0.35; // el destello va en la cara que mira al atacante
    const kind: ImpactKind = b.dragon ? "scale" : b.state.kind === "mob" ? IMPACT[b.state.mob ?? "wolf"] ?? "beast" : "armor";
    fx.impact(bx - (dx / L) * rad, y, bz - (dz / L) * rad, kind, (ev.crit ? 0.65 : ev.combo ? 0.6 : ev.sk ? 0.45 : 0.25) + rel * 2, dx, dz, spit ? 0x8fbf3a : magic);
    if (ev.crit || ev.combo || rel > 0.2) fx.dust(bx, bz, b.wolf ? b.wolf.ring : b.dragon ? 3 : 0.8);
    if (ev.combo) fx.ring(bx, bz, 1.4, 0xffd27a, 0.3, 0.9); // destello del combo a la altura del cuerpo
    if (!b.dragon) fx.knock(b.rot, dx, dz, Math.min(0.5, (0.08 + rel * 1.1) * (ev.crit ? 1.7 : ev.combo ? 1.8 : ev.sk ? 1.3 : 1)));
    combatSound.play(ev.crit ? "crit" : ev.combo ? "combo" : weaponSfx(a), bx, y, bz, own);
    if (ev.crit && magic !== undefined) combatSound.play("magic", bx, y, bz, own, 0.8);
    if (ev.to === myId) combatSound.play("hurt", bx, y, bz, true, 1 - rel * 0.5);
    // parón de impacto: solo tus críticos o habilidades y los golpes fuertes que recibes
    const mine = ev.from === myId && (ev.crit || ev.sk || ev.combo), heavy = ev.to === myId && (ev.crit || rel >= 0.12);
    if ((mine || heavy) && !still) {
      const sec = 0.04 + Math.min(0.03, rel * 0.12 + (ev.crit ? 0.012 : 0) + (ev.combo ? 0.018 : 0));
      fx.freeze(animOf(b), sec); if (!ranged) fx.freeze(animOf(a), sec);
    }
    if (ev.to === myId) {
      hurtLevel = Math.min(1, hurtLevel + 0.3 + rel * 3); shake = Math.min(1, shake + 0.18 + rel * 3.5);
    } else if (ev.from === myId) {
      if (ev.crit || ev.combo) shake = Math.max(shake, Math.min(0.7, (ev.combo ? 0.34 : 0.3) + rel * 2)); else if (ev.sk) shake = Math.max(shake, Math.min(0.5, 0.2 + rel * 1.5));
    }
  };
  if (ranged) setTimeout(run, Math.min(0.35, 0.08 + dist * 0.018) * 1000); // a distancia: cuando llega el proyectil
  else if (spit) setTimeout(run, spitTime(dist) * 1000);
  else run();
}

// Indicador de interacción con objetos del mundo (rezar, hablar...)
const interactEl = document.createElement("div"); interactEl.id = "interact"; document.body.appendChild(interactEl);

// ---- Red y entrada al mundo ----
let joined = false;
const formPicker = createFormPicker(form => { formSentAt = performance.now(); send({ t: "adminForm", form }); });
let formSentAt = 0; // cuándo pulsaste Ñ (para reconocer tu cambio de forma al verlo en el snapshot)
let savedName = ""; // personaje con el que se juega (para cambiar de clase en el gremio)
// sesión recordada: token que da el servidor al iniciar sesión con "Recordarme"
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* */ } } };
let account: { user: string; chars: CharSummary[]; admin: boolean } | null = null, kickedText = "";
let invState: InvState | null = null, questAnnounced = false;
// ---- Misiones: contexto y misión seguida (la que marca la flecha y el minimapa) ----
let tracked: string | null = (() => { try { return localStorage.getItem("trackedQuest"); } catch { return null; } })();
function setTracked(id: string | null) { tracked = id; try { if (id) localStorage.setItem("trackedQuest", id); else localStorage.removeItem("trackedQuest"); } catch { /* sin almacenamiento */ } }
function questCtx(): TalkContext | null {
  if (!invState) return null;
  const me = views.get(myId);
  return {
    player: { level: invState.level, job: invState.job, completed: invState.completedQuests, x: me?.group.position.x ?? 0, z: me?.group.position.z ?? 0 },
    main: invState.quest ? { id: invState.quest, n: invState.questCount } : undefined,
    sides: invState.sides ?? [],
  };
}
const activeIds = (s: InvState | null) => s ? [...(s.quest ? [s.quest] : []), ...(s.sides ?? []).map(x => x.id)] : [];
const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
const send = (m: ClientMsg) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
// Latencia: ping cada 2 s (el servidor responde al momento, fuera del tick); media suavizada del ida y vuelta.
let rtt = 0, rttN = 0, pingN = 0, online = 0;
const pings = new Map<number, number>();
function ping() {
  if (!joined || ws.readyState !== 1) return;
  pings.set(++pingN, performance.now()); send({ t: "ping", n: pingN, rtt: rttN ? Math.round(rtt) : undefined }); // el servidor da ese margen a la picada y al ritmo
  for (const n of pings.keys()) if (n < pingN - 5) pings.delete(n); // pongs perdidos
}
setInterval(ping, 2000);
function onPong(n: number) {
  const at = pings.get(n); if (at === undefined) return;
  pings.delete(n);
  const ms = performance.now() - at;
  rtt = rttN++ === 0 ? ms : rtt + (ms - rtt) * 0.25;
  showOnline(online);
}
/** "N jugadores en línea · 62 ms" (online: en todo el mundo, lo da el servidor). */
function showOnline(n: number) {
  online = n;
  info.textContent = (n === 1 ? "1 jugador en línea" : n + " jugadores en línea") + (rttN ? ` · ${Math.round(rtt)} ms` : "");
}
const login = createLogin(CITY_NAME, {
  login: (user, pass, remember) => send({ t: "login", user, pass, remember }),
  register: (user, email, note) => send({ t: "register", user, email: email || undefined, note: note || undefined }),
  changePass: pass => send({ t: "changePass", pass }),
  admin: () => adminPanel.show(),
  play: name => send({ t: "join", name }),
  logout: () => { send({ t: "logout", token: store.get("session") ?? undefined }); store.set("session", null); account = null; location.reload(); }, // conexión nueva y limpia
});
const showChars = (error?: string) => { if (account) login.showChars(account.user, account.chars, error, account.admin); else login.showAuth(error); };
const adminPanel = createAdminPanel(o => send({ t: "admin", ...o }), () => showChars());
const worldBanner = createWorldBanner();
// Personaje nuevo: el servidor acepta el nombre y pide clase y aspecto antes de dejarlo entrar.
const creator = createCreator(CITY_NAME, ([cls, style, tone], changeClass) => {
  if (changeClass) send({ t: "changeClass", cls, style, tone });
  else send({ t: "create", cls, style, tone });
}, () => { creator.hide(); login.setReady(true); showChars(); });
info.textContent = "Conectando…";
login.showAuth();
ws.onopen = () => {
  login.setReady(true);
  const token = store.get("session");
  if (token) { login.busy("Entrando…"); send({ t: "resume", token }); }
};
ws.onclose = ev => {
  info.textContent = "Sin conexión con el servidor";
  joined = false; creator.hide(); adminPanel.hide(); login.setReady(false); login.offline();
  if (ev.code === 1012 && !kickedText) { // el servidor se está actualizando: se recarga solo cuando vuelva (la sesión recordada vuelve a entrar)
    login.showAuth("El servidor se está actualizando. Volverás a entrar en unos segundos…");
    const retry = () => fetch("/salud", { cache: "no-store" }).then(r => (r.ok ? location.reload() : setTimeout(retry, 2000)), () => setTimeout(retry, 2000));
    setTimeout(retry, 2500); return;
  }
  login.showAuth(kickedText || "Se perdió la conexión con el servidor. Recarga la página.");
};
ws.onmessage = ev => {
  const msg = JSON.parse(ev.data) as ServerMsg;
  if (msg.t === "welcome") { myId = msg.id; return; }
  if (msg.t === "joined") {
    joined = true; savedName = msg.name; ping();
    creator.hide(); login.hide();
    return;
  }
  if (msg.t === "needLook") { login.hide(); creator.show(msg.name); return; }
  if (msg.t === "auth") {
    if (msg.token) store.set("session", msg.token);
    account = { user: msg.user, chars: msg.chars, admin: !!msg.admin };
    if (msg.mustChange) { login.showChange(msg.user); return; } // contraseña temporal: primero, la suya
    showChars();
    if (msg.admin) { login.hide(); adminPanel.show(); } // los administradores entran directos al panel
    return;
  }
  if (msg.t === "registered") { login.showRequested(msg.text); return; }
  if (msg.t === "adminState") { adminPanel.setState(msg); return; }
  if (msg.t === "adminResult") { adminPanel.setResult(msg); return; }
  if (msg.t === "world") { worldBanner.setEvents(msg.events); return; }
  if (msg.t === "kicked") { kickedText = msg.text; store.set("session", null); ws.close(); return; }
  if (msg.t === "authError") {
    if (msg.reason === "expired") store.set("session", null);
    if (msg.reason === "weak" && account) { login.showChange(account.user, msg.text); return; } // al cambiar la contraseña
    login.showAuth(msg.text);
    return;
  }
  if (msg.t === "joinError") {
    creator.hide(); login.setReady(true);
    const text = { taken: "Ese nombre ya está en uso. Elige otro.", invalid: "Ese nombre no es válido. Usa de 2 a 16 letras o números.", auth: "Tienes que iniciar sesión.",
      notYours: "Ese personaje pertenece a otra cuenta. Elige otro nombre.", limit: "Ya tienes el máximo de personajes." }[msg.reason];
    showChars(text);
    return;
  }
  if (msg.t === "inv") {
    const prev = invState; invState = msg; renderPanel(); shop.setInv(msg);
    if (creator.open) { creator.hide(); }
    // misiones: anunciar la principal al entrar; carteles de completada y de nueva (las cadenas empiezan solas)
    if (joined && !questAnnounced && msg.quest) {
      questAnnounced = true;
      const q = questOf(msg.quest);
      if (q) { questUi.toast("new", "Misión principal", q.title, q.description); say("Misión principal: " + q.title + ". " + q.description, "#f0cf6a"); }
    }
    if (prev) {
      const before = activeIds(prev), now = activeIds(msg);
      const done = before.filter(id => !now.includes(id) && msg.completedQuests.includes(id) && id !== "guild");
      const added = now.filter(id => !before.includes(id));
      if (done.length) {
        const npcId = questUi.npc;
        for (const id of done) {
          const q = QUESTS[id]; if (!q) continue;
          const who = npcId ?? (q.type === "talk" ? q.target : q.turnIn ?? q.giver);
          npcs.npcOf(who)?.say(q.thanks ?? "¡Gracias! Que te vaya bien.", q.thanks ? 6 : 3);
          const extra = [q.reward.xp ? `+${q.reward.xp} XP` : "", q.reward.coins ? `+${q.reward.coins} besantes` : ""].filter(Boolean).join(" · ");
          questUi.toast("done", q.kind === "main" ? "Historia: completada" : "Misión completada", q.title, extra);
          say(`Misión completada: ${q.title}. ${extra}`, "#a9d99a");
          if (tracked === id) setTracked(q.next && now.includes(q.next) ? q.next : null); // la flecha pasa a la siguiente de la cadena
        }
        if (questUi.open) questUi.close();
      }
      for (const id of added) {
        const q = QUESTS[id]; if (!q) continue;
        setTimeout(() => { questUi.toast("new", q.kind === "main" ? "Nueva misión principal" : "Nueva misión", q.title, q.description); }, done.length ? 2600 : 0);
        say(`${q.kind === "main" ? "Misión principal" : "Nueva misión"}: ${q.title}. ${q.description}`, "#f0cf6a");
        if (q.kind === "side" && !done.length) setTracked(id); // aceptada a mano: se sigue
      }
      if (tracked?.startsWith("offer:") && added.includes(tracked.slice(6))) setTracked(tracked.slice(6));
      const ctx = questCtx(); if (ctx && !done.length) questUi.refresh(ctx);
      if (questUi.journalOpen && ctx) { questUi.closeJournal(); questUi.toggleJournal(ctx, tracked ?? undefined); }
    }
    if (prev && prev.job !== msg.job && msg.job) {
      const j = jobOf(msg.job)!; questUi.close();
      if (prev.quest === "guild" && msg.quest !== "guild") {
        const q = QUESTS["guild"]!;
        questUi.toast("done", "Misión completada", q.title, `Ahora eres ${j.name.toLowerCase()}. +${q.reward.xp} XP`);
        say(`Misión completada: ${q.title}. +${q.reward.xp} XP`, "#a9d99a");
      } else {
        questUi.toast("done", "Oficio cambiado", `Ahora eres ${j.name.toLowerCase()}`, "Puedes volver a cambiarlo cuando quieras");
      }
      say(`El gremio te ha apuntado como ${j.name.toLowerCase()}.`, "#efe6d0");
    }
    return;
  }
  // casa de subastas
  if (msg.t === "mkState") { market.setState(msg); return; }
  if (msg.t === "mkBook") { market.setBook(msg.book); return; }
  if (msg.t === "mkBoard") { marketWorld.setBoard(msg.rows); return; }
  if (msg.t === "mkResult") { market.setResult(msg); return; }
  if (msg.t === "pong") { onPong(msg.n); return; }
  if (msg.t === "shopResult") { shop.setResult(msg); if (!shop.open) say(msg.text, msg.ok ? "#a9d99a" : "#f2a08f"); return; }
  if (msg.t !== "snapshot") return;
  const arrive = performance.now();
  syncClock(msg.tick, arrive);
  const alive = new Set<number>();
  for (const w of msg.entities) {
    const e = mergeEntity(views.get(w.id)?.state, w); // llega sin los campos fijos si ya la teníamos
    if (!e) continue;
    upsert(e, msg.tick, arrive); alive.add(e.id);
  }
  for (const [id, v] of views) if (!alive.has(id)) { scene.remove(v.group); v.bubble?.dispose(); gatherFx.forget(id); if (v.steed instanceof Steed || v.steed instanceof Dragon) v.steed.dispose(); v.saddle?.dispose(); v.dragon?.dispose(); swimFx.forget(id); views.delete(id); }
  gatherNodes.setDown(msg.down); gatherNodes.setRich(msg.rich);
  for (const ev of msg.events) if (ev.e === "fell") envFx.fell(ev.trees, ev.x, ev.z, ev.how); // árboles que caen (antes de sincronizar: así se ven caer)
  envFx.setFelled(msg.felled);
  combatEvents(msg.events); // esquivas, ataques anunciados y cambio de objetivo (ver «Combate» más abajo); el resto, aquí
  for (const ev of msg.events) {
    if (ev.e === "hit") {
      const a = views.get(ev.from), b = views.get(ev.to);
      if (a && b && !ev.sk) {
        a.wolf?.attack(); a.player?.attack(); // las habilidades ya tienen su animación
        const ac = a.state.look && classOf(a.state.look[0]);
        if (ac?.range) { // ataque a distancia
          const from = new THREE.Vector3(a.tx, 1.4 + a.alt, a.tz), to = new THREE.Vector3(b.tx, b.wolf ? 0.9 : 1.2, b.tz);
          if (ac.id === "ranger") fx.arrow(from, to); else fx.bolt(from, to, lookColor(a.state.look));
          combatSound.play("whoosh", a.group.position.x, 1.4 + a.alt, a.group.position.z, ev.from === myId || ev.to === myId);
        } else if (a.state.mob === "skeleton_mage") { // el hechicero lanza una llama fatua morada desde el báculo
          const d = Math.hypot(b.group.position.x - a.group.position.x, b.group.position.z - a.group.position.z);
          if (d > 2.5) {
            fx.bolt(new THREE.Vector3(a.group.position.x, 1.6, a.group.position.z), new THREE.Vector3(b.group.position.x, chestY(b), b.group.position.z), 0xb58cff);
            combatSound.play("whoosh", a.group.position.x, 1.6, a.group.position.z, ev.from === myId || ev.to === myId);
          }
        } else if (a.state.mob === "spider") { // la araña escupe a distancia: bolita verdosa en arco
          const d = Math.hypot(b.group.position.x - a.group.position.x, b.group.position.z - a.group.position.z);
          if (d > 2.5) {
            fx.lob(new THREE.Vector3(a.group.position.x, 0.9, a.group.position.z), new THREE.Vector3(b.group.position.x, chestY(b), b.group.position.z), 0x8fbf3a, spitTime(d));
            combatSound.play("spit", a.group.position.x, 0.9, a.group.position.z, ev.from === myId || ev.to === myId);
          }
        }
      }
      if (ev.block) { // pasiva de bloqueo: el golpe no hace nada
        floatText(ev.to, "Bloqueo", "note block");
        if (b) {
          fx.ring(b.tx, b.tz, 1.2, 0x9fc4ff, 0.3, 1.1);
          fx.impact(b.group.position.x, chestY(b), b.group.position.z, "armor", 0.35, a ? b.group.position.x - a.group.position.x : 0, a ? b.group.position.z - a.group.position.z : 0, 0x9fc4ff);
          combatSound.play("block", b.group.position.x, chestY(b), b.group.position.z, ev.from === myId || ev.to === myId);
        }
        continue;
      }
      if (ev.dot) { // tic de quemadura: número pequeño y llamitas, sin sacudidas ni sonido de golpe
        if (b) spellFx.hit("fire", new THREE.Vector3(b.group.position.x, chestY(b), b.group.position.z), true);
        if (ev.from === myId || ev.to === myId) floatText(ev.to, "", (ev.to === myId ? "in" : "out") + " dot", { n: ev.dmg, fmt: n => (ev.to === myId ? "−" : "") + n, key: "dot", scale: 0.8 });
        continue;
      }
      if (ev.el && b) { // remate del elemento sobre el impacto (a la vez que el proyectil llega, como hitFeel)
        const d = a ? Math.hypot(b.group.position.x - a.group.position.x, b.group.position.z - a.group.position.z) : 0;
        spellFx.hit(ev.el, new THREE.Vector3(b.group.position.x, chestY(b), b.group.position.z), false, a?.state.look && classOf(a.state.look[0])?.range && d > 3.5 ? Math.min(0.35, 0.08 + d * 0.018) : 0);
      }
      b?.wolf?.hurt(ev.sk || ev.crit); b?.player?.hurt(); b?.dragon?.flinch();
      // números: tamaño según el daño relativo a la vida del objetivo; golpes muy seguidos al mismo objetivo se suman
      const sc = b ? 0.85 + Math.min(1, (ev.dmg / Math.max(1, b.state.maxHp)) * 5) * 0.5 : 1, crit = ev.crit ? " crit" : ev.combo ? " combo" : "";
      if (ev.to === myId) floatText(ev.to, "", "in" + crit, { n: ev.dmg, fmt: n => "−" + n, key: ev.crit || ev.combo ? undefined : "in", scale: sc, bounce: !!(ev.crit || ev.combo), tag: ev.combo ? "COMBO" : undefined });
      else if (ev.from === myId) floatText(ev.to, "", "out" + (ev.sk ? " sk" : "") + crit, { n: ev.dmg, fmt: String, key: ev.crit || ev.combo ? undefined : ev.sk ? "outsk" : "out", scale: ev.combo ? sc * 1.1 : sc, bounce: !!(ev.crit || ev.combo), tag: ev.crit ? "CRÍTICO" : ev.combo ? "COMBO" : undefined });
      else floatText(ev.to, "", "other" + crit, { n: ev.dmg, fmt: n => (ev.crit ? n + "!" : String(n)), key: ev.crit || ev.combo ? undefined : "other", scale: sc * 0.9, bounce: !!(ev.crit || ev.combo) });
      if (b) hitFeel(ev, a, b);
    } else if (ev.e === "death") {
      const n = views.get(ev.id)?.state.name ?? "?", k = views.get(ev.killer)?.state.name ?? "?";
      const dv = views.get(ev.id), kv = views.get(ev.killer);
      if (dv && !dv.dragon) { // cae empujado hacia donde lo mandó el golpe; las criaturas se hunden en el suelo antes de desaparecer
        const mob = !!dv.wolf, ddx = kv ? dv.group.position.x - kv.group.position.x : -Math.sin(dv.rot.rotation.y), ddz = kv ? dv.group.position.z - kv.group.position.z : -Math.cos(dv.rot.rotation.y);
        fx.knock(dv.rot, ddx, ddz, mob ? 0.55 : 0.3, { death: true, hold: () => views.get(ev.id) === dv && dv.state.dead, tilt: dv.wolf?.group, tiltMax: mob ? 0.2 : 0, sinkAt: mob ? corpseSecs(dv.state) - 0.95 : Infinity, depth: mob ? dv.wolf!.height * 0.55 : 0 });
        if (mob) {
          combatSound.play(DIE_SFX[dv.state.mob ?? "wolf"] ?? "dieBeast", dv.group.position.x, 0.8, dv.group.position.z, ev.killer === myId);
          setTimeout(() => { if (views.get(ev.id) === dv) fx.dust(dv.group.position.x, dv.group.position.z, dv.wolf!.ring, 0x8a7d66, 10); }, 380);
        }
      }
      if (ev.killer === myId && views.get(ev.id)?.state.kind === "mob") floatText(ev.id, "+" + mobOf(views.get(ev.id)?.state.mob).xp + " XP", "note xp");
      if (ev.id === targetId) attacking = false;
      if (dv?.state.kind === "player" && kv?.state.kind === "player") { // combate entre jugadores
        say(`⚔ ${k} ha derrotado a ${n}`, "#ff8f73");
        if (ev.killer === myId) floatText(ev.id, "¡Victoria!", "note lvl");
      } else say(`${k} mató a ${n}`, "#f2a08f");
    } else if (ev.e === "loot") {
      if (ev.to === myId) { const r = rarityOf(ev.item); say("+" + ev.qty + " " + (ITEMS[ev.item]?.name ?? ev.item), r ? "#" + RARITIES[r]!.color.toString(16).padStart(6, "0") : "#a9d99a"); }
    } else if (ev.e === "levelup") {
      say((views.get(ev.id)?.state.name ?? "?") + " sube al nivel " + ev.level, "#f0cf6a");
      floatText(ev.id, "¡Nivel " + ev.level + "!", "note lvl");
    } else if (ev.e === "jobLevelUp" && ev.id === myId) {
      const j = jobOf(ev.job);
      say(`Tu oficio de ${j?.name.toLowerCase() ?? ev.job} sube al nivel ${ev.level}`, "#a9d99a");
      floatText(ev.id, `¡${j?.name ?? ev.job} Nivel ${ev.level}!`, "note lvl");
    } else if (ev.e === "jump") {
      const v = views.get(ev.id);
      if (v && ev.id !== myId && v.jumpT < 0) { v.jumpT = 0; v.player?.jump(); } // el salto propio ya se inició al pulsar
    } else if (ev.e === "chant") { // empieza el conjuro de una definitiva épica (el servidor lo lleva y lo rompe)
      const cv = views.get(ev.id), base = skillByKey(cv?.state.look, ev.k);
      if (cv && base) {
        const sk = ev.id === myId ? rankedSkill(base, invState?.skills?.ranks[ev.k] ?? 1) : base;
        epic.chant(ev.id, sk, ev.dur, ev.x, ev.z, ev.ry, ev.at);
        if (ev.id === myId) { charYaw = ev.ry; pendingCast = null; attacking = false; }
      }
    } else if (ev.e === "chantEnd") epic.breakChant(ev.id);
    else if (ev.e === "weather") epic.weather(ev.kind, ev.sec, ev.text);
    else if (ev.e === "cast") {
      onCast(ev.id, ev.slot, ev.k, ev.to, ev.chain);
      const cv = views.get(ev.id), csk = ev.k ? skillByKey(cv?.state.look, ev.k) : undefined;
      if (cv && csk?.kind === "strike" && (csk.range ?? 0) > 4) combatSound.play("whoosh", cv.group.position.x, 1.4 + cv.alt, cv.group.position.z, ev.id === myId || ev.to === myId, 0.85); // proyectil o rayo de habilidad
    }
    else if (ev.e === "heal") floatText(ev.id, "", "note heal amt", { n: ev.amount, fmt: n => "+" + n, key: "heal", scale: 1 });
    else if (ev.e === "bless") onBless(ev.id, !!ev.transformed);
    else if (ev.e === "sold") { if (ev.to === myId) say(`Has vendido ${ev.qty} × ${ITEMS[ev.item]?.name ?? ev.item} por ${fmtCoins(ev.net)}.`, "#a9d99a"); }
    else if (ev.e === "bought") { if (ev.to === myId) say(`Has comprado ${ev.qty} × ${ITEMS[ev.item]?.name ?? ev.item} a ${fmtCoins(ev.price)} c/u. Recógelo en la subasta.`, "#a9d99a"); }
    else if (ev.e === "note") { if (ev.to === myId) say(ev.text, "#f2a08f"); }
    else if (ev.e === "travel") onTravel(ev.id, ev.gate);
    else if (ev.e === "breath") {
      const v = views.get(ev.id);
      if (v?.dragon) { v.heading = ev.ry; v.dragon.breathe(); }
    }
    else if (ev.e === "announce") { worldBanner.announce(ev.text); say("Aviso: " + ev.text, "#f0cf6a"); }
    else if (ev.e === "emote") {
      const v = views.get(ev.id);
      // las posturas las anima setPose; los gestos sueltos, solo de pie (tumbado no se saluda dando un brinco)
      if (v?.player && !/^(Sit_|Lie_)/.test(ev.anim) && !v.state.pose) v.player.gesture(ev.anim);
      if (v && ev.text) say(`${v.state.name} ${ev.text}.`, "#cdbfe8");
    }
    else if (ev.e === "bite") gatherFx.bite(ev.id, ev.id === myId);
    else if (ev.e === "fishMiss") gatherFx.miss(ev.id);
    else if (ev.e === "perfect") {
      const pv = views.get(ev.id);
      if (pv) gatherFx.perfect(ev.id, pv.group.position.x, pv.group.position.z, ev.id === myId);
      if (ev.id === myId) { gatherBar.perfect(); floatText(ev.id, "¡Perfecto!", "note lvl"); }
    }
    else if (ev.e === "gathered") {
      gatherFx.gathered(ev.id, ev.kind, ev.id === myId);
      const r = ev.rarity ?? 0;
      if (r >= 2) floatText(ev.id, "¡" + RARITIES[r]!.name[0]!.toUpperCase() + RARITIES[r]!.name.slice(1) + "!", "note r" + r); // calidad rara, épica o legendaria
      else if (ev.rare) floatText(ev.id, "¡Hallazgo!", "note lvl");
      if (ev.id === myId && r >= 3) say(r === 4 ? "¡Un hallazgo legendario! Pocos oficiales verán algo así." : "¡Un hallazgo de calidad épica!", "#" + RARITIES[r]!.color.toString(16).padStart(6, "0"));
      else if (ev.id === myId && ev.rare) say("¡Un hallazgo raro! Tu oficio te lo agradece.", "#f0cf6a");
    }
    else if (ev.e === "chat") {
      say(`${ev.name}: ${ev.text}`, "#efe6d0");
      const v = views.get(ev.from);
      if (v?.player && ev.name !== "Sistema") {
        v.bubble ??= createBubble({ border: ev.from === myId ? "#9fd0ff" : "#e2b23f", scale: 0.9 });
        if (!v.bubble.sprite.parent) v.group.add(v.bubble.sprite);
        v.bubble.show(ev.text);
      }
    }
  }
  const me = views.get(myId)?.state;
  if (me) {
    if (me.dead) flying = false;
    const myClass = me.look && classOf(me.look[0]);
    if (myClass) {
      const eq = equippedSkills(me.look, invState?.skills ?? START_SKILLS());
      skillBar.setClass(myClass, eq.map(e => e.sk), lookColor(me.look), passiveOf(me.look), eq.map(e => e.rank));
      topbar.setPoints(invState ? freePoints(invState.level, invState.skills ?? START_SKILLS()) : 0);
    }
    hpfill.style.width = (me.hp / me.maxHp) * 100 + "%";
    hptxt.textContent = `${me.hp} / ${me.maxHp}`; pname.textContent = me.name; lvl.textContent = String(me.level);
    deadEl.style.display = me.dead ? "flex" : "none";
  }
  showOnline(msg.online ?? [...views.values()].filter(v => v.state.kind === "player").length);
};

// ---- Inventario y ventana de habilidades (K) ----
const inventory = createInventory(panel, item => send({ t: "equip", item }), slot => send({ t: "unequip", slot }), id => send({ t: "pickMount", id }));
const skillWin = createSkillsWindow((slot, opt) => send({ t: "skillUp", slot, opt }), (slot, opt) => send({ t: "skillPick", slot, opt }), () => send({ t: "skillReset" }));
// barra superior (como en Albion): inventario, habilidades (con los puntos sin gastar) y mapa
const topbar = createTopbar(code => dispatchEvent(new KeyboardEvent("keydown", { code, key: code.slice(3).toLowerCase() })));
function renderPanel() {
  if (!invState) return;
  xpfill.style.width = (invState.xp / invState.xpNext) * 100 + "%";
  const me = views.get(myId)?.state;
  market.setInventory(invState);
  inventory.render(invState, me?.name ?? savedName, me?.look, me?.maxHp ?? 100);
  if (me?.look) skillWin.render(invState, me.look);
}

// ---- Controles ----
// WASD: moverse respecto a la cámara (el personaje mira hacia donde camina) · Espacio: saltar
// Ratón (como en Albion): clic izquierdo en el suelo = ir hasta ahí (marca en el suelo; WASD lo cancela) · clic sobre
// una criatura o jugador = seleccionar (otra vez o clic derecho = atacar: persigue hasta tenerlo a tiro) · clic en un
// NPC = hablar · los dos botones a la vez = avanzar hacia donde mira la cámara
// Arrastrar con el ratón (cualquier botón): girar la cámara · rueda: zoom
// V: bloquear el ratón (sin cursor, mover el ratón gira la cámara; clic = lo que hay bajo la mira del centro, sin ir al
// suelo); V otra vez o Esc lo sueltan, y abrir una ventana (I, K, M, Enter, hablar...) también
// R: subir o bajar de la montura · en escoba: Espacio sube, Shift (o C) baja
const keys = new Set<string>();
const cam = { yaw: Math.PI, pitch: 0.38, dist: 13 }; // yaw PI = mirando al norte, hacia el castillo
// Vuelo: W vuela recto; Espacio sube y Shift (o C) baja. Mientras diriges la cámara con el ratón (botón derecho o V),
// al avanzar se sigue la mirada: bajarla pica y subirla asciende (respecto a donde estaba al empezar).
// Dentro de la catedral la cámara se acerca lo necesario para no salirse de la sala en la que está el personaje.
let camRoomDist = 13;
function roomCamDist(t: THREE.Vector3, yaw: number, pitch: number, want: number, prev: number, dt: number) {
  const cp = Math.cos(pitch), dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp, TOL = 0.6;
  want = Math.min(want, rayBlockDist(t.x, t.y, t.z, dx, dy, dz, want)); // fuera: la cámara no atraviesa casas, muros ni torres
  let best = -1;
  for (const r of INTERIOR_ROOMS) {
    if (t.x < r.x0 - TOL || t.x > r.x1 + TOL || t.z < r.z0 - TOL || t.z > r.z1 + TOL || t.y > r.h) continue;
    let k = want;
    if (dx > 1e-6) k = Math.min(k, (r.x1 - t.x) / dx); else if (dx < -1e-6) k = Math.min(k, (r.x0 - t.x) / dx);
    if (dz > 1e-6) k = Math.min(k, (r.z1 - t.z) / dz); else if (dz < -1e-6) k = Math.min(k, (r.z0 - t.z) / dz);
    if (dy > 1e-6) k = Math.min(k, (r.h - t.y) / dy);
    best = Math.max(best, k);
  }
  const goal = best < 0 ? want : Math.max(1.1, best);
  return goal < prev ? prev + (goal - prev) * Math.min(1, dt * 16) : prev + (goal - prev) * Math.min(1, dt * 5);
}
const PITCH_MIN_FLY = -0.95, PITCH_MIN_WALK = -0.3;
let flyRef: number | null = null; // inclinación de la cámara al empezar a dirigir el vuelo con el ratón
let charYaw = Math.PI;
let lmb = false, rmb = false, dragDist = 0, bothHeld = false; // bothHeld: se pulsaron los dos botones (al soltar no es un clic)
const typing = () => document.activeElement instanceof HTMLInputElement;
const canvas = renderer.domElement;
const ray = new THREE.Raycaster();

canvas.addEventListener("contextmenu", ev => ev.preventDefault());
// Los botones se leen de ev.buttons: al pulsar o soltar un segundo botón con otro ya pulsado (acorde), el navegador
// no manda pointerdown/pointerup sino pointermove, así que se sincronizan en los tres eventos.
function syncButtons(ev: PointerEvent) {
  const L = (ev.buttons & 1) !== 0, R = (ev.buttons & 2) !== 0;
  if ((L || R) && !lmb && !rmb) dragDist = 0;
  const cx = mouseLocked ? innerWidth / 2 : ev.clientX, cy = mouseLocked ? innerHeight / 2 : ev.clientY; // bloqueado: la mira
  if (lmb && !L) { if (dragDist < 6 && joined && !bothHeld) click(cx, cy, false); lmb = false; } // clic sin arrastrar: seleccionar o ir
  if (rmb && !R) { if (dragDist < 6 && joined && !bothHeld) click(cx, cy, true); rmb = false; } // clic derecho sin arrastrar: atacar
  lmb = L; rmb = R;
  if (lmb && rmb) bothHeld = true;
  else if (!lmb && !rmb) bothHeld = false;
}
canvas.addEventListener("pointerdown", ev => {
  syncButtons(ev);
  if (!mouseLocked) canvas.setPointerCapture(ev.pointerId); // con el ratón bloqueado no se puede (y no hace falta)
  if (typing()) (document.activeElement as HTMLElement).blur();
});
canvas.addEventListener("pointermove", ev => {
  syncButtons(ev);
  if (!mouseLocked) {
    if (!lmb && !rmb) { hoverAt = [ev.clientX, ev.clientY]; return; }
    dragDist += Math.abs(ev.movementX) + Math.abs(ev.movementY);
  } // bloqueado: mover el ratón siempre gira la cámara, y pulsar y soltar es un clic aunque se mueva
  cam.yaw -= ev.movementX * 0.0055;
  // volando se puede mirar hacia arriba (cámara por debajo de ti); a pie, solo un poco
  cam.pitch = Math.max(airborne() ? PITCH_MIN_FLY : PITCH_MIN_WALK, Math.min(1.45, cam.pitch + ev.movementY * 0.0045));
});
canvas.addEventListener("pointerup", syncButtons);
canvas.addEventListener("pointercancel", () => { lmb = rmb = bothHeld = false; });
canvas.addEventListener("wheel", ev => { cam.dist = Math.max(3, Math.min(48, cam.dist * (ev.deltaY > 0 ? 1.12 : 0.89))); }, { passive: true });
addEventListener("blur", () => { keys.clear(); lmb = rmb = bothHeld = false; });

// ---- Ratón bloqueado (V) ----
// El estado real lo da pointerlockchange: el navegador también lo suelta con Esc o al cambiar de pestaña.
const crosshair = document.createElement("div"); crosshair.id = "crosshair"; document.body.appendChild(crosshair);
let mouseLocked = false, unlockedAt = -1e9;
/** Hay una ventana o un campo de texto que necesita el cursor. */
const windowOpen = () => login.open || creator.open || questUi.open || questUi.journalOpen || market.open || shop.open || inventory.open || skillWin.open || adminPanel.open
  || $("bigmap").style.display === "flex" || typing();
function setMouseLock(on: boolean) {
  if (!on) { if (document.pointerLockElement) document.exitPointerLock(); return; }
  if (!joined || windowOpen() || document.pointerLockElement) return;
  const fail = () => say("No se pudo bloquear el ratón. Prueba otra vez con V.", "#f2a08f"); // p. ej. justo después de soltarlo con Esc
  try {
    const r = canvas.requestPointerLock() as unknown; // en los navegadores nuevos devuelve una promesa
    if (r instanceof Promise) r.catch(fail);
  } catch { fail(); }
}
document.addEventListener("pointerlockchange", () => {
  const was = mouseLocked;
  mouseLocked = document.pointerLockElement === canvas;
  if (was && !mouseLocked) unlockedAt = performance.now();
  crosshair.classList.toggle("show", mouseLocked);
  lmb = rmb = bothHeld = false; dragDist = 0; // los botones pulsados al cambiar no cuentan como clic
});
document.addEventListener("pointerlockerror", () => { mouseLocked = false; crosshair.classList.remove("show"); });

function pick(cx: number, cy: number): number | undefined {
  ray.setFromCamera(new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1), camera);
  const bodies = [...views.values()].filter(v => v.group.visible && !v.state.dead && v.state.id !== myId).map(v => v.body);
  return ray.intersectObjects(bodies)[0]?.object.userData.id as number | undefined;
}

// ---- Selección de objetivo ----
// Clic: seleccionar · clic otra vez sobre el seleccionado o clic derecho: atacar · Tab: siguiente enemigo · Esc: soltar
let targetId: number | null = null, attacking = false, hoverId: number | undefined, hoverAt: [number, number] | null = null, targetGone = 0;
function setTarget(id: number | null, attack = false, tell = true) {
  if (id !== targetId) { targetId = id; attacking = false; targetGone = 0; if (tell && !attack) send({ t: "select", target: id }); }
  if (attack && id !== null) {
    const v = views.get(id), me = views.get(myId);
    if (!v || !(v.state.kind === "mob" || isPvpFoe(v.state))) return;
    if (swimming) { say("No puedes combatir nadando.", "#f2a08f"); return; }
    if (me && (inSafeZone(me.group.position.x, me.group.position.z) || inSafeZone(v.tx, v.tz))) { say("Dentro de la ciudad no se combate. Sal por una puerta.", "#f2a08f"); return; }
    if (tell) send({ t: "attack", target: id });
    if (tell && !attacking && me && Math.hypot(v.tx - me.group.position.x, v.tz - me.group.position.z) <= myRange()) localSwing(me); // ya a tiro: el primer golpe se ve al instante
    attacking = true; dest = null; // la persecución manda
  }
}
/** NPC bajo el rayo (ya colocado con setFromCamera), si lo hay. */
function pickNpc() {
  let best: string | undefined, bestD = Infinity;
  for (const h of npcs.hitboxes) {
    const i = ray.intersectObject(h)[0];
    if (i && i.distance < bestD) { bestD = i.distance; best = npcs.idOfHitbox(h); }
  }
  return best;
}
function click(cx: number, cy: number, attack: boolean) {
  if (!attack && gatherFx.info(myId)?.mode === "bite" && views.get(myId)?.state.act === "fish") { send({ t: "hook" }); return; } // ¡pica!: el clic tira de la caña
  // los NPCs tienen prioridad si están delante
  ray.setFromCamera(new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1), camera);
  const npcId = pickNpc();
  if (npcId) { talk(npcId); return; }
  const id = pick(cx, cy);
  if (id === undefined) { if (!attack && !mouseLocked) groundClick(); return; } // clic en el suelo: ir hasta ahí (Esc suelta el objetivo); con la mira, nada
  setTarget(id, attack || id === targetId);
}

// ---- Ir a un punto con el ratón ----
// El servidor mueve hacia el destino (moveTo) a la misma velocidad que con WASD; aquí se predice igual que el teclado.
let dest: { x: number; z: number } | null = null, destStuck = 0;
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), groundHit = new THREE.Vector3();
/** Clic en el suelo (rayo ya colocado con setFromCamera): ir hasta ahí. Deja de atacar pero no suelta el objetivo. */
function groundClick() {
  const me = views.get(myId);
  if (!me || me.state.dead || praying || questUi.open || market.open || !pred.ready) return;
  if (!ray.ray.intersectPlane(groundPlane, groundHit) || Math.hypot(groundHit.x - pred.x, groundHit.z - pred.z) > 150) return; // cielo u horizonte
  const [x, z] = clampXZ(groundHit.x, groundHit.z);
  attacking = false; destStuck = 0;
  dest = { x, z };
  send({ t: "moveTo", x: +x.toFixed(2), z: +z.toFixed(2) });
  destMark.position.set(x, 0.1, z); destMarkT = 0; destMark.visible = true;
}
/** Olvida el destino; tell: además el servidor se para donde estás (al hablar, montar, sentarse...). */
function cancelDest(tell: boolean) {
  if (!dest) return;
  dest = null;
  if (tell && pred.ready) send({ t: "moveTo", x: +pred.x.toFixed(2), z: +pred.z.toFixed(2) });
}
// marca del destino: anillo que se encoge al hacer clic y queda tenue hasta llegar
const destMark = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf5d76a, transparent: true, depthWrite: false }));
destMark.renderOrder = 3; destMark.visible = false; scene.add(destMark);
let destMarkT = 0;
function updateDestMark(dt: number, t: number) {
  if (!destMark.visible) return;
  destMarkT += dt;
  const mat = destMark.material as THREE.MeshBasicMaterial, k = Math.min(1, destMarkT / 0.3);
  destMark.scale.setScalar(2.2 - 1.2 * (1 - (1 - k) * (1 - k)));
  if (dest) mat.opacity = k < 1 ? 1 : 0.55 + Math.sin(t * 5) * 0.15;
  else if ((mat.opacity -= dt * 3) <= 0) destMark.visible = false; // llegada o cancelado: se desvanece
}
// ---- Auras de personajes bendecidos por la diosa ----
const blessedAuraGeo = new THREE.RingGeometry(0.72, 0.86, 48).rotateX(-Math.PI / 2);
const blessedAuraMat = new THREE.MeshBasicMaterial({ color: 0xffe8a0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
const blessedAuras = new Map<number, { ring: THREE.Mesh; halo: THREE.Mesh }>();
function updateBlessedAuras(dt: number, t: number) {
  for (const [id, v] of views) {
    const active = !!v.player && !v.state.dead && isBlessed(v.state.look);
    let aura = blessedAuras.get(id);
    if (active && !aura) {
      const ring = new THREE.Mesh(blessedAuraGeo, blessedAuraMat.clone()); ring.position.y = 0.16; ring.renderOrder = 5;
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.42, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.y = 0.18; halo.renderOrder = 5;
      v.group.add(ring, halo);
      aura = { ring, halo };
      blessedAuras.set(id, aura);
    } else if (!active && aura) {
      v.group.remove(aura.ring, aura.halo);
      (aura.ring.material as THREE.Material).dispose(); (aura.halo.material as THREE.Material).dispose();
      blessedAuras.delete(id);
    }
    if (aura && active) {
      aura.ring.rotation.y += dt * 0.7;
      aura.halo.rotation.y -= dt * 0.45;
      aura.ring.scale.setScalar(1 + Math.sin(t * 2) * 0.08);
      aura.halo.scale.setScalar(1 + Math.sin(t * 2.4) * 0.12);
      (aura.ring.material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.sin(t * 2) * 0.15;
      (aura.halo.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(t * 2.4) * 0.1;
    }
  }
}

/** Tab: primero los que te atacan (aunque estén detrás) y luego los más cercanos al centro de la pantalla (hasta 40 m). */
const tabV = new THREE.Vector3();
function cycleTarget() {
  const me = views.get(myId); if (!me) return;
  const px = me.group.position.x, pz = me.group.position.z;
  const list = [...views.values()].filter(v => isFoe(v.state) && !v.state.dead && v.group.visible)
    .map(v => {
      tabV.set(v.group.position.x, 1 + v.alt, v.group.position.z).project(camera);
      const off = tabV.z > 1 ? 3 : Math.hypot(tabV.x, tabV.y * 0.8), mine = v.state.tgt === myId, d = Math.hypot(v.tx - px, v.tz - pz);
      return { id: v.state.id, d, ok: mine || off < 1.3, score: (mine ? 0 : 10) + off + d / 40 };
    })
    .filter(o => o.d < 40 && o.ok).sort((a, b) => a.score - b.score);
  if (!list.length) { say("No hay enemigos cerca.", "#f2a08f"); return; }
  const i = list.findIndex(o => o.id === targetId);
  setTarget(list[(i + 1) % list.length]!.id);
}
/** Modo PvP (/pvp o el escudo de la esquina): el servidor confirma con un aviso y el snapshot (`pvp`). */
function togglePvp() { send({ t: "pvp", on: !views.get(myId)?.state.pvp }); }
const pvpBadge = document.createElement("button");
pvpBadge.id = "pvpbadge"; pvpBadge.title = "Modo PvP: combate entre jugadores fuera de la ciudad (/pvp)";
pvpBadge.onclick = () => { togglePvp(); pvpBadge.blur(); };
document.body.appendChild(pvpBadge);
let pvpShown: boolean | null = null;
function syncPvpBadge() {
  const on = !!views.get(myId)?.state.pvp; if (on === pvpShown) return; pvpShown = on;
  pvpBadge.classList.toggle("on", on); pvpBadge.textContent = on ? "⚔ PvP activo" : "⚔ PvP";
}
const targetFrame = createTargetFrame(() => setTarget(null));
// Anillos en el suelo: el del objetivo (cuatro arcos que giran) y uno tenue bajo lo que señala el ratón.
const arcs = (r0: number, r1: number) => {
  const parts = [0, 1, 2, 3].map(k => new THREE.RingGeometry(r0, r1, 12, 1, k * Math.PI / 2 + 0.18, Math.PI / 2 - 0.36));
  const g = mergeGeometries(parts)!; g.rotateX(-Math.PI / 2); return g;
};
const selRing = new THREE.Mesh(arcs(0.86, 1), new THREE.MeshBasicMaterial({ color: FOE, transparent: true, depthWrite: false }));
const hovRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 0.98, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xefe6d0, transparent: true, opacity: 0.45, depthWrite: false }));
for (const m of [selRing, hovRing]) { m.renderOrder = 3; m.visible = false; scene.add(m); }
const starGeo = new THREE.OctahedronGeometry(0.09), starMat = new THREE.MeshBasicMaterial({ color: 0xf5d76a });
// cursor de espada sobre enemigos, mano sobre jugadores
// bocadillo sobre NPCs
const TALK_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M2 3h20v13H10l-5 5v-5H2z" fill="#efe6d0" stroke="#111a29" stroke-width="1.5" stroke-linejoin="round"/><path d="M6 8h12M6 11.5h8" stroke="#111a29" stroke-width="1.5"/></svg>')}") 4 4, pointer`;
const SWORD = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M2 2l10 3 9 9-2 2 2 2-1.5 1.5-2-2-2 2-9-9z" fill="#efe6d0" stroke="#111a29" stroke-width="1.5" stroke-linejoin="round"/></svg>')}") 2 2, crosshair`;

addEventListener("keydown", ev => {
  if (questUi.open && (ev.key === "Escape" || ev.code === "KeyE") && !ev.repeat && document.activeElement === document.body) { questUi.close(); return; } // el foco se perdió (botón desactivado)
  if (login.open || creator.open || questUi.open || market.open || shop.open) return;
  if (ev.key === "Enter") {
    if (document.activeElement === chatin) {
      if (chatin.value.trim().toLowerCase() === "/pvp") togglePvp();
      else if (chatin.value.trim()) send({ t: "chat", text: chatin.value });
      chatin.value = ""; chatin.blur();
    } else { keys.clear(); chatin.focus(); }
    return;
  }
  if (typing()) { if (ev.key === "Escape") (document.activeElement as HTMLElement).blur(); return; }
  if (ev.code === "Tab") { ev.preventDefault(); if (!ev.repeat && joined) cycleTarget(); return; }
  // Esc con el ratón bloqueado solo lo suelta (el navegador), sin soltar además el objetivo
  if (ev.key === "Escape" && !mapWasOpen && targetId !== null && !mouseLocked && performance.now() - unlockedAt > 300) setTarget(null);
  if (ev.code === "KeyV" && !ev.repeat) setMouseLock(!mouseLocked);
  if (ev.code === "KeyI") { inventory.toggle(); renderPanel(); }
  if (ev.code === "KeyK" && !ev.repeat) { skillWin.toggle(); renderPanel(); }
  if (ev.code === "KeyJ" && !ev.repeat && joined) questUi.toggleJournal(questCtx() ?? undefined, tracked ?? undefined);
  if (ev.key === "Escape" && questUi.journalOpen) questUi.closeJournal();
  if (ev.code === "Space") { ev.preventDefault(); if (!ev.repeat && !(flying && myMount().flies)) jump(); } // en montura de tierra también se salta
  if ((ev.code === "ShiftLeft" || ev.code === "ShiftRight" || ev.code === "KeyQ") && !ev.repeat && !airborne()) dodge(); // en escoba, Shift baja
  if (ev.code === "KeyR" && !ev.repeat) pressR();
  if (ev.code === "KeyE" && !ev.repeat) interact();
  if (ev.code === "KeyF" && !ev.repeat) pray();
  if (ev.key.toLowerCase() === "ñ" && !ev.repeat && joined && account?.admin) { keys.clear(); formPicker.show(views.get(myId)?.state.look); return; } // administrador: selector de clase o forma
  if (!ev.repeat && /^(Digit|Numpad)[1234]$/.test(ev.code)) castSkill(Number(ev.code.slice(-1)) - 1);
  if (ev.code.startsWith("Arrow")) ev.preventDefault();
  keys.add(ev.code);
});
addEventListener("keyup", ev => keys.delete(ev.code));
// Esc cierra primero el mapa grande; solo si no estaba abierto suelta el objetivo
let mapWasOpen = false;
addEventListener("keydown", ev => { if (ev.key === "Escape") mapWasOpen = $("bigmap").style.display === "flex"; }, true);

// ---- NPCs y misiones ----
const npcs = createNpcs(scene);
const questUi = createQuestUi(
  job => send({ t: "job", job }),
  () => creator.changeClass(savedName),
  npcId => send({ t: "questTalk", npc: npcId }),
  () => npcs.setTalking(null),
  npcId => { keys.clear(); if (npcId === "auctioneer") market.show(); else if (SHOPS[npcId]) shop.show(npcId, invState); },
  id => send({ t: "questAccept", id }),
  id => send({ t: "questAbandon", id }),
  id => setTracked(id),
);
// ---- Casa de subastas ----
const market = createMarket(send);
const shop = createShop(send); // tiendas de Puerto Escama: cañas, barcas y la Lonja
const marketWorld = createMarketWorld(scene); // plaza del mercado y tablón de precios
const parks = createParks(scene); // parques de los barrios, bancos de la Plaza Mayor y sus vecinos
const mountSound = createMountSound(); // cascos y viento de tu montura
const dragonSound = createDragonSound(); // aletazos, rugidos y aliento del dragón (jefe y montura)
const ambience = createAmbience(); // agua, pájaros, grillos, viento y hojas según dónde estés y la hora
const goddessDist = () => { const me = views.get(myId); return me ? Math.hypot(me.group.position.x - GODDESS_STATUE.x, me.group.position.z - GODDESS_STATUE.z) : Infinity; };
// ---- Barrios: rótulo al entrar y nombre en el pendón del minimapa ----
const districtEl = document.createElement("div"); districtEl.id = "district"; districtEl.hidden = true;
districtEl.innerHTML = `<strong></strong><span></span>`; document.body.append(districtEl);
let curDistrict: DistrictId | null = null, districtTimer = 0;
function showDistrict(id: DistrictId) {
  if (id === curDistrict) return;
  const first = curDistrict === null; curDistrict = id;
  const d = DISTRICTS[id];
  $("mm-city").textContent = id === "fields" ? CITY_NAME : d.name;
  if (first) return; // al entrar al juego no se anuncia
  districtEl.style.setProperty("--c", "#" + d.color.toString(16).padStart(6, "0"));
  districtEl.querySelector("strong")!.textContent = d.name; districtEl.querySelector("span")!.textContent = d.blurb;
  districtEl.hidden = false; districtEl.style.animation = "none"; void districtEl.offsetWidth; districtEl.style.animation = "";
  clearTimeout(districtTimer); districtTimer = window.setTimeout(() => { districtEl.hidden = true; }, 3600);
}

// ---- Oficios: recolección ----
const gatherNodes = createGatherNodes(scene);
const gatherBar = createGatherBar();
const gatherFx = createGatherFx({ scene, lake: water, splash: swimFx, sound: createGatherSound(camera), nodes: gatherNodes });
/** Recurso al alcance: punto de recolección o lobo abatido (ok: es de tu oficio). */
function gatherTarget(): { kind: GatherKind; node?: number; corpse?: number; ok: boolean; d: number } | null {
  const me = views.get(myId);
  if (!me || !invState) return null;
  const mine = gatherOfJob(invState.job), p = me.group.position;
  let best: ReturnType<typeof gatherTarget> = null;
  const consider = (kind: GatherKind, x: number, z: number, node?: number, corpse?: number) => {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > GATHER[kind].range) return;
    const ok = kind === mine;
    if (!best || (ok && !best.ok) || (ok === best.ok && d < best.d)) best = { kind, node, corpse, ok, d };
  };
  for (const n of GATHER_NODES) if (!gatherNodes.isDown(n.id)) consider(n.kind, n.x, n.z, n.id);
  for (const v of views.values()) if (v.state.kind === "mob" && v.state.dead && !v.state.skinned && mobOf(v.state.mob).skin) consider("skin", v.group.position.x, v.group.position.z, undefined, v.state.id);
  return best;
}
const JOB_NAMES: Record<GatherKind, string> = { fish: "pescador", ore: "minero", herb: "recolector", skin: "peletero" };
function gatherPrompt() {
  const g = gatherTarget();
  if (!g) return undefined;
  const def = GATHER[g.kind];
  const rich = g.node !== undefined ? gatherNodes.richOf(g.node) : 0, tag = rich ? ` (rico: calidad ${RARITIES[rich]!.name})` : "";
  return { text: g.ok ? `${def.verb}: ${def.place}${tag}` : `${def.place[0]!.toUpperCase() + def.place.slice(1)}${tag} (oficio de ${JOB_NAMES[g.kind]})`, ok: g.ok };
}
/** Asiento libre más cercano al alcance (los de los vecinos y los ocupados por jugadores no cuentan). */
function freeSeat() {
  const me = views.get(myId);
  if (!me || me.state.pose) return null;
  let best: (typeof SEATS)[number] | null = null, bd = SEAT_RANGE;
  for (const s of SEATS) {
    if (TOWNSFOLK_SEATS.has(s.id)) continue;
    const d = Math.hypot(s.x - me.group.position.x, s.z - me.group.position.z);
    if (d > bd) continue;
    let taken = false;
    for (const v of views.values()) if (v !== me && v.state.pose === "chair" && Math.hypot(v.tx - s.x, v.tz - s.z) < 0.3) { taken = true; break; }
    if (!taken) { best = s; bd = d; }
  }
  return best;
}
/** E: hablar si hay alguien al lado; si no, sentarse en un banco cercano; si no, trabajar en el recurso más cercano de tu oficio. */
function interact() {
  const me = views.get(myId);
  if (!joined || !me || me.state.dead || !invState || questUi.open || market.open) return;
  // trabajando: E tira de la caña (pesca) o da el golpe a ritmo (hierbas y mineral); el servidor decide si cuenta
  if (me.state.act) { if (me.state.act === "fish" || hasRhythm(me.state.act)) send({ t: "hook" }); return; }
  const near = npcs.nearest(me.group.position);
  if (near && near.d <= TALK_RANGE) { talk(near.id); return; }
  if (swimming) { say("No puedes hacer eso nadando: sal del agua.", "#f2a08f"); return; }
  const seat = freeSeat();
  if (seat) { if (flying) toggleBroom(); keys.clear(); cancelDest(false); if (targetId !== null) setTarget(null); send({ t: "sit", seat: seat.id }); return; }
  const g = gatherTarget();
  if (!g) { say("No hay nadie ni nada cerca con lo que interactuar.", "#f2a08f"); return; }
  if (!g.ok) { say(invState.job ? `Eso es trabajo de ${JOB_NAMES[g.kind]}. Puedes cambiar de oficio en el gremio.` : "Necesitas un oficio: habla con el maestro del gremio.", "#f2a08f"); return; }
  if (me.state.act) return;
  if (flying) toggleBroom();
  keys.clear(); cancelDest(true);
  if (targetId !== null) setTarget(null);
  send(g.kind === "skin" ? { t: "gather", corpse: g.corpse } : { t: "gather", node: g.node });
}

/** Habla con un NPC concreto (clic) o con el más cercano (E). */
function talk(npcId?: string) {
  const me = views.get(myId);
  if (!joined || !me || me.state.dead || !invState || questUi.open || market.open) return;
  const id = npcId ?? npcs.nearest(me.group.position)?.id;
  const d = id ? npcs.distanceTo(id, me.group.position) : Infinity;
  if (!id || d > TALK_RANGE) {
    say(id && npcId ? `Acércate a ${npcOf(id)?.name ?? "él"} para hablar (${Math.round(d)} m).` : "No hay nadie cerca con quien hablar.", "#f2a08f");
    return;
  }
  if (flying) toggleBroom();
  keys.clear(); cancelDest(true);
  if (targetId !== null) setTarget(null);
  const n = npcOf(id)!;
  charYaw = Math.atan2(n.x - me.group.position.x, n.z - me.group.position.z); // mirar al NPC
  npcs.setTalking(id);
  questUi.talk(id, questCtx()!);
}

// ---- Rezar ante la estatua de la diosa (catedral) ----
const prayAudio = new Audio("/assets/pray.mp3");
prayAudio.preload = "auto";
prayAudio.addEventListener("ended", () => { send({ t: "questProgress", kind: "pray" }); stopPraying(); });
let praying = false, prayTimer = 0;
// La música de la diosa suena desde su estatua: se oye al acercarse y llena la catedral (al rezar suena la pista completa).
const goddessMusic = new Audio("/assets/pray.mp3");
goddessMusic.loop = true; goddessMusic.preload = "none"; goddessMusic.volume = 0;
const GODDESS_MUSIC_RANGE = 32, GODDESS_MUSIC_VOL = 0.4;
function updateGoddessMusic(d: number, dt: number) {
  const near = Math.max(0, 1 - d / GODDESS_MUSIC_RANGE), want = praying || !joined ? 0 : near * near * GODDESS_MUSIC_VOL;
  const v = goddessMusic.volume + (want - goddessMusic.volume) * Math.min(1, dt * 2.5);
  goddessMusic.volume = Math.max(0, Math.min(1, v < 0.004 && want === 0 ? 0 : v));
  if (goddessMusic.volume > 0 && goddessMusic.paused) void goddessMusic.play().catch(() => { /* autoplay bloqueado hasta la primera interacción */ });
  else if (goddessMusic.volume === 0 && !goddessMusic.paused) goddessMusic.pause();
}
const PRAY_DURATION = 21;
const PRAY_FADE_START = 20;
const prayRingGeo = new THREE.TorusGeometry(1.4, 0.04, 16, 64).rotateX(Math.PI / 2);
const prayRingMat = new THREE.MeshBasicMaterial({ color: 0xffd78a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
let prayRing: THREE.Mesh | null = null;
let prayTimeout: ReturnType<typeof setTimeout> | null = null;
function stopPraying() {
  if (prayTimeout) { clearTimeout(prayTimeout); prayTimeout = null; }
  prayAudio.pause(); prayAudio.currentTime = 0; prayAudio.volume = 1;
  const me = views.get(myId);
  if (praying) { praying = false; me?.player?.stopPray(); }
  if (prayRing) { scene.remove(prayRing); (prayRing.geometry as THREE.BufferGeometry).dispose(); (prayRing.material as THREE.Material).dispose(); prayRing = null; }
}
function pray() {
  const me = views.get(myId);
  if (!joined || !me || me.state.dead || flying) return;
  if (goddessDist() > PRAY_RANGE) { say("Acércate a la estatua de la diosa, en la catedral, para rezar.", "#f2a08f"); return; }
  if (praying) return;
  praying = true; prayTimer = 0;
  keys.clear(); cancelDest(true);
  // el personaje se gira hacia la estatua mientras reza
  charYaw = Math.atan2(GODDESS_STATUE.x - me.group.position.x, GODDESS_STATUE.z - me.group.position.z);
  me.player?.pray();
  say("Rezas ante la majestuosa estatua de la diosa…", "#f0cf6a");
  fx.ring(GODDESS_STATUE.x, GODDESS_STATUE.z, 3.5, 0xffd78a, 0.9, 0.16);
  fx.ring(GODDESS_STATUE.x, GODDESS_STATUE.z, 2.2, 0x9fd0ff, 0.6, 0.2);
  // aro de luz que envuelve al personaje mientras reza
  prayRing = new THREE.Mesh(prayRingGeo, prayRingMat.clone());
  prayRing.position.set(me.group.position.x, me.group.position.y + 0.8, me.group.position.z);
  prayRing.renderOrder = 9;
  scene.add(prayRing);
  // música de los primeros 21 s; al acabar se levanta automáticamente
  prayAudio.currentTime = 0; prayAudio.volume = 1;
  void prayAudio.play().catch(() => { /* el navegador puede bloquear autoplay hasta la primera interacción */ });
  prayTimeout = setTimeout(() => {
    send({ t: "questProgress", kind: "pray" });
    stopPraying();
  }, PRAY_DURATION * 1000);
}

// ---- Habilidades (1-2-3) ----
// El cliente solo comprueba lo evidente para dar un aviso claro; el servidor decide si se lanza y aplica el enfriamiento.
const fx = createFx(scene);
const envFx = createEnvFx(scene, lobby.trees, grass, fx); // el entorno responde a las habilidades (quemaduras, escarcha, cráteres, árboles, muros)
const spellFx = createSpellFx(scene, camera); // efectos de las habilidades por elemento (world/spellFx.ts)
// Definitivas épicas: conjuro con recitado, cámara de cine, el golpe de cada una y el clima que dejan (world/epic.ts)
const screenFlash = createFlash();
const weather = createWeather(scene, a => screenFlash.flash(a));
const dbgChars: Character[] = []; // personajes de muestra de ?debug (__char)
const epic = createEpic({
  scene, camera, weather, sky,
  actor(id) {
    const v = views.get(id); if (!v) return undefined;
    return { pos: id === myId ? new THREE.Vector3(pred.x, 0, pred.z) : v.group.position, ry: v.rot.rotation.y, char: v.player };
  },
  friends(x, z, r) {
    const out: { id: number; pos: THREE.Vector3 }[] = [];
    for (const v of views.values()) if (v.player && !v.wolf && !v.dragon && !v.state.dead && Math.hypot(v.tx - x, v.tz - z) <= r) out.push({ id: v.state.id, pos: v.group.position.clone() });
    return out;
  },
  foes(x, z, r) {
    const out: { id: number; pos: THREE.Vector3 }[] = [];
    for (const v of views.values()) if (v.wolf && !v.state.dead && Math.hypot(v.tx - x, v.tz - z) <= r) out.push({ id: v.state.id, pos: v.group.position.clone() });
    return out;
  },
  sink(id, y) { const v = views.get(id); if (v) v.sink = y; },
  hole: (x, z, r, d) => envFx.hole(x, z, r, d),
  shake(a) { shake = Math.min(1, Math.max(shake, a)); },
  flash: a => screenFlash.flash(a),
  log: (text, color) => say(text, color),
  bubble(id, text) {
    const v = views.get(id); if (!v?.player) return;
    v.bubble ??= createBubble({ border: id === myId ? "#9fd0ff" : "#e2b23f", scale: 0.9 });
    if (!v.bubble.sprite.parent) v.group.add(v.bubble.sprite);
    v.bubble.show(text);
  },
  myId: () => myId,
});
/** Lo que se ve con un estado de elemento (quemándose, ralentizado) para que spellFx lo pinte. */
const statusViews: StatusView[] = [];
function collectStatus(): StatusView[] {
  statusViews.length = 0;
  for (const v of views.values()) {
    if (!v.state.fx || v.state.dead || !v.group.visible) continue;
    const h = v.wolf ? v.wolf.height : v.dragon ? 5 : 1.9, r = v.wolf ? v.wolf.ring : v.dragon ? 4 : 0.7;
    statusViews.push({ id: v.state.id, x: v.group.position.x, z: v.group.position.z, y: v.alt, h, r, fx: v.state.fx, stun: !!v.state.stun });
  }
  return statusViews;
}
const skillBar = createSkillBar($("hotbar"), slot => (slot < 0 ? dodge() : castSkill(slot)));

// ---- Combate: esquiva, ataques anunciados, lanzamiento optimista, cola y objetivo (docs/adr-002-combate.md) ----
const telegraphs = createTelegraphs(scene);
const QUEUE_MS = 400; // pulsar una habilidad a menos de esto de que acabe su recarga: se lanza sola al terminar
let queued: { slot: number; at: number } | null = null;
let pendingCast: { slot: number; at: number; name: string } | null = null; // lanzada en el cliente, esperando el «cast» del servidor
let myDodge: { dx: number; dz: number; t: number } | null = null, dodgeSentAt = 0, dodgeConfirmed = true;
let autoNextAttack = false, lastTeles = 0;
const tilted = new Set<number>(); // criaturas inclinadas por la preparación de un ataque
const myRange = () => { const st = views.get(myId)?.state; return (st?.look && classOf(st.look[0])?.range) || PLAYER.range; };
/** El que te tenga a ti como objetivo más cerca (para pasar a él cuando muere el tuyo). */
function nextAttacker(): number | undefined {
  const me = views.get(myId); if (!me) return undefined;
  let best: number | undefined, bd = 40;
  for (const v of views.values()) if (v.state.tgt === myId && !v.state.dead && isFoe(v.state)) {
    const d = Math.hypot(v.tx - me.group.position.x, v.tz - me.group.position.z); if (d < bd) { bd = d; best = v.state.id; }
  }
  return best;
}
/** Golpe propio al instante al atacar algo ya a tiro; el del servidor (evento hit) llega ~rtt después y no lo repite. */
const swingGuard = new WeakMap<Character, { orig: () => void; until: number }>();
function localSwing(me: View) {
  const p = me.player; if (!p) return;
  let g = swingGuard.get(p);
  if (!g) { const orig = p.attack.bind(p), gg = { orig, until: 0 }; g = gg; swingGuard.set(p, gg); p.attack = () => { if (performance.now() >= gg.until) gg.orig(); }; }
  g.orig(); g.until = performance.now() + 450;
}
/** Animación de la rodada (los clips Dodge_* del modelo) según hacia dónde va respecto a donde mira, y su rastro. */
function dodgeAnim(v: View | undefined, dx: number, dz: number) {
  if (!v) return;
  const rel = angDiff(v.heading, Math.atan2(dx, dz)), a = Math.abs(rel);
  v.player?.cast(a < Math.PI / 4 ? "Dodge_Forward" : a > (3 * Math.PI) / 4 ? "Dodge_Backward" : rel > 0 ? "Dodge_Left" : "Dodge_Right");
  telegraphs.dodge(v.group.position.x, v.group.position.z, dx, dz, DODGE.dist, DODGE.dur);
}
/** Shift o Q: rodada hacia donde te mueves (teclas o clic) o, quieto, hacia atrás de la cámara. Se predice al instante. */
function dodge() {
  const me = views.get(myId), now = performance.now();
  if (!joined || !me || me.state.dead || !pred.ready || typing() || myDodge) return;
  if (!skillBar.dodgeReady(now)) { skillBar.deny(-1); return; }
  if (flying) { say("Baja de la montura (R) para esquivar.", "#f2a08f"); return; }
  if (swimming) { say("No puedes esquivar nadando.", "#f2a08f"); return; }
  if (me.state.stun || me.state.pose || praying) return;
  const k = (c: string) => (keys.has(c) ? 1 : 0);
  const fwd = Math.min(1, k("KeyW") + k("ArrowUp") + (lmb && rmb ? 1 : 0)) - Math.min(1, k("KeyS") + k("ArrowDown"));
  const side = Math.min(1, k("KeyD") + k("ArrowRight")) - Math.min(1, k("KeyA") + k("ArrowLeft"));
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
  let dx = fx * fwd - fz * side, dz = fz * fwd + fx * side;
  if (Math.hypot(dx, dz) < 0.1 && dest) { dx = dest.x - pred.x; dz = dest.z - pred.z; } // yendo a un clic
  if (Math.hypot(dx, dz) < 0.1) { dx = -fx; dz = -fz; } // quieto: hacia atrás de la cámara
  const l = Math.hypot(dx, dz); dx /= l; dz /= l;
  myDodge = { dx, dz, t: 0 }; dest = null; destMark.visible = false; queued = null;
  skillBar.dodgeStart(DODGE.cd, now); dodgeSentAt = now; dodgeConfirmed = false;
  send({ t: "dodge", dx: +dx.toFixed(3), dz: +dz.toFixed(3) });
  dodgeAnim(me, dx, dz);
}
/** Eventos del snapshot de esta parte (se llama antes del bucle general de eventos). */
function combatEvents(evs: GameEvent[]) {
  for (const ev of evs) {
    if (ev.e === "telegraph") { telegraphs.show(ev); if (ev.ms > 0) lastTeles++; }
    else if (ev.e === "dodge") { if (ev.id === myId) dodgeConfirmed = true; else dodgeAnim(views.get(ev.id), ev.dx, ev.dz); }
    else if (ev.e === "evade") floatText(ev.id, "¡Esquivado!", "note");
    else if (ev.e === "death") { telegraphs.cancel(ev.id); if (ev.id === targetId && attacking) autoNextAttack = true; }
  }
}
/** Cada fotograma: zonas en el suelo, postura de quien prepara un golpe, marcas de quién te persigue, confirmaciones y cola. */
function combatFrame(dt: number, t: number, now: number) {
  telegraphs.update(dt);
  const list: [number, number, number, number][] = [];
  for (const v of views.values()) {
    if (!v.wolf) continue;
    const w = v.state.dead ? -1 : telegraphs.windup(v.state.id);
    if (w >= 0) { v.rot.rotation.x = -0.3 * Math.min(1, w * 1.6) + (w > 0.75 ? Math.sin(t * 50) * 0.03 : 0); tilted.add(v.state.id); } // se echa atrás y tiembla antes del golpe
    else if (tilted.delete(v.state.id)) v.rot.rotation.x = 0;
    if (v.state.tgt === myId && !v.state.dead && v.group.visible) list.push([v.state.id, v.group.position.x, v.wolf.height + 0.55 + v.alt, v.group.position.z]);
  }
  telegraphs.marks(list, t);
  const late = 300 + rtt + TICK_MS;
  if (pendingCast && now - pendingCast.at > late) { skillBar.cancel(pendingCast.slot); say(`${pendingCast.name}: no se pudo lanzar.`, "#b8ab93"); pendingCast = null; }
  if (!dodgeConfirmed && now - dodgeSentAt > late + 100) { dodgeConfirmed = true; skillBar.dodgeStart(0, now); } // el servidor no la aceptó: la reconciliación te devuelve
  if (queued) {
    if (now - queued.at > QUEUE_MS + 200) queued = null;
    else if (skillBar.ready(queued.slot, now) && !pendingCast) { const s = queued.slot; queued = null; castSkill(s); }
  }
}
const auraGeo = new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2);
const AURA = { guard: 0x6fb4ff, rage: 0xff7a4a, aegis: 0xffd98a, tension: 0xf4f0a0 };
/** La diosa bendice a quien reza: rayo desde la estrella de la estatua, columna de luz, chispas y, si se transforma, alas de luz. */
function onBless(id: number, transformed: boolean) {
  const v = views.get(id); if (!v) return;
  lastBlessAt.set(id, performance.now());
  const pos = v.group.position.clone();
  fx.bless(pos, new THREE.Vector3(GODDESS_STATUE.x + 0.9, 7.4, GODDESS_STATUE.z + 0.4), transformed);
  setTimeout(() => views.get(id)?.player?.cast("Cheer"), 1500);
  if (transformed) {
    floatText(id, styleOf(v.state.look)?.title ?? "Bendecido", "note lvl");
    if (id === myId) { shake = Math.min(1, shake + 0.35); say("Tus habilidades han cambiado: mira la barra (1-2-3).", "#f0cf6a"); }
  } else floatText(id, "Bendición de la diosa", "note lvl");
}
const lastBlessAt = new Map<number, number>();
/** Cambio de clase o forma que llega por el snapshot: quién era y quién es ahora no coinciden. */
function onLookChange(id: number, look: LookSel) {
  // 15 s de margen: la forma nueva llega con el siguiente snapshot completo (inmediato, pero si el cliente
  // va justo de fotogramas puede cruzarse con alguna sacudida; confundirlo con otro cambio no daña nada)
  if (id === myId && performance.now() - formSentAt < 15000) return onAdminForm(look);
  const v = views.get(id); if (!v || v.state.dead) return;
  const p = v.group.position, color = lookColor(look);
  fx.beam(new THREE.Vector3(p.x, 6, p.z), new THREE.Vector3(p.x, 0.2, p.z), color, 0.12, 0.5);
  fx.ring(p.x, p.z, 1.8, color, 0.6);
  fx.ring(p.x, p.z, 1.1, 0xfff6da, 0.5, 0.2, 0.15);
}
// Ñ del administrador: la forma nueva llega en el snapshot y se anuncia por todo lo alto: columna de luz del
// color de la clase, ondas, chispas (alas si es una forma bendecida), destello de pantalla y su nombre.
const formEl = document.createElement("div"); formEl.id = "formbanner"; document.body.append(formEl);
let formTimer = 0;
function onAdminForm(look: LookSel) {
  const me = views.get(myId); if (!me) return;
  const cls = classOf(look[0])!, title = styleOf(look)?.title ?? cls.name, color = lookColor(look);
  fx.transform(me.group.position.clone(), color, isBlessed(look));
  screenFlash.flash(0.3);
  shake = Math.min(1, shake + 0.28);
  formEl.style.setProperty("--c", "#" + color.toString(16).padStart(6, "0"));
  formEl.innerHTML = `<small>${cls.name}</small><strong>${title}</strong>`;
  formEl.classList.remove("show"); void formEl.offsetWidth; formEl.classList.add("show");
  clearTimeout(formTimer); formTimer = window.setTimeout(() => formEl.classList.remove("show"), 2700);
  setTimeout(() => views.get(myId)?.player?.cast("Cheer"), 1200);
}
function castSkill(slot: number) {
  const me = views.get(myId), eq = equippedSkills(me?.state.look, invState?.skills ?? START_SKILLS())[slot];
  if (!joined || !me || me.state.dead || !eq) return;
  if (eq.rank < 1) { skillBar.deny(slot); say(`Aún no has aprendido ${eq.sk.name}. Apréndela en la ventana de habilidades (K).`, "#f2a08f"); return; }
  const sk = eq.sk;
  const now = performance.now(), deny = (why?: string) => { skillBar.deny(slot); if (why) say(why, "#f2a08f"); };
  if (!skillBar.ready(slot, now)) { // casi lista: se lanza sola al terminar la recarga (cola)
    if (skillBar.left(slot, now) < QUEUE_MS) { queued = { slot, at: now }; return; }
    return deny();
  }
  if (flying) return deny("Baja de la montura (R) para usar habilidades.");
  if (swimming) return deny("No puedes lanzar habilidades nadando.");
  const hostile = sk.kind === "strike" || sk.kind === "charge" || sk.kind === "aoe";
  const px = me.group.position.x, pz = me.group.position.z;
  if (hostile && inSafeZone(px, pz)) return deny("Dentro de la ciudad no se combate. Sal por una puerta.");
  if (sk.kind === "strike" || sk.kind === "charge") {
    const range = sk.range ?? PLAYER.range, near = (v: View) => !v.state.dead && Math.hypot(v.tx - px, v.tz - pz) <= range + 0.5;
    const t = targetId !== null ? views.get(targetId) : undefined;
    if (!(t && near(t)) && ![...views.values()].some(v => v.state.kind === "mob" && near(v))) return deny("No hay ningún enemigo a tu alcance.");
  }
  if (me.state.stun || myDodge) return deny();
  if (epic.busy) return deny("Estás conjurando: no te muevas o el conjuro se romperá.");
  if (castTime(sk) > 0) { // definitiva épica: el servidor empieza el conjuro (evento chant) y la lanza al acabar
    if (hostile && inSafeZone(px, pz)) return deny();
    send({ t: "skill", slot });
    return;
  }
  send({ t: "skill", slot });
  // optimista: animación y recarga ya; si el servidor no lo confirma (evento cast) a tiempo, se devuelve (frame → combatFrame)
  skillBar.start(slot, sk.cd * (passiveOf(me.state.look)?.cdMult ?? 1), now); // (eq.sk ya lleva el rango)
  me.player?.cast(sk.anim);
  pendingCast = { slot, at: now, name: sk.name };
}
function onCast(id: number, slot: number, k?: string, to?: number, chain?: number[]) {
  const v = views.get(id), base = k ? skillByKey(v?.state.look, k) : undefined;
  if (!v || !base) return;
  const sk = id === myId ? rankedSkill(base, invState?.skills?.ranks[k!] ?? 1) : base; // tu rango marca tu enfriamiento y alcance
  const cls = { color: lookColor(v.state.look) }, holy = isBlessed(v.state.look);
  const mine = id === myId && pendingCast?.slot === slot; // ya se animó al pulsar
  if (id === myId && pendingCast?.slot === slot) pendingCast = null;
  if (!mine) v.player?.cast(sk.anim);
  const x = v.tx, z = v.tz, t = to !== undefined ? views.get(to) : undefined;
  const ek = epicKey(sk);
  if (sk.kind === "aoe") envFx.area(sk, x, z); // quemaduras, escarcha, cráteres, flechas clavadas, hierba y muros
  else if (t && sk.kind === "strike") envFx.strike(sk, t.tx, t.tz, Math.min(0.35, 0.08 + Math.hypot(t.tx - x, t.tz - z) * 0.018));
  if (ek && ek !== "tornado") { // definitiva épica: su propia escena (world/epic.ts) en vez del efecto de siempre
    epic.release(id, sk, id === myId ? new THREE.Vector3(pred.x, 0, pred.z) : v.group.position.clone());
    if (id === myId) skillBar.start(slot, sk.cd * (passiveOf(v.state.look)?.cdMult ?? 1), performance.now());
    return;
  }
  if (ek) epic.release(id, sk, v.group.position.clone()); // el torbellino: el grito
  // efectos del elemento (world/spellFx.ts): desde donde se le ve ahora (tú: tu predicción, antes de recolocarte)
  const from = id === myId ? new THREE.Vector3(pred.x, 0, pred.z) : v.group.position.clone();
  const chestOf = (o: View) => new THREE.Vector3(o.group.position.x, chestY(o), o.group.position.z);
  const area = sk.kind === "aoe" ? [...views.values()].filter(o => o.wolf && !o.state.dead && Math.hypot(o.tx - x, o.tz - z) <= (sk.radius ?? 0)).map(o => o.group.position.clone()) : undefined;
  const drawn = spellFx.cast(sk, {
    from, land: new THREE.Vector3(x, 0, z), ry: t ? Math.atan2(t.group.position.x - from.x, t.group.position.z - from.z) : v.heading, char: v.player?.group,
    to: t ? chestOf(t) : undefined, chain: chain?.map(c => views.get(c)).filter((o): o is View => !!o).map(chestOf), area, color: cls.color, mage: v.state.look?.[0] === "mage",
  });
  if (id === myId) {
    skillBar.start(slot, sk.cd * (passiveOf(v.state.look)?.cdMult ?? 1), performance.now());
    if (to !== undefined) { setTarget(to, false, false); attacking = true; } // el servidor ya lo seleccionó y lo ataca
    if (sk.kind === "blink" || sk.kind === "charge") { fx.ring(pred.x, pred.z, 1.6, cls.color); resetPrediction(x, z); } // el servidor te movió: sin corrección suave
    if (t) charYaw = Math.atan2(t.tx - x, t.tz - z);
  }
  if (sk.kind === "aoe") { // (la onda del área la dibuja spellFx según el elemento)
    if (holy) { fx.ring(x, z, (sk.radius ?? 3) * 0.8, 0xfff6da, 0.6, 0.2, 0.12); fx.beam(new THREE.Vector3(x, 14, z), new THREE.Vector3(x, 0.2, z), cls.color, 0.9, 0.6); }
  } else if (sk.kind === "heal") { fx.ring(x, z, 1.8, 0x9fe6a0, 0.7); fx.ring(x, z, 1.1, 0xfff6da, 0.5, 0.2, 0.15); fx.beam(new THREE.Vector3(x, 10, z), new THREE.Vector3(x, 0.2, z), 0xfff6da, 0.5, 0.7); }
  else if (sk.kind === "blink" || sk.kind === "charge") fx.ring(x, z, 1.6, cls.color);
  else if (sk.kind === "buff") fx.ring(x, z, 2.2, sk.buff ? AURA[sk.buff] : cls.color, 0.6);
  if (t && sk.kind === "strike" && (sk.range ?? 0) > 4) {
    if (holy) { fx.beam(new THREE.Vector3(x, 1.5, z), new THREE.Vector3(t.tx, 1.1, t.tz), cls.color, 0.22, 0.4); fx.ring(t.tx, t.tz, 1.6, 0xfff6da, 0.35, 0.2, 0.05); }
    else if (!drawn) fx.bolt(new THREE.Vector3(x, 1.4, z), new THREE.Vector3(t.tx, 1.1, t.tz), cls.color);
  } else if (t && holy && sk.kind === "strike") { fx.beam(new THREE.Vector3(t.tx, 9, t.tz), new THREE.Vector3(t.tx, 0.2, t.tz), cls.color, 0.5, 0.45); fx.ring(t.tx, t.tz, 1.8, cls.color, 0.4); }
  else if (t && sk.kind !== "aoe" && !drawn) fx.ring(t.tx, t.tz, 1.1, 0xefe6d0, 0.25);
}

// Salto: visual y validado por el servidor (que lo difunde a los demás).
const JUMP_V = 7.5, GRAVITY = 22, JUMP_TIME = (2 * JUMP_V) / GRAVITY;
function jump() {
  const me = views.get(myId);
  if (!joined || !me || me.state.dead || me.jumpT >= 0 || swimming) return;
  me.jumpT = 0; me.player?.jump();
  send({ t: "jump" });
}

// Montura (R): el servidor valida el estado, la altura y la velocidad. `flying` = montado; solo la escoba sube.
let flying = false, swimming = false; // swimming: en el agua (misma regla que el servidor: inWater)
const mountIdOf = (st?: EntityState) => st?.mount ?? mountOf(st?.look); // la ganada (el dragón) o la de la clase
const myMount = () => MOUNTS[mountIdOf(views.get(myId)?.state)];
const airborne = () => flying && myMount().flies;
/** R: en la barca, bajar; en el agua (o junto a ella) y con barca, subir; si no, la montura de siempre. */
function pressR() {
  const me = views.get(myId);
  if (!joined || !me || me.state.dead) return;
  if (me.state.boat) { cancelDest(true); send({ t: "boat", on: false }); return; }
  const has = invState?.mounts?.some(m => isBoat(m));
  if (has && (swimming || nearWater(pred.x, pred.z, 4.5))) { if (flying) toggleBroom(); cancelDest(true); attacking = false; send({ t: "boat", on: true }); return; }
  if (swimming) { say(has ? "Tu barca no cabe aquí." : "No tienes barca: la carpintera de ribera de Puerto Escama las vende.", "#f2a08f"); return; }
  toggleBroom();
}
function nearWater(x: number, z: number, r: number) {
  for (let d = 0.75; d <= r; d += 0.75) for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; if (inWater(x + Math.cos(a) * d, z + Math.sin(a) * d)) return true; }
  return false;
}
// ---- Viajes: portales y la escalera de la Bocamina ----
const travelEl = document.createElement("div"); travelEl.id = "travelfade"; travelEl.innerHTML = "<span></span>"; document.body.append(travelEl);
function onTravel(id: number, gateId: string) {
  const g = gateOf(gateId), v = views.get(id);
  if (!g) return;
  if (v && id !== myId) { fx.ring(v.group.position.x, v.group.position.z, 1.6, g.color, 0.6); return; }
  if (id !== myId) return;
  cancelDest(false); keys.clear(); attacking = false; if (targetId !== null) setTarget(null);
  resetPrediction(g.dest.x, g.dest.z); charYaw = g.dest.ry; cam.yaw = g.dest.ry;
  pred.y = Math.max(g.dest.y ?? 0, airborne() ? (g.dest.y ?? 0) + FLY.minY : 0);
  travelEl.style.background = g.kind !== "stairs" ? `radial-gradient(circle, #${new THREE.Color(g.color).lerp(new THREE.Color(0xffffff), 0.5).getHexString()} 0%, #${new THREE.Color(g.color).multiplyScalar(0.35).getHexString()} 75%)` : "#000";
  travelEl.querySelector("span")!.textContent = g.to[0]!.toUpperCase() + g.to.slice(1);
  travelEl.classList.remove("on"); void travelEl.offsetWidth; travelEl.classList.add("on");
  combatSound.play(g.kind === "portal" ? "whoosh" : "whoosh", g.dest.x, 1.5, g.dest.z, true, g.kind === "portal" ? 1.2 : 0.6);
  say(g.kind === "portal" ? `Cruzas el portal: llegas a ${g.to}.` : g.id === "mine_down" ? "Bajas la escalera de la Bocamina hacia Forjahonda." : "Subes la escalera hasta la superficie.", "#bfe6ff");
}
function toggleBroom() {
  const me = views.get(myId);
  if (!joined || !me || me.state.dead || swimming) return;
  flying = !flying;
  cancelDest(true); attacking = false; // el servidor también suelta el objetivo al montar
  if (flying) { me.jumpT = -1; if (myMount().flies) pred.y = Math.max(pred.y, 0.2); }
  send({ t: "mount", on: flying });
}

// Predicción local: el personaje propio se mueve al instante con las mismas reglas que el servidor.
// Reconciliación: la posición del servidor llega con una latencia de retraso.
// - Mientras te mueves, se compara con el camino que predijimos (historial `hist`, ~1,5 s): el servidor va por detrás
//   sobre ese camino, así que solo se corrige si se sale de él más de DIVERGE (otra colisión, un empujón...). Antes se
//   comparaba con la posición predicha en (llegada − rtt − medio tick): un rtt medido de más o de menos desplazaba la
//   comparación ±velocidad·error, y corregirlo empujaba al andar y tiraba varios pasos hacia atrás al parar.
// - Quieto, se va suavemente a la posición del servidor cuando el servidor también se ha parado (dos snapshots iguales)
//   o tras STILL_WAIT ms: como mucho un ajuste de unos centímetros, nunca hacia atrás varios pasos.
// La corrección se reparte (`corr`); al aplicarla se desplaza también el historial para no corregir dos veces.
const pred = { x: 0, z: 0, y: 0, ready: false };
const sent = { dx: 0, dz: 0, dy: 0, ry: 0, at: 0 };
const hist: { t: number; x: number; z: number }[] = []; // ~1,5 s de posiciones predichas
const corr = { x: 0, z: 0 }; // error pendiente de repartir
const corrStep = { x: 0, z: 0 }; // lo que movió la corrección en este fotograma (no cuenta como andar)
const HIST_MS = 1500, SNAP_DIST = 12, DIVERGE = 2.5, STILL_WAIT = 1000;
let selfMoving = false, stillSince = 0; // te mueves tú (teclas, clic o persecución) y desde cuándo estás quieto
let lastSrv: { x: number; z: number } | null = null; // posición del snapshot anterior (¿se ha parado el servidor?)
let shipNow: ShipPose[] | null = null, myShip = -1; // barcos de línea en el último fotograma y en cuál vas (-1 ninguno)
/** Punto del camino reciente (historial) más cercano a (x, z) y su distancia: no depende de medir bien el rtt. */
function histNearest(x: number, z: number) {
  let best = { d: Infinity, x: pred.x, z: pred.z };
  for (let i = 0; i < hist.length; i++) {
    const a = hist[i]!, b = hist[i + 1] ?? a;
    const sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz;
    const k = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / l2)) : 0;
    const qx = a.x + sx * k, qz = a.z + sz * k, d = Math.hypot(x - qx, z - qz);
    if (d < best.d) best = { d, x: qx, z: qz };
  }
  return best;
}
function reconcile(srv: EntityState, arrive: number, st: number) {
  if (!pred.ready) return;
  // a bordo de un barco de línea: la posición del servidor (en el barco de su tick) se lleva al barco de ahora, y
  // todo lo demás se compara así, en el marco del barco (si no, la diferencia de hora haría corregir sin parar)
  let e = srv;
  if (shipNow && !srv.boat && (srv.y ?? 0) <= 1.5) {
    const sp = shipPoses(st), k = aboardShip(sp, srv.x, srv.z, 0.05);
    if (k >= 0) { const [x, z] = carryPoint(sp[k]!, shipNow[k]!, srv.x, srv.z); e = { ...srv, x, z }; }
  }
  const srvStill = !!lastSrv && Math.abs(e.x - lastSrv.x) < 1e-3 && Math.abs(e.z - lastSrv.z) < 1e-3;
  lastSrv = { x: e.x, z: e.z };
  // andando: contra el camino reciente (el servidor va por detrás en él); quieto: contra donde estás
  const p = selfMoving && hist.length ? histNearest(e.x, e.z) : undefined;
  const ex = e.x - (p ?? pred).x, ez = e.z - (p ?? pred).z, err = Math.hypot(ex, ez);
  if (err > SNAP_DIST) { // reaparición o corrección grande: salto directo
    pred.x = e.x; pred.z = e.z; pred.y = e.y ?? 0; hist.length = 0; corr.x = corr.z = 0; cancelDest(false);
    return;
  }
  if (selfMoving) {
    if (!p) return; // historial vacío (recién reiniciado): esperar
        if (err <= DIVERGE) return;
    if (err > DIVERGE + 0.5) { // destello o carga (el servidor te movió varios metros): de golpe, sin verse deslizar
      pred.x += ex; pred.z += ez; for (const h of hist) { h.x += ex; h.z += ez; }
      corr.x = corr.z = 0;
    } else { corr.x = ex; corr.z = ez; } // el error total que queda: sustituye al pendiente (lo ya aplicado está en el historial)
    return;
  }
  // quieto: hacia donde está el servidor, cuando él también se ha parado (o tras un rato, si te mueve él)
  if (!srvStill && arrive - stillSince < STILL_WAIT) return;
  if (err < 0.01) { corr.x = corr.z = 0; return; }
  if (err > 3) { pred.x = e.x; pred.z = e.z; hist.length = 0; corr.x = corr.z = 0; return; } // te movió el servidor: de golpe
  corr.x = ex; corr.z = ez;
}
/** Tras un salto que decide el servidor (destello, carga): el historial ya no sirve. */
function resetPrediction(x: number, z: number) {
  pred.x = x; pred.z = z; hist.length = 0; corr.x = corr.z = 0;
}
function control(dt: number, me: View, now: number) {
  const k = (c: string) => (keys.has(c) ? 1 : 0);
  const alive = joined && !me.state.dead && !typing() && !praying;
  let fwd = 0, side = 0, dy = 0;
  if (alive) {
    // los dos botones del ratón a la vez: avanzar hacia donde mira la cámara
    fwd = Math.min(1, k("KeyW") + k("ArrowUp") + (lmb && rmb ? 1 : 0)) - Math.min(1, k("KeyS") + k("ArrowDown"));
    side = Math.min(1, k("KeyD") + k("ArrowRight")) - Math.min(1, k("KeyA") + k("ArrowLeft"));
    if (airborne()) dy = k("Space") - Math.min(1, k("ShiftLeft") + k("ShiftRight") + k("KeyC"));
  }
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -fz, rz = fx; // adelante y derecha de la cámara
  let dx = fx * fwd + rx * side, dz = fz * fwd + rz * side;
  const len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; }
  // la mirada solo manda la altura mientras la diriges con el ratón (botón derecho o ratón bloqueado con V), respecto a
  // la inclinación que tenía la cámara al empezar: así con la cámara baja W ya no sube sin parar (la cámara sube contigo)
  const steer = airborne() && (rmb || mouseLocked);
  if (steer && flyRef === null) flyRef = cam.pitch; else if (!steer) flyRef = null;
  if (airborne() && fwd !== 0 && flyRef !== null) {
    const raw = Math.max(-1.2, Math.min(1.2, (flyRef - cam.pitch) * 1.6)), a = Math.abs(raw) < 0.12 ? 0 : raw - Math.sign(raw) * 0.12; // zona muerta: recto
    const c = Math.cos(a);
    dx = fx * fwd * c + rx * side; dz = fz * fwd * c + rz * side;
    const l2 = Math.hypot(dx, dz); if (l2 > 1) { dx /= l2; dz /= l2; }
    dy = Math.max(-1, Math.min(1, dy + fwd * Math.sin(a) * (PLAYER.speed * FLY.speedMult) / FLY.vSpeed));
    dy = Math.round(dy * 20) / 20;
  }
  const manual = len > 0; // teclas (o los dos botones): mandan sobre el clic y la persecución
  const stunned = !!me.state.stun; // aturdido: el servidor no te mueve; tampoco la predicción (se corrige hacia él)
  const rolling = !!myDodge && pred.ready; // rodada: la curva manda sobre las teclas (igual que en el servidor)
  if (manual && !stunned && !rolling) charYaw = Math.atan2(fx * fwd + rx * side, fz * fwd + rz * side); // el personaje mira hacia donde se mueve
  if (stunned) cancelDest(false);
  if (manual || me.state.dead) dest = null; // el servidor también lo olvida: la entrada manual pone su destino donde está

  const boat = me.state.dead ? undefined : me.state.boat; // navegando: la barca no sube a tierra (misma regla que el servidor)
  // barco de línea: si ibas en su cubierta, te lleva (a ti, tu camino reciente, tu destino y la última posición del
  // servidor), como hace el servidor al principio de cada tick
  const sp0 = shipNow, sp1 = shipPoses(shipClock(now)); shipNow = sp1;
  const deckable = !boat && !me.state.dead && !(flying && myMount().flies) && pred.y <= 1.5;
  myShip = -1;
  if (pred.ready && deckable && sp0) {
    const k = aboardShip(sp0, pred.x, pred.z, 0.05);
    if (k >= 0) {
      const a = sp0[k]!, b = sp1[k]!, on = (x: number, z: number) => aboardShip([a], x, z, 0.3) >= 0;
      [pred.x, pred.z] = carryPoint(a, b, pred.x, pred.z);
      for (const h of hist) if (on(h.x, h.z)) [h.x, h.z] = carryPoint(a, b, h.x, h.z);
      if (dest && on(dest.x, dest.z)) [dest.x, dest.z] = carryPoint(a, b, dest.x, dest.z);
      if (lastSrv && on(lastSrv.x, lastSrv.z)) [lastSrv.x, lastSrv.z] = carryPoint(a, b, lastSrv.x, lastSrv.z);
      const turn = shipTurn(a, b); charYaw += turn; cam.yaw += turn; // la cámara gira con el barco (como en tierra firme)
    }
  }
  if (pred.ready && deckable) myShip = aboardShip(sp1, pred.x, pred.z);
  swimming = pred.ready && !boat && !me.state.dead && !(flying && myMount().flies) && pred.y <= 0.5 && !me.state.pose && inWater(pred.x, pred.z) && myShip < 0;
  if (swimming && flying) flying = false; // la montura de tierra se queda en la orilla
  let auto = false; // movimiento sin teclas: ir al punto del clic o perseguir al objetivo
  if (pred.ready) {
    const bx0 = pred.x, bz0 = pred.z;
    const speed = PLAYER.speed * (boat ? MOUNTS[boat].speedMult : flying ? myMount().speedMult : (passiveOf(me.state.look)?.speed ?? 1) * (me.state.buff ? BUFFS[me.state.buff].speed ?? 1 : 1)) * (swimming ? SWIM.speedMult : 1);
    if (rolling) {
      const r = myDodge!, t1 = Math.min(DODGE.dur, r.t + dt);
      [pred.x, pred.z] = dodgeStep(pred.x, pred.z, r.dx, r.dz, r.t, t1, pred.y);
      r.t = t1; if (t1 >= DODGE.dur) myDodge = null;
    } else if (!stunned) { pred.x += dx * speed * dt; pred.z += dz * speed * dt; }
    if (!manual && alive && !stunned && !rolling) {
      // destino del clic, o el objetivo si lo atacas y aún no está a tiro (como el servidor: alcance de la clase × 0,9)
      let gx = 0, gz = 0, stop = 0, go = false;
      const tv = attacking && targetId !== null ? views.get(targetId) : undefined;
      if (dest) { gx = dest.x; gz = dest.z; go = true; }
      else if (tv && !tv.state.dead && !flying && !swimming) {
        gx = tv.tx; gz = tv.tz; stop = ((me.state.look && classOf(me.state.look[0])?.range) || PLAYER.range) * 0.9;
        if (Math.hypot(gx - pred.x, gz - pred.z) > stop) go = true;
        else charYaw = Math.atan2(gx - pred.x, gz - pred.z); // ya a tiro: quieto mirándolo
      }
      if (go) {
        const ox = gx - pred.x, oz = gz - pred.z, d = Math.hypot(ox, oz);
        if (dest && d < 0.05) dest = null; // has llegado
        else {
          const step = Math.min(speed * dt, Math.max(0, d - stop) + (stop ? 0.05 : 0));
          const bx = pred.x, bz = pred.z;
          pred.x += (ox / d) * step; pred.z += (oz / d) * step;
          [pred.x, pred.z] = resolveCollisions(pred.x, pred.z, 0.4, pred.y);
          charYaw = Math.atan2(ox, oz); auto = true;
          // atascado contra un muro: se abandona el destino (y se avisa al servidor para que pare también)
          if (dest && Math.hypot(pred.x - bx, pred.z - bz) < step * 0.25) { if ((destStuck += dt) > 0.6) cancelDest(true); } else destStuck = 0;
        }
      }
    }
    if (airborne()) {
      pred.y = clampFlyY(pred.x, pred.z, Math.max(FLY.minY, Math.min(FLY.maxY, pred.y + dy * FLY.vSpeed * dt)));
      // sin subir ni bajar, la altura se acerca a la del servidor (un tirón o una pestaña en segundo plano las separan)
      const sy = me.state.y ?? 0;
      if (dy === 0 && sent.dy === 0 && me.state.fly && Math.abs(sy - pred.y) > 0.3) pred.y += (sy - pred.y) * Math.min(1, dt * 3);
    }
    else pred.y = Math.max(0, pred.y - FLY.fallSpeed * dt);
    // ¿te mueves tú? (si no, la reconciliación espera a que el servidor también se pare)
    const moved = (manual && !stunned) || auto || rolling;
    if (selfMoving && !moved) stillSince = now;
    selfMoving = moved;
    // corrección del servidor repartida en ~200–250 ms; el historial se desplaza igual para no volver a corregirla
    const ck = Math.min(1, dt * (moved ? 8 : 10)), cx = corr.x * ck, cz = corr.z * ck;
    corrStep.x = cx; corrStep.z = cz;
    if (cx || cz) { corr.x -= cx; corr.z -= cz; pred.x += cx; pred.z += cz; for (const h of hist) { h.x += cx; h.z += cz; } }
    if (me.state.pose && !manual && !auto) { pred.x = me.tx; pred.z = me.tz; corr.x = corr.z = 0; } // descansando (sobre el banco): manda el servidor
    else [pred.x, pred.z] = resolveCollisions(pred.x, pred.z, 0.4, pred.y);
    if (deckable) { // en cubierta: palos, toldilla y, navegando, la borda (como el servidor)
      const s2 = myShip >= 0 ? myShip : aboardShip(sp1, pred.x, pred.z);
      if (s2 >= 0) [pred.x, pred.z] = shipConstrain(sp1[s2]!, pred.x, pred.z);
      myShip = aboardShip(sp1, pred.x, pred.z);
    }
    if (boat && !boatFits(BOAT_BOW[boat], BOAT_BEAM[boat], pred.x, pred.z, charYaw)) {
      // la barca no sube a tierra: se deshace el paso (no la corrección del servidor). Si ni el punto de partida es agua
      // (recién subido desde el muelle: el servidor la ha llevado al agua), se va directa a donde dice el servidor.
      if (inWater(bx0 + corrStep.x, bz0 + corrStep.z)) { pred.x = bx0 + corrStep.x; pred.z = bz0 + corrStep.z; }
      else { pred.x = me.tx; pred.z = me.tz; hist.length = 0; corr.x = corr.z = 0; }
      if (dest) cancelDest(true);
    }
    hist.push({ t: now, x: pred.x, z: pred.z });
    while (hist.length > 2 && hist[0]!.t < now - HIST_MS) hist.shift();
  }

  // Enviar la intención al servidor: al cambiar (máx. 20/s) y como latido mientras hay movimiento.
  // El clic y la persecución no mandan "input" (eso los cancelaría en el servidor): ya van con moveTo / attack.
  const changed = Math.abs(dx - sent.dx) > 0.01 || Math.abs(dz - sent.dz) > 0.01 || dy !== sent.dy || (manual && Math.abs(angDiff(charYaw, sent.ry)) > 0.03);
  const since = now - sent.at;
  const stop = changed && dx === 0 && dz === 0 && dy === 0; // soltar: se avisa ya (si espera, el servidor anda de más)
  if (joined && ((changed && (since > 50 || stop)) || ((manual || dy !== 0) && since > 200))) {
    sent.dx = dx; sent.dz = dz; sent.dy = dy; sent.ry = charYaw; sent.at = now;
    send({ t: "input", dx: +dx.toFixed(3), dz: +dz.toFixed(3), ry: +charYaw.toFixed(2), dy });
  }
  return manual || auto;
}

// ---- Bucle ----
// Ocho luces puntuales reales siempre visibles; las de farolas, salas, catedral... se reparten entre ellas
// (world/lightBudget.ts): el número no cambia nunca y los materiales no se recompilan al anochecer ni al entrar en una sala.
const lightBudget = createLightBudget(scene);
const adaptiveRes = createAdaptiveRes(renderer); // menos resolución interna si los fotogramas van lentos de forma sostenida
let lastFrameAt = 0;
const clock = new THREE.Clock();
let mySpeed = 0;
// ?debug en la URL: lectura (solo lectura) de la predicción propia para pruebas automáticas
if (new URLSearchParams(location.search).has("debug")) {
  (window as unknown as { __dbg: unknown }).__dbg = () => {
    const me = views.get(myId);
    return { x: pred.x, z: pred.z, sx: me?.tx, sz: me?.tz, speed: mySpeed, moving: selfMoving, rtt, joined, rolling: !!myDodge, dodgeReady: skillBar.dodgeReady(performance.now()), target: targetId, attacking, teles: lastTeles };
  };
  /** Cámara para capturas: ángulo respecto a hacia dónde mira tu personaje (rad), inclinación y distancia. */
  (window as unknown as { __me: unknown }).__me = () => views.get(myId);
  (window as unknown as { __scene: unknown }).__scene = scene;
  (window as unknown as { __renderer: unknown }).__renderer = renderer; // renderer.info: llamadas y triángulos por fotograma
  (window as unknown as { __cull: unknown }).__cull = cullStats; // personajes en la escena y cuántos se dibujan
  (window as unknown as { __lights: unknown }).__lights = lightBudget.stats; // luces reales, virtuales y en uso
  (window as unknown as { __res: unknown }).__res = () => adaptiveRes.scale; // fracción de la resolución máxima en uso
  (window as unknown as { __envFx: unknown }).__envFx = envFx; // probar agujeros y marcas sin lanzar la habilidad
  (window as unknown as { __grass: unknown }).__grass = grass;
  (window as unknown as { __snow: unknown }).__snow = SNOW_COVER; // __snow.value = 1: todo nevado al instante
  (window as unknown as { __weather: unknown }).__weather = weather; // __weather.start("snow", 240)
  // __char(clase, estilo, dx, dz): un personaje de muestra junto al tuyo (comparar aspectos sin entrar con cada uno)
  (window as unknown as { __char: unknown }).__char = (cls: string, style = 0, dx = 0, dz = 2) => {
    const c = new Character(playerLook([cls as LookSel[0], style, 0])); c.group.position.set(pred.x + dx, 0, pred.z + dz); scene.add(c.group); dbgChars.push(c); return c;
  };
  // __epic("divine_sword" | "ecatombe" | "yggdrasil" | ..., segundos): conjuro y golpe de una definitiva épica sin servidor
  (window as unknown as { __epic: unknown }).__epic = (key: string, dur = 5, ax = 0, az = 12) => {
    const sk = [...Object.values(ULTIMATES), ...Object.values(ALT_ULTIMATES).flat()].find(u => epicKey(u) === key); if (!sk) return "no existe";
    const me = views.get(myId); if (!me) return "sin personaje";
    const x = pred.x, z = pred.z;
    epic.chant(myId, sk, dur, x, z, me.rot.rotation.y, [x + ax, z + az]);
    if (dur > 0) setTimeout(() => epic.release(myId, sk, new THREE.Vector3(pred.x, 0, pred.z)), dur * 1000);
    return sk.name;
  };
  // en máquinas lentas (dt limitado a 0,1 s): suelta a mano y adelanta la escena `sec` segundos
  (window as unknown as { __epicRelease: unknown }).__epicRelease = (key: string) => { const sk = [...Object.values(ULTIMATES), ...Object.values(ALT_ULTIMATES).flat()].find(u => epicKey(u) === key); if (sk) epic.release(myId, sk, new THREE.Vector3(pred.x, 0, pred.z)); };
  (window as unknown as { __epicStep: unknown }).__epicStep = (sec: number) => { for (let t = 0; t < sec; t += 0.05) { epic.update(0.05); epic.camera(0.05); } };
  (window as unknown as { __cam: unknown }).__cam = (rel: number, pitch: number, dist: number) => { cam.yaw = (views.get(myId)?.heading ?? 0) + rel; cam.pitch = pitch; cam.dist = dist; };
  /** Prueba visual del cambio de forma del administrador (Ñ): fuerza su anuncio sin esperarlo del snapshot. */
  (window as unknown as { __form: unknown }).__form = (look: LookSel) => onAdminForm(look);
}
const camTarget = new THREE.Vector3(0, 3, 0);
function frame() {
  const dt = Math.min(0.1, clock.getDelta()), now = performance.now(), t = clock.elapsedTime;
  if (lastFrameAt) adaptiveRes.update((now - lastFrameAt) / 1000);
  lastFrameAt = now;
  const me = views.get(myId);
  const moving = me ? control(dt, me, now) : false;
  const rt = renderTime(now), errDecay = Math.exp(-dt * 10);
  const spRT = shipPoses(rt), spNow = shipNow ?? shipPoses(shipClock(now)); // barcos en la hora de los demás y en la tuya

  for (const v of views.values()) {
    let px = v.group.position.x, pz = v.group.position.z;
    if (v === me) { px += corrStep.x; pz += corrStep.z; corrStep.x = corrStep.z = 0; } // la corrección no anima a andar
    if (v === me && pred.ready) { v.group.position.x = pred.x; v.group.position.z = pred.z; }
    else { // los demás: interpolados en el pasado (ver sampleAt)
      sampleAt(v.samples, rt); v.ex *= errDecay; v.ez *= errDecay;
      // a bordo de un barco de línea: se le dibuja en el barco que ves tú (él va 100 ms en el pasado; el barco, no)
      v.onShip = -1;
      if (v.player && !v.state.dead && !v.state.boat && (v.state.y ?? 0) <= 1.5 && !(v.state.fly && MOUNTS[mountIdOf(v.state)].flies)) {
        const k = aboardShip(spRT, ip.x, ip.z, 0.05);
        if (k >= 0) { [ip.x, ip.z] = carryPoint(spRT[k]!, spNow[k]!, ip.x, ip.z); ip.ry += shipTurn(spRT[k]!, spNow[k]!); v.onShip = k; }
      }
      v.group.position.x = ip.x + v.ex; v.group.position.z = ip.z + v.ez; v.iry = ip.ry;
    }
    const speed = Math.hypot(v.group.position.x - px, v.group.position.z - pz) / Math.max(dt, 1e-3);
    if (v === me && v.state.pose && !moving) charYaw = v.state.ry; // sentado: mira hacia donde mira el banco
    if (v === me && v.state.act && !moving) charYaw = v.state.ry; // en faena: mira al recurso (el servidor lo orienta al empezar)
    if (!v.state.dead) v.heading = v === me ? charYaw : v.iry;
    v.player?.setPose(v.state.dead ? null : v.state.pose ?? (v.state.boat && v.state.boat !== "carrack" ? "chair" : null)); // en el bote y el velero, sentado
    const sw = v.player ? (v === me ? swimming : !!v.state.swim) && !v.state.dead : false;
    if (v.player) {
      v.player.setSwimming(sw); v.sw = (v.sw ?? 0) + ((sw ? 1 : 0) - (v.sw ?? 0)) * Math.min(1, dt * 4);
      swimFx.track(v.state.id, v.group.position.x, v.group.position.z, speed, sw, dt, camera.position.distanceTo(v.group.position));
      swimFx.collar(v.state.id, v.group.position.x, v.group.position.z, sw, speed, t);
    }
    const turn = angDiff(v.rot.rotation.y, v.heading);
    v.rot.rotation.y += turn * Math.min(1, dt * 14);
    // altura: vuelo en escoba (o caída al desmontar) más el arco del salto
    const fly = v === me ? flying : !!v.state.fly;
    const wantAlt = v === me ? pred.y : v.state.y ?? 0;
    const altBefore = v.alt;
    v.alt = v === me ? wantAlt : v.alt + (wantAlt - v.alt) * Math.min(1, dt * 12);
    const vy = (v.alt - altBefore) / Math.max(dt, 1e-3); // velocidad vertical: el personaje se inclina al picar o ascender
    if (v === me) mySpeed = fly ? Math.hypot(speed, vy) : speed;
    let hop = 0;
    if (v.jumpT >= 0) {
      v.jumpT += dt;
      if (v.jumpT >= JUMP_TIME) v.jumpT = -1;
      else hop = JUMP_V * v.jumpT - 0.5 * GRAVITY * v.jumpT * v.jumpT;
    }
    // cubierta del barco de línea: se sube con el barco (y su vaivén); al cruzar la pasarela, suave
    const shipK = v === me ? myShip : v.onShip ?? -1;
    v.deck = (v.deck ?? 0) + ((shipK >= 0 ? SHIP.deckY + ships.bob(shipK) : 0) - (v.deck ?? 0)) * Math.min(1, dt * 10);
    if (v.deck < 0.002) v.deck = 0;
    // agujeros del suelo (Terremoto, meteoros...): quien va a pie baja al fondo, suave
    const hole = v.alt < 0.3 && !v.deck ? envFx.groundAt(v.group.position.x, v.group.position.z) : 0;
    v.hole = (v.hole ?? 0) + (hole - (v.hole ?? 0)) * Math.min(1, dt * 12);
    v.rot.position.y = v.alt + hop + v.deck + (v.sink ?? 0) + v.hole;
    const wd = (v.sw ?? 0) * 1.1 - v.deck;
    v.bars.position.y = v.barsY + v.alt + (v.seatY ?? 0) - wd;
    if (v.label && !v.dragon) v.label.position.y = 2.9 + v.alt + (v.seatY ?? 0) - wd;
    if (v.bubble?.visible) {
      // se ve a través de paredes: solo de cerca, para no llenar la pantalla de bocadillos lejanos
      v.bubble.update(dt, camera.position.distanceTo(v.group.position) < 45);
      v.bubble.sprite.position.y = 3.2 + v.alt + (v.seatY ?? 0) - wd;
    }
    if (v.player) {
      // Montar. Escoba: llega girando desde atrás y el personaje salta sobre ella; al bajar sale disparada.
      // Caballo, cabra o pantera: aparece de un salto bajo el jinete con una nube de polvo y al bajar se desvanece.
      const mid = mountIdOf(v.state), air = MOUNTS[mid].flies, mPrev = v.mount ?? (fly ? 1 : 0);
      const dragonMount = mid === "dragon"; // el dragón tarda más: baja en picado al montar y remonta al desmontar
      const m = Math.max(0, Math.min(1, mPrev + (fly ? dt / (dragonMount ? 1.7 : air ? 0.65 : 0.45) : -dt / (dragonMount ? 1.4 : 0.4))));
      v.mount = m;
      if (fly && mPrev === 0 && !air) { fx.ring(v.group.position.x, v.group.position.z, 2.2, 0xcbb894, 0.5); fx.ring(v.group.position.x, v.group.position.z, 1.3, 0xefe6d0, 0.4, 0.14, 0.08); }
      // velocidad de giro suavizada (positiva a la izquierda)
      const dh = v.prevHeading === undefined ? 0 : angDiff(v.prevHeading, v.rot.rotation.y); v.prevHeading = v.rot.rotation.y;
      v.turnRate = (v.turnRate ?? 0) + (dh / Math.max(dt, 1e-3) - (v.turnRate ?? 0)) * Math.min(1, dt * 8);
      if (m > 0 && v.steedId !== mid) {
        if (v.steed) { v.rot.remove(v.steed.group); v.saddle?.dispose(); v.saddle = undefined; if (v.steed instanceof Steed || v.steed instanceof Dragon) v.steed.dispose(); }
        v.steed = mid === "broom" ? new Broom() : mid === "dragon" ? new Dragon(DRAGON_MOUNT_SCALE, { shadow: true }) : new Steed(isBoat(mid) ? "horse" : mid); v.steedId = mid; v.rot.add(v.steed.group);
        if (v.steed instanceof Dragon) { v.saddle = new DragonSaddle(v.steed); wireDragon(v.steed, () => v === views.get(myId) ? "own" : "other"); }
      }
      let seatY = 0, seatX = 0, seatZ = 0, tiltX = 0, tiltZ = 0;
      if (v.steed) {
        const b = v.steed.group; b.visible = m > 0;
        if (m > 0 && v.steed instanceof Broom) {
          v.steed.update(t, Math.max(Math.min(1, speed / (PLAYER.speed * FLY.speedMult)), fly ? 1 - m : 0), v.turnRate);
          if (fly) {
            const q = m - 1, e = 1 + 2.70158 * q * q * q + 1.70158 * q * q; // se pasa un poco y vuelve
            b.position.set(0, 0.42 - (1 - e) * 0.9, -(1 - e) * 3.2);
            b.rotation.x = 0; b.rotation.z += (1 - e) * Math.PI * 4;
            b.scale.setScalar(0.25 + 0.75 * Math.min(1, e));
          } else {
            const k = 1 - m;
            b.position.set(0, 0.42 + k * 1.2, k * k * 4);
            b.rotation.x = -k * 0.6; b.scale.setScalar(Math.max(0.01, m));
          }
        } else if (m > 0 && v.steed instanceof Dragon) {
          // dragón: al montar baja en picado desde el cielo (con rugido y polvo al posarse) y el jinete salta a la silla;
          // al desmontar el jinete salta y el dragón remonta el vuelo hasta perderse de vista
          const d = v.steed, sd = v.saddle, K = DRAGON_MOUNT_SCALE, sm = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
          if (fly) { v.dAlt = v.alt; if (mPrev === 0) d.roar(); } else if (v.dAlt === undefined) v.dAlt = v.alt;
          const hopK = sm((m - 0.7) / 0.3); // 0 el jinete en el suelo · 1 sentado en la silla
          // con el dragón, la altura mínima de vuelo (FLY.minY) es estar posado: se dibuja en el suelo, y mientras llega
          // el jinete se queda de pie (antes flotaba a 1,4 m esperando al dragón)
          const lift = Math.max(0, v.alt - FLY.minY);
          if (fly) v.rot.position.y = lift * hopK;
          let oy = 0, oz = 0, pitch = 0, sc = 1;
          if (fly && m < 0.7) { const u = 1 - m / 0.7; oy = u * u * 34; oz = -u * u * 22; pitch = u * 0.8; }
          else if (!fly) { const u = 1 - m; oy = Math.max(0, v.dAlt - v.alt) + u * u * 40 + u * 2; oz = u * u * 30; pitch = -u * 0.7; sc = sm(m / 0.2); }
          if (fly && mPrev < 0.7 && m >= 0.7) { const p = v.group.position; fx.ring(p.x, p.z, 5.5, 0xbfae8c, 0.7); fx.ring(p.x, p.z, 3.2, 0xefe6d0, 0.5, 0.14, 0.08); }
          const diving = fly && m < 0.7, leaving = !fly;
          d.update(dt, { speed: diving ? 14 : leaving ? 10 : speed, climb: leaving ? 9 : fly ? vy : 0, turn: v.turnRate, grounded: fly && m >= 0.7 && lift < 0.4 && speed < 1 });
          sd?.update(dt, t, speed);
          b.scale.setScalar(Math.max(0.01, sc) * K); b.position.set(0, oy, oz - (sd?.seatZ ?? d.seatZ)); b.rotation.set(pitch, 0, 0); b.updateMatrix();
          // el jinete sigue al lomo: sube y baja con el aleteo, se ladea y cabecea con el dragón
          const p = fv3.set(0, (sd?.seat ?? d.seat) / K, (sd?.seatZ ?? d.seatZ) / K).applyMatrix4(d.body.matrix).applyMatrix4(b.matrix);
          const hop = Math.sin(Math.PI * hopK) * 0.7;
          tiltZ = d.body.rotation.z * hopK; tiltX = (pitch * 0.7 + Math.sin(d.body.position.y * 6) * 0.02) * hopK;
          seatX = p.x * hopK; seatZ = p.z * hopK; seatY = (p.y - 0.42) * hopK + hop;
        } else if (m > 0 && v.steed instanceof Steed) {
          v.steed.update(dt, fly ? speed : 0, v.turnRate);
          const q = m - 1, e = fly ? 1 + 2.70158 * q * q * q + 1.70158 * q * q : m; // crece con un pequeño rebote
          b.scale.setScalar(Math.max(0.01, e)); b.position.set(0, 0, 0);
          seatY = (v.steed.seat - 0.42 + v.steed.bob) * Math.min(1, m * 1.3) + (fly ? Math.sin(Math.PI * m) * 0.6 : 0); // salta a la silla
        }
      }
      // barca: el modelo va con el giro del personaje; el jinete, sentado en su banco (de pie al timón de la carabela)
      const bid = v.state.dead ? undefined : v.state.boat;
      if (bid !== v.boatId) {
        if (v.boat) { v.rot.remove(v.boat.group); v.boat.dispose(); v.boat = undefined; }
        if (bid) { v.boat = createBoat(bid); v.rot.add(v.boat.group); fx.ring(v.group.position.x, v.group.position.z, 2.6, 0xdff4ff, 0.6); water.ripple(v.group.position.x, v.group.position.z, 1.4); }
        v.boatId = bid;
      }
      if (v.boat) {
        v.boat.update(dt, t, speed);
        const bob = v.boat.group.children[0]!.position.y;
        seatX = 0; seatY = v.boat.seatY + bob; seatZ = v.boat.seatZ; tiltX = v.boat.group.children[0]!.rotation.x; tiltZ = v.boat.group.children[0]!.rotation.z;
        if (speed > 1 && t - (v.wakeT ?? 0) > 0.2) { // estela
          v.wakeT = t; const h = v.rot.rotation.y;
          water.ripple(v.group.position.x - Math.sin(h) * v.boat.stern, v.group.position.z - Math.cos(h) * v.boat.stern, Math.min(1.4, speed / 6));
        }
      }
      v.seatY = seatY;
      v.player.group.position.set(seatX, seatY, seatZ); v.player.group.rotation.set(tiltX, 0, tiltZ);
      if (v === me) mountSound.update(dt, fly && m > 0.9 ? mid : undefined, speed, v.jumpT < 0 && (air || v.alt < 0.3));
      // saltito al montar y vaivén suave mientras flota (escoba)
      if (air && !dragonMount) v.rot.position.y += (fly ? Math.sin(Math.PI * m) * 0.5 : 0) + Math.sin(t * 2.1 + v.state.id) * 0.05 * m;
      const h = v.rot.position.y; // la sombra de contacto encoge con la altura
      v.player.blob.visible = h < 14 && seatY < 0.05 && !(v.sw && v.sw > 0.02); v.player.blob.scale.setScalar(1 / (1 + h * 0.35));
      v.player.setRiding(fly && (!dragonMount || m > 0.72));
      v.player.setAirborne(!fly && v.alt > 0.3);
      const flyAir = fly && air;
      const dive = flyAir ? Math.max(-0.65, Math.min(0.65, -Math.atan2(vy, Math.max(speed, 4)))) : 0;
      v.lean += ((flyAir ? 0.22 * Math.min(1, speed / 8) + dive : 0) - v.lean) * Math.min(1, dt * 6);
      v.bank = (v.bank ?? 0) + ((flyAir ? Math.max(-0.4, Math.min(0.4, -turn * 1.2)) : 0) - (v.bank ?? 0)) * Math.min(1, dt * 5);
      v.rot.rotation.order = "YXZ"; // giro, luego cabeceo y alabeo en los ejes del propio personaje
      v.rot.rotation.x = v.lean; v.rot.rotation.z = v.bank;
    }
    if (v.dragon) {
      // vuela bajo sobre su guarida: sube y baja con el aleteo y se posa al morir
      const want = v.state.dead ? 0 : BOSS_HOVER + Math.sin(t * 0.8 + v.state.id) * 0.4;
      v.alt += (want - v.alt) * Math.min(1, dt * (v.state.dead ? 2.5 : 1.5));
      v.rot.position.y = v.alt;
      // mira al jugador vivo más cercano (el tuyo si estás a tiro)
      let tgt: View | undefined, best = 45;
      if (!v.state.dead) for (const o of views.values()) if (o.player && !o.state.dead) {
        const dd = Math.hypot(o.group.position.x - v.group.position.x, o.group.position.z - v.group.position.z) - (o === me ? 6 : 0);
        if (dd < best) { best = dd; tgt = o; }
      }
      v.dragon.lookAt(tgt ? dragonLook.set(tgt.group.position.x, tgt.group.position.y + tgt.alt + 1.5, tgt.group.position.z) : null);
      v.dragon.update(dt, { speed, turn: turn / Math.max(dt, 1e-3) * 0.02, dead: v.state.dead });
      v.bars.position.y = BOSS_BARS_Y + v.alt; if (v.label) v.label.position.y = BOSS_BARS_Y + 0.9 + v.alt;
      if (v.state.dead) { v.deadFor += dt; if (v.deadFor > 14) v.group.visible = false; }
    }
    if (v.wolf) {
      v.wolf.update(dt, speed);
      if (v.state.dead) { v.deadFor += dt; if (v.deadFor > corpseSecs(v.state)) v.group.visible = false; }
    }
    v.player?.update(dt, fly ? 0 : speed);
    // faena de oficio: herramienta en la mano, animación, sedal y flotador, partículas y sonido (ver world/gatherFx.ts)
    if (v.player) gatherFx.update(v.state.id, v.player, { act: v.state.act, dead: v.state.dead, swim: v === me ? swimming : v.state.swim }, v.group.position.x, v.group.position.z, v === me, t);
    // efecto temporal activo: anillo a los pies que late
    const buff = v.state.dead ? undefined : v.state.buff;
    if (buff && !v.aura) { v.aura = new THREE.Mesh(auraGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })); v.aura.position.y = 0.13; v.group.add(v.aura); }
    if (v.aura) {
      v.aura.visible = !!buff;
      if (buff) { (v.aura.material as THREE.MeshBasicMaterial).color.setHex(AURA[buff]); v.aura.scale.setScalar(1 + Math.sin(t * 6) * 0.08); }
    }
    // aturdido: tres estrellas girando sobre la cabeza
    if (v.state.stun && !v.state.dead) {
      if (!v.stars) { v.stars = new THREE.Group(); for (let k = 0; k < 3; k++) { const s = new THREE.Mesh(starGeo, starMat); s.position.set(Math.cos(k * 2.09) * 0.38, 0, Math.sin(k * 2.09) * 0.38); v.stars.add(s); } v.group.add(v.stars); }
      v.stars.visible = true; v.stars.position.y = (v.wolf ? v.wolf.height - 0.35 : 2.25) + v.alt; v.stars.rotation.y = t * 4;
    } else if (v.stars) v.stars.visible = false;
    // barra sobre la cabeza: el tramo perdido se vacía con retraso; las de criaturas sanas solo si las señalas
    const ratio = v.state.dead ? 0 : v.state.hp / v.state.maxHp;
    if (ratio >= v.lagW) { v.lagW = ratio; v.lagHold = 0; } else if ((v.lagHold += dt) > 0.35) v.lagW = Math.max(ratio, v.lagW - dt * 0.9);
    v.lag.scale.x = Math.max(0.001, v.lagW);
    if (v.label) v.label.visible = !v.state.dead;
    v.bars.visible = !v.state.dead && (v.state.kind !== "mob" || ratio < 1 || v.lagW > ratio || v.state.id === targetId || v.state.id === hoverId);
    v.bars.quaternion.copy(camera.quaternion);
  }

  // Cámara en tercera persona que orbita al personaje. Antes de entrar: vuelo lento sobre la plaza.
  if (!airborne() && cam.pitch < PITCH_MIN_WALK) cam.pitch += (PITCH_MIN_WALK - cam.pitch) * Math.min(1, dt * 4); // al aterrizar vuelve a la vista a pie
  // la vista se abre un poco con la velocidad del vuelo
  const wantFov = 55 + (flying && !still ? 12 * Math.min(1, mySpeed / (PLAYER.speed * myMount().speedMult)) : 0);
  if (Math.abs(camera.fov - wantFov) > 0.05) { camera.fov += (wantFov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
  let yaw = cam.yaw, pitch = cam.pitch, dist = cam.dist;
  const onDragon = !!me && me.steed instanceof Dragon, dk = onDragon ? me!.mount ?? 0 : 0; // el dragón es grande: la cámara se aleja y sube un poco
  if (me && joined) camTarget.set(me.group.position.x, 1.7 - (me.sw ?? 0) * 1.05 + me.alt + (me.rot.position.y - me.alt) * 0.6 + (me.deck ?? 0) * 0.4 + (me.seatY ?? 0), me.group.position.z);
  else { camTarget.set(0, 4, 0); yaw = t * 0.06; pitch = 0.42; dist = 52; }
  if (dk > 0) { dist *= 1 + 0.65 * dk; camTarget.y += 0.7 * dk; }
  if (me && joined) dist = camRoomDist = roomCamDist(camTarget, yaw, pitch, dist, camRoomDist, dt);
  const cp = Math.cos(pitch);
  camera.position.set(camTarget.x - Math.sin(yaw) * cp * dist, Math.max(0.6, camTarget.y + Math.sin(pitch) * dist), camTarget.z - Math.cos(yaw) * cp * dist);
  camera.lookAt(camTarget);
  epic.update(dt);
  for (const c of dbgChars) c.update(dt, 0);
  epic.camera(dt); // plano de cine mientras conjuras tu definitiva
  dragonSound.listener(camera.position.x, camera.position.y, camera.position.z, yaw);

  combatFrame(dt, t, now);
  fx.update(dt); envFx.update(dt, camera.position); spellFx.update(dt, collectStatus()); swimFx.update(dt); skillBar.update(now); updateBlessedAuras(dt, t); updateDestMark(dt, t); syncPvpBadge();
  // ---- Misiones: marcas sobre los NPC, seguimiento y guiado ----
  // "!" dorado: ofrece una secundaria que puedes hacer · "?" dorado: entregar o hablar · "?" gris: en curso
  const npcMarks: Record<string, NpcMark> = {};
  const qctx = joined && invState && me ? questCtx() : null;
  const entries: TrackEntry[] = [];
  let goal: QuestStep["goal"] | undefined;
  if (qctx) {
    const act = [...(qctx.main ? [qctx.main] : []), ...qctx.sides], ids = act.map(a => a.id);
    for (const npc of npcsWithOffers(qctx.player, ids)) npcMarks[npc] = "new";
    const steps = act.map(a => ({ a, q: QUESTS[a.id]!, st: questStep(QUESTS[a.id]!, a.n, qctx.player) })).filter(x => x.q);
    for (const { q, st } of steps) {
      if (st.locked) continue;
      const who = st.goal?.npc;
      if (who && (st.ready || q.type === "talk")) npcMarks[who] = "turnin";
      else if (q.type !== "visit") npcMarks[turnInOf(q)] ??= "progress";
    }
    // misión seguida: la elegida si sigue activa; si no, la principal (si se puede hacer) o la primera secundaria
    const valid = (id: string | null) => !!id && (ids.includes(id) || (id.startsWith("offer:") && npcsWithOffers(qctx.player, ids).includes(QUESTS[id.slice(6)]?.giver ?? "")));
    let tr = valid(tracked) ? tracked! : steps.find(x => !x.st.locked)?.a.id ?? null;
    // cadena rota (principal bloqueada por nivel y nada más que hacer): sugerir el NPC con "!" más cercano
    let hint: TrackEntry | undefined;
    if (!steps.some(x => !x.st.locked)) {
      const offers = npcsWithOffers(qctx.player, ids).map(id => npcOf(id)!).sort((a, b) => Math.hypot(a.x - qctx.player.x, a.z - qctx.player.z) - Math.hypot(b.x - qctx.player.x, b.z - qctx.player.z));
      const n = offers[0], oq = n && offersOf(n.id, qctx.player, ids).find(o => !o.lock);
      if (n && oq) { hint = { id: "offer:" + oq.q.id, kind: "hint", title: `Habla con ${n.name}`, text: `${n.title}: tiene un encargo (!)`, tracked: false }; if (!valid(tr)) tr = hint.id; }
    }
    for (const { a, q, st } of steps) {
      const d = st.goal ? Math.hypot(qctx.player.x - st.goal.x, qctx.player.z - st.goal.z) : undefined;
      entries.push({ id: a.id, kind: q.kind, title: q.title, text: st.text, dist: d, locked: st.locked, ready: st.ready, tracked: a.id === tr });
      if (a.id === tr) goal = st.goal;
    }
    if (hint) { hint.tracked = hint.id === tr; entries.splice(1, 0, hint); }
    if (tr?.startsWith("offer:")) { const n = npcOf(QUESTS[tr.slice(6)]?.giver); if (n) { goal = { x: n.x, z: n.z, npc: n.id, label: n.name }; const e = entries.find(x => x.id === tr); if (e) e.dist = Math.hypot(qctx.player.x - n.x, qctx.player.z - n.z); else entries.push({ id: tr, kind: "hint", title: `Habla con ${n.name}`, text: QUESTS[tr.slice(6)]!.title, dist: Math.hypot(qctx.player.x - n.x, qctx.player.z - n.z), tracked: true }); } }
    minimap.setOffers(npcsWithOffers(qctx.player, ids).map(id => npcOf(id)!).map(n => ({ x: n.x, z: n.z })));
  }
  npcs.update(dt, t, me && joined ? me.group.position : null, npcMarks, goal);
  minimap.setGoal(goal ? { x: goal.x, z: goal.z } : null);
  const nearNpc = npcs.nearest(me && joined ? me.group.position : null);
  if (questUi.open && me && questUi.npc && npcs.distanceTo(questUi.npc, me.group.position) > TALK_RANGE + 2) questUi.close(); // te has ido
  if (market.open && me && npcs.distanceTo("auctioneer", me.group.position) > MARKET_RANGE + 2) market.close(); // te has alejado
  if (shop.open && me && shop.npc && npcs.distanceTo(shop.npc, me.group.position) > SHOP_RANGE + 2) shop.close();
  marketWorld.update(t); parks.update(dt, t, camera.position);
  questUi.update(joined && invState && me ? {
    entries,
    nearName: nearNpc && nearNpc.d <= TALK_RANGE && !me.state.dead ? npcOf(nearNpc.id)?.name : undefined,
    action: me.state.dead || me.state.act ? undefined : me.state.pose ? { text: "Muévete para levantarte", ok: true } : freeSeat() ? { text: "Sentarse a descansar", ok: true } : gatherPrompt(),
  } : null);
  const myKind = gatherOfJob(invState?.job);
  gatherNodes.setMine(myKind); gatherNodes.update(t);
  gatherFx.tick(dt);
  const gi = joined && me ? gatherFx.info(myId) : undefined;
  gatherBar.update(gi && { kind: gi.kind, dur: gatherTime(gi.kind, invState?.jobLevel ?? 1), elapsed: gi.now - gi.t0, fish: gi.kind === "fish" ? { mode: gi.mode, since: gi.now - gi.modeT } : undefined });
  minimap.setNodes(myKind && myKind !== "skin" ? GATHER_NODES.filter(n => n.kind === myKind && !gatherNodes.isDown(n.id)) : []);
  // objetivo: anillo, ficha y limpieza si muere o desaparece
  if (mouseLocked && windowOpen()) setMouseLock(false); // se abrió una ventana (I, K, M, Enter, un NPC...): cursor libre
  if (mouseLocked) hoverAt = [innerWidth / 2, innerHeight / 2]; // lo que hay bajo la mira
  if (hoverAt && joined) {
    ray.setFromCamera(new THREE.Vector2((hoverAt[0] / innerWidth) * 2 - 1, -(hoverAt[1] / innerHeight) * 2 + 1), camera);
    const hn = pickNpc() ?? null;
    npcs.setHover(hn);
    hoverId = hn ? undefined : pick(hoverAt[0], hoverAt[1]); hoverAt = null;
    const hv = hoverId !== undefined ? views.get(hoverId) : undefined;
    canvas.style.cursor = hn ? TALK_CURSOR : hv ? (isFoe(hv.state) ? SWORD : "pointer") : "";
  }
  const tv = targetId !== null ? views.get(targetId) : undefined;
  if (tv?.state.dead) { const nx = nextAttacker(); if (nx !== undefined) { const atk = autoNextAttack; autoNextAttack = false; setTarget(nx, atk); } } // muerto: al siguiente que te ataque
  if (targetId !== null && (!tv || (tv.state.dead && (targetGone += dt) > 2))) setTarget(null, false, !!tv);
  const showRing = (m: THREE.Mesh, v: View | undefined) => {
    m.visible = !!v && v.group.visible && !v.state.dead;
    if (v && m.visible) { m.position.set(v.group.position.x, 0.12 + v.alt, v.group.position.z); m.scale.setScalar(v.dragon ? 5 : v.wolf ? v.wolf.ring : 0.85); }
  };
  showRing(selRing, tv);
  showRing(hovRing, hoverId !== targetId && hoverId !== undefined ? views.get(hoverId) : undefined);
  if (tv) {
    (selRing.material as THREE.MeshBasicMaterial).color.setHex(tv.wolf || tv.dragon ? FOE : 0x6fb4ff);
    selRing.rotation.y += dt * (attacking ? 2.4 : 0.8);
    (selRing.material as THREE.MeshBasicMaterial).opacity = attacking ? 0.75 + Math.sin(t * 10) * 0.25 : 0.9;
  }
  if (me && tv) targetFrame.update({
    state: tv.state, distance: Math.hypot(tv.tx - me.group.position.x, tv.tz - me.group.position.z), attacking, hostile: isFoe(tv.state),
    safe: inSafeZone(me.group.position.x, me.group.position.z) || inSafeZone(tv.tx, tv.tz),
  }, dt);
  else targetFrame.update(null, dt);
  updateFloats(dt);
  // Rezar: indicador de proximidad y partículas sagradas mientras dura.
  const goddessD = goddessDist();
  updateGoddessMusic(goddessD, dt);
  if (joined && !views.get(myId)?.state.dead && goddessD <= PRAY_RANGE && !praying) {
    interactEl.innerHTML = "<kbd>F</kbd> Rezar ante la diosa";
    interactEl.classList.add("show");
  } else interactEl.classList.remove("show");
  if (praying) {
    const me = views.get(myId);
    if (!me || me.state.dead || flying) stopPraying();
    else {
      prayTimer += dt;
      // aro de luz dorado que gira alrededor del personaje
      if (prayRing) {
        prayRing.position.set(me.group.position.x, me.group.position.y + 0.8, me.group.position.z);
        prayRing.rotation.z += dt * 0.9;
        prayRing.rotation.y += dt * 0.35;
      }
      // pequeñas partículas de luz que suben desde el personaje
      if (Math.random() < 0.25) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.6;
        fx.ring(me.group.position.x + Math.sin(a) * r, me.group.position.z + Math.cos(a) * r, 0.25 + Math.random() * 0.2, 0xffe8a0, 0.55, 0.5 + Math.random() * 0.8);
      }
      // fade out suave del audio y del aro en el último segundo
      if (prayTimer >= PRAY_FADE_START) {
        const fade = Math.max(0, 1 - (prayTimer - PRAY_FADE_START) / (PRAY_DURATION - PRAY_FADE_START));
        prayAudio.volume = fade;
        if (prayRing) (prayRing.material as THREE.MeshBasicMaterial).opacity = 0.7 * fade;
      }
    }
  }
  // daño recibido: borde rojo (más intenso con poca vida) y sacudida
  const lowHp = me && !me.state.dead && me.state.hp / me.state.maxHp < 0.3 ? 0.3 + Math.sin(t * 5) * 0.12 : 0;
  hurtLevel = Math.max(0, hurtLevel - dt * 1.6);
  hurtEl.style.opacity = String(Math.min(1, Math.max(hurtLevel, lowHp)));
  shake = Math.max(0, shake - dt * 3.5);
  if (shake > 0 && !still) camera.position.add(fv3.set((Math.random() - 0.5) * shake * 0.18, (Math.random() - 0.5) * shake * 0.18, 0).applyQuaternion(camera.quaternion));
  minimap.update(me, views.values());
  if (me && joined) showDistrict(districtAt(me.group.position.x, me.group.position.z));
  const under = undergroundAt(camTarget.x, camTarget.z); // bajo la montaña: sin sol ni pájaros
  sky.update(camera.position, t, under);
  weather.update(dt, camera.position, lobby.lights, scene.fog as THREE.Fog | null, under, sky.tintDome);
  screenFlash.update(dt);
  deepforge.update(dt, t, camera.position);
  isles.update(dt, t, camTarget, sky.lightDir);
  ships.update(dt, t, shipClock(now), camera.position, sky.night);
  if (camera.position.x > ISLES_REGION_X) minimap.setShips((shipNow ?? ships.poses(shipClock(now))).map((p, i) => ({ x: p.x, z: p.z, ry: p.ry, color: SHIP_LINES[i]!.color })));
  isleLife.update(dt, t, me && joined ? me.group.position : camTarget, camera.position, sky.night);
  isleSound.update(dt, camera.position, sky.night);
  if (me && joined) shipInfo(now, me);
  portals.update(dt, t, camera.position);
  grass.update(t, camera.position);
  nightLights.update(t, camTarget, camera.position, sky.night);
  fireflies.update(t, camera, camTarget, sky.night);
  ambience.update(dt, camera.position, sky.hour, views.get(myId)?.alt ?? 0, cam.yaw, under);
  worldBanner.update(Date.now());
  lobby.update(dt, t, camTarget, sky.lightDir);
  { const c = clockText(sky.hour); if (c !== clockShown) { clockShown = c; clockEl.textContent = c; } }
  life.update(dt, t, me && joined ? me.group.position : camTarget);
  lightBudget.update(dt, camTarget);
  camera.updateMatrixWorld();
  cullAll(scene, camera, Math.min(260, (scene.fog as THREE.Fog | null)?.far ?? camera.far)); // personajes y criaturas fuera de cuadro (o a más de 260 m, unos píxeles): ni se dibujan ni proyectan sombra
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/** Espera a que bajen los modelos (personajes, criaturas, dragón) informando del progreso. Si alguno falla del todo se
 *  sigue sin él (se reintentará cuando haga falta); con una conexión muy lenta, a los 90 s se entra igual. */
async function waitModels(onProgress: (f: number) => void) {
  const t0 = performance.now();
  for (;;) {
    const p = gltfProgress(); onProgress(p.frac);
    if (p.pending === 0 || performance.now() - t0 > 90_000) return;
    await new Promise<void>(r => { const off = onGltfProgress(() => { off(); r(); }); setTimeout(() => { off(); r(); }, 250); });
  }
}
/**
 * Compila los programas de todos los materiales de la escena (también los ocultos: efectos, pozas de partículas...).
 * Con KHR_parallel_shader_compile el navegador los compila en paralelo sin bloquear; sin ella, preguntar si uno está
 * listo espera a que enlace, así que se miran de pocos en pocos y la barra avanza entre medias.
 */
async function compileAll(onProgress: (f: number) => void) {
  renderer.compile(scene, camera);
  const parallel = renderer.extensions.has("KHR_parallel_shader_compile");
  type Prog = { isReady(): boolean | null; getUniforms(): unknown; getAttributes(): unknown };
  // todos los programas creados (un material puede tener varios: malla normal, instanciada, con esqueleto...)
  const progs = new Set(renderer.info.programs as unknown as Prog[]);
  const total = Math.max(1, progs.size);
  // Primer uso de cada programa (lo que si no haría el primer fotograma): esperar a que enlace, leer su registro de
  // errores y sus variables. Son llamadas síncronas a la GPU: de pocas en pocas, con la barra avanzando entre medias.
  // Sin la extensión, isReady() no sabe responder (null): se usa directamente, que espera a que enlace. Con ella, si en
  // 1,5 s no termina ninguno (hay navegadores que no avisan hasta usarlo), se deja de esperar y se usan igual.
  let lastDone = performance.now();
  while (progs.size) {
    let used = 0;
    const waitIt = parallel && performance.now() - lastDone < 1500;
    for (const p of progs) {
      if (waitIt && p.isReady() === false) continue; // aún compilando en paralelo: no se espera por él
      p.getUniforms(); p.getAttributes(); progs.delete(p);
      if (++used >= 6) break;
    }
    if (used) lastDone = performance.now();
    onProgress(1 - progs.size / total);
    await (used ? paint() : sleep(30));
  }
}
/** Sube a la GPU todas las texturas de la escena (si no, el primer fotograma las sube de golpe). */
async function uploadTextures(onProgress: (f: number) => void) {
  const texs = new Set<THREE.Texture>();
  const take = (v: unknown) => { if ((v as THREE.Texture)?.isTexture && !(v as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) texs.add(v as THREE.Texture); };
  scene.traverse(o => {
    const m = (o as THREE.Mesh).material; if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      for (const v of Object.values(mat)) take(v);
      const u = (mat as THREE.ShaderMaterial).uniforms; if (u) for (const k in u) take(u[k]!.value);
    }
  });
  const list = [...texs]; let i = 0, t = performance.now();
  for (const tex of list) {
    renderer.initTexture(tex); i++;
    if (performance.now() - t > 40) { onProgress(i / list.length); await paint(); t = performance.now(); }
  }
  onProgress(1);
}
async function boot() {
  try {
    // Una muestra de cada forma de personaje y de cada criatura, bajo el suelo: así sus sombreadores también se compilan
    // ahora y no al aparecer el primero en pantalla (un tirón en mitad del combate).
    loading.stage("Llamando a los aventureros…", 0.5, 0.75);
    const warm = new THREE.Group(); warm.position.set(0, -300, 0); scene.add(warm);
    for (const [cls, style] of ADMIN_FORMS) warm.add(new Character(playerLook([cls, style, 0])).group);
    for (const id of Object.keys(MOBS) as MobId[]) warm.add(createMobModel(id).group);
    await waitModels(f => loading.progress(f));
    await sleep(150); // montan el modelo al llegar el .glb (y piden prestadas sus armas)
    loading.stage("Pintando los estandartes…", 0.75, 0.82);
    await uploadTextures(f => loading.progress(f));
    loading.stage("Encendiendo las antorchas…", 0.82, 0.97);
    await compileAll(f => loading.progress(f));
    loading.stage("Abriendo las puertas…", 0.97, 1);
    frame(); // primer fotograma: lo que faltara (mapas de sombra) se compila aquí, todavía tapado
    scene.remove(warm); // sin liberar sus materiales: los programas siguen en uso y no hay que recompilarlos
    await paint();
    loading.done();
  } catch (e) {
    console.error(e);
    loading.fail("Algo falló al preparar el mundo: " + (e instanceof Error ? e.message : String(e)));
  }
}
(window as unknown as { __booted: boolean }).__booted = true;
void boot();
