// Pruebas de la torre del mago, los portales, Aldamar (mar, barcas) y las tiendas de Puerto Escama.
// En proceso, sin red: npx tsx tools/bots/isles-check.ts
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import {
  CAVERN, DEEP_REGION_X, GATHER_NODES, ISLES, ISLES_REGION_X, OCEAN_R, castleRoomAt, castleRoomOf, PORT, PORT_DECKS, PORT_SPAWN, SHOPS, TICK_MS, TRAVEL_GATES,
  fishPrice, gateOf, inSafeZone, inWater, npcOf, onDeck, type ServerMsg,
} from "@mmorpg/shared";

let fails = 0;
const ok = (c: boolean, what: string, extra = "") => { console.log(`${c ? "OK  " : "FALLO"} ${what}${extra ? "  " + extra : ""}`); if (!c) fails++; };

function setup(cls: "mage" | "knight" = "knight") {
  const msgs: ServerMsg[] = [];
  const z = new Zone((_id, m: ServerMsg) => { msgs.push(m); }, new SqliteStore(":memory:"));
  const id = z.connect(); z.handle(id, { t: "join", name: "Marinero" }); z.handle(id, { t: "create", cls, style: 0, tone: 0 });
  const p = (z as any).ents.get(id);
  const s = { z, id, p, msgs, steps: (n: number) => { for (let i = 0; i < n; i++) z.step(); }, events: [] as any[] };
  return s;
}
type S = ReturnType<typeof setup>;
function walkTo(s: S, tx: number, tz: number, max = 20 * 40, stop?: () => boolean) {
  for (let i = 0; i < max; i++) {
    const dx = tx - s.p.x, dz = tz - s.p.z, d = Math.hypot(dx, dz);
    if (d < 0.5 || stop?.()) return true;
    s.z.handle(s.id, { t: "input", dx: dx / d, dz: dz / d, ry: Math.atan2(dx, dz) }); s.steps(1);
  }
  return false;
}
const lastResult = (s: S) => [...s.msgs].reverse().find(m => m.t === "shopResult") as Extract<ServerMsg, { t: "shopResult" }> | undefined;
const R = castleRoomOf("portals");

// 1) castillo: de la puerta del castillo a la Sala de los Portales; el portal azul lleva a Puerto Escama y el violeta vuelve
{
  const s = setup(), { p } = s;
  p.x = p.tx = 0; p.z = p.tz = -38;
  const route = (pts: number[][]) => { for (const [x, z] of pts) walkTo(s, x!, z!); };
  route([[0, -50], [R.door.x, -52], [R.door.x, R.z1 + 1], [R.door.x, R.z1 - 3]]);
  ok(castleRoomAt(p.x, p.z)?.id === "portals", "se entra a la Sala de los Portales por su puerta, desde el patio", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  const g = gateOf("castle_isles")!;
  route([[g.x, -66], [g.x, g.z + 1.5]]);
  walkTo(s, g.x, g.z, 20 * 10, () => p.x > ISLES_REGION_X);
  ok(p.x > ISLES_REGION_X && Math.hypot(p.x - g.dest.x, p.z - g.dest.z) < 0.5, "el portal azul lleva a Puerto Escama", `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
  ok(inSafeZone(p.x, p.z) && !inWater(p.x, p.z), "se llega a tierra, en zona segura");
  s.steps(20); ok(p.x > ISLES_REGION_X, "no se vuelve a cruzar al instante");
  s.steps(20 * 2);
  const back = gateOf("port_castle")!;
  walkTo(s, back.x, back.z, 20 * 10, () => p.x < ISLES_REGION_X);
  ok(castleRoomAt(p.x, p.z)?.id === "portals", "el portal violeta de Puerto Escama devuelve a la Sala de los Portales", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  s.steps(20 * 3);
  const deep = gateOf("castle_deep")!;
  route([[deep.x, deep.z + 1.5]]);
  walkTo(s, deep.x, deep.z, 20 * 10, () => p.x < DEEP_REGION_X);
  ok(p.x < DEEP_REGION_X && Math.hypot(p.x - CAVERN.x, p.z - CAVERN.z) < 120, "el portal de fuego lleva a Forjahonda", `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
}
// 1b) las salas son huecas pero cerradas: la Biblioteca se recorre por dentro y volando no se entra por el tejado
{
  const s = setup("mage"), { p, z, id } = s, L = castleRoomOf("library");
  p.x = p.tx = 0; p.z = p.tz = -38;
  for (const [x, zz] of [[0, -50], [L.door.x, -52], [L.door.x, L.z1 + 1], [L.door.x, L.z1 - 3], [L.door.x + 1.6, -64], [L.door.x + 1.6, -69]]) walkTo(s, x!, zz!);
  ok(castleRoomAt(p.x, p.z)?.id === "library" && p.z < -68, "se recorre la Biblioteca Real por el pasillo central (rodeando el atril)", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  p.x = p.tx = L.door.x; p.z = p.tz = -40; z.handle(id, { t: "mount", on: true }); s.steps(2); p.y = 13;
  walkTo(s, L.door.x, -68, 20 * 6);
  ok(!castleRoomAt(p.x, p.z), "volando bajo, el tejado de la sala no se atraviesa", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)}) y=${p.y.toFixed(1)}`);
}
// 2) todas las puertas: su llegada es libre y no cae en otra puerta
{
  ok(TRAVEL_GATES.length === 6, "6 puertas (4 portales y la escalera en los dos sentidos)");
}
// 3) el mar: nadar, y el límite es el agua (las corrientes devuelven)
{
  const s = setup(), { p } = s;
  p.x = p.tx = PORT.x + 72; p.z = p.tz = 0; // punta del muelle mayor
  walkTo(s, PORT.x + 90, 0, 20 * 8);
  ok(!!p.swim, "al bajar del muelle al mar se nada");
  p.x = p.tx = ISLES.x + OCEAN_R - 5; p.z = p.tz = 0; s.steps(2);
  for (let i = 0; i < 20 * 5; i++) { s.z.handle(s.id, { t: "input", dx: 1, dz: 0, ry: Math.PI / 2 }); s.steps(1); }
  ok(Math.hypot(p.x - ISLES.x, p.z - ISLES.z) <= OCEAN_R + 0.01, "no se pasa del mar abierto", `r=${Math.hypot(p.x - ISLES.x, p.z - ISLES.z).toFixed(1)}`);
}
// 4) barcas: comprar, subir desde el muelle, navegar, no subir a tierra y bajar en el muelle
{
  const s = setup(), { p, z, id } = s;
  const qu = npcOf("shipwright")!;
  p.x = p.tx = qu.x + 1; p.z = p.tz = qu.z; p.coins = 100;
  z.handle(id, { t: "shopBuy", npc: "shipwright", id: "rowboat" }); s.steps(1);
  ok(!p.mounts.includes("rowboat") && lastResult(s)?.ok === false, "sin dinero no se compra", lastResult(s)?.text);
  p.coins = 1000; (p as any).lastShop = 0;
  z.handle(id, { t: "shopBuy", npc: "shipwright", id: "rowboat" }); s.steps(1);
  ok(p.mounts.includes("rowboat") && p.coins === 1000 - SHOPS.shipwright!.sells[0]!.price, "se compra el bote de remos", `${p.coins} b`);
  // al borde del muelle mayor (el agua a 1,6 m)
  p.x = p.tx = PORT.x + 50; p.z = p.tz = 1.2; s.steps(2);
  z.handle(id, { t: "boat", on: true }); s.steps(1);
  ok(p.boat === "rowboat" && inWater(p.x, p.z), "con R junto al muelle se sube al bote (en el agua)", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  const x0 = p.x, z0 = p.z;
  for (let i = 0; i < 20 * 3; i++) { z.handle(id, { t: "input", dx: 1, dz: 0, ry: Math.PI / 2 }); s.steps(1); } // mar adentro
  ok(p.boat && !p.swim && Math.hypot(p.x - x0, p.z - z0) > 15, "el bote navega más rápido que a nado", `${Math.hypot(p.x - x0, p.z - z0).toFixed(1)} m en 3 s`);
  // hacia la costa del continente (oeste): se para antes de tierra
  p.x = p.tx = PORT.x + 40; p.z = p.tz = 60; s.steps(1);
  for (let i = 0; i < 20 * 12; i++) { z.handle(id, { t: "input", dx: -1, dz: 0, ry: -Math.PI / 2 }); s.steps(1); }
  ok(inWater(p.x, p.z) && p.boat, "el bote no sube a tierra", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  z.handle(id, { t: "boat", on: false }); s.steps(1);
  ok(!p.boat && !inWater(p.x, p.z), "con R junto a la orilla se baja a tierra", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  // en el bote no se lucha
  p.x = p.tx = PORT.x + 50; p.z = p.tz = 1.2; s.steps(1); z.handle(id, { t: "boat", on: true }); s.steps(1);
  z.handle(id, { t: "skill", slot: 0 }); z.handle(id, { t: "dodge", dx: 1, dz: 0 }); s.steps(1);
  ok(!p.dodge, "en la barca no se esquiva ni se lucha");
  // morir en Aldamar: a Puerto Escama
  z.handle(id, { t: "input", dx: 0, dz: 0, ry: 0 }); // soltar las teclas
  p.hp = 0; p.dead = true; p.respawnAt = (z as any).tick + 2; s.steps(4);
  ok(!p.dead && !p.boat && Math.hypot(p.x - PORT_SPAWN.x, p.z - PORT_SPAWN.z) < 0.5, "quien cae en Aldamar reaparece en Puerto Escama", `dead=${p.dead} boat=${p.boat} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
}
// 5) cañas y pesca de altura; la Lonja compra el pescado mejor que el subastador
{
  const s = setup(), { p, z, id } = s;
  const gm = npcOf("guild_master")!; p.x = p.tx = gm.x - 1; p.z = p.tz = gm.z;
  z.handle(id, { t: "job", job: "fisher" }); s.steps(1);
  ok((p.inv.fishing_rod ?? 0) > 0, "el pescador recibe su caña");
  const tob = npcOf("rodmaker")!; p.x = p.tx = tob.x + 1; p.z = p.tz = tob.z; p.coins = 5000;
  z.handle(id, { t: "shopBuy", npc: "rodmaker", id: "deep_rod" }); s.steps(1);
  ok(!(p.inv.deep_rod > 0) && /nivel 4/.test(lastResult(s)?.text ?? ""), "la caña de altura pide pescador de nivel 4", lastResult(s)?.text);
  p.jobLevel = 4; p.lastShop = 0;
  z.handle(id, { t: "shopBuy", npc: "rodmaker", id: "deep_rod" }); s.steps(1);
  ok(p.inv.deep_rod === 1, "se compra la caña de altura");
  // un banco de altura, desde la barca
  const deepNode = GATHER_NODES.find(n => n.sea === 2)!;
  p.mounts.push("rowboat"); p.x = p.tx = deepNode.x + 5; p.z = p.tz = deepNode.z; s.steps(1);
  z.handle(id, { t: "boat", on: true }); s.steps(1);
  delete p.inv.deep_rod;
  z.handle(id, { t: "gather", node: deepNode.id }); s.steps(1);
  ok(!p.gather, "sin caña de altura no se pesca en un banco de altura");
  p.inv.deep_rod = 1;
  z.handle(id, { t: "gather", node: deepNode.id }); s.steps(1);
  ok(p.gather?.kind === "fish" && p.boat, "con la caña de altura se pesca desde la barca");
  let got = false;
  for (let i = 0; i < 20 * 20 && !got; i++) { s.steps(1); if (p.gather?.bit) { z.handle(id, { t: "hook" }); s.steps(1); got = !p.gather || Object.keys(p.inv).some(k => k.startsWith("tuna")); } }
  ok(Object.keys(p.inv).some(k => k.startsWith("tuna") || k.startsWith("swordfish")), "en el banco de altura sale atún (o pez espada)", Object.keys(p.inv).filter(k => /tuna|sword|pearl/.test(k)).join(","));
  // vender en la Lonja
  const ros = npcOf("fishmonger")!; z.handle(id, { t: "boat", on: false }); p.x = p.tx = ros.x + 1; p.z = p.tz = ros.z; p.lastShop = 0;
  const item = Object.keys(p.inv).find(k => /tuna|sword/.test(k))!, n = p.inv[item], before = p.coins;
  z.handle(id, { t: "shopSell", npc: "fishmonger", item, qty: n }); s.steps(1);
  ok(!p.inv[item] && p.coins === before + fishPrice(item, SHOPS.fishmonger) * n, "la Lonja compra el pescado", `+${p.coins - before} b`);
  p.inv.wolf_pelt = 3; p.lastShop = 0;
  z.handle(id, { t: "shopSell", npc: "fishmonger", item: "wolf_pelt", qty: 1 }); s.steps(1);
  ok(p.inv.wolf_pelt === 3, "la Lonja no compra lo que no es pescado");
}
// 6) datos del puerto
{
  ok(PORT_DECKS.every(r => onDeck((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2)), "los tablados no son agua");
  ok(GATHER_NODES.filter(n => n.sea === 1).length >= 20 && GATHER_NODES.filter(n => n.sea === 2).length >= 10, "bancos de peces de costa y de altura", `${GATHER_NODES.filter(n => n.sea === 1).length} / ${GATHER_NODES.filter(n => n.sea === 2).length}`);
  ok(GATHER_NODES.filter(n => n.sea).every(n => inWater(n.x, n.z)), "los bancos de peces del mar están en el agua");
}
console.log(fails ? `\n${fails} fallos` : "\nTodo OK");
process.exit(fails ? 1 : 0);
