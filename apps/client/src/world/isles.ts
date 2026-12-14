import * as THREE from "three";
import { holeable } from "./stencil";
import { snowable } from "./snowCover";
import {
  BEACH_PALMS, CAPITAL_PLANTS, FISH_STALLS, ISLES, ISLES_REGION_X, ISLE_PALMS, LIGHTHOUSE, MOORED_BOATS, OCEAN_R, PORT, PORT_ANCHOR, PORT_CRANES, PORT_DECKS, PORT_LAMPS,
  PORT_NAME, PORT_PALMS, PORT_PLAZA, SHIPYARD, WRECK, seaDist,
} from "@mmorpg/shared";
import { Merge, WARM, archGeo, hash2, noiseTexture, rng, textSprite } from "./kit";
import { buildPortCity, type PortCity } from "./portCity";
import { buildIsleLand, type IsleLand } from "./isleLand";
import { createBoat, type BoatModel } from "../models/boats";
import type { Lake } from "./lake";

// Aldamar (datos en shared/isles.ts): el mar con su shader (olas, profundidad según la costa, espuma y ondas), las
// tierras con playa y prado, Puerto Escama (calles, casas encaladas, la Lonja y los muelles sobre pilotes), el faro, el
// pecio y las palmeras. El bosque del interior y las rocas los dibuja lobby.ts (están en TREES y ROCKS).
// Se construye la primera vez que la cámara se acerca a la región (al cruzar el portal: lo tapa el fundido).
// La distancia a la costa se precalcula en una textura que usan el mar (profundidad, espuma, recorte) y el suelo (arena).

const SPAN = 1500, TEX = 1024, D0 = -20, DR = 110; // textura de costa: SPAN m de lado; distancia codificada en [D0, D0 + DR]
const X0 = ISLES.x - SPAN / 2, Z0 = ISLES.z - SPAN / 2;
const MAX_RIP = 16;

function coastTexture() {
  const data = new Uint8Array(TEX * TEX), k = SPAN / TEX;
  for (let j = 0; j < TEX; j++) for (let i = 0; i < TEX; i++) {
    const d = seaDist(X0 + (i + 0.5) * k, Z0 + (j + 0.5) * k);
    data[j * TEX + i] = Math.round(THREE.MathUtils.clamp((d - D0) / DR, 0, 1) * 255);
  }
  const t = new THREE.DataTexture(data, TEX, TEX, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
const GLSL_NOISE = /* glsl */`
float ih21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ivn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ih21(i), ih21(i + vec2(1, 0)), f.x), mix(ih21(i + vec2(0, 1)), ih21(i + vec2(1, 1)), f.x), f.y); }
float coastD(vec2 w) { return texture2D(uCoast, (w - uOrigin) / ${SPAN.toFixed(1)}).r * ${DR.toFixed(1)} + ${D0.toFixed(1)}; }`;

const seaVert = /* glsl */`
varying vec3 vW;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;
  vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const seaFrag = /* glsl */`
uniform float uTime;
uniform vec2 uOrigin;
uniform sampler2D uCoast;
uniform vec3 uSunDir, uSunCol, uAmb, uHor, uSky, uShallow, uDeep, uAbyss;
uniform vec4 uRip[${MAX_RIP}];
varying vec3 vW;
#include <common>
#include <fog_pars_fragment>
${GLSL_NOISE}
vec2 slope(vec2 p, float t, float k) {
  vec2 g = vec2(0.0);
  g += vec2(0.80, 0.60) * cos(dot(p, vec2(0.80, 0.60)) * 0.35 + t * 0.9) * 0.07 * k;
  g += vec2(-0.60, 0.80) * cos(dot(p, vec2(-0.60, 0.80)) * 0.62 + t * 1.1) * 0.05 * k;
  g += vec2(0.96, -0.28) * cos(dot(p, vec2(0.96, -0.28)) * 1.30 + t * 1.6) * 0.03;
  g += vec2(-0.30, -0.95) * cos(dot(p, vec2(-0.30, -0.95)) * 2.70 + t * 2.2) * 0.018;
  float e = 0.15; vec2 q = p * 0.9 + vec2(t * 0.22, -t * 0.15);
  g += vec2(ivn(q + vec2(e, 0.0)) - ivn(q - vec2(e, 0.0)), ivn(q + vec2(0.0, e)) - ivn(q - vec2(0.0, e))) * 0.12;
  return g;
}
void main() {
  vec2 p = vW.xz;
  float d = coastD(p);                                   // metros hasta la costa (negativo: tierra)
  if (d < -0.35) discard;
  float far = smoothstep(${(OCEAN_R - 40).toFixed(1)}, ${(OCEAN_R + 120).toFixed(1)}, length(p - vec2(${ISLES.x.toFixed(1)}, ${ISLES.z.toFixed(1)})));
  vec2 g = slope(p, uTime, 1.0 + far * 1.5) * smoothstep(-0.3, 3.0, d);
  float ring = 0.0;
  for (int i = 0; i < ${MAX_RIP}; i++) {
    vec4 r = uRip[i]; float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 4.0) continue;
    vec2 dd = p - r.xy; float L = length(dd) + 1e-4, rad = 0.4 + age * 1.9, k = (L - rad) * 3.2;
    float env = exp(-k * k) * (1.0 - age * 0.25) * r.w * smoothstep(0.0, 0.25, age + 0.1);
    float w = sin((L - rad) * 9.0);
    g += dd / L * w * env * 0.30; ring += env * (0.5 + 0.5 * w);
  }
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(cameraPosition - vW);
  float nv = max(dot(n, V), 0.0);
  float dk = d + (ivn(p * 0.08) - 0.5) * 6.0;
  vec3 body = mix(uShallow, uDeep, smoothstep(0.5, 22.0, dk));
  body = mix(body, uAbyss, smoothstep(40.0, 90.0, dk) * 0.85 + far * 0.15);
  vec3 col = body * (uAmb + uSunCol * 0.18 * max(n.y, 0.0));
  vec3 R = reflect(-V, n);
  vec3 refl = mix(uHor, uSky, smoothstep(0.0, 0.7, R.y));
  float fres = 0.08 + 0.85 * pow(1.0 - nv, 3.0);
  col = mix(col, refl, fres);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(n, H), 0.0), 160.0) * 1.7 + pow(max(dot(n, H), 0.0), 16.0) * 0.06;
  float spark = smoothstep(0.8, 1.0, ivn(p * 1.9 + vec2(uTime * 0.5, uTime * 0.3))) * smoothstep(0.55, 1.0, max(dot(n, H), 0.0));
  col += uSunCol * (spec + spark * 0.5) * (0.4 + 0.6 * smoothstep(0.0, 0.5, uSunDir.y));
  col += refl * ring * 0.22;
  // espuma: rompiente que va y viene en la orilla y crestas sueltas mar adentro
  float lap = 0.9 + 0.7 * sin(uTime * 0.8 + p.x * 0.05 + p.y * 0.07) + (ivn(p * 0.6 + uTime * 0.12) - 0.5) * 1.2;
  float foam = smoothstep(lap + 0.8, lap - 0.2, d) * (0.55 + 0.45 * ivn(p * 2.2 - uTime * 0.3));
  foam += smoothstep(0.9, 0.98, ivn(p * 0.21 + vec2(uTime * 0.05, 0.0))) * smoothstep(0.72, 0.95, ivn(p * 4.5 + uTime * 0.7)) * 0.3 * smoothstep(8.0, 30.0, d);
  vec3 foamCol = (uAmb + uSunCol * 0.12) * vec3(0.95, 1.0, 1.0);
  col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * 0.85);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface Isles extends Lake { readonly built: boolean }

export function createIsles(scene: THREE.Scene, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight): Isles {
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  const rip = Array.from({ length: MAX_RIP }, () => new THREE.Vector4(0, 0, -99, 0));
  const U = {
    uTime: { value: 0 }, uOrigin: { value: new THREE.Vector2(X0, Z0) }, uCoast: { value: null as THREE.Texture | null },
    uSunDir: { value: new THREE.Vector3(0.4, 0.9, 0.2) }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() },
    uHor: { value: new THREE.Color() }, uSky: { value: new THREE.Color() },
    uShallow: { value: new THREE.Color(0x3fd0c4) }, uDeep: { value: new THREE.Color(0x1a6aa8) }, uAbyss: { value: new THREE.Color(0x0d3768) }, uRip: { value: rip },
  };
  let ripN = 0, built = false, lights: THREE.Group | null = null, city: PortCity | null = null, land: IsleLand | null = null;
  const moored: BoatModel[] = [];
  const beams: THREE.Mesh[] = [];

  function build() {
    built = true;
    const coast = coastTexture(); U.uCoast.value = coast;
    // ---- Mar ----
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: Object.assign(U, THREE.UniformsUtils.clone(THREE.UniformsLib.fog)), vertexShader: seaVert, fragmentShader: seaFrag, fog: true,
    }));
    sea.position.set(ISLES.x, 0.06, ISLES.z); sea.frustumCulled = false; sea.renderOrder = 0.06; root.add(sea);
    // ---- Tierra: arena junto al agua, prado con matices hacia dentro ----
    const groundMat = holeable(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }));
    groundMat.onBeforeCompile = sh => {
      sh.uniforms.uCoast = { value: coast }; sh.uniforms.uOrigin = U.uOrigin;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vWp;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vWp;\nuniform sampler2D uCoast;\nuniform vec2 uOrigin;\n${GLSL_NOISE}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
        float d = coastD(vWp), n = ivn(vWp * 0.09) * 0.6 + ivn(vWp * 0.5) * 0.4;
        vec3 wet = vec3(0.62, 0.54, 0.38), sand = vec3(0.86, 0.78, 0.56), grass = mix(vec3(0.09, 0.21, 0.05), vec3(0.16, 0.30, 0.07), n), dune = vec3(0.5, 0.47, 0.24); // prado en lineal (como el de Valdoria)
        vec3 c = mix(wet, sand, smoothstep(-0.6, -2.2, d));
        c = mix(c, dune, smoothstep(-5.0 - n * 3.0, -8.0 - n * 3.0, d));
        c = mix(c, grass, smoothstep(-8.0 - n * 4.0, -13.0 - n * 4.0, d));
        c *= 0.9 + ivn(vWp * 1.7) * 0.18;
        diffuseColor.rgb *= c;`);
    };
    snowable(groundMat);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(SPAN, SPAN).rotateX(-Math.PI / 2), groundMat);
    ground.position.set(ISLES.x, 0, ISLES.z); ground.receiveShadow = true; root.add(ground);

    buildPort(root);
    city = buildPortCity(root); land = buildIsleLand(root);
    // ---- Faro ----
    {
      const M = new Merge(), g = new Merge(), L = LIGHTHOUSE;
      for (let k = 0; k < 6; k++) M.cyl("solid", L.r * (1 - (k + 1) * 0.045), L.r * (1 - k * 0.045), L.h / 6, 16, L.x, (k * L.h) / 6, L.z, k % 2 ? 0xb3332e : 0xf2eee4);
      M.cyl("solid", L.r + 0.6, L.r + 0.6, 0.4, 16, L.x, L.h, L.z, 0x3a3a3a);
      M.cyl("solid", L.r * 0.55, L.r * 0.55, 2.4, 10, L.x, L.h + 0.4, L.z, 0x2a2a2a);
      g.cyl("glow", L.r * 0.5, L.r * 0.5, 1.8, 10, L.x, L.h + 0.7, L.z, 0xfff0b0);
      const roof = new THREE.ConeGeometry(L.r * 0.8, 2.2, 10); roof.translate(0, 1.1, 0); M.put("solid", roof, 0xb3332e, L.x, L.h + 2.8, L.z);
      M.cyl("solid", L.r + 2, L.r + 2.4, 0.45, 16, L.x, 0, L.z, 0x9a9488); // basamento
      const door = archGeo(1.2, 2.2, 0.2); M.put("solid", door, 0x3a2616, L.x, 0.6, L.z + L.r * 1.01);
      M.build(root); g.build(root, false);
      for (let k = 0; k < 2; k++) { // haz giratorio
        const cone = new THREE.ConeGeometry(4, 60, 16, 1, true); cone.translate(0, -30, 0); cone.rotateZ(Math.PI / 2);
        const beam = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
        beam.position.set(L.x, L.h + 1.6, L.z); beam.rotation.y = k * Math.PI; root.add(beam); beams.push(beam);
      }
    }
    // ---- Pecio del Islote del Naufragio: casco escorado y mástil caído ----
    {
      const wreck = createBoat("carrack"); wreck.group.position.set(WRECK.x, -0.6, WRECK.z); wreck.group.rotation.set(0.05, WRECK.ry + Math.PI / 2, 0.42);
      wreck.group.traverse(o => { if (o instanceof THREE.Mesh && o.geometry.type === "PlaneGeometry") o.visible = false; }); // sin velas
      root.add(wreck.group);
    }
    // ---- Palmeras ----
    palms(root, [...ISLE_PALMS, ...BEACH_PALMS, ...PORT_PALMS.map(p => ({ ...p, ry: hash2(p.x, p.z) * 6.28 })), ...CAPITAL_PLANTS.filter(p => p.kind === "palm").map(p => ({ x: p.x, z: p.z, s: p.s, ry: hash2(p.z, p.x) * 6.28 }))]);
    // ---- Barcas amarradas ----
    for (const b of MOORED_BOATS) {
      const m = createBoat(b.kind === 2 ? "sailboat" : b.kind === 1 ? "rowboat" : "skiff");
      m.group.position.set(b.x, 0, b.z); m.group.rotation.y = b.ry; root.add(m.group); moored.push(m);
    }
    lights = root;
  }

  const ambC = new THREE.Color(), skyC = new THREE.Color();
  const api: Isles = {
    get built() { return built; },
    ripple(x, z, amp = 1) { rip[ripN]!.set(x, z, U.uTime.value, amp); ripN = (ripN + 1) % MAX_RIP; },
    tone: new THREE.Color(1, 1, 1),
    level: t => 0.06 + Math.sin(t * 1.1) * 0.015,
    update(dt, t, focus, lightDir) {
      const near = focus.x > ISLES_REGION_X - 200;
      if (near && !built) build();
      root.visible = near;
      if (!near) return;
      U.uTime.value = t;
      const hi = THREE.MathUtils.clamp(hemi.intensity / 1.3, 0, 1);
      U.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity * 0.5);
      ambC.copy(hemi.color).multiplyScalar(0.5 * hemi.intensity); U.uAmb.value.copy(ambC);
      const fogC = scene.fog ? (scene.fog as THREE.Fog).color : hemi.color;
      U.uHor.value.copy(fogC); skyC.copy(hemi.color).multiplyScalar(0.8 * hi * hi); U.uSky.value.copy(skyC);
      if (lightDir) U.uSunDir.value.copy(lightDir);
      api.tone.copy(ambC).multiplyScalar(2.2).addScalar(0.05);
      for (const m of moored) if (Math.abs(m.group.position.x - focus.x) < 90 && Math.abs(m.group.position.z - focus.z) < 90) m.update(dt, t, 0);
      city?.update(t, focus); land?.update(t, focus); city?.setNight(THREE.MathUtils.clamp((0.75 - hi) / 0.4, 0, 1));
      beams.forEach((b, i) => { b.rotation.y = t * 0.6 + i * Math.PI; });
      void lights;
    },
  };
  return api;
}

// ---------------- Puerto Escama ----------------
function buildPort(root: THREE.Group) {
  const M = new Merge(), glow = new Merge(), PX = PORT.x;
  const PLANK = 0x8a6a46, PLANK_D = 0x5e452c, PILE = 0x3e2e1e, WHITE = 0xf0ece2, STONE_P = 0xb9b2a2;
  // tablados: tablas en franjas, vigas de borde y pilotes que bajan al agua
  const deckMat = new THREE.MeshStandardMaterial({ map: noiseTexture(0x8a6a46, 0.22, { lines: 10, repeat: 1, seed: 71 }), roughness: 0.95 });
  for (const r of PORT_DECKS) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const mat = deckMat.clone(); mat.map = deckMat.map!.clone(); mat.map.needsUpdate = true; mat.map.repeat.set(w / 3, d / 3);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), mat); top.position.set(cx, -0.06, cz); top.receiveShadow = true; top.castShadow = true; root.add(top);
    for (const s of [-1, 1]) { M.box("solid", w + 0.2, 0.25, 0.3, cx, 0.0, cz + s * d / 2, PLANK_D); M.box("solid", 0.3, 0.25, d + 0.2, cx + s * w / 2, 0.0, cz, PLANK_D); }
    for (let x = r.x0 + 0.3; x <= r.x1; x += 3.2) for (const z of [r.z0 + 0.3, r.z1 - 0.3]) M.cyl("solid", 0.18, 0.22, 1.2, 6, x, -1.1, z, PILE);
    for (let x = r.x0 + 1.5; x < r.x1; x += 6) for (const z of [r.z0 + 0.25, r.z1 - 0.25]) if (w > 8 || d > 8) M.cyl("solid", 0.16, 0.2, 0.45, 8, x, 0.08, z, 0x2a2420); // norays
  }
  // plaza del Ancla (enlosada) y calle mayor
  const paveMat = new THREE.MeshStandardMaterial({ map: noiseTexture(STONE_P, 0.2, { lines: 6, repeat: 6, seed: 72 }), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(PORT_PLAZA.r + 1, 40).rotateX(-Math.PI / 2), paveMat); plaza.position.set(PORT_PLAZA.x, 0.03, PORT_PLAZA.z); plaza.receiveShadow = true; root.add(plaza);
  const streetMat = paveMat.clone(); streetMat.map = paveMat.map!.clone(); streetMat.map.needsUpdate = true; streetMat.map.repeat.set(16, 2);
  const street = new THREE.Mesh(new THREE.PlaneGeometry(64, 8).rotateX(-Math.PI / 2), streetMat); street.position.set(PX - 44, 0.025, 0); street.receiveShadow = true; root.add(street);
  for (const sd of [-1, 1]) { const s2 = new THREE.Mesh(new THREE.PlaneGeometry(56, 5).rotateX(-Math.PI / 2), streetMat); s2.position.set(PX - 38, 0.025, sd * 22); s2.receiveShadow = true; root.add(s2); }
  // el ancla gigante de la plaza
  {
    const A = PORT_ANCHOR, IRON = 0x3a3e44;
    M.cyl("solid", A.r, A.r + 0.3, 0.6, 14, A.x, 0, A.z, 0x8f887a);
    M.box("solid", 0.45, 4.6, 0.45, A.x, 2.9, A.z, IRON);
    M.box("solid", 2.4, 0.35, 0.4, A.x, 4.6, A.z, IRON);
    const ring = new THREE.TorusGeometry(0.45, 0.1, 6, 16); M.put("solid", ring, IRON, A.x, 5.5, A.z);
    const arm = new THREE.TorusGeometry(1.5, 0.2, 6, 20, Math.PI); arm.rotateZ(Math.PI); M.put("solid", arm, IRON, A.x, 2.2, A.z);
    for (const s of [-1, 1]) M.cone("solid", 0.35, 0.7, 4, A.x + s * 1.5, 2.0, A.z, IRON);
  }
  // las casas, la muralla y el resto de la ciudad los dibuja portCity.ts
  const r = rng(808);
  // la Lonja: puestos de pescado con toldo
  for (const [i, f] of FISH_STALLS.entries()) {
    M.box("solid", f.d, 1, f.w, f.x, 0.5, f.z, PLANK_D);
    M.box("solid", f.d + 0.1, 0.12, f.w + 0.1, f.x, 1.02, f.z, 0xdfe8ea); // hielo
    for (let k = 0; k < 7; k++) M.put("solid", new THREE.SphereGeometry(0.16, 6, 4), [0x9aa8b0, 0xc9a24a, 0x7a8a9a, 0xb06a5a][(k + i) % 4]!, f.x + (r() - 0.5) * (f.d - 0.4), 1.12, f.z + (k / 6 - 0.5) * (f.w - 0.5), r() * 6, 0, 0, 1.8, 0.6, 0.7);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.box("solid", 0.08, 2.4, 0.08, f.x + sx * (f.d / 2 - 0.05), 1.2, f.z + sz * (f.w / 2 - 0.05), PILE);
    M.box("solid", f.d + 0.5, 0.06, f.w + 0.4, f.x, 2.45, f.z, i % 2 ? 0x2f6f8f : 0xe8e1d0, 0, 0, i % 2 ? 0.12 : -0.12); // toldo
  }
  const lonja = textSprite("La Lonja", "#bfe6ff", 0.8); lonja.position.set(PX + 20, 4.2, 0); root.add(lonja);
  const portSign = textSprite(PORT_NAME, "#ffe9a0", 1); portSign.position.set(PORT_PLAZA.x, 7.6, PORT_PLAZA.z); root.add(portSign);
  // grúas de carga
  for (const k of PORT_CRANES) {
    M.cyl("solid", 0.5, 0.7, 0.6, 8, k.x, 0, k.z, PILE); M.cyl("solid", 0.22, 0.28, 8, 8, k.x, 0.6, k.z, PLANK_D);
    M.box("solid", 5.5, 0.25, 0.25, k.x + 2.2, 8.2, k.z, PLANK_D, 0, 0, -0.18);
    M.box("solid", 0.03, 3.2, 0.03, k.x + 4.6, 6.2, k.z, 0xb59a6a);
    M.box("solid", 1, 0.8, 1, k.x + 4.6, 4.2, k.z, 0x9a7a4a);
  }
  // barriles, redes y cajas en el malecón (pequeños, junto al borde: no estorban)
  for (let i = 0; i < 26; i++) {
    const z = -44 + r() * 88; if (Math.abs(z) < 16) continue;
    const x = PX + 9 - r() * 1.2;
    if (r() < 0.5) M.cyl("solid", 0.32, 0.32, 0.4, 8, x, 0.05, z, 0x7a5634); else M.box("solid", 0.5, 0.35, 0.5, x, 0.22, z, 0x9a7a4a, r());
  }
  // farolas
  for (const l of PORT_LAMPS) {
    M.cyl("solid", 0.08, 0.1, 3.2, 6, l.x, 0, l.z, 0x2e2c2b);
    M.box("solid", 0.36, 0.5, 0.36, l.x, 3.4, l.z, 0x2e2c2b);
    glow.box("glow", 0.26, 0.36, 0.26, l.x, 3.4, l.z, WARM);
  }
  // grada del carpintero: casco a medio hacer con sus costillas
  {
    const S = SHIPYARD;
    M.box("solid", S.len, 0.25, 1.2, S.x, 0.3, S.z, PLANK_D);
    for (let k = 0; k < 9; k++) {
      const x = S.x - S.len / 2 + 0.6 + k * ((S.len - 1.2) / 8), w = S.w * Math.sin(Math.PI * (0.15 + 0.7 * (k / 8)));
      const rib = new THREE.TorusGeometry(w / 2, 0.08, 4, 12, Math.PI); rib.rotateZ(Math.PI); rib.rotateY(Math.PI / 2);
      M.put("solid", rib, 0x9a7a52, x, 1.9, S.z);
    }
    M.box("solid", S.len, 0.15, 0.15, S.x, 1.9 + 0.02, S.z, PLANK_D);
  }
  M.build(root); glow.build(root, false);
}

function palms(root: THREE.Group, list: { x: number; z: number; s: number; ry: number }[]) {
  if (!list.length) return;
  // tronco curvo en tramos y siete hojas largas (planos doblados); todo instanciado
  const trunkParts: THREE.BufferGeometry[] = [];
  const segs = 7, H = 6.2;
  for (let i = 0; i < segs; i++) {
    const y0 = (i / segs) * H, h = H / segs, k = i / segs;
    const g = new THREE.CylinderGeometry(0.17 - k * 0.06, 0.2 - k * 0.06, h * 1.05, 7); g.translate(Math.pow(k, 2) * 1.3, y0 + h / 2, 0);
    trunkParts.push(g.toNonIndexed());
  }
  const trunk = mergeParts(trunkParts);
  const leafParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.PlaneGeometry(0.75, 3.4, 1, 6), p = g.attributes.position!;
    for (let v = 0; v < p.count; v++) { const y = p.getY(v) + 1.7, x = p.getX(v) * (1 - (y / 3.4) * 0.8); p.setXYZ(v, x, -0.12 * y * y, y); }
    g.rotateY((i / 8) * Math.PI * 2); g.translate(1.3, H, 0);
    leafParts.push(g.toNonIndexed());
  }
  const leaves = mergeParts(leafParts);
  const n = list.length, o = new THREE.Object3D(), c = new THREE.Color();
  const tm = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x8a6f4e, roughness: 1, flatShading: true }), n);
  const lm = new THREE.InstancedMesh(leaves, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }), n);
  list.forEach((p, i) => {
    o.position.set(p.x, 0, p.z); o.rotation.set(0, p.ry, 0); o.scale.setScalar(p.s); o.updateMatrix();
    tm.setMatrixAt(i, o.matrix); lm.setMatrixAt(i, o.matrix); lm.setColorAt(i, c.setHSL(0.27 + Math.sin(i * 7.1) * 0.03, 0.55, 0.3 + Math.sin(i * 3.3) * 0.05));
  });
  for (const m of [tm, lm]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; root.add(m); }
}
function mergeParts(parts: THREE.BufferGeometry[]) {
  const n = parts.reduce((a, g) => a + g.attributes.position!.count, 0), pos = new Float32Array(n * 3); let o = 0;
  for (const g of parts) { pos.set(g.attributes.position!.array as Float32Array, o); o += g.attributes.position!.count * 3; g.dispose(); }
  const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.computeVertexNormals();
  return out;
}
