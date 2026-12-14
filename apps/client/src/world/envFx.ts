// El entorno responde a las habilidades (reglas en shared/env.ts):
//  · suelo: quemaduras con brasas, escarcha con carámbanos que se derriten, cráteres con piedras en el borde, chamuscado
//    de rayo, charcos, runas de luz y flechas clavadas; se borran poco a poco.
//  · hierba: se quema, se hiela o se aplasta en la zona (grass.setSpots).
//  · árboles: los derribados o quemados (los decide el servidor: evento `fell` y snapshot `felled`) caen hacia fuera
//    del golpe, levantan polvo y hojas, se quedan tumbados, se hunden y dejan el tocón hasta que vuelven a crecer.
//  · muros y estructuras cercanas (COLLIDERS altos): saltan cascotes que rebotan, polvo y una grieta (o tizne o
//    escarcha) en la cara golpeada.
// Todo con mallas instanciadas y reservas fijas; sin luces reales. Solo presentación: no toca el juego.
import * as THREE from "three";
import { COLLIDERS, DEEP_REGION_X, TREES, TREE_COLLIDERS, envOfArea, envOfStrike, epicOf, inWater, setTreeDown, treesIn, type EnvImpact, type EnvMark, type SkillDef } from "@mmorpg/shared";
import type { TreeHandles } from "./lobby";
import type { Grass } from "./grass";
import { HOLE_STENCIL, holeable } from "./stencil";
import { frostColor } from "./snowCover";

interface Particles { particle(glow: boolean, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, size: number, life: number, o?: { grow?: number; grav?: number; drag?: number; alpha?: number }): void }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
// ---- texturas de las marcas (canvas, una vez) ----
function canvasTex(draw: (g: CanvasRenderingContext2D, S: number) => void, S = 256) {
  const cv = document.createElement("canvas"); cv.width = cv.height = S;
  const g = cv.getContext("2d")!; draw(g, S);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** Borde irregular: círculo de radio que varía con el ángulo. */
function blob(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, wob: number, n = 40) {
  g.beginPath();
  const ph = Math.random() * 9;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, k = 1 + wob * (Math.sin(a * 3 + ph) * 0.5 + Math.sin(a * 7 + ph * 2) * 0.3 + (Math.random() - 0.5) * 0.4); g.lineTo(cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k); }
  g.closePath();
}
function cracks(g: CanvasRenderingContext2D, S: number, n: number, color: string, width: number, reach = 0.48) {
  g.strokeStyle = color; g.lineCap = "round";
  for (let i = 0; i < n; i++) {
    let x = S / 2, y = S / 2, a = Math.random() * Math.PI * 2, w = width;
    g.beginPath(); g.moveTo(x, y);
    const L = S * reach * rnd(0.55, 1), steps = 9;
    for (let k = 0; k < steps; k++) { a += rnd(-0.5, 0.5); x += Math.cos(a) * L / steps; y += Math.sin(a) * L / steps; g.lineTo(x, y); }
    g.lineWidth = w; g.stroke();
    if (Math.random() < 0.6) { g.beginPath(); g.moveTo(x, y); const b = a + rnd(-1.2, 1.2); g.lineTo(x + Math.cos(b) * S * 0.08, y + Math.sin(b) * S * 0.08); g.lineWidth = w * 0.6; g.stroke(); }
  }
}
function radial(g: CanvasRenderingContext2D, S: number, stops: [number, string][]) {
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); for (const [k, c] of stops) gr.addColorStop(k, c);
  return gr;
}
const TEX: Record<EnvMark | "wallCrack" | "wallSoot" | "wallFrost", () => THREE.Texture> = {
  scorch: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(12,9,7,.95)"], [0.45, "rgba(22,16,11,.85)"], [0.8, "rgba(45,32,20,.35)"], [1, "rgba(45,32,20,0)"]]);
    blob(g, S / 2, S / 2, S * 0.44, 0.22); g.fill();
    cracks(g, S, 9, "rgba(5,4,3,.7)", 3, 0.5);
    for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(${90 + Math.random() * 60},${85 + Math.random() * 50},${80 + Math.random() * 40},${Math.random() * 0.35})`; const a = Math.random() * 6.28, d = Math.random() * S * 0.4; g.fillRect(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 2 + Math.random() * 3, 2 + Math.random() * 3); } // ceniza
  }),
  frost: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(235,246,255,.92)"], [0.55, "rgba(200,228,250,.75)"], [0.85, "rgba(170,210,240,.3)"], [1, "rgba(170,210,240,0)"]]);
    blob(g, S / 2, S / 2, S * 0.45, 0.18); g.fill();
    cracks(g, S, 14, "rgba(255,255,255,.85)", 2, 0.5); cracks(g, S, 8, "rgba(120,170,210,.6)", 1.5, 0.45);
  }),
  crater: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(28,20,13,.97)"], [0.35, "rgba(52,38,25,.92)"], [0.62, "rgba(92,70,46,.85)"], [0.78, "rgba(120,96,64,.6)"], [1, "rgba(120,96,64,0)"]]);
    blob(g, S / 2, S / 2, S * 0.46, 0.12); g.fill();
    cracks(g, S, 12, "rgba(20,14,9,.85)", 3.5, 0.5);
    g.fillStyle = radial(g, S, [[0, "rgba(0,0,0,.55)"], [0.3, "rgba(0,0,0,.15)"], [0.5, "rgba(0,0,0,0)"]]); g.fillRect(0, 0, S, S); // hondo en el centro
  }),
  shock: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(15,13,18,.9)"], [0.25, "rgba(30,26,32,.5)"], [0.4, "rgba(30,26,32,0)"]]); g.fillRect(0, 0, S, S);
    cracks(g, S, 16, "rgba(18,15,20,.85)", 2.5, 0.5); cracks(g, S, 10, "rgba(60,55,70,.5)", 1.2, 0.5); // figura de Lichtenberg
  }),
  wet: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(30,40,45,.6)"], [0.7, "rgba(30,40,45,.45)"], [1, "rgba(30,40,45,0)"]]);
    blob(g, S / 2, S / 2, S * 0.45, 0.3); g.fill();
    for (let i = 0; i < 7; i++) { g.fillStyle = "rgba(200,225,240,.18)"; blob(g, S / 2 + rnd(-60, 60), S / 2 + rnd(-60, 60), rnd(8, 26), 0.3, 16); g.fill(); } // brillos del agua
  }),
  holy: () => canvasTex((g, S) => {
    g.strokeStyle = "rgba(255,225,140,.9)"; g.lineWidth = 4;
    for (const r of [0.44, 0.36]) { g.beginPath(); g.arc(S / 2, S / 2, S * r, 0, Math.PI * 2); g.stroke(); }
    g.font = `${Math.round(S * 0.06)}px serif`; g.fillStyle = "rgba(255,235,170,.95)"; g.textAlign = "center"; g.textBaseline = "middle";
    const runes = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; g.save(); g.translate(S / 2 + Math.cos(a) * S * 0.4, S / 2 + Math.sin(a) * S * 0.4); g.rotate(a + Math.PI / 2); g.fillText(runes[i % runes.length]!, 0, 0); g.restore(); }
    g.fillStyle = radial(g, S, [[0, "rgba(255,240,190,.5)"], [0.3, "rgba(255,240,190,.12)"], [0.34, "rgba(255,240,190,0)"]]); g.fillRect(0, 0, S, S);
  }),
  arrows: () => canvasTex((g, S) => { g.fillStyle = radial(g, S, [[0, "rgba(70,55,35,.35)"], [1, "rgba(70,55,35,0)"]]); g.fillRect(0, 0, S, S); }), // tierra removida
  wallCrack: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(40,35,30,.55)"], [0.3, "rgba(60,52,45,.25)"], [0.5, "rgba(60,52,45,0)"]]); g.fillRect(0, 0, S, S);
    cracks(g, S, 9, "rgba(25,20,16,.9)", 3, 0.48); cracks(g, S, 7, "rgba(25,20,16,.6)", 1.4, 0.42);
  }),
  wallSoot: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(10,8,6,.85)"], [0.5, "rgba(20,16,12,.5)"], [1, "rgba(20,16,12,0)"]]); blob(g, S / 2, S * 0.6, S * 0.42, 0.3); g.fill(); // el tizne sube
    cracks(g, S, 5, "rgba(5,4,3,.8)", 2.2, 0.4);
  }),
  wallFrost: () => canvasTex((g, S) => {
    g.fillStyle = radial(g, S, [[0, "rgba(230,245,255,.85)"], [0.6, "rgba(200,228,250,.45)"], [1, "rgba(200,228,250,0)"]]); blob(g, S / 2, S / 2, S * 0.44, 0.25); g.fill();
    cracks(g, S, 12, "rgba(255,255,255,.9)", 1.8, 0.48);
  }),
};
const texCache = new Map<string, THREE.Texture>();
const texOf = (k: keyof typeof TEX) => { let t = texCache.get(k); if (!t) { t = TEX[k](); texCache.set(k, t); } return t; };

/** Vida de cada marca en el suelo (s) y si brilla (aditiva). */
const MARK: Record<EnvMark, { life: number; add?: boolean; grass?: number }> = {
  scorch: { life: 300, grass: 1 }, frost: { life: 150, grass: 2 }, crater: { life: 300, grass: 3 }, shock: { life: 240, grass: 1 },
  wet: { life: 90, grass: 4 }, holy: { life: 20, add: true }, arrows: { life: 90, grass: 3 },
};

export interface EnvFx {
  /** Habilidad de área lanzada en (x, z) (centro del lanzador). */
  area(sk: SkillDef, x: number, z: number): void;
  /** Habilidad dirigida que impacta en (x, z) dentro de `delay` s. */
  strike(sk: SkillDef, x: number, z: number, delay?: number): void;
  /** Árboles que caen (evento `fell` del servidor). */
  fell(trees: number[], x: number, z: number, how: 1 | 2): void;
  /** Derribados según el servidor (pares [árbol, cómo] del snapshot; undefined = ninguno). */
  setFelled(list: number[] | undefined): void;
  update(dt: number, cam: THREE.Vector3): void;
  /** Agujero de `r` m y `d` de hondo en (x, z), con su polvareda (las escenas épicas los abren en su impacto). */
  hole(x: number, z: number, r: number, d: number): void;
  /** Hondura del suelo en (x, z) por los agujeros (0 o negativa): para bajar a quien los pisa. */
  groundAt(x: number, z: number): number;
}

export function createEnvFx(scene: THREE.Scene, trees: TreeHandles, grass: Grass, fx: Particles): EnvFx {
  const root = new THREE.Group(); root.name = "envFx"; scene.add(root);
  const later: { t: number; fn: () => void }[] = [];
  const after = (s: number, fn: () => void) => { if (s <= 0) fn(); else later.push({ t: s, fn }); };

  // ---- marcas en el suelo: reserva de planos ----
  interface Decal { m: THREE.Mesh; life: number; max: number; k: number; spot?: { x: number; z: number; r: number; k: number; w: number } }
  const decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const decals: Decal[] = [];
  const MAX_DECALS = 48;
  const ground = (mark: EnvMark, x: number, z: number, r: number, y = 0.045) => {
    if (inWater(x, z) && mark !== "frost") return; // sobre el agua solo cuaja el hielo
    if (decals.length >= MAX_DECALS) { const old = decals.shift()!; root.remove(old.m); (old.m.material as THREE.Material).dispose(); }
    const def = MARK[mark];
    const mat = def.add
      ? new THREE.MeshBasicMaterial({ map: texOf(mark), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
      : new THREE.MeshLambertMaterial({ map: texOf(mark), transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    holeable(mat); // la calca no tapa los agujeros: queda como borde
    const m = new THREE.Mesh(decalGeo, mat);
    m.position.set(x, y + decals.length * 0.0006, z); m.rotation.y = Math.random() * Math.PI * 2; m.scale.setScalar(r * 2); m.renderOrder = 2; m.receiveShadow = true;
    root.add(m);
    decals.push({ m, life: 0, max: def.life * rnd(0.9, 1.1), k: 0, spot: def.grass ? { x, z, r: r * 1.05, k: def.grass, w: 0 } : undefined });
  };

  // ---- piezas instanciadas: piedras del cráter, carámbanos, flechas clavadas y cascotes que vuelan ----
  interface Piece { slot: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number; s: number; sy: number; life: number; max: number; fly: boolean; grow: number; spin: number }
  function pieces(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow = true) {
    const im = new THREE.InstancedMesh(geo, mat, cap); im.count = 0; im.castShadow = shadow; im.frustumCulled = false; root.add(im);
    const list: Piece[] = [], free: number[] = []; for (let i = cap - 1; i >= 0; i--) free.push(i);
    const dummy = new THREE.Object3D(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
    let used = 0;
    return {
      add(p: Omit<Piece, "slot" | "life">) {
        let slot = free.pop();
        if (slot === undefined) { const o = list.shift()!; slot = o.slot; } // sin hueco: se recicla la más vieja
        list.push({ ...p, slot, life: 0 }); used = Math.max(used, slot + 1); im.count = used;
      },
      update(dt: number) {
        if (!list.length) return;
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i]!; p.life += dt;
          if (p.life >= p.max) { im.setMatrixAt(p.slot, ZERO); free.push(p.slot); list.splice(i, 1); continue; }
          if (p.fly) { // cascote: gravedad, rebote amortiguado y se para
            p.vy -= 18 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.spin * dt; p.rz += p.spin * 0.7 * dt;
            if (p.y < p.s * 0.4) { p.y = p.s * 0.4; if (Math.abs(p.vy) > 1.5) { p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; p.spin *= 0.5; } else { p.vy = p.vx = p.vz = 0; p.spin = 0; p.fly = false; } }
          }
          const k = p.life / p.max, g = p.grow > 0 ? Math.min(1, p.life / p.grow) : 1;
          const end = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1; // al final se hunde o se derrite
          dummy.position.set(p.x, p.y - (1 - end) * p.s * 0.6, p.z); dummy.rotation.set(p.rx, p.ry, p.rz);
          dummy.scale.set(p.s * g * (0.6 + 0.4 * end), p.sy * g * end, p.s * g * (0.6 + 0.4 * end)); dummy.updateMatrix();
          im.setMatrixAt(p.slot, dummy.matrix);
        }
        im.instanceMatrix.needsUpdate = true;
      },
    };
  }
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8a7f72, roughness: 1, flatShading: true });
  const rocks = pieces(new THREE.DodecahedronGeometry(1, 0), stoneMat, 500);
  const debrisMat = new THREE.MeshStandardMaterial({ color: 0xa69b8c, roughness: 1, flatShading: true });
  const debris = pieces(new THREE.BoxGeometry(1, 1, 1), debrisMat, 400);
  const iceMat = new THREE.MeshStandardMaterial({ color: 0xcfeaff, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85, emissive: 0x3c6f96, emissiveIntensity: 0.35, flatShading: true });
  const ice = pieces(new THREE.ConeGeometry(0.5, 1, 5).translate(0, 0.5, 0), iceMat, 360);
  const arrowGeo = (() => {
    const shaft = new THREE.CylinderGeometry(0.02, 0.02, 0.85, 4).translate(0, 0.42, 0);
    const f1 = new THREE.BoxGeometry(0.11, 0.16, 0.008).translate(0, 0.76, 0), f2 = f1.clone().rotateY(Math.PI / 2);
    const merged = new THREE.BufferGeometry(); const parts = [shaft, f1, f2].map(g => g.toNonIndexed());
    const pos = parts.flatMap(g => [...(g.getAttribute("position").array as Float32Array)]), nor = parts.flatMap(g => [...(g.getAttribute("normal").array as Float32Array)]);
    const col: number[] = []; parts.forEach((g, i) => { const c = i === 0 ? [0.42, 0.27, 0.13] : [0.92, 0.9, 0.84]; for (let v = 0; v < g.getAttribute("position").count; v++) col.push(...c); });
    merged.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); merged.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); merged.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    return merged;
  })();
  const arrows = pieces(arrowGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 260, false);

  // ---- zonas de la hierba sin marca propia (las épicas pintan la suya): las 16 más cercanas a la cámara van a grass ----
  const spots: (NonNullable<Decal["spot"]> & { life: number; max: number })[] = [];

  // ---- agujeros de verdad: disco de plantilla que recorta el suelo + cuenco de tierra debajo ----
  interface Hole { x: number; z: number; r: number; d: number; life: number; max: number; mask: THREE.Mesh; bowl: THREE.Mesh; e: number }
  const HOLE_SEG = 40, MAX_HOLES = 20, HOLE_LIFE = 300;
  const holes: Hole[] = [];
  const holeMaskGeo = new THREE.CircleGeometry(0.985, HOLE_SEG).rotateX(-Math.PI / 2); // un poco menor que el cuenco: sin rendijas
  const holeMaskMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: HOLE_STENCIL, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  const bowlGeo = (() => {
    // perfil del cráter (radio, altura) de 0 a 1: fondo redondeado, paredes que se abren hacia el borde
    const prof = [[0, -1], [0.22, -0.98], [0.42, -0.9], [0.6, -0.76], [0.75, -0.56], [0.87, -0.33], [0.95, -0.13], [1, 0]];
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), HOLE_SEG);
    const pos = g.attributes.position!, col = new Float32Array(pos.count * 3), c = new THREE.Color(), top = new THREE.Color(0x6e5537), deep = new THREE.Color(0x2a1d12), rock = new THREE.Color(0x77706a);
    for (let i = 0; i < pos.count; i++) {
      const k = -pos.getY(i), n = Math.sin(pos.getX(i) * 9.1 + pos.getZ(i) * 7.3) * 0.5 + 0.5;
      c.copy(top).lerp(deep, Math.pow(k, 0.8)).lerp(rock, n > 0.82 ? 0.45 : 0); // tierra que oscurece al fondo con piedras sueltas
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return g;
  })();
  const bowlMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide });
  /** ¿Cabe un agujero aquí? Fuera del agua y no bajo tierra (allí el suelo es otro). */
  const holeFits = (x: number, z: number, r: number) => x > DEEP_REGION_X + 200 && ![[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => inWater(x + dx!, z + dz!));
  function hole(x: number, z: number, r: number, d: number) {
    if (!holeFits(x, z, r)) return;
    if (holes.length >= MAX_HOLES) { const old = holes.shift()!; root.remove(old.mask, old.bowl); }
    const mask = new THREE.Mesh(holeMaskGeo, holeMaskMat), bowl = new THREE.Mesh(bowlGeo, bowlMat);
    mask.renderOrder = -50; // antes que el suelo, para que este ya encuentre la marca
    mask.position.set(x, 0.002, z); bowl.position.set(x, 0, z);
    mask.rotation.y = bowl.rotation.y = Math.random() * 6.28;
    bowl.receiveShadow = true; mask.frustumCulled = bowl.frustumCulled = true;
    const h: Hole = { x, z, r, d, life: 0, max: HOLE_LIFE, mask, bowl, e: 0 };
    root.add(mask, bowl); holes.push(h); setHole(h, 0.01);
    spots.push({ x, z, r: r * 1.02, k: 5, w: 1, life: 0, max: HOLE_LIFE }); // la hierba de dentro desaparece
  }
  function setHole(h: Hole, e: number) {
    h.e = e;
    h.mask.scale.setScalar(h.r * Math.max(0.01, e)); h.bowl.scale.set(h.r * Math.max(0.01, e), h.d * Math.max(0.01, e), h.r * Math.max(0.01, e));
  }
  /** Agujeros de una habilidad: n = 1 en el centro, si no repartidos (misma semilla en todos los clientes). */
  function holesAt(x: number, z: number, area: number, spec: { n: number; r: number; d: number }) {
    if (spec.n === 1) { hole(x, z, spec.r, spec.d); return; }
    let seed = Math.abs(Math.floor(x * 73.1 + z * 31.7)) % 2147483647 || 1;
    const sr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < spec.n; i++) {
      const a = sr() * 6.283, dd = area * (0.25 + 0.6 * Math.sqrt(sr())), r = spec.r * (0.75 + sr() * 0.5), hx = x + Math.cos(a) * dd, hz = z + Math.sin(a) * dd;
      after(i * 0.18, () => {
        hole(hx, hz, r, spec.d * (0.8 + sr() * 0.4));
        for (let k = 0; k < 10; k++) { const b = rnd(0, 6.28), sp = rnd(2, 6); rocks.add({ x: hx, y: 0.2, z: hz, vx: Math.cos(b) * sp, vy: rnd(4, 9), vz: Math.sin(b) * sp, rx: 0, ry: 0, rz: 0, s: rnd(0.07, 0.16), sy: rnd(0.05, 0.12), max: 40, fly: true, grow: 0, spin: rnd(-8, 8) }); }
        for (let k = 0; k < 12; k++) { const b = rnd(0, 6.28), sp = rnd(0.8, 2.5); fx.particle(false, hx, 0.3, hz, Math.cos(b) * sp, rnd(1, 3), Math.sin(b) * sp, 0x7a6448, rnd(0.5, 1), rnd(1, 1.8), { grow: 2.2, grav: 0.5, drag: 1.4, alpha: 0.55 }); }
      });
    }
  }

  // ---- marcas completas de cada tipo ----
  function markAt(mark: EnvMark, x: number, z: number, r: number, big: boolean) {
    ground(mark, x, z, r);
    if (mark === "crater") {
      const n = Math.round(8 + r * 4);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rnd(-0.2, 0.2), d = r * rnd(0.78, 1.02), s = rnd(0.12, 0.28) * (0.6 + r * 0.2); rocks.add({ x: x + Math.cos(a) * d, y: s * 0.3, z: z + Math.sin(a) * d, vx: 0, vy: 0, vz: 0, rx: rnd(0, 6), ry: rnd(0, 6), rz: rnd(0, 6), s, sy: s * 0.7, max: MARK.crater.life, fly: false, grow: 0.15, spin: 0 }); }
      for (let i = 0; i < (big ? 26 : 14); i++) { const a = rnd(0, 6.28), sp = rnd(3, 9); rocks.add({ x, y: 0.3, z, vx: Math.cos(a) * sp, vy: rnd(5, 11), vz: Math.sin(a) * sp, rx: 0, ry: 0, rz: 0, s: rnd(0.08, 0.2), sy: rnd(0.06, 0.16), max: MARK.crater.life * 0.6, fly: true, grow: 0, spin: rnd(-8, 8) }); }
      for (let i = 0; i < 26; i++) { const a = rnd(0, 6.28), sp = rnd(1, 4); fx.particle(false, x + Math.cos(a) * r * 0.5, 0.3, z + Math.sin(a) * r * 0.5, Math.cos(a) * sp, rnd(1, 3.5), Math.sin(a) * sp, 0x8a7458, rnd(0.6, 1.2), rnd(1.2, 2.2), { grow: 2.5, grav: 0.6, drag: 1.4, alpha: 0.6 }); }
    } else if (mark === "frost") {
      const n = Math.round(6 + r * (big ? 5 : 3));
      for (let i = 0; i < n; i++) { const a = rnd(0, 6.28), d = Math.sqrt(Math.random()) * r * 0.9, s = rnd(0.12, 0.3) * (big ? 1.6 : 1); ice.add({ x: x + Math.cos(a) * d, y: 0, z: z + Math.sin(a) * d, vx: 0, vy: 0, vz: 0, rx: rnd(-0.45, 0.45), ry: rnd(0, 6), rz: rnd(-0.45, 0.45), s, sy: s * rnd(2.5, 5), max: MARK.frost.life * rnd(0.6, 1), fly: false, grow: rnd(0.1, 0.3), spin: 0 }); }
      for (let i = 0; i < 20; i++) { const a = rnd(0, 6.28), d = rnd(0, r); fx.particle(true, x + Math.cos(a) * d, rnd(0.1, 1), z + Math.sin(a) * d, 0, rnd(0.2, 0.8), 0, 0xdff3ff, rnd(0.08, 0.16), rnd(0.8, 1.8), { grav: 0, alpha: 0.9 }); }
    } else if (mark === "scorch" || mark === "shock") {
      const embers = mark === "scorch" ? Math.round(16 + r * 6) : 10;
      for (let i = 0; i < embers; i++) { const a = rnd(0, 6.28), d = Math.sqrt(Math.random()) * r * 0.85, ex = x + Math.cos(a) * d, ez = z + Math.sin(a) * d;
        for (let j = 0; j < 3; j++) after(rnd(0, 5), () => { fx.particle(true, ex, 0.08, ez, rnd(-0.2, 0.2), rnd(0.4, 1.4), rnd(-0.2, 0.2), Math.random() < 0.5 ? 0xff7a2a : 0xffb34a, rnd(0.06, 0.13), rnd(0.6, 1.4), { grav: -0.6, alpha: 0.9 }); }); } // brasas que suben
      for (let i = 0; i < (big ? 14 : 6); i++) after(rnd(0, 6), () => { const a = rnd(0, 6.28), d = rnd(0, r * 0.7); fx.particle(false, x + Math.cos(a) * d, 0.3, z + Math.sin(a) * d, rnd(-0.2, 0.2), rnd(0.6, 1.2), rnd(-0.2, 0.2), 0x2f2a26, rnd(0.6, 1.1), rnd(2.5, 4), { grow: 3, grav: -0.25, drag: 0.6, alpha: 0.45 }); }); // humo
    } else if (mark === "arrows") {
      const n = Math.round(10 + r * 5);
      for (let i = 0; i < n; i++) after(rnd(0.15, 0.7), () => { const a = rnd(0, 6.28), d = Math.sqrt(Math.random()) * r, ax = x + Math.cos(a) * d, az = z + Math.sin(a) * d;
        arrows.add({ x: ax, y: -0.18, z: az, vx: 0, vy: 0, vz: 0, rx: rnd(-0.45, 0.45), ry: rnd(0, 6), rz: rnd(-0.45, 0.45), s: 1, sy: 1, max: MARK.arrows.life * rnd(0.8, 1), fly: false, grow: 0, spin: 0 });
        for (let j = 0; j < 3; j++) fx.particle(false, ax, 0.1, az, rnd(-1, 1), rnd(0.8, 2), rnd(-1, 1), 0x7a6448, rnd(0.15, 0.3), 0.6, { grav: 6, alpha: 0.7 }); });
    } else if (mark === "wet") {
      for (let i = 0; i < 24; i++) { const a = rnd(0, 6.28), d = rnd(0, r); fx.particle(false, x + Math.cos(a) * d, 0.1, z + Math.sin(a) * d, Math.cos(a) * rnd(1, 3), rnd(1.5, 3.5), Math.sin(a) * rnd(1, 3), 0xbfe0f0, rnd(0.1, 0.2), 0.8, { grav: 9, alpha: 0.8 }); }
    }
  }

  // ---- estructuras: cascotes, polvo y grietas en la cara golpeada ----
  const treeSet = new Set(TREE_COLLIDERS);
  const wallDecals: { m: THREE.Mesh; life: number; max: number }[] = [];
  const wallGeo = new THREE.PlaneGeometry(1, 1);
  function hitStructures(x: number, z: number, r: number, power: number, mark: EnvMark | null) {
    if (power < 0.12) return;
    const reach = r + 0.6, found: { px: number; pz: number; nx: number; nz: number; h: number; d: number }[] = [];
    for (const c of COLLIDERS) {
      if (c.off || treeSet.has(c) || (c.h ?? 8) < 2.4 || c.y0 !== undefined) continue;
      if (Math.abs(c.x - x) > reach + 40 || Math.abs(c.z - z) > reach + 40) continue;
      let px: number, pz: number;
      if ("r" in c) { if (c.r < 0.6) continue; const d = Math.hypot(x - c.x, z - c.z) || 1; px = c.x + ((x - c.x) / d) * c.r; pz = c.z + ((z - c.z) / d) * c.r; }
      else { if (Math.max(c.hw, c.hd) < 0.8) continue; px = Math.max(c.x - c.hw, Math.min(c.x + c.hw, x)); pz = Math.max(c.z - c.hd, Math.min(c.z + c.hd, z)); }
      const d = Math.hypot(px - x, pz - z); if (d > reach || d < 1e-3) continue;
      found.push({ px, pz, nx: (x - px) / d, nz: (z - pz) / d, h: c.h ?? 8, d });
    }
    found.sort((a, b) => a.d - b.d);
    for (const f of found.slice(0, 5)) {
      const k = power * (1 - f.d / reach * 0.6), top = Math.min(f.h - 0.3, 3.2);
      // cascotes que saltan hacia el que golpeó
      for (let i = 0; i < Math.round(5 + k * 16); i++) { const y = rnd(0.4, top), s = rnd(0.07, 0.22) * (0.7 + k); debris.add({ x: f.px + f.nx * 0.2, y, z: f.pz + f.nz * 0.2, vx: f.nx * rnd(1.5, 6) * k + rnd(-1.5, 1.5), vy: rnd(1, 5), vz: f.nz * rnd(1.5, 6) * k + rnd(-1.5, 1.5), rx: rnd(0, 6), ry: rnd(0, 6), rz: rnd(0, 6), s, sy: s * rnd(0.5, 1), max: rnd(18, 30), fly: true, grow: 0, spin: rnd(-10, 10) }); }
      for (let i = 0; i < Math.round(8 + k * 14); i++) fx.particle(false, f.px + f.nx * 0.3, rnd(0.3, top), f.pz + f.nz * 0.3, f.nx * rnd(0.5, 2) + rnd(-0.6, 0.6), rnd(0.2, 1.2), f.nz * rnd(0.5, 2) + rnd(-0.6, 0.6), 0xb3a794, rnd(0.6, 1.3), rnd(1.5, 3), { grow: 2.5, grav: 0.3, drag: 1.2, alpha: 0.55 });
      if (mark === "scorch" || mark === "shock") for (let i = 0; i < 10; i++) fx.particle(true, f.px + f.nx * 0.2, rnd(0.4, top), f.pz + f.nz * 0.2, f.nx * rnd(0.5, 3), rnd(0.5, 2.5), f.nz * rnd(0.5, 3), 0xffa040, rnd(0.07, 0.12), rnd(0.4, 0.9), { grav: 4 }); // chispas
      // grieta, tizne o escarcha en la pared
      const kind = mark === "scorch" || mark === "shock" ? "wallSoot" : mark === "frost" ? "wallFrost" : "wallCrack";
      if (wallDecals.length > 24) { const o = wallDecals.shift()!; root.remove(o.m); (o.m.material as THREE.Material).dispose(); }
      const m = new THREE.Mesh(wallGeo, new THREE.MeshLambertMaterial({ map: texOf(kind), transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide }));
      const size = 1.2 + k * 2.4;
      m.position.set(f.px + f.nx * 0.04, Math.min(top, 0.6 + size * 0.45), f.pz + f.nz * 0.04); m.rotation.set(0, Math.atan2(f.nx, f.nz), rnd(0, 6.28)); m.scale.setScalar(size); m.renderOrder = 2;
      root.add(m); wallDecals.push({ m, life: 0, max: kind === "wallFrost" ? 40 : 150 });
    }
  }

  // ---- árboles: caída, tocón y vuelta a crecer ----
  interface Fallen { i: number; mesh?: THREE.Mesh; mat?: THREE.MeshStandardMaterial; stump: THREE.Mesh; t: number; ax: THREE.Vector3; how: 1 | 2; landed: boolean; regrow: number; base: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 } }
  const fallen = new Map<number, Fallen>(), regrowing = new Map<number, { t: number; base: Fallen["base"] }>();
  const stumpGeo = new THREE.CylinderGeometry(0.26, 0.34, 0.45, 7).translate(0, 0.22, 0);
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0x6a4a2c, roughness: 1, flatShading: true }), stumpBurnt = new THREE.MeshStandardMaterial({ color: 0x1f1a16, roughness: 1, flatShading: true });
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3();
  const FALL = 1.5, LIE = 28, SINK = 4;
  const setInst = (i: number, m: THREE.Matrix4) => { const h = trees.inst[i]; if (!h) return; h.im.setMatrixAt(h.i, m); h.im.instanceMatrix.needsUpdate = true; };
  function down(i: number, how: 1 | 2, from?: { x: number; z: number }) {
    const h = trees.inst[i], t = TREES[i]; if (!h || !t) return;
    setTreeDown(i, true);
    regrowing.delete(i);
    let f = fallen.get(i);
    if (f && (f.mesh || !from)) return; // ya cayendo o ya tumbado
    const base = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() }; h.m.decompose(base.p, base.q, base.s);
    if (!f) { const stump = new THREE.Mesh(stumpGeo, how === 2 ? stumpBurnt : stumpMat); stump.position.set(t.x, 0, t.z); stump.scale.setScalar(t.s); stump.castShadow = true; root.add(stump); f = { i, stump, t: 0, ax: new THREE.Vector3(), how, landed: false, regrow: 0, base }; fallen.set(i, f); }
    setInst(i, ZERO);
    if (!from) return; // sincronía (al entrar): solo el tocón
    // el tronco que cae: gira sobre la base, hacia fuera del golpe
    const dx = t.x - from.x, dz = t.z - from.z, d = Math.hypot(dx, dz) || 1;
    f.ax.set(dz / d, 0, -dx / d); // eje horizontal perpendicular a la dirección de caída
    const mat = (trees.leaf as THREE.MeshStandardMaterial).clone(); mat.color.setHex(h.color); mat.transparent = true;
    const mesh = new THREE.Mesh(trees.geo[h.kind], mat); mesh.position.copy(base.p); mesh.quaternion.copy(base.q); mesh.scale.copy(base.s); mesh.castShadow = true;
    root.add(mesh); f.mesh = mesh; f.mat = mat; f.t = how === 2 ? -1.6 : -rnd(0, 0.25); f.how = how; f.landed = false; // quemado: primero arde de pie
  }
  function stepTree(f: Fallen, dt: number) {
    const m = f.mesh, t = TREES[f.i]!; if (!m || !f.mat) return;
    f.t += dt;
    if (f.how === 2) { // arde: llamas en la copa y se va oscureciendo
      const burn = Math.min(1, (f.t + 1.6) / 2.4);
      f.mat.color.setHex(trees.inst[f.i]!.color).lerp(new THREE.Color(0x231c17), burn);
      if (f.t < 3 && Math.random() < dt * 40) { const a = rnd(0, 6.28), rr = rnd(0, 1.1 * t.s); const tip = new THREE.Vector3(Math.cos(a) * rr, rnd(1.8, 4) * t.s, Math.sin(a) * rr).applyQuaternion(m.quaternion).add(m.position);
        fx.particle(true, tip.x, tip.y, tip.z, rnd(-0.3, 0.3), rnd(1.5, 3), rnd(-0.3, 0.3), Math.random() < 0.5 ? 0xff6a1a : 0xffb040, rnd(0.25, 0.5), rnd(0.4, 0.8), { grav: -1, grow: 0.5 });
        if (Math.random() < 0.3) fx.particle(false, tip.x, tip.y + 0.5, tip.z, rnd(-0.2, 0.2), rnd(1, 2), rnd(-0.2, 0.2), 0x2a2622, rnd(0.6, 1), rnd(2, 3.5), { grow: 2.5, grav: -0.3, drag: 0.5, alpha: 0.5 }); }
    }
    if (f.t < 0) return;
    if (!f.landed) {
      const k = Math.min(1, f.t / FALL), ang = (Math.PI / 2 - 0.08) * k * k; // acelera al caer
      tmpQ.setFromAxisAngle(f.ax, ang); m.quaternion.copy(tmpQ).multiply(f.base.q);
      if (k >= 1) { // golpe contra el suelo: polvo y hojas (o ceniza)
        f.landed = true;
        const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion);
        for (let j = 0; j < 18; j++) { const along = rnd(0.5, 4) * t.s, p = dir.clone().multiplyScalar(along).add(m.position);
          fx.particle(false, p.x, 0.25, p.z, rnd(-1.5, 1.5), rnd(0.5, 2), rnd(-1.5, 1.5), f.how === 2 ? 0x3a3430 : 0x8a7458, rnd(0.6, 1.2), rnd(1.2, 2.4), { grow: 2, grav: 0.4, drag: 1.2, alpha: 0.55 });
          fx.particle(false, p.x, rnd(0.5, 1.5), p.z, rnd(-2, 2), rnd(1, 3), rnd(-2, 2), f.how === 2 ? 0x1a1512 : (Math.random() < 0.5 ? 0x4f9442 : 0x6aa64e), rnd(0.12, 0.22), rnd(1.5, 2.5), { grav: 3, drag: 2, alpha: 0.9 }); }
      }
    } else {
      const bounce = Math.max(0, 0.06 * Math.sin((f.t - FALL) * 14) * Math.exp(-(f.t - FALL) * 6)); // rebote al caer
      tmpQ.setFromAxisAngle(f.ax, Math.PI / 2 - 0.08 - bounce); m.quaternion.copy(tmpQ).multiply(f.base.q);
      const sink = f.t - FALL - LIE;
      if (sink > 0) { m.position.y = f.base.p.y - (sink / SINK) * 0.9; f.mat.opacity = 1 - sink / SINK; }
      if (sink >= SINK) { root.remove(m); f.mat.dispose(); f.mesh = undefined; f.mat = undefined; }
    }
  }
  // ---- árboles chamuscados: los que quedan de pie alrededor de un fuego se ennegrecen, humean y luego se recuperan ----
  // (y congelados: la Era de hielo los cubre de escarcha azul que brilla y luego se deshiela)
  const charred = new Map<number, { amt: number; t: number; ice: boolean }>(), CHAR = new THREE.Color(0x2b221c), cTmp = new THREE.Color(), cBase = new THREE.Color();
  const CHAR_HOLD = 300, ICE_HOLD = 150, CHAR_HEAL = 40;
  function paintTree(i: number, k: number, ice = false) {
    const h = trees.inst[i]; if (!h) return;
    if (ice && k > 0.02) h.im.setColorAt(h.i, frostColor(cTmp, cBase.setHex(h.color), k)); // la escarcha la pinta el sombreador de snowable
    else h.im.setColorAt(h.i, cTmp.setHex(h.color).lerp(CHAR, ice ? 0 : k));
    if (h.im.instanceColor) h.im.instanceColor.needsUpdate = true;
  }
  function charTrees(x: number, z: number, r: number, ice = false) {
    for (const i of treesIn(x, z, r)) {
      if (fallen.has(i)) continue;
      const t = TREES[i]!, d = Math.hypot(t.x - x, t.z - z), amt = ice ? 0.6 + 0.3 * (1 - d / r) : 0.45 + 0.5 * (1 - d / r), c = charred.get(i);
      if (c) { c.amt = Math.max(c.amt, amt); c.t = 0; c.ice = ice; } else charred.set(i, { amt, t: 0, ice });
    }
  }
  function stepCharred(dt: number) {
    for (const [i, c] of charred) {
      c.t += dt;
      const hold = c.ice ? ICE_HOLD : CHAR_HOLD, heal = c.t > hold ? Math.min(1, (c.t - hold) / CHAR_HEAL) : 0, grow = Math.min(1, c.t / 1.5);
      paintTree(i, c.amt * grow * (1 - heal), c.ice);
      const t = TREES[i]!;
      if (c.ice) { // destellos de escarcha y, al deshelar, gotas
        if (Math.random() < dt * (heal > 0 ? 6 : 1.5)) fx.particle(heal <= 0, t.x + rnd(-1.2, 1.2) * t.s, rnd(1, 3.4) * t.s, t.z + rnd(-1.2, 1.2) * t.s, 0, heal > 0 ? -2 : 0.2, 0, heal > 0 ? 0x9fd0f0 : 0xeaf8ff, rnd(0.08, 0.16), rnd(0.5, 1), { grav: heal > 0 ? 6 : 0 });
      } else if (c.t < 6 && Math.random() < dt * 14 * c.amt) fx.particle(true, t.x + rnd(-1, 1) * t.s, rnd(1.6, 3.2) * t.s, t.z + rnd(-1, 1) * t.s, rnd(-0.3, 0.3), rnd(1, 2.5), rnd(-0.3, 0.3), Math.random() < 0.5 ? 0xff8a2a : 0xffc04a, rnd(0.2, 0.45), rnd(0.4, 0.8), { grav: -1, drag: 1 }); // llamas en la copa
      else if (c.t < 25 && Math.random() < dt * 2.5 * c.amt) fx.particle(false, t.x + rnd(-0.6, 0.6) * t.s, rnd(2, 3.5) * t.s, t.z + rnd(-0.6, 0.6) * t.s, rnd(-0.3, 0.3), rnd(0.6, 1.4), rnd(-0.3, 0.3), 0x3a3430, rnd(0.6, 1.1), rnd(2, 3.5), { grow: 2.2, grav: -0.1, drag: 0.6, alpha: 0.4 }); // humo
      if (heal >= 1) { paintTree(i, 0, c.ice); charred.delete(i); }
    }
  }
  /** Llamas y humo a lo largo del frente de fuego que recorre la hierba quemada (los primeros segundos). */
  function burnFront(x: number, z: number, r: number, age: number, dt: number, cam: THREE.Vector3) {
    if (age > 3.4 || (x - cam.x) ** 2 + (z - cam.z) ** 2 > 90 * 90) return;
    const front = r * Math.min(1, 0.12 + age / 2.8), n = Math.min(40, Math.round(dt * front * 9 + Math.random()));
    for (let k = 0; k < n; k++) {
      const a = rnd(0, 6.283), px = x + Math.cos(a) * front, pz = z + Math.sin(a) * front;
      fx.particle(true, px, rnd(0.05, 0.3), pz, rnd(-0.4, 0.4), rnd(1.2, 3), rnd(-0.4, 0.4), Math.random() < 0.55 ? 0xff7a1a : 0xffc04a, rnd(0.2, 0.42), rnd(0.35, 0.7), { grav: -1.2, drag: 1.2 });
      if (Math.random() < 0.18) fx.particle(false, px, 0.4, pz, rnd(-0.3, 0.3), rnd(0.8, 1.6), rnd(-0.3, 0.3), 0x2f2a26, rnd(0.5, 0.9), rnd(1.5, 2.6), { grow: 2.4, grav: -0.1, drag: 0.8, alpha: 0.35 });
    }
  }

  function regrow(i: number) {
    const f = fallen.get(i); if (!f) return;
    if (f.mesh) { root.remove(f.mesh); f.mat?.dispose(); }
    root.remove(f.stump); fallen.delete(i);
    setTreeDown(i, false);
    regrowing.set(i, { t: 0, base: f.base });
  }

  return {
    area(sk, x, z) {
      const env = envOfArea(sk), epic = !!epicOf(sk), big = (env.r ?? 0) >= 6;
      const delay = epic ? epicOf(sk)?.scarDelay ?? 0.6 : 0.12;
      after(delay, () => {
        if (env.mark && !(epic && env.mark !== "crater" && env.mark !== "arrows")) markAt(env.mark, x, z, env.r, big); // las épicas pintan su propia quemadura, escarcha, rayo o charco
        else if (env.mark && MARK[env.mark].grass) spots.push({ x, z, r: env.r, k: MARK[env.mark].grass!, w: 0, life: 0, max: env.mark === "frost" ? 120 : MARK[env.mark].life }); // la helada de la Era de hielo dura más
        hitStructures(x, z, env.r || (sk.radius ?? 0), env.power, env.mark);
        if (env.mark === "scorch") charTrees(x, z, env.r * 1.3 + 2); // los de pie alrededor se chamuscan
        else if (env.mark === "frost" && epic) charTrees(x, z, env.r * 1.15, true); // la Era de hielo congela el bosque
        if (env.holes) holesAt(x, z, env.r, env.holes);
      });
    },
    strike(sk, x, z, delay = 0.25) {
      const env: EnvImpact | null = envOfStrike(sk); if (!env?.mark) return;
      after(delay, () => markAt(env.mark!, x, z, env.r, false));
    },
    fell(list, x, z, how) { for (const i of list) down(i, how, { x, z }); },
    hole(x, z, r, d) {
      hole(x, z, r, d);
      const n = Math.round(10 + r * 5);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rnd(-0.2, 0.2), dd = r * rnd(0.95, 1.2), s = rnd(0.15, 0.4) * (0.6 + r * 0.12); rocks.add({ x: x + Math.cos(a) * dd, y: s * 0.3, z: z + Math.sin(a) * dd, vx: 0, vy: 0, vz: 0, rx: rnd(0, 6), ry: rnd(0, 6), rz: rnd(0, 6), s, sy: s * 0.7, max: HOLE_LIFE, fly: false, grow: 0.15, spin: 0 }); }
      for (let i = 0; i < 20 + r * 4; i++) { const a = rnd(0, 6.28), sp = rnd(4, 12); rocks.add({ x, y: 0.4, z, vx: Math.cos(a) * sp, vy: rnd(6, 15), vz: Math.sin(a) * sp, rx: 0, ry: 0, rz: 0, s: rnd(0.12, 0.35), sy: rnd(0.08, 0.25), max: 60, fly: true, grow: 0, spin: rnd(-8, 8) }); }
    },
    groundAt(x, z) {
      let y = 0;
      for (const h of holes) {
        const r = h.r * h.e, d2 = (x - h.x) ** 2 + (z - h.z) ** 2; if (d2 >= r * r) continue;
        const u = Math.sqrt(d2) / r; y = Math.min(y, -h.d * h.e * (1 - u * u) * 0.92); // (cerca del perfil del cuenco)
      }
      return y;
    },
    setFelled(list) {
      const now = new Set<number>();
      if (list) for (let k = 0; k < list.length; k += 2) { const i = list[k]!; now.add(i); if (!fallen.has(i)) down(i, list[k + 1] === 2 ? 2 : 1); }
      for (const i of [...fallen.keys()]) if (!now.has(i)) regrow(i);
    },
    update(dt, cam) {
      for (let i = later.length - 1; i >= 0; i--) { const l = later[i]!; if ((l.t -= dt) <= 0) { later.splice(i, 1); l.fn(); } }
      // marcas del suelo: aparecen, aguantan y se borran
      for (let i = decals.length - 1; i >= 0; i--) {
        const d = decals[i]!; d.life += dt; const k = d.life / d.max;
        const op = Math.min(1, d.life / 0.25) * (k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3));
        (d.m.material as THREE.MeshBasicMaterial).opacity = op;
        if (d.spot) d.spot.w = op;
        if (k >= 1) { root.remove(d.m); (d.m.material as THREE.Material).dispose(); decals.splice(i, 1); }
      }
      for (let i = wallDecals.length - 1; i >= 0; i--) {
        const d = wallDecals[i]!; d.life += dt; const k = d.life / d.max;
        (d.m.material as THREE.MeshLambertMaterial).opacity = Math.min(1, d.life / 0.2) * (k < 0.75 ? 1 : Math.max(0, 1 - (k - 0.75) / 0.25));
        if (k >= 1) { root.remove(d.m); (d.m.material as THREE.Material).dispose(); wallDecals.splice(i, 1); }
      }
      // hierba: zonas de las marcas y de las épicas, las más cercanas a la cámara
      for (let i = spots.length - 1; i >= 0; i--) { const s = spots[i]!; s.life += dt; const k = s.life / s.max; s.w = Math.min(1, s.life / 0.4) * (k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3)); if (k >= 1) spots.splice(i, 1); }
      // quemadas: la edad va en la parte decimal del tipo (el sombreador hace avanzar el fuego desde el centro)
      type Sp = { x: number; z: number; r: number; k: number; w: number };
      const aged = (s: Sp, life: number): Sp => {
        if (s.k !== 1) return s;
        if (s.w > 0.3) burnFront(s.x, s.z, s.r, life, dt, cam);
        return { ...s, k: 1 + Math.min(life, 45) / 100 };
      };
      const all = [...decals.flatMap(d => (d.spot ? [aged(d.spot, d.life)] : [])), ...spots.map(s => aged(s, s.life))].filter(s => s.w > 0.01);
      stepCharred(dt);
      all.sort((a, b) => (a.x - cam.x) ** 2 + (a.z - cam.z) ** 2 - ((b.x - cam.x) ** 2 + (b.z - cam.z) ** 2));
      grass.setSpots(all.slice(0, 16));
      rocks.update(dt); debris.update(dt); ice.update(dt); arrows.update(dt);
      // agujeros: se abren de golpe y, al final, la tierra los va rellenando
      for (let i = holes.length - 1; i >= 0; i--) {
        const h = holes[i]!; h.life += dt;
        const open = 1 - Math.pow(1 - Math.min(1, h.life / 0.22), 3), fill = h.life > h.max - 6 ? Math.max(0, (h.max - h.life) / 6) : 1;
        setHole(h, open * fill);
        if (h.life >= h.max) { root.remove(h.mask, h.bowl); holes.splice(i, 1); }
      }
      for (const f of fallen.values()) stepTree(f, dt);
      for (const [i, g] of regrowing) { // brota del suelo
        g.t += dt; const k = Math.min(1, g.t / 3.5), e = 1 - (1 - k) ** 3;
        tmpS.copy(g.base.s).multiplyScalar(Math.max(0.02, e)); tmpM.compose(g.base.p, g.base.q, tmpS); setInst(i, tmpM);
        if (k >= 1) regrowing.delete(i);
      }
    },
  };
}
