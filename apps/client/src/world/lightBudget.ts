// Presupuesto fijo de luces puntuales.
// Three.js compila cada material con el NÚMERO de luces puntuales visibles: si cambia (anochece y se encienden las
// farolas, entras en una sala con su luz, se enciende la farola de un parque...) se recompilan TODOS los materiales con
// luz y el juego se congela uno o varios segundos. Además cada luz visible encarece cada píxel, aunque esté a 500 m o
// tenga intensidad 0.
// Aquí hay siempre BUDGET luces reales visibles (el número no cambia nunca: se compila una vez, en la pantalla de carga).
// Las PointLight que crean los demás módulos siguen en la escena y se manejan igual que antes (posición, intensidad,
// color, `visible`), pero van en una capa que la cámara no ve: son «virtuales». En cada fotograma las BUDGET virtuales
// encendidas que más alumbran cerca de la cámara se copian a las reales, con un fundido corto al entrar y salir.
import * as THREE from "three";

export const LIGHT_BUDGET = 8;
const VIRTUAL_LAYER = 31; // ninguna cámara la activa
const FADE = 4; // 1/s: entra y sale en 0,25 s
const RESCAN = 2; // s entre búsquedas de luces nuevas (Aldamar y otras partes se construyen más tarde)

interface Slot { light: THREE.PointLight; v: THREE.PointLight | null; k: number }

export function createLightBudget(scene: THREE.Scene) {
  const slots: Slot[] = [];
  const real = new Set<THREE.PointLight>();
  for (let i = 0; i < LIGHT_BUDGET; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 1, 2); light.position.set(0, -500, 0); light.name = "luz-real";
    scene.add(light); real.add(light); slots.push({ light, v: null, k: 0 });
  }
  const virt = new Set<THREE.PointLight>();
  /** Adopta las PointLight nuevas de la escena (las vuelve virtuales). */
  function scan() {
    scene.traverse(o => {
      const l = o as THREE.PointLight;
      if (!l.isPointLight || real.has(l) || virt.has(l)) return;
      if (l.castShadow) return; // una luz con sombra necesitaría su propio mapa: se deja como está (hoy no hay ninguna)
      l.layers.set(VIRTUAL_LAYER); virt.add(l);
    });
  }
  scan();

  const wp = new THREE.Vector3();
  const cand: { l: THREE.PointLight; s: number; x: number; y: number; z: number }[] = [];
  let rescanT = RESCAN;
  const lit = (l: THREE.PointLight) => { if (l.intensity <= 0.001) return false; for (let o: THREE.Object3D | null = l; o; o = o.parent) if (!o.visible) return false; return l.parent !== null; };

  return {
    /** Luces reales y virtuales (para `?debug`). */
    stats: () => ({ real: LIGHT_BUDGET, virtual: virt.size, used: slots.filter(s => s.v).length }),
    scan,
    update(dt: number, focus: THREE.Vector3) {
      if ((rescanT -= dt) <= 0) { rescanT = RESCAN; scan(); }
      // candidatas: encendidas, con su alcance cerca del foco; puntuación = cuánto alumbran allí
      cand.length = 0;
      for (const l of virt) {
        if (!lit(l)) continue;
        l.getWorldPosition(wp);
        const d = wp.distanceTo(focus), reach = l.distance > 0 ? l.distance : 60;
        if (d > reach + 45) continue;
        cand.push({ l, s: l.intensity / (1 + (d / reach) ** 2), x: wp.x, y: wp.y, z: wp.z });
      }
      cand.sort((a, b) => b.s - a.s);
      const want = new Map<THREE.PointLight, (typeof cand)[number]>();
      for (let i = 0; i < Math.min(LIGHT_BUDGET, cand.length); i++) want.set(cand[i]!.l, cand[i]!);
      // las que ya tienen sitio lo conservan; las que sobran se funden y dejan el sitio libre
      for (const s of slots) {
        if (s.v && want.has(s.v)) { s.k = Math.min(1, s.k + dt * FADE); want.delete(s.v); }
        else if (s.v) { s.k -= dt * FADE; if (s.k <= 0 || !s.v.parent) { s.v = null; s.k = 0; } }
      }
      for (const s of slots) {
        if (s.v || !want.size) continue;
        const [l] = want.keys(); want.delete(l!); s.v = l!; s.k = 0;
      }
      for (const s of slots) {
        const L = s.light, v = s.v;
        if (!v) { L.intensity = 0; continue; }
        v.getWorldPosition(L.position);
        L.color.copy(v.color); L.distance = v.distance; L.decay = v.decay;
        L.intensity = lit(v) ? v.intensity * s.k : 0;
      }
    },
  };
}
