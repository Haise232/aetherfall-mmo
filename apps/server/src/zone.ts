import {
  envOfArea, treesIn, setTreeDown, TREE_REGROW_SEC, ADMIN_LEVEL, ADMIN_JOB_LEVEL, ADMIN_COINS, ADMIN_FORMS, maxedSkills, styleOf, BUFFS, EMOTES, WORLD_EVENTS, START_SKILLS, equippedSkills, skillKey, skillOptions, canRankUp, freePoints, validSkills, SKILL_SLOTS, type SkillState, RARITIES, baseItem, rollRichness, FLY, GATHER, REST_AFTER_HIT, REST_REGEN, SEATS, SEAT_RANGE, TOWNSFOLK_SEATS, GATHER_NODES, GATHER_TOOL, FISHING, fishBiteDelay, RHYTHM, hasRhythm, rhythmAt, GATHER_RARE_XP, GATHER_XP, ITEMS, RARE_GATHER, gatherOfJob, gatherTime, rollGather, MOB, MOB_IDS, MOB_SPAWN_POINTS, mobOf, type MobId, NPCS, PLAYER, QUESTS, SPAWN_POINT, TALK_RANGE, TICK_MS, blessedLook, classOf, clampXZ, clampFlyY, DEEP_SPAWN, HIGHLANDS_X, DEEP_REGION_X, inIslesRegion, PORT_SPAWN, gateAt, TRAVEL_COOLDOWN, type TravelGate, isBoat, type BoatId, BOAT_BOW, BOAT_BEAM, boatFits, SHOPS, SHOP_RANGE, fishPrice, RODS, bestRod, hasTool, DEEP_ROD_TIER, dist, inSafeZone, jobOf, jobXpForNext, npcOf, playerStats, questOf, resumeMain, questLock, questDone, turnInOf, offersOf, MAX_SIDE_QUESTS, type QuestDef, resolveCollisions, skillsOf, MOUNTS, mountOf, SWIM, inWater, LAKE, MARKET_RANGE, DRAGON, DRAGON_LAIR, type MountId, MARKET_RATE_MS, isTradable, passiveOf, stepMover, validLook, xpForNext, VIEW_RADIUS,
  DODGE, COMBO, PVP, dodgeStep, inTeleZone, type MobDef, type TeleZone,
  ARCANE_BONUS, BURN, CHAIN, SLOW, FX_BURN, FX_SLOW, burnTickDmg, chainTargets, elementOf, type ElementId,
  castTime, epicOf, epicRadius,
  shipPoses, aboardShip, carryPoint, shipTurn, shipConstrain, type ShipPose,
} from "@mmorpg/shared";
import type { CharStore } from "./store";
import { Auth, type AuthResult } from "./auth";
import type { Account } from "./store";
import { MarketBook, type MkResult } from "./market";
import type { BuffId, GatherKind, Pose, WorldEventId, ClientMsg, EntityState, EntityWire, Equip, GameEvent, Inventory, LookSel, Mover, ServerMsg, SkillDef } from "@mmorpg/shared";

interface Ent extends Mover {
  id: number;
  kind: "player" | "mob" | "boss";
  /** Modo PvP y último tick en que pegó o recibió de otro jugador (para poder quitárselo). */
  pvp: boolean; pvpAt: number;
  mob?: MobId; // tipo de criatura (solo kind "mob")
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  dmg: number;
  defense: number;
  dead: boolean;
  respawnAt: number; // tick
  cooldownLeft: number; // seg
  target: number | null;
  spawnX: number;
  spawnZ: number;
  // Solo jugadores
  xp: number;
  coins: number; // besantes
  inv: Inventory;
  equip: Equip;
  skillCd: number[]; // seg que faltan a cada habilidad (teclas 1–4)
  skills: SkillState; // rango de cada habilidad aprendida y la elegida en cada casilla
  account: number | null; authBusy: boolean; // cuenta con la que se ha iniciado sesión (y si hay un inicio en curso)
  acc: Account | null; // datos de esa cuenta (rol y si debe cambiar la contraseña)
  lastAuthMs: number; // última solicitud de cuenta (para frenar abusos)
  stun: number; // seg aturdido
  sel: number | null; // entidad seleccionada (sin atacar)
  quest?: string; questCount: number; completedQuests: string[]; // misión principal activa, progreso y completadas
  sides: { id: string; n: number }[]; // secundarias activas
  job?: string; jobLevel: number; jobXp: number;
  buff: BuffId | null; buffLeft: number;
  named: boolean; // ya tiene nombre reservado (puede faltarle elegir clase y aspecto)
  look?: LookSel;
  persistent: boolean; // true cuando ya tiene nombre, clase y aspecto: hasta entonces no existe para los demás
  ix: number; iz: number; // entrada WASD (dirección en el mundo)
  mx: number; mz: number; mk: number; // entrada de este tick ya consumida antes del último cambio (mk: fracción del tick), ver subTick
  lastInput: number; // tick
  lastJump: number; // tick
  ry: number; // orientación
  swim: boolean; // nadando (lago o mar)
  boat: BoatId | null; // navegando en su barca
  travelCd: number; // s sin poder cruzar otra puerta (portal o escalera)
  lastShop: number; // última compra o venta en una tienda (ms)
  fly: boolean; y: number; iy: number; // escoba: montado, altura y entrada vertical
  regenAcc: number; // vida regenerada pendiente (fracción de punto)
  // faena en curso. start: tick en que empezó · pesca: bite = tick de la picada, bit = ya picó · ritmo: n = último golpe pulsado
  gather: { kind: GatherKind; node?: number; corpse?: number; left: number; x: number; z: number; start: number; bite: number; bit: boolean; n: number } | null;
  rtt: number; // ida y vuelta de la red que mide el cliente (s, acotado): margen para la picada y el ritmo
  skinned: boolean; // lobo abatido ya desollado
  pose: Pose | null; seat: number | null; poseRy: number; // descansando (banco, suelo o tumbado)
  lastHit: number; // tick del último golpe recibido (descansar solo cura fuera de combate)
  restAcc: number; // vida recuperada descansando pendiente (fracción de punto)
  mounts: MountId[]; mountSel: MountId | null; // monturas ganadas (el dragón) y la elegida (null: la de la clase)
  breathCd: number; // jefe: seg hasta el próximo aliento de fuego
  // Combate (ver docs/adr-002-combate.md)
  dodge: { dx: number; dz: number; t: number } | null; dodgeCd: number; iframe: number; // rodada en curso, su recarga y la invulnerabilidad que queda (s)
  combo: { tgt: number | null; n: number; moveT: number; last: number }; // auto-ataque: golpes seguidos al mismo objetivo, s moviéndose desde el último y tick del último
  spCd: number; tele: (TeleZone & { left: number }) | null; dash: { dx: number; dz: number; left: number } | null; // criaturas: ataque anunciado (recarga, preparación) y salto/embestida
  fleeT: number; fled: boolean; // huyendo (s que quedan) y si ya huyó en esta vida
  strafe: number; strafeT: number; // paso lateral entre golpes (-1, 0, 1) y cuándo cambiarlo
  // Elementos (ver elements.ts y docs/adr/002-combate.md, «Habilidades y elementos»)
  burn: { from: number; dmg: number; left: number; t: number } | null; // quemadura: quién, daño por tic, tics que quedan y s hasta el siguiente
  slow: number; // s de ralentización que quedan (escarcha; solo criaturas; no corren mientras está aturdida)
  // Definitivas épicas (ver epic.ts): conjuro en curso (se rompe si te mueves) y arrastre de un torbellino (criaturas)
  chant: { slot: number; sk: SkillDef; key: string; left: number; x: number; z: number } | null;
  pull: { x: number; z: number; left: number } | null;
}

const INPUT_TIMEOUT_TICKS = 20; // si el cliente deja de enviar entrada (latido cada 200 ms), se detiene: 1 s aguanta el jitter
/** Snapshot: cada cuántos ticks se reenvía entera una entidad aunque no cambien sus campos fijos (red de seguridad). */
const FULL_EVERY_TICKS = 40;
/** Quien aún no ha entrado (pantalla de inicio) recibe el mundo de fondo cada tantos ticks, sin eventos. */
const LOGIN_SNAPSHOT_EVERY = 10;
const VIEW_R2 = VIEW_RADIUS * VIEW_RADIUS, VIEW_R2_KEEP = (VIEW_RADIUS + 15) ** 2;
/** Lo que se envió a un receptor: id -> firma de campos fijos, tick del último envío completo y del último envío. */
interface SentMemo { persistent: boolean; ents: Map<number, { sig: string; full: number; seen: number }> }
/** Una entidad preparada para el snapshot de este tick (se comparte entre receptores). */
interface WireEnt { e: Ent; full: EntityState; short: EntityWire; sig: string }
const JUMP_COOLDOWN_TICKS = 12;


const DT = TICK_MS / 1000;
/** Criaturas: distancia a la que acuden a ayudar (y celda de su rejilla), velocidad del salto/embestida y segundos de huida. */
const HELP_R = 12, DASH_SPEED = 22, FLEE_SEC = 4;
const cellKey = (ix: number, iz: number) => (ix + 512) * 1024 + (iz + 512);
const cellOf = (x: number, z: number) => cellKey(Math.floor(x / HELP_R), Math.floor(z / HELP_R));
const SAVE_EVERY_TICKS = Math.round(10 / DT);

// Una Zone es independiente del transporte y del almacenamiento: recibe un `send` y un `store`.
export class Zone {
  private ents = new Map<number, Ent>();
  private nextId = 1;
  private tick = 0;
  /** Servidor real (tick por reloj): la entrada que llega a mitad de tick cuenta desde su llegada, no desde el tick entero.
   *  Así un paso de 2 s mueve lo mismo aquí que en la predicción del cliente (sin el ±0,3 m de redondear a ticks). */
  subTick = false;
  private stepAt = 0;
  /** Barcos de línea en el tick anterior (ver ships.ts: la pose sale solo del tiempo, tick × TICK_MS). */
  private ships: ShipPose[] | null = null;
  private events: GameEvent[] = [];
  private market: MarketBook;
  private mkLast = new Map<number, number>(); // último mensaje de mercado por jugador (ms)
  private boardAt = 0;
  private sent = new Map<number, SentMemo>(); // por receptor: qué entidades se le enviaron el tick anterior

  private auth: Auth;
  /** `requireAuth`: hay que iniciar sesión para jugar (el servidor real; las pruebas en proceso entran sin cuenta). */
  constructor(private send: (id: number, msg: ServerMsg) => void, private store: CharStore, private requireAuth = false) {
    this.auth = new Auth(store);
    if (requireAuth) void this.auth.ensureAdmin(); // primera vez: cuenta "admin"
    for (const id of MOB_IDS) for (const p of MOB_SPAWN_POINTS[id]) this.spawnMob(id, p.x, p.z);
    this.market = new MarketBook(store, {
      online: name => { for (const e of this.ents.values()) if (e.kind === "player" && e.persistent && e.name === name) return e; return undefined; },
      send: (id, m) => this.send(id, m),
      emit: e => this.events.push(e),
      save: e => this.save(e as Ent),
      sendInv: e => this.sendInv(e as Ent),
    });
  }

  /** Criatura de un tipo de mobs.ts con sus cifras. */
  private spawnMob(id: MobId, x: number, z: number, name?: string): Ent {
    const d = mobOf(id), e = this.spawn("mob", name ?? d.name, x, z, d.hp);
    e.mob = id; e.level = d.level; e.dmg = d.damage;
    e.spCd = d.special.cd * (0.3 + Math.random() * 0.7); // que no lo preparen todas a la vez
    return e;
  }
  private spawn(kind: Ent["kind"], name: string, x: number, z: number, maxHp: number): Ent {
    const e: Ent = {
      id: this.nextId++, kind, name, level: 1, x, z, tx: x, tz: z, hp: maxHp, maxHp,
      dmg: kind === "mob" ? MOB.damage : PLAYER.damage, defense: 0,
      dead: false, respawnAt: 0, cooldownLeft: 0, target: null, spawnX: x, spawnZ: z,
      xp: 0, coins: 0, inv: {}, equip: {}, skillCd: [0, 0, 0, 0], skills: START_SKILLS(), account: null, authBusy: false, acc: null, lastAuthMs: 0, stun: 0, sel: null, quest: "guild", questCount: 0, completedQuests: [], sides: [], jobLevel: 1, jobXp: 0, buff: null, buffLeft: 0, named: false, persistent: false,
      ix: 0, iz: 0, mx: 0, mz: 0, mk: 0, lastInput: 0, lastJump: -100, ry: 0, swim: false, boat: null, travelCd: 0, lastShop: 0, fly: false, y: 0, iy: 0, regenAcc: 0, gather: null, rtt: 0, skinned: false, pose: null, seat: null, poseRy: 0, lastHit: -1e9, restAcc: 0, mounts: [], mountSel: null, breathCd: DRAGON.breath.every,
      dodge: null, dodgeCd: 0, iframe: 0, combo: { tgt: null, n: 0, moveT: 0, last: 0 }, spCd: 0, tele: null, dash: null, fleeT: 0, fled: false, strafe: 0, strafeT: 0,
      burn: null, slow: 0, chant: null, pull: null, pvp: false, pvpAt: -1e9,
    };
    this.ents.set(e.id, e);
    return e;
  }

  connect(): number {
    // repartidos alrededor del punto de aparición para que no se amontonen
    const a = Math.random() * Math.PI * 2, d = 1 + Math.random() * 3.5;
    const [sx, sz] = resolveCollisions(SPAWN_POINT.x + Math.cos(a) * d, SPAWN_POINT.z + Math.sin(a) * d, 0.4);
    const e = this.spawn("player", "Jugador", sx, sz, PLAYER.maxHp);
    e.name = `Jugador${e.id}`;
    return e.id;
  }
  // Se llama cuando el transporte ya puede entregar mensajes a este id.
  welcome(id: number) {
    this.send(id, { t: "welcome", id, tickHz: 1000 / TICK_MS });
    const e = this.ents.get(id);
    if (e) this.sendInv(e);
  }
  disconnect(id: number) {
    const e = this.ents.get(id);
    if (e) { this.standUp(e); this.save(e); }
    this.ents.delete(id);
    this.mkLast.delete(id);
    this.sent.delete(id);
    for (const o of this.ents.values()) if (o.target === id) o.target = null;
  }

  // ---- Personaje ----
  private applyStats(e: Ent, fullHeal: boolean) {
    const s = playerStats(e.level, e.equip, PLAYER);
    e.maxHp = s.maxHp; e.dmg = s.damage; e.defense = s.defense;
    e.hp = fullHeal ? e.maxHp : Math.min(e.hp, e.maxHp);
  }
  private sendInv(e: Ent) {
    if (e.kind !== "player") return;
    this.send(e.id, {
      t: "inv", inv: e.inv, equip: e.equip, level: e.level, xp: e.xp, xpNext: xpForNext(e.level),
      quest: e.quest, questCount: e.questCount, completedQuests: e.completedQuests, sides: e.sides,
      job: e.job, jobLevel: e.jobLevel, jobXp: e.jobXp, jobXpNext: jobXpForNext(e.jobLevel), coins: e.coins,
      skills: e.skills, skillPoints: freePoints(e.level, e.skills), mounts: e.mounts, mount: e.mountSel,
    });
  }
  /** Montura con la que va: la ganada que haya elegido o, si no, la de su clase. */
  private mountFor(e: Ent): MountId { return e.mountSel && !isBoat(e.mountSel) && e.mounts.includes(e.mountSel) ? e.mountSel : mountOf(e.look); }
  /** La barca más rápida que tiene (o null). */
  private bestBoat(e: Ent): BoatId | null {
    let best: BoatId | null = null;
    for (const m of e.mounts) if (isBoat(m) && (!best || MOUNTS[m].speedMult > MOUNTS[best].speedMult)) best = m;
    return best;
  }
  /** Punto más cercano a (x, z), a menos de `maxR` m, que cumple `ok` y no está dentro de un obstáculo. */
  private nearSpot(x: number, z: number, maxR: number, ok: (x: number, z: number) => boolean) {
    for (let r = 0.75; r <= maxR; r += 0.75) for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!ok(px, pz)) continue;
      const [cx, cz] = resolveCollisions(px, pz, 0.4);
      if (Math.hypot(cx - px, cz - pz) < 0.05) return { x: px, z: pz };
    }
    return null;
  }
  /** ¿Cabe la barca en (x, z) mirando a ry? El centro y la proa tienen que estar en el agua. */
  private boatFits(b: BoatId, x: number, z: number, ry: number) {
    return boatFits(BOAT_BOW[b], BOAT_BEAM[b], x, z, ry);
  }
  /** Cruza una puerta (portal o escalera): aparece en su destino. */
  private travel(e: Ent, g: TravelGate) {
    this.standUp(e);
    e.gather = null; e.target = null; e.dodge = null; e.swim = false;
    e.x = e.tx = g.dest.x; e.z = e.tz = g.dest.z; e.ry = g.dest.ry;
    e.y = Math.max(g.dest.y ?? 0, e.fly && MOUNTS[this.mountFor(e)].flies ? (g.dest.y ?? 0) + FLY.minY : 0);
    e.travelCd = TRAVEL_COOLDOWN;
    this.events.push({ e: "travel", id: e.id, gate: g.id });
  }
  private save(e: Ent) {
    if (e.kind === "player" && e.persistent) this.store.save(e.name, { level: e.level, xp: e.xp, inv: e.inv, equip: e.equip, look: e.look, quest: e.quest, questCount: e.questCount, completedQuests: e.completedQuests, sideQuests: e.sides, job: e.job, jobLevel: e.jobLevel, jobXp: e.jobXp, coins: e.coins, skillRanks: e.skills, account: e.account, mounts: { have: e.mounts, sel: e.mountSel } });
  }
  private addItem(e: Ent, item: string, qty: number) { e.inv[item] = (e.inv[item] ?? 0) + qty; }
  private takeItem(e: Ent, item: string): boolean {
    const n = e.inv[item] ?? 0;
    if (n <= 0) return false;
    if (n === 1) delete e.inv[item]; else e.inv[item] = n - 1;
    return true;
  }

  /** Respuesta de sesión iniciada: personajes, si es administrador y si debe cambiar la contraseña. */
  private sendAuth(p: Ent, token?: string) {
    const a = p.acc!;
    this.send(p.id, { t: "auth", user: a.user, token, chars: this.store.listChars(a.id), admin: a.role === "admin" || undefined, mustChange: a.mustChange || undefined });
  }

  // ---- Administración ----
  /** Eventos del mundo activos: id -> fecha de fin (ms). */
  private worldEvents = new Map<WorldEventId, number>();
  /** Campos que deja una definitiva (la Era de hielo): dañan y ralentizan a los enemigos dentro mientras duran. */
  private fields: { owner: number; x: number; z: number; r: number; left: number; t: number; every: number; mult: number; el?: ElementId }[] = [];
  private wolfMoonIds: number[] = [];
  private eventOn = (id: WorldEventId) => (this.worldEvents.get(id) ?? 0) > Date.now();
  private worldMsg = (): ServerMsg => ({ t: "world", events: [...this.worldEvents].map(([id, until]) => ({ id, until })) });
  private broadcast(m: ServerMsg) { for (const e of this.ents.values()) if (e.kind === "player") this.send(e.id, m); }
  private setEvent(id: WorldEventId, minutes: number) {
    if (minutes > 0) this.worldEvents.set(id, Date.now() + minutes * 60_000); else this.worldEvents.delete(id);
    if (id === "wolfmoon") this.syncWolfMoon();
    if (id === "dragon") this.syncDragon();
    this.broadcast(this.worldMsg());
  }
  /** Luna de lobos: otra manada en los mismos puntos de salida mientras dure. */
  private syncWolfMoon() {
    const on = this.eventOn("wolfmoon");
    if (on && !this.wolfMoonIds.length) for (const s of MOB_SPAWN_POINTS.wolf) this.wolfMoonIds.push(this.spawnMob("wolf", s.x + 3, s.z + 3, "Lobo de la luna").id);
    if (!on && this.wolfMoonIds.length) { for (const id of this.wolfMoonIds) { this.ents.delete(id); for (const o of this.ents.values()) if (o.target === id) o.target = null; } this.wolfMoonIds = []; }
  }
  // ---- Jefe dragón ----
  private dragonId: number | null = null;
  private dragonDmg = new Map<string, number>(); // daño hecho por cada jugador (por nombre: sobrevive a reconexiones)
  private dragonGoneAt = 0; // tick en que desaparece el cadáver
  /** Aparece al empezar el evento "dragon" y se va al terminar (si nadie lo mató antes). */
  private syncDragon() {
    const on = this.eventOn("dragon");
    if (on && this.dragonId === null) {
      const d = this.spawn("boss", DRAGON.name, DRAGON_LAIR.x, DRAGON_LAIR.z, DRAGON.maxHp);
      d.level = DRAGON.level; d.dmg = DRAGON.damage; d.ry = Math.PI * 0.25; // mira hacia la ciudad
      this.dragonId = d.id; this.dragonDmg.clear(); this.dragonGoneAt = 0; // (el aviso lo da el propio evento)
    }
    if (!on && this.dragonId !== null) this.removeDragon();
  }
  private removeDragon() {
    const id = this.dragonId; if (id === null) return;
    this.ents.delete(id); for (const o of this.ents.values()) { if (o.target === id) o.target = null; if (o.sel === id) o.sel = null; }
    this.dragonId = null; this.dragonDmg.clear(); this.dragonGoneAt = 0;
  }
  /** Muerte del dragón: experiencia a todos los que lucharon y la montura a quien hizo una parte del daño. */
  private dragonSlain(d: Ent) {
    const total = [...this.dragonDmg.values()].reduce((a, b) => a + b, 0) || 1;
    const names: string[] = [];
    for (const [name, dmg] of this.dragonDmg) {
      const p = [...this.ents.values()].find(e => e.kind === "player" && e.persistent && e.name === name);
      if (!p) continue; // desconectado: se lo pierde
      names.push(name);
      this.gainXp(p, DRAGON.xp);
      if (dmg / total >= DRAGON.minShare && !p.mounts.includes("dragon")) {
        p.mounts.push("dragon"); p.mountSel = "dragon";
        this.events.push({ e: "note", to: p.id, text: "¡Has domado a Vermithrax! Ahora es tu montura: pulsa R para volar con él (elige montura en el inventario)." });
      }
      this.sendInv(p); this.save(p);
    }
    this.events.push({ e: "announce", text: names.length ? `¡Vermithrax ha caído! Lo derrotaron: ${names.join(", ")}.` : "¡Vermithrax ha caído!" });
    this.dragonGoneAt = this.tick + Math.round(DRAGON.despawnSec / DT);
    d.respawnAt = Number.MAX_SAFE_INTEGER; // el jefe no reaparece solo
  }
  /** Aliento de fuego: cono delante del dragón que daña a todos los que pille. */
  private breath(d: Ent) {
    const b = DRAGON.breath;
    this.events.push({ e: "breath", id: d.id, ry: d.ry });
    for (const t of [...this.ents.values()]) {
      if (t.kind !== "player" || !this.hostile(d, t)) continue;
      const dx = t.x - d.x, dz = t.z - d.z, r = Math.hypot(dx, dz);
      if (r > b.range + 1) continue;
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - d.ry), Math.cos(Math.atan2(dx, dz) - d.ry)));
      if (r < DRAGON.radius + 1 || off <= b.halfAngle) this.damage(d, t, b.mult, 0, true);
    }
  }
  /** IA del dragón: persigue al jugador más cercano sin alejarse de la guarida; sin nadie, vuelve y se cura. */
  private stepDragon(d: Ent) {
    const cur = d.target !== null ? this.ents.get(d.target) : undefined;
    const far = dist(d.x, d.z, DRAGON_LAIR.x, DRAGON_LAIR.z) > DRAGON.leash;
    if (!cur || cur.dead || cur.fly || inSafeZone(cur.x, cur.z) || far) {
      d.target = null;
      const n = far ? null : this.nearestPlayer(d, DRAGON.aggro);
      if (n) d.target = n.id;
      else { d.tx = DRAGON_LAIR.x; d.tz = DRAGON_LAIR.z; if (dist(d.x, d.z, DRAGON_LAIR.x, DRAGON_LAIR.z) < 3 && d.hp < d.maxHp) { d.hp = Math.min(d.maxHp, d.hp + Math.ceil(d.maxHp * 0.05 * DT)); if (d.hp === d.maxHp) this.dragonDmg.clear(); } }
    }
    const t = d.target !== null ? this.ents.get(d.target) : undefined;
    if (t && (d.breathCd -= DT) <= 0 && dist(d.x, d.z, t.x, t.z) <= DRAGON.breath.range) {
      d.ry = Math.atan2(t.x - d.x, t.z - d.z);
      this.breath(d); d.breathCd = DRAGON.breath.every; d.cooldownLeft = Math.max(d.cooldownLeft, 1.5); // tras escupir fuego no muerde enseguida
    }
  }

  private adminState(p: Ent) {
    const online = [...this.ents.values()].filter(e => e.kind === "player" && e.persistent).map(e => ({ name: e.name, user: e.acc?.user ?? "", level: e.level }));
    const accounts = this.store.listAccounts().map(a => ({ user: a.user, email: a.email ?? undefined, note: a.note ?? undefined, status: a.status, role: a.role, created: a.created, lastLogin: a.lastLogin ?? undefined, chars: this.store.listChars(a.id).map(c => c.name) }));
    this.send(p.id, { t: "adminState", accounts, online, events: [...this.worldEvents].filter(([, u]) => u > Date.now()).map(([id, until]) => ({ id, until })) });
  }
  private kickAccount(account: number, text: string) {
    for (const e of [...this.ents.values()]) if (e.kind === "player" && e.account === account) { this.send(e.id, { t: "kicked", text }); this.disconnect(e.id); }
  }
  private adminOp(p: Ent, m: Extract<ClientMsg, { t: "admin" }>) {
    const res = (ok: boolean, text: string, extra: { tempPass?: string; user?: string } = {}) => { this.send(p.id, { t: "adminResult", ok, text, ...extra }); this.adminState(p); };
    const target = "user" in m && typeof m.user === "string" ? this.store.findAccount(m.user) : undefined;
    switch (m.op) {
      case "refresh": this.adminState(p); return;
      case "approve": case "resetPass": {
        if (!target) return res(false, "No existe esa cuenta.");
        (m.op === "approve" ? this.auth.approve(target.user) : this.auth.resetPass(target.user)).then(pass => {
          if (!pass) return res(false, "No se pudo.");
          if (m.op === "resetPass") this.kickAccount(target.id, "El administrador ha cambiado tu contraseña. Entra con la nueva.");
          res(true, m.op === "approve" ? `Cuenta «${target.user}» aprobada.` : `Nueva contraseña temporal para «${target.user}».`, { tempPass: pass, user: target.user });
        });
        return;
      }
      case "reject":
        if (!target || target.status !== "pending") return res(false, "Solo se pueden rechazar solicitudes pendientes.");
        this.store.deleteAccount(target.id); return res(true, `Solicitud de «${target.user}» rechazada.`);
      case "ban": case "unban":
        if (!target) return res(false, "No existe esa cuenta.");
        if (target.role === "admin") return res(false, "No se puede bloquear a un administrador.");
        this.store.setStatus(target.id, m.op === "ban" ? "banned" : "active");
        if (m.op === "ban") this.kickAccount(target.id, "Tu cuenta ha sido bloqueada.");
        return res(true, m.op === "ban" ? `«${target.user}» bloqueada.` : `«${target.user}» desbloqueada.`);
      case "kick": {
        const e = [...this.ents.values()].find(x => x.kind === "player" && x.persistent && x.name === m.name);
        if (!e) return res(false, "Ese personaje no está conectado.");
        if (e.id === p.id) return res(false, "No puedes expulsarte a ti mismo.");
        this.send(e.id, { t: "kicked", text: "Un administrador te ha expulsado del juego." }); this.disconnect(e.id);
        return res(true, `«${m.name}» expulsado.`);
      }
      case "event": {
        if (!(m.id in WORLD_EVENTS)) return res(false, "Evento desconocido.");
        const min = Math.max(0, Math.min(24 * 60, Math.round(Number(m.minutes) || 0)));
        this.setEvent(m.id, min);
        if (min > 0) this.events.push({ e: "announce", text: `¡${WORLD_EVENTS[m.id].name}! ${WORLD_EVENTS[m.id].desc} (${min} min)` });
        return res(true, min > 0 ? `${WORLD_EVENTS[m.id].name}: ${min} min.` : `${WORLD_EVENTS[m.id].name} terminado.`);
      }
      case "announce": {
        const text = String(m.text ?? "").trim().slice(0, 200);
        if (!text) return res(false, "Escribe el aviso.");
        this.events.push({ e: "announce", text }); return res(true, "Aviso enviado.");
      }
    }
  }

  private join(p: Ent, rawName: string) {
    if (p.persistent) return; // solo se puede entrar una vez por conexión (antes de elegir clase se puede cambiar de nombre)
    if (p.acc?.mustChange) { this.send(p.id, { t: "joinError", reason: "auth" }); return; } // primero, cambiar la contraseña temporal
    if (this.requireAuth && p.account === null) { this.send(p.id, { t: "joinError", reason: "auth" }); return; } // antes, iniciar sesión
    const name = String(rawName).replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 16);
    if (name.length < 2) { this.send(p.id, { t: "joinError", reason: "invalid" }); return; }
    for (const o of this.ents.values()) if (o !== p && o.kind === "player" && o.named && o.name.toLowerCase() === name.toLowerCase()) {
      this.send(p.id, { t: "joinError", reason: "taken" }); return; // ya conectado
    }
    if (p.account !== null) {
      const can = this.auth.canPlay(p.account, name);
      if (!can.ok) { this.send(p.id, { t: "joinError", reason: can.reason }); return; }
      if (can.claim) this.store.setCharOwner(name, p.account); // personaje de antes de las cuentas: pasa a esta cuenta
    }
    p.name = name;
    p.named = true;
    const d = this.store.load(name);
    p.level = d?.level ?? 1; p.xp = d?.xp ?? 0; p.coins = d?.coins ?? 0; p.inv = d?.inv ?? {}; p.equip = d?.equip ?? {}; p.look = d?.look;
    p.skills = validSkills(d?.skillRanks, p.level);
    const mo = d?.mounts as { have?: unknown; sel?: unknown } | undefined; // monturas ganadas: solo ids válidos
    p.mounts = Array.isArray(mo?.have) ? (mo.have as unknown[]).filter((m): m is MountId => typeof m === "string" && m in MOUNTS) : [];
    p.mountSel = typeof mo?.sel === "string" && p.mounts.includes(mo.sel as MountId) ? mo.sel as MountId : null;
    p.completedQuests = d?.completedQuests ?? [];
    // principal: la guardada o, si no hay (partida que acabó la historia antes de añadir capítulos), la siguiente sin hacer
    p.quest = questOf(d?.quest)?.kind === "main" ? d!.quest : resumeMain(p.completedQuests); p.questCount = d?.quest === p.quest ? d?.questCount ?? 0 : 0;
    p.sides = (d?.sideQuests ?? []).filter(s => questOf(s.id)?.kind === "side" && !p.completedQuests.includes(s.id)).slice(0, MAX_SIDE_QUESTS);
    p.job = d?.job; p.jobLevel = d?.jobLevel ?? 1; p.jobXp = d?.jobXp ?? 0;
    this.giveTool(p, false); // quien ya tenía oficio de antes de las herramientas la recibe al entrar
    if (p.look) this.enter(p);
    else this.send(p.id, { t: "needLook", name }); // personaje nuevo (o anterior a las clases): falta elegir
  }
  private isAdmin(p: Ent) { return !!p.acc && p.acc.role === "admin" && !p.acc.mustChange; }
  /** Administrador: personaje al máximo (nivel, habilidades, oficio, monturas, barcas, herramientas, cañas y besantes). */
  private adminMax(p: Ent) {
    if (!this.isAdmin(p)) return;
    if (p.level < ADMIN_LEVEL) { p.level = ADMIN_LEVEL; p.xp = 0; }
    p.skills = maxedSkills(p.look, p.skills.pick);
    if (p.job) p.jobLevel = Math.max(p.jobLevel, ADMIN_JOB_LEVEL);
    p.mounts = Object.keys(MOUNTS) as MountId[];
    if (p.mountSel === null) p.mountSel = "dragon";
    for (const t of ["leviathan_rod", "pickaxe", "sickle", "skinning_knife"]) if (!p.inv[t]) this.addItem(p, t, 1);
    p.coins = Math.max(p.coins, ADMIN_COINS);
  }
  private enter(p: Ent) {
    if (p.account !== null) { // otra cuenta pudo crear este nombre mientras elegías la clase
      const o = this.store.charOwner(p.name);
      if (o !== undefined && o !== null && o !== p.account) { p.named = false; this.send(p.id, { t: "joinError", reason: "taken" }); return; }
    }
    // mientras elegía aspecto pudo recibir cobros por SQL (estaba desconectado para el mercado): se relee antes de guardar
    const fresh = this.store.load(p.name);
    if (fresh) { p.coins = fresh.coins ?? 0; p.inv = fresh.inv; }
    p.persistent = true;
    this.adminMax(p);
    this.applyStats(p, true);
    this.save(p);
    this.send(p.id, { t: "joined", name: p.name });
    this.sendInv(p);
    if (this.worldEvents.size) this.send(p.id, this.worldMsg()); // eventos en curso
  }

  handle(id: number, msg: ClientMsg) {
    const p = this.ents.get(id);
    if (!p || p.kind !== "player") return;
    switch (msg.t) {
      case "ping": // latencia: se responde al momento, sin esperar al tick
        if (typeof msg.n === "number" && Number.isFinite(msg.n)) this.send(p.id, { t: "pong", n: msg.n });
        if (typeof msg.rtt === "number" && Number.isFinite(msg.rtt)) p.rtt = Math.max(0, Math.min(FISHING.maxLag, msg.rtt / 1000)); // acotado: mentir no da más de maxLag
        break;
      case "register": {
        if (p.account !== null) return;
        const now = Date.now(); if (now - p.lastAuthMs < 2000) return; p.lastAuthMs = now; // sin avalanchas de solicitudes
        const r = this.auth.register(msg.user, msg.email, msg.note);
        this.send(p.id, r.ok ? { t: "registered", text: r.text } : { t: "authError", reason: "invalid", text: r.text });
        break;
      }
      case "login": case "resume": {
        if (p.account !== null || p.authBusy) return; // ya dentro, o esperando la respuesta anterior
        p.authBusy = true;
        const done = (r: AuthResult) => {
          p.authBusy = false;
          if (!this.ents.has(p.id)) return; // se desconectó mientras tanto
          if (!r.ok) { this.send(p.id, { t: "authError", reason: r.reason, text: r.text }); return; }
          p.account = r.account.id; p.acc = r.account;
          this.sendAuth(p, r.token);
        };
        const fail = () => { p.authBusy = false; this.send(p.id, { t: "authError", reason: "invalid", text: "No se pudo completar. Inténtalo de nuevo." }); };
        if (msg.t === "resume") done(this.auth.resume(msg.token));
        else this.auth.login(msg.user, msg.pass, msg.remember === true).then(done, fail);
        break;
      }
      case "changePass": {
        if (!p.acc || p.authBusy) return;
        p.authBusy = true;
        this.auth.changePass(p.acc, msg.pass).then(r => {
          p.authBusy = false; if (!this.ents.has(p.id)) return;
          if (!r.ok) this.send(p.id, { t: "authError", reason: "weak", text: r.text }); else this.sendAuth(p);
        }, () => { p.authBusy = false; });
        break;
      }
      case "admin": {
        if (!p.acc || p.acc.role !== "admin" || p.acc.mustChange) return; // solo administradores (y con su contraseña ya cambiada)
        this.adminOp(p, msg);
        break;
      }
      case "logout":
        this.auth.logout(msg.token);
        if (!p.persistent) p.account = null; // en pantalla de personajes: vuelve a la de entrada
        break;
      case "join":
        this.join(p, msg.name);
        break;
      case "create": {
        if (!p.named || p.persistent) return; // solo una vez, y después de tener nombre
        const look = validLook(msg.cls, msg.style, msg.tone);
        if (!look) return;
        p.look = look;
        this.enter(p);
        break;
      }
      case "input": {
        if (!p.persistent || ![msg.dx, msg.dz, msg.ry].every(Number.isFinite)) return;
        const m = Math.hypot(msg.dx, msg.dz), k = m > 1 ? 1 / m : 1; // nunca más rápido que la velocidad máxima
        if (this.subTick) { // lo que ya se anduvo de este tick con la entrada anterior
          const f = Math.max(p.mk, Math.min(1, (performance.now() - this.stepAt) / TICK_MS));
          p.mx += p.ix * (f - p.mk); p.mz += p.iz * (f - p.mk); p.mk = f;
        }
        if (p.chant && (msg.dx !== 0 || msg.dz !== 0)) this.breakChant(p, "El conjuro se rompe."); // moverse rompe el conjuro
        p.ix = msg.dx * k; p.iz = msg.dz * k; p.ry = p.chant ? p.ry : msg.ry; p.lastInput = this.tick;
        p.iy = typeof msg.dy === "number" && Number.isFinite(msg.dy) ? Math.max(-1, Math.min(1, msg.dy)) : 0;
        break;
      }
      case "pickMount": {
        if (!p.persistent || p.dead) return;
        const id = msg.id === null ? null : typeof msg.id === "string" && p.mounts.includes(msg.id) && !isBoat(msg.id) ? msg.id : undefined; // las barcas no son montura de tierra
        if (id === undefined) return;
        if (p.fly && p.y > 2.5 && !MOUNTS[id ?? mountOf(p.look)].flies) { this.events.push({ e: "note", to: p.id, text: "Aterriza antes de cambiar a una montura que no vuela." }); return; }
        p.mountSel = id; this.sendInv(p); this.save(p);
        break;
      }
      case "mount":
        if (!p.persistent || p.dead || p.swim || p.boat) return; // en el agua no se monta
        p.fly = msg.on === true;
        if (p.fly) { p.target = null; this.breakChant(p); } // montado no se combate
        break;
      case "boat": {
        if (!p.persistent || p.dead) return;
        if (msg.on === true) {
          if (p.boat) return;
          const b = this.bestBoat(p);
          if (!b) { this.note(p, "No tienes barca. La carpintera de ribera de Puerto Escama las vende."); return; }
          if (p.fly && p.y > 2.5) { this.note(p, "Aterriza antes de subir a tu barca."); return; }
          // un hueco donde la barca quepa mire hacia donde mire (si no, al girar junto a un muelle se quedaría encajada)
          const free = (x: number, z: number) => [0, 1, 2, 3].every(k => this.boatFits(b, x, z, (k * Math.PI) / 2 + Math.PI / 4)) && [0, 1, 2, 3].every(k => this.boatFits(b, x, z, (k * Math.PI) / 2));
          const spot = free(p.x, p.z) ? { x: p.x, z: p.z } : this.nearSpot(p.x, p.z, 6, free);
          if (!spot) { this.note(p, "Acércate al agua para subir a tu barca."); return; }
          this.standUp(p);
          p.fly = false; p.y = 0; p.swim = false; p.gather = null; p.target = null; p.dodge = null;
          if (spot.x !== p.x || spot.z !== p.z) p.ry = Math.atan2(spot.x - p.x, spot.z - p.z); // la proa hacia el agua
          p.x = p.tx = spot.x; p.z = p.tz = spot.z; p.boat = b;
        } else {
          if (!p.boat) return;
          const land = this.nearSpot(p.x, p.z, 5, (x, z) => !inWater(x, z));
          p.boat = null; p.gather = null;
          if (land) { p.x = p.tx = land.x; p.z = p.tz = land.z; } // si no hay tierra cerca, al agua: a nado
        }
        break;
      }
      case "shopBuy": this.shopBuy(p, String(msg.npc), String(msg.id)); break;
      case "shopSell": this.shopSell(p, String(msg.npc), String(msg.item), Number(msg.qty)); break;
      case "jump":
        // a pie o en montura de tierra (el caballo salta con su jinete); en la escoba, Espacio sube
        if (!p.persistent || p.dead || p.boat || (p.fly && MOUNTS[this.mountFor(p)].flies) || p.swim || this.tick - p.lastJump < JUMP_COOLDOWN_TICKS) return;
        p.lastJump = this.tick;
        this.events.push({ e: "jump", id });
        break;
      case "dodge": {
        // rodada: no nadando, montado, sentado, aturdido ni muerto (margen de 0,15 s por el jitter de la red)
        if (!p.persistent || p.dead || p.fly || p.swim || p.boat || p.stun > 0 || p.pose || p.dodge || p.dodgeCd > 0.15 || ![msg.dx, msg.dz].every(Number.isFinite)) return;
        const m = Math.hypot(msg.dx, msg.dz);
        const dx = m < 0.1 ? -Math.sin(p.ry) : msg.dx / m, dz = m < 0.1 ? -Math.cos(p.ry) : msg.dz / m; // quieto: hacia atrás
        p.dodge = { dx, dz, t: 0 }; p.dodgeCd = DODGE.cd; p.iframe = DODGE.iframes;
        p.gather = null; p.tx = p.x; p.tz = p.z; // cancela la faena y el destino del clic (el objetivo se mantiene)
        this.events.push({ e: "dodge", id, dx: Math.round(dx * 100) / 100, dz: Math.round(dz * 100) / 100 });
        break;
      }
      case "moveTo":
        if (!p.persistent || p.dead || !Number.isFinite(msg.x) || !Number.isFinite(msg.z)) return;
        p.target = null; this.breakChant(p, "El conjuro se rompe.");
        [p.tx, p.tz] = clampXZ(msg.x, msg.z); // validar siempre en el servidor
        break;
      case "attack": {
        const t = this.ents.get(msg.target);
        if (!p.persistent || p.dead || p.fly || p.swim || p.boat || !t || t.id === p.id || t.dead || t.fly) return;
        if (inSafeZone(p.x, p.z) || inSafeZone(t.x, t.z)) return; // ciudad: sin combate
        if (t.kind === "player" && !this.hostile(p, t)) return; // a otro jugador solo con el modo PvP los dos
        p.target = t.id; p.sel = t.id;
        break;
      }
      case "skill": {
        const slot = Number(msg.slot), eq = Number.isInteger(slot) ? equippedSkills(p.look, p.skills)[slot] : undefined;
        if (!eq || eq.rank < 1) return; // la definitiva (y cualquier habilidad) hay que aprenderla
        const sk = eq.sk;
        if (!p.persistent || p.dead || p.fly || p.swim || p.boat || p.stun > 0 || p.chant || p.skillCd[slot]! > DT) return; // un tick de margen: la tecla pulsada justo al acabar la recarga vale
        const ct = castTime(sk);
        if (ct > 0) { this.startChant(p, slot, eq.key, sk, ct); break; } // definitiva épica: primero el conjuro
        this.lastChain = [];
        const to = this.cast(p, sk);
        if (to === false) return; // sin objetivo válido: no gasta el enfriamiento
        p.gather = null; // combatir interrumpe la faena
        p.skillCd[slot] = sk.cd * (passiveOf(p.look)?.cdMult ?? 1);
        this.events.push({ e: "cast", id, slot, k: eq.key, to: to ?? undefined, chain: this.lastChain.length ? this.lastChain : undefined });
        break;
      }
      case "select":
        if (!p.persistent) return;
        p.sel = msg.target === null ? null : this.ents.has(Number(msg.target)) ? Number(msg.target) : null;
        if (p.target !== p.sel) p.target = null; // cambiar de objetivo (o soltarlo) detiene el ataque
        break;
      case "job": {
        const job = jobOf(msg.job);
        const guildMaster = npcOf("guild_master")!;
        if (!p.persistent || p.dead || !job || dist(p.x, p.z, guildMaster.x, guildMaster.z) > TALK_RANGE + 1) return;
        if (p.job !== job.id) { p.jobLevel = 1; p.jobXp = 0; p.gather = null; } // cada oficio empieza de cero
        p.job = job.id;
        this.giveTool(p, true);
        if (p.quest === "guild") this.advanceQuest(p);
        this.sendInv(p); this.save(p);
        break;
      }
      case "changeClass": {
        const guildMaster = npcOf("guild_master")!;
        if (!p.persistent || p.dead || dist(p.x, p.z, guildMaster.x, guildMaster.z) > TALK_RANGE + 1) return;
        const look = validLook(msg.cls, msg.style, msg.tone);
        if (!look) return;
        if (p.look?.[0] !== look[0]) { p.skills = START_SKILLS(); this.note(p, "Nueva clase: tus puntos de habilidad vuelven a estar libres (K)."); } // otra clase, otras habilidades
        p.look = look;
        this.adminMax(p);
        this.applyStats(p, true);
        this.sendInv(p); this.save(p);
        break;
      }
      case "adminForm": { // Ñ: el administrador elige clase o forma en el selector (sin `form`: la siguiente), en cualquier sitio
        if (!p.persistent || p.dead || !this.isAdmin(p) || !p.look) return;
        const cur = ADMIN_FORMS.findIndex(([c, st]) => c === p.look![0] && st === p.look![1]);
        const pick = Number.isInteger(msg.form) && msg.form! >= 0 && msg.form! < ADMIN_FORMS.length ? msg.form! : (cur + 1) % ADMIN_FORMS.length; // la elegida en el selector o la siguiente
        if (pick === cur) return;
        const [cls, style] = ADMIN_FORMS[pick]!;
        p.look = [cls, style, p.look[2]];
        p.skills = maxedSkills(p.look);
        this.adminMax(p);
        this.applyStats(p, true);
        this.note(p, `Forma: ${styleOf(p.look)?.title ?? classOf(cls)?.name ?? cls}.`);
        this.sendInv(p); this.save(p);
        break;
      }
      case "skillUp": {
        if (!p.persistent) return;
        const slot = Number(msg.slot), opt = slot === SKILL_SLOTS - 1 ? 0 : Number(msg.opt);
        const why = canRankUp(p.look, p.level, p.skills, slot, opt);
        if (why) { this.note(p, why); this.sendInv(p); return; }
        const key = skillKey(slot, opt), rank = (p.skills.ranks[key] ?? 0) + 1;
        p.skills.ranks[key] = rank;
        const sk = skillOptions(p.look, slot)[opt];
        if (rank === 1 && slot < SKILL_SLOTS - 1) { p.skills.pick[slot] = opt; p.skillCd[slot] = Math.max(p.skillCd[slot]!, 2); } // la recién aprendida se equipa
        this.note(p, rank === 1 ? `Has aprendido ${sk?.name ?? "una habilidad"}.` : `${sk?.name ?? "Habilidad"}: rango ${rank}.`);
        this.sendInv(p); this.save(p);
        break;
      }
      case "skillPick": {
        if (!p.persistent) return;
        const slot = Number(msg.slot), opt = Number(msg.opt);
        if (!Number.isInteger(slot) || slot < 0 || slot >= SKILL_SLOTS - 1 || !Number.isInteger(opt) || !skillOptions(p.look, slot)[opt]) return;
        if ((p.skills.ranks[skillKey(slot, opt)] ?? 0) < 1) { this.note(p, "Primero tienes que aprender esa habilidad."); return; }
        if (p.skills.pick[slot] !== opt) { p.skills.pick[slot] = opt; p.skillCd[slot] = Math.max(p.skillCd[slot]!, 2); } // cambiar en pleno combate tiene un pequeño coste
        this.sendInv(p); this.save(p);
        break;
      }
      case "skillReset": {
        if (!p.persistent) return;
        if (this.tick - p.lastHit < REST_AFTER_HIT / DT) { this.note(p, "No puedes reorganizar tus habilidades en pleno combate."); return; }
        p.skills = START_SKILLS();
        this.adminMax(p);
        this.note(p, "Has recuperado todos tus puntos de habilidad.");
        this.sendInv(p); this.save(p);
        break;
      }
      case "questTalk": {
        if (!p.persistent || p.dead) return;
        const npc = npcOf(msg.npc);
        if (!npc || dist(p.x, p.z, npc.x, npc.z) > TALK_RANGE + 1) return;
        this.talkToNpc(p, npc.id);
        break;
      }
      case "gather": {
        this.startGather(p, msg.node, msg.corpse);
        break;
      }
      case "hook": {
        this.hook(p);
        break;
      }
      case "pvp": {
        if (!p.persistent) return;
        const on = !!msg.on; if (on === p.pvp) return;
        if (!on && this.tick - p.pvpAt < PVP.offAfter / DT) { this.note(p, `Sigues en combate contra jugadores: podrás quitarte el modo PvP tras ${PVP.offAfter} s sin luchar.`); return; }
        p.pvp = on;
        this.note(p, on ? "Modo PvP activado: fuera de la ciudad, otros jugadores con el modo PvP pueden atacarte (y tú a ellos)." : "Modo PvP desactivado.");
        if (!on && p.target !== null && this.ents.get(p.target)?.kind === "player") p.target = null;
        break;
      }
      case "sit": {
        this.sit(p, Number(msg.seat));
        break;
      }
      case "questAccept": {
        if (!p.persistent || p.dead) return;
        const q = questOf(msg.id), npc = q && npcOf(q.giver);
        if (!q || !npc || dist(p.x, p.z, npc.x, npc.z) > TALK_RANGE + 1) return;
        if (!offersOf(npc.id, this.questPlayer(p), p.sides.map(s => s.id)).some(o => o.q.id === q.id && !o.lock)) return;
        if (p.sides.length >= MAX_SIDE_QUESTS) { this.note(p, `Ya llevas ${MAX_SIDE_QUESTS} misiones secundarias: termina o abandona alguna.`); return; }
        p.sides.push({ id: q.id, n: 0 });
        this.sendInv(p); this.save(p);
        break;
      }
      case "questAbandon": {
        if (!p.persistent) return;
        const before = p.sides.length; p.sides = p.sides.filter(s => s.id !== msg.id);
        if (p.sides.length !== before) { this.sendInv(p); this.save(p); }
        break;
      }
      case "questProgress": {
        if (!p.persistent || p.dead || msg.kind !== "pray") return;
        this.progressPray(p);
        break;
      }
      case "mkOpen": case "mkBook": case "mkPlace": case "mkCancel": case "mkClaim": case "mkSellNpc":
        this.handleMarket(p, msg);
        break;
      case "chat": {
        const text = String(msg.text).slice(0, 120).trim();
        if (text.startsWith("/")) { this.emote(p, text.split(/\s+/)[0]!.toLowerCase()); break; } // gestos: /saludar, /sentarse...
        if (text) this.events.push({ e: "chat", from: id, name: p.name, text });
        break;
      }
      case "equip": {
        const def = ITEMS[msg.item];
        if (!def?.slot || !this.takeItem(p, msg.item)) return;
        const old = p.equip[def.slot];
        if (old) this.addItem(p, old, 1);
        p.equip[def.slot] = def.id;
        this.applyStats(p, false); this.sendInv(p); this.save(p);
        break;
      }
      case "unequip": {
        const cur = p.equip[msg.slot];
        if (!cur) return;
        delete p.equip[msg.slot];
        this.addItem(p, cur, 1);
        this.applyStats(p, false); this.sendInv(p); this.save(p);
        break;
      }
    }
  }

  // ---- Casa de subastas (la lógica vive en market.ts; aquí solo se valida el acceso) ----
  private handleMarket(p: Ent, msg: Extract<ClientMsg, { t: `mk${string}` }>) {
    if (!p.persistent || p.dead) return;
    const now = Date.now();
    if (now - (this.mkLast.get(p.id) ?? 0) < MARKET_RATE_MS) { this.send(p.id, { t: "mkResult", ok: false, reason: "rate", text: "Más despacio, por favor." }); return; }
    this.mkLast.set(p.id, now);
    const au = npcOf("auctioneer")!;
    if (dist(p.x, p.z, au.x, au.z) > MARKET_RANGE) { this.send(p.id, { t: "mkResult", ok: false, reason: "far", text: "Acércate al subastador." }); return; }
    const m = msg as Record<string, unknown>;
    const bad = (): MkResult => ({ ok: false, reason: "invalid", text: "Petición no válida." });
    let res: MkResult | undefined;
    switch (msg.t) {
      case "mkOpen":
        res = this.market.open(p);
        this.send(p.id, this.market.board());
        break;
      case "mkBook":
        if (typeof m.item !== "string" || !isTradable(m.item)) res = bad();
        else this.send(p.id, { t: "mkBook", book: this.market.book(m.item) });
        break;
      case "mkPlace":
        res = typeof m.item === "string" && typeof m.price === "number" && typeof m.qty === "number" ? this.market.place(p, m.side as "buy" | "sell", m.item, m.price, m.qty) : bad();
        break;
      case "mkCancel":
        res = typeof m.order === "number" ? this.market.cancel(p, m.order) : bad();
        break;
      case "mkClaim": res = this.market.claim(p); break;
      case "mkSellNpc":
        res = typeof m.item === "string" && typeof m.qty === "number" ? this.market.sellNpc(p, m.item, m.qty) : bad();
        break;
    }
    if (!res) return;
    if (!res.ok || msg.t !== "mkOpen") this.send(p.id, { t: "mkResult", ok: res.ok, reason: res.reason, text: res.text });
  }

  // ---- Tiendas de Puerto Escama (shop.ts) ----
  private shopCheck(p: Ent, npcId: string) {
    if (!p.persistent || p.dead) return undefined;
    const now = Date.now(); if (now - p.lastShop < 150) return undefined; p.lastShop = now;
    const npc = npcOf(npcId), shop = SHOPS[npcId];
    if (!npc || !shop) return undefined;
    if (dist(p.x, p.z, npc.x, npc.z) > SHOP_RANGE + 0.5) { this.send(p.id, { t: "shopResult", ok: false, text: `Acércate a ${npc.name}.` }); return undefined; }
    return shop;
  }
  private shopBuy(p: Ent, npcId: string, id: string) {
    const shop = this.shopCheck(p, npcId), e = shop?.sells.find(s => s.id === id);
    if (!shop || !e) return;
    const fail = (text: string) => this.send(p.id, { t: "shopResult", ok: false, text });
    if (e.minJob && (p.job !== "fisher" || p.jobLevel < e.minJob)) return fail(`Hace falta ser pescador de nivel ${e.minJob}.`);
    if (e.boat && p.mounts.includes(e.boat)) return fail(`Ya tienes ${MOUNTS[e.boat].name.toLowerCase()}.`);
    if (e.item && (p.inv[e.item] ?? 0) > 0) return fail(`Ya tienes ${ITEMS[e.item]?.name.toLowerCase() ?? e.item}.`);
    if (p.coins < e.price) return fail(`No te llega: cuesta ${e.price} besantes.`);
    p.coins -= e.price;
    if (e.boat) { p.mounts.push(e.boat); this.note(p, `¡${MOUNTS[e.boat].name} es tuyo! Métete en el agua (o ponte al borde de un muelle) y pulsa R para subir.`); }
    if (e.item) { this.addItem(p, e.item, 1); this.events.push({ e: "loot", to: p.id, item: e.item, qty: 1 }); }
    this.send(p.id, { t: "shopResult", ok: true, text: `Comprado por ${e.price} besantes.` });
    this.sendInv(p); this.save(p);
  }
  private shopSell(p: Ent, npcId: string, item: string, qty: number) {
    const shop = this.shopCheck(p, npcId);
    if (!shop) return;
    const unit = fishPrice(item, shop), have = p.inv[item] ?? 0, n = Math.floor(qty);
    if (!unit || !Number.isFinite(n) || n < 1 || n > have) { this.send(p.id, { t: "shopResult", ok: false, text: "Eso no te lo compro." }); return; }
    if (n === have) delete p.inv[item]; else p.inv[item] = have - n;
    p.coins += unit * n;
    this.send(p.id, { t: "shopResult", ok: true, text: `Vendido: ${n} × ${ITEMS[item]?.name ?? item} por ${unit * n} besantes.` });
    this.sendInv(p); this.save(p);
  }

  // ---- Combate ----
  /** A quién puede dañar `p` ahora mismo (fuera de la ciudad, en el suelo, vivo). */
  /** Empieza el conjuro de una definitiva épica (EPICS): el jugador se queda quieto recitando; al acabar, finishChant. */
  private startChant(p: Ent, slot: number, key: string, sk: SkillDef, dur: number) {
    if (sk.kind !== "heal" && sk.kind !== "buff" && inSafeZone(p.x, p.z)) { this.note(p, "Dentro de la ciudad no se combate. Sal por una puerta."); return; }
    p.chant = { slot, sk, key, left: dur, x: p.x, z: p.z };
    p.target = null; p.gather = null; p.tx = p.x; p.tz = p.z; p.ix = p.iz = 0; p.mx = p.mz = 0;
    if (p.pose) this.standUp(p);
    // lo que señala: tu objetivo si está a tiro del golpe; si no, delante de ti
    const e = epicOf(sk), r = epicRadius(sk), sel = p.sel !== null ? this.ents.get(p.sel) : undefined;
    let at: [number, number] | undefined;
    if (e?.kneel || e?.roar) {
      const ahead = e.roar ? 12 : 9;
      at = sel && !sel.dead && dist(p.x, p.z, sel.x, sel.z) < r ? [sel.x, sel.z] : [p.x + Math.sin(p.ry) * ahead, p.z + Math.cos(p.ry) * ahead];
      at = [Math.round(at[0] * 10) / 10, Math.round(at[1] * 10) / 10];
    }
    this.events.push({ e: "chant", id: p.id, slot, k: key, dur, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10, ry: Math.round(p.ry * 100) / 100, at });
  }
  /** Rompe el conjuro (te moviste, te aturdieron, montaste…). */
  private breakChant(p: Ent, why?: string) {
    if (!p.chant) return;
    p.chant = null;
    this.events.push({ e: "chantEnd", id: p.id });
    if (why) this.note(p, why);
  }
  /** Avanza el conjuro un tick; al acabar se lanza la habilidad como cualquier otra. */
  private stepChant(p: Ent) {
    const c = p.chant!;
    if (p.dead || p.fly || p.swim || p.boat || p.stun > 0 || p.dodge || Math.hypot(p.x - c.x, p.z - c.z) > 0.6) { this.breakChant(p, p.dead ? undefined : "El conjuro se rompe."); return; }
    if ((c.left -= DT) > 0) return;
    p.chant = null;
    this.lastChain = [];
    const to = this.cast(p, c.sk);
    if (to === false) { this.events.push({ e: "chantEnd", id: p.id }); return; } // (p. ej. ha entrado en la ciudad)
    p.skillCd[c.slot] = c.sk.cd * (passiveOf(p.look)?.cdMult ?? 1);
    this.events.push({ e: "cast", id: p.id, slot: c.slot, k: c.key, to: to ?? undefined });
    const e = epicOf(c.sk);
    if (e?.weather) this.events.push({ e: "weather", kind: e.weather, sec: e.weatherSec ?? 240, text: e.weatherMsg });
  }
  private hostile(p: Ent, t: Ent | undefined): t is Ent {
    if (t && p.kind === "player" && t.kind === "player" && !(p.pvp && t.pvp)) return false; // entre jugadores, solo si los dos lo quieren
    return !!t && t !== p && !t.dead && !t.fly && !t.boat && t.y <= 2.5 && (t.kind !== "player" || t.persistent) && !inSafeZone(t.x, t.z);
  }
  /** Ejecuta una habilidad. Devuelve el id del objetivo, null si no tiene, o false si no se pudo lanzar. */
  private cast(p: Ent, sk: SkillDef): number | null | false {
    const heal = () => {
      if (!sk.heal) return;
      // curas de grupo (fuego fatuo, bendición de las olas, diluvio, La Creación): también a los jugadores cercanos
      if (sk.radius !== undefined && (sk.kind === "heal" || sk.kind === "buff" || sk.vfx === "deluge")) {
        for (const o of this.ents.values()) if (o.kind === "player" && o.persistent && !o.dead && dist(p.x, p.z, o.x, o.z) <= sk.radius) this.healBy(o, o.maxHp * sk.heal);
        return;
      }
      const amount = Math.min(p.maxHp - p.hp, Math.round(p.maxHp * sk.heal));
      if (amount > 0) { p.hp += amount; this.events.push({ e: "heal", id: p.id, amount }); }
    };
    if (sk.kind === "heal") { heal(); return null; }
    if (sk.kind === "buff") { p.buff = sk.buff ?? null; p.buffLeft = sk.dur ?? 0; heal(); return null; }
    if (sk.kind === "blink") {
      // avanza a pasos cortos; se detiene si un obstáculo lo desvía (no atraviesa muros)
      const dx = Math.sin(p.ry), dz = Math.cos(p.ry);
      for (let d = 0.5; d <= (sk.range ?? 0); d += 0.5) {
        const wx = p.x + dx * 0.5, wz = p.z + dz * 0.5, [nx, nz] = resolveCollisions(wx, wz, 0.4, p.y);
        if (Math.hypot(nx - wx, nz - wz) > 0.05) break;
        p.x = nx; p.z = nz;
      }
      p.tx = p.x; p.tz = p.z; p.target = null;
      return null;
    }
    if (inSafeZone(p.x, p.z)) return false; // ciudad: sin combate
    const el = elementOf(sk);
    if (sk.kind === "aoe") {
      const r = epicRadius(sk), pull = epicOf(sk)?.pull;
      if (pull) for (const t of this.ents.values()) if (t.kind === "mob" && this.hostile(p, t) && dist(p.x, p.z, t.x, t.z) <= pull) { t.pull = { x: p.x, z: p.z, left: epicOf(sk)?.pullSec ?? 2 }; this.cancelTele(t); }
      for (const t of [...this.ents.values()]) if (this.hostile(p, t) && dist(p.x, p.z, t.x, t.z) <= r) this.damage(p, t, sk.mult, sk.stun, true, false, { el });
      const fd = epicOf(sk)?.field;
      if (fd) this.fields.push({ owner: p.id, x: p.x, z: p.z, r, left: fd.sec, t: fd.every, every: fd.every, mult: fd.mult, el });
      this.fellTrees(p.x, p.z, sk);
      heal();
      return null;
    }
    // strike / charge: el seleccionado, si no el que atacas y, si no, la criatura más cercana a tu alcance
    const range = sk.range ?? PLAYER.range;
    const inReach = (o: Ent | undefined): o is Ent => this.hostile(p, o) && dist(p.x, p.z, o.x, o.z) <= range + 0.5; // misma tolerancia que el cliente (el objetivo se mueve)
    let t = p.sel !== null ? this.ents.get(p.sel) : undefined;
    if (!inReach(t)) t = p.target !== null ? this.ents.get(p.target) : undefined;
    if (!inReach(t)) {
      t = undefined; let bd = range + 0.5;
      for (const o of this.ents.values()) { const d = dist(p.x, p.z, o.x, o.z); if (o.kind !== "player" && this.hostile(p, o) && d <= bd) { bd = d; t = o; } }
    }
    if (!t) return false;
    const d = dist(p.x, p.z, t.x, t.z);
    if (sk.kind === "charge" && d > 1.6) {
      [p.x, p.z] = resolveCollisions(t.x + ((p.x - t.x) / d) * 1.5, t.z + ((p.z - t.z) / d) * 1.5, 0.4, p.y);
      p.tx = p.x; p.tz = p.z;
    }
    p.ry = Math.atan2(t.x - p.x, t.z - p.z);
    p.target = t.id; p.sel = t.id;
    const id = t.id, first = { id, x: t.x, z: t.z };
    this.damage(p, t, sk.mult, sk.stun, true, false, { el });
    if (el === "lightning") { // el rayo salta a los enemigos cercanos (criaturas y jefe, nunca jugadores) con menos daño
      const cands = [...this.ents.values()].filter(o => o.kind !== "player" && this.hostile(p, o));
      this.lastChain = (sk.chain ?? CHAIN.jumps) > 0 ? chainTargets(first, cands, sk.chain ?? CHAIN.jumps) : [];
      for (const cid of this.lastChain) { const o = this.ents.get(cid); if (o && this.hostile(p, o)) this.damage(p, o, (sk.mult ?? 1) * CHAIN.frac, 0, true, false, { el, chain: true }); }
    }
    heal();
    return id;
  }
  /** Árboles derribados o quemados: índice de TREES → tick en que vuelven a crecer y cómo cayeron. */
  private treeDown = new Map<number, { until: number; how: 1 | 2 }>();
  /** El área de la habilidad derriba (golpes, olas) o quema los árboles cercanos (ver env.ts); dejan de chocar. */
  private fellTrees(x: number, z: number, sk: SkillDef) {
    const env = envOfArea(sk); if (!env.fell) return;
    const trees = treesIn(x, z, env.fellR); if (!trees.length) return;
    const until = this.tick + Math.round(TREE_REGROW_SEC / DT);
    for (const i of trees) { this.treeDown.set(i, { until, how: env.fell }); setTreeDown(i, true); }
    this.events.push({ e: "fell", trees, x, z, how: env.fell });
  }
  /** Saltos de la última cadena de rayo lanzada (los recoge el evento `cast`). */
  private lastChain: number[] = [];

  /** `o.el`: elemento de la habilidad (efectos extra) · `o.dot`: tic de quemadura de ese daño fijo · `o.chain`: salto de un rayo. */
  private damage(from: Ent, to: Ent, mult = 1, stun = 0, skill = false, combo = false, o: { el?: ElementId; dot?: number; chain?: boolean } = {}) {
    if (inSafeZone(from.x, from.z) || inSafeZone(to.x, to.z)) { from.target = null; return; }
    if (from.fly || to.fly || to.y > 2.5) { from.target = null; return; } // fuera del alcance: en el aire
    if (o.dot === undefined && to.iframe > 0) { this.events.push({ e: "evade", id: to.id, from: from.id }); return; } // rodando: el golpe no llega
    if (to.kind === "mob" && from.kind === "player") this.callHelp(to, from);
    const pa = from.kind === "player" ? passiveOf(from.look) : undefined, pd = to.kind === "player" ? passiveOf(to.look) : undefined;
    if (to.kind !== "player" && to.target === null) to.target = from.id; // el golpeado responde
    if (to.kind === "boss" && from.kind === "player") this.dragonDmg.set(from.name, (this.dragonDmg.get(from.name) ?? 0) + Math.min(to.hp, Math.max(1, o.dot ?? from.dmg * mult)));
    to.lastHit = this.tick; if (to.pose) this.standUp(to); // un golpe interrumpe el descanso
    const el = o.el && o.el !== "physical" ? o.el : undefined, dot = o.dot !== undefined;
    if (!dot && pd?.block && Math.random() < pd.block) { this.events.push({ e: "hit", from: from.id, to: to.id, dmg: 0, sk: skill || undefined, block: true, el }); return; }
    const crit = !dot && !!pa?.crit && Math.random() < pa.crit;
    const rage = pa?.rage ? 1 + pa.rage * (1 - from.hp / from.maxHp) : 1;
    const arcane = el === "arcane" && (to.burn !== null || to.slow > 0 || to.stun > 0) ? ARCANE_BONUS : 1; // arcano: más daño a quien ya sufre un estado
    let dmg = dot ? o.dot! : Math.max(1, Math.round(from.dmg * mult * rage * arcane * (crit ? pa!.critMult ?? 2 : 1) * (from.buff ? BUFFS[from.buff].dealt : 1)) - to.defense);
    if (!dot && to.buff) dmg = Math.max(1, Math.round(dmg * BUFFS[to.buff].taken));
    if (!dot && pd?.taken) dmg = Math.max(1, Math.round(dmg * pd.taken));
    const pvp = from.kind === "player" && to.kind === "player";
    if (pvp) { dmg = Math.max(1, Math.round(dmg * PVP.dmgMult)); from.pvpAt = to.pvpAt = this.tick; }
    if (to.kind === "mob" && stun > 0) { to.stun = Math.max(to.stun, stun); this.cancelTele(to); } // aturdir corta su ataque anunciado
    if (!dot && el === "fire") to.burn = pa?.burn // quema: no se acumula, se renueva (Pira viva: más larga)
      ? { from: from.id, dmg: Math.max(1, Math.round(dmg * pa.burn)), left: Math.max(1, Math.round(pa.burnSec ?? BURN.ticks)), t: BURN.every }
      : { from: from.id, dmg: burnTickDmg(dmg), left: BURN.ticks, t: BURN.every };
    if (!dot && (el === "frost" || el === "water") && to.kind === "mob") to.slow = SLOW.dur; // si además congela, el tiempo de ralentización espera a que se descongele
    to.hp = Math.max(0, to.hp - dmg);
    this.events.push({ e: "hit", from: from.id, to: to.id, dmg, sk: skill || undefined, crit: crit || undefined, combo: combo || undefined, el, dot: dot || undefined, chain: o.chain || undefined });
    if (pa?.lifesteal) this.healBy(from, dmg * pa.lifesteal);
    if (to.hp > 0) return;
    if (pa?.killHeal) this.healBy(from, from.maxHp * pa.killHeal);
    to.dead = true; this.standUp(to); this.breakChant(to);
    to.target = null; to.tele = null; to.dash = null; to.dodge = null; to.burn = null; to.slow = 0;
    to.respawnAt = this.tick + Math.round((to.kind === "player" ? PLAYER.respawnSec : mobOf(to.mob).respawnSec) / DT);
    this.events.push({ e: "death", id: to.id, killer: from.id });
    if (to.kind === "mob" && from.kind === "player") this.reward(from, to.mob ?? "wolf");
    if (to.kind === "boss") this.dragonSlain(to);
  }

  /** Cura (redondeando) y avisa a los clientes. */
  private healBy(e: Ent, amount: number) {
    const n = Math.min(e.maxHp - e.hp, Math.round(amount));
    if (n > 0 && !e.dead) { e.hp += n; this.events.push({ e: "heal", id: e.id, amount: n }); }
  }

  // ---- Combate: combo, ataques anunciados e IA de las criaturas (docs/adr-002-combate.md) ----
  /** Rejilla de criaturas vivas (celdas de HELP_R m) y quién persigue a quién: se rehacen al empezar cada tick (O(n)). */
  private mobGrid = new Map<number, Ent[]>();
  private attackers = new Map<number, Ent[]>();
  private indexMobs() {
    this.mobGrid.clear(); this.attackers.clear();
    for (const e of this.ents.values()) {
      if (e.kind !== "mob" || e.dead) continue;
      const k = cellOf(e.x, e.z); let c = this.mobGrid.get(k); if (!c) this.mobGrid.set(k, c = []); c.push(e);
      if (e.target !== null) { let g = this.attackers.get(e.target); if (!g) this.attackers.set(e.target, g = []); g.push(e); }
    }
  }
  /** Al ser atacada, las de su tipo a menos de HELP_R m que estén libres se unen (manadas de lobos, grupos de bandidos). */
  private callHelp(m: Ent, p: Ent) {
    const cx = Math.floor(m.x / HELP_R), cz = Math.floor(m.z / HELP_R);
    for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
      for (const o of this.mobGrid.get(cellKey(ix, iz)) ?? []) {
        if (o === m || o.mob !== m.mob || o.dead || o.target !== null || o.fleeT > 0 || !this.ents.has(o.id)) continue;
        if (dist(o.x, o.z, m.x, m.z) <= HELP_R) o.target = p.id;
      }
    }
  }
  /** Golpe normal de un jugador: el 3.er golpe seguido al mismo objetivo (sin moverse más de COMBO.moveTol s entre medias) es un combo. */
  private autoHit(p: Ent, t: Ent) {
    const c = p.combo;
    if (c.tgt !== t.id || c.moveT > COMBO.moveTol || this.tick - c.last > COMBO.gap / DT) c.n = 0;
    c.tgt = t.id; c.n++; c.moveT = 0; c.last = this.tick;
    const combo = c.n >= COMBO.hits;
    if (combo) c.n = 0;
    this.damage(p, t, combo ? COMBO.mult : 1, 0, false, combo);
    if (combo && !t.dead && t.kind === "mob") { // empujón
      const d = dist(p.x, p.z, t.x, t.z) || 1;
      [t.x, t.z] = resolveCollisions(t.x + ((t.x - p.x) / d) * COMBO.push, t.z + ((t.z - p.z) / d) * COMBO.push, mobOf(t.mob).radius);
      t.tx = t.x; t.tz = t.z;
    }
  }
  /** Anula un ataque anunciado a medias (aturdida o muerta): ms 0 avisa al cliente para borrar la zona. */
  private cancelTele(m: Ent) {
    if (!m.tele) return;
    this.events.push({ e: "telegraph", id: m.id, shape: m.tele.shape, x: m.tele.x, z: m.tele.z, ry: m.tele.ry, r: m.tele.r, ms: 0 });
    m.tele = null;
  }
  private startTele(m: Ent, md: MobDef, t: Ent) {
    const sp = md.special, ry = Math.atan2(t.x - m.x, t.z - m.z);
    const z: TeleZone = sp.at === "target" ? { shape: "circle", x: t.x, z: t.z, ry, r: sp.r }
      : sp.shape === "circle" ? { shape: "circle", x: m.x, z: m.z, ry, r: sp.r }
      : sp.shape === "line" ? { shape: "line", x: m.x, z: m.z, ry, r: sp.r, len: sp.len } : { shape: "cone", x: m.x, z: m.z, ry, r: sp.r, a: sp.a };
    const r2 = (v: number) => Math.round(v * 100) / 100;
    m.tele = { ...z, left: sp.wind }; m.ry = ry; m.spCd = sp.cd; m.tx = m.x; m.tz = m.z;
    this.events.push({ e: "telegraph", id: m.id, shape: z.shape, x: r2(z.x), z: r2(z.z), ry: r2(z.ry), r: z.r, len: z.len, a: z.a, ms: Math.round(sp.wind * 1000) });
  }
  /** Fin de la preparación: golpe fuerte a quien siga dentro (esquivando o fuera, se libra) y, si es un salto, lo da. */
  private resolveTele(m: Ent, md: MobDef) {
    const z = m.tele!; m.tele = null;
    for (const p of [...this.ents.values()]) if (p.kind === "player" && !p.swim && this.hostile(m, p) && inTeleZone(z, p.x, p.z, 0.4)) this.damage(m, p, md.special.mult, 0, true);
    if (md.special.dash) m.dash = { dx: Math.sin(z.ry), dz: Math.cos(z.ry), left: z.len ?? 0 };
    m.cooldownLeft = Math.max(m.cooldownLeft, 0.6);
  }
  /** IA de una criatura (objetivo ya elegido): salto en curso, preparación, huida, ataque anunciado, golpe y colocación. */
  private stepMob(e: Ent, md: MobDef) {
    if (e.dash) { // salto o embestida: rápido y sin atravesar obstáculos
      let s = Math.min(e.dash.left, DASH_SPEED * DT); e.dash.left -= s;
      while (s > 1e-6) { const k = Math.min(0.4, s); s -= k; const wx = e.x + e.dash.dx * k, wz = e.z + e.dash.dz * k, [nx, nz] = resolveCollisions(wx, wz, md.radius); e.x = nx; e.z = nz; if (Math.hypot(nx - wx, nz - wz) > 0.05) { e.dash.left = 0; break; } }
      if (e.dash.left <= 1e-3) e.dash = null;
      e.tx = e.x; e.tz = e.z; return;
    }
    e.spCd = Math.max(0, e.spCd - DT);
    if (e.tele) { if ((e.tele.left -= DT) <= 0) this.resolveTele(e, md); e.tx = e.x; e.tz = e.z; return; }
    if (md.flee && !e.fled && e.target !== null && e.hp < e.maxHp * md.flee) { e.fled = true; e.fleeT = FLEE_SEC; } // pocas fuerzas: huye
    if (e.fleeT > 0) { // hacia su punto de aparición, algo más rápida (no se cura); luego puede volver
      e.fleeT -= DT; e.target = null; e.tx = e.spawnX; e.tz = e.spawnZ;
      this.moveMob(e, md.speed * 1.15); return;
    }
    const t = e.target !== null ? this.ents.get(e.target) : undefined;
    if (!t || t.dead) { this.moveMob(e, md.speed); return; }
    const d = dist(e.x, e.z, t.x, t.z);
    if (e.spCd <= 0 && d <= md.special.trigger && !t.swim) { this.startTele(e, md, t); return; }
    if (d <= md.range && e.cooldownLeft === 0) { this.damage(e, t); e.cooldownLeft = md.cooldown; }
    if (!this.ents.has(t.id) || t.dead) return;
    // sitio alrededor del objetivo: las que van a por el mismo se reparten en círculo (en ángulo) en vez de amontonarse
    let a = Math.atan2(e.x - t.x, e.z - t.z);
    const grp = this.attackers.get(t.id);
    if (grp && grp.length > 1) {
      const sep = Math.min(1.4, (Math.PI * 2) / grp.length);
      let push = 0;
      for (const o of grp) {
        if (o === e) continue;
        const df = Math.atan2(Math.sin(a - Math.atan2(o.x - t.x, o.z - t.z)), Math.cos(a - Math.atan2(o.x - t.x, o.z - t.z)));
        if (Math.abs(df) < sep) push += (sep - Math.abs(df)) * (Math.abs(df) > 1e-3 ? Math.sign(df) : e.id < o.id ? 1 : -1);
      }
      a += Math.max(-0.5, Math.min(0.5, push * 0.5));
    }
    const near = d <= md.range + 0.5;
    if (near) { // entre golpe y golpe no se quedan quietas: un paso a un lado
      if ((e.strafeT -= DT) <= 0) { e.strafeT = 1 + Math.random() * 1.5; e.strafe = Math.random() < 0.25 ? 0 : Math.random() < 0.5 ? -1 : 1; }
      if (e.cooldownLeft > 0.35) a += e.strafe * 0.35;
    }
    const want = md.kite ? Math.max(md.kite.min + 0.3, Math.min(md.kite.max, d)) : Math.max(md.range * 0.7, md.radius + 0.6);
    e.tx = t.x + Math.sin(a) * want; e.tz = t.z + Math.cos(a) * want;
    this.moveMob(e, near && !(md.kite && d < md.kite.min) ? md.speed * 0.6 : md.speed);
    if (d <= md.range + 2) e.ry = Math.atan2(t.x - e.x, t.z - e.z); // de cerca, siempre de cara
  }
  /** Tic de quemadura: daño fijo de quien la causó (si ya no está, se apaga). */
  private burnTick(e: Ent) {
    const b = e.burn!, src = this.ents.get(b.from);
    b.left--; b.t += BURN.every;
    if (b.left <= 0) e.burn = null;
    if (src) this.damage(src, e, 1, 0, true, false, { el: "fire", dot: b.dmg });
    else e.burn = null;
  }
  /** Hacia (tx, tz) a esa velocidad (ralentizada por la escarcha), mirando hacia donde va (stepMob la gira hacia el objetivo de cerca). */
  private moveMob(e: Ent, speed: number) {
    const ox = e.x, oz = e.z;
    stepMover(e, e.slow > 0 ? speed * SLOW.mult : speed, DT);
    if (Math.hypot(e.x - ox, e.z - oz) > 1e-4) e.ry = Math.atan2(e.x - ox, e.z - oz);
  }

  private reward(p: Ent, id: MobId) {
    const def = mobOf(id);
    for (const l of def.loot) {
      if (Math.random() >= l.chance) continue;
      const qty = l.min + Math.floor(Math.random() * (l.max - l.min + 1));
      this.addItem(p, l.item, qty);
      this.events.push({ e: "loot", to: p.id, item: l.item, qty });
      this.progressCollect(p, l.item, qty);
    }
    this.gainXp(p, def.xp);
    this.progressKill(p, id);
    this.sendInv(p);
    this.save(p);
  }

  // ---- Descanso y gestos ----
  /** Asiento ocupado: id del asiento -> id del jugador. */
  private seated = new Map<number, number>();
  private sit(p: Ent, seatId: number) {
    if (!p.persistent || p.dead || p.fly || p.swim || p.stun > 0) return;
    const s = SEATS[seatId];
    if (!s || !Number.isInteger(seatId)) return;
    if (dist(p.x, p.z, s.x, s.z) > SEAT_RANGE) return;
    const taken = this.seated.get(s.id);
    if (TOWNSFOLK_SEATS.has(s.id) || (taken !== undefined && taken !== p.id)) { this.note(p, "Ese sitio está ocupado."); return; }
    this.standUp(p);
    p.gather = null; p.target = null; p.ix = p.iz = 0; p.mx = p.mz = p.mk = 0;
    p.x = p.tx = s.x; p.z = p.tz = s.z; p.ry = p.poseRy = s.ry;
    p.pose = "chair"; p.seat = s.id; this.seated.set(s.id, p.id);
  }
  /** Levantarse: del banco sale por delante (o por detrás si delante hay algo, como en las mesas). */
  private standUp(p: Ent) {
    if (!p.pose) return;
    if (p.seat !== null) {
      const s = SEATS[p.seat]!;
      this.seated.delete(p.seat); p.seat = null;
      for (const k of [0.95, -0.95, 1.4, -1.4]) {
        const fx = s.x + Math.sin(s.ry) * k, fz = s.z + Math.cos(s.ry) * k, [x, z] = resolveCollisions(fx, fz, 0.4);
        if (Math.hypot(x - fx, z - fz) < 0.05) { p.x = p.tx = x; p.z = p.tz = z; break; }
      }
    }
    p.pose = null; p.restAcc = 0;
  }
  private emote(p: Ent, cmd: string) {
    if (!p.persistent || p.dead) return;
    const em = EMOTES[cmd];
    if (!em) { this.note(p, "Gestos: " + Object.keys(EMOTES).join(", ")); return; }
    if (em.pose) {
      if (p.fly || p.swim || p.gather) return;
      this.standUp(p);
      p.target = null; p.ix = p.iz = 0; p.mx = p.mz = p.mk = 0; p.tx = p.x; p.tz = p.z; p.poseRy = p.ry; p.pose = em.pose;
    }
    this.events.push({ e: "emote", id: p.id, anim: em.anim, text: em.text });
  }
  /** Mientras descansa: no se mueve; cualquier intención de moverse, atacar o trabajar le levanta. Fuera de combate recupera vida. */
  private stepRest(p: Ent): boolean {
    if (p.ix !== 0 || p.iz !== 0 || p.target !== null || p.gather || p.fly || Math.hypot(p.tx - p.x, p.tz - p.z) > 0.05) { this.standUp(p); return false; }
    p.ry = p.poseRy;
    if (p.hp < p.maxHp && this.tick - p.lastHit > REST_AFTER_HIT / DT) {
      p.restAcc += p.maxHp * REST_REGEN * DT;
      if (p.restAcc >= 1) { const n = Math.min(p.maxHp - p.hp, Math.floor(p.restAcc)); p.hp += n; p.restAcc -= n; }
    }
    return true;
  }

  // ---- Recolección (oficios) ----
  /** Tick en que cada punto de recolección vuelve a estar disponible. */
  private nodeUp = new Array<number>(GATHER_NODES.length).fill(0);
  /** Riqueza de cada punto (0 normal; 1..3 brilla y da mejores rarezas). */
  private nodeRich = GATHER_NODES.map(() => rollRichness());
  private note(p: Ent, text: string) { this.events.push({ e: "note", to: p.id, text }); }
  /** El gremio entrega la herramienta del oficio si no la tiene. */
  private giveTool(p: Ent, tell: boolean) {
    const kind = gatherOfJob(p.job), tool = kind && GATHER_TOOL[kind];
    if (!kind || !tool || hasTool(kind, p.inv)) return;
    this.addItem(p, tool, 1);
    this.events.push({ e: "loot", to: p.id, item: tool, qty: 1 });
    if (tell) this.note(p, `El maestro del gremio te entrega tu herramienta: ${ITEMS[tool]?.name ?? tool}. Sin ella no podrás trabajar.`);
  }
  private startGather(p: Ent, nodeId?: number, corpseId?: number) {
    if (!p.persistent || p.dead || p.fly || p.swim || p.stun > 0 || p.gather) return;
    const kind = gatherOfJob(p.job);
    if (p.boat && kind !== "fish") { this.note(p, "Desde la barca solo se puede pescar."); return; }
    if (!kind) { this.note(p, "Necesitas un oficio. Habla con el maestro del gremio."); return; }
    const def = GATHER[kind], tool = GATHER_TOOL[kind];
    if (!hasTool(kind, p.inv)) { this.note(p, `Necesitas la herramienta de tu oficio (${ITEMS[tool]?.name ?? tool}): habla con el maestro del gremio.`); return; }
    let x: number, z: number;
    if (kind === "skin") {
      const c = corpseId !== undefined ? this.ents.get(Number(corpseId)) : undefined;
      if (!c || c.kind !== "mob" || !c.dead) return;
      if (!mobOf(c.mob).skin) { this.note(p, `${mobOf(c.mob).name}: no tiene piel que desollar.`); return; }
      if (c.skinned) { this.note(p, def.empty); return; }
      x = c.x; z = c.z;
    } else {
      const n = nodeId !== undefined ? GATHER_NODES[Number(nodeId)] : undefined;
      if (!n) return;
      if (n.kind !== kind) { this.note(p, `Eso no es para tu oficio: necesitas ser ${n.kind === "fish" ? "pescador" : n.kind === "ore" ? "minero" : "recolector"}.`); return; }
      if (this.nodeUp[n.id]! > this.tick) { this.note(p, def.empty); return; }
      if (n.sea === 2 && RODS[bestRod(p.inv) ?? ""]!.tier < DEEP_ROD_TIER) { this.note(p, "Un banco de altura: con esta caña no hay nada que hacer. Tobías, en Puerto Escama, vende cañas de altura."); return; }
      x = n.x; z = n.z;
    }
    if (dist(p.x, p.z, x, z) > def.range + 0.6) return;
    p.target = null; p.ix = p.iz = 0; p.mx = p.mz = p.mk = 0;
    p.ry = Math.atan2(x - p.x, z - p.z);
    p.gather = {
      kind, node: kind === "skin" ? undefined : Number(nodeId), corpse: kind === "skin" ? Number(corpseId) : undefined, left: gatherTime(kind, p.jobLevel), x: p.x, z: p.z,
      start: this.tick, bite: kind === "fish" ? this.tick + Math.round(fishBiteDelay(p.jobLevel, Math.random, this.rod(p).bite) / DT) : 0, bit: false, n: -1,
    };
  }
  /** Ventana para tirar tras la picada, en ticks: la de las reglas más el ida y vuelta del jugador y un tick de margen. */
  private hookTicks(p: Ent) { return Math.round((FISHING.window + this.rod(p).window + p.rtt) / DT) + 1; }
  /** La mejor caña que lleva (sus ventajas). */
  private rod(p: Ent) { return RODS[bestRod(p.inv) ?? "fishing_rod"]!; }
  /** El pez se escapa: recoge el sedal y vuelve a lanzar (nueva picada al cabo de reel + lanzamiento + espera). */
  private fishMiss(p: Ent, early: boolean) {
    const g = p.gather!;
    g.bit = false; g.bite = this.tick + Math.round((FISHING.reel + fishBiteDelay(p.jobLevel, Math.random, this.rod(p).bite)) / DT);
    g.start = this.tick + Math.round(FISHING.reel / DT); // mientras recoge y vuelve a lanzar, tirar no cuenta
    this.events.push({ e: "fishMiss", id: p.id, early: early || undefined });
    this.note(p, early ? "Has tirado antes de que picara: el pez se ha asustado. Vuelves a lanzar." : "¡Se ha escapado! Vuelves a lanzar.");
  }
  /**
   * E o clic durante la faena. Pesca: tras la picada y a tiempo, captura (con mejor rareza); antes de la picada, el pez
   * se asusta. Hierbas y mineral: un golpe a ritmo (zona dorada) acorta la faena. El servidor decide con sus tiempos:
   * el cliente solo dice que ha pulsado.
   */
  private hook(p: Ent) {
    const g = p.gather;
    if (!p.persistent || p.dead || !g) return;
    if (g.kind === "fish") {
      if (!g.bit) {
        if (this.tick - g.start < Math.round(FISHING.cast / DT)) return; // aún lanzando: no cuenta (ni asusta)
        this.fishMiss(p, true); return;
      }
      if (this.tick - g.bite > this.hookTicks(p)) return; // tarde: stepGather ya lo da por escapado
      this.finishGather(p, FISHING.rarityBonus + this.rod(p).rarity);
      return;
    }
    if (!hasRhythm(g.kind)) return;
    // lo que veía el jugador al pulsar: su faena empezó medio rtt después y la pulsación tarda otro medio en llegar
    const sec = (this.tick - g.start) * DT - p.rtt, { n, ph } = rhythmAt(sec);
    if (n <= g.n) return; // un intento por golpe
    g.n = n;
    const tol = RHYTHM.tol / RHYTHM.period;
    if (ph < RHYTHM.zone0 - tol || ph > RHYTHM.zone1 + tol) return;
    g.left -= RHYTHM.bonus;
    this.events.push({ e: "perfect", id: p.id });
  }
  /** Avanza la faena; se interrumpe si el jugador se mueve, ataca, monta o el recurso desaparece. */
  private stepGather(p: Ent) {
    const g = p.gather!;
    const moved = Math.hypot(p.x - g.x, p.z - g.z) > 0.3 || p.ix !== 0 || p.iz !== 0;
    const corpse = g.corpse !== undefined ? this.ents.get(g.corpse) : undefined;
    const gone = g.kind === "skin" ? !corpse || !corpse.dead || corpse.skinned : this.nodeUp[g.node!]! > this.tick;
    if (p.dead || p.fly || p.swim || p.stun > 0 || p.target !== null || moved || gone) { p.gather = null; return; }
    if (g.kind === "fish") { // la pesca no acaba sola: hay que tirar al picar
      if (!g.bit && this.tick >= g.bite) { g.bit = true; g.bite = this.tick; this.events.push({ e: "bite", id: p.id }); }
      else if (g.bit && this.tick - g.bite > this.hookTicks(p)) this.fishMiss(p, false);
      return;
    }
    if ((g.left -= DT) > 0) return;
    this.finishGather(p, 0);
  }
  /** Fin de la faena: botín (con su rareza), misiones, punto agotado y experiencia de oficio. */
  private finishGather(p: Ent, rarityBonus: number) {
    const g = p.gather!;
    const corpse = g.corpse !== undefined ? this.ents.get(g.corpse) : undefined;
    p.gather = null;
    const rich = g.kind === "skin" ? 0 : this.nodeRich[g.node!] ?? 0;
    const loot = rollGather(g.kind, p.jobLevel, Math.random, rich, rarityBonus, g.node !== undefined ? GATHER_NODES[g.node]?.sea : undefined);
    let rare = false, best = 0;
    if (this.eventOn("gather2")) for (const l of loot) l.qty *= 2; // evento: doble recolección
    for (const l of loot) {
      this.addItem(p, l.item, l.qty);
      this.events.push({ e: "loot", to: p.id, item: l.item, qty: l.qty });
      this.progressCollect(p, l.item, l.qty);
      if (RARE_GATHER.has(baseItem(l.item)) || l.rarity >= 3) rare = true;
      best = Math.max(best, l.rarity);
    }
    if (g.kind === "skin") corpse!.skinned = true;
    else { this.nodeUp[g.node!] = this.tick + Math.round(GATHER[g.kind].respawn / DT); this.nodeRich[g.node!] = rollRichness(); } // reaparecerá con otra riqueza
    this.events.push({ e: "gathered", id: p.id, kind: g.kind, rare: rare || undefined, rarity: best || undefined });
    this.gainJobXp(p, Math.round((rare ? GATHER_RARE_XP : GATHER_XP) * RARITIES[best]!.xp)); // cuanto más raro, más experiencia
    this.sendInv(p); this.save(p);
  }

  private gainJobXp(p: Ent, n: number) {
    if (this.eventOn("xp2")) n *= 2;
    if (!p.job) return;
    p.jobXp += n;
    while (p.jobXp >= jobXpForNext(p.jobLevel)) {
      p.jobXp -= jobXpForNext(p.jobLevel);
      p.jobLevel++;
      this.events.push({ e: "jobLevelUp", id: p.id, level: p.jobLevel, job: p.job });
    }
  }

  private gainXp(p: Ent, n: number) {
    if (this.eventOn("xp2")) n *= 2; // evento: doble experiencia
    p.xp += n;
    while (p.xp >= xpForNext(p.level)) {
      p.xp -= xpForNext(p.level);
      p.level++;
      this.applyStats(p, true);
      this.events.push({ e: "levelup", id: p.id, level: p.level });
      this.note(p, `Tienes ${freePoints(p.level, p.skills)} punto(s) de habilidad para gastar: pulsa K.`);
    }
  }

  // ---- Misiones ----
  // Activas: la principal (p.quest / p.questCount) y las secundarias (p.sides). Las que tienen un requisito sin cumplir
  // (nivel, oficio) no avanzan. Al completar una con `next`, la siguiente se acepta sola (cadenas).
  private questPlayer(p: Ent) { return { level: p.level, job: p.job, completed: p.completedQuests }; }
  /** Misiones activas que pueden avanzar, con su progreso (`set` lo cambia). */
  private activeQuests(p: Ent) {
    const out: { q: QuestDef; n: number; set: (n: number) => void }[] = [];
    const qp = this.questPlayer(p);
    const main = questOf(p.quest);
    if (main && !questLock(main, qp)) out.push({ q: main, n: p.questCount, set: n => { p.questCount = n; } });
    for (const s of p.sides) { const q = questOf(s.id); if (q && !questLock(q, qp)) out.push({ q, n: s.n, set: n => { s.n = n; } }); }
    return out;
  }
  private talkToNpc(p: Ent, npcId: string) {
    let done = false;
    for (const a of this.activeQuests(p)) {
      if (a.q.id === "guild") continue; // se completa al elegir oficio (mensaje "job")
      if ((a.q.type === "talk" && a.q.target === npcId) || (questDone(a.q, a.n) && turnInOf(a.q) === npcId)) { this.completeQuest(p, a.q); done = true; }
    }
    if (!done) return;
  }
  /** Solo para la primera misión (elegir oficio en el gremio). */
  private advanceQuest(p: Ent) {
    const q = questOf(p.quest);
    if (q?.id === "guild") this.completeQuest(p, q);
  }
  private progressCollect(p: Ent, item: string, qty: number) {
    let changed = false;
    for (const a of this.activeQuests(p)) if (a.q.type === "collect" && a.q.target === baseItem(item) && a.n < a.q.count) { a.set(Math.min(a.q.count, a.n + qty)); changed = true; } // vale cualquier rareza
    if (changed) { this.sendInv(p); this.save(p); }
  }
  private progressKill(p: Ent, kind: string) {
    let changed = false;
    for (const a of this.activeQuests(p)) if (a.q.type === "kill" && a.q.target === kind && a.n < a.q.count) { a.set(a.n + 1); changed = true; }
    if (changed) { this.sendInv(p); this.save(p); }
  }
  /** Misiones de "ve a": se completan al llegar (se mira cada medio segundo). */
  private progressVisit(p: Ent) {
    for (const a of this.activeQuests(p)) {
      const pl = a.q.type === "visit" ? a.q.place : undefined;
      if (pl && dist(p.x, p.z, pl.x, pl.z) <= pl.r) { this.note(p, `Has llegado a ${pl.name}.`); this.completeQuest(p, a.q); }
    }
  }
  public progressPray(p: Ent) {
    // la bendición transforma el aspecto de magos y caballeros
    let transformed = false;
    if (p.look) {
      const before = p.look;
      p.look = blessedLook(p.look);
      if (p.look[0] !== before[0] || p.look[1] !== before[1]) {
        transformed = true;
        this.applyStats(p, true);
        this.events.push({ e: "chat", from: p.id, name: "Sistema", text: "La luz de la diosa te ha transformado." });
      }
    }
    this.events.push(transformed ? { e: "bless", id: p.id, transformed: true } : { e: "bless", id: p.id });
    const pray = this.activeQuests(p).find(a => a.q.type === "pray");
    if (pray) this.completeQuest(p, pray.q);
    else if (transformed) { this.sendInv(p); this.save(p); }
  }
  private completeQuest(p: Ent, q: QuestDef | undefined) {
    if (!q) return;
    const isMain = p.quest === q.id, side = p.sides.find(s => s.id === q.id);
    if (!isMain && !side) return;
    if (q.reward.xp) this.gainXp(p, q.reward.xp);
    if (q.reward.coins) p.coins += q.reward.coins;
    if (q.reward.items) for (const it of q.reward.items) { this.addItem(p, it.item, it.qty); this.events.push({ e: "loot", to: p.id, item: it.item, qty: it.qty }); }
    if (!p.completedQuests.includes(q.id)) p.completedQuests.push(q.id);
    const next = questOf(q.next);
    if (isMain) { p.quest = next?.kind === "main" ? next.id : undefined; p.questCount = 0; }
    else p.sides = p.sides.filter(s => s.id !== q.id);
    if (next && next.kind === "side" && !p.completedQuests.includes(next.id) && !p.sides.some(s => s.id === next.id)) p.sides.push({ id: next.id, n: 0 }); // la cadena sigue sola
    this.sendInv(p); this.save(p);
  }

  private nearestPlayer(m: Ent, maxD: number): Ent | null {
    let best: Ent | null = null, bd = maxD;
    for (const e of this.ents.values()) {
      if (e.kind !== "player" || !e.persistent || e.dead || e.fly || e.swim || e.boat || e.y > 2.5 || inSafeZone(e.x, e.z)) continue;
      const d = dist(m.x, m.z, e.x, e.z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /** Campos de las definitivas: daño continuo (como tic, sin aturdir) y ralentización a los enemigos dentro. */
  private stepFields() {
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i]!, p = this.ents.get(f.owner);
      if ((f.left -= DT) <= 0 || !p || p.dead) { this.fields.splice(i, 1); continue; }
      if ((f.t -= DT) > 0) continue;
      f.t += f.every;
      for (const t of [...this.ents.values()]) {
        if (t.dead || !this.hostile(p, t) || dist(f.x, f.z, t.x, t.z) > f.r) continue;
        if ((f.el === "frost" || f.el === "water") && t.kind === "mob") t.slow = Math.max(t.slow, f.every + SLOW.dur * 0.5);
        this.damage(p, t, 1, 0, true, false, { el: f.el, dot: Math.max(1, Math.round(p.dmg * f.mult) - t.defense) });
      }
    }
  }

  step() {
    this.tick++;
    if (this.fields.length) this.stepFields();
    this.stepAt = performance.now();
    if (this.tick % 20 === 0) for (const [id, until] of this.worldEvents) if (until <= Date.now()) this.setEvent(id, 0); // eventos que terminan
    if (this.tick % SAVE_EVERY_TICKS === 0) for (const e of this.ents.values()) this.save(e);
    if (this.tick % 10 === 0) for (const e of this.ents.values()) if (e.kind === "player" && e.persistent && !e.dead) this.progressVisit(e);
    if (Date.now() - this.boardAt >= 1000 && this.market.takeBoardDirty()) {
      this.boardAt = Date.now();
      const au = npcOf("auctioneer")!, board = this.market.board();
      for (const e of this.ents.values()) if (e.kind === "player" && e.persistent && dist(e.x, e.z, au.x, au.z) <= 40) this.send(e.id, board);
    }

    if (this.dragonGoneAt && this.tick >= this.dragonGoneAt) { this.removeDragon(); this.setEvent("dragon", 0); }
    this.indexMobs();
    const ships0 = this.ships ?? shipPoses((this.tick - 1) * TICK_MS), ships1 = shipPoses(this.tick * TICK_MS);
    this.ships = ships1;
    for (const e of this.ents.values()) {
      // entrada de este tick: la anterior hasta su cambio y la actual el resto (sin subTick, mk = 0: la actual entera)
      let mvx = e.ix, mvz = e.iz;
      if (e.mk) { mvx = e.mx + e.ix * (1 - e.mk); mvz = e.mz + e.iz * (1 - e.mk); e.mx = e.mz = e.mk = 0; }
      if (e.dead) {
        if (e.kind === "boss") continue; // el cadáver del dragón se queda hasta que se retira (abajo)
        if (this.tick >= e.respawnAt) {
          e.dead = false; e.hp = e.maxHp; e.target = null; e.fly = false; e.swim = false; e.boat = null; e.y = 0; e.stun = 0; e.buff = null; e.skinned = false; e.gather = null;
          e.tele = null; e.dash = null; e.fleeT = 0; e.fled = false; e.dodge = null; e.iframe = 0; e.combo.n = 0; e.burn = null; e.slow = 0; e.chant = null; e.pull = null;
          if (e.kind === "mob") e.spCd = mobOf(e.mob).special.cd * (0.3 + Math.random() * 0.7);
          // jugadores: en Valdoria; en Forjahonda si cayeron en las tierras del este (o bajo tierra); en Puerto Escama si fue en Aldamar
          const home = inIslesRegion(e.x) ? PORT_SPAWN : e.x > HIGHLANDS_X || e.x < DEEP_REGION_X ? DEEP_SPAWN : SPAWN_POINT;
          e.x = e.tx = e.kind === "player" ? home.x : e.spawnX;
          e.z = e.tz = e.kind === "player" ? home.z : e.spawnZ;
        }
        continue;
      }
      // a bordo de un barco de línea: el barco te lleva (antes de nada: también sentado, aturdido o en faena)
      const deckable = e.kind === "player" && !e.boat && e.y <= 1.5 && !(e.fly && MOUNTS[this.mountFor(e)].flies); // (volando no)
      const onShip = deckable ? aboardShip(ships0, e.x, e.z, 0.05) : -1;
      if (onShip >= 0) {
        const a = ships0[onShip]!, b = ships1[onShip]!;
        if (aboardShip([a], e.tx, e.tz, 0.05) >= 0) [e.tx, e.tz] = carryPoint(a, b, e.tx, e.tz); // el destino del clic, si está en cubierta
        [e.x, e.z] = carryPoint(a, b, e.x, e.z);
        e.ry += shipTurn(a, b); // (en faena: si el barco zarpa, moverse la cancela; atracado se pesca desde la borda)
      }
      e.cooldownLeft = Math.max(0, e.cooldownLeft - DT);
      e.dodgeCd = Math.max(0, e.dodgeCd - DT); e.iframe = Math.max(0, e.iframe - DT);
      for (let i = 0; i < e.skillCd.length; i++) e.skillCd[i] = Math.max(0, e.skillCd[i]! - DT);
      if (e.buff && (e.buffLeft -= DT) <= 0) e.buff = null;
      const passive = e.kind === "player" ? passiveOf(e.look) : undefined;
      if (passive?.regen && e.hp < e.maxHp) { // regeneración: se acumula y se aplica en enteros, sin avisos por cada punto
        e.regenAcc += e.maxHp * passive.regen * DT;
        if (e.regenAcc >= 1) { const n = Math.min(e.maxHp - e.hp, Math.floor(e.regenAcc)); e.hp += n; e.regenAcc -= n; }
      }
      if (e.burn && (e.burn.t -= DT) <= 0) this.burnTick(e); // la quemadura sigue aunque esté aturdido
      if (e.dead) continue;
      if (e.chant) this.stepChant(e); // definitiva épica: conjurando (ver startChant)
      if (e.pull) { // arrastrada por un torbellino de fuego hacia el mago (aunque esté aturdida)
        const pl = e.pull, d = dist(e.x, e.z, pl.x, pl.z);
        if ((pl.left -= DT) <= 0) e.pull = null;
        else if (d > 1.6) {
          const st = Math.min(d - 1.6, 9 * DT);
          [e.x, e.z] = resolveCollisions(e.x + ((pl.x - e.x) / d) * st, e.z + ((pl.z - e.z) / d) * st, mobOf(e.mob).radius, e.y);
          e.tx = e.x; e.tz = e.z;
        }
      }
      if (e.stun > 0) { e.stun -= DT; e.tx = e.x; e.tz = e.z; e.dodge = null; continue; } // aturdido: ni se mueve ni ataca
      if (e.slow > 0) e.slow = Math.max(0, e.slow - DT); // (la ralentización empieza a contar al descongelarse)
      if (e.pose && this.stepRest(e)) continue; // descansando: quieto (y sin colisiones: está sobre el banco)
      const stats = e.kind === "player" ? PLAYER : e.kind === "boss" ? DRAGON : mobOf(e.mob);
      const md = e.kind === "mob" ? mobOf(e.mob) : undefined;
      const range = e.kind === "player" ? (e.look && classOf(e.look[0])?.range) || PLAYER.range : e.kind === "boss" ? DRAGON.range : md!.range; // el mago ataca de lejos
      if (e.kind === "boss") this.stepDragon(e);

      // IA del mob: elegir objetivo, soltarlo si se aleja demasiado del spawn.
      if (e.kind === "mob" && e.fleeT <= 0 && !e.tele && !e.dash) {
        const cur = e.target !== null ? this.ents.get(e.target) : undefined;
        if (!cur || cur.dead || cur.swim || inSafeZone(cur.x, cur.z) || dist(e.x, e.z, e.spawnX, e.spawnZ) > md!.leash) {
          e.target = null;
          const n = dist(e.x, e.z, e.spawnX, e.spawnZ) > md!.leash ? null : this.nearestPlayer(e, md!.aggro * (e.mob === "wolf" && this.eventOn("wolfmoon") ? 1.6 : 1));
          if (n) e.target = n.id;
          else { e.tx = e.spawnX; e.tz = e.spawnZ; }
        }
      }

      if (e.kind === "player" && this.tick - e.lastInput > INPUT_TIMEOUT_TICKS) { e.ix = 0; e.iz = 0; e.iy = 0; mvx = mvz = 0; }
      if (e.kind === "player") { // nadar: en el agua, a pie y sin volar; una montura de tierra se queda en la orilla
        const sw = !e.dead && !e.boat && inWater(e.x, e.z) && e.y <= 0.5 && !(e.fly && MOUNTS[this.mountFor(e)].flies) && aboardShip(ships1, e.x, e.z) < 0;
        if (sw && !e.swim) {
          if (e.fly) { e.fly = false; this.note(e, "Desmontas: tu montura no sabe nadar."); }
          e.target = null; e.gather = null; if (e.pose) this.standUp(e);
        }
        e.swim = sw;
      }
      const mount = e.fly ? MOUNTS[this.mountFor(e)] : undefined; // vuelan la escoba y el dragón
      if (mount?.flies) e.y = clampFlyY(e.x, e.z, Math.max(FLY.minY, Math.min(FLY.maxY, e.y + e.iy * FLY.vSpeed * DT))); // techo bajo tierra
      else if (e.y > 0) e.y = Math.max(0, e.y - FLY.fallSpeed * DT); // al desmontar (o en montura de tierra), cae
      const speed = stats.speed * (e.boat ? MOUNTS[e.boat].speedMult : mount ? mount.speedMult : (passive?.speed ?? 1) * (e.buff ? BUFFS[e.buff].speed ?? 1 : 1)) * (e.swim ? SWIM.speedMult : 1);
      const bx = e.x, bz = e.z; // antes de moverse (barcas y criaturas no pasan del agua a tierra ni al revés)
      const manual = e.ix !== 0 || e.iz !== 0; // con WASD el jugador manda; sin entrada persigue a su objetivo
      if (manual && e.kind === "player") e.combo.moveT += DT; // moverse entre golpes rompe el combo
      let tgt = e.target !== null ? this.ents.get(e.target) : undefined;
      if (e.kind === "player" && tgt?.kind === "player" && !this.hostile(e, tgt)) { e.target = null; tgt = undefined; } // se quitó el modo PvP (o entró en la ciudad)
      if (e.kind === "mob") this.stepMob(e, md!); // criaturas: su propia IA (stepMob) hace golpe y movimiento
      else if (tgt && !tgt.dead) {
        const d = dist(e.x, e.z, tgt.x, tgt.z);
        if (d > range * (manual ? 1 : 0.9)) { if (!manual && !e.dodge) { e.tx = tgt.x; e.tz = tgt.z; } }
        else {
          if (!manual && !e.dodge) { e.tx = e.x; e.tz = e.z; e.ry = Math.atan2(tgt.x - e.x, tgt.z - e.z); }
          if (e.cooldownLeft === 0 && !e.dodge) { if (e.kind === "player") this.autoHit(e, tgt); else this.damage(e, tgt); e.cooldownLeft = stats.cooldown; }
        }
      } else if (e.target !== null) e.target = null;

      if (e.kind === "mob") { /* ya movida en stepMob */ }
      else if (e.dodge) { // rodada: la curva manda sobre la entrada (misma función que la predicción del cliente)
        const t1 = Math.min(DODGE.dur, e.dodge.t + DT);
        [e.x, e.z] = dodgeStep(e.x, e.z, e.dodge.dx, e.dodge.dz, e.dodge.t, t1, e.y);
        e.dodge.t = t1; if (t1 >= DODGE.dur) e.dodge = null;
        e.tx = e.x; e.tz = e.z;
      } else if (manual || mvx !== 0 || mvz !== 0) { // (o se soltó a mitad de tick: termina ese trozo)
        e.x += mvx * speed * DT; e.z += mvz * speed * DT;
        e.tx = e.x; e.tz = e.z;
      } else {
        const ox = e.x, oz = e.z;
        // jugadores: la misma velocidad que con WASD (montura, pasiva, agua); criaturas y jefe: la suya
        stepMover(e, e.kind === "player" ? speed : stats.speed * (e.swim ? SWIM.speedMult : 1), DT);
        if (Math.hypot(e.x - ox, e.z - oz) > 1e-4) e.ry = Math.atan2(e.x - ox, e.z - oz);
      }
      if (e.kind !== "boss") [e.x, e.z] = resolveCollisions(e.x, e.z, e.kind === "player" ? 0.4 : mobOf(e.mob).radius, e.y); // el dragón no choca con árboles
      if (e.kind === "mob" && inWater(e.x, e.z) && !inWater(bx, bz)) { e.x = bx; e.z = bz; } // las criaturas no entran al agua: se quedan en la orilla
      if (e.boat && !this.boatFits(e.boat, e.x, e.z, e.ry)) { e.x = e.tx = bx; e.z = e.tz = bz; } // la barca no sube a tierra ni a los muelles
      if (deckable) { // en cubierta: palos, toldilla y, navegando, la borda
        const s = onShip >= 0 ? onShip : aboardShip(ships1, e.x, e.z);
        if (s >= 0) [e.x, e.z] = shipConstrain(ships1[s]!, e.x, e.z);
      }
      if (e.kind === "player" && e.persistent && !e.boat) { // portales y escaleras (a la cota de cada uno)
        e.travelCd = Math.max(0, e.travelCd - DT);
        const g = e.travelCd === 0 ? gateAt(e.x, e.z, e.y) : undefined;
        if (g) this.travel(e, g);
      }
      if (e.gather) this.stepGather(e);
    }

    const down: number[] = [];
    const rich: number[] = [];
    for (let i = 0; i < this.nodeUp.length; i++) { if (this.nodeUp[i]! > this.tick) down.push(i); else if (this.nodeRich[i]) rich.push(i, this.nodeRich[i]!); }
    const felled: number[] = [];
    for (const [i, t] of this.treeDown) { if (t.until <= this.tick) { this.treeDown.delete(i); setTreeDown(i, false); } else felled.push(i, t.how); } // vuelven a crecer
    const events = this.events;
    this.events = [];
    this.sendSnapshots(events, down.length ? down : undefined, rich.length ? rich : undefined, felled.length ? felled : undefined);
  }

  /** Cada entidad se prepara una vez por tick (entera y sin campos fijos); los receptores comparten esos objetos. */
  private wireEntities(): { list: WireEnt[]; online: number } {
    const list: WireEnt[] = [];
    let online = 0;
    for (const e of this.ents.values()) {
      if (e.kind === "player") { if (!e.persistent) continue; online++; } // los que aún no han entrado no existen para nadie
      const short: Omit<EntityState, "kind" | "name" | "level" | "maxHp" | "weapon" | "armor" | "look" | "mount" | "mob"> = {
        id: e.id, x: Math.round(e.x * 100) / 100, z: Math.round(e.z * 100) / 100, ry: Math.round(e.ry * 100) / 100,
        y: e.y > 0 ? Math.round(e.y * 10) / 10 : undefined, fly: e.fly || undefined, swim: e.swim || undefined, boat: e.boat ?? undefined, hp: Math.round(e.hp), dead: e.dead,
        buff: e.buff ?? undefined, stun: e.stun > 0 || undefined, act: e.gather?.kind, skinned: (e.dead && e.skinned) || undefined, pose: e.pose ?? undefined, pvp: e.pvp || undefined,
        tgt: e.kind !== "player" && e.target !== null && !e.dead ? e.target : undefined,
        fx: e.dead ? undefined : ((e.burn ? FX_BURN : 0) | (e.slow > 0 ? FX_SLOW : 0)) || undefined,
      };
      const mount = e.kind === "player" && e.mountSel ? this.mountFor(e) : undefined;
      const full: EntityState = { ...short, kind: e.kind, name: e.name, level: e.level, maxHp: Math.round(e.maxHp), weapon: e.equip.weapon, armor: e.equip.armor, look: e.look, mount, mob: e.mob };
      const sig = `${full.kind}|${full.name}|${full.level}|${full.maxHp}|${full.weapon ?? ""}|${full.armor ?? ""}|${full.look ?? ""}|${mount ?? ""}|${full.mob ?? ""}`;
      list.push({ e, full, short, sig });
    }
    return { list, online };
  }

  /** A quién le importa un evento: privados solo a su dueño; chat y avisos a todos; el resto, si ve a alguno de los implicados. */
  private eventFor(ev: GameEvent, rid: number, seen: Map<number, unknown>): boolean {
    const near = (id: number | undefined) => id !== undefined && (id === rid || seen.has(id));
    switch (ev.e) {
      case "chat": case "announce": case "weather": return true;
      case "loot": case "note": case "sold": case "bought": return ev.to === rid;
      case "hit": return near(ev.from) || near(ev.to);
      case "death": return near(ev.id) || near(ev.killer);
      case "cast": return near(ev.id) || near(ev.to);
      case "fell": { const r = this.ents.get(rid); return !!r && dist(r.x, r.z, ev.x, ev.z) <= VIEW_RADIUS; } // quien ve ese trozo de bosque
      default: return near(ev.id);
    }
  }

  /** Snapshot por receptor: solo lo cercano (VIEW_RADIUS; el jefe siempre), campos fijos solo cuando hacen falta y sus eventos. */
  private sendSnapshots(events: GameEvent[], down: number[] | undefined, rich: number[] | undefined, felled?: number[]) {
    const tick = this.tick;
    const { list, online } = this.wireEntities();
    for (const r of this.ents.values()) {
      if (r.kind !== "player") continue;
      const login = !r.persistent;
      if (login && tick % LOGIN_SNAPSHOT_EVERY !== 0) continue; // pantalla de inicio: el mundo de fondo, a 2 Hz
      let memo = this.sent.get(r.id);
      if (!memo || memo.persistent !== r.persistent) { memo = { persistent: r.persistent, ents: new Map() }; this.sent.set(r.id, memo); } // al entrar, de cero
      const cx = login ? SPAWN_POINT.x : r.x, cz = login ? SPAWN_POINT.z : r.z;
      const out: EntityWire[] = [];
      for (const w of list) {
        const e = w.e;
        const m = memo.ents.get(e.id);
        // histéresis: lo que ya se ve se suelta 15 m más lejos (si no, en el borde aparece y desaparece cada tick)
        if (e !== r && e.kind !== "boss") { const dx = e.x - cx, dz = e.z - cz; if (dx * dx + dz * dz > (m ? VIEW_R2_KEEP : VIEW_R2)) continue; }
        if (!m) { memo.ents.set(e.id, { sig: w.sig, full: tick, seen: tick }); out.push(w.full); }
        else if (m.sig !== w.sig || tick - m.full >= FULL_EVERY_TICKS) { m.sig = w.sig; m.full = tick; m.seen = tick; out.push(w.full); }
        else { m.seen = tick; out.push(w.short); }
      }
      if (memo.ents.size > out.length) for (const [id, m] of memo.ents) if (m.seen !== tick) memo.ents.delete(id); // lo que ya no se envía se olvida
      const evs = login || !events.length ? [] : events.filter(ev => this.eventFor(ev, r.id, memo!.ents));
      this.send(r.id, { t: "snapshot", tick, entities: out, events: evs, down, rich, felled, online });
    }
  }
}
