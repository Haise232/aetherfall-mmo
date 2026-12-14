// Agujeros en el suelo con el búfer de plantilla: el disco de cada agujero marca HOLE_STENCIL antes que nada y los
// materiales del suelo (`holeable`) no se pintan donde está la marca; debajo se ve el cuenco de tierra (world/envFx.ts).
import * as THREE from "three";

export const HOLE_STENCIL = 1;
/** El suelo (y lo que va pegado a él: caminos, losas, calcas) deja ver los agujeros. */
export function holeable<M extends THREE.Material>(mat: M): M {
  mat.stencilWrite = true; // en three, activa la prueba de plantilla; con máscara 0 no escribe nada
  mat.stencilWriteMask = 0;
  mat.stencilRef = HOLE_STENCIL;
  mat.stencilFunc = THREE.NotEqualStencilFunc;
  mat.stencilFail = mat.stencilZFail = mat.stencilZPass = THREE.KeepStencilOp;
  return mat;
}
