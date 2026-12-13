// Pruebas en proceso del entorno: npx tsx tools/bots/env-check.ts
// Habilidades de área que derriban o queman árboles (colisión apagada, snapshot `felled`, evento `fell`) y vuelven a crecer.
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import { TREES, TREE_COLLIDERS, TREE_REGROW_SEC, envOfArea, inSafeZone, maxedSkills, resolveCollisions, skillOptions, treesIn } from "@mmorpg/shared";
import type { GameEvent, ServerMsg } from "@mmorpg/shared";

let fails = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "OK  " : "FALLO"} ${name}${extra ? "  " + extra : ""}`); if (!ok) fails++; };
let last: Extract<ServerMsg, { t: "snapshot" }> | undefined; const evs: GameEvent[] = [];
const z = new Zone((_i, m: ServerMsg) => { if (m.t === "snapshot") { last = m; evs.push(...m.events); } }, new SqliteStore(":memory:"));
const ents = (z as any).ents as Map<number, any>;
for (const [id, e] of ents) if (e.kind === "mob") ents.delete(id);
// un sitio fuera de la ciudad con varios árboles juntos
const spot = TREES.map(t => ({ t, n: treesIn(t.x, t.z, 3).length })).filter(o => !inSafeZone(o.t.x, o.t.z)).sort((a, b) => b.n - a.n)[0]!.t;
const id = z.connect(); z.handle(id, { t: "join", name: "Leñador" }); z.handle(id, { t: "create", cls: "barbarian", style: 0, tone: 0 });
const p = ents.get(id); p.level = 20; p.skills = maxedSkills(p.look);
const ult = skillOptions(p.look, 3)[0]!, env = envOfArea(ult);
check("Terremoto derriba árboles", env.fell === 1 && env.mark === "crater", JSON.stringify(env));
p.x = p.tx = spot.x + 1; p.z = p.tz = spot.z; // pegado al tronco
const before = treesIn(p.x, p.z, env.fellR);
z.handle(id, { t: "skill", slot: 3 }); for (let i = 0; i < 160; i++) z.step();
const fell = evs.find(e => e.e === "fell") as Extract<GameEvent, { e: "fell" }> | undefined;
check("evento fell con los árboles del área", !!fell && fell.trees.length === before.length && before.length > 0, `${fell?.trees.length} de ${before.length}`);
check("ya no chocan", before.every(i => TREE_COLLIDERS[i]!.off));
const t0 = TREES[before[0]!]!; const [rx, rz] = resolveCollisions(t0.x, t0.z, 0.4);
check("se puede pisar donde estaba el tronco", Math.hypot(rx - t0.x, rz - t0.z) < 0.01);
check("snapshot felled con cada árbol y cómo cayó", !!last?.felled && last.felled.length === before.length * 2 && last.felled[1] === 1);
check("no se derriban dos veces", treesIn(p.x, p.z, env.fellR).length === 0);
for (let i = 0; i < TREE_REGROW_SEC * 20 + 40; i++) z.step();
check("vuelven a crecer y a chocar", before.every(i => !TREE_COLLIDERS[i]!.off) && !last?.felled);
// el fuego los quema
z.handle(id, { t: "changeClass", cls: "mage", style: 4, tone: 0 } as any); // (fuera del gremio no cambia: se fuerza)
p.look = ["mage", 4, 0]; p.skills = maxedSkills(p.look); evs.length = 0;
const fire = skillOptions(p.look, 3)[0]!; check("El Purgatorio quema", envOfArea(fire).fell === 2, fire.name);
p.skillCd = [0, 0, 0, 0]; z.handle(id, { t: "skill", slot: 3 }); for (let i = 0; i < 120; i++) z.step();
const burnt = evs.find(e => e.e === "fell") as Extract<GameEvent, { e: "fell" }> | undefined;
check("evento fell de árboles quemados", !!burnt && burnt.how === 2 && burnt.trees.length > 0, `${burnt?.trees.length ?? 0} árboles`);
// en la ciudad no pasa nada
const town = TREES.find(t => inSafeZone(t.x, t.z));
if (town) { for (const c of TREE_COLLIDERS) c.off = false; (z as any).treeDown.clear(); evs.length = 0; p.x = p.tx = town.x + 1; p.z = p.tz = town.z; p.skillCd = [0, 0, 0, 0]; z.handle(id, { t: "skill", slot: 3 }); for (let i = 0; i < 120; i++) z.step(); check("en zona segura no cae nada", !evs.some(e => e.e === "fell")); }
console.log(fails ? `\n${fails} fallo(s)` : "\nTodo bien"); process.exit(fails ? 1 : 0);
