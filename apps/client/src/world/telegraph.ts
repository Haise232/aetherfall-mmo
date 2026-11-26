import * as THREE from "three";
import type { TeleShape } from "@mmorpg/shared";

// Avisos de combate en el suelo: la zona roja de los ataques anunciados de las criaturas (se llena hasta que golpea),
// el rastro de la esquiva y la marca sobre las criaturas que te tienen a ti como objetivo.
export interface TeleEvent { id: number; shape: TeleShape; x: number; z: number; ry: number; r: number; len?: number; a?: number; ms: number }

const RED = 0xff3b2f, HOT = 0xffd0a0;
const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);
// línea: rectángulo de 1×1 que sale del origen hacia +Z (se escala a ancho 2r y largo len)
const lineGeo = flat(new THREE.PlaneGeometry(1, 1)).translate(0, 0, 0.5);
const discGeo = flat(new THREE.CircleGeometry(1, 48));
const ringGeo = flat(new THREE.RingGeometry(0.94, 1, 48));
/** Sector de medio ángulo a hacia +Z (CircleGeometry mide desde +X; tras tumbarla, θ = −π/2 apunta a +Z). */
const coneGeo = new Map<number, THREE.BufferGeometry>();
const cone = (a: number) => {
  const k = Math.round(a * 100);
  let g = coneGeo.get(k);
  if (!g) coneGeo.set(k, g = flat(new THREE.CircleGeometry(1, 32, -Math.PI / 2 - a, 2 * a)));
  return g;
};
const mat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });

interface Tele { id: number; g: THREE.Group; base: THREE.Mesh; fill: THREE.Mesh; edge?: THREE.Mesh; shape: TeleShape; len: number; t: number; dur: number; done: number }
interface Ghost { m: THREE.Mesh; t: number; delay: number }

export function createTelegraphs(scene: THREE.Scene) {
  const teles: Tele[] = [];
  const ghosts: Ghost[] = [];
  const ghostGeo = flat(new THREE.CircleGeometry(0.45, 20));
  // marca de "te tiene a ti": chevrón rojo sobre la criatura
  const cv = document.createElement("canvas"); cv.width = cv.height = 64;
  const cx = cv.getContext("2d")!;
  cx.fillStyle = "#ff4a3a"; cx.strokeStyle = "#1a0b08"; cx.lineWidth = 6; cx.lineJoin = "round";
  cx.beginPath(); cx.moveTo(10, 14); cx.lineTo(32, 46); cx.lineTo(54, 14); cx.lineTo(32, 26); cx.closePath(); cx.stroke(); cx.fill();
  const markMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true });
  const marks = new Map<number, THREE.Sprite>();

  function remove(i: number) {
    const t = teles[i]!; scene.remove(t.g);
    for (const m of [t.base, t.fill, t.edge]) if (m) (m.material as THREE.Material).dispose();
    teles.splice(i, 1);
  }
  return {
    /** Nuevo ataque anunciado (ms 0: se ha cancelado, p. ej. la criatura quedó aturdida o murió). */
    show(ev: TeleEvent) {
      for (let i = teles.length - 1; i >= 0; i--) if (teles[i]!.id === ev.id && !teles[i]!.done) remove(i); // uno por criatura
      if (ev.ms <= 0) return;
      const g = new THREE.Group(); g.position.set(ev.x, 0.07, ev.z); g.rotation.y = ev.ry; g.renderOrder = 2;
      const geo = ev.shape === "line" ? lineGeo : ev.shape === "cone" ? cone(ev.a ?? 0.6) : discGeo;
      const base = new THREE.Mesh(geo, mat(RED, 0.16)), fill = new THREE.Mesh(geo, mat(RED, 0.38));
      let edge: THREE.Mesh | undefined;
      if (ev.shape === "line") { base.scale.set(ev.r * 2, 1, ev.len ?? 1); fill.scale.set(ev.r * 2, 1, 0.001); }
      else { base.scale.setScalar(ev.r); fill.scale.setScalar(0.001); }
      if (ev.shape === "circle") { edge = new THREE.Mesh(ringGeo, mat(RED, 0.75)); edge.scale.setScalar(ev.r); edge.position.y = 0.005; }
      fill.position.y = 0.003;
      for (const m of [base, fill, edge]) if (m) { m.renderOrder = 2; g.add(m); }
      scene.add(g);
      teles.push({ id: ev.id, g, base, fill, edge, shape: ev.shape, len: ev.len ?? 1, t: 0, dur: ev.ms / 1000, done: 0 });
    },
    /** Quita el aviso de una criatura (muerta o fuera de la vista). */
    cancel(id: number) { for (let i = teles.length - 1; i >= 0; i--) if (teles[i]!.id === id && !teles[i]!.done) remove(i); },
    /** ¿Está preparando un ataque? (0..1 de la preparación, o -1). */
    windup(id: number) { const t = teles.find(x => x.id === id && !x.done); return t ? Math.min(1, t.t / t.dur) : -1; },
    /** Rastro de la esquiva: huellas tenues a lo largo del camino, apareciendo al ritmo de la rodada. */
    dodge(x: number, z: number, dx: number, dz: number, dist: number, dur: number) {
      for (let k = 0; k < 5; k++) {
        const f = k / 4, m = new THREE.Mesh(ghostGeo, mat(0xdfe8ff, 0));
        m.position.set(x + dx * dist * f, 0.06, z + dz * dist * f); m.renderOrder = 2; m.scale.setScalar(1.25 - f * 0.4);
        scene.add(m);
        ghosts.push({ m, t: 0, delay: dur * (1 - Math.sqrt(1 - f)) }); // momento en que la curva (1 − (1 − u)²) pasa por ahí
      }
    },
    /** Marcas sobre quien te tiene a ti como objetivo: lista de [id, x, y, z]. */
    marks(list: [number, number, number, number][], t: number) {
      const seen = new Set<number>();
      for (const [id, x, y, z] of list) {
        seen.add(id);
        let s = marks.get(id);
        if (!s) { s = new THREE.Sprite(markMat); s.scale.set(0.45, 0.45, 1); s.renderOrder = 13; scene.add(s); marks.set(id, s); }
        s.position.set(x, y + Math.sin(t * 5 + id) * 0.06, z);
      }
      for (const [id, s] of marks) if (!seen.has(id)) { scene.remove(s); marks.delete(id); }
    },
    update(dt: number) {
      for (let i = teles.length - 1; i >= 0; i--) {
        const tl = teles[i]!;
        tl.t += dt;
        if (!tl.done) {
          const k = Math.min(1, tl.t / tl.dur), e = k * k * (3 - 2 * k);
          if (tl.shape === "line") tl.fill.scale.z = Math.max(0.001, tl.len * e); else tl.fill.scale.setScalar(Math.max(0.001, tl.base.scale.x * e));
          (tl.fill.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.25 * k + (k > 0.8 ? Math.sin(tl.t * 40) * 0.08 : 0);
          if (k >= 1) { tl.done = tl.t; (tl.fill.material as THREE.MeshBasicMaterial).color.setHex(HOT); }
        } else { // golpe: destello y se apaga
          const f = Math.max(0, 1 - (tl.t - tl.done) / 0.3);
          for (const m of [tl.base, tl.fill, tl.edge]) if (m) (m.material as THREE.MeshBasicMaterial).opacity *= f > 0 ? 0.85 : 0;
          if (f <= 0) remove(i);
        }
      }
      for (let i = ghosts.length - 1; i >= 0; i--) {
        const gh = ghosts[i]!; gh.t += dt;
        const u = (gh.t - gh.delay) / 0.45, m = gh.m.material as THREE.MeshBasicMaterial;
        m.opacity = u < 0 ? 0 : Math.max(0, 0.45 * (1 - u));
        if (u >= 1) { scene.remove(gh.m); m.dispose(); ghosts.splice(i, 1); }
      }
    },
  };
}
