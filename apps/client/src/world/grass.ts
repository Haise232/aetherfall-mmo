import * as THREE from "three";
import { SNOW } from "./snowCover";
import {
  BOCAMINA_HILL, BOCAMINA, CITY_R, DRAGON_LAIR, EXTRA_BUILDINGS, FIELDS, ISLES, ISLES_REGION_X, LAKE, LANDS, OCEAN_R, PORT_AREA, ROAD_W, WINDMILLS, WORLD_BOUNDS,
  HIGHLANDS_X, DEEP_REGION_X, coastDist, eastRoadDist, isleFeatureNear,
} from "@mmorpg/shared";

// Césped: matas de hierba alrededor de la cámara (una sola malla instanciada; todo en la GPU). Cada mata sale de una
// rejilla fija del mundo (no "nada" al moverse) con su azar; un mapa por región dice cuánta hierba hay en cada metro
// (nada en caminos, lago, campos, ciudad, guarida...) y cuánto de seca está. El viento (con ráfagas largas) las mece
// en el sombreador; en las zonas lozanas asoman margaritas. Lejos se encogen hasta desaparecer (y el suelo, con más
// matices, toma el relevo: ver `groundDetail`).
//
// El mapa de una región son ~300k celdas: calcularlo de golpe congela el juego más de un segundo (el "lag al entrar").
// Se rellena por filas intercaladas (bisección: primero la mitad, luego los cuartos...) con un presupuesto de unos
// pocos ms por fotograma, y la textura se va subiendo: la hierba aparece en franjas cada vez más finas sin parar
// ningún fotograma. Como se empieza nada más arrancar (vuelo de entrada tras la pantalla de conexión), al jugar ya
// está lista; la de Aldamar se precalienta detrás de la de Valdoria.

const SP = 0.55; // separación de la rejilla (m)
const RADIUS = 46; // hasta dónde se dibuja la hierba
const N = Math.ceil((RADIUS * 2) / SP); // celdas por lado
const FLOWER_R = 22; // las flores, más cerca (son menudas)

// ---- Máscara por región ----
interface Mask { tex: THREE.DataTexture; x0: number; z0: number; w: number; d: number }
/** Máscara en construcción: filas por bisección y textura que se sube cada pocas filas. */
interface MaskBuild {
  region: "valdoria" | "isles";
  mask: Mask; k: number; pw: number; ph: number;
  at: (x: number, z: number) => [number, number];
  data: Uint8Array; bands: [number, number][]; done: boolean;
}
/** Saca la siguiente fila en orden de bisección (la mitad, los cuartos...): el mapa se cubre entero pronto. */
function nextRow(b: MaskBuild): number {
  while (b.bands.length) {
    const [a, e] = b.bands.shift()!;
    if (e - a <= 0) continue;
    const mid = (a + e) >> 1;
    if (e - a > 1) b.bands.push([mid + 1, e], [a, mid]);
    return mid;
  }
  return -1;
}
function startMask(region: MaskBuild["region"], x0: number, z0: number, w: number, d: number, k: number, at: (x: number, z: number) => [number, number]): MaskBuild {
  const pw = Math.ceil(w / k), ph = Math.ceil(d / k), data = new Uint8Array(pw * ph * 2);
  const tex = new THREE.DataTexture(data, pw, ph, THREE.RGFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return { region, mask: { tex, x0, z0, w: pw * k, d: ph * k }, k, pw, ph, at, data, bands: [[0, ph]], done: false };
}
/** Rellena filas hasta gastar `budget` ms. Devuelve true si ya está completa. */
function stepMask(b: MaskBuild, budget: number): boolean {
  if (b.done) return true;
  const t0 = performance.now();
  let rows = 0;
  while (performance.now() - t0 < budget) {
    const j = nextRow(b);
    if (j < 0) { b.done = true; b.mask.tex.needsUpdate = true; return true; }
    const o = j * b.pw * 2, x0 = b.mask.x0, z0 = b.mask.z0, k = b.k;
    for (let i = 0; i < b.pw; i++) {
      const [dens, dry] = b.at(x0 + (i + 0.5) * k, z0 + (j + 0.5) * k), q = o + i * 2;
      b.data[q] = Math.round(Math.max(0, Math.min(1, dens)) * 255);
      b.data[q + 1] = Math.round(Math.max(0, Math.min(1, dry)) * 255);
    }
    if (++rows % 4 === 0) b.mask.tex.needsUpdate = true;
  }
  if (rows) b.mask.tex.needsUpdate = true;
  return false;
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

// ---- Sombreado común (la mata y la flor comparten rejilla, máscara y viento) ----
const grassVert = /* glsl */`
attribute vec2 aCell;
uniform vec2 uCenter, uCam, uMaskOrigin, uMaskSize;
uniform float uTime, uRadius, uSP;
uniform sampler2D uMask;
// zonas tocadas por las habilidades (envFx): xyz = x, z, radio · w = fuerza 0..1; tipo 1 quemada · 2 helada · 3 aplastada · 4 mojada
uniform vec4 uSpot[16]; uniform float uSpotK[16];
// quemada (tipo 1): la parte decimal del tipo es la edad (k = 1 + s/100); el fuego avanza desde el centro hasta el borde
uniform float uSnow; // capa de nieve de todo el mapa (world/snowCover.ts)
varying float vH; varying float vDry; varying float vVar; varying vec3 vSpot;
// suma de las zonas que tocan un punto: x quemada, y helada, z aplastada (aplasta también el cráter y la ola)
float gHole = 0.0; // 1 dentro de un agujero (tipo 5): ahí no crece nada
float gFire = 0.0; // llamas: el frente que avanza y las brasas que quedan detrás
vec3 spotsAt(vec2 p) {
  vec3 o = vec3(0.0); gHole = 0.0; gFire = 0.0;
  for (int i = 0; i < 16; i++) {
    vec4 s = uSpot[i]; if (s.w <= 0.0) continue;
    if (uSpotK[i] > 4.5) { gHole = max(gHole, step(length(p - s.xy), s.z)); continue; }
    float w = s.w * (1.0 - smoothstep(s.z * 0.55, s.z, length(p - s.xy)));
    float k = uSpotK[i];
    if (k < 1.5) {
      float age = (k - 1.0) * 100.0, d = length(p - s.xy), front = s.z * clamp(0.12 + age / 2.8, 0.0, 1.0);
      float burnt = w * (1.0 - smoothstep(front - 0.6, front + 0.2, d));
      o.x = max(o.x, burnt);
      float edge = s.w * (1.0 - smoothstep(0.0, 1.3, abs(d - front))) * (1.0 - smoothstep(2.8, 5.0, age)) * step(d, s.z);
      gFire = max(gFire, max(edge, burnt * 0.4 * (1.0 - smoothstep(3.0, 14.0, age))));
    } else if (k < 2.5) o.y = max(o.y, w); else o.z = max(o.z, w * (k < 3.5 ? 1.0 : 0.55));
  }
  return o;
}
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

export interface Grass {
  update(t: number, cam: THREE.Vector3): void;
  /** Zonas tocadas por habilidades (máx. 16): tipo 1 quemada · 2 helada · 3 aplastada · 4 mojada, fuerza 0..1. */
  setSpots(spots: { x: number; z: number; r: number; k: number; w: number }[]): void;
}

export function createGrass(scene: THREE.Scene): Grass {
  // ---- la mata: cinco hojas curvadas (dos tramos y punta) que se abren en abanico ----
  // aH marca la altura en la hoja (0 pie, 1 punta: el mecido se curva con su cuadrado) y aB la hoja (tono propio).
  const pos: number[] = [], hgt: number[] = [], blade: number[] = [];
  const BLADE_TONE = [1.06, 0.94, 1.12, 0.9, 1.0];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.3, ca = Math.cos(a), sa = Math.sin(a);
    const lean = 0.13 + (k % 3) * 0.06, tall = 0.42 + ((k * 7) % 5) * 0.055, w0 = 0.05, w1 = 0.022;
    const bx = ca * 0.045, bz = sa * 0.045, mx = ca * lean * 0.45, mz = sa * lean * 0.45, my = tall * 0.55, tx = ca * lean, tz = sa * lean;
    const tone = BLADE_TONE[k]!;
    const b0x = bx - sa * w0, b0z = bz + ca * w0, b1x = bx + sa * w0, b1z = bz - ca * w0;
    const m0x = mx - sa * w1, m0z = mz + ca * w1, m1x = mx + sa * w1, m1z = mz - ca * w1;
    // tramo bajo (b0-b1-m0-m1) y punta; DoubleSide se encarga de que se vea por los dos lados
    pos.push(b0x, 0, b0z, b1x, 0, b1z, m0x, my, m0z);
    pos.push(m0x, my, m0z, b1x, 0, b1z, m1x, my, m1z);
    pos.push(m0x, my, m0z, m1x, my, m1z, tx, tall, tz);
    hgt.push(0, 0, 0.55, 0.55, 0, 0.55, 0.55, 0.55, 1);
    blade.push(tone, tone, tone, tone, tone, tone, tone, tone, tone);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); // normales hacia arriba: se iluminan como el suelo
  geo.setAttribute("aH", new THREE.Float32BufferAttribute(hgt, 1));
  geo.setAttribute("aB", new THREE.Float32BufferAttribute(blade, 1));
  const cells = new Float32Array(N * N * 2);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { cells[(j * N + i) * 2] = (i - N / 2) * SP; cells[(j * N + i) * 2 + 1] = (j - N / 2) * SP; }
  geo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 2));
  geo.instanceCount = N * N;

  const U = {
    uCenter: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector2() }, uTime: { value: 0 }, uRadius: { value: RADIUS }, uSP: { value: SP },
    uMask: { value: null as THREE.Texture | null }, uMaskOrigin: { value: new THREE.Vector2() }, uMaskSize: { value: new THREE.Vector2(1, 1) },
    uSpot: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }, uSpotK: { value: new Array<number>(16).fill(0) },
    uSnow: SNOW,
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + grassVert + "\nattribute float aH; attribute float aB; varying float vBlade; varying float vFire; varying float vWave; varying float vHue;")
      .replace("#include <begin_vertex>", `
      vec2 cid = floor((uCenter + aCell) / uSP + 0.5), rnd = gh22(cid), rnd2 = gh22(cid + 17.3);
      vec2 wp = cid * uSP + (rnd - 0.5) * uSP * 0.95;
      vec2 m = texture2D(uMask, (wp - uMaskOrigin) / uMaskSize).rg;
      float dist = length(wp - uCam);
      float keep = step(rnd2.x, m.r * 1.05 - 0.02);
      float s = keep * (1.0 - smoothstep(uRadius * 0.62, uRadius, dist)) * (0.7 + rnd2.y * 0.6) * (0.85 + 0.35 * m.r) * (1.0 - 0.3 * m.g);
      vSpot = spotsAt(wp);
      s *= (1.0 - 0.8 * vSpot.x) * (1.0 - gHole); // quemada: rastrojo corto; en un agujero, nada
      float flick = 0.5 + 0.5 * sin(uTime * 17.0 + rnd.x * 40.0) * sin(uTime * 7.3 + rnd.y * 20.0);
      s *= 1.0 + 0.45 * gFire * flick; // las que arden se alzan y tiemblan como llamas
      s *= 1.0 - 0.62 * uSnow * (0.75 + 0.5 * rnd2.x); // enterrada bajo la nieve
      vFire = gFire * (0.6 + 0.4 * flick);
      float ang = rnd.x * 6.2832, ca = cos(ang), sa = sin(ang);
      vec3 transformed = vec3(position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca) * (0.82 + rnd.y * 0.38);
      transformed *= vec3(1.0, s, 1.0);
      float gust = 0.75 + 0.5 * sin(uTime * 0.43 + (wp.x + wp.y) * 0.02) * sin(uTime * 0.19 + wp.x * 0.013);
      float sway = (sin(uTime * 1.6 + wp.x * 0.35 + wp.y * 0.21) + 0.5 * sin(uTime * 2.7 + wp.y * 0.6)) * 0.1 * aH * aH * s * gust;
      sway *= 1.0 - 0.7 * uSnow;
      transformed.x += sway * (1.0 - vSpot.y); transformed.z += sway * 0.6 * (1.0 - vSpot.y); // la helada no se mece
      // las ráfagas que peinan el prado se ven como ondas de brillo que lo cruzan
      vWave = smoothstep(0.55, 1.0, sin(uTime * 0.9 - (wp.x * 0.8 + wp.y * 0.6) * 0.09) * 0.5 + 0.5) * gust;
      vHue = gh22(floor(wp / 7.0) + 3.1).x;
      // aplastada: las hojas se tumban hacia fuera del centro de la zona más cercana
      if (vSpot.z > 0.0) { float a = rnd.y * 6.2832; transformed.y *= 1.0 - 0.85 * vSpot.z; transformed.xz += vec2(cos(a), sin(a)) * aH * 0.35 * vSpot.z; }
      transformed *= 1.0 - gHole; // en un agujero no queda nada (tampoco las tumbadas, que se tienden en el plano del suelo)
      transformed.xz += wp;
      vH = aH; vDry = m.g; vVar = 0.8 + rnd2.x * 0.4; vBlade = aB;`)
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>"); // (normales hacia arriba, de la geometría)
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vH; varying float vDry; varying float vVar; varying float vBlade; varying vec3 vSpot; varying float vFire; varying float vWave; varying float vHue; uniform float uSnow;")
      .replace("#include <color_fragment>", `#include <color_fragment>
      // colores en espacio lineal (como los del suelo): pie oscuro y azulado, cuerpo verde y punta fresca (amarella si está seca)
      vec3 col = mix(vec3(0.05, 0.13, 0.035), vec3(0.13, 0.30, 0.06), smoothstep(0.0, 0.6, vH));
      col = mix(col, mix(vec3(0.26, 0.46, 0.10), vec3(0.52, 0.42, 0.13), vDry), smoothstep(0.5, 1.0, vH));
      col = mix(col, mix(vec3(0.012, 0.010, 0.008), vec3(0.30, 0.10, 0.02), smoothstep(0.7, 1.0, vH) * 0.6), vSpot.x); // carbonizada, punta de brasa
      col = mix(col, vec3(0.62, 0.78, 0.92), vSpot.y * (0.45 + 0.55 * vH)); // escarcha
      col *= mix(vec3(1.0), mix(vec3(1.06, 0.97, 0.86), vec3(0.9, 1.05, 1.0), vHue), (1.0 - vSpot.x) * 0.8); // corros de otro tono
      col *= 1.0 + 0.16 * vWave * smoothstep(0.3, 1.0, vH) * (1.0 - vSpot.x); // brillo de la ráfaga
      col = mix(col, vec3(1.0, 0.32, 0.04), vFire * smoothstep(0.25, 1.0, vH)); // arde
      col = mix(col, vec3(0.80, 0.86, 0.95), uSnow * (0.5 + 0.5 * vH)); // nevada
      diffuseColor.rgb *= col * vVar * vBlade;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(2.4, 0.8, 0.12) * vFire * smoothstep(0.2, 1.0, vH);`);
  };
  // el sombreador de profundidad para las sombras no hace falta: la hierba no proyecta sombra (sí la recibe)
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.renderOrder = 1;
  scene.add(mesh);

  // ---- las flores: margaritas de tallo fino y corola plana, solo donde la hierba está lozana ----
  const fpos: number[] = [], fh: number[] = [], ff: number[] = [];
  {
    // tallo (aF 0): dos tramos que suben torciéndose un poco
    const stem = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) => {
      const w = 0.012;
      fpos.push(x0 - w, y0, z0, x0 + w, y0, z0, x1 - w, y1, z1, x1 - w, y1, z1, x0 + w, y0, z0, x1 + w, y1, z1);
      for (let v = 0; v < 6; v++) ff.push(0);
      fh.push(0, 0, 0.6, 0.6, 0, 0.6);
    };
    stem(0, 0, 0.05, 0.02, 0, 0.3);
    stem(0.05, 0.02, 0.02, 0.05, 0.3, 0.52);
    // corola (y 0.52): cinco pétalos acanalados y el botoncito dorado, un poco más alto, en el centro
    const cy = 0.52, pr = 0.085;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2, step = Math.PI / 5 * 0.62;
      const txp = Math.cos(a) * pr, tzp = Math.sin(a) * pr;
      const lx = Math.cos(a - step) * pr * 0.42, lz = Math.sin(a - step) * pr * 0.42;
      const rx = Math.cos(a + step) * pr * 0.42, rz = Math.sin(a + step) * pr * 0.42;
      fpos.push(0, cy + 0.004, 0, lx, cy + 0.002, lz, txp, cy + 0.012, tzp);
      fpos.push(0, cy + 0.004, 0, txp, cy + 0.012, tzp, rx, cy + 0.002, rz);
      fh.push(0.95, 0.9, 1, 0.95, 1, 0.9);
      ff.push(1, 1, 1, 1, 1, 1);
    }
    fpos.push(-0.032, cy + 0.022, -0.032, 0.032, cy + 0.022, -0.032, 0.032, cy + 0.022, 0.032, -0.032, cy + 0.022, -0.032, 0.032, cy + 0.022, 0.032, -0.032, cy + 0.022, 0.032);
    fh.push(1, 1, 1, 1, 1, 1);
    ff.push(2, 2, 2, 2, 2, 2);
  }
  const NF = Math.ceil((FLOWER_R * 2) / SP);
  const fgeo = new THREE.InstancedBufferGeometry();
  fgeo.setAttribute("position", new THREE.Float32BufferAttribute(fpos, 3));
  fgeo.setAttribute("normal", new THREE.Float32BufferAttribute(fpos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  fgeo.setAttribute("aH", new THREE.Float32BufferAttribute(fh, 1));
  fgeo.setAttribute("aF", new THREE.Float32BufferAttribute(ff, 1));
  const fcells = new Float32Array(NF * NF * 2);
  for (let j = 0; j < NF; j++) for (let i = 0; i < NF; i++) { fcells[(j * NF + i) * 2] = (i - NF / 2) * SP; fcells[(j * NF + i) * 2 + 1] = (j - NF / 2) * SP; }
  fgeo.setAttribute("aCell", new THREE.InstancedBufferAttribute(fcells, 2));
  fgeo.instanceCount = NF * NF;
  const fmat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  const UF = { uCenter: U.uCenter, uCam: U.uCam, uTime: U.uTime, uRadius: { value: FLOWER_R }, uSP: U.uSP, uMask: U.uMask, uMaskOrigin: U.uMaskOrigin, uMaskSize: U.uMaskSize, uSpot: U.uSpot, uSpotK: U.uSpotK, uSnow: SNOW };
  fmat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, UF);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + grassVert + "\nattribute float aH; attribute float aF; varying float vF; varying float vFTint;")
      .replace("#include <begin_vertex>", `
      vec2 cid = floor((uCenter + aCell) / uSP + 0.5), rnd = gh22(cid), rnd2 = gh22(cid + 17.3), rnd3 = gh22(cid + 47.7);
      vec2 wp = cid * uSP + (rnd - 0.5) * uSP * 0.95;
      vec2 m = texture2D(uMask, (wp - uMaskOrigin) / uMaskSize).rg;
      float dist = length(wp - uCam);
      // solo en lozano: densidad alta y poco seco, y una por cada ~20 celdas
      float keep = step(rnd3.x, 0.05 * smoothstep(0.55, 0.9, m.r)) * (1.0 - step(0.3, m.g));
      vec3 sp = spotsAt(wp);
      float s = keep * (1.0 - smoothstep(uRadius * 0.55, uRadius, dist)) * (0.75 + rnd2.y * 0.55) * (1.0 - max(sp.x, max(sp.y, sp.z))) * (1.0 - gHole) * (1.0 - smoothstep(0.1, 0.5, uSnow)) * (1.0 - gFire);
      float ang = rnd.x * 6.2832, ca = cos(ang), sa = sin(ang);
      vec3 transformed = vec3(position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca) * s;
      float gust = 0.75 + 0.5 * sin(uTime * 0.43 + (wp.x + wp.y) * 0.02) * sin(uTime * 0.19 + wp.x * 0.013);
      float sway = (sin(uTime * 1.6 + wp.x * 0.35 + wp.y * 0.21) + 0.5 * sin(uTime * 2.7 + wp.y * 0.6)) * 0.13 * aH * aH * s * gust;
      transformed.x += sway; transformed.z += sway * 0.6;
      transformed.xz += wp;
      vF = aF; vFTint = rnd3.y;`)
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vF; varying float vFTint;")
      .replace("#include <color_fragment>", `#include <color_fragment>
      // aF: 0 tallo · 1 pétalo · 2 centro. Pétalos casi blancos, algunos rosados; centro dorado.
      vec3 col = vF < 0.5 ? vec3(0.10, 0.24, 0.05) : vF < 1.5 ? mix(vec3(0.92, 0.92, 0.84), vec3(0.93, 0.78, 0.88), vFTint * 0.7) : vec3(0.95, 0.72, 0.18);
      diffuseColor.rgb *= col;`);
  };
  const fmesh = new THREE.Mesh(fgeo, fmat);
  fmesh.frustumCulled = false; fmesh.receiveShadow = true; fmesh.castShadow = false; fmesh.renderOrder = 1;
  scene.add(fmesh);

  // ---- máscaras: cola de construcción (la de la región de la cámara, primero) ----
  const masks: Partial<Record<MaskBuild["region"], Mask>> = {};
  const builds: MaskBuild[] = [
    startMask("valdoria", WORLD_BOUNDS.x0 - 4, WORLD_BOUNDS.z0 - 4, WORLD_BOUNDS.x1 - WORLD_BOUNDS.x0 + 8, WORLD_BOUNDS.z1 - WORLD_BOUNDS.z0 + 8, 1, valdoriaAt),
    // Aldamar se precalienta detrás (k = 1,5 m por píxel: la playa no necesita precisión de rejilla)
    startMask("isles", ISLES.x - OCEAN_R, ISLES.z - OCEAN_R, OCEAN_R * 2, OCEAN_R * 2, 1.5, islesAt),
  ];
  const regionOf = (x: number): MaskBuild["region"] | null => (x > ISLES_REGION_X ? "isles" : x < DEEP_REGION_X ? null : "valdoria");
  return {
    setSpots(spots) {
      for (let i = 0; i < 16; i++) { const p = spots[i]; U.uSpot.value[i]!.set(p?.x ?? 0, p?.z ?? 0, p?.r ?? 0, p?.w ?? 0); U.uSpotK.value[i] = p?.k ?? 0; }
    },
    update(t, cam) {
      const reg = regionOf(cam.x);
      if (reg) {
        const i = builds.findIndex(b => b.region === reg);
        if (i > 0) builds.unshift(builds.splice(i, 1)[0]!); // la tuya, al frente
        else if (i < 0 && !masks[reg]) { // sin máscara y sin construcción (no debería pasar): se rehace
          builds.unshift(reg === "isles"
            ? startMask("isles", ISLES.x - OCEAN_R, ISLES.z - OCEAN_R, OCEAN_R * 2, OCEAN_R * 2, 1.5, islesAt)
            : startMask("valdoria", WORLD_BOUNDS.x0 - 4, WORLD_BOUNDS.z0 - 4, WORLD_BOUNDS.x1 - WORLD_BOUNDS.x0 + 8, WORLD_BOUNDS.z1 - WORLD_BOUNDS.z0 + 8, 1, valdoriaAt));
        }
      }
      // presupuesto: generoso mientras falta la del lugar donde estás; suave cuando solo es precalentado
      let left = reg && !masks[reg] ? 7 : 3;
      const t0 = performance.now();
      while (left > 0 && builds.length && performance.now() - t0 < 20) {
        const b = builds[0]!;
        const done = stepMask(b, left);
        if (done) { masks[b.region] = b.mask; builds.shift(); }
        left = done ? Math.max(0, 7 - (performance.now() - t0)) : 0;
      }
      // la máscara en curso también sirve: la textura se va subiendo y la hierba asoma en franjas
      const m = reg ? masks[reg] ?? builds.find(b => b.region === reg)?.mask : undefined;
      mesh.visible = !!m && cam.y < 120;
      fmesh.visible = mesh.visible;
      if (!m) return;
      U.uMask.value = m.tex; U.uMaskOrigin.value.set(m.x0, m.z0); U.uMaskSize.value.set(m.w, m.d);
      U.uCenter.value.set(Math.round(cam.x / SP) * SP, Math.round(cam.z / SP) * SP);
      U.uCam.value.set(cam.x, cam.z); U.uTime.value = t;
    },
  };
}
