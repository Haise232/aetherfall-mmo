import * as THREE from "three";
import { PORTAL_DAIS, TRAVEL_GATES } from "@mmorpg/shared";
import { Merge, STONE_D, STONE_L, archGeo, textSprite } from "./kit";

// Los portales de viaje de TRAVEL_GATES (los de la Sala de los Portales del castillo y los de vuelta en Forjahonda y
// Puerto Escama) y el orrery del estrado de la sala. Datos en shared/travel.ts y shared/castleRooms.ts; la sala
// (muros, suelo rúnico y muebles) la dibuja world/castleRooms.ts.
// Sin luces reales: la sala usa una de las luces de interior de lobby.ts; el brillo es de materiales básicos y aditivos.

const GOLD = 0xd9b13b;

const portalVert = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const portalFrag = /* glsl */`
uniform float uTime; uniform vec3 uCol;
varying vec2 vUv;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vUv * 2.0 - 1.0; p.x *= 1.25;
  float r = length(p), a = atan(p.y, p.x);
  if (r > 1.0) discard;
  float sw = a + r * 3.5 - uTime * 1.6;                                   // remolino
  float n = vn(vec2(sw * 2.0, r * 4.0 - uTime * 0.8)) * 0.6 + vn(vec2(sw * 5.0, r * 9.0 + uTime)) * 0.4;
  float core = smoothstep(0.55, 0.0, r);
  float rim = smoothstep(0.72, 0.98, r) * smoothstep(1.0, 0.94, r);
  vec3 col = uCol * (0.35 + n * 0.9) + vec3(1.0) * core * 0.55 + uCol * rim * 1.6;
  float alpha = clamp(0.55 + n * 0.35 + core * 0.4 + rim, 0.0, 1.0) * smoothstep(1.0, 0.96, r);
  gl_FragColor = vec4(col, alpha);
}`;

/** Textura del círculo arcano del suelo de la sala. */
export function runeTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d")!, m = 256;
  g.fillStyle = "#2a2c45"; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${60 + Math.random() * 30},${60 + Math.random() * 30},${90 + Math.random() * 40},.35)`; g.fillRect(Math.random() * 512, Math.random() * 512, 8 + Math.random() * 30, 8 + Math.random() * 30); }
  g.strokeStyle = "#a9c2ff"; g.shadowColor = "#7fa0ff"; g.shadowBlur = 8;
  for (const [r, w] of [[236, 6], [214, 3], [150, 4], [96, 3]] as const) { g.lineWidth = w; g.beginPath(); g.arc(m, m, r, 0, 7); g.stroke(); }
  g.lineWidth = 3; g.beginPath();
  for (let k = 0; k <= 7; k++) { const a = (k / 7) * Math.PI * 2 * 3 - Math.PI / 2; const x = m + Math.cos(a) * 214, y = m + Math.sin(a) * 214; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
  g.font = "bold 22px serif"; g.fillStyle = "#c8d6ff"; g.textAlign = "center"; g.textBaseline = "middle";
  const glyphs = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; g.save(); g.translate(m + Math.cos(a) * 182, m + Math.sin(a) * 182); g.rotate(a + Math.PI / 2); g.fillText(glyphs[k % glyphs.length]!, 0, 0); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export interface Portals { update(dt: number, t: number, cam: THREE.Vector3): void }

export function createPortals(scene: THREE.Scene): Portals {
  const root = new THREE.Group(); scene.add(root);
  // orrery: anillos que giran sobre el estrado de la Sala de los Portales
  const orrery = new THREE.Group(); orrery.position.set(PORTAL_DAIS.x, 2.6, PORTAL_DAIS.z); root.add(orrery);
  const gold = new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.7, roughness: 0.35 });
  const rings = [0.9, 0.7, 0.5].map((r, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 6, 40), gold); m.rotation.x = i * 0.9; orrery.add(m); return m; });
  orrery.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshBasicMaterial({ color: 0xbfd4ff })));
  const planets = [0x9b2f3d, 0x3d6fa8, 0x4f8a4c].map((c, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: c })); rings[i]!.add(m); m.position.x = [0.9, 0.7, 0.5][i]!; return m; });
  void planets;

  // ---- Portales (los de la sala del castillo y los de vuelta) ----
  const mats: THREE.ShaderMaterial[] = [];
  const halo: number[] = [], hc: number[] = [], tc = new THREE.Color();
  const PM = new Merge();
  for (const g of TRAVEL_GATES) {
    if (g.kind !== "portal") continue;
    const sx = Math.cos(g.ry), sz = -Math.sin(g.ry), fx = Math.sin(g.ry), fz = Math.cos(g.ry);
    const w = g.hw * 2 + 0.4, h = 3.6, y0 = (g.y ?? 0) + 0.35;
    // marco: base escalonada, postes, arco y una losa detrás (como en las colisiones)
    PM.box("solid", w + 1.6, 0.35, 1.6, g.x - fx * 0.1, y0 - 0.18, g.z - fz * 0.1, STONE_D, g.ry);
    for (const k of [-1, 1]) {
      const px = g.x + sx * k * (g.hw + 0.45), pz = g.z + sz * k * (g.hw + 0.45);
      PM.cyl("solid", 0.3, 0.38, h + 0.4, 8, px, y0, pz, STONE_L);
      PM.cone("solid", 0.42, 0.7, 8, px, y0 + h + 0.4, pz, GOLD);
    }
    PM.put("solid", archGeo(w + 0.5, 1.4, 0.7), STONE_L, g.x, y0 + h - 0.5, g.z, g.ry);
    PM.box("solid", w + 0.6, h + 0.6, 0.35, g.x - fx * 0.45, y0 - 0.35 + (h + 0.6) / 2, g.z - fz * 0.45, STONE_D, g.ry);
    // superficie del portal
    const mat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: Math.random() * 10 }, uCol: { value: new THREE.Color(g.color) } }, vertexShader: portalVert, fragmentShader: portalFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    mats.push(mat);
    const disc = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.3, h - 0.1), mat);
    disc.position.set(g.x - fx * 0.15, y0 + h / 2, g.z - fz * 0.15); disc.rotation.y = g.ry; disc.renderOrder = 8; root.add(disc);
    // rótulo con el destino
    const lab = textSprite(g.to.replace(/^la Sala de los Portales de /, ""), "#" + tc.set(g.color).lerp(new THREE.Color(0xffffff), 0.45).getHexString(), 0.75);
    lab.position.set(g.x, y0 + h + 1.6, g.z); root.add(lab);
    tc.set(g.color); halo.push(g.x + fx * 0.2, y0 + h / 2, g.z + fz * 0.2); hc.push(tc.r, tc.g, tc.b);
  }
  PM.build(root);
  const hg = new THREE.BufferGeometry(); hg.setAttribute("position", new THREE.Float32BufferAttribute(halo, 3)); hg.setAttribute("color", new THREE.Float32BufferAttribute(hc, 3));
  const c = document.createElement("canvas"); c.width = c.height = 64; { const g2 = c.getContext("2d")!, gr = g2.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, "rgba(255,255,255,.9)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g2.fillStyle = gr; g2.fillRect(0, 0, 64, 64); }
  root.add(new THREE.Points(hg, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), size: 7, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 })));

  return {
    update(dt, t) {
      for (const m of mats) m.uniforms.uTime!.value += dt;
      rings.forEach((r, i) => { r.rotation.y = t * (0.4 + i * 0.25); r.rotation.z = t * 0.15 * (i - 1); });
      orrery.position.y = 2.6 + Math.sin(t * 1.3) * 0.06;
    },
  };
}
