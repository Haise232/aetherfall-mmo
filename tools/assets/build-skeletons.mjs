// Monta los esqueletos enemigos nuevos (KayKit Skeletons 1.1, CC0) con sus armas colgadas de las manos (nodos con el
// nombre del arma bajo handslot.r / handslot.l). Sin animaciones: usan las compartidas de models/anim/RigMedium.glb.
// Uso: npm i --prefix /tmp/gt @gltf-transform/core@4 @gltf-transform/functions@4
//   cp tools/assets/build-skeletons.mjs /tmp/gt/   (los módulos ESM se buscan junto al script, no con NODE_PATH)
//   node /tmp/gt/build-skeletons.mjs <carpeta con los zips de KayKit descomprimidos> apps/client/public/models/mobs
import { NodeIO } from "@gltf-transform/core";
import { mergeDocuments, prune, dedup, unpartition } from "@gltf-transform/functions";
const [S, OUT] = process.argv.slice(2);
const io = new NodeIO(), P = `${S}/KayKit_Skeletons_1.1_FREE`;
const SETS = {
  Skeleton_Mage: [["Skeleton_Staff", "handslot.r"]],
  Skeleton_Rogue: [["Skeleton_Blade", "handslot.r"], ["Skeleton_Blade", "handslot.l", "Skeleton_Blade_L"]],
  Skeleton_Minion: [["Skeleton_Axe", "handslot.r"], ["Skeleton_Shield_Small_B", "handslot.l"]],
};
for (const [name, gear] of Object.entries(SETS)) {
  const doc = await io.read(`${P}/characters/gltf/${name}.glb`), root = doc.getRoot(), scene = root.listScenes()[0];
  const byName = new Map(root.listNodes().map(n => [n.getName(), n]));
  for (const [asset, slot, rename] of gear) {
    const src = await io.read(`${P}/assets/gltf/${asset}.gltf`), map = mergeDocuments(doc, src);
    const node = map.get(src.getRoot().listScenes()[0].listChildren()[0]); node.setName(rename ?? asset);
    for (const sc of root.listScenes()) if (sc !== scene) sc.dispose();
    byName.get(slot).addChild(node);
  }
  root.setDefaultScene(scene);
  await doc.transform(prune(), dedup(), unpartition());
  await io.write(`${OUT}/${name}.glb`, doc);
  console.log(name, root.listMeshes().map(m => m.getName()).join(" "));
}
