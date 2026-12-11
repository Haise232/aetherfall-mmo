import * as THREE from "three";
import { ELEMENTS, FX_BURN, FX_SLOW, type ElementId, type SkillDef } from "@mmorpg/shared";

// Efectos vistosos de las habilidades según su elemento (fuego, escarcha, rayo, arcano, luz, sombra y físico).
// Solo presentación: no toca posiciones de red ni el juego. Todo sale de pools fijos creados al arrancar:
//  - dos bolsas de partículas (aditiva para fuego/chispas/destellos y normal para humo y niebla): 2 draw calls como mucho;
//  - placas con un único shader polar (círculo mágico, onda de fuego o de choque, anillo de hielo, sol con rayos, tajo,
//    sombra de meteoro y orbes/destellos de cara a la cámara): un draw call por placa visible;
//  - rayos quebrados (cintas que miran a la cámara, el ruido se rehace cada 50 ms), cristales de hielo (un InstancedMesh)
//    y envolturas de estado (quemándose / helado) para las criaturas.
// Sin luces reales: cada PointLight visible cuesta mucho (ver AGENTS.md, «Cielo»); los destellos son placas aditivas.

const TAU = Math.PI * 2;
const rnd = (a: number) => (Math.random() - 0.5) * a;
const ease = (k: number) => 1 - (1 - k) * (1 - k);
const col = (el: ElementId) => ELEMENTS[el].color;

// ---- Partículas ----
const PART_VS = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uScale; varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aAlpha > 0.0 ? aSize * uScale / max(0.1, -mv.z) : 0.0;
  vColor = aColor; vAlpha = aAlpha;
}`;
const PART_FS = `
uniform float uHard; uniform float uHot; varying vec3 vColor; varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, uHard, d) * vAlpha;
  if (a < 0.01) discard;
  float core = smoothstep(0.25, 0.0, d) * uHot; // núcleo más claro (fuego y chispas)
  gl_FragColor = vec4(mix(vColor, vec3(1.0, 0.97, 0.9), core), a);
}`;
export interface Emit { grav?: number; drag?: number; grow?: number; alpha?: number; fadeIn?: number }
export class Pool {
  readonly pts: THREE.Points;
  private pos: Float32Array; private colr: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array; private s0: Float32Array;
  private grow: Float32Array; private grav: Float32Array; private drag: Float32Array; private a0: Float32Array; private fin: Float32Array;
  private next = 0; private n: number;
  constructor(scene: THREE.Scene, n: number, additive: boolean) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.colr = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.s0 = new Float32Array(n);
    this.grow = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.a0 = new Float32Array(n); this.fin = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.colr, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      vertexShader: PART_VS, fragmentShader: PART_FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 500 }, uHard: { value: additive ? 0.0 : 0.3 }, uHot: { value: additive ? 0.55 : 0.0 } },
    });
    this.pts = new THREE.Points(g, m); this.pts.frustumCulled = false; this.pts.renderOrder = 9; this.pts.visible = false; scene.add(this.pts);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, size: number, life: number, o: Emit = {}) {
    const i = this.next; this.next = (this.next + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); tmpC.setHex(color); this.colr.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
    this.s0[i] = size; this.size[i] = size; this.life[i] = 0; this.max[i] = life; this.grow[i] = o.grow ?? 0; this.grav[i] = o.grav ?? 0;
    this.drag[i] = o.drag ?? 1.5; this.a0[i] = o.alpha ?? 1; this.fin[i] = o.fadeIn ?? 0; this.alpha[i] = this.fin[i]! > 0 ? 0.001 : this.a0[i]!;
    this.pts.visible = true;
  }
  update(dt: number, scale: number) {
    if (!this.pts.visible) return;
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.alpha[i]! <= 0) continue;
      const l = (this.life[i]! += dt), k = l / this.max[i]!;
      if (k >= 1) { this.alpha[i] = 0; continue; }
      live++;
      const j = i * 3, dr = Math.exp(-this.drag[i]! * dt);
      this.vel[j] = this.vel[j]! * dr; this.vel[j + 2] = this.vel[j + 2]! * dr; this.vel[j + 1] = this.vel[j + 1]! * dr - this.grav[i]! * dt;
      this.pos[j] = this.pos[j]! + this.vel[j]! * dt; this.pos[j + 1] = Math.max(0.04, this.pos[j + 1]! + this.vel[j + 1]! * dt); this.pos[j + 2] = this.pos[j + 2]! + this.vel[j + 2]! * dt;
      this.size[i] = this.s0[i]! * (1 + this.grow[i]! * k);
      const fin = this.fin[i]! > 0 ? Math.min(1, k / this.fin[i]!) : 1;
      this.alpha[i] = Math.max(0.001, this.a0[i]! * fin * (k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45));
    }
    this.pts.visible = live > 0;
    (this.pts.material as THREE.ShaderMaterial).uniforms.uScale!.value = scale;
    const g = this.pts.geometry; for (const nm of ["position", "aSize", "aAlpha", "aColor"]) (g.getAttribute(nm) as THREE.BufferAttribute).needsUpdate = true;
  }
}
const tmpC = new THREE.Color(), WHITE = new THREE.Color(0xffffff);

// ---- Placas: un único shader polar con varios modos (posición local de la placa en [-1, 1]) ----
const M = { circle: 0, wave: 1, sun: 2, frost: 3, slash: 4, shadow: 5, flash: 6, orbFire: 7, orbFrost: 8, orbArcane: 9 } as const;
const DEC_VS = `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DEC_FS = `
varying vec2 vP;
uniform vec3 uColor; uniform vec3 uColor2; uniform float uMode; uniform float uK; uniform float uTime; uniform float uAlpha;
uniform float uSeed; uniform float uA0; uniform float uSweep;
float hash(float n) { return fract(sin(n) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float n = i.x + i.y * 57.0;
  return mix(mix(hash(n), hash(n + 1.0), f.x), mix(hash(n + 57.0), hash(n + 58.0), f.x), f.y); }
float line(float d, float w) { return smoothstep(w, 0.0, abs(d)); }
void main() {
  float r = length(vP), a = atan(vP.y, vP.x);
  if (r > 1.0) discard;
  vec3 c = uColor; float al = 0.0;
  if (uMode < 0.5) { // círculo mágico: anillos, banda de runas y hexagrama que giran
    float rot = uTime * 0.9 + uSeed;
    float ring = line(r - 0.93, 0.025) + line(r - 0.79, 0.018) + 0.6 * line(r - 0.47, 0.016);
    float u = (a + rot * 0.5 + 3.14159) / 6.28318 * 22.0, seg = floor(u), loc = fract(u);
    float band = step(0.8, r) * step(r, 0.91);
    float rune = band * step(0.3, hash(seg + uSeed)) * max(step(abs(loc - 0.5), 0.08), line(r - 0.855 + 0.03 * sign(hash(seg * 3.1) - 0.5), 0.012) * step(abs(loc - 0.5), 0.32));
    float aa = a - rot, star = 0.0;
    for (int k = 0; k < 2; k++) { float b = aa + float(k) * 1.0472; float d = r * cos(mod(b, 2.0944) - 1.0472); star += line(d - 0.39, 0.014) * step(r, 0.79); }
    float glow = 0.18 * (1.0 - r) + 0.25 * smoothstep(0.2, 0.0, r);
    al = clamp(ring + rune + star * 0.9 + glow, 0.0, 1.0);
    c = mix(uColor, uColor2, clamp(ring + rune, 0.0, 1.0) * 0.5);
    float s = smoothstep(0.0, 0.15, uK) * (1.0 - smoothstep(0.7, 1.0, uK));
    al *= s;
  } else if (uMode < 1.5) { // onda que se expande (fuego o choque): frente con borde irregular y estela
    float rr = 0.08 + 0.9 * (1.0 - (1.0 - uK) * (1.0 - uK));
    float n = noise(vec2(a * 5.0 + uSeed, uTime * 6.0)) * 0.12;
    float w = 0.05 + 0.12 * (1.0 - uK);
    float front = smoothstep(w, 0.0, abs(r - rr + n * (0.4 + uK)));
    float trail = smoothstep(rr, rr - 0.35, r) * step(r, rr) * 0.35 * noise(vP * 7.0 + uSeed);
    al = clamp(front + trail, 0.0, 1.0) * (1.0 - uK * uK);
    c = mix(uColor, uColor2, front * (1.0 - uK));
  } else if (uMode < 2.5) { // sol naciente: rayos que giran y núcleo
    float rays = pow(abs(cos(a * 7.0 + uTime * 0.7)), 10.0) + 0.6 * pow(abs(cos(a * 11.0 - uTime * 0.4 + 1.0)), 16.0);
    float grow = ease_k(uK);
    al = (rays * smoothstep(1.0, 0.2, r / max(0.05, grow)) * 0.8 + smoothstep(0.45 * grow, 0.0, r)) * (1.0 - smoothstep(0.6, 1.0, uK));
    c = mix(uColor, uColor2, smoothstep(0.4, 0.0, r));
  } else if (uMode < 3.5) { // escarcha: anillo de hielo dentado que se expande y deja el suelo escarchado
    float rr = 0.1 + 0.88 * (1.0 - (1.0 - uK) * (1.0 - uK));
    float spikes = abs(sin(a * 13.0 + uSeed)) * 0.07 + abs(sin(a * 29.0 + uSeed * 2.0)) * 0.04;
    float front = smoothstep(0.06, 0.0, abs(r - rr - spikes));
    float crack = line(noise(vP * 9.0 + uSeed) - 0.5, 0.04) * 0.6;
    float fill = step(r, rr) * (0.22 + crack) * smoothstep(1.0, 0.3, r);
    al = clamp(front + fill, 0.0, 1.0) * uAlpha;
    c = mix(uColor, uColor2, front);
    al *= (1.0 - smoothstep(0.75, 1.0, uK) * step(0.5, uSweep));
  } else if (uMode < 4.5) { // tajo: arco que barre de uA0 a uA0 + uSweep con estela
    float t = mod(a - uA0, 6.28318); if (uSweep < 0.0) t = mod(uA0 - a, 6.28318);
    float sw = abs(uSweep), head = sw * min(1.0, uK * 1.6), tail = head - sw * 0.55;
    float inArc = step(tail, t) * step(t, head) * step(t, sw);
    float f = clamp((t - tail) / max(0.001, head - tail), 0.0, 1.0); // 0 cola · 1 filo
    float thick = 0.08 + 0.26 * f;
    float band = smoothstep(thick, 0.0, abs(r - 0.84 + thick * 0.5));
    al = clamp(inArc * band * (0.25 + f) * 1.6, 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.0, uK));
    c = mix(uColor, uColor2, smoothstep(0.6, 1.0, f));
  } else if (uMode < 5.5) { // sombra oscura (meteoro que cae, chamusquina): mezcla normal
    al = smoothstep(1.0, 0.15, r) * uAlpha; c = uColor;
  } else if (uMode < 6.5) { // destello de cara a la cámara
    al = (exp(-r * r * 7.0) + 0.5 * exp(-r * r * 40.0)) * uAlpha; c = mix(uColor, uColor2, exp(-r * r * 30.0));
  } else if (uMode < 7.5) { // orbe de fuego: llamas que lamen el borde
    float n = noise(vec2(a * 3.0 + uSeed, uTime * 9.0)) * 0.35 + noise(vec2(a * 7.0, uTime * 14.0)) * 0.15;
    float body = smoothstep(0.55 + n * 0.5, 0.2, r);
    al = clamp(body + exp(-r * r * 5.0) * 0.5, 0.0, 1.0) * uAlpha;
    c = mix(uColor, uColor2, smoothstep(0.45, 0.0, r));
  } else if (uMode < 8.5) { // orbe de escarcha: cristal con puntas
    float spikes = pow(abs(cos(a * 3.0 + uTime * 2.0)), 24.0) * smoothstep(1.0, 0.2, r) + pow(abs(cos(a * 3.0 + 0.52 - uTime * 1.3)), 30.0) * smoothstep(0.7, 0.1, r);
    float core = smoothstep(0.32, 0.05, r);
    al = clamp(core + spikes + exp(-r * r * 6.0) * 0.4, 0.0, 1.0) * uAlpha;
    c = mix(uColor, uColor2, core);
  } else { // orbe arcano: núcleo y anillo de runas girando
    float u = (a + uTime * 3.0 + 3.14159) / 6.28318 * 10.0, loc = fract(u);
    float runes = line(r - 0.68, 0.05) * step(0.4, hash(floor(u) + uSeed)) * step(abs(loc - 0.5), 0.3);
    float ring = line(r - 0.8, 0.02);
    float core = smoothstep(0.38, 0.0, r);
    al = clamp(core + runes + ring * 0.7 + exp(-r * r * 4.0) * 0.4, 0.0, 1.0) * uAlpha;
    c = mix(uColor, uColor2, core);
  }
  if (al < 0.004) discard;
  gl_FragColor = vec4(c, al);
}`.replace("ease_k(uK)", "(1.0 - (1.0 - uK) * (1.0 - uK))");

// ---- Rayo quebrado: cinta de cara a la cámara (aV = −1..1 a lo ancho) ----
const BOLT_VS = `attribute float aV; varying float vV; void main() { vV = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BOLT_FS = `varying float vV; uniform vec3 uColor; uniform float uAlpha;
void main() { float d = abs(vV); float a = (1.0 - d) * (1.0 - d) * uAlpha; vec3 c = mix(uColor, vec3(1.0), smoothstep(0.45, 0.0, d)); gl_FragColor = vec4(c, a); }`;
const SEG = 20;

// ---- Envolturas de estado (fresnel aditivo) ----
const SHELL_VS = `varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vW = position; gl_Position = projectionMatrix * mv; }`;
const SHELL_FS = `varying vec3 vN; varying vec3 vV; varying vec3 vW; uniform vec3 uColor; uniform float uAlpha; uniform float uTime; uniform float uFire;
void main() {
  float f = pow(1.0 - abs(dot(vN, vV)), 2.2);
  float flick = uFire > 0.5 ? 0.6 + 0.4 * sin(vW.y * 9.0 - uTime * 14.0 + sin(vW.x * 7.0) * 2.0) : 0.85 + 0.15 * sin(vW.x * 23.0 + vW.y * 17.0);
  float a = (0.12 + f) * flick * uAlpha;
  gl_FragColor = vec4(uColor, a);
}`;

interface Dec { mesh: THREE.Mesh; u: Record<string, THREE.IUniform>; busy: boolean; bill: boolean }
interface Bolt { mesh: THREE.Mesh; pos: Float32Array; off: Float32Array; busy: boolean; a: THREE.Vector3; b: THREE.Vector3; w: number; regen: number; amp: number }
interface Task { t: number; dur: number; fn: (k: number, dt: number) => void; end?: () => void }
interface Crystal { x: number; z: number; h: number; tx: number; tz: number; ry: number; born: number; life: number }
/** Lo que necesita saber de una vista para pintar sus estados. */
export interface StatusView { id: number; x: number; z: number; y: number; h: number; r: number; fx: number; stun: boolean }

export function createSpellFx(scene: THREE.Scene, camera: THREE.Camera) {
  const glow = new Pool(scene, 1100, true), smoke = new Pool(scene, 320, false);
  let time = 0;
  const tasks: Task[] = [];
  const run = (dur: number, fn: Task["fn"], delay = 0, end?: () => void) => { tasks.push({ t: -delay, dur, fn, end }); };
  const after = (sec: number, fn: () => void) => run(0, () => { /* */ }, sec, fn);

  // placas
  const decGeo = new THREE.PlaneGeometry(2, 2);
  const decals: Dec[] = [];
  for (let i = 0; i < 32; i++) {
    const u = { uColor: { value: new THREE.Color() }, uColor2: { value: new THREE.Color() }, uMode: { value: 0 }, uK: { value: 0 }, uTime: { value: 0 }, uAlpha: { value: 1 }, uSeed: { value: 0 }, uA0: { value: 0 }, uSweep: { value: 0 } };
    const mat = new THREE.ShaderMaterial({ vertexShader: DEC_VS, fragmentShader: DEC_FS, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(decGeo, mat); mesh.visible = false; mesh.renderOrder = 8; mesh.frustumCulled = false; scene.add(mesh);
    decals.push({ mesh, u, busy: false, bill: false });
  }
  /** Coge una placa libre (si no hay, ninguna: el efecto se omite antes que crear más). */
  const dec = (mode: number, c1: number, c2: number, o: { add?: boolean; seed?: number; alpha?: number; a0?: number; sweep?: number; bill?: boolean } = {}): Dec | null => {
    const d = decals.find(x => !x.busy); if (!d) return null;
    d.busy = true; d.bill = !!o.bill; d.mesh.visible = false; d.mesh.rotation.set(0, 0, 0); d.mesh.rotation.order = "XYZ"; d.mesh.scale.setScalar(1);
    const m = d.mesh.material as THREE.ShaderMaterial;
    m.blending = o.add === false ? THREE.NormalBlending : THREE.AdditiveBlending;
    d.u.uMode!.value = mode; d.u.uK!.value = 0; d.u.uAlpha!.value = o.alpha ?? 1; d.u.uSeed!.value = o.seed ?? Math.random() * 100;
    d.u.uA0!.value = o.a0 ?? 0; d.u.uSweep!.value = o.sweep ?? 0;
    (d.u.uColor!.value as THREE.Color).setHex(c1); (d.u.uColor2!.value as THREE.Color).setHex(c2);
    return d;
  };
  const free = (d: Dec) => { d.busy = false; d.mesh.visible = false; };
  /** Placa en el suelo que vive `dur` s (k = 0..1 al shader). */
  const ground = (mode: number, x: number, z: number, radius: number, c1: number, c2: number, dur: number, delay = 0, o: Parameters<typeof dec>[3] & { y?: number } = {}) => {
    const d = dec(mode, c1, c2, o); if (!d) return;
    d.mesh.rotation.x = -Math.PI / 2; d.mesh.position.set(x, o.y ?? 0.12 + Math.random() * 0.02, z); d.mesh.scale.setScalar(radius);
    run(dur, k => { d.mesh.visible = true; d.u.uK!.value = k; }, delay, () => free(d));
  };
  /** Destello de cara a la cámara. */
  const flash = (p: THREE.Vector3, size: number, c1: number, c2: number, dur = 0.22, delay = 0) => {
    const d = dec(M.flash, c1, c2, { bill: true }); if (!d) return;
    d.mesh.position.copy(p);
    run(dur, k => { d.mesh.visible = true; d.mesh.scale.setScalar(size * (0.6 + 0.6 * ease(k))); d.u.uAlpha!.value = 1 - k * k; }, delay, () => free(d));
  };

  // rayos
  const bolts: Bolt[] = [];
  for (let i = 0; i < 10; i++) {
    const n = (SEG + 1) * 2, pos = new Float32Array(n * 3), v = new Float32Array(n), idx: number[] = [];
    for (let s = 0; s <= SEG; s++) { v[s * 2] = -1; v[s * 2 + 1] = 1; if (s < SEG) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute("aV", new THREE.BufferAttribute(v, 1)); g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({ vertexShader: BOLT_VS, fragmentShader: BOLT_FS, uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 9; scene.add(mesh);
    bolts.push({ mesh, pos, off: new Float32Array((SEG + 1) * 3), busy: false, a: new THREE.Vector3(), b: new THREE.Vector3(), w: 0.1, regen: 0, amp: 0.5 });
  }
  const bv = new THREE.Vector3(), bd = new THREE.Vector3(), bs = new THREE.Vector3(), bview = new THREE.Vector3(), bp = new THREE.Vector3(), bq = new THREE.Vector3();
  const reshape = (b: Bolt) => {
    for (let s = 0; s <= SEG; s++) { const e = Math.sin((Math.PI * s) / SEG); b.off[s * 3] = rnd(2) * b.amp * e; b.off[s * 3 + 1] = rnd(2) * b.amp * e; b.off[s * 3 + 2] = rnd(2) * b.amp * e; }
  };
  const pt = (b: Bolt, s: number, out: THREE.Vector3) => out.lerpVectors(b.a, b.b, s / SEG).add(bv.set(b.off[s * 3]!, b.off[s * 3 + 1]!, b.off[s * 3 + 2]!));
  const layBolt = (b: Bolt) => {
    for (let s = 0; s <= SEG; s++) {
      pt(b, s, bp); pt(b, Math.min(SEG, s + 1), bq); bd.copy(bq).sub(pt(b, Math.max(0, s - 1), bs));
      bview.copy(camera.position).sub(bp); bs.crossVectors(bd, bview).normalize().multiplyScalar(b.w * (0.35 + 0.65 * Math.sin((Math.PI * Math.max(0.5, Math.min(SEG - 0.5, s))) / SEG)));
      b.pos.set([bp.x - bs.x, bp.y - bs.y, bp.z - bs.z, bp.x + bs.x, bp.y + bs.y, bp.z + bs.z], s * 6);
    }
    (b.mesh.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  };
  /** Rayo quebrado de `a` a `b` durante `dur` s; el ruido se rehace cada 50 ms. */
  const bolt = (a: THREE.Vector3, b: THREE.Vector3, color: number, width = 0.14, dur = 0.32, delay = 0) => {
    const B = bolts.find(x => !x.busy); if (!B) return;
    B.busy = true; B.a.copy(a); B.b.copy(b); B.w = width; B.amp = Math.min(0.9, 0.12 + a.distanceTo(b) * 0.06); B.regen = 0;
    (B.mesh.material as THREE.ShaderMaterial).uniforms.uColor!.value.setHex(color);
    reshape(B);
    run(dur, (k, dt) => {
      B.mesh.visible = true;
      if ((B.regen -= dt) <= 0) { B.regen = 0.05; reshape(B); }
      layBolt(B);
      (B.mesh.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = (k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3) * (0.75 + Math.random() * 0.25);
    }, delay, () => { B.busy = false; B.mesh.visible = false; });
  };

  // cristales de hielo (un solo InstancedMesh)
  const CR = 72;
  const crGeo = new THREE.ConeGeometry(0.16, 1, 5, 1); crGeo.translate(0, 0.5, 0);
  const crMat = new THREE.MeshStandardMaterial({ color: 0xd2f0ff, emissive: 0x3d86c0, emissiveIntensity: 0.7, roughness: 0.15, metalness: 0.05, transparent: true, opacity: 0.86, flatShading: true });
  const crMesh = new THREE.InstancedMesh(crGeo, crMat, CR); crMesh.frustumCulled = false; crMesh.count = 0; crMesh.visible = false; scene.add(crMesh);
  const crystals: Crystal[] = []; const cm = new THREE.Matrix4(), cq = new THREE.Quaternion(), ce = new THREE.Euler(), cpv = new THREE.Vector3(), csv = new THREE.Vector3();
  const crystal = (x: number, z: number, h: number, delay = 0, life = 1.6) => {
    if (crystals.length >= CR) crystals.shift();
    crystals.push({ x, z, h, tx: rnd(0.9), tz: rnd(0.9), ry: Math.random() * TAU, born: time + delay, life });
  };
  const stepCrystals = () => {
    let n = 0;
    for (let i = crystals.length - 1; i >= 0; i--) if (time - crystals[i]!.born > crystals[i]!.life) crystals.splice(i, 1);
    for (const c of crystals) {
      const t = time - c.born; if (t < 0) continue;
      const g = Math.min(1, t / 0.12), out = t > c.life - 0.35 ? (t - (c.life - 0.35)) / 0.35 : 0;
      const s = (g < 1 ? g * 1.15 : 1 + 0.15 * Math.max(0, 1 - (t - 0.12) / 0.15)) * (1 - out * 0.4);
      cpv.set(c.x, -out * c.h * 0.8, c.z); cq.setFromEuler(ce.set(c.tx, c.ry, c.tz)); csv.set(s, c.h * s, s);
      crMesh.setMatrixAt(n++, cm.compose(cpv, cq, csv));
    }
    crMesh.count = n; crMesh.visible = n > 0; if (n) crMesh.instanceMatrix.needsUpdate = true;
  };

  // envolturas de estado: id -> envoltura y placa de escarcha a los pies
  const shellGeo = new THREE.SphereGeometry(1, 20, 12);
  const shells: { mesh: THREE.Mesh; u: Record<string, THREE.IUniform>; id: number }[] = [];
  for (let i = 0; i < 16; i++) {
    const u = { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uTime: { value: 0 }, uFire: { value: 0 } };
    const mesh = new THREE.Mesh(shellGeo, new THREE.ShaderMaterial({ vertexShader: SHELL_VS, fragmentShader: SHELL_FS, uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    mesh.visible = false; mesh.renderOrder = 8; scene.add(mesh); shells.push({ mesh, u, id: -1 });
  }
  const statusAcc = new Map<number, { burn: number; frost: number; fd: Dec | null }>();

  // ---- Piezas por elemento ----
  /** Estallido de un elemento en `p` (llegada de un proyectil, impacto de un meteoro...). `pw` ~ 0.5..1.5. */
  const burst = (el: ElementId, p: THREE.Vector3, pw = 1, accent?: number) => {
    const E = ELEMENTS[el], c = accent ?? E.color;
    switch (el) {
      case "fire": {
        flash(p, 2.6 * pw, 0xff7a20, 0xfff0b0, 0.26);
        ground(M.wave, p.x, p.z, 2.4 * pw, 0xff5a10, 0xffd27a, 0.55);
        for (let i = 0; i < 26 * pw; i++) glow.emit(p.x + rnd(0.3), p.y + rnd(0.3), p.z + rnd(0.3), rnd(9), 1 + Math.random() * 5, rnd(9), Math.random() < 0.5 ? 0xffb347 : 0xff6a1f, 0.09 + Math.random() * 0.07, 0.5 + Math.random() * 0.6, { grav: 7, drag: 1.2 });
        for (let i = 0; i < 12 * pw; i++) glow.emit(p.x + rnd(0.6), p.y + rnd(0.4), p.z + rnd(0.6), rnd(2.5), 1 + Math.random() * 2, rnd(2.5), 0xff7a2a, 0.45 + Math.random() * 0.4, 0.35 + Math.random() * 0.25, { grav: -2, drag: 3, grow: 0.8 });
        for (let i = 0; i < 6 * pw; i++) smoke.emit(p.x + rnd(0.8), p.y + 0.2, p.z + rnd(0.8), rnd(1.2), 0.8 + Math.random(), rnd(1.2), 0x6e655d, 0.6, 1.3 + Math.random() * 0.5, { grav: -0.4, drag: 1.5, grow: 1.6, alpha: 0.24, fadeIn: 0.12 });
        break;
      }
      case "frost": {
        flash(p, 2 * pw, 0x7cc8ff, 0xffffff, 0.22);
        ground(M.frost, p.x, p.z, 1.8 * pw, 0x8fd2ff, 0xffffff, 0.9, 0, { alpha: 0.9, sweep: 1 });
        for (let i = 0; i < 22 * pw; i++) glow.emit(p.x, p.y, p.z, rnd(8), Math.random() * 4, rnd(8), Math.random() < 0.5 ? 0xe6f6ff : 0x9fd8ff, 0.07 + Math.random() * 0.06, 0.45 + Math.random() * 0.3, { grav: 10, drag: 1 });
        for (let i = 0; i < 5; i++) { const a = Math.random() * TAU, r = 0.5 + Math.random() * 0.9 * pw; crystal(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 0.4 + Math.random() * 0.6 * pw, i * 0.03, 1.3); }
        for (let i = 0; i < 6; i++) smoke.emit(p.x + rnd(1), 0.3, p.z + rnd(1), rnd(1), 0.2, rnd(1), 0xcfe8ff, 0.8, 1.2, { grav: 0, drag: 2, grow: 2, alpha: 0.28, fadeIn: 0.1 });
        break;
      }
      case "lightning": {
        flash(p, 2.2 * pw, 0x8fa8ff, 0xffffff, 0.16);
        for (let i = 0; i < 22 * pw; i++) glow.emit(p.x, p.y, p.z, rnd(12), Math.random() * 6, rnd(12), Math.random() < 0.6 ? 0xf4f6ff : 0x9fb4ff, 0.06 + Math.random() * 0.05, 0.25 + Math.random() * 0.25, { grav: 14, drag: 2 });
        ground(M.wave, p.x, p.z, 1.3 * pw, 0x7f9cff, 0xffffff, 0.3);
        break;
      }
      case "water": { // salpicadura: gotas que saltan, espuma y una onda en el suelo
        flash(p, 2.2 * pw, 0x3c8fc4, 0xe6f6ff, 0.2);
        ground(M.wave, p.x, p.z, 2 * pw, 0x3c8fc4, 0xbfe5ff, 0.6);
        for (let i = 0; i < 26 * pw; i++) glow.emit(p.x + rnd(0.3), p.y + rnd(0.3), p.z + rnd(0.3), rnd(7), 2 + Math.random() * 5, rnd(7), Math.random() < 0.5 ? 0xbfe5ff : 0x5aa8e0, 0.08 + Math.random() * 0.08, 0.5 + Math.random() * 0.4, { grav: 16, drag: 0.8 });
        for (let i = 0; i < 6 * pw; i++) smoke.emit(p.x + rnd(0.8), p.y * 0.3 + 0.2, p.z + rnd(0.8), rnd(1.5), 0.6, rnd(1.5), 0xe6f6ff, 0.5, 0.9, { grav: 0.5, drag: 2, grow: 1.5, alpha: 0.35 });
        break;
      }
      case "arcane": {
        flash(p, 2.2 * pw, 0xa060ff, 0xffe8ff, 0.24);
        for (let i = 0; i < 18 * pw; i++) { // implosión: de un anillo hacia el centro...
          const a = Math.random() * TAU, r = 1.2 * pw, y = rnd(1.2);
          glow.emit(p.x + Math.cos(a) * r, p.y + y, p.z + Math.sin(a) * r, -Math.cos(a) * r * 5, -y * 5, -Math.sin(a) * r * 5, 0xd9a8ff, 0.1, 0.2, { drag: 0 });
        }
        for (let i = 0; i < 20 * pw; i++) glow.emit(p.x, p.y, p.z, rnd(5), rnd(4) + 1, rnd(5), Math.random() < 0.5 ? 0xb36bff : 0xf0dcff, 0.1 + Math.random() * 0.06, 0.6 + Math.random() * 0.4, { grav: -0.5, drag: 2.5 }); // ...y estalla en motas que flotan
        ground(M.circle, p.x, p.z, 1.3 * pw, 0xb36bff, 0xf0dcff, 0.7);
        break;
      }
      case "light": {
        flash(p, 2.6 * pw, 0xffd36a, 0xffffff, 0.28);
        ground(M.sun, p.x, p.z, 2 * pw, 0xffc94a, 0xfff6da, 0.7);
        for (let i = 0; i < 18 * pw; i++) glow.emit(p.x + rnd(1), p.y + rnd(0.6), p.z + rnd(1), rnd(1.2), 1.5 + Math.random() * 2.5, rnd(1.2), Math.random() < 0.5 ? 0xffe9a8 : 0xfff6da, 0.1, 0.9 + Math.random() * 0.4, { grav: -0.3, drag: 1.5 });
        break;
      }
      case "shadow": {
        for (let i = 0; i < 12 * pw; i++) smoke.emit(p.x + rnd(0.6), p.y + rnd(0.6), p.z + rnd(0.6), rnd(3), rnd(2) + 0.5, rnd(3), i % 3 ? 0x231c30 : 0x3e2f5a, 0.6, 0.8 + Math.random() * 0.5, { drag: 3, grow: 1.6, alpha: 0.6 });
        for (let i = 0; i < 10 * pw; i++) glow.emit(p.x, p.y, p.z, rnd(6), rnd(4), rnd(6), 0x9a7cff, 0.07, 0.4, { grav: 4, drag: 2 });
        break;
      }
      default: { // físico: chispas del color de la clase
        flash(p, 1.4 * pw, c, 0xfff2d0, 0.14);
        for (let i = 0; i < 12 * pw; i++) glow.emit(p.x, p.y, p.z, rnd(10), Math.random() * 5, rnd(10), Math.random() < 0.5 ? 0xffe2a0 : c, 0.06 + Math.random() * 0.05, 0.25 + Math.random() * 0.2, { grav: 14, drag: 1 });
      }
    }
  };

  /** Proyectil (orbe) de `a` a `b` en `dur` s con su estela; al llegar, `burst`. */
  const orb = (el: ElementId, a: THREE.Vector3, b: THREE.Vector3, dur: number, size = 0.9) => {
    const mode = el === "fire" ? M.orbFire : el === "frost" || el === "water" ? M.orbFrost : el === "arcane" || el === "shadow" ? M.orbArcane : M.flash;
    const E = ELEMENTS[el], d = dec(mode, E.color, E.glow, { bill: true }); if (!d) { burst(el, b, 1); return; }
    const A = a.clone(), B = b.clone(), p = new THREE.Vector3();
    let acc = 0, ph = Math.random() * TAU;
    run(dur, (k, dt) => {
      d.mesh.visible = true; p.lerpVectors(A, B, k); p.y += Math.sin(Math.PI * k) * 0.25; d.mesh.position.copy(p);
      d.mesh.scale.setScalar(size * (1 + Math.sin(time * 40) * 0.06));
      acc += dt * 160; ph += dt * 14;
      while (acc >= 1) { // estela
        acc--;
        if (el === "fire") {
          glow.emit(p.x + rnd(0.2), p.y + rnd(0.2), p.z + rnd(0.2), rnd(1.5), 0.5 + Math.random(), rnd(1.5), Math.random() < 0.5 ? 0xffc04a : 0xff6a1f, 0.12 + Math.random() * 0.12, 0.25 + Math.random() * 0.2, { grav: -1.5, drag: 3, grow: -0.5 });
          if (Math.random() < 0.2) smoke.emit(p.x, p.y, p.z, rnd(0.4), 0.6, rnd(0.4), 0x7a7068, 0.3, 0.7, { grav: -0.6, drag: 2, grow: 1.6, alpha: 0.22, fadeIn: 0.15 });
        } else if (el === "frost") {
          glow.emit(p.x + rnd(0.25), p.y + rnd(0.25), p.z + rnd(0.25), rnd(1), rnd(1), rnd(1), Math.random() < 0.5 ? 0xffffff : 0x9fd8ff, 0.06 + Math.random() * 0.05, 0.4, { grav: 3, drag: 2 });
        } else if (el === "water") { // chorro: gotas que caen de la trayectoria
          glow.emit(p.x + rnd(0.3), p.y + rnd(0.3), p.z + rnd(0.3), rnd(1.2), Math.random(), rnd(1.2), Math.random() < 0.5 ? 0xbfe5ff : 0x3c8fc4, 0.08 + Math.random() * 0.07, 0.45, { grav: 9, drag: 1 });
        } else { // arcano y sombra: motas que giran en espiral alrededor de la trayectoria
          const r = 0.3, cx = Math.cos(ph + acc), cy = Math.sin(ph + acc);
          glow.emit(p.x + cx * r, p.y + cy * r, p.z + cx * r * 0.5, cx * 0.6, cy * 0.6, 0, Math.random() < 0.5 ? E.color : E.glow, 0.08, 0.45, { drag: 3 });
        }
      }
    }, 0, () => { free(d); burst(el, B, 1); });
  };

  /** Meteoro que cae en (x, z) tras `delay` s: sombra que crece, bola que baja en diagonal con estela, explosión. */
  const meteor = (x: number, z: number, delay: number) => {
    const fall = 0.5, d0 = dec(M.shadow, 0x140804, 0x000000, { add: false, alpha: 0 });
    if (d0) {
      d0.mesh.rotation.x = -Math.PI / 2; d0.mesh.position.set(x, 0.09, z);
      run(fall + 0.25, k => { d0.mesh.visible = true; const g = Math.min(1, k * (fall + 0.25) / fall); d0.mesh.scale.setScalar(0.4 + 1.3 * g); d0.u.uAlpha!.value = (k < 0.8 ? 0.55 * g : 0.55 * (1 - (k - 0.8) / 0.2)); }, delay, () => free(d0));
    }
    after(delay, () => {
      const from = new THREE.Vector3(x + 7, 19, z + 4), to = new THREE.Vector3(x, 0.4, z);
      const d = dec(M.orbFire, 0xff5a10, 0xfff0b0, { bill: true }); if (!d) { after(fall, () => burst("fire", to, 1.1)); return; }
      const p = new THREE.Vector3();
      run(fall, k => {
        d.mesh.visible = true; p.lerpVectors(from, to, k * k); d.mesh.position.copy(p); d.mesh.scale.setScalar(1.3);
        for (let i = 0; i < 5; i++) glow.emit(p.x + rnd(0.4), p.y + rnd(0.4), p.z + rnd(0.4), rnd(1), 1, rnd(1), i % 2 ? 0xffb347 : 0xff5a10, 0.22 + Math.random() * 0.2, 0.3, { grav: -1, drag: 2, grow: -0.4 });
        if (Math.random() < 0.5) smoke.emit(p.x, p.y, p.z, rnd(0.5), 0.3, rnd(0.5), 0x6e655d, 0.45, 0.9, { grav: -0.3, drag: 1.5, grow: 1.6, alpha: 0.22, fadeIn: 0.1 });
      }, 0, () => { free(d); burst("fire", to, 1.15); for (let i = 0; i < 8; i++) smoke.emit(x + rnd(1), 0.3, z + rnd(1), rnd(4), Math.random() * 1.2, rnd(4), 0x9a8c74, 0.45, 0.8, { grav: 0.5, drag: 2.5, grow: 1.4, alpha: 0.35 }); });
    });
  };

  /**
   * Tajo: arco que barre en un plano. `vertical`: media luna en diagonal delante del personaje, en un plano de cara a
   * donde mira (un plano que contuviera la dirección de avance se vería de canto desde la cámara, detrás); si no,
   * horizontal a la altura del pecho y centrado delante.
   */
  const slash = (x: number, y: number, z: number, ry: number, radius: number, c: number, o: { vertical?: boolean; sweep?: number; delay?: number; dur?: number; flip?: boolean } = {}) => {
    const sweep = o.sweep ?? (o.vertical ? Math.PI * 0.95 : Math.PI * 1.1);
    // plano horizontal: el frente (ry) es el ángulo local −π/2 · plano frontal: arriba π/2 (de arriba a un lado y abajo)
    const a0 = o.vertical ? Math.PI * 0.62 : -Math.PI / 2 - sweep / 2;
    const s = o.vertical ? -1 : 1, d = dec(M.slash, c, 0xffffff, { a0: o.flip ? a0 + s * sweep : a0, sweep: (o.flip ? -1 : 1) * s * sweep }); if (!d) return;
    if (o.vertical) { d.mesh.rotation.set(0, ry, 0); x += Math.sin(ry) * 0.8; z += Math.cos(ry) * 0.8; } else { d.mesh.rotation.order = "YXZ"; d.mesh.rotation.set(-Math.PI / 2, ry, 0); }
    d.mesh.position.set(x, y, z); d.mesh.scale.setScalar(radius);
    run(o.dur ?? 0.32, k => { d.mesh.visible = true; d.u.uK!.value = k; }, o.delay ?? 0, () => free(d));
  };
  /** Onda de choque en el suelo con polvo y cascotes (golpes contra el suelo). */
  const quake = (x: number, z: number, radius: number, c: number, delay = 0) => {
    ground(M.wave, x, z, radius, c, 0xfff2d0, 0.6, delay, { seed: Math.random() * 50 });
    ground(M.wave, x, z, radius * 0.6, 0xbfae8c, 0xffffff, 0.45, delay + 0.08);
    after(delay, () => {
      for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU + rnd(0.3), s = radius * (1.4 + Math.random()); smoke.emit(x + Math.cos(a) * 0.6, 0.2, z + Math.sin(a) * 0.6, Math.cos(a) * s, 0.4 + Math.random() * 0.6, Math.sin(a) * s, 0x9a8c74, 0.6, 1.1, { grav: -0.2, grow: 1.8, drag: 2.3, alpha: 0.5 }); }
      for (let i = 0; i < 14; i++) smoke.emit(x + rnd(radius), 0.2, z + rnd(radius), rnd(3), 3 + Math.random() * 4, rnd(3), 0x5d5346, 0.13, 0.8, { grav: 14, drag: 0.5 }); // cascotes
    });
  };

  const handOf = new WeakMap<THREE.Object3D, THREE.Object3D | null>();
  const handPos = (char: THREE.Object3D | undefined, fallback: THREE.Vector3, out: THREE.Vector3) => {
    if (!char) return out.copy(fallback);
    let h = handOf.get(char);
    if (h === undefined || (h && !h.parent)) { h = char.getObjectByName("handslotr") ?? null; if (h) handOf.set(char, h); }
    if (!h) return out.copy(fallback);
    return h.getWorldPosition(out);
  };

  // precalentado: los primeros fotogramas se dibuja una pieza de cada tipo bajo el suelo y transparente para que los
  // shaders se compilen al entrar y no a mitad del primer hechizo (tirón)
  let warm = 3;
  const warmUp = (on: boolean) => {
    const d = decals[decals.length - 1]!, b = bolts[bolts.length - 1]!, sh = shells[shells.length - 1]!;
    if (on) { d.u.uMode!.value = M.shadow; d.u.uAlpha!.value = 0; d.mesh.position.set(0, -60, 0); sh.u.uAlpha!.value = 0; sh.mesh.position.set(0, -60, 0); (b.mesh.material as THREE.ShaderMaterial).uniforms.uAlpha!.value = 0; }
    if (!d.busy) d.mesh.visible = on; if (!b.busy) b.mesh.visible = on; if (sh.id === -1) sh.mesh.visible = on;
    if (on) { crMesh.count = 1; crMesh.setMatrixAt(0, cm.makeScale(0, 0, 0).setPosition(0, -60, 0)); crMesh.visible = true; glow.emit(0, -60, 0, 0, 0, 0, 0, 0.01, 0.1); smoke.emit(0, -60, 0, 0, 0, 0, 0, 0.01, 0.1, { alpha: 0.01 }); }
  };
  warmUp(true);
  const api = {
    /**
     * Habilidad lanzada (evento `cast`). `from`: pies de quien la lanza (donde se le ve ahora) · `land`: dónde queda
     * (parpadeo y carga) · `hand`: objeto del personaje (se busca la mano derecha para sacar el hechizo de la varita) ·
     * `to`: pecho del objetivo · `chain`: pechos de los saltos del rayo · `area`: criaturas dentro del área (meteoros).
     * `color`: color de la clase o forma. Devuelve true si ha dibujado el proyectil o el rayo (main.ts no añade el suyo).
     */
    cast(sk: SkillDef, o: { from: THREE.Vector3; land: THREE.Vector3; ry: number; char?: THREE.Object3D; to?: THREE.Vector3; chain?: THREE.Vector3[]; area?: THREE.Vector3[]; color: number; mage: boolean }): boolean {
      const el = sk.element ?? "physical", E = ELEMENTS[el], magic = el !== "physical" && el !== "shadow";
      // físico: el color de la clase, aclarado para que se vea en modo aditivo (los de clase oscuros apenas sumaban luz)
      const c = el === "physical" ? tmpC.setHex(o.color).lerp(WHITE, 0.4).getHex() : E.color, x = o.from.x, z = o.from.z;
      const chest = new THREE.Vector3(x, 1.4, z), hand = new THREE.Vector3();
      handPos(o.char, chest, hand);
      // lanzamiento: círculo mágico bajo los pies y brillo en la mano durante el gesto
      if (magic || (o.mage && sk.kind !== "blink")) {
        ground(M.circle, x, z, sk.kind === "aoe" ? Math.min(3, 1.3 + (sk.radius ?? 3) * 0.2) : 1.25, c, E.glow, 1.05, 0, { y: 0.1 });
        const char = o.char;
        run(0.55, () => { handPos(char, chest, hand); for (let i = 0; i < 2; i++) glow.emit(hand.x + rnd(0.12), hand.y + rnd(0.12), hand.z + rnd(0.12), rnd(0.6), 0.3 + Math.random() * 0.5, rnd(0.6), i ? E.glow : c, 0.11, 0.35, { drag: 3 }); });
        flash(hand, 0.9, c, E.glow, 0.25);
      }
      const ranged = (sk.kind === "strike" && (sk.range ?? 0) > 4);
      if (ranged && o.to) {
        const d = hand.distanceTo(o.to), t = Math.min(0.35, 0.08 + d * 0.018); // mismo vuelo que espera el impacto (hitFeel)
        if (el === "lightning") {
          bolt(hand, o.to, E.color, 0.3, 0.36); bolt(hand, o.to, 0xffffff, 0.09, 0.24);
          flash(hand, 1.2, E.color, 0xffffff, 0.15); burst("lightning", o.to, 0.9);
          let prev = o.to;
          (o.chain ?? []).forEach((p, i) => { const a = prev.clone(), dl = 0.09 * (i + 1); bolt(a, p, E.color, 0.24, 0.32, dl); bolt(a, p, 0xffffff, 0.07, 0.22, dl); after(dl, () => burst("lightning", p, 0.7)); prev = p; });
          return true;
        }
        if (el === "light") { flash(o.to, 2.4, E.color, 0xffffff, 0.3, t); after(t, () => burst("light", o.to!, 0.8)); return false; } // el haz lo dibuja main.ts
        if (el === "physical") { // cuchillo, hacha o lanza arrojadiza: estela fina
          const a = hand.clone(), b = o.to.clone(), p = new THREE.Vector3();
          run(t, k => { p.lerpVectors(a, b, k); p.y += Math.sin(Math.PI * k) * 0.3; for (let i = 0; i < 3; i++) glow.emit(p.x, p.y, p.z, 0, 0, 0, i ? 0xfff2d0 : o.color, 0.08, 0.16, { drag: 0 }); }, 0, () => burst("physical", b, 0.6, o.color));
          return true;
        }
        orb(el, hand, o.to, t, el === "fire" ? 1.05 : 0.85);
        return true;
      }
      if (sk.kind === "strike" && o.to) { // cuerpo a cuerpo
        const stab = /Stab|Kick/.test(sk.anim), chop = /Chop|Block_Attack/.test(sk.anim);
        if (stab) {
          const dx = o.to.x - x, dz = o.to.z - z, L = Math.hypot(dx, dz) || 1;
          for (let i = 0; i < 14; i++) { const k = i / 14; glow.emit(x + (dx / L) * (0.4 + k * 1.6), 1.15, z + (dz / L) * (0.4 + k * 1.6), (dx / L) * 6, 0, (dz / L) * 6, k > 0.6 ? 0xffffff : c, 0.07 + k * 0.05, 0.14, { drag: 6 }); }
          after(0.08, () => burst(el === "light" ? "light" : "physical", o.to!, 0.7, c));
        } else {
          slash(x, chop ? 1.2 : 1.1, z, o.ry, chop ? 1.3 : 1.7, c, { vertical: chop, delay: 0.05 });
          after(0.14, () => burst(el === "light" ? "light" : "physical", o.to!, 0.8, c));
        }
        return false;
      }
      if (sk.kind === "charge" && o.to) { // polvo (o humo de sombra) a lo largo de la carga y golpe al llegar
        const dx = o.land.x - x, dz = o.land.z - z, L = Math.hypot(dx, dz);
        for (let i = 0; i < Math.min(20, L * 2); i++) {
          const k = i / Math.max(1, L * 2), px = x + dx * k, pz = z + dz * k;
          if (el === "shadow") smoke.emit(px + rnd(0.4), 0.9 + rnd(0.8), pz + rnd(0.4), rnd(0.8), 0.4, rnd(0.8), i % 2 ? 0x231c30 : 0x45366a, 0.5, 0.7, { drag: 2, grow: 1.4, alpha: 0.55 });
          else { smoke.emit(px + rnd(0.5), 0.2, pz + rnd(0.5), rnd(1.5), 0.5, rnd(1.5), 0x9a8c74, 0.5, 0.8, { grav: -0.2, grow: 1.6, drag: 2.3, alpha: 0.45 }); glow.emit(px, 1.1 + rnd(0.6), pz, (dx / (L || 1)) * 9, 0, (dz / (L || 1)) * 9, c, 0.06, 0.18, { drag: 5 }); }
        }
        if (el === "shadow") burst("shadow", new THREE.Vector3(x, 1, z), 0.8);
        slash(o.land.x, 1.2, o.land.z, o.ry, 1.3, c, { vertical: true, delay: 0.05 });
        quake(o.to.x, o.to.z, 2, c, 0.06);
        return false;
      }
      if (sk.kind === "blink") { // implosión donde estaba y estallido donde aparece
        const a = new THREE.Vector3(x, 1, z), b = new THREE.Vector3(o.land.x, 1, o.land.z);
        for (let i = 0; i < 30; i++) { const an = Math.random() * TAU, r = 1.4, y = rnd(1.6); glow.emit(a.x + Math.cos(an) * r, a.y + y, a.z + Math.sin(an) * r, -Math.cos(an) * r * 4.5, -y * 4.5, -Math.sin(an) * r * 4.5, i % 2 ? E.glow : c, 0.1, 0.22, { drag: 0 }); }
        if (el === "shadow") burst("shadow", a, 0.8); else { flash(a, 1.8, c, E.glow, 0.2, 0.15); ground(M.circle, b.x, b.z, 1.4, c, E.glow, 0.7, 0.05); }
        after(0.08, () => burst(el === "shadow" ? "shadow" : "arcane", b, 0.8));
        const dx = b.x - a.x, dz = b.z - a.z; // estela entre los dos puntos
        for (let i = 0; i < 16; i++) { const k = i / 16; glow.emit(a.x + dx * k, 1 + rnd(0.5), a.z + dz * k, rnd(0.4), rnd(0.4), rnd(0.4), c, 0.08, 0.35 + k * 0.2, { drag: 3 }); }
        return false;
      }
      if (sk.kind === "aoe") {
        const R = sk.radius ?? 3;
        if (el === "fire" && R >= 7) { // lluvia de meteoros: sobre las criaturas del área y algunos al azar
          const spots = (o.area ?? []).slice(0, 6).map(p => [p.x, p.z] as const);
          while (spots.length < 9) { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * R; spots.push([x + Math.cos(a) * r, z + Math.sin(a) * r]); }
          spots.forEach(([mx, mz], i) => meteor(mx + rnd(0.6), mz + rnd(0.6), 0.1 + i * 0.12 + Math.random() * 0.08));
          ground(M.wave, x, z, R, 0xff5a10, 0xffd27a, 1.2, 0.2);
        } else if (el === "fire" && sk.vfx === "tornado") { // torbellino: columna de llamas que gira y crece
          ground(M.wave, x, z, R, 0xff5a10, 0xffd27a, 0.8);
          ground(M.circle, x, z, R * 0.6, 0xff6a1f, 0xffd27a, 1.6, 0, { y: 0.1 });
          run(1.6, k => {
            const top = 1 + 7 * ease(Math.min(1, k * 1.6));
            for (let i = 0; i < 12; i++) {
              const h = Math.random() * top, a = time * 9 + h * 0.9 + (i / 12) * TAU, r = 0.6 + h * 0.32 + rnd(0.3);
              glow.emit(x + Math.cos(a) * r, h, z + Math.sin(a) * r, -Math.sin(a) * 5, 2.5, Math.cos(a) * 5, Math.random() < 0.5 ? 0xffb347 : 0xff5a10, 0.25 + Math.random() * 0.25, 0.35, { grav: -2, drag: 2, grow: 0.4 });
            }
            if (Math.random() < 0.4) smoke.emit(x + rnd(1), top, z + rnd(1), rnd(1), 1.5, rnd(1), 0x6e655d, 0.8, 1.2, { grav: -0.4, grow: 1.6, alpha: 0.22, fadeIn: 0.2 });
          });
        } else if (el === "water") { // marea: ola circular que sale hacia fuera con espuma
          ground(M.wave, x, z, R, 0x3c8fc4, 0xbfe5ff, 0.8);
          ground(M.wave, x, z, R * 0.7, 0x5aa8e0, 0xffffff, 0.6, 0.1);
          flash(new THREE.Vector3(x, 1, z), 3, 0x3c8fc4, 0xe6f6ff, 0.25);
          run(0.6, k => { const r = 0.5 + R * ease(k); for (let i = 0; i < 12; i++) { const a = Math.random() * TAU; glow.emit(x + Math.cos(a) * r, 0.2 + Math.random() * 0.8, z + Math.sin(a) * r, Math.cos(a) * 4, 2 + Math.random() * 3, Math.sin(a) * 4, i % 2 ? 0xe6f6ff : 0x5aa8e0, 0.1 + Math.random() * 0.08, 0.6, { grav: 12, drag: 1 }); } });
          for (let i = 0; i < 10; i++) { const a = Math.random() * TAU, r = Math.random() * R; smoke.emit(x + Math.cos(a) * r, 0.3, z + Math.sin(a) * r, Math.cos(a), 0.3, Math.sin(a), 0xe6f6ff, 0.8, 1.3, { grav: 0.2, drag: 1.5, grow: 1.6, alpha: 0.3 }); }
        } else if (el === "fire") { // llamarada: anillo de fuego con llamas en el frente
          ground(M.wave, x, z, R, 0xff5a10, 0xffd27a, 0.6);
          ground(M.wave, x, z, R * 0.75, 0xff8a2a, 0xffffff, 0.5, 0.06);
          run(0.5, k => { const r = 0.4 + R * ease(k); for (let i = 0; i < 7; i++) { const a = Math.random() * TAU; glow.emit(x + Math.cos(a) * r, 0.3, z + Math.sin(a) * r, Math.cos(a) * 2, 1.5 + Math.random() * 2.5, Math.sin(a) * 2, Math.random() < 0.5 ? 0xffb347 : 0xff5a10, 0.22 + Math.random() * 0.22, 0.4, { grav: -1, drag: 2.5, grow: 0.5 }); } });
          for (let i = 0; i < 8; i++) smoke.emit(x + rnd(R), 0.4, z + rnd(R), 0, 1, 0, 0x6e655d, 0.7, 1.4, { grav: -0.5, grow: 1.6, alpha: 0.2, fadeIn: 0.2 });
        } else if (el === "frost") { // nova: anillo de hielo, cristales que brotan del suelo y niebla fría
          ground(M.frost, x, z, R, 0x8fd2ff, 0xffffff, 1.6, 0, { alpha: 1, sweep: 1 });
          flash(new THREE.Vector3(x, 1, z), 3, 0x7cc8ff, 0xffffff, 0.25);
          const n = Math.round(10 + R * 3.5);
          for (let i = 0; i < n; i++) { const a = (i / n) * TAU + rnd(0.2), r = R * (0.35 + Math.random() * 0.6); crystal(x + Math.cos(a) * r, z + Math.sin(a) * r, 0.35 + Math.random() * 0.9, (r / R) * 0.32, 1.7 + Math.random() * 0.4); }
          for (const p of o.area ?? []) for (let i = 0; i < 3; i++) crystal(p.x + rnd(1.2), p.z + rnd(1.2), 0.6 + Math.random() * 0.7, 0.2, 2.2);
          run(0.35, k => { const r = R * ease(k); for (let i = 0; i < 8; i++) { const a = Math.random() * TAU; glow.emit(x + Math.cos(a) * r, 0.3 + Math.random() * 0.6, z + Math.sin(a) * r, Math.cos(a) * 3, Math.random() * 2, Math.sin(a) * 3, i % 2 ? 0xffffff : 0x9fd8ff, 0.08, 0.5, { grav: 4, drag: 2 }); } });
          for (let i = 0; i < 14; i++) { const a = Math.random() * TAU, r = Math.random() * R; smoke.emit(x + Math.cos(a) * r, 0.3, z + Math.sin(a) * r, Math.cos(a) * 0.8, 0.15, Math.sin(a) * 0.8, 0xdcefff, 1, 1.8, { grav: 0, drag: 1.5, grow: 1.8, alpha: 0.3, fadeIn: 0.15 }); }
        } else if (el === "lightning") { // relámpagos desde el cielo sobre el área
          for (let i = 0; i < 6; i++) { const a = Math.random() * TAU, r = Math.random() * R, p = new THREE.Vector3(x + Math.cos(a) * r, 0.2, z + Math.sin(a) * r); const dl = i * 0.07; bolt(new THREE.Vector3(p.x + rnd(3), 14, p.z + rnd(3)), p, E.color, 0.2, 0.3, dl); after(dl, () => burst("lightning", p, 0.8)); }
        } else if (el === "light") { // sol naciente / consagración / juicio: sol con rayos y motas que suben
          ground(M.sun, x, z, R, 0xffc94a, 0xfff6da, 1.1);
          ground(M.wave, x, z, R, 0xffd36a, 0xffffff, 0.6, 0.05);
          flash(new THREE.Vector3(x, 1.4, z), 4, 0xffd36a, 0xffffff, 0.35);
          for (let i = 0; i < 40; i++) { const a = Math.random() * TAU, r = Math.random() * R; glow.emit(x + Math.cos(a) * r, 0.2, z + Math.sin(a) * r, 0, 1.5 + Math.random() * 3, 0, i % 2 ? 0xffe9a8 : 0xfff6da, 0.12, 1 + Math.random() * 0.6, { grav: -0.4, drag: 1 }); }
        } else if (el === "shadow") { // bomba de humo
          for (let i = 0; i < 30; i++) { const a = Math.random() * TAU, r = Math.random() * R * 0.8; smoke.emit(x + Math.cos(a) * r * 0.3, 0.5 + Math.random(), z + Math.sin(a) * r * 0.3, Math.cos(a) * r * 1.5, 0.3 + Math.random() * 0.6, Math.sin(a) * r * 1.5, i % 3 ? 0x2a2236 : 0x4b3d66, 0.9, 1.8 + Math.random() * 0.8, { drag: 1.8, grow: 2.2, alpha: 0.65, fadeIn: 0.08 }); }
          flash(new THREE.Vector3(x, 1, z), 2.4, 0x9a7cff, 0xffffff, 0.18);
        } else if (sk.vfx !== "slam" && /Spin|Slice|Horizontal|Throw/.test(sk.anim)) { // físico en remolino: tajos alrededor
          const spin = /Spin|Dualwield/.test(sk.anim);
          const rr = Math.max(1.6, R * 0.55);
          if (/Throw/.test(sk.anim)) { // abanico de cuchillas: estelas en todas direcciones
            for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; for (let j = 0; j < 6; j++) glow.emit(x + Math.cos(a) * 0.6, 1.1, z + Math.sin(a) * 0.6, Math.cos(a) * (12 + j), 0, Math.sin(a) * (12 + j), j ? 0xfff2d0 : c, 0.07, 0.25, { drag: 3 }); }
          } else if (spin) { slash(x, 1.05, z, o.ry, rr, c, { sweep: TAU, dur: 0.4 }); slash(x, 0.95, z, o.ry + Math.PI, rr * 0.9, c, { sweep: TAU, dur: 0.4, delay: 0.18, flip: true }); }
          else slash(x, 1.05, z, o.ry, rr, c, { sweep: Math.PI * 1.6, dur: 0.35 });
          ground(M.wave, x, z, R, c, 0xfff2d0, 0.45, 0.1);
        } else { // físico contra el suelo: onda de choque, polvo y cascotes
          quake(x, z, R, c, /Cheer/.test(sk.anim) ? 0 : 0.12);
        }
        return false;
      }
      if (sk.kind === "buff" || sk.kind === "heal") { // columna de motas y aro
        const cc = sk.kind === "heal" && el === "physical" ? 0x9fe6a0 : c;
        if (el === "physical" || el === "shadow") ground(M.wave, x, z, 2.2, cc, 0xffffff, 0.6); // sin runas: no es magia
        else ground(el === "light" || sk.kind === "heal" ? M.sun : M.circle, x, z, 1.8, cc, E.glow, 0.9);
        for (let i = 0; i < 36; i++) { const a = Math.random() * TAU, r = 0.4 + Math.random() * 0.6; glow.emit(x + Math.cos(a) * r, 0.2 + Math.random() * 0.5, z + Math.sin(a) * r, -Math.sin(a) * 1.2, 1.6 + Math.random() * 2.2, Math.cos(a) * 1.2, i % 2 ? E.glow : cc, 0.1, 0.8 + Math.random() * 0.4, { grav: -0.3, drag: 1 }); }
        if (sk.vfx === "wisp") { // fuego fatuo / bendición: un orbe que sube y se deshace en motas sobre ti y los cercanos
          const p0 = new THREE.Vector3(x, 1.5, z);
          run(1.1, (k, dtk) => { const y = 1.5 + 1.4 * k; if (Math.random() < dtk * 60) glow.emit(x + rnd(0.3), y, z + rnd(0.3), rnd(0.6), 0.5, rnd(0.6), Math.random() < 0.5 ? E.glow : c, 0.3 * (1 - k) + 0.1, 0.5, { drag: 2 }); });
          flash(p0, 2.4, c, E.glow, 0.5); ground(M.wave, x, z, sk.radius ?? 3, c, E.glow, 0.8);
        }
        if (sk.vfx === "tension") { // subida de tensión: chispazos alrededor del cuerpo
          for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, b0 = new THREE.Vector3(x + Math.cos(a) * 1.05, 0.5 + Math.random() * 0.5, z + Math.sin(a) * 1.05); bolt(b0, b0.clone().add(new THREE.Vector3(rnd(0.6), 0.9 + Math.random() * 0.7, rnd(0.6))), E.color, 0.08, 0.4, i * 0.04); }
          burst("lightning", new THREE.Vector3(x, 1, z), 0.8);
        }
        if (el === "arcane" && sk.kind === "buff") { // escudo de maná: burbuja violeta breve
          const s = shells.find(q => q.id === -1);
          if (s) { s.id = -2; s.mesh.position.set(x, 1, z); s.mesh.scale.set(0.9, 1.15, 0.9); (s.u.uColor!.value as THREE.Color).setHex(c); s.u.uFire!.value = 0;
            run(0.8, k => { s.mesh.visible = true; s.u.uAlpha!.value = 1.4 * (1 - k); s.mesh.scale.setScalar(0.9 + 0.4 * ease(k)); }, 0, () => { s.id = -1; s.mesh.visible = false; }); }
        }
        return false;
      }
      return false;
    },
    /** Golpe con elemento (evento `hit`): un pequeño remate sobre el impacto normal. `dot`: tic de quemadura. */
    hit(el: ElementId, p: THREE.Vector3, dot: boolean, delay = 0) {
      after(delay, () => {
        if (el === "fire") {
          for (let i = 0; i < (dot ? 7 : 10); i++) glow.emit(p.x + rnd(0.5), p.y - 0.3 + rnd(0.6), p.z + rnd(0.5), rnd(0.8), 1 + Math.random() * 2, rnd(0.8), Math.random() < 0.5 ? 0xffb347 : 0xff5a10, 0.18 + Math.random() * 0.2, 0.45, { grav: -1, drag: 2, grow: 0.5 });
          if (dot) smoke.emit(p.x, p.y + 0.3, p.z, 0, 0.8, 0, 0x6e655d, 0.4, 1, { grav: -0.3, grow: 1.4, alpha: 0.2, fadeIn: 0.2 });
        } else if (el === "frost") { for (let i = 0; i < 8; i++) glow.emit(p.x, p.y, p.z, rnd(5), Math.random() * 3, rnd(5), i % 2 ? 0xffffff : 0x9fd8ff, 0.07, 0.4, { grav: 9 }); }
        else if (el === "lightning") { for (let i = 0; i < 10; i++) glow.emit(p.x, p.y, p.z, rnd(9), Math.random() * 5, rnd(9), 0xf4f6ff, 0.05, 0.25, { grav: 14, drag: 2 }); }
        else if (el === "water") { for (let i = 0; i < 9; i++) glow.emit(p.x, p.y, p.z, rnd(5), 1 + Math.random() * 3, rnd(5), i % 2 ? 0xbfe5ff : 0x5aa8e0, 0.08, 0.45, { grav: 12 }); }
        else if (el === "arcane") { for (let i = 0; i < 8; i++) glow.emit(p.x, p.y, p.z, rnd(3), rnd(3), rnd(3), i % 2 ? 0xf0dcff : 0xb36bff, 0.09, 0.5, { drag: 3 }); }
        else if (el === "light") { for (let i = 0; i < 8; i++) glow.emit(p.x + rnd(0.5), p.y, p.z + rnd(0.5), 0, 1.5 + Math.random() * 2, 0, 0xfff6da, 0.1, 0.6, { drag: 1 }); }
        else if (el === "shadow") { for (let i = 0; i < 5; i++) smoke.emit(p.x, p.y, p.z, rnd(2), rnd(2), rnd(2), 0x2a2236, 0.4, 0.6, { drag: 3, grow: 1.4, alpha: 0.5 }); }
      });
    },
    /** Cada fotograma: tareas, partículas, cristales y estados de elemento de lo que se ve (`list`). */
    update(dt: number, list: StatusView[], viewH = innerHeight * Math.min(devicePixelRatio, 2)) {
      time += dt;
      if (warm > 0 && --warm === 0) warmUp(false);
      for (let i = tasks.length - 1; i >= 0; i--) {
        const t = tasks[i]!; t.t += dt;
        if (t.t < 0) continue;
        const k = t.dur > 0 ? Math.min(1, t.t / t.dur) : 1;
        t.fn(k, dt);
        if (k >= 1) { tasks.splice(i, 1); t.end?.(); }
      }
      for (const d of decals) if (d.busy) { d.u.uTime!.value = time; if (d.bill) d.mesh.quaternion.copy(camera.quaternion); }
      // estados: llamas y envoltura naranja (quemándose), envoltura azul, destellos y suelo escarchado (ralentizada/helada)
      const seen = new Set<number>();
      for (const v of list) {
        if (!v.fx) continue;
        seen.add(v.id);
        let st = statusAcc.get(v.id); if (!st) statusAcc.set(v.id, st = { burn: 0, frost: 0, fd: null });
        const burn = (v.fx & FX_BURN) !== 0, slow = (v.fx & FX_SLOW) !== 0;
        let sh = shells.find(s => s.id === v.id);
        if (!sh) { sh = shells.find(s => s.id === -1); if (sh) sh.id = v.id; }
        if (sh) {
          sh.mesh.visible = true; sh.mesh.position.set(v.x, v.y + v.h * 0.5, v.z); sh.mesh.scale.set(v.r * 0.85, v.h * 0.62, v.r * 0.85);
          (sh.u.uColor!.value as THREE.Color).setHex(slow ? (v.stun ? 0xbfe6ff : 0x5fb4ff) : 0xff6a1f);
          sh.u.uFire!.value = slow ? 0 : 1; sh.u.uTime!.value = time; sh.u.uAlpha!.value = slow ? (v.stun ? 1.2 : 0.8) : 0.55;
        }
        if (burn) {
          st.burn += dt * 34;
          while (st.burn >= 1) { st.burn--; glow.emit(v.x + rnd(v.r * 0.9), v.y + 0.2 + Math.random() * v.h * 0.7, v.z + rnd(v.r * 0.9), rnd(0.4), 1.2 + Math.random() * 1.6, rnd(0.4), Math.random() < 0.5 ? 0xffb347 : 0xff5a10, 0.2 + Math.random() * 0.22, 0.35 + Math.random() * 0.2, { grav: -1.2, drag: 2, grow: -0.4 }); if (Math.random() < 0.1) smoke.emit(v.x + rnd(0.4), v.y + v.h * 0.8, v.z + rnd(0.4), 0, 0.9, 0, 0x6e655d, 0.35, 1.1, { grav: -0.3, grow: 1.5, alpha: 0.2, fadeIn: 0.2 }); }
        }
        if (slow) {
          st.frost += dt * (v.stun ? 16 : 8);
          while (st.frost >= 1) { st.frost--; glow.emit(v.x + rnd(v.r), v.y + Math.random() * v.h, v.z + rnd(v.r), 0, -0.2, 0, Math.random() < 0.5 ? 0xffffff : 0xbfe6ff, 0.06 + Math.random() * 0.05, 0.6, { drag: 1, fadeIn: 0.3 }); }
          if (!st.fd) { st.fd = dec(M.frost, 0x8fd2ff, 0xffffff, { alpha: 0.7, sweep: 0 }); if (st.fd) { st.fd.mesh.rotation.x = -Math.PI / 2; st.fd.u.uK!.value = 0.85; } }
          if (st.fd) { st.fd.mesh.visible = true; st.fd.mesh.position.set(v.x, 0.11, v.z); st.fd.mesh.scale.setScalar(v.r * 1.3); st.fd.u.uAlpha!.value = v.stun ? 0.9 : 0.55; }
        } else if (st.fd) { free(st.fd); st.fd = null; }
      }
      for (const [id, st] of statusAcc) if (!seen.has(id)) { if (st.fd) free(st.fd); statusAcc.delete(id); }
      for (const s of shells) if (s.id >= 0 && !seen.has(s.id)) { s.id = -1; s.mesh.visible = false; }
      stepCrystals();
      const scale = viewH / 1.05;
      glow.update(dt, scale); smoke.update(dt, scale);
    },
    /** Para pruebas: cuántas placas, rayos y partículas hay vivas. */
    stats() { return { decals: decals.filter(d => d.busy).length, bolts: bolts.filter(b => b.busy).length, crystals: crystals.length, tasks: tasks.length }; },
  };
  return api;
}
export type SpellFx = ReturnType<typeof createSpellFx>;
