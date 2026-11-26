import * as THREE from "three";
import {
  BOCAMINA_HILL, BOCAMINA, CITY_R, DRAGON_LAIR, EXTRA_BUILDINGS, FIELDS, ISLES, ISLES_REGION_X, LAKE, LANDS, OCEAN_R, PORT_AREA, ROAD_W, WINDMILLS, WORLD_BOUNDS,
  HIGHLANDS_X, DEEP_REGION_X, coastDist, eastRoadDist, isleFeatureNear, landR,
} from "@mmorpg/shared";

// Césped: matas de hierba alrededor de la cámara (una sola malla instanciada; todo en la GPU). Cada mata sale de una
// rejilla fija del mundo (no "nada" al moverse) con su azar; un mapa por región dice cuánta hierba hay en cada metro
// (nada en caminos, lago, campos, ciudad, guarida...) y cuánto de seca está. El viento las mece en el sombreador.
// Lejos se encogen hasta desaparecer (y el suelo, con más matices, toma el relevo: ver `groundDetail`).

const SP = 0.55; // separación de la rejilla (m)
const RADIUS = 46; // hasta dónde se dibujan
const N = Math.ceil((RADIUS * 2) / SP); // celdas por lado

interface Mask { tex: THREE.DataTexture; x0: number; z0: number; w: number; d: number }
/** Mapa de hierba de un rectángulo: R = densidad (0..1), G = sequedad (0..1). `k` m por píxel. */
function buildMask(x0: number, z0: number, w: number, d: number, k: number, at: (x: number, z: number) => [number, number]): Mask {
  const W = Math.ceil(w / k), D = Math.ceil(d / k), data = new Uint8Array(W * D * 2);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const [dens, dry] = at(x0 + (i + 0.5) * k, z0 + (j + 0.5) * k), o = (j * W + i) * 2;
    data[o] = Math.round(Math.max(0, Math.min(1, dens)) * 255); data[o + 1] = Math.round(Math.max(0, Math.min(1, dry)) * 255);
  }
  const tex = new THREE.DataTexture(data, W, D, THREE.RGFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return { tex, x0, z0, w: W * k, d: D * k };
}
const sm = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const patch = (x: number, z: number) => 0.5 + 0.28 * Math.sin(x * 0.083 + Math.cos(z * 0.061) * 2) * Math.cos(z * 0.071 - x * 0.02) + 0.22 * Math.sin(x * 0.23 + z * 0.19);

/** Valdoria y las Cumbres. */
function valdoriaAt(x: number, z: number): [number, number] {
  const B = WORLD_BOUNDS;
  if (x < B.x0 - 2 || x > B.x1 + 2 || Math.abs(z) > B.z1 + 2) return [0, 0];
  const r = Math.hypot(x, z);
  if (r < CITY_R + 3) return [0, 0];
  let dens = sm(CITY_R + 3, CITY_R + 9, r);
  // caminos (oeste y sur rectos; el del este, a la Bocamina)
  if ((x < 0 && Math.abs(z) < ROAD_W / 2 + 0.8) || (z > 0 && Math.abs(x) < ROAD_W / 2 + 0.8) || eastRoadDist(x, z) < ROAD_W / 2 + 0.8) return [0, 0];
  dens *= sm(ROAD_W / 2 + 0.8, ROAD_W / 2 + 3, Math.min(x < 0 ? Math.abs(z) : 99, z > 0 ? Math.abs(x) : 99, eastRoadDist(x, z)));
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z) - LAKE.r;
  if (ld < 3.5) return [0, 0];
  dens *= sm(3.5, 7, ld);
  for (const f of FIELDS) if (x > f.x0 - 1.5 && x < f.x1 + 1.5 && z > f.z0 - 1.5 && z < f.z1 + 1.5) return [0, 0];
  if (Math.hypot(x - DRAGON_LAIR.x, z - DRAGON_LAIR.z) < DRAGON_LAIR.r + 2) return [0, 0];
  for (const w of WINDMILLS) if (Math.hypot(x - w.x, z - w.z) < 7) return [0, 0];
  for (const b of EXTRA_BUILDINGS) if (Math.abs(x - b.x) < b.w / 2 + 1.5 && Math.abs(z - b.z) < b.d / 2 + 1.5) return [0, 0];
  if (Math.hypot(x - BOCAMINA_HILL.x, z - BOCAMINA_HILL.z) < BOCAMINA.r + 4 || Math.hypot(x - BOCAMINA.x, z - BOCAMINA.z) < 9) return [0, 0];
  const p = patch(x, z), high = sm(HIGHLANDS_X - 10, HIGHLANDS_X + 40, x);
  dens *= (0.55 + 0.45 * p) * (1 - 0.45 * high); // claros y manchas; en las Cumbres, más rala
  return [dens, Math.min(1, (1 - p) * 0.55 + high * 0.6)];
}
/** Aldamar: el interior de las tierras (no la playa ni el puerto). */
function islesAt(x: number, z: number): [number, number] {
  if (x > PORT_AREA.x0 - 4 && x < PORT_AREA.x1 && z > PORT_AREA.z0 - 4 && z < PORT_AREA.z1 + 4) return [0, 0];
  let best = Infinity;
  for (const l of LANDS) { const dx = x - l.x, dz = z - l.z; if (dx * dx + dz * dz > (l.r * 1.3) ** 2) continue; best = Math.min(best, coastDist(l, x, z)); }
  if (best > -9 || isleFeatureNear(x, z, 0)) return [0, 0];
  const p = patch(x, z);
  return [sm(-9, -14, best) * (0.55 + 0.45 * p), (1 - p) * 0.4];
}

const grassVert = /* glsl */`
attribute vec2 aCell;
uniform vec2 uCenter, uCam, uMaskOrigin, uMaskSize;
uniform float uTime, uRadius, uSP;
uniform sampler2D uMask;
varying float vH; varying float vDry; varying float vVar;
vec2 gh22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }`;

/** Suelo con más matices: manchas de hierba seca y lozana y grano fino, en coordenadas del mundo (sin celdas). */
export function groundDetail(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vGw;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGw = (modelMatrix * vec4(transformed, 1.0)).xz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec2 vGw;
float gd21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gdn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gd21(i), gd21(i + vec2(1, 0)), f.x), mix(gd21(i + vec2(0, 1)), gd21(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      float n1 = gdn(vGw * 0.03) * 0.6 + gdn(vGw * 0.07) * 0.4, n2 = gdn(vGw * 0.21), n3 = gdn(vGw * 1.7);
      vec3 dryT = vec3(1.12, 1.02, 0.74), lushT = vec3(0.84, 1.04, 0.86);
      diffuseColor.rgb *= mix(lushT, dryT, smoothstep(0.38, 0.78, n1)) * (0.88 + n2 * 0.18) * (0.93 + n3 * 0.12);
      diffuseColor.rgb *= 1.0 - smoothstep(0.82, 0.95, gdn(vGw * 0.45 + 7.0)) * 0.12; // tréboles y sombras de matas`);
  };
  mat.needsUpdate = true;
}

export interface Grass { update(t: number, cam: THREE.Vector3): void }

export function createGrass(scene: THREE.Scene): Grass {
  // una mata: cinco hojas finas que se abren (triángulos con la punta arriba)
  const pos: number[] = [], h: number[] = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.3, ca = Math.cos(a), sa = Math.sin(a), lean = 0.12 + (k % 2) * 0.08, tall = 0.42 + (k % 3) * 0.1, w = 0.05;
    const bx = ca * 0.04, bz = sa * 0.04, tx = ca * lean, tz = sa * lean;
    pos.push(bx - sa * w, 0, bz + ca * w, bx + sa * w, 0, bz - ca * w, tx, tall, tz); h.push(0, 0, 1);
    pos.push(bx + sa * w, 0, bz - ca * w, bx - sa * w, 0, bz + ca * w, tx, tall, tz); h.push(0, 0, 1); // cara de atrás
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); // normales hacia arriba: se iluminan como el suelo
  geo.setAttribute("aH", new THREE.Float32BufferAttribute(h, 1));
  const cells = new Float32Array(N * N * 2);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { cells[(j * N + i) * 2] = (i - N / 2) * SP; cells[(j * N + i) * 2 + 1] = (j - N / 2) * SP; }
  geo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 2));
  geo.instanceCount = N * N;

  const U = {
    uCenter: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector2() }, uTime: { value: 0 }, uRadius: { value: RADIUS }, uSP: { value: SP },
    uMask: { value: null as THREE.Texture | null }, uMaskOrigin: { value: new THREE.Vector2() }, uMaskSize: { value: new THREE.Vector2(1, 1) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + grassVert + "\nattribute float aH;")
      .replace("#include <begin_vertex>", `
      vec2 cid = floor((uCenter + aCell) / uSP + 0.5), rnd = gh22(cid), rnd2 = gh22(cid + 17.3);
      vec2 wp = cid * uSP + (rnd - 0.5) * uSP * 0.95;
      vec2 m = texture2D(uMask, (wp - uMaskOrigin) / uMaskSize).rg;
      float dist = length(wp - uCam);
      float keep = step(rnd2.x, m.r * 1.05 - 0.02);
      float s = keep * (1.0 - smoothstep(uRadius * 0.62, uRadius, dist)) * (0.65 + rnd2.y * 0.7) * (1.0 - 0.3 * m.g);
      float ang = rnd.x * 6.2832, ca = cos(ang), sa = sin(ang);
      vec3 transformed = vec3(position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca) * vec3(1.0, s, 1.0) * (0.85 + rnd.y * 0.35);
      float sway = (sin(uTime * 1.6 + wp.x * 0.35 + wp.y * 0.21) + 0.5 * sin(uTime * 2.7 + wp.y * 0.6)) * 0.09 * aH * s;
      transformed.x += sway; transformed.z += sway * 0.6;
      transformed.xz += wp;
      vH = aH; vDry = m.g; vVar = 0.8 + rnd2.x * 0.4;`)
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>"); // (normales hacia arriba, de la geometría)
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vH; varying float vDry; varying float vVar;")
      .replace("#include <color_fragment>", `#include <color_fragment>
      // colores en espacio lineal (como los del suelo): verde oscuro al pie, más claro y algo amarillento en las puntas
      vec3 base = vec3(0.075, 0.17, 0.04), tip = mix(vec3(0.2, 0.4, 0.085), vec3(0.42, 0.38, 0.15), vDry);
      diffuseColor.rgb *= mix(base, tip, vH) * vVar;`);
  };
  // el sombreador de profundidad para las sombras no hace falta: la hierba no proyecta sombra (sí la recibe)
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.renderOrder = 1;
  scene.add(mesh);

  const masks: Partial<Record<"valdoria" | "isles", Mask>> = {};
  const maskFor = (x: number) => {
    if (x > ISLES_REGION_X) return masks.isles ??= buildMask(ISLES.x - OCEAN_R, ISLES.z - OCEAN_R, OCEAN_R * 2, OCEAN_R * 2, 1.5, islesAt);
    if (x < DEEP_REGION_X) return undefined; // bajo tierra no hay hierba
    const B = WORLD_BOUNDS; return masks.valdoria ??= buildMask(B.x0 - 4, B.z0 - 4, B.x1 - B.x0 + 8, B.z1 - B.z0 + 8, 1, valdoriaAt);
  };
  void landR;
  return {
    update(t, cam) {
      const m = maskFor(cam.x);
      mesh.visible = !!m && cam.y < 120;
      if (!m) return;
      U.uMask.value = m.tex; U.uMaskOrigin.value.set(m.x0, m.z0); U.uMaskSize.value.set(m.w, m.d);
      U.uCenter.value.set(Math.round(cam.x / SP) * SP, Math.round(cam.z / SP) * SP);
      U.uCam.value.set(cam.x, cam.z); U.uTime.value = t;
    },
  };
}
