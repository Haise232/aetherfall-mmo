import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Pool, type Emit } from "./spellFx";

// Piezas comunes de las definitivas épicas (world/epic.ts): reloj de tareas con curvas de suavizado, materiales,
// textura de ruido, partículas, rayos quebrados, tramos de tronco y raíz, constructor que funde geometrías por
// material (pocos draw calls) y el destello blanco de pantalla. Solo presentación.

export const TAU = Math.PI * 2;
export const rnd = (a: number) => (Math.random() - 0.5) * a;
export const rr = (a: number, b: number) => a + Math.random() * (b - a);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
export const smooth = (a: number, b: number, x: number) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
export const E = {
  linear: (k: number) => k,
  outCubic: (k: number) => 1 - (1 - k) ** 3,
  inCubic: (k: number) => k * k * k,
  inQuad: (k: number) => k * k,
  outQuad: (k: number) => 1 - (1 - k) * (1 - k),
  inOutSine: (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * k),
  outExpo: (k: number) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k)),
  outBack: (k: number) => { const c = 1.70158, x = k - 1; return 1 + (c + 1) * x * x * x + c * x * x; },
};

/** Reloj de tareas: cada una recibe k = 0..1 durante `dur` s tras `delay` s. */
export class Tasks {
  private list: { t: number; dur: number; fn: (k: number, dt: number) => void; end?: () => void; owner?: object; dead?: boolean }[] = [];
  run(dur: number, fn: (k: number, dt: number) => void, delay = 0, end?: () => void, owner?: object) { this.list.push({ t: -delay, dur, fn, end, owner }); }
  after(sec: number, fn: () => void, owner?: object) { this.run(0, () => { /* */ }, sec, fn, owner); }
  /** Cancela las tareas de `owner` (sin llamar a su `end`). */
  cancel(owner: object) { for (const t of this.list) if (t.owner === owner) t.dead = true; } // se quitan en update (seguro desde una tarea)
  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i]!;
      if (t.dead) { this.list.splice(i, 1); continue; }
      t.t += dt;
      if (t.t < 0) continue;
      const k = t.dur > 0 ? Math.min(1, t.t / t.dur) : 1;
      t.fn(k, dt);
      if (k >= 1) { const j = this.list.indexOf(t); if (j >= 0) this.list.splice(j, 1); if (!t.dead) t.end?.(); }
    }
  }
  get size() { return this.list.length; }
}

/** Textura de ruido (fbm) que se repite: llamas, lava, ceniza, agua y corteza. */
let noiseTexCache: THREE.CanvasTexture | null = null;
export function noiseTex(): THREE.CanvasTexture {
  if (noiseTexCache) return noiseTexCache;
  const N = 128, cv = document.createElement("canvas"); cv.width = cv.height = N;
  const g = cv.getContext("2d")!, img = g.createImageData(N, N);
  const h = (x: number, y: number) => { const s = Math.sin(((x % N) * 127.1 + (y % N) * 311.7)) * 43758.5453; return s - Math.floor(s); };
  const vn = (x: number, y: number, f: number) => { // ruido de valor periódico (se repite sin costuras)
    const P = N / f, xi = Math.floor(x / f), yi = Math.floor(y / f), fx = x / f - xi, fy = y / f - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), w = (a: number) => ((a % P) + P) % P;
    const a = h(w(xi), w(yi)), b = h(w(xi + 1), w(yi)), c = h(w(xi), w(yi + 1)), d = h(w(xi + 1), w(yi + 1));
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, amp = 0.5;
    for (const f of [32, 16, 8, 4]) { v += vn(x, y, f) * amp; amp *= 0.5; }
    const c = Math.round(Math.min(1, v * 1.25) * 255), i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = c; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return (noiseTexCache = t);
}
/** Copia de la textura de ruido con su propia repetición y desplazamiento (para animarla sola). */
export function noise(rx = 1, ry = 1): THREE.Texture { const t = noiseTex().clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; }

/** Material que brilla (sin luz): `add` suma luz (fuego, rayos, haces); si no, transparente normal. */
export function glowMat(color: number, opacity = 1, add = true, map?: THREE.Texture): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, side: THREE.DoubleSide, fog: false });
  if (map) m.map = map;
  return m;
}
/** Material sólido con luz propia opcional. */
export function solidMat(color: number, o: { emissive?: number; ei?: number; rough?: number; metal?: number; map?: THREE.Texture; flat?: boolean } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, emissive: o.emissive ?? 0, emissiveIntensity: o.ei ?? 1, roughness: o.rough ?? 0.9, metalness: o.metal ?? 0, flatShading: o.flat ?? true, transparent: true });
  if (o.map) { m.map = o.map; if (o.emissive !== undefined) m.emissiveMap = o.map; }
  return m;
}

/** Partículas de las épicas: una bolsa aditiva (fuego, chispas, luz) y otra normal (humo, nieve, lluvia, espuma). */
export class Parts {
  readonly glow: Pool; readonly soft: Pool;
  constructor(scene: THREE.Scene) { this.glow = new Pool(scene, 2600, true); this.soft = new Pool(scene, 1600, false); }
  g(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: number, size: number, life: number, o?: Emit) { this.glow.emit(x, y, z, vx, vy, vz, c, size, life, o); }
  s(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: number, size: number, life: number, o?: Emit) { this.soft.emit(x, y, z, vx, vy, vz, c, size, life, o); }
  update(dt: number, scale: number) { this.glow.update(dt, scale); this.soft.update(dt, scale); }
}

/** Camino quebrado de `a` a `b` en `n` tramos (la sacudida es mayor en el centro). */
export function boltPts(a: THREE.Vector3, b: THREE.Vector3, n: number, jit: number): THREE.Vector3[] {
  const out = [a.clone()];
  for (let i = 1; i < n; i++) {
    const t = i / n, e = Math.sin(t * Math.PI) * 0.7 + 0.3;
    out.push(a.clone().lerp(b, t).add(new THREE.Vector3(rnd(2) * jit * e, rnd(0.6) * jit * e, rnd(2) * jit * e)));
  }
  out.push(b.clone());
  return out;
}
/** Tubo que sigue una polilínea (rayos y descargas). */
export function polyTube(pts: THREE.Vector3[], radius: number, sides = 4): THREE.TubeGeometry {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i]!, pts[i + 1]!));
  return new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, Math.max(2, (pts.length - 1) * 2), radius, sides, false);
}

const UP = new THREE.Vector3(0, 1, 0), tq = new THREE.Quaternion(), tv = new THREE.Vector3(), tm = new THREE.Matrix4(), ts = new THREE.Vector3(1, 1, 1);
/**
 * Junta muchas piezas en pocas mallas (una por material): troncos, raíces, el trono del rey, la espada...
 * Cada pieza se pone con su transformación y, al final, `build()` devuelve un grupo con una malla por material.
 */
export class Builder {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(geo: THREE.BufferGeometry, mat: THREE.Material, pos: THREE.Vector3 | [number, number, number], rot?: THREE.Euler | [number, number, number], scale?: THREE.Vector3 | [number, number, number]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const p = Array.isArray(pos) ? tv.set(...pos) : tv.copy(pos);
    const q = rot ? tq.setFromEuler(Array.isArray(rot) ? new THREE.Euler(...rot) : rot) : tq.identity();
    const s = scale ? (Array.isArray(scale) ? new THREE.Vector3(...scale) : scale) : ts;
    g.applyMatrix4(tm.compose(p, q, s));
    if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 2), 2));
    let l = this.parts.get(mat); if (!l) this.parts.set(mat, l = []); l.push(g);
    return this;
  }
  /** Tramo de tronco (cono truncado) de `a` a `b`. */
  seg(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, mat: THREE.Material, sides = 7) {
    const len = a.distanceTo(b); if (len < 1e-3) return this;
    const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, tv.copy(b).sub(a).normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, ts);
    const gg = g.toNonIndexed(); gg.applyMatrix4(m);
    let l = this.parts.get(mat); if (!l) this.parts.set(mat, l = []); l.push(gg);
    return this;
  }
  /** Rama o raíz curva: tramos sobre una Bézier cuadrática de p0 a p2 (control p1). */
  curve(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, r0: number, r1: number, mat: THREE.Material, n = 5) {
    let prev = p0.clone();
    for (let i = 1; i <= n; i++) {
      const t = i / n, p = p0.clone().lerp(p1, t).lerp(p1.clone().lerp(p2, t), t);
      this.seg(prev, p, lerp(r0, r1, (i - 1) / n), lerp(r0, r1, t), mat); prev = p;
    }
    return this;
  }
  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [mat, geos] of this.parts) {
      for (const x of geos) for (const k of Object.keys(x.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") x.deleteAttribute(k);
      const merged = mergeGeometries(geos, false); geos.forEach(x => x.dispose());
      if (!merged) continue;
      merged.computeVertexNormals();
      const m = new THREE.Mesh(merged, mat); m.frustumCulled = false; g.add(m);
    }
    this.parts.clear();
    return g;
  }
}

/** Libera geometrías y materiales de un objeto y lo quita de la escena. */
export function dispose(o: THREE.Object3D | null | undefined) {
  if (!o) return;
  o.removeFromParent();
  o.traverse(n => {
    const m = n as THREE.Mesh;
    if (m.geometry && !m.userData.shared) m.geometry.dispose();
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const x of mats) { if (!x.userData.shared) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); } }
  });
}
/** Materiales de un objeto (para desvanecerlos juntos). */
export function matsOf(o: THREE.Object3D): THREE.Material[] {
  const out = new Set<THREE.Material>();
  o.traverse(n => { const m = (n as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => out.add(x)); });
  return [...out];
}

/** Destello blanco de pantalla completa (relámpagos, la espada al clavarse, La Creación). */
export function createFlash() {
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:4;background:#eef4ff;opacity:0";
  document.body.append(el);
  let a = 0, decay = 1;
  return {
    flash(v: number) { if (v > a) { a = Math.min(1, v); decay = 1 / (0.25 + v * 0.6); } },
    update(dt: number) { if (a <= 0) return; a = Math.max(0, a - dt * decay); el.style.opacity = String(a * 0.9); },
  };
}
