// Guiado de misiones: para cada misión activa, qué hay que hacer ahora y adónde ir (NPC, zona de caza, punto de
// recolección o lugar). Lo usa el cliente para el panel de seguimiento, la flecha del suelo y el minimapa.
import { GATHER_LOOT, GATHER_NODES, type GatherKind } from "./gather";
import { ITEMS, baseItem } from "./items";
import { MOBS, MOB_IDS, MOB_SPAWN_POINTS, type MobId } from "./mobs";
import { NPCS, npcOf, offersOf, questDone, questLock, turnInOf, type QuestDef, type QuestPlayer } from "./quests";
import { GODDESS_STATUE } from "./world";

export interface QuestStep {
  /** Texto corto del objetivo ("Lobos: 2/6", "Habla con Hilda"...). */
  text: string;
  /** Adónde ir (si hay un sitio): un NPC, el centro de una zona o el punto más cercano. */
  goal?: { x: number; z: number; r?: number; npc?: string; label: string };
  /** Falta un requisito (nivel, oficio...): el texto lo explica. */
  locked?: boolean;
  /** Ya se puede entregar. */
  ready?: boolean;
}

const npcGoal = (id: string) => { const n = npcOf(id); return n ? { x: n.x, z: n.z, npc: id, label: n.name } : undefined; };
const nearest = <T extends { x: number; z: number }>(list: T[], x: number, z: number) =>
  list.reduce<T | undefined>((b, p) => (!b || Math.hypot(p.x - x, p.z - z) < Math.hypot(b.x - x, b.z - z) ? p : b), undefined);

/** Dónde se consigue un objeto: la criatura que lo suelta o el tipo de punto de recolección. */
function sourceOf(item: string): { mob?: MobId; gather?: GatherKind } {
  const id = baseItem(item);
  for (const k of Object.keys(GATHER_LOOT) as GatherKind[]) if (GATHER_LOOT[k].some(l => l.item === id)) return k === "skin" ? { mob: "wolf", gather: k } : { gather: k };
  for (const m of MOB_IDS) if (MOBS[m].loot.some(l => l.item === id)) return { mob: m };
  return {};
}
function mobGoal(m: MobId, x: number, z: number) {
  const def = MOBS[m];
  const near = nearest(MOB_SPAWN_POINTS[m], x, z); // la zona más cercana (hay criaturas en Valdoria y en las Cumbres)
  return near ? { x: near.x, z: near.z, r: Math.max(10, def.zone.r), label: def.plural } : undefined;
}

export function questStep(q: QuestDef, n: number, p: QuestPlayer & { x: number; z: number }): QuestStep {
  const lock = questLock(q, p);
  if (lock) return { text: lock + (q.minLevel && p.level < q.minLevel ? " (prueba con misiones secundarias)" : ""), locked: true };
  if (questDone(q, n)) {
    const t = npcOf(turnInOf(q));
    return { text: `Vuelve con ${t?.name ?? turnInOf(q)}`, goal: npcGoal(turnInOf(q)), ready: true };
  }
  switch (q.type) {
    case "talk": return { text: `Habla con ${npcOf(q.target)?.name ?? q.target}`, goal: npcGoal(q.target) };
    case "pray": return { text: "Reza ante la estatua de la diosa (F)", goal: { x: GODDESS_STATUE.x, z: GODDESS_STATUE.z, label: "Estatua de la diosa" } };
    case "visit": return { text: `Ve a ${q.place?.name ?? q.target}`, goal: q.place ? { x: q.place.x, z: q.place.z, r: q.place.r, label: q.place.name } : undefined };
    case "kill": {
      const m = q.target as MobId, def = MOBS[m];
      return { text: `${def?.plural ?? q.target}: ${Math.min(n, q.count)}/${q.count}`, goal: def ? mobGoal(m, p.x, p.z) : undefined };
    }
    case "collect": {
      const src = sourceOf(q.target), name = ITEMS[q.target]?.name ?? q.target, text = `${name}: ${Math.min(n, q.count)}/${q.count}`;
      if (src.gather && src.gather !== "skin") {
        const node = nearest(GATHER_NODES.filter(g => g.kind === src.gather), p.x, p.z);
        return { text, goal: node ? { x: node.x, z: node.z, label: name } : undefined };
      }
      return { text, goal: src.mob ? mobGoal(src.mob, p.x, p.z) : undefined };
    }
  }
}

/** NPC que tienen algo para ti: "!" ofrecen una secundaria que ya puedes hacer. */
export function npcsWithOffers(p: QuestPlayer, active: string[]): string[] {
  return NPCS.filter(npc => offersOf(npc.id, p, active).some(o => !o.lock)).map(n => n.id);
}
