// Pruebas en proceso del modo administrador: npx tsx tools/bots/admin-check.ts
// Al entrar, todo al máximo; con Ñ (adminForm) recorre todas las clases y formas; un jugador normal no puede.
import { Zone } from "../../apps/server/src/zone";
import { SqliteStore } from "../../apps/server/src/store";
import { ADMIN_COINS, ADMIN_FORMS, ADMIN_LEVEL, MOUNTS, SKILL_SLOTS, equippedSkills, freePoints, maxRankOf, skillOptions, skillKey } from "@mmorpg/shared";

let fails = 0;
const check = (name: string, ok: boolean, extra = "") => { console.log(`${ok ? "OK  " : "FALLO"} ${name}${extra ? "  " + extra : ""}`); if (!ok) fails++; };
const z = new Zone(() => {}, new SqliteStore(":memory:"));
const ents = (z as any).ents as Map<number, any>;
const allMaxed = (p: any) => { for (let s = 0; s < SKILL_SLOTS; s++) for (let o = 0; o < skillOptions(p.look, s).length; o++) if ((p.skills.ranks[skillKey(s, o)] ?? 0) !== maxRankOf(s)) return false; return true; };

const a = z.connect(); ents.get(a).acc = { role: "admin", mustChange: false };
z.handle(a, { t: "join", name: "Admin" }); z.handle(a, { t: "create", cls: "knight", style: 0, tone: 1 });
const p = ents.get(a);
check("nivel de administrador", p.level >= ADMIN_LEVEL, `nivel ${p.level}`);
check("todas las habilidades al máximo", allMaxed(p));
check("puntos no negativos", freePoints(p.level, p.skills) >= 0, `${freePoints(p.level, p.skills)} libres`);
check("todas las monturas y barcas", Object.keys(MOUNTS).every(m => p.mounts.includes(m)), p.mounts.join(","));
check("caña del Leviatán y herramientas", ["leviathan_rod", "pickaxe", "sickle", "skinning_knife"].every(t => p.inv[t] > 0));
check("besantes", p.coins >= ADMIN_COINS);
const seen: string[] = [];
for (let i = 0; i < ADMIN_FORMS.length; i++) {
  z.handle(a, { t: "adminForm" });
  seen.push(`${p.look[0]}:${p.look[1]}`);
  if (!allMaxed(p) || equippedSkills(p.look, p.skills).filter(Boolean).length !== SKILL_SLOTS) check(`forma ${p.look} al máximo`, false);
}
check("Ñ recorre todas las formas y vuelve al principio", new Set(seen).size === ADMIN_FORMS.length && seen.at(-1) === "knight:0", seen.join(" "));
check("conserva el tono", p.look[2] === 1);
const ri = ADMIN_FORMS.findIndex(([c]) => c === "ranger");
z.handle(a, { t: "adminForm", form: ri });
check("el selector elige una forma concreta (Explorador)", p.look[0] === "ranger" && allMaxed(p), `${p.look}`);
z.handle(a, { t: "adminForm", form: 999 });
check("una forma inexistente pasa a la siguiente", p.look[0] !== "ranger" || p.look[1] !== 0);

const b = z.connect(); z.handle(b, { t: "join", name: "Normal" }); z.handle(b, { t: "create", cls: "rogue", style: 0, tone: 0 });
const q = ents.get(b); z.handle(b, { t: "adminForm" });
check("un jugador normal no cambia de forma ni sube", q.look[0] === "rogue" && q.level === 1 && q.coins === 0);
const t = z.connect(); ents.get(t).acc = { role: "admin", mustChange: true };
z.handle(t, { t: "join", name: "Temporal" });
check("con contraseña temporal no entra", !ents.get(t).named || !ents.get(t).persistent);
console.log(fails ? `\n${fails} fallo(s)` : "\nTodo bien"); process.exit(fails ? 1 : 0);
