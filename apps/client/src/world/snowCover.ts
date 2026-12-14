import * as THREE from "three";

// Capa de nieve de todo el mapa: mientras dura el clima de nieve (la Era de hielo deja «Invierno eterno»), la nieve
// cuaja poco a poco sobre el suelo, los caminos, las rocas y las copas de los árboles (solo en las caras que miran
// hacia arriba, con bordes irregulares) y la hierba se blanquea y se hunde; al acabar, se derrite despacio.
// Un único uniform compartido (SNOW.value, 0..1) que mueve world/weather.ts: sin coste cuando vale 0.

export const SNOW = { value: 0 };

const VERT_HEAD = "varying vec3 vSnN; varying vec3 vSnW;";
const VERT_BODY = `
vSnN = (vec4(transformedNormal, 0.0) * viewMatrix).xyz;
vSnW = cameraPosition + (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;`;
const FRAG_HEAD = `
uniform float uSnow; varying vec3 vSnN; varying vec3 vSnW;
float snH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float snV(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(snH(i), snH(i + vec2(1, 0)), f.x), mix(snH(i + vec2(0, 1)), snH(i + vec2(1, 1)), f.x), f.y); }`;
const fragBody = (up0: number, up1: number) => `
if (uSnow > 0.001) {
  float snUp = normalize(vSnN).y, snN = snV(vSnW.xz * 0.35) * 0.6 + snV(vSnW.xz * 1.9) * 0.4;
  float snC = smoothstep(${up0.toFixed(2)}, ${up1.toFixed(2)}, snUp) * smoothstep(snN * 0.7, snN * 0.7 + 0.3, uSnow * 1.3);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.89, 0.97) * (0.93 + 0.07 * snN), snC);
}`;

/**
 * Deja que la nieve cuaje en el material. Llamar DESPUÉS de cualquier otro onBeforeCompile del material (lo encadena).
 * `kind`: "ground" (suelos y caminos: casi plano) o "top" (copas y rocas: solo lo que mira hacia arriba).
 */
export function snowable<M extends THREE.Material>(mat: M, kind: "ground" | "top" = "ground"): M {
  if (mat.userData.snow) return mat; // materiales compartidos: una sola vez
  mat.userData.snow = kind;
  const prev = mat.onBeforeCompile, ownKey = mat.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey;
  const prevKey = mat.customProgramCacheKey.bind(mat), prevSrc = prev.toString();
  const [up0, up1] = kind === "ground" ? [0.45, 0.8] : [0.15, 0.65];
  mat.onBeforeCompile = function (this: M, sh, r) {
    prev.call(this, sh, r);
    sh.uniforms.uSnow = SNOW;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + VERT_HEAD)
      .replace("#include <project_vertex>", "#include <project_vertex>" + VERT_BODY);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + FRAG_HEAD)
      .replace("#include <emissivemap_fragment>", fragBody(up0, up1) + "\n#include <emissivemap_fragment>");
  };
  // la caché de programas va por esta clave: cada combinación (código anterior + nieve de este tipo) tiene la suya
  mat.customProgramCacheKey = () => (ownKey ? prevKey() : prevSrc) + "|snow:" + kind;
  mat.needsUpdate = true;
  return mat;
}
