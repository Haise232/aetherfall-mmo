// Pruebas del sistema de misiones (en proceso, sin red): npx tsx tools/bots/quest-check.ts
// Historia principal en cadena, secundarias (aceptar, requisitos, límite, abandonar), cadenas que siguen solas,
// misiones de "ve a", bloqueo por nivel, partidas antiguas y guardado.
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import { MAIN_CHAIN, MAX_SIDE_QUESTS, QUESTS, npcOf, questStep, npcsWithOffers, offersOf } from "@mmorpg/shared";
import type { ServerMsg } from "@mmorpg/shared";

let fails = 0;
const ok = (c: boolean, what: string, extra = "") => { console.log(`${c ? "OK  " : "FALLO"} ${what}${extra ? "  " + extra : ""}`); if (!c) fails++; };
const store = new SqliteStore(":memory:");
function join(name: string) {
  const z = new Zone((_id, _m: ServerMsg) => {}, store);
  const id = z.connect(); z.handle(id, { t: "join", name }); z.handle(id, { t: "create", cls: "knight", style: 0, tone: 0 });
  const p = (z as any).ents.get(id), Z = z as any;
  const at = (npc: string) => { const n = npcOf(npc)!; p.x = p.tx = n.x + 1; p.z = p.tz = n.z; };
  return { z, id, p, Z, at, steps: (n: number) => { for (let i = 0; i < n; i++) z.step(); } };
}

// datos
{
  const ids = Object.keys(QUESTS);
  const bad = Object.values(QUESTS).filter(q => !npcOf(q.giver) || (q.type === "talk" && !npcOf(q.target)) || (q.turnIn && !npcOf(q.turnIn)) || (q.next && !QUESTS[q.next]) || (q.type === "visit" && !q.place));
  ok(bad.length === 0, "todas las misiones apuntan a NPC, lugares y siguientes que existen", bad.map(q => q.id).join(","));
  ok(MAIN_CHAIN.length === ids.filter(id => QUESTS[id]!.kind === "main").length, "la historia principal es una sola cadena", `${MAIN_CHAIN.length} misiones`);
  const p0 = { level: 20, job: "miner", completed: [] as string[], x: 0, z: 0 };
  const noGoal = Object.values(QUESTS).filter(q => q.type !== "talk" || true).filter(q => !questStep(q, 0, p0).goal && !questStep(q, 0, p0).locked);
  ok(noGoal.length === 0, "cada misión tiene adónde guiar", noGoal.map(q => q.id).join(","));
}
// 1) principal: oficio → pieles; secundaria con requisitos
{
  const { z, id, p, Z, at } = join("Aprendiz");
  ok(p.quest === "guild", "un personaje nuevo empieza con «Un oficio en Valdoria»");
  at("guild_master"); z.handle(id, { t: "job", job: "tanner" });
  ok(p.quest === "pelts" && p.completedQuests.includes("guild"), "al elegir oficio la historia sigue sola", p.quest);
  z.handle(id, { t: "questAccept", id: "s_wolves" });
  ok(p.sides.length === 0, "no se acepta lejos de quien la da");
  at("steward"); z.handle(id, { t: "questAccept", id: "s_wolves" });
  ok(p.sides.some((s: any) => s.id === "s_wolves"), "se acepta junto al senescal");
  at("tanner"); z.handle(id, { t: "questAccept", id: "s_tusks" });
  ok(!p.sides.some((s: any) => s.id === "s_tusks"), "no se acepta sin el nivel (Colmillos pide nivel 3)");
  for (let i = 0; i < 6; i++) Z.progressKill(p, "wolf");
  Z.progressCollect(p, "wolf_pelt@2", 3); // cualquier rareza cuenta
  ok(p.sides[0].n === 6 && p.questCount === 3, "un lobo cuenta para la secundaria; las pieles, para la principal", `${p.sides[0].n} lobos, ${p.questCount} pieles`);
  at("tanner"); z.handle(id, { t: "questTalk", npc: "tanner" });
  ok(p.quest === "pray" && p.inv.leather_armor >= 1, "entregar las pieles da la recompensa y pasa a rezar");
  const coins = p.coins; at("steward"); z.handle(id, { t: "questTalk", npc: "steward" });
  ok(p.sides.length === 0 && p.coins === coins + QUESTS.s_wolves!.reward.coins!, "entregar la secundaria paga en besantes");
  Z.progressPray(p);
  ok(p.quest === "audience", "rezar completa la principal y llega la audiencia con la reina");
  at("queen"); z.handle(id, { t: "questTalk", npc: "queen" });
  ok(p.quest === "boars", "hablar con la reina encadena «Los campos del sureste»");
  // nivel 1: la principal pide nivel 2 → no avanza
  p.level = 1; Z.progressKill(p, "boar");
  ok(p.questCount === 0, "con nivel bajo la principal no avanza (pide nivel 2)");
  const st = questStep(QUESTS.boars!, 0, { level: 1, completed: p.completedQuests, x: 0, z: 0 });
  ok(!!st.locked && st.text.includes("nivel 2"), "el guiado explica el bloqueo", st.text);
  ok(npcsWithOffers({ level: 1, completed: p.completedQuests }, ["boars"]).length > 0, "y hay NPC con secundarias para mientras", npcsWithOffers({ level: 1, completed: p.completedQuests }, ["boars"]).join(","));
  p.level = 3; for (let i = 0; i < 4; i++) Z.progressKill(p, "boar");
  at("steward"); z.handle(id, { t: "questTalk", npc: "steward" });
  ok(p.quest === "silk", "los jabalíes se entregan al senescal (no a la reina que la dio)");
}
// 2) cadena de secundarias con "ve a" y "habla con"
{
  const { z, id, p, Z, at, steps } = join("Juglar");
  at("bard"); z.handle(id, { t: "questAccept", id: "s_pier" });
  const pl = QUESTS.s_pier!.place!; p.x = p.tx = pl.x; p.z = p.tz = pl.z; steps(12);
  ok(p.completedQuests.includes("s_pier") && p.sides.some((s: any) => s.id === "s_legend"), "llegar al embarcadero completa y empieza sola «La leyenda del lago»");
  z.handle(id, { t: "questAccept", id: "s_legend" });
  ok(p.sides.filter((s: any) => s.id === "s_legend").length === 1, "la continuación no se ofrece aparte");
  at("priestess"); z.handle(id, { t: "questTalk", npc: "priestess" });
  ok(p.sides.some((s: any) => s.id === "s_bones") && !p.sides.some((s: any) => s.id === "s_legend"), "hablar con Iris encadena «Una balada de huesos»");
  Z.progressCollect(p, "ancient_bone", 3);
  ok(p.sides.find((s: any) => s.id === "s_bones").n === 0, "pero pide nivel 8: no avanza hasta tenerlo");
  z.handle(id, { t: "questAbandon", id: "s_bones" });
  ok(!p.sides.some((s: any) => s.id === "s_bones"), "se puede abandonar");
  const offered = offersOf("priestess", { level: 8, completed: p.completedQuests }, []).map(o => o.q.id);
  ok(offered.includes("s_bones"), "una continuación abandonada se puede retomar con quien la dio", offered.join(","));
  // límite de secundarias
  p.level = 20; p.job = "miner";
  for (const [npc, q] of [["steward", "s_wolves"], ["tanner", "s_tusks"], ["auctioneer", "s_ore"], ["foreman", "s_gallery"], ["deep_sentinel", "s_trollpass"], ["priestess", "s_bones"], ["priestess", "s_herbs"]] as const) { at(npc); z.handle(id, { t: "questAccept", id: q }); }
  ok(p.sides.length === MAX_SIDE_QUESTS, `no más de ${MAX_SIDE_QUESTS} secundarias a la vez`, `${p.sides.length}`);
  ok(!p.sides.some((s: any) => s.id === "s_herbs"), "las de otro oficio no se aceptan (Hierbas es de recolector)");
  Z.save(p);
  const again = join("Juglar");
  ok(again.p.sides.length === MAX_SIDE_QUESTS, "las secundarias se guardan y se recuperan", `${again.p.sides.length}`);
}
// 3) partida antigua que terminó la historia de antes: sigue por el capítulo nuevo
{
  store.save("Veterano", { level: 9, xp: 0, inv: {}, equip: {}, look: ["knight", 0, 0], quest: undefined, questCount: 0, completedQuests: ["guild", "pelts", "pray"], job: "fisher" });
  const { p } = join("Veterano");
  ok(p.quest === "audience", "una partida que ya había rezado continúa con «Audiencia con la reina»", String(p.quest));
}
console.log(fails ? `\n${fails} fallos` : "\nTodo OK");
process.exit(fails ? 1 : 0);
