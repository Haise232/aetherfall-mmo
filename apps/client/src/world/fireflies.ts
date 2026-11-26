import * as THREE from "three";
import { CITY_R, DRAGON_LAIR, FIELDS, LAKE, PARKS, TREES, WORLD_HALF, inWater, resolveCollisions, seededRandom } from "@mmorpg/shared";

// Luciérnagas: solo de noche (aparecen al atardecer con un fundido y se van al amanecer).
// Enjambres en los parques, en la orilla del lago (juncos y algo sobre el agua), en prados y en el borde del bosque.
// Nunca dentro de la muralla salvo en los parques (ni en la plaza del mercado ni en edificios).
// Todo va en la GPU: un único THREE.Points con shader; la CPU solo pone el tiempo, el centro y la noche en uniforms.

const MAX_DIST = 80; // m: más lejos no se dibujan (se desvanecen entre 60 y 80)

const vert = /* glsl */`
attribute vec4 aSeed; // fase, velocidad, dos aleatorios
uniform float uTime, uNight, uScale, uSize, uFar;
uniform vec3 uCenter;
varying float vA;
void main() {
  vec3 p = position;
  float t = uTime * aSeed.y;
  // deriva lenta en 3D: suma de senos con fases propias (barato y sin repetición visible)
  p.x += sin(t * 0.37 + aSeed.x * 6.283) * 1.4 + sin(t * 1.13 + aSeed.z * 9.1) * 0.35;
  p.z += cos(t * 0.31 + aSeed.w * 6.283) * 1.4 + sin(t * 0.97 + aSeed.x * 7.7) * 0.35;
  p.y += sin(t * 0.53 + aSeed.z * 6.283) * 0.45 + sin(t * 1.7 + aSeed.w * 5.3) * 0.12;
  // parpadeo: destello corto cada 2,5-6 s, con un resto de brillo tenue
  float period = 2.5 + aSeed.z * 3.5;
  float c = fract(uTime / period + aSeed.x);
  float flash = smoothstep(0.0, 0.06, c) * (1.0 - smoothstep(0.1, 0.32, c));
  float glow = 0.12 + 0.88 * flash;
  float fade = 1.0 - smoothstep(uFar * 0.75, uFar, distance(p.xz, uCenter.xz));
  vA = glow * uNight * fade;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA < 0.01 ? 0.0 : clamp(uSize * (0.55 + 0.45 * flash) * uScale / -mv.z, 3.0, 56.0);
}`;
const frag = /* glsl */`
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float core = 1.0 - d;
  float a = (core * core * 0.9 + pow(core, 6.0) * 1.6) * vA;
  vec3 col = mix(vec3(0.62, 1.0, 0.28), vec3(1.0, 1.0, 0.75), pow(core, 6.0));
  gl_FragColor = vec4(col, a);
}`;

/** Posiciones de los enjambres (deterministas). */
function swarms() {
  const r = seededRandom(90210);
  const out: { x: number; z: number; n: number; rad: number; water?: boolean }[] = [];
  const free = (x: number, z: number) => { const [a, b] = resolveCollisions(x, z, 0.6); return Math.hypot(a - x, b - z) < 0.01; };
  // parques: 4 enjambres en cada uno, lejos del elemento central y dentro del seto
  for (const p of PARKS) for (let k = 0, tries = 0; k < 4 && tries < 200; tries++) {
    const x = p.x + (r() * 2 - 1) * 9, z = p.z + (r() * 2 - 1) * 9;
    if (Math.hypot(x - p.x, z - p.z) < 5 || !free(x, z)) continue;
    out.push({ x, z, n: 9, rad: 3 }); k++;
  }
  // lago: orilla (entre los juncos) y un poco sobre el agua junto a ella
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + r() * 0.3, rr = LAKE.r + (k % 3 === 0 ? -4 : 1 + r() * 5);
    const x = LAKE.x + Math.cos(a) * rr, z = LAKE.z + Math.sin(a) * rr;
    if (!inWater(x, z) && !free(x, z)) continue;
    out.push({ x, z, n: 12, rad: 4, water: inWater(x, z) });
  }
  // fuera de la muralla: bordes del bosque (cerca de árboles pero en claro) y prados
  const nearTree = (x: number, z: number) => { let m = 1e9; for (const t of TREES) { const d = (t.x - x) ** 2 + (t.z - z) ** 2; if (d < m) m = d; } return Math.sqrt(m); };
  for (let i = 0, n = 0; i < 4000 && n < 46; i++) {
    const x = (r() * 2 - 1) * (WORLD_HALF - 6), z = (r() * 2 - 1) * (WORLD_HALF - 6);
    if (Math.hypot(x, z) < CITY_R + 14 || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 8) continue;
    if (Math.hypot(x - DRAGON_LAIR.x, z - DRAGON_LAIR.z) < DRAGON_LAIR.r + 10) continue; // la guarida quemada, sin vida
    if (!free(x, z)) continue;
    const meadow = FIELDS.some(f => x > f.x0 - 4 && x < f.x1 + 4 && z > f.z0 - 4 && z < f.z1 + 4);
    const dt = nearTree(x, z);
    if (!meadow && (dt < 2.5 || dt > 9)) continue; // borde del bosque: ni dentro de la espesura ni en campo abierto
    out.push({ x, z, n: 10, rad: 5 }); n++;
  }
  return out;
}

export function createFireflies(scene: THREE.Scene) {
  const r = seededRandom(4711);
  const pos: number[] = [], seed: number[] = [];
  for (const s of swarms()) for (let i = 0; i < s.n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * s.rad;
    pos.push(s.x + Math.cos(a) * d, (s.water ? 0.4 : 0.35) + r() * 2.0, s.z + Math.sin(a) * d);
    seed.push(r(), 0.6 + r() * 0.8, r(), r());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 4));
  const uniforms = {
    uTime: { value: 0 }, uNight: { value: 0 }, uScale: { value: 600 }, uSize: { value: 0.75 }, uFar: { value: MAX_DIST },
    uCenter: { value: new THREE.Vector3() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: vert, fragmentShader: frag,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.renderOrder = 4; points.visible = false;
  scene.add(points);

  return {
    count: pos.length / 3,
    /** `center`: el jugador (o la cámara); `night`: 0 de día, 1 de noche (sky.night). */
    update(t: number, camera: THREE.PerspectiveCamera, center: THREE.Vector3, night: number) {
      const k = THREE.MathUtils.smoothstep(night, 0.35, 0.95); // salen ya con farolas encendidas y se van antes de que se apaguen
      points.visible = k > 0.01;
      if (!points.visible) return;
      uniforms.uTime.value = t; uniforms.uNight.value = k; uniforms.uCenter.value.copy(center);
      uniforms.uScale.value = (innerHeight * Math.min(devicePixelRatio, 2)) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    },
  };
}
