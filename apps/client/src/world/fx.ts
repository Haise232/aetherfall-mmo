import * as THREE from "three";

// Efectos breves de las habilidades: anillos que se expanden en el suelo y proyectiles.
type Obj = THREE.Mesh | THREE.Points;
interface Item { m: Obj; t: number; dur: number; own: boolean; step(k: number, m: Obj): void }
const ringGeo = new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);
const ballGeo = new THREE.IcosahedronGeometry(0.24, 1);
const mat = (color: number) => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide });

// ---- Partículas de impacto: dos bolsas fijas de puntos (aditiva para chispas y destellos, normal para salpicaduras y
// polvo) que se reutilizan en anillo. Nada de geometrías ni luces nuevas por golpe: solo se reescriben atributos.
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
uniform float uHard; varying vec3 vColor; varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, uHard, d) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}`;
interface Pool { pts: THREE.Points; pos: Float32Array; col: Float32Array; size: Float32Array; alpha: Float32Array; vel: Float32Array; life: Float32Array; max: Float32Array; s0: Float32Array; grow: Float32Array; grav: Float32Array; drag: Float32Array; a0: Float32Array; next: number; live: number }
function makePool(scene: THREE.Scene, n: number, additive: boolean): Pool {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  const m = new THREE.ShaderMaterial({ vertexShader: PART_VS, fragmentShader: PART_FS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uScale: { value: 500 }, uHard: { value: additive ? 0.0 : 0.32 } } });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 9; pts.visible = false; scene.add(pts);
  return { pts, pos, col, size, alpha, vel: new Float32Array(n * 3), life: new Float32Array(n), max: new Float32Array(n).fill(1), s0: new Float32Array(n), grow: new Float32Array(n), grav: new Float32Array(n), drag: new Float32Array(n), a0: new Float32Array(n), next: 0, live: 0 };
}
const tmpC = new THREE.Color();

/** Material de quien recibe el golpe: decide qué salta (chispas, sangre oscura, astillas de hueso, polvo de roca...). */
export type ImpactKind = "armor" | "beast" | "ichor" | "bone" | "stone" | "scale";
/** Algo que se anima con `update(dt, ...)`: personaje, criatura o dragón (el parón de impacto escala su dt). */
export interface Animated { update(dt: number, ...rest: never[]): void }
interface Knock { obj: THREE.Object3D; dx: number; dz: number; amp: number; t: number; ox: number; oz: number; death: boolean; hold?: () => boolean; tilt?: THREE.Object3D; tiltMax: number; sinkAt: number; depth: number }
const kAxis = new THREE.Vector3(), kQ = new THREE.Quaternion(), kQ2 = new THREE.Quaternion();
const frozen = new WeakMap<object, number>(), wrapped = new WeakSet<object>();

// Flecha: a lo largo de +Z (lookAt apunta +Z hacia el destino), astil, punta de hierro y plumas
const arrowShaft = new THREE.CylinderGeometry(0.018, 0.018, 0.8, 5).rotateX(Math.PI / 2);
const arrowHead = new THREE.ConeGeometry(0.045, 0.14, 6).rotateX(Math.PI / 2).translate(0, 0, 0.46);
const arrowFletch = new THREE.BoxGeometry(0.1, 0.008, 0.16).translate(0, 0, -0.34);
const arrowWood = new THREE.MeshBasicMaterial({ color: 0x8a5a2b }), arrowIron = new THREE.MeshBasicMaterial({ color: 0xb8bcc4 }), arrowFeather = new THREE.MeshBasicMaterial({ color: 0xe9e2cf, side: THREE.DoubleSide });
export function createFx(scene: THREE.Scene) {
  const items: Item[] = [];
  const glowPool = makePool(scene, 420, true), dirtPool = makePool(scene, 420, false); // (también las usa envFx: brasas, humo, polvo y hojas)
  /** Emite una partícula. Velocidad en m/s, vida en s, `grow`: cuánto crece el tamaño a lo largo de la vida. */
  const emit = (p: Pool, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, size: number, life: number, o: { grow?: number; grav?: number; drag?: number; alpha?: number } = {}) => {
    const i = p.next; p.next = (p.next + 1) % p.life.length;
    p.pos.set([x, y, z], i * 3); p.vel.set([vx, vy, vz], i * 3); tmpC.setHex(color); p.col.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
    p.s0[i] = size; p.size[i] = size; p.life[i] = 0; p.max[i] = life; p.grow[i] = o.grow ?? 0; p.grav[i] = o.grav ?? 9; p.drag[i] = o.drag ?? 1.5; p.a0[i] = o.alpha ?? 1; p.alpha[i] = p.a0[i]!;
    p.live = Math.max(p.live, 1); p.pts.visible = true;
  };
  const stepPool = (p: Pool, dt: number, scale: number) => {
    if (!p.pts.visible) return;
    let live = 0;
    for (let i = 0; i < p.life.length; i++) {
      if (p.alpha[i]! <= 0) continue;
      const l = (p.life[i]! += dt), k = l / p.max[i]!;
      if (k >= 1) { p.alpha[i] = 0; continue; }
      live++;
      const j = i * 3, dr = Math.exp(-p.drag[i]! * dt);
      p.vel[j] = p.vel[j]! * dr; p.vel[j + 2] = p.vel[j + 2]! * dr; p.vel[j + 1] = p.vel[j + 1]! * dr - p.grav[i]! * dt;
      p.pos[j] = p.pos[j]! + p.vel[j]! * dt; p.pos[j + 1] = Math.max(0.03, p.pos[j + 1]! + p.vel[j + 1]! * dt); p.pos[j + 2] = p.pos[j + 2]! + p.vel[j + 2]! * dt;
      if (p.pos[j + 1] === 0.03) { p.vel[j] = p.vel[j]! * 0.5; p.vel[j + 2] = p.vel[j + 2]! * 0.5; p.vel[j + 1] = 0; } // se queda en el suelo
      p.size[i] = p.s0[i]! * (1 + p.grow[i]! * k);
      p.alpha[i] = p.a0[i]! * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
    }
    p.live = live; p.pts.visible = live > 0;
    (p.pts.material as THREE.ShaderMaterial).uniforms.uScale!.value = scale;
    const g = p.pts.geometry; for (const n of ["position", "aSize", "aAlpha", "aColor"]) (g.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
  };
  const knocks = new Map<THREE.Object3D, Knock>();
  const clearKnock = (k: Knock) => { k.obj.position.x -= k.ox; k.obj.position.z -= k.oz; k.ox = k.oz = 0; k.tilt?.quaternion.identity(); knocks.delete(k.obj); };
  /** `delay`: segundos antes de aparecer. `own`: la geometría es solo suya y se libera al terminar. */
  const add = (m: Obj, dur: number, step: Item["step"], delay = 0, own = false) => { m.renderOrder = 8; m.visible = delay <= 0; scene.add(m); items.push({ m, t: -delay, dur, own, step }); step(0, m); };
  const glow = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const api = {
    /** Partícula suelta para otros módulos (envFx): `glow` = aditiva (brasas, chispas), si no, polvo o humo. */
    particle(glow: boolean, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, size: number, life: number, o: { grow?: number; grav?: number; drag?: number; alpha?: number } = {}) {
      emit(glow ? glowPool : dirtPool, x, y, z, vx, vy, vz, color, size, life, o);
    },
    /** Anillo que crece hasta `radius` y se desvanece. */
    ring(x: number, z: number, radius: number, color: number, dur = 0.45, y = 0.14, delay = 0) {
      const m = new THREE.Mesh(ringGeo, mat(color)); m.position.set(x, y, z);
      add(m, dur, (k, o) => { const e = 1 - (1 - k) * (1 - k); o.scale.setScalar(Math.max(0.01, radius * e)); (o.material as THREE.MeshBasicMaterial).opacity = 1 - k * k; }, delay);
    },
    /** Proyectil de `from` a `to`; al llegar deja un anillo pequeño. */
    bolt(from: THREE.Vector3, to: THREE.Vector3, color: number) {
      const m = new THREE.Mesh(ballGeo, mat(color)), a = from.clone(), b = to.clone();
      add(m, Math.min(0.35, 0.08 + a.distanceTo(b) * 0.018), (k, o) => { o.position.lerpVectors(a, b, k); if (k >= 1) api.ring(b.x, b.z, 1.3, color, 0.3, b.y); });
    },
    /** Flecha del explorador: vuela en un arco suave de `from` a `to`, apuntando hacia donde va, y deja una estela tenue. */
    arrow(from: THREE.Vector3, to: THREE.Vector3) {
      const a = from.clone(), b = to.clone(), L = a.distanceTo(b), h = Math.min(0.9, L * 0.04), prev = a.clone();
      // el astil es la malla principal (su material se libera al terminar); punta y plumas cuelgan de él con materiales compartidos
      const m = new THREE.Mesh(arrowShaft, arrowWood.clone()), f2 = new THREE.Mesh(arrowFletch, arrowFeather); f2.rotation.z = Math.PI / 2;
      m.add(new THREE.Mesh(arrowHead, arrowIron), new THREE.Mesh(arrowFletch, arrowFeather), f2);
      add(m, Math.min(0.35, 0.08 + L * 0.018), (k, o) => {
        prev.copy(o.position);
        o.position.lerpVectors(a, b, k); o.position.y += Math.sin(Math.PI * k) * h;
        if (k > 0) { o.lookAt(prev.lerp(o.position, 2)); emit(glowPool, o.position.x, o.position.y, o.position.z, 0, 0, 0, 0xfff1c8, 0.08, 0.18, { grav: 0, alpha: 0.5 }); }
        else o.lookAt(b);
        if (k >= 1) o.visible = false;
      });
    },
    /** Escupitajo o piedra lanzada: bola que vuela en arco de `from` a `to` en `dur` s y salpica al llegar. */
    lob(from: THREE.Vector3, to: THREE.Vector3, color: number, dur: number, size = 0.7) {
      const m = new THREE.Mesh(ballGeo, mat(color)), a = from.clone(), b = to.clone(), h = Math.min(2.2, 0.4 + a.distanceTo(b) * 0.15);
      add(m, dur, (k, o) => {
        o.position.lerpVectors(a, b, k); o.position.y += Math.sin(Math.PI * k) * h; o.scale.setScalar(size * (1 + Math.sin(k * 30) * 0.08));
        if (k >= 1) { o.visible = false; for (let i = 0; i < 6; i++) emit(dirtPool, b.x, b.y, b.z, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, color, 0.13, 0.5, { grav: 10 }); }
      });
    },
    /** Rayo recto de luz entre dos puntos que se afina y desvanece. */
    beam(from: THREE.Vector3, to: THREE.Vector3, color: number, width = 0.16, dur = 0.5, delay = 0) {
      const len = from.distanceTo(to), g = new THREE.CylinderGeometry(1, 1, len, 8, 1, true);
      const m = new THREE.Mesh(g, glow(color, 0.6)); m.position.copy(from).add(to).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      add(m, dur, (k, o) => { const w = width * (1 - k * 0.7); o.scale.set(w, 1, w); (o.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k * k); }, delay, true);
    },
    /** Bendición de la diosa: un rayo baja desde la estatua, una columna de luz envuelve al personaje,
     *  suben espirales de chispas doradas y se abren ondas en el suelo. `big`: versión completa (transformación). */
    bless(pos: THREE.Vector3, from: THREE.Vector3, big: boolean) {
      const GOLD = 0xffd98a, WHITE = 0xfff6da, x = pos.x, z = pos.z, D = big ? 4.2 : 2.6;
      api.beam(from, new THREE.Vector3(x, 1.2, z), WHITE, 0.16, 1.1);
      api.beam(from, new THREE.Vector3(x, 1.2, z), GOLD, 0.4, 1.5, 0.1);
      // columna de luz: crece de golpe, respira y se apaga
      for (const [r, op, col] of [[1.25, 0.16, GOLD], [0.65, 0.2, WHITE]] as const) {
        const H = 16, g = new THREE.CylinderGeometry(r * 0.85, r, H, 24, 1, true); g.translate(0, H / 2, 0);
        const m = new THREE.Mesh(g, glow(col, op)); m.position.set(x, 0.05, z);
        add(m, D, (k, o) => {
          const grow = Math.min(1, k * 9), fade = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3, w = (0.25 + 0.75 * grow) * (1 + Math.sin(k * 40) * 0.05) * (0.6 + 0.4 * fade);
          o.scale.set(w, grow, w); (o.material as THREE.MeshBasicMaterial).opacity = op * fade;
        }, 0.35, true);
      }
      // destello a los pies y ondas sucesivas
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), glow(WHITE, 0.8)); disc.position.set(x, 0.16, z);
      add(disc, 0.9, (k, o) => { o.scale.setScalar(0.4 + k * 3.4); (o.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k); }, 0.35, true);
      for (let i = 0; i < (big ? 5 : 3); i++) {
        const m = new THREE.Mesh(ringGeo, glow(i % 2 ? WHITE : GOLD)); m.position.set(x, 0.15 + i * 0.01, z);
        add(m, 1.1, (k, o) => { const e = 1 - (1 - k) * (1 - k); o.scale.setScalar(Math.max(0.01, (3 + i * 0.9) * e)); (o.material as THREE.MeshBasicMaterial).opacity = 1 - k * k; }, 0.4 + i * 0.45);
      }
      // chispas que suben en doble espiral
      const N = big ? 140 : 70, arr = new Float32Array(N * 3), seed = Array.from({ length: N }, (_, i) => ({ a: (i / N) * Math.PI * 10 + (i % 2) * Math.PI, r: 0.5 + ((i * 37) % 23) / 23 * 1.1, o: i / N, s: 0.7 + ((i * 13) % 7) / 7 * 0.6 }));
      const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffe9a8, size: 0.16, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
      pts.frustumCulled = false;
      add(pts, D + 0.6, (k, o) => {
        const tt = k * (D + 0.6);
        for (let i = 0; i < N; i++) {
          const p = seed[i]!, life = (tt * 0.42 * p.s + p.o) % 1, a = p.a + tt * 2.4, rr = p.r * (1 - life * 0.55);
          arr[i * 3] = x + Math.cos(a) * rr; arr[i * 3 + 1] = 0.1 + life * 6.5; arr[i * 3 + 2] = z + Math.sin(a) * rr;
        }
        (o.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (o.material as THREE.PointsMaterial).opacity = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
      }, 0.35, true);
      if (big) { // alas de luz que se abren tras el personaje
        for (const s of [-1, 1]) {
          const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(1.4, 1.9, 3.0, 2.3); sh.quadraticCurveTo(2.2, 1.1, 2.4, 0.2); sh.quadraticCurveTo(1.5, 0.5, 1.5, -0.5); sh.quadraticCurveTo(0.8, -0.1, 0.6, -0.9); sh.quadraticCurveTo(0.2, -0.4, 0, 0);
          const m = new THREE.Mesh(new THREE.ShapeGeometry(sh, 10), glow(WHITE, 0.55)); m.position.set(x, 1.7, z); m.rotation.y = from.clone().sub(pos).setY(0).lengthSq() > 0.01 ? Math.atan2(from.x - x, from.z - z) : 0;
          add(m, 2.6, (k, o) => {
            const open = Math.min(1, k * 2.5), e = 1 - (1 - open) * (1 - open);
            o.scale.set(s * e * (1 + Math.sin(k * 14) * 0.04), 0.4 + 0.6 * e, 1); o.position.y = 1.7 + k * 0.5;
            (o.material as THREE.MeshBasicMaterial).opacity = 0.55 * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
          }, 1.2, true);
        }
      }
    },
    /**
     * Cambio de forma del administrador (Ñ): como la bendición pero del color de la clase nueva y sin
     * estatua: rayo del cielo, columna de luz, ondas, espiral de chispas y, en las formas bendecidas, alas.
     */
    transform(pos: THREE.Vector3, color: number, wings: boolean) {
      const WHITE = 0xfff6da, x = pos.x, z = pos.z, D = 3.2;
      api.beam(new THREE.Vector3(x, 13, z), new THREE.Vector3(x, 1.2, z), WHITE, 0.14, 0.8);
      api.beam(new THREE.Vector3(x, 13, z), new THREE.Vector3(x, 1.2, z), color, 0.4, 1.1, 0.08);
      // columna de luz del color de la clase: crece, respira y se apaga
      for (const [r, op, col] of [[1.3, 0.15, color], [0.7, 0.2, WHITE]] as const) {
        const H = 12, g = new THREE.CylinderGeometry(r * 0.85, r, H, 24, 1, true); g.translate(0, H / 2, 0);
        const m = new THREE.Mesh(g, glow(col, op)); m.position.set(x, 0.05, z);
        add(m, D, (k, o) => {
          const grow = Math.min(1, k * 8), fade = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3, w = (0.25 + 0.75 * grow) * (1 + Math.sin(k * 40) * 0.05) * (0.6 + 0.4 * fade);
          o.scale.set(w, grow, w); (o.material as THREE.MeshBasicMaterial).opacity = op * fade;
        }, 0.25, true);
      }
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), glow(WHITE, 0.8)); disc.position.set(x, 0.16, z);
      add(disc, 0.9, (k, o) => { o.scale.setScalar(0.4 + k * 3.2); (o.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k); }, 0.25, true);
      for (let i = 0; i < 5; i++) {
        const m = new THREE.Mesh(ringGeo, glow(i % 2 ? WHITE : color)); m.position.set(x, 0.15 + i * 0.01, z);
        add(m, 1.1, (k, o) => { const e = 1 - (1 - k) * (1 - k); o.scale.setScalar(Math.max(0.01, (2.6 + i * 0.8) * e)); (o.material as THREE.MeshBasicMaterial).opacity = 1 - k * k; }, 0.3 + i * 0.4);
      }
      // chispas que suben en doble espiral
      const N = 110, arr = new Float32Array(N * 3), seed = Array.from({ length: N }, (_, i) => ({ a: (i / N) * Math.PI * 10 + (i % 2) * Math.PI, r: 0.5 + ((i * 37) % 23) / 23 * 1.1, o: i / N, s: 0.7 + ((i * 13) % 7) / 7 * 0.6 }));
      const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffe9a8, size: 0.16, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
      pts.frustumCulled = false;
      add(pts, D + 0.6, (k, o) => {
        const tt = k * (D + 0.6);
        for (let i = 0; i < N; i++) {
          const p = seed[i]!, life = (tt * 0.42 * p.s + p.o) % 1, a = p.a + tt * 2.4, rr = p.r * (1 - life * 0.55);
          arr[i * 3] = x + Math.cos(a) * rr; arr[i * 3 + 1] = 0.1 + life * 5.5; arr[i * 3 + 2] = z + Math.sin(a) * rr;
        }
        (o.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (o.material as THREE.PointsMaterial).opacity = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
      }, 0.25, true);
      // pétalos de luz que saltan alrededor
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2, v = 2 + (i % 5) * 0.5;
        emit(glowPool, x, 0.4 + (i % 3) * 0.5, z, Math.cos(a) * v, 2.2 + (i % 4) * 0.7, Math.sin(a) * v, i % 3 ? color : WHITE, 0.1, 0.8, { grav: 5, grow: 1.2 });
      }
      if (wings) api.bless(pos, new THREE.Vector3(x, 13, z), true); // alas de luz para las formas bendecidas
    },
    /**
     * Impacto en (x, y, z), a la altura del pecho: destello breve y unas pocas partículas según el material de quien lo
     * recibe. `dx, dz`: dirección del golpe (de atacante a víctima); `power` 0..1; `magic`: color del hechizo si lo es.
     */
    impact(x: number, y: number, z: number, kind: ImpactKind, power: number, dx = 0, dz = 0, magic?: number) {
      const p = Math.max(0.2, Math.min(1, power)), L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
      const r = (a: number) => (Math.random() - 0.5) * a;
      // destello en el punto de impacto: dos puntos grandes aditivos de vida cortísima
      emit(glowPool, x, y, z, 0, 0, 0, magic ?? 0xfff2d0, 0.4 + p * 0.5, 0.08 + p * 0.04, { grav: 0, grow: 0.5, alpha: 0.8 });
      emit(glowPool, x, y, z, 0, 0, 0, magic ?? 0xffa050, 0.3 + p * 0.3, 0.13, { grav: 0, grow: 1, alpha: 0.55 });
      const spray = (pool: Pool, n: number, color: number, sp: number, size: number, life: number, up: number, o: { grow?: number; grav?: number; drag?: number; alpha?: number } = {}) => {
        for (let i = 0; i < n; i++) {
          const s = sp * (0.5 + Math.random()), cx = ux + r(1.6), cz = uz + r(1.6);
          emit(pool, x + r(0.15), y + r(0.2), z + r(0.15), cx * s, up * (0.3 + Math.random()) + r(1), cz * s, color, size * (0.7 + Math.random() * 0.6), life * (0.7 + Math.random() * 0.6), o);
        }
      };
      const n = Math.round(4 + p * 6);
      if (magic !== undefined) spray(glowPool, n, magic, 3.2, 0.14, 0.4, 2, { grav: 2 });
      switch (kind) {
        case "armor": spray(glowPool, n, 0xffd27a, 5.5, 0.09, 0.32, 3, { grav: 12, drag: 0.6 }); break;
        case "bone": spray(glowPool, Math.ceil(n / 2), 0xffe2a8, 5, 0.08, 0.28, 3, { grav: 12, drag: 0.6 }); spray(dirtPool, n, 0xd9cfb2, 2.6, 0.11, 0.55, 2.5, { grav: 10 }); break;
        case "stone": spray(glowPool, Math.ceil(n / 3), 0xffd27a, 5, 0.08, 0.25, 3, { grav: 12 }); spray(dirtPool, n, 0x8d877a, 1.2, 0.35, 0.8, 1.2, { grav: -0.3, grow: 1.6, drag: 2.5, alpha: 0.55 }); break;
        case "ichor": spray(dirtPool, n, 0x4f5d1c, 3, 0.12, 0.6, 2.5, { grav: 11 }); break;
        case "scale": spray(glowPool, Math.ceil(n / 2), 0xffc070, 5, 0.1, 0.3, 3, { grav: 12 }); spray(dirtPool, Math.ceil(n / 2), 0x3a0f0c, 3, 0.13, 0.6, 2.5, { grav: 11 }); break;
        default: spray(dirtPool, n, 0x4a0e0e, 3, 0.12, 0.6, 2.5, { grav: 11 }); // bestias: salpicadura oscura
      }
    },
    /** Nube de polvo a ras de suelo (caídas, golpes pesados). */
    dust(x: number, z: number, radius = 0.8, color = 0x9a8c74, n = 8) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.5, s = 0.8 + Math.random() * 0.8;
        emit(dirtPool, x + Math.cos(a) * radius * 0.4, 0.15, z + Math.sin(a) * radius * 0.4, Math.cos(a) * s * radius, 0.3 + Math.random() * 0.4, Math.sin(a) * s * radius, color, 0.45, 0.9, { grav: -0.2, grow: 1.8, drag: 2.2, alpha: 0.5 });
      }
    },
    /**
     * Retroceso visual: desplaza `obj` (nodo cuyo x/z nadie más fija; en main.ts el `rot` de la vista) un poco en la
     * dirección (dx, dz) y lo devuelve. Con `death`: se desliza y se queda, inclina `tilt` hacia esa dirección y, desde
     * `sinkAt` s, lo hunde `depth` m (sumado a la altura que fija main.ts cada fotograma), mientras `hold()` sea cierto.
     */
    knock(obj: THREE.Object3D, dx: number, dz: number, amp: number, o: { death?: boolean; hold?: () => boolean; tilt?: THREE.Object3D; tiltMax?: number; sinkAt?: number; depth?: number } = {}) {
      const prev = knocks.get(obj); if (prev) { if (prev.death && !o.death) return; clearKnock(prev); }
      const L = Math.hypot(dx, dz); if (L < 1e-4) { dx = 0; dz = 1; } else { dx /= L; dz /= L; }
      knocks.set(obj, { obj, dx, dz, amp, t: 0, ox: 0, oz: 0, death: !!o.death, hold: o.hold, tilt: o.tilt, tiltMax: o.tiltMax ?? 0.3, sinkAt: o.sinkAt ?? Infinity, depth: o.depth ?? 1 });
    },
    /** Parón de impacto: durante `sec` s el `update` de `target` avanza casi nada (solo su animación; ni el juego ni la red). */
    freeze(target: Animated | undefined, sec: number) {
      if (!target) return;
      if (!wrapped.has(target)) {
        wrapped.add(target);
        const orig = target.update.bind(target) as (dt: number, ...rest: never[]) => void;
        target.update = (dt: number, ...rest: never[]) => orig((frozen.get(target) ?? 0) > performance.now() ? dt * 0.06 : dt, ...rest);
      }
      frozen.set(target, Math.max(frozen.get(target) ?? 0, performance.now() + sec * 1000));
    },
    update(dt: number, viewH = innerHeight * Math.min(devicePixelRatio, 2)) {
      const scale = viewH / 1.05; // px por metro a 1 m de distancia (fov ~55°)
      stepPool(glowPool, dt, scale); stepPool(dirtPool, dt, scale);
      for (const k of knocks.values()) {
        k.t += dt;
        k.obj.position.x -= k.ox; k.obj.position.z -= k.oz;
        let d: number;
        if (k.death) {
          if (k.hold && !k.hold()) { k.ox = k.oz = 0; clearKnock(k); continue; }
          const u = Math.min(1, k.t / 0.45); d = k.amp * (1 - (1 - u) * (1 - u) * (1 - u)); // se desliza y frena
          if (k.tilt) { // se vence hacia donde lo empujó el golpe (eje = arriba × dirección, pasado al marco del padre)
            const parent = k.tilt.parent; kAxis.set(k.dz, 0, -k.dx);
            if (parent) { parent.getWorldQuaternion(kQ2).invert(); kAxis.applyQuaternion(kQ2); }
            const e = Math.min(1, k.t / 0.5), a = k.tiltMax * (e < 1 ? Math.sin(e * Math.PI * 0.5) * (1 + 0.15 * Math.sin(e * Math.PI)) : 1);
            k.tilt.quaternion.copy(kQ.setFromAxisAngle(kAxis.normalize(), a));
          }
          if (k.t > k.sinkAt) { const s = Math.min(1, (k.t - k.sinkAt) / 0.9); k.obj.position.y -= k.depth * s * s; }
        } else {
          const u = k.t / 0.3; if (u >= 1) { k.ox = k.oz = 0; knocks.delete(k.obj); continue; }
          d = k.amp * (u < 0.2 ? Math.sin((u / 0.2) * Math.PI * 0.5) : (1 + Math.cos(((u - 0.2) / 0.8) * Math.PI)) / 2);
        }
        k.ox = k.dx * d; k.oz = k.dz * d;
        k.obj.position.x += k.ox; k.obj.position.z += k.oz;
      }
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i]!; it.t += dt;
        if (it.t < 0) continue;
        it.m.visible = true;
        const k = Math.min(1, it.t / it.dur); it.step(k, it.m);
        if (k >= 1) { scene.remove(it.m); (it.m.material as THREE.Material).dispose(); if (it.own) it.m.geometry.dispose(); items.splice(i, 1); }
      }
    },
  };
  return api;
}
