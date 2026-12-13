// Uso (gltf-transform no es dependencia del proyecto: instálalo aparte):
//   npm i --prefix /tmp/gt @gltf-transform/core@4 @gltf-transform/functions@4
//   cp tools/assets/build-ranger.mjs /tmp/gt/   (los módulos ESM se buscan junto al script, no con NODE_PATH)
//   node /tmp/gt/build-ranger.mjs <carpeta con los zips de KayKit descomprimidos> apps/client/public/models/Ranger.glb
// Monta Ranger.glb: modelo KayKit Adventurers 2.0 + clips de Character Animations 1.1 (Rig_Medium) con los nombres del juego + arco.
import { NodeIO } from "@gltf-transform/core";
import { mergeDocuments, prune, dedup, unpartition } from "@gltf-transform/functions";
const [S, OUT] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(`${S}/KayKit_Adventurers_2.0_FREE/Characters/gltf/Ranger.glb`);
const root = doc.getRoot(), scene = root.listScenes()[0];
const byName = new Map(root.listNodes().map(n => [n.getName(), n]));
const RIG = `${S}/KayKit_Character_Animations_1.1/Animations/gltf/Rig_Medium/Rig_Medium_`;
const rename = n => n === "Idle_A" ? "Idle" : n === "Cheering" ? "Cheer"
  : n.replace(/^Melee_(1H|2H|Dualwield)_Attack_/, "$1_Melee_Attack_").replace(/^Melee_Unarmed_Attack_/, "Unarmed_Melee_Attack_")
     .replace(/^Melee_Unarmed_Idle$/, "Unarmed_Idle").replace(/^Melee_2H_Idle$/, "2H_Melee_Idle").replace(/^Melee_(Block\w*)$/, "$1")
     .replace(/^Ranged_Magic_Spellcasting_Long$/, "Spellcast_Long").replace(/^Ranged_Magic_Spellcasting$/, "Spellcasting")
     .replace(/^Ranged_Magic_(Shoot|Raise)$/, "Spellcast_$1").replace(/^Ranged_(1H|2H)_/, "$1_Ranged_");
let count = 0;
for (const part of ["General", "MovementBasic", "MovementAdvanced", "CombatMelee", "CombatRanged", "Simulation"]) {
  const src = await io.read(RIG + part + ".glb");
  const map = mergeDocuments(doc, src);
  for (const a of src.getRoot().listAnimations()) {
    if (a.getName() === "T-Pose") continue;
    const na = map.get(a); na.setName(rename(a.getName())); count++;
    for (const ch of na.listChannels()) { const t = byName.get(ch.getTargetNode()?.getName()); if (t) ch.setTargetNode(t); else ch.dispose(); }
  }
  for (const sc of root.listScenes()) if (sc !== scene) sc.dispose();
  for (const a of root.listAnimations()) if (a.getName() === "T-Pose") a.dispose();
}
// arco en la mano izquierda (nodo "Bow", como los accesorios de los otros modelos)
const bowDoc = await io.read(`${S}/KayKit_Adventurers_2.0_FREE/Assets/gltf/bow_withString.gltf`);
const bm = mergeDocuments(doc, bowDoc);
const bow = bm.get(bowDoc.getRoot().listNodes()[0]); bow.setName("Bow");
for (const sc of root.listScenes()) if (sc !== scene) sc.dispose();
byName.get("handslot.l").addChild(bow);
root.setDefaultScene(scene);
// fuera todo lo que no cuelgue de la escena del Ranger (maniquíes y esqueletos de los archivos de animación)
const keep = new Set(); scene.traverse(n => keep.add(n));
const keepSkins = new Set([...keep].map(n => n.getSkin()).filter(Boolean));
for (const sk of root.listSkins()) if (!keepSkins.has(sk)) sk.dispose();
for (const n of root.listNodes()) if (!keep.has(n)) n.dispose();
for (const m of root.listMeshes()) if (/^Mannequin/.test(m.getName())) m.dispose();
await doc.transform(prune(), dedup(), unpartition());
await io.write(OUT, doc);
console.log("clips", root.listAnimations().length, "de", count, "→", root.listAnimations().map(a => a.getName()).join(" "));
