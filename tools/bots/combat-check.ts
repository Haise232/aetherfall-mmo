// Pruebas en proceso del combate (sin red): npx tsx tools/bots/combat-check.ts
// Esquiva frente a ataques anunciados, recarga, combo, huida, llamada a otros y reparto alrededor del objetivo.
// Elementos de las habilidades: quemadura, ralentización, cadena de rayo y bonificación arcana.
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import { ALT_SKILLS, ARCANE_BONUS, BURN, CHAIN, COMBO, DODGE, FX_BURN, FX_SLOW, LAKE, MOB_SPAWN_POINTS, SLOW, burnTickDmg, mobOf } from "@mmorpg/shared";
import type { GameEvent, ServerMsg } from "@mmorpg/shared";

let fails = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "OK  " : "FALLO"} ${name}${extra ? "  " + extra : ""}`); if (!ok) fails++; };
const BASE = MOB_SPAWN_POINTS.boar[0]!; // claro fuera de la muralla, sin obstáculos alrededor

/** Zona con un jugador y solo las criaturas que se pidan (el resto se retira para que no molesten). */
function setup(name = "Prueba", cls: "barbarian" | "mage" = "barbarian") {
  const evs: GameEvent[] = [];
  const z = new Zone((_id, m: ServerMsg) => { if (m.t === "snapshot") evs.push(...m.events); }, new SqliteStore(":memory:"));
  const ents = (z as any).ents as Map<number, any>;
  for (const [id, e] of ents) if (e.kind === "mob") ents.delete(id);
  const id = z.connect(); z.handle(id, { t: "join", name }); z.handle(id, { t: "create", cls, style: 0, tone: 0 }); // sin bloqueo ni críticos al azar (a vida llena, sin furia)
  const p = ents.get(id);
  p.x = p.tx = BASE.x; p.z = p.tz = BASE.z; p.maxHp = p.hp = 5000;
  const mob = (kind: "wolf" | "boar" | "bandit", dx: number, dz: number) => {
    const m = (z as any).spawnMob(kind, BASE.x + dx, BASE.z + dz);
    return m;
  };
  const steps = (n: number) => { for (let i = 0; i < n; i++) z.step(); };
  const secs = (s: number) => steps(Math.round(s * 20));
  return { z, ents, id, p, mob, steps, secs, evs };
}
const hitsTo = (evs: GameEvent[], to: number, from?: number) => evs.filter((e): e is Extract<GameEvent, { e: "hit" }> => e.e === "hit" && e.to === to && (from === undefined || e.from === from));

// 1) Ataque anunciado sin esquivar: alcanza (golpe fuerte del lobo)
{
  const s = setup(); const w = s.mob("wolf", 0, 3);
  w.spCd = 0; w.target = s.id; w.cooldownLeft = 99; // sin mordiscos normales: solo el especial
  s.steps(1);
  const tele = s.evs.find(e => e.e === "telegraph" && e.id === w.id);
  check("el lobo anuncia su salto (evento telegraph)", !!tele, tele ? `shape=${(tele as any).shape} ms=${(tele as any).ms}` : "");
  s.secs(mobOf("wolf").special.wind + 0.1);
  const h = hitsTo(s.evs, s.id, w.id).filter(e => e.sk);
  check("sin esquivar: el salto te alcanza con daño ×2", h.length === 1 && h[0]!.dmg >= mobOf("wolf").damage * 2 - s.p.defense - 1, `golpes=${h.map(x => x.dmg)}`);
}
// 2) Esquivando a un lado: sale de la línea y no le alcanza
{
  const s = setup(); const w = s.mob("wolf", 0, 3);
  w.spCd = 0; w.target = s.id; w.cooldownLeft = 99;
  s.steps(1);
  const x0 = s.p.x;
  s.z.handle(s.id, { t: "dodge", dx: 1, dz: 0 });
  s.secs(1);
  const h = hitsTo(s.evs, s.id, w.id).filter(e => e.sk);
  check("esquivando a un lado se libra del salto", h.length === 0, `desplazamiento=${(s.p.x - x0).toFixed(2)} m`);
  check("la rodada recorre ~5 m con colisiones", Math.abs(s.p.x - x0 - DODGE.dist) < 0.05, (s.p.x - x0).toFixed(3));
  check("evento dodge difundido", s.evs.some(e => e.e === "dodge" && e.id === s.id));
}
// 3) Rodando justo cuando golpea (dentro de la zona): la invulnerabilidad lo evita
{
  const s = setup(); const w = s.mob("bandit", 0, 2.2);
  w.spCd = 0; w.target = s.id; w.cooldownLeft = 99;
  s.steps(1); // empieza el tajo (cono de 4 m hacia el jugador)
  s.secs(mobOf("bandit").special.wind - 0.05); // un tick antes del golpe
  s.z.handle(s.id, { t: "dodge", dx: 1, dz: 0 }); // tarde: cuando golpea aún está dentro del cono, pero rodando
  s.steps(1);
  const { inTeleZone } = await import("@mmorpg/shared");
  const tz = s.evs.find(e => e.e === "telegraph") as any;
  check("(al golpear seguía dentro de la zona)", inTeleZone(tz, s.p.x, s.p.z), `x=${(s.p.x - BASE.x).toFixed(2)}`);
  s.secs(0.4);
  const h = hitsTo(s.evs, s.id, w.id).filter(e => e.sk);
  check("invulnerable mientras rueda (evento evade)", h.length === 0 && s.evs.some(e => e.e === "evade" && e.id === s.id), `golpes=${h.length}`);
}
// 4) Recarga de la esquiva; no se esquiva nadando ni montado
{
  const s = setup();
  const count = () => s.evs.filter(e => e.e === "dodge").length;
  s.z.handle(s.id, { t: "dodge", dx: 1, dz: 0 }); s.secs(0.5);
  s.z.handle(s.id, { t: "dodge", dx: 1, dz: 0 }); s.secs(0.5);
  check("la segunda esquiva en recarga se rechaza", count() === 1);
  s.secs(DODGE.cd);
  s.z.handle(s.id, { t: "dodge", dx: -1, dz: 0 }); s.secs(0.5);
  check("tras la recarga se puede volver a esquivar", count() === 2);
  s.secs(DODGE.cd + 0.2);
  s.z.handle(s.id, { t: "mount", on: true }); s.steps(1);
  s.z.handle(s.id, { t: "dodge", dx: 1, dz: 0 }); s.secs(0.5);
  check("montado no se esquiva", count() === 2);
  s.z.handle(s.id, { t: "mount", on: false });
  s.p.x = s.p.tx = LAKE.x; s.p.z = s.p.tz = LAKE.z; s.steps(2);
  check("(en el lago está nadando)", s.p.swim === true);
  s.z.handle(s.id, { t: "dodge", dx: 1, dz: 0 }); s.secs(0.5);
  check("nadando no se esquiva", count() === 2);
}
// 5) Combo: el 3.er golpe seguido pega +50 % y empuja; moverse entre golpes lo rompe
{
  const s = setup(); const w = s.mob("bandit", 0, 1.8);
  w.maxHp = w.hp = 1e6; w.spCd = 1e9; w.cooldownLeft = 1e9; w.stun = 1e9; // saco de entrenamiento: quieto y sin pegar
  s.z.handle(s.id, { t: "attack", target: w.id });
  s.secs(3.2);
  const h = hitsTo(s.evs, w.id, s.id);
  const comboIdx = h.findIndex(x => x.combo);
  check("combo en el 3.er golpe", comboIdx === 2, `golpes=${h.map(x => x.dmg + (x.combo ? "C" : "")).join(",")}`);
  if (comboIdx === 2) check("combo: +50 % de daño", h[2]!.dmg >= Math.round(h[0]!.dmg * COMBO.mult) - 1 && !h[0]!.crit, `${h[0]!.dmg} -> ${h[2]!.dmg}`);
  const s2 = setup("Mov"); const w2 = s2.mob("bandit", 0, 1.8);
  w2.maxHp = w2.hp = 1e6; w2.spCd = 1e9; w2.cooldownLeft = 1e9; w2.stun = 1e9;
  s2.z.handle(s2.id, { t: "attack", target: w2.id });
  for (let i = 0; i < 70; i++) { // dando pasitos (WASD) entre golpe y golpe, sin salirse del alcance
    s2.z.handle(s2.id, { t: "input", dx: i % 20 < 12 ? 0.05 : -0.05, dz: 0, ry: 0 }); s2.z.step();
  }
  const h2 = hitsTo(s2.evs, w2.id, s2.id);
  check("moviéndose entre golpes no hay combo", h2.length >= 3 && !h2.some(x => x.combo), `golpes=${h2.length}`);
}
// 6) Huida con poca vida: el lobo a < 20 % vuelve hacia su punto de aparición y deja de atacar
{
  const s = setup(); const w = s.mob("wolf", 0, 6);
  w.spawnX = BASE.x; w.spawnZ = BASE.z + 16; w.spCd = 1e9;
  w.target = s.id; s.secs(1.5);
  const d0 = Math.hypot(w.x - w.spawnX, w.z - w.spawnZ), hp0 = w.hp;
  w.hp = Math.floor(w.maxHp * 0.15); const hpLow = w.hp;
  s.secs(2);
  const d1 = Math.hypot(w.x - w.spawnX, w.z - w.spawnZ);
  check("lobo a < 20 % huye hacia su aparición", w.fleeT > 0 && w.target === null && d1 < d0 - 3, `dist aparición ${d0.toFixed(1)} -> ${d1.toFixed(1)} (hp ${hp0}->${hpLow})`);
  check("huyendo no se cura", w.hp === hpLow);
  const b = s.mob("boar", 30, 0); b.target = s.id; b.spCd = 1e9; b.hp = Math.floor(b.maxHp * 0.1); s.secs(1);
  check("el jabalí no huye (no tiene flee)", b.fleeT === 0 && b.target === s.id);
}
// 7) Llamada a otros: al atacar a un lobo, los lobos libres a < 12 m se unen; los lejanos y los de otro tipo no
{
  const s = setup();
  const A = s.mob("wolf", 2, 0), B = s.mob("wolf", 11, 0), C = s.mob("wolf", 2, -11), D = s.mob("wolf", 16, 0), J = s.mob("boar", -9.5, 0);
  for (const m of [A, B, C, D, J]) m.spCd = 1e9;
  s.steps(1);
  const far = [B, C, D, J].map(m => Math.hypot(m.x - s.p.x, m.z - s.p.z).toFixed(1));
  check("(B, C, D y el jabalí fuera de su alcance de aggro y sin objetivo)", [B, C, D, J].every(m => m.target === null), `dist=${far}`);
  s.z.handle(s.id, { t: "attack", target: A.id });
  s.steps(3);
  check("los lobos cercanos acuden", B.target === s.id && C.target === s.id, `B=${B.target} C=${C.target}`);
  check("el lobo lejano y el jabalí no", D.target === null && J.target === null, `D=${D.target} J=${J.target}`);
}
// 8) Separación: 4 lobos que llegan por el mismo lado se reparten alrededor del objetivo
{
  const s = setup();
  const ws = [0, 1, 2, 3].map(i => s.mob("wolf", 6 + i * 0.3, 0.2 * i));
  for (const w of ws) { w.spCd = 1e9; w.target = s.id; }
  s.p.maxHp = s.p.hp = 1e7;
  s.secs(3);
  // media en el tiempo (los pasos laterales son al azar): distancia media entre pares y cuántas veces hay dos casi encima
  let sum = 0, n = 0, close = 0, reach = 0, samples = 0;
  for (let k = 0; k < 40; k++) {
    s.steps(1); samples++;
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) { const d = Math.hypot(ws[i]!.x - ws[j]!.x, ws[i]!.z - ws[j]!.z); sum += d; n++; if (d < 0.5) close++; }
    if (ws.every(w => Math.hypot(w.x - s.p.x, w.z - s.p.z) <= mobOf("wolf").range + 0.3)) reach++;
  }
  check("4 lobos repartidos (distancia media entre pares > 1,4 m; < 5 % de pares a menos de 0,5 m)", sum / n > 1.4 && close / n < 0.05, `media=${(sum / n).toFixed(2)} juntos=${(100 * close / n).toFixed(1)} %`);
  check("todos a su alcance (≥ 90 % del tiempo)", reach / samples >= 0.9, `${reach}/${samples}`);
  // y no se quedan quietas: pasos laterales entre golpes
  const before = ws.map(w => [w.x, w.z] as const); s.secs(2);
  const moved = ws.filter((w, i) => Math.hypot(w.x - before[i]![0], w.z - before[i]![1]) > 0.3).length;
  check("se mueven entre golpes (rodean)", moved >= 2, `${moved}/4 se han movido`);
}
// 9) La araña mantiene la distancia y retrocede si te acercas
{
  const s = setup(); const a = (s.z as any).spawnMob("spider", BASE.x, BASE.z + 12);
  a.spCd = 1e9; a.target = s.id; s.secs(3);
  const d1 = Math.hypot(a.x - s.p.x, a.z - s.p.z);
  s.p.x = s.p.tx = a.x; s.p.z = s.p.tz = a.z - 1.5; s.secs(2);
  const d2 = Math.hypot(a.x - s.p.x, a.z - s.p.z);
  const kite = mobOf("spider").kite!;
  check("la araña se queda a media distancia", d1 >= kite.min - 0.2 && d1 <= kite.max + 0.3, d1.toFixed(2));
  check("y retrocede si te le echas encima", d2 > 3, `${(1.5).toFixed(1)} -> ${d2.toFixed(2)}`);
  check("escupe de lejos", hitsTo(s.evs, s.id, a.id).length > 0);
}
// ---- Elementos (docs/adr/002-combate.md, «Habilidades y elementos») ----
/** Mago con estas habilidades aprendidas y equipadas (pick: opción elegida en cada casilla 1–3). */
function mage(pick: [number, number, number], name = "Maga") {
  const s = setup(name, "mage");
  s.p.level = 10; s.p.skills = { ranks: { s0o0: 1, s1o0: 1, s2o0: 1, [`s0o${pick[0]}`]: 1, [`s1o${pick[1]}`]: 1, [`s2o${pick[2]}`]: 1 }, pick: [...pick] };
  return s;
}
/** Criatura quieta y sin pegar (saco de entrenamiento) con mucha vida. */
const dummy = (m: any, hp = 1e6) => { m.maxHp = m.hp = hp; m.spCd = 1e9; m.cooldownLeft = 1e9; return m; };
const skillHits = (evs: GameEvent[], to: number) => hitsTo(evs, to).filter(e => e.sk);
// 10) Fuego: la bola de fuego quema (3 tics en 3 s, 30 % del golpe en total); renovarla no la acumula
{
  const s = mage([1, 0, 0]); const w = dummy(s.mob("wolf", 0, 8)); w.stun = 1e9;
  s.z.handle(s.id, { t: "skill", slot: 0 }); s.steps(1);
  s.p.target = null; s.p.cooldownLeft = 1e9; // sin auto-ataque: solo la habilidad y su quemadura
  const first = skillHits(s.evs, w.id).filter(e => !e.dot)[0];
  check("bola de fuego: golpe con elemento fuego", first?.el === "fire", `el=${first?.el} dmg=${first?.dmg}`);
  check("(objetivo marcado como quemándose en el snapshot)", (w.burn !== null) && !!(((s.z as any).wireEntities().list.find((x: any) => x.e === w)?.short.fx ?? 0) & FX_BURN));
  s.secs(BURN.ticks * BURN.every + 0.5);
  const dots = skillHits(s.evs, w.id).filter(e => e.dot);
  const per = burnTickDmg(first?.dmg ?? 0);
  check(`quemadura: ${BURN.ticks} tics de ${per} (≈30 % del golpe en total)`, dots.length === BURN.ticks && dots.every(d => d.dmg === per && d.el === "fire"), `tics=${dots.map(d => d.dmg)}`);
  check("la quemadura se apaga al acabar", w.burn === null);
  // renovar: dos bolas seguidas -> solo una quemadura (nunca más de un tic por segundo) que vuelve a empezar
  const s2 = mage([1, 0, 0], "Maga2"); const w2 = dummy(s2.mob("wolf", 0, 8)); w2.stun = 1e9;
  s2.z.handle(s2.id, { t: "skill", slot: 0 }); s2.steps(1); s2.p.cooldownLeft = 1e9; s2.p.target = null;
  s2.secs(1.5); s2.p.skillCd[0] = 0; s2.p.cooldownLeft = 1e9;
  s2.z.handle(s2.id, { t: "skill", slot: 0 }); s2.steps(1); s2.p.target = null;
  s2.secs(BURN.ticks * BURN.every + 0.5);
  const d2 = skillHits(s2.evs, w2.id).filter(e => e.dot);
  check("renovar la quemadura no la acumula (1 tic + 3 tics de la nueva)", d2.length === 1 + BURN.ticks, `tics=${d2.length}`);
}
// 11) Escarcha: la nova congela y, al descongelarse, ralentiza un 40 % durante 3 s
{
  const s = mage([0, 0, 0]); const w = dummy(s.mob("wolf", 0, 4));
  const ctl = dummy(s.mob("wolf", 40, 4)); // otra igual sin escarcha, para comparar
  s.z.handle(s.id, { t: "skill", slot: 1 }); s.steps(1);
  const h = skillHits(s.evs, w.id)[0];
  check("nova de escarcha: golpe de escarcha que congela", h?.el === "frost" && w.stun > 0 && w.slow === SLOW.dur, `el=${h?.el} stun=${w.stun.toFixed(2)} slow=${w.slow}`);
  check("(objetivo marcado como ralentizado en el snapshot)", !!(((s.z as any).wireEntities().list.find((x: any) => x.e === w)?.short.fx ?? 0) & FX_SLOW));
  check("el control no se ha visto afectado", ctl.slow === 0 && ctl.stun <= 0);
  s.secs(w.stun + 0.05);
  check("al descongelarse le quedan ~3 s de ralentización", w.stun <= 0 && w.slow > SLOW.dur - 0.2, `slow=${w.slow.toFixed(2)}`);
  // los dos corren hacia un punto lejano (sin objetivo, vuelven a su aparición): comparar lo que avanzan en 1 s
  for (const m of [w, ctl]) { m.target = null; m.spawnX = m.x + 30; m.spawnZ = m.z; m.tx = m.spawnX; m.tz = m.spawnZ; }
  s.p.x = s.p.tx = BASE.x - 60; // lejos, para que no lo persigan
  const x0 = [w.x, ctl.x]; s.secs(1);
  const dw = w.x - x0[0]!, dc = ctl.x - x0[1]!;
  check("ralentizado avanza ~60 % de lo normal", Math.abs(dw / dc - SLOW.mult) < 0.08, `${dw.toFixed(2)} m frente a ${dc.toFixed(2)} m (×${(dw / dc).toFixed(2)})`);
  s.secs(SLOW.dur);
  check("y se le pasa", w.slow === 0);
}
// 12) Rayo: la cadena alcanza 2 enemigos más (60 %), sin repetir ni pasar de 6 m
{
  const s = mage([0, 2, 0]); const A = dummy(s.mob("wolf", 0, 8)), B = dummy(s.mob("wolf", 3, 8)), C = dummy(s.mob("wolf", 6, 9)), D = dummy(s.mob("wolf", 30, 8));
  for (const m of [A, B, C, D]) m.stun = 1e9;
  s.p.sel = A.id;
  s.z.handle(s.id, { t: "skill", slot: 1 }); s.steps(1);
  const cast = s.evs.find(e => e.e === "cast") as Extract<GameEvent, { e: "cast" }> | undefined;
  const hA = skillHits(s.evs, A.id), hB = skillHits(s.evs, B.id), hC = skillHits(s.evs, C.id), hD = skillHits(s.evs, D.id);
  check("cadena: evento cast con los saltos en orden", JSON.stringify(cast?.chain) === JSON.stringify([B.id, C.id]), `chain=${JSON.stringify(cast?.chain)}`);
  check("alcanza a 2 más, una vez cada uno, y no al lejano", hA.length === 1 && hB.length === 1 && hC.length === 1 && hD.length === 0 && hB[0]!.chain === true && hA[0]!.el === "lightning");
  const exp = Math.round(s.p.dmg * ALT_SKILLS.mage[1][1]!.mult! * CHAIN.frac) - B.defense;
  check("los saltos hacen el 60 % del daño", Math.abs(hB[0]!.dmg - exp) <= 1 && Math.abs(hC[0]!.dmg - exp) <= 1, `principal=${hA[0]!.dmg} saltos=${hB[0]!.dmg},${hC[0]!.dmg} esperado≈${exp}`);
  // solo dos enemigos: salta al otro y no vuelve al primero
  const s2 = mage([0, 2, 0], "Maga3"); const P = dummy(s2.mob("wolf", 0, 8)), Q = dummy(s2.mob("wolf", 3, 8)); P.stun = Q.stun = 1e9;
  s2.p.sel = P.id; s2.z.handle(s2.id, { t: "skill", slot: 1 }); s2.steps(1);
  const c2 = s2.evs.find(e => e.e === "cast") as Extract<GameEvent, { e: "cast" }> | undefined;
  check("con dos enemigos la cadena no repite objetivo", JSON.stringify(c2?.chain) === JSON.stringify([Q.id]) && skillHits(s2.evs, P.id).length === 1, `chain=${JSON.stringify(c2?.chain)}`);
}
// 13) Arcano: +15 % contra objetivos con estado (aturdido)
{
  const s = mage([0, 0, 0]); const a = dummy(s.mob("wolf", 0, 8)), b = dummy(s.mob("wolf", 2, 8));
  a.stun = 1e9; // b libre (pero quieto: sin objetivo ni pasos)
  s.p.sel = a.id; s.z.handle(s.id, { t: "skill", slot: 0 }); s.steps(1);
  s.p.skillCd[0] = 0; s.p.sel = b.id; s.p.target = null; b.target = null;
  s.z.handle(s.id, { t: "skill", slot: 0 }); s.steps(1);
  const ha = skillHits(s.evs, a.id)[0], hb = skillHits(s.evs, b.id)[0];
  check("descarga arcana: +15 % al aturdido", !!ha && !!hb && ha.el === "arcane" && Math.abs(ha.dmg / hb.dmg - ARCANE_BONUS) < 0.05, `${hb?.dmg} -> ${ha?.dmg}`);
}
console.log(fails ? `\n${fails} FALLO(S)` : "\nTodo OK");
process.exit(fails ? 1 : 0);
