// Pruebas en proceso del campo helado de la Era de hielo: npx tsx tools/bots/field-check.ts
// Tras el golpe se queda un campo que daña cada segundo y ralentiza a los enemigos dentro del radio, y se acaba a los `field.sec` s.
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import { CLASSES, EPICS, epicKey, epicRadius, equippedSkills, inSafeZone, maxedSkills, skillOptions, TREES, validSkills } from "@mmorpg/shared";
import type { GameEvent, ServerMsg } from "@mmorpg/shared";

let fails = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "OK  " : "FALLO"} ${name}${extra ? "  " + extra : ""}`); if (!ok) fails++; };
const evs: GameEvent[] = [];
const z = new Zone((_i, m: ServerMsg) => { if (m.t === "snapshot") evs.push(...m.events); }, new SqliteStore(":memory:"));
const ents = (z as any).ents as Map<number, any>;
for (const [id, e] of ents) if (e.kind === "mob") ents.delete(id);
const style = CLASSES.find(c => c.id === "mage")!.styles.findIndex(s => (s as { title?: string }).title === "Mago de Hielo");
const id = z.connect(); z.handle(id, { t: "join", name: "Glaciar" }); z.handle(id, { t: "create", cls: "mage", style, tone: 0 });
const p = ents.get(id); p.level = 50; p.skills = maxedSkills(p.look); p.maxHp = p.hp = 1e6;
const ult = skillOptions(p.look, 3)[0]!, fd = EPICS.blizzard.field!, r = epicRadius(ult);
check("la definitiva es la Era de hielo con campo", !!fd && r >= 30, `${ult.name}, radio ${r}`);
const spot = TREES.find(t => !inSafeZone(t.x, t.z) && !inSafeZone(t.x + r, t.z))!;
p.x = p.tx = spot.x + 4; p.z = p.tz = spot.z; for (let i = 0; i < 10; i++) z.step(); p.tx = p.x; p.tz = p.z; // junto al árbol (encima, la colisión lo empujaría y rompería el conjuro)
const spawn = (dx: number) => { const m = (z as any).spawnMob("troll", p.x + dx, p.z); m.maxHp = m.hp = 1e7; m.dmg = 0; return m; };
const near = spawn(r * 0.8), far = spawn(r + 6);
p.skillCd = [0, 0, 0, 0]; z.handle(id, { t: "skill", slot: 3 });
for (let i = 0; i < 20 * 8 && !(z as any).fields.length; i++) z.step(); // el conjuro dura unos segundos
check("tras el conjuro queda un campo", (z as any).fields.length === 1);
const hp0 = near.hp, far0 = far.hp; near.x = p.x + r * 0.8; near.z = p.z; // que no se haya movido fuera
let ticks = 0, slowed = true;
const onHit = () => evs.filter(e => e.e === "hit" && (e as any).to === near.id && (e as any).dot).length;
const h0 = onHit();
for (let i = 0; i < 20 * 5; i++) { near.x = p.x + r * 0.8; near.z = p.z; near.tx = near.x; near.tz = near.z; z.step(); if (near.slow <= 0) slowed = false; }
ticks = onHit() - h0;
check("daña cada segundo dentro del radio", ticks >= 4 && ticks <= 6 && near.hp < hp0, `${ticks} tics en 5 s`);
check("ralentiza sin pausa mientras dura", slowed);
check("no toca a quien está fuera", far.hp === far0 || far.x !== p.x + r + 6, `${far0 - far.hp}`);
for (let i = 0; i < 20 * (fd.sec + 2); i++) z.step();
check("se acaba a su tiempo", (z as any).fields.length === 0);
// El Juicio de las Estrellas: segunda definitiva del Mago de la Luz, se elige con skillPick en la casilla 4
const light = CLASSES.find(c => c.id === "mage")!.styles.findIndex(s => (s as { title?: string }).title === "Mago de la Luz");
p.look = ["mage", light, 0]; p.skills = maxedSkills(p.look); p.skillCd = [0, 0, 0, 0]; evs.length = 0;
const ults = skillOptions(p.look, 3);
check("el Mago de la Luz tiene dos definitivas", ults.length === 2 && epicKey(ults[1]) === "starfall", ults.map(u => u.name).join(" / "));
check("por defecto sigue La Creación", equippedSkills(p.look, p.skills)[3]!.sk.name === ults[0]!.name);
z.handle(id, { t: "skillPick", slot: 3, opt: 1 });
check("skillPick 3/1 equipa el Juicio de las Estrellas", equippedSkills(p.look, p.skills)[3]!.key === "u1" && equippedSkills(p.look, p.skills)[3]!.sk.name === ults[1]!.name);
check("la elección se guarda (validSkills)", validSkills(JSON.parse(JSON.stringify(p.skills)), 50).pick[3] === 1);
const mob = spawn(8); mob.dmg = 0; const m0 = mob.hp; p.skillCd = [0, 0, 0, 0];
z.handle(id, { t: "skill", slot: 3 });
for (let i = 0; i < 20 * 6; i++) { mob.x = p.x + 8; mob.z = p.z; mob.tx = mob.x; mob.tz = mob.z; z.step(); }
const cast = evs.find(e => e.e === "cast" && (e as any).id === id) as any;
check("se lanza tras el conjuro con su clave", !!cast && cast.k === "u1", JSON.stringify(cast ?? null));
check("aturde, daña y deja el campo de luz", mob.hp < m0 && (z as any).fields.length === 1 && (z as any).fields[0].el === "light" && mob.slow > 0, `${m0 - mob.hp} de daño`);
// otra forma sin esa opción vuelve a la de siempre
const st2 = { ...p.skills, pick: [0, 0, 0, 1] };
check("una forma con una sola definitiva usa la suya", equippedSkills(["mage", 0, 0], st2)[3]!.key === "u");
console.log(fails ? `\n${fails} fallo(s)` : "\nTodo bien"); process.exit(fails ? 1 : 0);
