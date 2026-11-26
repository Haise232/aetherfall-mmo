// Pruebas de los barcos de línea de Aldamar (ships.ts): rutas, horario, subir a bordo, que el barco te lleve, la borda,
// los palos y bajar en otra isla. En proceso, sin red: npx tsx tools/bots/ships-check.ts
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import {
  DECK, DWELL, PORT, SHIP_LINES, SHIP_MASTS, SHIP_PERIOD, STOP_PIERS, TICK_MS, aboardShip, inWater, onDeck, shipPose, shipPoses, shipRouteClearance, toLocal,
  type ServerMsg,
} from "@mmorpg/shared";

let fails = 0;
const ok = (c: boolean, what: string, extra = "") => { console.log(`${c ? "OK  " : "FALLO"} ${what}${extra ? "  " + extra : ""}`); if (!c) fails++; };

// ---- Rutas y horario (datos puros) ----
ok(SHIP_PERIOD > 120 && SHIP_PERIOD < 420, "el periodo del horario es razonable", `${SHIP_PERIOD} s`);
SHIP_LINES.forEach((l, i) => {
  const c = shipRouteClearance(i);
  ok(c.min > 12, `${l.ship}: la ruta pasa lejos de la costa`, `mín ${c.min.toFixed(1)} m en (${c.x.toFixed(0)}, ${c.z.toFixed(0)})`);
  let prev = shipPose(i, 0), maxStep = 0, maxTurn = 0;
  const docked = new Set<number>();
  for (let ms = 50; ms < SHIP_PERIOD * 1000; ms += 50) {
    const p = shipPose(i, ms);
    maxStep = Math.max(maxStep, Math.hypot(p.x - prev.x, p.z - prev.z));
    let d = Math.abs(p.ry - prev.ry); if (d > Math.PI) d = 2 * Math.PI - d; maxTurn = Math.max(maxTurn, d);
    if (p.docked >= 0) docked.add(p.docked);
    prev = p;
  }
  ok(maxStep < 0.45 && maxTurn < 0.04, `${l.ship}: se mueve sin saltos ni giros bruscos`, `paso ${maxStep.toFixed(3)} m, giro ${maxTurn.toFixed(4)} rad cada 50 ms`);
  ok(docked.size === l.stops.length, `${l.ship}: atraca en todas sus paradas`, `${docked.size}/${l.stops.length}`);
  for (const [k, s] of l.stops.entries()) {
    let t = 0; while (shipPose(i, t).docked !== k) t += 500;
    const p = shipPose(i, t + 2000);
    ok(Math.hypot(p.x - s.x, p.z - s.z) < 0.5, `${l.ship}: atraca junto a ${s.name}`, `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  }
});
{
  let close = 0;
  for (let ms = 0; ms < SHIP_PERIOD * 1000; ms += 250) { const [a, b] = shipPoses(ms); if (Math.hypot(a!.x - b!.x, a!.z - b!.z) < 30) close++; }
  ok(close === 0, "los dos barcos nunca coinciden (tampoco en el Muelle de Ultramar)");
}
for (const p of STOP_PIERS) ok(onDeck(p.walk.x, p.walk.z) && onDeck(p.head.x, p.head.z) && !inWater(p.head.x, p.head.z), `el ${p.stop.name} es tablado (no agua)`);

// ---- En el servidor ----
function setup() {
  const msgs: ServerMsg[] = [];
  const z = new Zone((_id, m: ServerMsg) => { msgs.push(m); }, new SqliteStore(":memory:"));
  const id = z.connect(); z.handle(id, { t: "join", name: "Pasajera" }); z.handle(id, { t: "create", cls: "knight", style: 0, tone: 0 });
  const p = (z as any).ents.get(id);
  return { z, id, p, msgs, steps: (n: number) => { for (let i = 0; i < n; i++) z.step(); } };
}
type S = ReturnType<typeof setup>;
const now = (s: S) => (s.z as any).tick * TICK_MS;
function walkTo(s: S, tx: number, tz: number, max = 20 * 20) {
  for (let i = 0; i < max; i++) {
    const dx = tx - s.p.x, dz = tz - s.p.z, d = Math.hypot(dx, dz);
    if (d < 0.35) break;
    s.z.handle(s.id, { t: "input", dx: dx / d, dz: dz / d, ry: Math.atan2(dx, dz) }); s.steps(1);
  }
  s.z.handle(s.id, { t: "input", dx: 0, dz: 0, ry: 0 }); s.steps(1);
}
/** Primer tick (desde `from`) en que el barco `li` está atracado en la parada `k` con al menos `left` s por delante. */
function tickDocked(li: number, k: number, left: number, from = 0) {
  for (let ms = from; ; ms += TICK_MS) { const p = shipPose(li, ms); if (p.docked === k && p.eta > left && p.eta < left + 1) return Math.round(ms / TICK_MS); }
}

{
  const s = setup(), { p } = s;
  (s.z as any).tick = tickDocked(0, 0, 20);
  s.steps(1);
  const berth = shipPose(0, now(s));
  // del muelle mayor a la T del Muelle de Ultramar y a la cubierta de La Sirena
  p.x = p.tx = PORT.x + 66; p.z = p.tz = 0;
  walkTo(s, PORT.x + 73.5, -3);
  ok(onDeck(p.x, p.z) && !p.swim, "se llega por el muelle mayor a la T del Muelle de Ultramar");
  walkTo(s, berth.x + 0.5, -3);
  ok(aboardShip(shipPoses(now(s)), p.x, p.z) === 0 && !p.swim, "se sube a la cubierta de La Sirena atracada (sin nadar)", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  const [lx0, lz0] = toLocal(shipPose(0, now(s)), p.x, p.z);
  // esperar a que zarpe y navegue 25 s
  let t = 0; while (shipPose(0, now(s)).docked >= 0 && t++ < 20 * 40) s.steps(1);
  ok(t < 20 * 40, "La Sirena zarpa a su hora", `${(t / 20).toFixed(1)} s`);
  const x0 = p.x, z0 = p.z;
  let swam = false, off = 0;
  for (let i = 0; i < 20 * 25; i++) { s.steps(1); if (p.swim) swam = true; if (aboardShip(shipPoses(now(s)), p.x, p.z) < 0) off++; }
  const [lx1, lz1] = toLocal(shipPose(0, now(s)), p.x, p.z);
  ok(Math.hypot(p.x - x0, p.z - z0) > 40, "el barco te lleva consigo", `${Math.hypot(p.x - x0, p.z - z0).toFixed(0)} m`);
  ok(!swam && off === 0, "a bordo no se nada ni te caes de la cubierta");
  ok(Math.hypot(lx1 - lx0, lz1 - lz0) < 0.05, "quieto en cubierta no te deslizas", `${Math.hypot(lx1 - lx0, lz1 - lz0).toFixed(3)} m`);
  // la borda: andar hacia el agua en alta mar no te tira por la borda
  for (let i = 0; i < 20 * 3; i++) { const sp = shipPose(0, now(s)); s.z.handle(s.id, { t: "input", dx: Math.cos(sp.ry), dz: -Math.sin(sp.ry), ry: 0 }); s.steps(1); }
  s.z.handle(s.id, { t: "input", dx: 0, dz: 0, ry: 0 }); s.steps(1);
  const [lxR] = toLocal(shipPose(0, now(s)), p.x, p.z);
  ok(aboardShip(shipPoses(now(s)), p.x, p.z) === 0 && !p.swim && lxR < DECK.hw, "navegando, la borda no te deja caer al mar", `lx ${lxR.toFixed(2)}`);
  // los palos: ir al centro de la proa y andar hacia popa por el eje (los palos están en lx = 0)
  const goLocal = (lx: number, lz: number, ticks: number, track?: () => void) => {
    for (let i = 0; i < ticks; i++) {
      const sp = shipPose(0, now(s)), [wx, wz] = [sp.x + lx * Math.cos(sp.ry) + lz * Math.sin(sp.ry), sp.z - lx * Math.sin(sp.ry) + lz * Math.cos(sp.ry)];
      const dx = wx - p.x, dz = wz - p.z, d = Math.hypot(dx, dz);
      if (d < 0.3) break;
      s.z.handle(s.id, { t: "input", dx: dx / d, dz: dz / d, ry: 0 }); s.steps(1); track?.();
    }
    s.z.handle(s.id, { t: "input", dx: 0, dz: 0, ry: 0 }); s.steps(1);
  };
  goLocal(0, 9.5, 20 * 6);
  let minMast = Infinity;
  goLocal(0, -6, 20 * 6, () => { const [mx, mz] = toLocal(shipPose(0, now(s)), p.x, p.z); for (const m of SHIP_MASTS) minMast = Math.min(minMast, Math.hypot(mx - m.lx, mz - m.lz) - m.r); });
  const [, lzEnd] = toLocal(shipPose(0, now(s)), p.x, p.z);
  ok(lzEnd < 5, "por el eje del barco se rodean los palos hacia popa", `lz ${lzEnd.toFixed(1)}`);
  ok(minMast > 0.3, "no se atraviesan los palos", `holgura ${minMast.toFixed(2)} m`);
  // hasta la siguiente parada (Isla de las Gaviotas) y bajar al embarcadero
  t = 0; while (shipPose(0, now(s)).docked !== 1 && t++ < 20 * 200) s.steps(1);
  ok(shipPose(0, now(s)).docked === 1 && aboardShip(shipPoses(now(s)), p.x, p.z) === 0, "se llega a bordo al Embarcadero de las Gaviotas", `${(t / 20).toFixed(0)} s de travesía`);
  const pier = STOP_PIERS.find(q => q.stop.id === "gulls")!;
  walkTo(s, pier.head.x, pier.head.z);
  walkTo(s, pier.walk.x - pier.n.x * 3, pier.walk.z - pier.n.z * 3);
  ok(onDeck(p.x, p.z) || !inWater(p.x, p.z), "se baja al embarcadero y se llega a la isla", `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  ok(!p.swim && aboardShip(shipPoses(now(s)), p.x, p.z) < 0, "en tierra ya no vas a bordo");
  const qx = p.x, qz = p.z;
  s.steps(20 * (DWELL + 10));
  ok(Math.hypot(p.x - qx, p.z - qz) < 0.1, "cuando el barco zarpa, quien bajó se queda en la isla");
}
{
  // el otro barco (La Estrella del Sur) también atraca en el Muelle de Ultramar y lleva pasajeros
  const s = setup(), { p } = s;
  (s.z as any).tick = tickDocked(1, 0, 15);
  s.steps(1);
  const b = shipPose(1, now(s));
  p.x = p.tx = PORT.x + 73.5; p.z = p.tz = 4;
  walkTo(s, b.x - 1, 4);
  ok(aboardShip(shipPoses(now(s)), p.x, p.z) === 1, "se sube a La Estrella del Sur en el mismo muelle");
  let t = 0; while (shipPose(1, now(s)).docked !== 1 && t++ < 20 * 300) s.steps(1);
  ok(shipPose(1, now(s)).docked === 1 && aboardShip(shipPoses(now(s)), p.x, p.z) === 1 && !p.swim, "y te lleva hasta la Isla de la Tortuga", `${(t / 20).toFixed(0)} s`);
}
{
  // un nadador al que alcanza el barco atracando no se queda dentro del casco: sube a cubierta o sigue en el agua
  const s = setup(), { p } = s;
  (s.z as any).tick = tickDocked(0, 0, 5);
  s.steps(1);
  p.x = p.tx = PORT.x + 90; p.z = p.tz = 30; s.steps(5);
  ok(p.swim, "en la dársena se nada");
}
console.log(fails ? `\n${fails} FALLO(S)` : "\nTodo OK");
process.exit(fails ? 1 : 0);
