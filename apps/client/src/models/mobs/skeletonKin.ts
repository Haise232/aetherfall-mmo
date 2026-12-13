// Esqueletos nuevos (KayKit Skeletons 1.1, CC0; armas montadas con tools/assets/build-skeletons.mjs): hechicero con
// báculo, acechador con dos hojas y esbirro con hacha y escudo. Sin clips propios: usan los compartidos (Skeletons_*,
// Melee_*, Ranged_Magic_*) de KayKit Character Animations 1.1. Ojos que brillan con el color de cada uno.
import * as THREE from "three";
import { RigMob, loadGlb, type RigCfg } from "./rig";
import type { MobModel } from "./types";

type Kin = "mage" | "rogue" | "minion";
const CFG: Record<Kin, { url: string; eyes: number; cfg: Omit<RigCfg, "gltf"> }> = {
  mage: {
    url: "/models/mobs/Skeleton_Mage.glb", eyes: 0xb58cff,
    cfg: { scale: 0.88, height: 2.3, ring: 1.1, hit: [0.95, 2.05, 0.95], attackSec: 1.1, shared: true, walkRef: 1.4, runRef: 3, runAt: 3.4,
      clips: { idle: "Skeletons_Idle", walk: "Skeletons_Walking", run: "Running_B", attack: ["Ranged_Magic_Shoot", "Ranged_Magic_Raise"], hurt: ["Hit_A", "Hit_B"], death: "Skeletons_Death", revive: "Skeletons_Awaken_Standing" } },
  },
  rogue: {
    url: "/models/mobs/Skeleton_Rogue.glb", eyes: 0xff5a4a,
    cfg: { scale: 0.86, height: 2.1, ring: 1, hit: [0.9, 1.9, 0.9], attackSec: 0.7, shared: true, walkRef: 1.6, runRef: 3.4, runAt: 3.3,
      clips: { idle: "Melee_Unarmed_Idle", walk: "Sneaking", run: "Running_A", attack: ["Melee_Dualwield_Attack_Slice", "Melee_Dualwield_Attack_Stab", "Melee_Dualwield_Attack_Chop"], hurt: ["Hit_A", "Hit_B"], death: "Skeletons_Death", revive: "Skeletons_Awaken_Standing" } },
  },
  minion: {
    url: "/models/mobs/Skeleton_Minion.glb", eyes: 0xffc84a,
    cfg: { scale: 0.78, height: 1.9, ring: 0.9, hit: [0.85, 1.75, 0.85], attackSec: 0.8, shared: true, walkRef: 1.4, runRef: 3.2, runAt: 3.2,
      clips: { idle: "Skeletons_Idle", walk: "Skeletons_Walking", run: "Running_B", attack: ["Melee_1H_Attack_Chop", "Melee_1H_Attack_Slice_Diagonal", "Melee_Block_Attack"], hurt: ["Hit_A", "Hit_B"], death: "Skeletons_Death", revive: "Skeletons_Awaken_Floor" } },
  },
};
const eyeMats = new Map<number, THREE.MeshBasicMaterial>(), boneMats = new Map<string, THREE.Material>();

class SkeletonKin extends RigMob {
  constructor(private kin: Kin) { super({ ...CFG[kin].cfg, gltf: loadGlb(CFG[kin].url) }); }
  protected override onBuild(model: THREE.Object3D) {
    const eyes = CFG[this.kin].eyes;
    model.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      if (m.name.endsWith("_Eyes")) { let e = eyeMats.get(eyes); if (!e) { e = new THREE.MeshBasicMaterial({ color: eyes }); eyeMats.set(eyes, e); } m.material = e; }
      else { // hueso viejo y armas oxidadas (compartidos; el destello de golpe usa copias)
        const src = m.material as THREE.MeshStandardMaterial, k = src.uuid;
        let b = boneMats.get(k); if (!b) { const c = src.clone(); c.color.multiply(new THREE.Color(0xe9dfc6)); c.roughness = 1; c.metalness = 0; b = c; boneMats.set(k, b); }
        m.material = b;
      }
    });
  }
}
export const createSkeletonMage = (): MobModel => new SkeletonKin("mage");
export const createSkeletonRogue = (): MobModel => new SkeletonKin("rogue");
export const createSkeletonMinion = (): MobModel => new SkeletonKin("minion");
