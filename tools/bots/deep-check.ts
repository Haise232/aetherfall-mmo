// Pruebas de Forjahonda y las tierras del este (en proceso, sin red): npx tsx tools/bots/deep-check.ts
// Se llega a pie por el camino hasta la Bocamina, se baja la escalera (transición a la región subterránea), la ciudad
// es zona segura, los voladores no atraviesan el techo, y quien cae en las Cumbres de Hierro reaparece en Forjahonda.
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import {
  BOCAMINA, CAVERN, DEEP_REGION_X, DEEP_SPAWN, DEEP_STAIRS, EAST_ROAD, TUNNEL, domeH, inSafeZone, NPCS, GATHER_NODES, MOB_SPAWN_POINTS, resolveCollisions, TICK_MS, undergroundAt,
} from "@mmorpg/shared";
import type { ServerMsg } from "@mmorpg/shared";

let fails = 0;
const ok = (c: boolean, what: string, extra = "") => { console.log(`${c ? "OK  " : "FALLO"} ${what}${extra ? "  " + extra : ""}`); if (!c) fails++; };

function setup(cls: "mage" | "knight") {
  const z = new Zone((_id, _m: ServerMsg) => {}, new SqliteStore(":memory:"));
  const id = z.connect(); z.handle(id, { t: "join", name: "Minero" }); z.handle(id, { t: "create", cls, style: 0, tone: 0 });
  const p = (z as any).ents.get(id);
  return { z, id, p, steps: (n: number) => { for (let i = 0; i < n; i++) z.step(); } };
}
/** Anda hacia (tx, tz) con WASD hasta llegar (o `max` ticks). Devuelve true si llegó. */
function walkTo(s: ReturnType<typeof setup>, tx: number, tz: number, max = 20 * 60, stop?: () => boolean) {
  for (let i = 0; i < max; i++) {
    const dx = tx - s.p.x, dz = tz - s.p.z, d = Math.hypot(dx, dz);
    if (d < 0.6 || stop?.()) return true;
    s.z.handle(s.id, { t: "input", dx: dx / d, dz: dz / d, ry: Math.atan2(dx, dz) }); s.steps(1);
  }
  return false;
}

// 1) a pie: de la Puerta Este por el camino hasta la Bocamina, bajar la escalera y llegar a la plaza de la forja
{
  const s = setup("knight"), { p } = s;
  p.x = p.tx = EAST_ROAD[0]!.x; p.z = p.tz = 0;
  let stuck = false;
  for (const q of EAST_ROAD.slice(1)) if (!walkTo(s, q.x, q.z)) stuck = true;
  ok(!stuck && Math.hypot(p.x - BOCAMINA.x, p.z - BOCAMINA.z) < 10, "el camino del este lleva a la Bocamina sin atascos", `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
  ok(Math.abs(BOCAMINA.z) > 60, "la Bocamina no está alineada con la Puerta Este", `z=${BOCAMINA.z}`);
  walkTo(s, BOCAMINA.x, BOCAMINA.z, 20 * 10, () => p.x < DEEP_REGION_X);
  ok(p.x < DEEP_REGION_X && Math.abs(p.z - CAVERN.z) < TUNNEL.hw, "al entrar en la boca se baja a la galería de Forjahonda", `x=${p.x.toFixed(0)}`);
  ok(undergroundAt(p.x, p.z) === 1, "toda la región subterránea cuenta como bajo tierra");
  s.steps(20 * 3); // que pase la espera tras el viaje
  walkTo(s, CAVERN.x - 13, CAVERN.z);
  ok(p.x > CAVERN.x - 14, "por la galería se llega a la plaza de la forja", `x=${p.x.toFixed(1)}`);
  ok(inSafeZone(CAVERN.x - 20, 0) && inSafeZone((TUNNEL.x0 + TUNNEL.x1) / 2, 0), "galería y caverna son zona segura");
  ok(!inSafeZone(300, 60), "las Cumbres de Hierro no son zona segura");
  // de vuelta: subir la escalera devuelve a la superficie, delante de la Bocamina
  walkTo(s, DEEP_STAIRS.x0 - 5, CAVERN.z, 20 * 40, () => p.x > DEEP_REGION_X);
  ok(p.x > DEEP_REGION_X && Math.hypot(p.x - BOCAMINA.x, p.z - BOCAMINA.z) < 7, "subiendo la escalera se sale a la Bocamina", `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
}
// 2) la roca: desde dentro de la caverna no se sale salvo por la galería
{
  let out = 0;
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * Math.PI * 2; if (Math.cos(a) < -0.98) continue; // la galería
    let x = CAVERN.x, z = CAVERN.z;
    for (let i = 0; i < 400; i++) { x += Math.cos(a) * 0.3; z += Math.sin(a) * 0.3; [x, z] = resolveCollisions(x, z, 0.4); }
    if (Math.hypot(x - CAVERN.x, z - CAVERN.z) > CAVERN.r + 1) out++;
  }
  ok(out === 0, "la pared de la caverna no se atraviesa", `salen ${out}`);
}
// 3) en escoba: techo de la galería y de la caverna
{
  const { z, id, p, steps } = setup("mage");
  p.x = p.tx = (TUNNEL.x0 + TUNNEL.x1) / 2; p.z = p.tz = 0;
  z.handle(id, { t: "mount", on: true });
  steps(2);
  ok(!!p.fly, "el mago monta la escoba bajo tierra");
  p.y = 3;
  const hold = (dx: number, dz: number, dy: number, n: number) => { for (let i = 0; i < n; i++) { z.handle(id, { t: "input", dx, dz, ry: 0, dy }); steps(1); } };
  hold(0, 0, 1, 40);
  ok(p.y <= TUNNEL.h - 1 && Math.abs(p.z) < TUNNEL.hw, "en la galería no se sube más allá del techo", `y=${p.y.toFixed(1)}`);
  p.x = p.tx = CAVERN.x + 20; p.z = p.tz = 0; p.y = 5; hold(0, 0, 1, 60);
  ok(p.y <= domeH(20) - 2 && p.y > 15, "en la caverna se sube hasta cerca de la bóveda, sin atravesarla", `y=${p.y.toFixed(1)} techo=${domeH(20).toFixed(1)}`);
}
// 4) reaparición en Forjahonda al caer en las tierras altas
{
  const { z, p, steps } = setup("knight");
  p.x = p.tx = 300; p.z = p.tz = 70; p.hp = 0; p.dead = true; p.respawnAt = (z as any).tick + 2;
  steps(5);
  ok(!p.dead && Math.hypot(p.x - DEEP_SPAWN.x, p.z - DEEP_SPAWN.z) < 0.5, "quien cae en las Cumbres reaparece en Forjahonda", `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
}
// 5) datos: NPC, vetas y criaturas del este en sitios libres
{
  const blocked = (x: number, z: number, r: number) => { const [a, b] = resolveCollisions(x, z, r); return Math.hypot(a - x, b - z) > 0.01; };
  const deepNpcs = NPCS.filter(n => n.x < DEEP_REGION_X);
  ok(deepNpcs.length === 3 && deepNpcs.every(n => !blocked(n.x, n.z, 0.45)), "los 3 NPC de Forjahonda están en sitio libre");
  const east = GATHER_NODES.filter(n => (n.x > 206 && n.x < 1500) || n.x < DEEP_REGION_X);
  ok(east.length >= 20 && east.every(n => !blocked(n.x, n.z, 0.4)), "vetas y hierbas del este en sitio libre", `${east.length} puntos`);
  ok(east.filter(n => Math.hypot(n.x - CAVERN.x, n.z - CAVERN.z) < CAVERN.r).length === 4, "4 vetas en la galería de la mina");
  const mobs = [...MOB_SPAWN_POINTS.skeleton, ...MOB_SPAWN_POINTS.troll].filter(p => p.x > 206 && p.x < 1500);
  ok(mobs.length === 10 && mobs.every(p => !inSafeZone(p.x, p.z)), "esqueletos y troles de las Cumbres", `${mobs.length}`);
}
console.log(fails ? `\n${fails} fallos` : "\nTodo OK");
process.exit(fails ? 1 : 0);
