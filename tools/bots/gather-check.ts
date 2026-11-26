// Pruebas en proceso de los oficios (sin red): npx tsx tools/bots/gather-check.ts
// Pesca con picada (acierto, tarde, antes de tiempo, margen por latencia), validaciones de siempre (oficio, herramienta,
// distancia, moverse cancela) y hierbas/mineral con su ritmo (golpe perfecto, aporrear no sirve).
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import { FISHING, GATHER_NODES, LAKE, RHYTHM, TICK_MS, gatherTime, rarityOf, rollGather } from "@mmorpg/shared";
import type { ClientMsg, GameEvent, ServerMsg } from "@mmorpg/shared";

let fails = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "OK  " : "FALLO"} ${name}${extra ? "  " + extra : ""}`); if (!ok) fails++; };
const DT = TICK_MS / 1000;
const TOOL = { fisher: "fishing_rod", gatherer: "sickle", miner: "pickaxe", tanner: "skinning_knife" } as const;

/** Zona con un jugador de oficio `job` junto al primer punto de `kind` (sin criaturas). */
function setup(job: keyof typeof TOOL, kind: "fish" | "herb" | "ore", opts: { tool?: boolean; far?: boolean } = {}) {
  const evs: GameEvent[] = [];
  const z = new Zone((_id, m: ServerMsg) => { if (m.t === "snapshot") evs.push(...m.events); }, new SqliteStore(":memory:"));
  const ents = (z as any).ents as Map<number, any>;
  for (const [id, e] of ents) if (e.kind === "mob") ents.delete(id);
  const id = z.connect(); z.handle(id, { t: "join", name: "Oficial" }); z.handle(id, { t: "create", cls: "knight", style: 0, tone: 0 });
  const p = ents.get(id);
  p.job = job; p.jobLevel = 1; p.jobXp = 0;
  if (opts.tool !== false) p.inv[TOOL[job]] = 1;
  const node = GATHER_NODES.find(n => n.kind === kind)!;
  if (kind === "fish") { // en la orilla, frente al banco de peces (fuera del agua)
    const a = Math.atan2(node.z - LAKE.z, node.x - LAKE.x), r = LAKE.r + (opts.far ? 9 : 0.4);
    p.x = p.tx = LAKE.x + Math.cos(a) * r; p.z = p.tz = LAKE.z + Math.sin(a) * r;
  } else { p.x = p.tx = node.x + (opts.far ? 6 : 1.6); p.z = p.tz = node.z; }
  const h = (m: ClientMsg) => z.handle(id, m);
  const steps = (n: number) => { for (let i = 0; i < n; i++) z.step(); };
  const secs = (s: number) => steps(Math.round(s / DT));
  const count = (e: GameEvent["e"]) => evs.filter(x => x.e === e && (x as any).id === id).length;
  /** Avanza tick a tick hasta que aparezca un evento (máx. `max` s). */
  const until = (e: GameEvent["e"], max = 15) => { const n0 = count(e); for (let i = 0; i < max / DT; i++) { z.step(); if (count(e) > n0) return true; } return false; };
  const notes = () => evs.filter((x): x is Extract<GameEvent, { e: "note" }> => x.e === "note" && x.to === id).map(x => x.text);
  const inv = () => ({ ...p.inv }) as Record<string, number>;
  return { z, p, id, node, h, steps, secs, until, count, notes, inv, evs };
}
const caught = (inv: Record<string, number>) => Object.entries(inv).filter(([k]) => /trout|carp|golden_pike/.test(k)).reduce((a, [, v]) => a + v, 0);

// 1) Pesca: lanzar, esperar la picada y tirar a tiempo → captura
{
  const s = setup("fisher", "fish");
  s.h({ t: "gather", node: s.node.id }); s.steps(1);
  check("empieza a pescar (act = fish)", s.p.gather?.kind === "fish", `dist=${Math.hypot(s.p.x - s.node.x, s.p.z - s.node.z).toFixed(1)} m`);
  s.secs(FISHING.cast * 0.9);
  check("no pica mientras lanza", s.count("bite") === 0);
  const bit = s.until("bite");
  check("el servidor decide la picada (evento bite)", bit, `a los ${((s.p.gather ? (s as any).z.tick - s.p.gather.start : 0) * DT).toFixed(2)} s`);
  s.secs(0.4); // reacción humana
  s.h({ t: "hook" }); s.steps(1);
  check("tirar a tiempo captura (evento gathered)", s.count("gathered") === 1 && caught(s.inv()) >= 1, `peces=${caught(s.inv())}`);
  check("la faena termina y da experiencia de oficio", !s.p.gather && s.p.jobXp > 0, `xp=${s.p.jobXp}`);
}
// 2) Sin pulsar o tarde: el pez se escapa y vuelve a lanzar solo
{
  const s = setup("fisher", "fish");
  s.h({ t: "gather", node: s.node.id }); s.steps(1);
  s.until("bite");
  s.secs(FISHING.window + 0.15);
  check("sin tirar, el pez se escapa (fishMiss)", s.count("fishMiss") === 1 && s.count("gathered") === 0);
  check("sigue pescando: vuelve a lanzar solo", s.p.gather?.kind === "fish" && !s.p.gather.bit);
  s.h({ t: "hook" }); s.steps(1);
  check("tirar tarde (ya escapado) no captura", s.count("gathered") === 0 && caught(s.inv()) === 0);
  check("…ni cuenta como tirón antes de tiempo (recogiendo el sedal)", s.count("fishMiss") === 1);
  s.until("bite"); s.secs(0.2); s.h({ t: "hook" }); s.steps(1);
  check("en la siguiente picada sí se captura", s.count("gathered") === 1);
}
// 3) Tirar antes de la picada no cuenta (asusta al pez); la siguiente picada se puede cobrar
{
  const s = setup("fisher", "fish");
  s.h({ t: "gather", node: s.node.id }); s.steps(1);
  s.h({ t: "hook" }); s.steps(1);
  check("pulsar mientras lanza se ignora", s.count("fishMiss") === 0 && s.count("gathered") === 0);
  s.secs(FISHING.cast + 0.1);
  const early = s.count("bite") === 0;
  s.h({ t: "hook" }); s.steps(1);
  check("pulsar antes de la picada no captura (el pez se asusta)", early && s.count("gathered") === 0 && s.evs.some(e => e.e === "fishMiss" && e.early), `notas=${s.notes().slice(-1)}`);
  // aporrear: pulsar en cada tick nunca captura
  let spamCaught = false;
  for (let i = 0; i < 12 / DT; i++) { s.h({ t: "hook" }); s.steps(1); if (s.count("gathered")) { spamCaught = true; break; } }
  check("aporrear E sin esperar la picada no sirve", !spamCaught && s.count("bite") === 0, `fishMiss=${s.count("fishMiss")}`);
  // ya sin aporrear: la picada llega y se cobra
  check("al dejar de aporrear vuelve a picar", s.until("bite"));
  s.secs(0.3); s.h({ t: "hook" }); s.steps(1);
  check("…y se captura", s.count("gathered") === 1);
}
// 4) Margen por latencia: con rtt alto se acepta algo más tarde; sin él, no
{
  const late = FISHING.window + 0.25;
  const run = (rtt: number) => {
    const s = setup("fisher", "fish");
    if (rtt) s.h({ t: "ping", n: 1, rtt });
    s.h({ t: "gather", node: s.node.id }); s.steps(1);
    s.until("bite"); s.secs(late); s.h({ t: "hook" }); s.steps(1);
    return s.count("gathered") === 1;
  };
  check(`con rtt 300 ms, tirar a ${late.toFixed(2)} s aún captura`, run(300));
  check(`sin rtt, tirar a ${late.toFixed(2)} s llega tarde`, !run(0));
  const s = setup("fisher", "fish"); s.h({ t: "ping", n: 1, rtt: 99999 });
  check("el rtt que dice el cliente se acota (maxLag)", s.p.rtt === FISHING.maxLag, `rtt=${s.p.rtt}`);
}
// 5) Validaciones de siempre
{
  const s = setup("fisher", "fish", { tool: false });
  s.h({ t: "gather", node: s.node.id }); s.steps(1);
  check("sin caña no pesca", !s.p.gather && s.notes().some(t => /herramienta/.test(t)));
  const f = setup("fisher", "fish", { far: true });
  f.h({ t: "gather", node: f.node.id }); f.steps(1);
  check("lejos del banco no pesca", !f.p.gather);
  const w = setup("miner", "fish");
  w.h({ t: "gather", node: w.node.id }); w.steps(1);
  check("un minero no puede pescar", !w.p.gather && w.notes().some(t => /oficio|pescador/.test(t)));
  const m = setup("fisher", "fish");
  m.h({ t: "gather", node: m.node.id }); m.steps(1);
  m.h({ t: "input", dx: 1, dz: 0, ry: 0 }); m.steps(3);
  check("moverse cancela la pesca", !m.p.gather);
  const h = setup("fisher", "fish");
  h.h({ t: "hook" }); h.steps(1);
  check("tirar sin faena no hace nada", h.count("fishMiss") === 0 && h.count("gathered") === 0);
}
// 6) Hierbas y mineral: sin pulsar terminan a su tiempo de siempre
for (const [job, kind] of [["gatherer", "herb"], ["miner", "ore"]] as const) {
  const s = setup(job, kind);
  s.h({ t: "gather", node: s.node.id }); s.steps(1);
  check(`${kind}: empieza la faena`, s.p.gather?.kind === kind);
  const t0 = gatherTime(kind, 1);
  s.secs(t0 - 0.3);
  check(`${kind}: aún no termina antes de tiempo`, s.count("gathered") === 0);
  s.secs(0.5);
  check(`${kind}: termina a los ${t0.toFixed(1)} s con botín`, s.count("gathered") === 1 && Object.keys(s.inv()).length > 1, Object.keys(s.inv()).join(","));
  s.h({ t: "gather", node: s.node.id }); s.steps(1);
  check(`${kind}: el punto queda agotado`, !s.p.gather && s.notes().some(t => /agotad|recogida/.test(t)));
}
// 7) Ritmo: pulsar en la zona dorada acorta la faena; aporrear no
{
  const ticksTo = (press: "gold" | "spam" | "none", rtt = 0) => {
    const s = setup("miner", "ore");
    if (rtt) s.h({ t: "ping", n: 1, rtt });
    s.h({ t: "gather", node: s.node.id });
    const start = (s.z as any).tick as number;
    s.steps(1);
    let n = 0;
    while (s.p.gather && n < 400) {
      // lo que vería el jugador: el tiempo del servidor menos el rtt (su faena empezó medio rtt después y su pulsación tarda otro medio)
      const sec = ((s.z as any).tick - start) * DT - rtt / 1000, ph = (sec / RHYTHM.period) % 1;
      if (press === "spam" || (press === "gold" && Math.abs(ph - RHYTHM.hit) < DT / 2 + 1e-6)) s.h({ t: "hook" });
      s.steps(1); n++;
    }
    return { n, perfect: s.count("perfect") };
  };
  const none = ticksTo("none"), gold = ticksTo("gold"), spam = ticksTo("spam"), lag = ticksTo("gold", 250);
  check("a ritmo (zona dorada): golpes perfectos y termina antes", gold.perfect >= 2 && gold.n < none.n, `perfectos=${gold.perfect} ticks ${gold.n} < ${none.n}`);
  check("aporreando E: ningún golpe perfecto", spam.perfect === 0 && spam.n >= none.n - 1, `ticks=${spam.n}`);
  check("a ritmo con 250 ms de rtt también cuenta", lag.perfect >= 2, `perfectos=${lag.perfect}`);
}
// 8) La picada bien cobrada mejora la rareza (bonificación pequeña)
{
  let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const mean = (bonus: number) => { let s = 0, n = 0; for (let i = 0; i < 20000; i++) for (const l of rollGather("fish", 1, rand, 0, bonus)) { s += rarityOf(l.item); n++; } return s / n; };
  const a = mean(0), b = mean(FISHING.rarityBonus);
  check("la bonificación de rareza de la picada sube la calidad media", b > a * 1.1 && b < a * 2.5, `${a.toFixed(3)} → ${b.toFixed(3)}`);
}

console.log(fails ? `\n${fails} pruebas fallidas` : "\nTodas las pruebas OK");
process.exit(fails ? 1 : 0);
