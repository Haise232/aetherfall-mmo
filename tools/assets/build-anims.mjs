// Monta apps/client/public/models/anim/RigMedium.glb: SOLO los clips de KayKit Character Animations 1.1 (Rig_Medium, CC0),
// sin mallas, con un único esqueleto. Los modelos KayKit del juego (1.0 y 2.0) tienen los mismos huesos y la misma
// postura de reposo, así que Character los comparte todos (ver models/character.ts, `sharedClips`).
// Uso: npm i --prefix /tmp/gt @gltf-transform/core@4 @gltf-transform/functions@4
//   cp tools/assets/build-anims.mjs /tmp/gt/   (los módulos ESM se buscan junto al script, no con NODE_PATH)
//   node /tmp/gt/build-anims.mjs <carpeta con los zips de KayKit descomprimidos> apps/client/public/models/anim/RigMedium.glb
import { NodeIO } from "@gltf-transform/core";
import { mergeDocuments, prune, dedup, unpartition } from "@gltf-transform/functions";
const [S, OUT] = process.argv.slice(2);
const io = new NodeIO();
const RIG = `${S}/KayKit_Character_Animations_1.1/Animations/gltf/Rig_Medium/Rig_Medium_`;
const doc = await io.read(RIG + "General.glb"), root = doc.getRoot(), scene = root.listScenes()[0];
const byName = new Map(root.listNodes().map(n => [n.getName(), n]));
for (const part of ["MovementBasic", "MovementAdvanced", "CombatMelee", "CombatRanged", "Simulation", "Tools", "Special"]) {
  const src = await io.read(RIG + part + ".glb"), map = mergeDocuments(doc, src);
  for (const a of src.getRoot().listAnimations()) {
    const na = map.get(a);
    if (a.getName() === "T-Pose" || root.listAnimations().some(o => o !== na && o.getName() === a.getName())) { na.dispose(); continue; }
    for (const ch of na.listChannels()) { const t = byName.get(ch.getTargetNode()?.getName()); if (t) ch.setTargetNode(t); else ch.dispose(); }
  }
  for (const sc of root.listScenes()) if (sc !== scene) sc.dispose();
}
for (const a of root.listAnimations()) if (a.getName() === "T-Pose" || /EXPERIMENTAL/.test(a.getName())) a.dispose(); // (los Skeletons_* sirven a los esqueletos enemigos)
// fuera mallas, pieles y todo lo que no sea el esqueleto de la escena
const keep = new Set(); scene.traverse(n => keep.add(n));
for (const n of root.listNodes()) { if (!keep.has(n)) n.dispose(); else { n.setMesh(null); n.setSkin(null); } }
for (const m of root.listMeshes()) m.dispose();
for (const s of root.listSkins()) s.dispose();
root.setDefaultScene(scene);
await doc.transform(prune(), dedup(), unpartition());
await io.write(OUT, doc);
console.log(root.listAnimations().length, "clips:", root.listAnimations().map(a => a.getName()).join(" "));
