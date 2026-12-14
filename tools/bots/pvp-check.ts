// Pruebas en proceso del combate entre jugadores: npx tsx tools/bots/pvp-check.ts
// Solo con el modo PvP los dos, nunca en la ciudad, daño reducido, sin escapar a mitad de pelea y áreas que no dañan
// a jugadores sin el modo.
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import { PVP, inSafeZone, maxedSkills, skillOptions } from "@mmorpg/shared";
import type { GameEvent, ServerMsg } from "@mmorpg/shared";

let fails = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "OK  " : "FALLO"} ${name}${extra ? "  " + extra : ""}`); if (!ok) fails++; };
let last: Extract<ServerMsg, { t: "snapshot" }> | undefined; const evs: GameEvent[] = [];
const z = new Zone((_i, m: ServerMsg) => { if (m.t === "snapshot") { last = m; evs.push(...m.events); } }, new SqliteStore(":memory:"));
const ents = (z as any).ents as Map<number, any>;
for (const [id, e] of ents) if (e.kind === "mob") ents.delete(id);
const join = (name: string, cls: string) => { const id = z.connect(); z.handle(id, { t: "join", name }); z.handle(id, { t: "create", cls, style: 0, tone: 0 } as any); const p = ents.get(id); p.level = 20; p.skills = maxedSkills(p.look); return { id, p }; };
const A = join("Duelista", "barbarian"), B = join("Rival", "knight");
// fuera de la ciudad, uno al lado del otro
const X = 150, Z = -110; if (inSafeZone(X, Z)) throw new Error("el sitio de pruebas está en zona segura");
const place = () => { A.p.x = A.p.tx = X; A.p.z = A.p.tz = Z; B.p.x = B.p.tx = X + 1.2; B.p.z = B.p.tz = Z; };
const hitsOn = (id: number) => evs.filter(e => e.e === "hit" && e.to === id && !(e as any).block) as Extract<GameEvent, { e: "hit" }>[];
const fullHp = () => { A.p.hp = A.p.maxHp; B.p.hp = B.p.maxHp; };
place(); fullHp();

// sin el modo: ni golpe directo ni área
z.handle(A.id, { t: "attack", target: B.id }); for (let i = 0; i < 60; i++) z.step();
check("sin modo PvP no se puede atacar a otro jugador", hitsOn(B.id).length === 0 && B.p.hp === B.p.maxHp);
const area = skillOptions(A.p.look, 1).find(s => s.kind === "aoe") ?? skillOptions(A.p.look, 2).find(s => s.kind === "aoe");
const areaSlot = [0, 1, 2, 3].find(s => (A.p.look && skillOptions(A.p.look, s)[0]?.kind === "aoe"));
if (areaSlot !== undefined) { A.p.skillCd = [0, 0, 0, 0]; z.handle(A.id, { t: "skill", slot: areaSlot }); for (let i = 0; i < 200; i++) z.step(); }
check("las áreas no dañan a jugadores sin el modo", hitsOn(B.id).length === 0, area?.name ?? "(sin área)");

// solo uno con el modo: tampoco
z.handle(A.id, { t: "pvp", on: true }); z.step();
check("el snapshot lleva pvp", !!last?.entities.find(e => e.id === A.id)?.pvp);
z.handle(A.id, { t: "attack", target: B.id }); for (let i = 0; i < 60; i++) z.step();
check("con el modo solo uno, tampoco", hitsOn(B.id).length === 0);

// los dos: sí, con el daño reducido
z.handle(B.id, { t: "pvp", on: true }); evs.length = 0; place(); fullHp();
z.handle(A.id, { t: "attack", target: B.id }); for (let i = 0; i < 80; i++) z.step();
const hits = hitsOn(B.id);
check("con el modo los dos, se pegan", hits.length > 0 && B.p.hp < B.p.maxHp, `${hits.length} golpes`);
const raw = A.p.dmg; // daño base sin multiplicadores (los golpes normales no críticos rondan raw * PVP.dmgMult)
check("el daño entre jugadores se reduce", hits.some(h => !h.crit && !h.combo && h.dmg <= Math.ceil(raw * PVP.dmgMult)), `base ${raw}, golpes ${hits.map(h => h.dmg).join(",")}`);

// no se lo puede quitar a mitad de pelea
z.handle(B.id, { t: "pvp", on: false }); z.step();
check("no se quita el modo en plena pelea", B.p.pvp === true && evs.some(e => e.e === "note" && (e as any).to === B.id && /Sigues en combate/.test((e as any).text)));

// en la ciudad no
z.handle(A.id, { t: "attack", target: -1 } as any); A.p.target = null; evs.length = 0;
const town = { x: 0, z: 30 }; check("el sitio de la ciudad es zona segura", inSafeZone(town.x, town.z));
A.p.x = A.p.tx = town.x; A.p.z = A.p.tz = town.z; B.p.x = B.p.tx = town.x + 1.2; B.p.z = B.p.tz = town.z; fullHp();
z.handle(A.id, { t: "attack", target: B.id }); for (let i = 0; i < 60; i++) z.step();
check("en la ciudad no hay PvP", hitsOn(B.id).length === 0);

// tras PVP.offAfter s sin luchar, sí se lo quita, y A deja de perseguirlo
for (let i = 0; i < (PVP.offAfter + 1) * 20; i++) z.step();
z.handle(B.id, { t: "pvp", on: false }); z.step();
check("pasado el tiempo, se quita el modo", B.p.pvp === false && !last?.entities.find(e => e.id === B.id)?.pvp);
place(); A.p.target = B.id; evs.length = 0; for (let i = 0; i < 60; i++) z.step();
check("quien se quita el modo deja de ser objetivo", A.p.target === null && hitsOn(B.id).length === 0);

// a muerte: evento death con el asesino, sin recompensa
z.handle(B.id, { t: "pvp", on: true }); place(); fullHp(); B.p.hp = 1; evs.length = 0; const xp0 = A.p.xp;
z.handle(A.id, { t: "attack", target: B.id }); for (let i = 0; i < 60; i++) z.step();
const death = evs.find(e => e.e === "death" && (e as any).id === B.id) as any;
check("el evento death lleva al jugador que lo derrotó", !!death && death.killer === A.id);
check("matar a otro jugador no da experiencia", A.p.xp === xp0);
console.log(fails ? `\n${fails} fallo(s)` : "\nTodo bien"); process.exit(fails ? 1 : 0);
