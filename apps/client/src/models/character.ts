import * as THREE from "three";
import { buildFocus, weaponTip, type Focus, type FocusElement } from "./magicFocus";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { loadGltf } from "./gltf";
import { track, type Cullable } from "./cull";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { CLASSES, TONES, classOf, type GatherKind, type LookSel } from "@mmorpg/shared";
import { createTools, type ToolSet } from "./tools";

// Personajes con esqueleto y animaciones (KayKit Adventurers, CC0; ver public/models/CREDITOS.md).
// Los modelos comparten los nombres de los huesos (el Ranger es de la versión 2.0, montado con tools/assets/build-ranger.mjs), así que las armas de uno valen en la mano de otro.
export type Kind = "Mage" | "Knight" | "Barbarian" | "Rogue" | "Rogue_Hooded" | "Ranger";

const GLOW = 1; // intensidad del resplandor de las formas bendecidas
const SCALE = 0.85; // los modelos miden ~2.25; el mundo usa ~1.9 m
const load = (kind: Kind): Promise<GLTF> => loadGltf(`/models/${kind}.glb`);
// Clips compartidos de KayKit Character Animations 1.1 (mismos huesos y misma postura de reposo que todos los modelos):
// gestos de reposo, guardias de combate, pasos distintos, saludo, vítores, faenas... Se añaden a los propios de cada modelo.
let shared: Promise<THREE.AnimationClip[]> | undefined;
export const sharedClips = () => (shared ??= loadGltf("/models/anim/RigMedium.glb").then(g => g.animations, () => { shared = undefined; return []; })); // sin ellos esta vez; el siguiente lo reintenta
/** Precarga para que el primer personaje no aparezca con retraso. */
export const preloadCharacters = (kinds: Kind[] = ["Mage", "Knight", "Rogue", "Rogue_Hooded", "Barbarian", "Ranger"]) => { void sharedClips(); return Promise.all(kinds.map(load)); };
/** Forma de andar (A, B o C): los vecinos eligen una al azar para que no anden todos igual. */
export type Gait = "A" | "B" | "C";

// Accesorios: nodo dentro del .glb y modelo que lo contiene.
const ACCESSORY_OWNER: Record<string, Kind> = {
  "1H_Sword": "Knight", "2H_Sword": "Knight", Rectangle_Shield: "Knight", Round_Shield: "Knight", Badge_Shield: "Knight", Knight_Helmet: "Knight", Knight_Cape: "Knight",
  "1H_Axe": "Barbarian", "2H_Axe": "Barbarian", Mug: "Barbarian", Barbarian_Hat: "Barbarian", Barbarian_Cape: "Barbarian", Barbarian_Round_Shield: "Barbarian",
  "1H_Wand": "Mage", "2H_Staff": "Mage", Spellbook: "Mage", Mage_Hat: "Mage", Mage_Cape: "Mage",
  Knife: "Rogue", Rogue_Cape: "Rogue",
  Bow: "Ranger",
};
const SLOT_OF = (name: string) => /Shield|Spellbook|Offhand|Bow/.test(name) ? "handslotl" : /Hat|Helmet/.test(name) ? "head" : /Cape/.test(name) ? "chest" : "handslotr";

// polygonOffset: la sombra de contacto se dibuja siempre por delante del pavimento, sin parpadeo por profundidad.
const BLOB = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12 });
const blobGeo = new THREE.CircleGeometry(0.55, 14).rotateX(-Math.PI / 2);
const hitGeo = new THREE.BoxGeometry(0.95, 1.95, 0.95);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const tinted = new Map<string, THREE.Material>();
// Los modelos KayKit pintan con un atlas de 8x4 casillas (cada una un degradado). Para las formas bendecidas
// se repinta solo la ropa y la armadura (la piel queda igual), conservando el degradado de cada casilla.
const repainted = new Map<string, THREE.Texture>();
function repaint(src: THREE.Texture, palette: Record<number, number>) {
  const key = src.uuid + JSON.stringify(palette);
  let tex = repainted.get(key);
  if (tex) return tex;
  const img = src.image as CanvasImageSource & { width: number; height: number };
  const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext("2d")!; g.drawImage(img, 0, 0);
  const W = cv.width, H = cv.height, cw = W / 8, ch = H / 4, data = g.getImageData(0, 0, W, H), px = data.data;
  for (const [cell, hex] of Object.entries(palette)) {
    const cx = (Number(cell) % 8) * cw, cy = Math.floor(Number(cell) / 8) * ch;
    const r8 = (hex >> 16) & 255, g8 = (hex >> 8) & 255, b8 = hex & 255;
    let sum = 0, n = 0;
    for (let y = cy; y < cy + ch; y++) for (let x = cx; x < cx + cw; x++) { const i = (y * W + x) * 4; sum += px[i]! * 0.3 + px[i + 1]! * 0.59 + px[i + 2]! * 0.11; n++; }
    const ref = Math.max(1, sum / n);
    for (let y = cy; y < cy + ch; y++) for (let x = cx; x < cx + cw; x++) {
      const i = (y * W + x) * 4, k = Math.pow((px[i]! * 0.3 + px[i + 1]! * 0.59 + px[i + 2]! * 0.11) / ref, 0.8);
      px[i] = Math.min(255, r8 * k); px[i + 1] = Math.min(255, g8 * k); px[i + 2] = Math.min(255, b8 * k);
    }
  }
  g.putImageData(data, 0, 0);
  tex = new THREE.CanvasTexture(cv);
  tex.flipY = src.flipY; tex.colorSpace = src.colorSpace; tex.wrapS = src.wrapS; tex.wrapT = src.wrapT;
  tex.magFilter = src.magFilter; tex.minFilter = src.minFilter; tex.channel = src.channel;
  repainted.set(key, tex);
  return tex;
}

export interface Look {
  kind: Kind;
  /** Nombres de accesorios visibles (sombrero, capa, armas...). Pueden ser de otro modelo. */
  show: string[];
  /** Multiplica el color de la ropa/piel: da variedad a los vecinos. */
  tint?: number;
  /** Resplandor propio (formas bendecidas). */
  glow?: number;
  /** Recoloreado del atlas de textura por casillas (formas bendecidas). */
  palette?: Record<number, number>;
  /** Adornos de luz: halo y orbes (mago de la luz) o halo y alas (paladín). */
  aura?: "light" | "paladin";
  /** Foco elemental en la punta del bastón o la varita (magos de escuela). */
  focus?: FocusElement;
}

// ---- adornos de luz de las formas bendecidas ----
const lightMat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
const haloGeo = new THREE.TorusGeometry(0.36, 0.04, 8, 32), orbGeo = new THREE.IcosahedronGeometry(0.09, 1), orbGlowGeo = new THREE.SphereGeometry(0.19, 10, 8);
const featherGeo = new THREE.SphereGeometry(1, 10, 8);
const HALO_MAT = new THREE.MeshStandardMaterial({ color: 0xffd76a, emissive: 0xffb830, emissiveIntensity: 0.9, metalness: 0.3, roughness: 0.35 }), ORB_MAT = new THREE.MeshBasicMaterial({ color: 0xfff6d8 }), ORB_GLOW = lightMat(0xffd98a, 0.28);
const FEATHER = [0xfbf7ec, 0xeee6d2, 0xe9c766].map(c => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.25, roughness: 0.6 }));
/** Ala de plumas (lado derecho: +x). El grupo pivota en el arranque del ala, en la espalda. */
function wing() {
  const g = new THREE.Group();
  for (let row = 0; row < 3; row++) {
    const n = 7 - row * 2, len0 = 1.3 - row * 0.36;
    for (let i = 0; i < n; i++) {
      const f = n > 1 ? i / (n - 1) : 0, ang = 1.05 - f * 1.55, L = len0 * (0.6 + 0.4 * Math.sin(Math.min(1, f * 1.4 + 0.3) * Math.PI));
      const dir = new THREE.Vector3(Math.cos(ang), Math.sin(ang), -0.25).normalize(), m = new THREE.Mesh(featherGeo, FEATHER[row]!);
      m.scale.set(0.1 - row * 0.012, L / 2, 0.025); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      m.position.set(0.05, 0, row * 0.03).addScaledVector(dir, L / 2 + 0.02);
      g.add(m);
    }
  }
  return g;
}
interface Aura { root: THREE.Group; halo?: THREE.Group; wings: THREE.Group[]; orbs: THREE.Group[]; t: number }
function buildAura(kind: "light" | "paladin"): Aura {
  const root = new THREE.Group(), wings: THREE.Group[] = [], orbs: THREE.Group[] = [];
  let halo: THREE.Group | undefined;
  if (kind === "paladin") {
    // aureola horizontal sobre el yelmo y alas de plumas a la espalda
    halo = new THREE.Group(); const ring = new THREE.Mesh(haloGeo, HALO_MAT); ring.rotation.x = Math.PI / 2; halo.add(ring); halo.renderOrder = 6; root.add(halo);
    for (const s of [-1, 1]) { const w = wing(); w.scale.x = s; root.add(w); wings.push(w); }
  } else for (let i = 0; i < 3; i++) { const o = new THREE.Group(); o.add(new THREE.Mesh(orbGeo, ORB_MAT), new THREE.Mesh(orbGlowGeo, ORB_GLOW)); root.add(o); orbs.push(o); }
  return { root, halo, wings, orbs, t: Math.random() * 10 };
}
const FOCUS_UP = new THREE.Vector3(0, 1, 0);
const auraV = new THREE.Vector3(), HALO_Y = 1.26, WING_Y = 0.05, WING_Z = -0.42;

/** Animaciones de cada postura: bajar, reposo y levantarse. */
const POSE_CLIPS = { chair: ["Sit_Chair_Down", "Sit_Chair_Idle", "Sit_Chair_StandUp"], floor: ["Sit_Floor_Down", "Sit_Floor_Idle", "Sit_Floor_StandUp"], lie: ["Lie_Down", "Lie_Idle", "Lie_StandUp"] } as const;
const POSE_UP: Record<string, true> = Object.fromEntries(Object.values(POSE_CLIPS).map(c => [c[2], true]));

/**
 * Faena en curso (la anima el personaje encima del mezclador). `ph`: fase 0..1 del golpe en hierbas, mineral y desuello
 * (el impacto cae en RHYTHM.hit). Pesca: momento (lanzar, esperar, picada, cobrar la pieza o recoger sin ella) y su avance 0..1.
 */
export interface WorkPose {
  kind: GatherKind;
  ph: number;
  fish?: { mode: "cast" | "wait" | "bite" | "reel" | "miss"; k: number };
}
/** Golpe de pico: el clip a dos manos, recorrido según la fase (CHOP_HIT: fracción del clip en que golpea). */
const CHOP_CLIP = "2H_Melee_Attack_Chop", CHOP_HIT = 0.64;

export class Character {
  readonly group = new THREE.Group();
  /** Volumen invisible para picking con raycaster. */
  readonly hitbox = new THREE.Mesh(hitGeo, hitMat);
  /** Sombra de contacto. Quien mueva al personaje en altura puede sacarla a un padre que se quede en el suelo. */
  readonly blob = new THREE.Mesh(blobGeo, BLOB);
  private holder = new THREE.Group();
  /** Recorte por cámara (models/cull.ts): fuera de cuadro no se dibuja ni se anima. */
  private cull: Cullable = { root: this.group, part: this.holder, r: 3, y: 1, vis: true };
  private hiddenDt = 0;
  private model?: THREE.Object3D;
  private mixer?: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current = "";
  private oneShot = "";
  private look: Look;
  private lookKey = "";
  private dead = false;
  private riding = false;
  private airborne = false;
  private armed = false;
  private pendingAttack = false;
  /** Segundos que le quedan en guardia tras pelear, y hasta el próximo gesto de reposo. */
  private fightT = 0; private fidgetT = 6 + Math.random() * 12;
  private flashT = 0;
  private praying = false;
  // nadar: el cuerpo se tumba y se hunde en el agua; brazos y piernas se mueven por código (no hay clip de nadar)
  private swim = false;
  private swimK = 0; // 0 en tierra, 1 en el agua (transición)
  private swimMove = 0; // 0 flotando erguido, 1 braceando tumbado
  private swimPh = 0;
  private swimSpeed = 0; // velocidad suavizada para decidir la postura
  private swimSaved = new Map<THREE.Object3D, { base: THREE.Quaternion; after: THREE.Quaternion }>();
  private swimBones?: Record<string, THREE.Object3D | undefined>;
  /** Postura de descanso (banco, suelo o tumbado); null: de pie. */
  private pose: "chair" | "floor" | "lie" | null = null;
  private mats: THREE.MeshStandardMaterial[] = [];
  private aura?: Aura;
  private focus?: Focus;
  private headBone?: THREE.Object3D;
  private chestBone?: THREE.Object3D;
  // faenas de oficio: herramienta en la mano (oculta el arma) y animación por código encima del mezclador
  private tools?: ToolSet & { kind: GatherKind };
  private work: WorkPose | null = null;
  private lastWork: WorkPose | null = null;
  private workW = 0; // peso de la capa de faena (entra y sale suave)
  private workDy = 0; // cuánto baja el cuerpo (agachado o de rodillas), en metros
  private workSaved = new Map<THREE.Object3D, { base: THREE.Quaternion; after: THREE.Quaternion }>();
  private workBones?: Record<string, THREE.Object3D | undefined>;
  /**
   * Conjuro de una definitiva épica (lo mueve world/epic.ts): `k` de rodillas rezando, `point` brazo derecho señalando,
   * `reach` brazo izquierdo tendido al cielo (La Creación) y `lev` metros que levita. Todo a 0: de pie, como siempre.
   */
  readonly chant = { k: 0, point: 0, reach: 0, lev: 0 };
  private chantSaved = new Map<THREE.Object3D, { base: THREE.Quaternion; after: THREE.Quaternion }>();
  private chantBones?: Record<string, THREE.Object3D | undefined>;

  constructor(look: Look, private opts: { shadow?: boolean; scale?: number; gait?: Gait } = {}) {
    this.look = look;
    this.hitbox.position.y = 0.97;
    this.blob.position.y = 0.09; this.blob.renderOrder = 2;
    this.holder.scale.setScalar(SCALE * (opts.scale ?? 1));
    this.cull.r = 3 * (opts.scale ?? 1);
    this.group.add(this.blob, this.holder, this.hitbox);
    this.setLook(look);
  }

  /** Cambia modelo y accesorios (p. ej. al equipar una armadura). */
  setLook(look: Look) {
    const key = look.kind + "|" + look.show.join(",") + "|" + (look.tint ?? "") + "|" + (look.glow ?? "") + "|" + (look.aura ?? "") + "|" + (look.focus ?? "") + "|" + JSON.stringify(look.palette ?? "");
    if (key === this.lookKey) return;
    const kindChanged = !this.model || look.kind !== this.look.kind || look.tint !== this.look.tint || look.glow !== this.look.glow || look.aura !== this.look.aura || look.palette !== this.look.palette;
    this.lookKey = key; this.look = look;
    this.armed = look.show.some(n => /Sword|Axe|Knife/.test(n));
    if (kindChanged) void this.build(key); else this.applyAccessories();
  }

  private async build(key: string) {
    const look = this.look;
    const [gltf, extra] = await Promise.all([load(look.kind), sharedClips()]);
    if (this.lookKey !== key) return; // ya cambió otra vez mientras cargaba
    const model = SkeletonUtils.clone(gltf.scene);
    model.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = !!this.opts.shadow; m.receiveShadow = false; m.frustumCulled = false;
      if (look.tint !== undefined) {
        const src = m.material as THREE.MeshStandardMaterial, k = src.uuid + ":" + look.tint;
        let mat = tinted.get(k);
        if (!mat) { const c = src.clone(); c.color.multiply(new THREE.Color(look.tint)); mat = c; tinted.set(k, mat); }
        m.material = mat;
      }
    });
    // materiales propios para el destello de golpe (los del .glb se comparten entre clones)
    for (const m of this.mats) m.dispose();
    this.mats = [];
    model.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return;
      const c = (m.material as THREE.MeshStandardMaterial).clone(); m.material = c; this.mats.push(c);
      if (look.palette && c.map) c.map = repaint(c.map, look.palette); // ropa y armadura en blanco, oro y azul
      if (look.glow !== undefined) { c.emissive.setHex(look.glow); c.emissiveMap = c.map; c.emissiveIntensity = GLOW; }
    });
    // adornos de luz: siguen a la cabeza y al pecho sin heredar su giro
    if (this.aura) { this.holder.remove(this.aura.root); this.aura = undefined; }
    this.headBone = model.getObjectByName("head"); this.chestBone = model.getObjectByName("chest");
    if (look.aura) { this.aura = buildAura(look.aura); this.holder.add(this.aura.root); }
    if (this.model) this.holder.remove(this.model);
    this.model = model; this.holder.add(model);
    this.swimBones = undefined; this.swimSaved.clear(); // los huesos de nado son de este modelo
    this.workBones = undefined; this.workSaved.clear();
    this.mixer = new THREE.AnimationMixer(model);
    this.actions.clear(); this.current = ""; this.oneShot = "";
    for (const clip of gltf.animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    for (const clip of extra) if (!this.actions.has(clip.name)) this.actions.set(clip.name, this.mixer.clipAction(clip)); // los del pack, sin pisar los propios
    this.mixer.addEventListener("finished", () => {
      if (this.pose && !this.praying && !(this.oneShot in POSE_UP)) { // ya sentado o tumbado (o acabó un gesto): vuelve al reposo
        const idle = POSE_CLIPS[this.pose][1]; this.oneShot = idle; this.play(idle, 0.15, false, 0.9); return;
      }
      if (this.oneShot in POSE_UP) { this.oneShot = ""; this.praying = false; return; } // ya de pie (también al terminar de rezar)
      if (this.oneShot === "Sit_Floor_Down") {
        this.oneShot = "Sit_Floor_Idle";
        this.play("Sit_Floor_Idle", 0.15, false, 0.9);
      } else if (this.oneShot === "Sit_Floor_StandUp") {
        this.praying = false; this.oneShot = "";
      } else this.oneShot = "";
    });
    this.applyAccessories();
    if (this.pose) { const c = POSE_CLIPS[this.pose]; this.oneShot = c[1]; this.play(c[1], 0, false, 0.9); } // se cargó ya sentado
    this.update(0, 0);
    if (this.pendingAttack) { this.pendingAttack = false; this.attack(); }
  }

  /** Pone el foco elemental en la punta del arma mágica visible (o lo quita). Cuelga de su malla: se oculta con ella. */
  private syncFocus() {
    const model = this.model, el = this.look.focus;
    this.focus?.dispose(); this.focus = undefined;
    if (!model || !el) return;
    const slot = model.getObjectByName("handslotr");
    const weapon = slot?.children.find(o => /Staff|Wand/.test((o.userData.acc as string | undefined) ?? o.name) && this.look.show.includes((o.userData.acc as string | undefined) ?? o.name));
    let mesh: THREE.Mesh | undefined; weapon?.traverse(o => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    if (!mesh) { if (!weapon && this.look.show.some(n => /Staff|Wand/.test(n))) setTimeout(() => { if (this.model === model) this.syncFocus(); }, 300); return; } // prestada: aún cargando
    const { tip, dir, len } = weaponTip(mesh), f = buildFocus(el, len * (/Wand/.test(weapon!.name) ? 0.09 : 0.075));
    f.root.position.copy(tip); f.root.quaternion.setFromUnitVectors(FOCUS_UP, dir);
    mesh.add(f.root); this.focus = f;
  }

  private applyAccessories() {
    const model = this.model; if (!model) return;
    const want = new Set(this.look.show), have = new Set<string>();
    // Los accesorios cuelgan de estos huesos: los propios se muestran u ocultan, los prestados que sobran se quitan.
    for (const slotName of ["handslotr", "handslotl", "head", "chest"]) {
      const slot = model.getObjectByName(slotName); if (!slot) continue;
      for (const o of [...slot.children]) {
        if ((o as THREE.Bone).isBone || o.userData.tool) continue;
        const acc = (o.userData.acc as string | undefined) ?? o.name;
        if (want.has(acc)) { o.visible = true; have.add(acc); }
        else if (o.userData.acc) o.removeFromParent();
        else o.visible = false;
      }
    }
    // Los que faltan se piden prestados a otro modelo (mismo esqueleto).
    for (const name of want) {
      if (have.has(name)) continue;
      const owner = ACCESSORY_OWNER[name]; if (!owner) continue;
      const key = this.lookKey;
      void load(owner).then(g => {
        if (this.lookKey !== key || this.model !== model) return;
        const src = g.scene.getObjectByName(name), slot = model.getObjectByName(SLOT_OF(name));
        if (!src || !slot || slot.children.some(c => c.userData.acc === name)) return;
        const c = src.clone(); c.userData.acc = name; c.visible = !(this.tools && SLOT_OF(name).startsWith("handslot")); // con la herramienta en la mano, el arma espera
        c.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = !!this.opts.shadow; m.frustumCulled = false; } });
        slot.add(c);
      });
    }
    this.attachTools();
    this.syncFocus();
  }

  /** Herramienta del oficio en la mano mientras dura la faena (null: se guarda y vuelve el arma). */
  setTool(kind: GatherKind | null) {
    if ((this.tools?.kind ?? null) === kind) return;
    if (this.tools) { this.tools.hand.removeFromParent(); this.tools.basket?.removeFromParent(); }
    this.tools = kind ? { kind, ...createTools(kind) } : undefined;
    if (this.tools) for (const o of [this.tools.hand, this.tools.basket]) o?.traverse(m => { m.userData.tool = true; if ((m as THREE.Mesh).isMesh) { m.castShadow = !!this.opts.shadow; m.frustumCulled = false; } });
    this.applyAccessories();
  }
  get tool() { return this.tools; }
  /** Engancha la herramienta al hueso de la mano y oculta lo que lleve en las manos (o lo vuelve a mostrar). */
  private attachTools() {
    const model = this.model; if (!model) return;
    const want = new Set(this.look.show);
    for (const slotName of ["handslotr", "handslotl"]) {
      const slot = model.getObjectByName(slotName); if (!slot) continue;
      for (const o of slot.children) if (!(o as THREE.Bone).isBone && !o.userData.tool) o.visible = !this.tools && want.has((o.userData.acc as string | undefined) ?? o.name);
    }
    const t = this.tools; if (!t) return;
    const hand = model.getObjectByName("handslotr");
    if (hand && t.hand.parent !== hand) { hand.add(t.hand); t.hand.rotation.set(...TOOL_ROT[t.kind]); }
    if (t.basket && t.basket.parent !== this.holder) this.holder.add(t.basket); // la cesta se coloca cada fotograma (cuelga derecha)
  }
  /** Faena que anima el personaje (null: ninguna; la capa se desvanece). */
  setWork(w: WorkPose | null) { this.work = w; if (w) this.lastWork = w; }
  /** Punta de la herramienta en el mundo (punta de la caña, de donde sale el sedal; o la hoja). */
  toolTip(out: THREE.Vector3) {
    const t = this.tools; if (!t) return null;
    return t.rod ? t.rod.tip.getWorldPosition(out) : t.hand.localToWorld(out.set(...TOOL_TIP[t.kind]));
  }
  /** Boca de la cesta en el mundo (donde caen las hierbas o el pez). */
  basketPos(out: THREE.Vector3) { const t = this.tools, b = t?.basket; return b ? b.localToWorld(out.set(0, t.basketAt === "hand" ? -0.2 : 0.02, 0)) : null; }

  private play(name: string, fade = 0.18, once = false, timeScale = 1) {
    const a = this.actions.get(name); if (!a) return;
    a.timeScale = timeScale;
    if (this.current === name && !once) return;
    const prev = this.actions.get(this.current);
    a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity); a.clampWhenFinished = once;
    a.fadeIn(fade).play();
    if (prev && prev !== a) prev.fadeOut(fade);
    this.current = name;
  }

  attack() {
    if (!this.mixer) { this.pendingAttack = true; return; }
    if (this.dead) return;
    const clip = this.look.kind === "Mage" ? "Spellcast_Shoot" : this.look.kind === "Ranger" ? "Ranged_Bow_Release" : this.armed ? (Math.random() < 0.5 ? "1H_Melee_Attack_Chop" : "1H_Melee_Attack_Slice_Diagonal") : "Unarmed_Melee_Attack_Punch_A";
    this.oneShot = clip; this.play(clip, 0.08, true, 1.5); this.fightT = 6;
  }
  /** Animación de una habilidad (si el modelo la tiene). */
  /** Gesto del chat (saludar, vítores...): como una habilidad pero sin ponerse en guardia. */
  gesture(clip: string) { if (this.dead || this.riding || !this.actions.has(clip)) return; this.oneShot = clip; this.play(clip, 0.12, true, 1); this.fightT = 0; }
  cast(clip: string) { if (this.dead || this.riding || !this.actions.has(clip)) return; this.oneShot = clip; this.play(clip, 0.08, true, 1.4); this.fightT = 6; }
  /** Reacción a un golpe: destello y, si no está haciendo otra cosa, gesto de dolor. */
  hurt() {
    this.flashT = 1; this.fightT = 6;
    if (this.dead || this.riding || !this.mixer || this.oneShot) return;
    this.oneShot = "Hit_A"; this.play("Hit_A", 0.06, true, 1.6);
  }
  jump() { if (this.dead || this.riding || !this.mixer) return; this.oneShot = "Jump_Full_Short"; this.play("Jump_Full_Short", 0.08, true, 1.5); }
  /** Gesto puntual (vendedores que pregonan, etc.). */
  emote(name: "Cheer" | "Cheering" | "Waving" | "Interact" | "Use_Item" | "Throw" | (string & {})) { if (this.dead || !this.mixer || this.oneShot || !this.actions.has(name)) return; this.oneShot = name; this.play(name, 0.15, true); }
  /** Sentarse en un banco, en el suelo o tumbarse (null: levantarse). */
  setPose(p: "chair" | "floor" | "lie" | null) {
    if (p === this.pose) return;
    const prev = this.pose; this.pose = p;
    if (!this.mixer || this.dead) return;
    if (p) { const c = POSE_CLIPS[p]; this.oneShot = c[0]; this.play(c[0], 0.12, true, 1.1); }
    else if (prev) { const c = POSE_CLIPS[prev]; this.oneShot = c[2]; this.play(c[2], 0.12, true, 1.2); }
  }
  /** Reza ante la estatua de la diosa: se arrodilla en el suelo. */
  pray() { if (this.dead || this.riding || !this.mixer || this.praying) return; this.praying = true; this.oneShot = "Sit_Floor_Down"; this.play("Sit_Floor_Down", 0.12, true, 1.1); }
  /** Termina la oración y se levanta. */
  stopPray() { if (!this.praying) return; this.oneShot = "Sit_Floor_StandUp"; this.play("Sit_Floor_StandUp", 0.12, true, 1.1); }
  /** Nadar: tumbado boca abajo y hundido al avanzar (crol); parado, flota erguido con el agua a los hombros. */
  setSwimming(on: boolean) {
    if (on === this.swim) return;
    this.swim = on;
    if (on) { this.oneShot = ""; this.praying = false; }
  }
  get swimming() { return this.swim; }
  setDead(d: boolean) { if (d === this.dead) return; this.dead = d; this.praying = false; this.oneShot = ""; if (!d) { this.current = ""; this.actions.get("Death_A")?.fadeOut(0.2); } } // al reaparecer, que la muerte no siga mezclada con el reposo
  /** Al montar se sienta con un gesto; al bajar deja de estar sentado. */
  setRiding(on: boolean) {
    if (on === this.riding) return;
    this.riding = on; this.oneShot = "";
    if (on && this.mixer && !this.dead) { this.oneShot = "Sit_Chair_Down"; this.play("Sit_Chair_Down", 0.12, true, 2.2); }
  }
  /** En caída libre (tras bajar de la escoba en el aire); al tocar suelo, aterriza. */
  setAirborne(a: boolean) {
    if (a === this.airborne) return;
    this.airborne = a;
    if (!a && this.mixer && !this.dead && !this.riding) { this.oneShot = "Jump_Land"; this.play("Jump_Land", 0.08, true, 1.4); }
  }
  get loaded() { return !!this.model; }

  /** Guardia de combate según lo que lleva: arco tenso, puños en alto, arma a dos manos o escudo. */
  private stance(): string {
    const show = this.look.show, has = (n: string) => this.actions.has(n);
    const c = this.look.kind === "Ranger" ? "Ranged_Bow_Idle" : this.look.kind === "Mage" ? "Idle"
      : show.some(n => /Shield/.test(n)) ? "Melee_Blocking" : this.armed && !show.includes("Knife") ? "Melee_2H_Idle" : "Melee_Unarmed_Idle";
    return has(c) ? c : "Idle";
  }
  /** `speed`: velocidad real sobre el suelo en unidades/seg. */
  update(dt: number, speed: number) {
    track(this.cull);
    if (!this.cull.vis) { this.hiddenDt = Math.min(2, this.hiddenDt + dt); return; } // fuera de cuadro: se pone al día al volver
    dt += this.hiddenDt; this.hiddenDt = 0;
    if (!this.mixer) return;
    const glow = this.look.glow, base = glow !== undefined ? GLOW : 0;
    if (this.flashT > 0 || (this.mats[0] && this.mats[0].emissiveIntensity !== base)) {
      this.flashT = Math.max(0, this.flashT - dt * 6);
      for (const m of this.mats) {
        if (this.flashT > 0 || glow === undefined) m.emissive.setHex(0xffffff); else m.emissive.setHex(glow);
        m.emissiveIntensity = this.flashT > 0 ? base + this.flashT * 0.7 : base;
      }
    }
    this.focus?.update(dt);
    const au = this.aura;
    if (au) {
      au.t += dt; au.root.visible = !this.dead;
      const t = au.t, head = this.headBone, chest = this.chestBone;
      if (au.halo && head) { this.holder.worldToLocal(head.getWorldPosition(auraV)); au.halo.position.set(auraV.x, auraV.y + HALO_Y + Math.sin(t * 2) * 0.03, auraV.z); au.halo.scale.setScalar(1 + Math.sin(t * 2.6) * 0.04); }
      if (chest) this.holder.worldToLocal(chest.getWorldPosition(auraV)); else auraV.set(0, 1.3, 0);
      au.wings.forEach((w, i) => { const s = i ? 1 : -1, flap = Math.sin(t * 2.2) * 0.12; w.position.set(auraV.x + s * 0.12, auraV.y + WING_Y, auraV.z + WING_Z); w.rotation.set(0, s * (0.3 + flap), s * flap * 0.4); });
      au.orbs.forEach((o, i) => { const a = t * 1.5 + (i * Math.PI * 2) / 3; o.position.set(auraV.x + Math.cos(a) * 0.95, auraV.y + 0.1 + Math.sin(t * 2 + i * 2.1) * 0.25, auraV.z + Math.sin(a) * 0.95); o.children[1]!.scale.setScalar(1 + Math.sin(t * 5 + i) * 0.2); });
    }
    if (this.dead) this.play("Death_A", 0.12, this.current !== "Death_A");
    else if (this.swim) { if (!this.oneShot) this.play("Idle", 0.2); }
    else if (this.riding) { if (!this.oneShot) this.play("Sit_Chair_Idle", 0.2); }
    else if (this.airborne) this.play("Jump_Idle", 0.15);
    else if (this.work && !this.oneShot) {
      // pico: el golpe a dos manos recorrido según la fase; el resto, sobre el reposo (lo demás lo pone animateWork)
      if (this.work.kind === "ore" && this.actions.has(CHOP_CLIP)) {
        this.play(CHOP_CLIP, 0.2, false, 0);
        const a = this.actions.get(CHOP_CLIP)!, d = a.getClip().duration;
        a.time = (((this.work.ph - CHOP_PH + 1) % 1) * d);
      } else this.play("Idle", 0.25);
    }
    else if (!this.oneShot) {
      const gait = this.opts.gait ?? "A";
      if (speed < 0.35) {
        this.fightT = Math.max(0, this.fightT - dt);
        if (this.fightT > 0) this.play(this.stance(), 0.25); // tras pelear: en guardia unos segundos
        else {
          this.play("Idle", 0.22);
          if ((this.fidgetT -= dt) <= 0) { // de vez en cuando cambia el peso, mira alrededor...
            this.fidgetT = 9 + Math.random() * 16;
            if (this.actions.has("Idle_B")) { this.oneShot = "Idle_B"; this.play("Idle_B", 0.35, true, 0.9 + Math.random() * 0.2); }
          }
        }
      } else {
        this.fidgetT = Math.max(this.fidgetT, 3);
        if (speed < 3.2) this.play(this.actions.has("Walking_" + gait) ? "Walking_" + gait : "Walking_A", 0.2, false, Math.max(0.6, speed / 1.7));
        else this.play(gait === "B" && this.actions.has("Running_B") ? "Running_B" : "Running_A", 0.18, false, Math.max(0.8, speed / 5.5));
      }
    }
    this.mixer.update(dt);
    const sw = this.swim && !this.dead;
    if (sw || this.swimK > 0) this.animateSwim(dt, speed, sw);
    this.animateWork(dt);
    this.animateChant();
  }

  /** Postura del conjuro épico (ver `chant`): capa por código encima de todo, como las faenas. */
  private animateChant() {
    const mdl = this.model, c = this.chant;
    for (const [bone, q] of this.chantSaved) if (bone.quaternion.equals(q.after)) bone.quaternion.copy(q.base);
    if (!mdl || this.dead || (c.k <= 0.001 && c.point <= 0.001 && c.reach <= 0.001 && Math.abs(c.lev) <= 0.001)) { this.chantSaved.clear(); return; }
    const b = (this.chantBones ??= Object.fromEntries(["spine", "head", "upperarml", "upperarmr", "lowerarml", "lowerarmr", "upperlegl", "upperlegr", "lowerlegl", "lowerlegr"].map(n => [n, mdl.getObjectByName(n)])));
    for (const bone of Object.values(b)) {
      if (!bone) continue;
      let q = this.chantSaved.get(bone); if (!q) this.chantSaved.set(bone, q = { base: new THREE.Quaternion(), after: new THREE.Quaternion() });
      q.base.copy(bone.quaternion);
    }
    const R = (n: string, axis: THREE.Vector3, ang: number) => { if (ang) rotBone(mdl, b[n], axis, ang); };
    const k = c.k, pt = c.point, rr = c.reach, pray = k * (1 - pt) * (1 - rr);
    // piernas: la izquierda adelantada con el pie en el suelo, la derecha con la rodilla apoyada
    R("upperlegl", X, -1.45 * k); R("lowerlegl", X, 1.5 * k); R("upperlegr", X, -0.1 * k); R("lowerlegr", X, 1.55 * k);
    R("spine", X, 0.18 * pray - 0.1 * rr);
    R("head", X, 0.35 * pray - 0.2 * pt * k - 0.15 * rr);
    // alcanzar (Adán hacia el Creador): brazo izquierdo tendido al frente, el derecho relajado y algo abierto
    if (rr > 0) { R("upperarml", X, -1.6 * rr); R("upperarml", Z, 0.12 * rr); R("lowerarml", X, -0.12 * rr); R("upperarmr", Z, -0.3 * rr); }
    // rezando: manos juntas al pecho
    R("upperarml", X, -0.9 * pray); R("upperarml", Z, 0.5 * pray); R("lowerarml", X, -1.3 * pray);
    R("upperarmr", X, -0.9 * pray); R("upperarmr", Z, -0.5 * pray); R("lowerarmr", X, -1.3 * pray);
    // señalar al pecador: brazo derecho estirado al frente y un poco hacia arriba
    if (pt > 0) { R("upperarmr", X, -1.75 * pt); R("lowerarmr", X, -0.1 * pt); }
    for (const bone of Object.values(b)) { if (!bone) continue; const q = this.chantSaved.get(bone); if (q) q.after.copy(bone.quaternion); }
    if (this.swimK === 0) this.holder.position.y += c.lev - 0.42 * k; // de rodillas el cuerpo baja; levitando sube
  }
  /** Punta del índice (mano + ¾ del antebrazo) de la mano `side` en el mundo; null si el modelo no ha cargado. */
  fingerTip(side: "l" | "r", out: THREE.Vector3): THREE.Vector3 | null {
    const mdl = this.model; if (!mdl) return null;
    const lo = mdl.getObjectByName("lowerarm" + side), hd = mdl.getObjectByName("hand" + side); if (!lo || !hd) return null;
    mdl.updateWorldMatrix(true, true);
    const a = lo.getWorldPosition(wv), h = hd.getWorldPosition(out), len = a.distanceTo(h);
    if (len < 1e-4) return out;
    return out.add(wv2.copy(h).sub(a).multiplyScalar(0.75));
  }
  /** Materiales propios del modelo (para que el Creador brille). */
  get materials() { return this.mats; }

  /**
   * Faenas: capa por código encima del mezclador (como el nado, deshace cada fotograma lo que puso en el anterior).
   * Hierbas: agachado, tajo de hoz en arco a ras de suelo y gesto de echarlo a la cesta. Pesca: lanzar (atrás y
   * adelante), sostener la caña, tensarse con la picada y tirar arriba al cobrar con la otra mano en el carrete.
   * Desollar: de rodillas, cortando con el cuchillo. El pico usa el clip a dos manos (ver update). El cuerpo baja lo
   * justo para que el pie de apoyo siga en el suelo.
   */
  private animateWork(dt: number) {
    const mdl = this.model, h = this.holder;
    const on = !!this.work && !this.dead && !this.riding && !this.swim;
    this.workW = Math.max(0, Math.min(1, this.workW + (on ? dt * 5 : -dt * 4)));
    for (const [bone, q] of this.workSaved) if (bone.quaternion.equals(q.after)) bone.quaternion.copy(q.base);
    if (this.swimK === 0) h.position.y = 0;
    const w = this.lastWork;
    this.placeBasket();
    if (this.workW === 0 || !w || !mdl) { this.workDy = 0; this.workSaved.clear(); return; }
    const b = (this.workBones ??= Object.fromEntries(WORK_BONES.map(n => [n, mdl.getObjectByName(n)])));
    for (const bone of Object.values(b)) {
      if (!bone) continue;
      let q = this.workSaved.get(bone); if (!q) this.workSaved.set(bone, q = { base: new THREE.Quaternion(), after: new THREE.Quaternion() });
      q.base.copy(bone.quaternion);
    }
    const e = this.workW * this.workW * (3 - 2 * this.workW), ph = w.ph;
    const crouch = w.kind === "herb" || w.kind === "skin";
    if (crouch) { h.updateMatrixWorld(true); footLow(b, wv); }
    const R = (bone: string, axis: THREE.Vector3, ang: number) => rotBone(mdl, b[bone], axis, ang * e);
    if (w.kind === "herb") {
      // en cuclillas, con las rodillas abiertas y el pie plano
      for (const s of [1, -1]) { const sd = s > 0 ? "l" : "r"; R(`upperleg${sd}`, X, -1.25); R(`upperleg${sd}`, Z, s * 0.3); R(`lowerleg${sd}`, X, 2.05); R(`foot${sd}`, X, -0.8); }
      R("spine", X, 0.58); R("chest", X, 0.14); R("head", X, -0.28);
      // el tronco gira con el tajo (a la derecha al cargar, a la izquierda al barrer)
      R("chest", Y, kf(ph, [[0, 0.25], [0.42, -0.5], [0.6, -0.4], [0.8, 0.45], [0.92, 0.5], [1, 0.25]]));
      // brazo de la hoz: atrás y a la derecha, barrido rápido a ras de suelo (impacto en ph ≈ 0,72) y gesto hacia la cesta
      R("upperarmr", Y, kf(ph, [[0, 0.7], [0.42, -1.1], [0.6, -0.95], [0.8, 0.55], [0.92, 0.95], [1, 0.7]]));
      R("upperarmr", X, kf(ph, [[0, -1.05], [0.42, -0.55], [0.6, -0.75], [0.75, -1.0], [0.92, -1.15], [1, -1.05]]));
      R("upperarmr", Z, -0.3);
      R("lowerarmr", X, kf(ph, [[0, -0.95], [0.42, -1.2], [0.62, -0.35], [0.8, -0.3], [0.92, -0.9], [1, -0.95]]));
      // la otra mano sostiene la cesta un poco por delante (la levanta al recibir lo cortado)
      R("upperarml", X, -0.5 - bell(ph, 0.93, 0.08) * 0.25); R("upperarml", Z, 0.32); R("lowerarml", X, -0.75);
    } else if (w.kind === "skin") {
      // de rodillas (la derecha en el suelo), inclinado sobre la pieza; el cuchillo corta en tirones cortos
      R("upperlegl", X, -1.45); R("lowerlegl", X, 1.5); R("footl", X, -0.05);
      R("upperlegr", X, 0.05); R("upperlegr", Z, -0.12); R("lowerlegr", X, 1.55); R("footr", X, 0.7);
      R("spine", X, 0.5); R("chest", X, 0.15); R("head", X, 0.1);
      const cut = Math.sin(ph * Math.PI * 2), pull = Math.max(0, Math.sin(ph * Math.PI * 2 - 0.6));
      R("upperarmr", X, -0.75 - cut * 0.22); R("upperarmr", Z, -0.15); R("lowerarmr", X, -0.7 + cut * 0.3);
      R("upperarml", X, -0.65 + pull * 0.15); R("upperarml", Z, 0.2); R("lowerarml", X, -0.55 - pull * 0.25);
    } else if (w.kind === "fish") {
      const f = w.fish ?? { mode: "wait" as const, k: 0 }, k = f.k;
      // brazo de la caña: X negativo la levanta hacia delante (-1,6 = horizontal, -2,7 = por encima de la cabeza, atrás)
      let ax = -0.85, fx = -0.55, lx = -0.75, lz = 0.05, ly = -0.85, lfx = -0.95, lean = 0;
      if (f.mode === "cast") { ax = kf(k, [[0, -0.85], [0.35, -2.75], [0.45, -2.8], [0.6, -1.25], [0.75, -1.05], [1, -0.85]]); fx = kf(k, [[0, -0.55], [0.4, -1.1], [0.6, -0.2], [1, -0.55]]); lean = kf(k, [[0, 0], [0.4, -0.12], [0.62, 0.18], [1, 0]]); lx = -0.55; }
      else if (f.mode === "bite") { const j = Math.sin(k * 40) * 0.05; ax = -0.95 + j; fx = -0.5; lean = 0.08; }
      else if (f.mode === "reel" || f.mode === "miss") { // tirón arriba y a recoger con la otra mano en la manivela
        const up = kf(k, [[0, 0], [0.18, 1], [0.8, 0.85], [1, 0.3]]) * (f.mode === "reel" ? 1 : 0.6);
        ax = -0.85 - up * 0.55; fx = -0.55 - up * 0.25; lean = -up * 0.15;
        const crank = k * Math.PI * 2 * (f.mode === "reel" ? 3 : 2); lx = -0.85 + Math.sin(crank) * 0.12; lfx = -1.0 + Math.cos(crank) * 0.15;
      } else ax += Math.sin(ph * Math.PI * 2) * 0.03; // esperando: respira
      R("spine", X, lean); R("chest", X, lean * 0.4);
      R("upperarmr", X, ax); R("upperarmr", Z, -0.18); R("lowerarmr", X, fx);
      R("upperarml", X, lx); R("upperarml", Y, ly); R("upperarml", Z, lz); R("lowerarml", X, lfx);
      R("head", X, f.mode === "wait" || f.mode === "bite" ? 0.12 : 0);
    }
    if (crouch) { // baja el cuerpo lo que se ha subido el pie más bajo (sigue en el suelo)
      const before = wv.y; h.updateMatrixWorld(true); footLow(b, wv);
      this.workDy = before - wv.y; if (this.swimK === 0) h.position.y = this.workDy;
    } else this.workDy = 0;
    for (const bone of Object.values(b)) { if (!bone) continue; const q = this.workSaved.get(bone); if (q) q.after.copy(bone.quaternion); }
    this.placeBasket();
  }
  /** La cesta cuelga derecha de la mano izquierda (hierbas) o va a la cadera izquierda (pesca). */
  private placeBasket() {
    const t = this.tools, bk = t?.basket, mdl = this.model; if (!bk || !mdl) return;
    const bone = mdl.getObjectByName(t.basketAt === "hand" ? "handslotl" : "hips"); if (!bone) return;
    bone.updateWorldMatrix(true, false);
    this.holder.worldToLocal(bone.getWorldPosition(bk.position));
    if (t.basketAt === "hip") bk.position.add(HIP_BASKET); else bk.position.y += 0.02;
    bk.rotation.set(0, t.basketAt === "hip" ? 0.4 : 0, 0);
  }

  /**
   * Nado: se aplica después del mezclador, encima de la animación de reposo. Hundido hasta el cuello (el cuerpo queda bajo
   * el suelo del lago); al avanzar, braza inclinado hacia delante con la cabeza fuera; parado, flota erguido moviendo
   * brazos y piernas. La velocidad se suaviza con histéresis: los saltos de la red no le hacen cambiar de postura.
   */
  private animateSwim(dt: number, speed: number, on: boolean) {
    this.swimK = Math.max(0, Math.min(1, this.swimK + (on ? dt * 3 : -dt * 4)));
    const h = this.holder, k = this.swimK, e = k * k * (3 - 2 * k);
    // los huesos que la animación de reposo no mueve conservan el giro del fotograma anterior: se deshace antes de
    // aplicar el nuevo (si no, se acumula y la cabeza o las piernas acaban dando vueltas)
    for (const [bone, q] of this.swimSaved) if (bone.quaternion.equals(q.after)) bone.quaternion.copy(q.base);
    if (k === 0) { h.position.set(0, 0, 0); h.rotation.set(0, 0, 0); this.swimSpeed = 0; this.swimMove = 0; this.swimSaved.clear(); return; }
    this.swimSpeed += (Math.min(8, speed) - this.swimSpeed) * Math.min(1, dt * 2.5);
    const goal = this.swimSpeed > 1.2 ? 1 : this.swimSpeed < 0.5 ? 0 : this.swimMove > 0.5 ? 1 : 0;
    this.swimMove += ((on ? goal : 0) - this.swimMove) * Math.min(1, dt * 2.2);
    const m = this.swimMove, ph = (this.swimPh += dt * Math.PI * 2 * (0.55 + m * 0.35));
    // pivote en el cuello (a ras de agua): se inclina hacia delante sin que la cabeza se hunda
    const tilt = SWIM_TILT * m * e, neck = SWIM_NECK, bob = Math.sin(ph) * 0.04 * e;
    h.rotation.set(tilt, 0, 0);
    h.position.set(0, neck - neck * Math.cos(tilt) - (SWIM_SINK + bob) * e, -neck * Math.sin(tilt));
    const mdl = this.model; if (!mdl) return;
    const b = (this.swimBones ??= Object.fromEntries(["upperarml", "upperarmr", "lowerarml", "lowerarmr", "upperlegl", "upperlegr", "lowerlegl", "lowerlegr", "head"].map(n => [n, mdl.getObjectByName(n)])));
    for (const bone of Object.values(b)) { // pose de partida de este fotograma (la del mezclador o la que tenía)
      if (!bone) continue;
      let q = this.swimSaved.get(bone); if (!q) this.swimSaved.set(bone, q = { base: new THREE.Quaternion(), after: new THREE.Quaternion() });
      q.base.copy(bone.quaternion);
    }
    for (const s of [1, -1]) { // s = 1: lado izquierdo (+x)
      const side = s > 0 ? "l" : "r", p = ph; // braza: los dos brazos a la vez
      // brazos: avanzando, braza (adelante, abren y vuelven al pecho); parado, remo suave abiertos a los lados
      const reach = Math.max(0, Math.sin(p)), sweep = Math.cos(p);
      rotBone(mdl, b[`upperarm${side}`], X, (-1.35 - reach * 0.35) * m * e + Math.sin(p * 1.4) * 0.25 * (1 - m) * e);
      rotBone(mdl, b[`upperarm${side}`], Z, s * ((0.25 + sweep * 0.35) * m + (1.15 + Math.sin(p * 1.4 + s) * 0.2) * (1 - m)) * e);
      rotBone(mdl, b[`lowerarm${side}`], X, -(0.25 + (1 - reach) * 0.6 * m + 0.35 * (1 - m)) * e);
      // piernas: patada de rana avanzando; parado, pedaleo alterno
      const kick = Math.sin(p * 2 + (s > 0 ? 0 : Math.PI));
      rotBone(mdl, b[`upperleg${side}`], X, (kick * 0.3 * (1 - m) + (0.25 + Math.sin(p) * 0.25) * m) * e);
      rotBone(mdl, b[`lowerleg${side}`], X, (0.35 + kick * 0.25) * e);
    }
    rotBone(mdl, b.head, X, -tilt * 0.8); // la cabeza mira al frente aunque el cuerpo se incline
    for (const bone of Object.values(b)) { if (!bone) continue; const q = this.swimSaved.get(bone); if (q) q.after.copy(bone.quaternion); }
  }
}
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const WORK_BONES = ["hips", "spine", "chest", "head", "upperarml", "upperarmr", "lowerarml", "lowerarmr", "upperlegl", "upperlegr", "lowerlegl", "lowerlegr", "footl", "footr"];
/** Fase del clip del pico en la que empieza el golpe, para que el impacto caiga en RHYTHM.hit (0,72). */
const CHOP_PH = (0.72 - CHOP_HIT + 1) % 1;
/** Giro de cada herramienta dentro del hueso de la mano (marco handslot: mango en +Y, cabeza hacia +X). */
// (medido con la mano en faena: caña ~40° sobre la horizontal hacia el agua, punta del pico hacia la roca al golpear)
const TOOL_ROT: Record<GatherKind, [number, number, number]> = { fish: [0, 0, -0.62], herb: [0, 0, 0], ore: [0, 0.93, 0], skin: [0, 0, 0] };
/** Punta de cada herramienta en su marco (de ahí salen chispas y hojas). */
const TOOL_TIP: Record<GatherKind, [number, number, number]> = { fish: [0, 0, 0], herb: [0.5, 0.35, 0], ore: [0.42, 0.75, 0], skin: [0, 0.4, 0] };
/** Cesta de pesca: a la izquierda de la cadera y algo por detrás (unidades del modelo). */
const HIP_BASKET = new THREE.Vector3(0.4, 0.04, -0.12);
const wv = new THREE.Vector3(), wv2 = new THREE.Vector3();
/** Pie más bajo (posición en el mundo) en `out`. */
function footLow(b: Record<string, THREE.Object3D | undefined>, out: THREE.Vector3) {
  const l = b.footl?.getWorldPosition(out).y ?? 0, r = b.footr?.getWorldPosition(wv2).y ?? 0;
  if (r < l) out.copy(wv2);
  return out;
}
/** Curva por claves [t, valor] (t de 0 a 1, ordenadas) con tramos suavizados. */
function kf(x: number, keys: number[][]) {
  if (x <= keys[0]![0]!) return keys[0]![1]!;
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i]! as [number, number];
    if (x <= t1) { const [t0, v0] = keys[i - 1]! as [number, number], u = (x - t0) / Math.max(1e-6, t1 - t0), s = u * u * (3 - 2 * u); return v0 + (v1 - v0) * s; }
  }
  return keys[keys.length - 1]![1]!;
}
const bell = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
/** Inclinación al nadar (rad), altura del cuello (m, unidades del modelo) y cuánto se hunde. */
const SWIM_TILT = 0.6, SWIM_NECK = 0.98, SWIM_SINK = 0.78; // en metros del mundo (el modelo va a escala 0,85)
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
/** Gira un hueso `ang` rad sobre un eje del espacio del modelo (X lateral, Z hacia delante) sin conocer sus ejes locales. */
function rotBone(model: THREE.Object3D, bone: THREE.Object3D | undefined, axis: THREE.Vector3, ang: number) {
  if (!bone || !bone.parent) return;
  qa.identity(); // cuaternión acumulado de los padres hasta el modelo
  const chain: THREE.Object3D[] = []; for (let o: THREE.Object3D | null = bone.parent; o && o !== model; o = o.parent) chain.push(o);
  for (let i = chain.length - 1; i >= 0; i--) qa.multiply(chain[i]!.quaternion);
  qb.setFromAxisAngle(axis, ang);
  bone.quaternion.premultiply(qa.clone().invert().multiply(qb).multiply(qa)).normalize();
}

/** Aspecto del jugador: la clase y el aspecto elegidos dan el modelo; el arma equipada se ve en la mano. */
export function playerLook(sel?: LookSel, weapon?: string): Look {
  const cls = (sel && classOf(sel[0])) ?? CLASSES[0]!, style = cls.styles[sel?.[1] ?? 0] ?? cls.styles[0]!;
  const show = [...style.show];
  if (cls.id === "ranger") show.push(...(style.unarmed ?? cls.unarmed));
  else if (weapon === "rusty_sword") show.push("1H_Sword");
  else if (weapon === "wooden_club") show.push("1H_Axe");
  else show.push(...(style.unarmed ?? cls.unarmed));
  if (weapon && cls.id === "knight") show.push(style.shield ?? "Round_Shield");
  const tone = TONES[sel?.[2] ?? 0]?.color;
  const tint = style.tint ?? (tone === undefined || tone === 0xffffff ? undefined : tone);
  const focus = style.element === "fire" || style.element === "frost" || style.element === "lightning" || style.element === "water" ? style.element : undefined;
  return { kind: style.kind, show, tint: style.palette ? undefined : tint, glow: style.glow, aura: style.aura, palette: style.palette, focus };
}
