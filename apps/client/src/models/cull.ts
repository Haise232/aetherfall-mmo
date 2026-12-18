// Recorte por personaje. Las mallas con esqueleto llevan `frustumCulled = false` (los huesos sacan el cuerpo de su caja
// de reposo), así que Three.js las dibujaba todas, también en la pasada de sombras, aunque estuvieran a la espalda o a
// 600 m. Aquí cada personaje (o criatura) es una esfera alrededor de su raíz: `cullAll` la cruza una vez por fotograma
// con lo que ve la cámara y oculta la parte dibujable de los que no se ven; su animación se pausa mientras tanto.
import * as THREE from "three";

export interface Cullable {
  /** Lo que se mueve por el mundo (su posición es el centro de la esfera, a `y` metros de altura). */
  root: THREE.Object3D;
  /** Lo que se dibuja y se oculta al recortar (no `root`: su visibilidad es de quien lo usa). */
  part: THREE.Object3D;
  /** Radio de la esfera (m): incluye un margen para que la sombra de alguien justo fuera de cuadro siga viéndose. */
  r: number;
  y: number;
  /** Resultado del último recorte (true hasta el primero). */
  vis: boolean;
}

const live = new Set<Cullable>();
const frustum = new THREE.Frustum(), m4 = new THREE.Matrix4(), sphere = new THREE.Sphere(), v = new THREE.Vector3();
let stats = { total: 0, shown: 0 };

/** Se llama en cada `update` del personaje: así un personaje quitado de la escena sale solo del registro y vuelve al reusarlo. */
export function track(c: Cullable) { live.add(c); }

/**
 * Recorta todo lo registrado que cuelgue de `scene` (lo de otras escenas, como el creador de personajes, no se toca).
 * `far`: más allá de esta distancia no se dibuja (la niebla ya lo tapa).
 */
export function cullAll(scene: THREE.Scene, camera: THREE.Camera, far: number) {
  frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let total = 0, shown = 0;
  for (const c of live) {
    let top: THREE.Object3D = c.root, seen = c.root.visible;
    while (top.parent) { top = top.parent; seen &&= top.visible; }
    if (top !== scene) { if (!(top as THREE.Scene).isScene) live.delete(c); continue; } // fuera de cualquier escena: se olvida
    total++;
    let vis = false;
    if (seen) {
      c.root.getWorldPosition(v); v.y += c.y;
      vis = v.distanceTo(camera.position) - c.r < far && frustum.intersectsSphere(sphere.set(v, c.r));
    }
    c.vis = vis; c.part.visible = vis;
    if (vis) shown++;
  }
  stats = { total, shown };
}

/** Para `?debug`: cuántos personajes hay en la escena y cuántos se dibujan. */
export const cullStats = () => stats;
