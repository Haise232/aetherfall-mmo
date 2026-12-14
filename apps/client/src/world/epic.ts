import * as THREE from "three";
import { ELEMENTS, EPICS, chantLine, epicKey, epicRadius, type EpicKey, type SkillDef, type WeatherKind } from "@mmorpg/shared";
import { Character, playerLook } from "../models/character";
import { Builder, E, Parts, TAU, Tasks, boltPts, clamp01, dispose, glowMat, lerp, matsOf, noise, polyTube, rnd, rr, smooth, solidMat } from "./epicKit";
import type { Weather } from "./weather";

// Definitivas épicas (portadas del cliente Godot, scripts/main.gd): el conjuro con su recitado, la postura y la cámara
// de cine, y el golpe de cada una. El servidor lleva el conjuro (evento «chant»), lo rompe si te mueves («chantEnd») y
// al acabar manda el «cast» de siempre; aquí solo se dibuja (también lo que lanzan los demás jugadores).
//  · El Purgatorio (Mago de Fuego): el rey del infierno sube de una sima en su trono y entrega su fuego; anillos de
//    pilares de llamas, muros de fuego, lluvia de meteoros y el cielo rojo.
//  · Ecatombe (Mago de Rayo): un remolino de nubes con un ojo de luz se forma sobre el mago; cae un rayo colosal,
//    la descarga corre por el suelo y llueven rayos sobre el campo.
//  · Era de hielo (Mago de Hielo): el suelo se congela, brota un glaciar y oleadas de picos de hielo; ventisca.
//  · Tsunami (Mago de Agua): el agua brota y gira alrededor del mago; una ola gigante barre el círculo y lo inunda.
//  · Espada del Juicio (Paladín): de rodillas reza, el cielo se abre sobre el pecador y cae una espada de luz colosal.
//  · Prisión de Yggdrasil (Bárbaro): ruge mientras crece el árbol del mundo; sus raíces arrastran a los enemigos a
//    una cárcel bajo tierra.
//  · La Creación (Mago de la Luz): el mago levita y tiende la mano; del cielo baja el Creador hasta casi rozarle el
//    dedo… y se hace de día en todo el mapa.
// Sin luces reales (cada PointLight nueva recompila los materiales): todo el brillo es aditivo y emisivo.

const STORM_Y = 75, CREATION_LEV = 2.2, CREATION_HOLD = 5;
const GOLD = 0xffe08c;
const HUD_IDS = ["me", "minimap", "chat", "panel", "topbar", "target", "quest", "worldev", "district", "prompt", "crosshair", "interact", "toast", "shipinfo", "info", "gatherbar", "hitdir"];

export interface EpicActor { pos: THREE.Vector3; ry: number; char?: Character }
export interface EpicDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Personaje que lanza (posición de los pies, hacia dónde mira y su modelo). */
  actor(id: number): EpicActor | undefined;
  /** Jugadores vivos a menos de `r` m de (x, z) (los que sana La Creación). */
  friends(x: number, z: number, r: number): { id: number; pos: THREE.Vector3 }[];
  /** Enemigos (criaturas) a menos de `r` m de (x, z). */
  foes(x: number, z: number, r: number): { id: number; pos: THREE.Vector3 }[];
  /** Hunde (y < 0) o devuelve (0) el dibujo de una criatura (raíces de Yggdrasil). */
  sink(id: number, y: number): void;
  /** Abre un agujero de verdad en el suelo (world/envFx.ts): la espada del juicio, los rayos de la Ecatombe. */
  hole(x: number, z: number, r: number, d: number): void;
  shake(a: number): void;
  flash(a: number): void;
  log(text: string, color: string): void;
  bubble(id: number, text: string): void;
  myId(): number;
  weather: Weather;
  sky: { force: number };
}

interface Chan {
  id: number; key: EpicKey; sk: SkillDef; dur: number; t: number; mine: boolean;
  c: THREE.Vector3; ry: number; at: THREE.Vector3; dir: THREE.Vector3; radius: number;
  owner: object; circle: THREE.Group; sig: THREE.Group; said: number; nextAnim: number; motes: number;
  king?: King; storm?: Storm; rift?: Rift; tree?: Tree; creator?: Creator; ice?: THREE.Group; water?: THREE.Group;
  stars?: { g: THREE.Group; portal: THREE.Mesh; nm: THREE.ShaderMaterial; ring: THREE.Mesh; pts: THREE.Vector3[]; marks: THREE.Mesh[] };
}
interface King { root: THREE.Group; throne: THREE.Group; orb: THREE.Mesh; mats: THREE.Material[]; fireOn: boolean; pr: number }
interface Storm { root: THREE.Group; vortex: THREE.Group; funnel: THREE.Group; funMat: THREE.MeshBasicMaterial; shaft: THREE.MeshBasicMaterial; fade: THREE.Material[]; rings: THREE.Mesh[]; rain: LocalRain; t: number; alive: boolean }
interface Rift { root: THREE.Group; fade: THREE.Material[]; motes: boolean; c: THREE.Vector3 }
interface Tree { root: THREE.Group; tree: THREE.Group; crowns: THREE.Group[]; bark: THREE.MeshStandardMaterial; mats: THREE.MeshStandardMaterial[]; leaves: boolean; c: THREE.Vector3 }
interface Creator { god: Character; halo: THREE.Mesh; spark: THREE.Mesh; rift: Rift; from: THREE.Vector3; gap: THREE.Vector3; u: number; leaving: boolean; wings: THREE.Group; wingM: THREE.ShaderMaterial; ground: THREE.Mesh | null; t: number }
interface LocalRain { lines: THREE.LineSegments; on: boolean; k: number; c: THREE.Vector3; half: number; vel: Float32Array }

export function createEpic(d: EpicDeps) {
  const { scene, camera } = d;
  const root = new THREE.Group(); root.name = "epic"; scene.add(root);
  const tasks = new Tasks(), parts = new Parts(scene);
  const chans = new Map<number, Chan>();
  const run = tasks.run.bind(tasks), after = tasks.after.bind(tasks);
  const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  /** Dirección horizontal desde p hacia la cámara (para que olas y rey se vean de frente). */
  const toCam = (p: THREE.Vector3) => { const v = v3(camera.position.x - p.x, 0, camera.position.z - p.z); return v.lengthSq() > 0.01 ? v.normalize() : v3(0, 0, 1); };
  const shakeAt = (p: THREE.Vector3, a: number, r: number) => { const me = d.actor(d.myId()); const k = me ? 1 - clamp01(Math.hypot(me.pos.x - p.x, me.pos.z - p.z) / r) : 0.3; if (k > 0) d.shake(a * k); };
  /** Valor de un mod del cielo que va hacia `to` en `dur` s (desde donde esté). */
  const modTo = (m: "storm" | "fire" | "holy", to: number, dur: number, delay = 0) => { let from = 0; run(dur, k => { if (k === 0 || from === undefined) from = d.weather.mods[m]; d.weather.mods[m] = lerp(from, to, E.inOutSine(k)); }, delay); after(delay, () => { from = d.weather.mods[m]; }); };
  /** Desvanece materiales (opacidad a 0) y libera el objeto al final. */
  const fadeOut = (o: THREE.Object3D, dur: number, delay = 0, mats = matsOf(o)) => {
    const a0 = mats.map(m => m.opacity);
    run(dur, k => mats.forEach((m, i) => { m.transparent = true; m.opacity = a0[i]! * (1 - k); }), delay, () => dispose(o));
  };
  /** Anillo que se expande en el suelo y se apaga (onda del golpe). */
  const ringFx = (p: THREE.Vector3, r: number, color: number, dur = 0.45, delay = 0) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64), glowMat(color, 0.9));
    m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.25, p.z); m.visible = false; root.add(m);
    run(dur, k => { m.visible = true; m.scale.setScalar(Math.max(0.01, r * E.outCubic(k))); (m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k); }, delay, () => dispose(m));
  };
  /** Chispas de un elemento en `p`. */
  const sparks = (p: THREE.Vector3, el: keyof typeof ELEMENTS, n: number, speed: number, size: number) => {
    const E0 = ELEMENTS[el];
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, u = Math.random() * 2 - 1, s = speed * (0.3 + Math.random() * 0.7), h = Math.sqrt(1 - u * u); parts.g(p.x, p.y, p.z, Math.cos(a) * h * s, Math.abs(u) * s + 1, Math.sin(a) * h * s, i % 2 ? E0.glow : E0.color, size * (0.3 + Math.random() * 0.5), 0.6 + Math.random() * 0.8, { grav: 6, drag: 1.2 }); }
  };
  /** Polvo y cascotes de un impacto (los «destrozos» del Godot, en ligero). */
  const impact = (p: THREE.Vector3, el: string, r: number, big: boolean) => {
    const fire = el === "fire", frost = el === "frost", water = el === "water", light = el === "lightning";
    const dust = frost ? 0xdcefff : water ? 0xcfe8ff : 0x8a7a62;
    for (let i = 0; i < (big ? 26 : 10); i++) { const a = Math.random() * TAU, s = r * (1.2 + Math.random()); parts.s(p.x + Math.cos(a) * 0.4, 0.3, p.z + Math.sin(a) * 0.4, Math.cos(a) * s, 0.5 + Math.random() * 1.5, Math.sin(a) * s, dust, 0.9 * r * 0.5 + 0.4, 1.2 + Math.random() * 0.6, { grav: -0.2, drag: 2.2, grow: 1.8, alpha: 0.5 }); }
    for (let i = 0; i < (big ? 22 : 8); i++) parts.s(p.x + rnd(r), 0.3, p.z + rnd(r), rnd(6), 4 + Math.random() * 7, rnd(6), frost ? 0xbfe6ff : 0x4d4337, 0.18 + Math.random() * 0.2, 1.1, { grav: 18, drag: 0.4 });
    if (fire) for (let i = 0; i < (big ? 40 : 14); i++) parts.g(p.x + rnd(r), 0.3, p.z + rnd(r), rnd(2), 2 + Math.random() * 4, rnd(2), i % 2 ? 0xffb347 : 0xff5a10, 0.5 + Math.random() * 0.6, 0.6 + Math.random() * 0.4, { grav: -1.5, drag: 2, grow: 0.6 });
    if (light) for (let i = 0; i < (big ? 30 : 12); i++) parts.g(p.x, 0.5, p.z, rnd(14), Math.random() * 7, rnd(14), 0xf4f6ff, 0.12, 0.35, { grav: 14, drag: 2 });
    if (water) for (let i = 0; i < (big ? 40 : 16); i++) parts.g(p.x + rnd(r * 0.6), 0.4, p.z + rnd(r * 0.6), rnd(5), 5 + Math.random() * 7, rnd(5), i % 2 ? 0xbfe5ff : 0x5aa8e0, 0.25, 1, { grav: 16, drag: 0.6 });
    if (frost) for (let i = 0; i < (big ? 24 : 10); i++) parts.g(p.x, 0.5, p.z, rnd(10), Math.random() * 5, rnd(10), 0xe6f6ff, 0.15, 0.6, { grav: 10 });
    if (big) ringFx(p, r * 1.4, fire ? 0xff7a2a : frost ? 0xbfe6ff : water ? 0x5aa8e0 : light ? 0xc8d4ff : 0xd9cdb4, 0.6);
  };

  // ---------------- piezas compartidas ----------------
  /** Sello: anillos, estrella de siete puntas y runas (casteo y estallido). */
  const sigil = (radius: number, color: number, opacity = 0.9): THREE.Group => {
    const m = glowMat(color, opacity), b = new Builder();
    for (const f of [1, 0.93, 0.55]) b.add(new THREE.RingGeometry(radius * f - 0.16, radius * f, 72), m, [0, 0.22, 0], [-Math.PI / 2, 0, 0]);
    const pts = 7;
    for (let i = 0; i < pts; i++) {
      const a0 = (TAU * i) / pts, a1 = (TAU * ((i + 3) % pts)) / pts;
      const p0 = v3(Math.cos(a0), 0, Math.sin(a0)).multiplyScalar(radius * 0.93), p1 = v3(Math.cos(a1), 0, Math.sin(a1)).multiplyScalar(radius * 0.93);
      b.add(new THREE.PlaneGeometry(p0.distanceTo(p1), 0.22), m, p0.clone().add(p1).multiplyScalar(0.5).setY(0.23), [-Math.PI / 2, 0, Math.atan2(-(p1.z - p0.z), p1.x - p0.x)]);
    }
    const runes = Math.floor(radius * 2);
    for (let i = 0; i < runes; i++) {
      const a = (TAU * i) / runes;
      b.add(new THREE.PlaneGeometry(0.5, i % 2 ? 0.5 : 0.18), m, [Math.cos(a) * radius * 0.965, 0.23, Math.sin(a) * radius * 0.965], [-Math.PI / 2, 0, -a + (i % 3 === 0 ? Math.PI / 4 : 0)]);
    }
    return b.build();
  };
  /** Rayo quebrado y brillante de `a` a `b` (núcleo blanco y funda del color) que se apaga en `dur` s. */
  const beam = (a: THREE.Vector3, b: THREE.Vector3, color: number, width = 0.1, n = 6, dur = 0.35) => {
    const pts = boltPts(a, b, n, Math.min(1.5, a.distanceTo(b) * 0.08 + 0.2));
    const core = new THREE.Mesh(polyTube(pts, width * 0.4), glowMat(0xffffff, 1)), sheath = new THREE.Mesh(polyTube(pts, width * 1.4), glowMat(color, 0.6));
    const g = new THREE.Group(); g.add(core, sheath); root.add(g);
    fadeOut(g, dur);
  };
  /** Rayo colosal con ramificaciones (sc = 1 el principal; menor, los secundarios). */
  const megaBolt = (top: THREE.Vector3, bottom: THREE.Vector3, glow: number, sc = 1, flicker = 0) => {
    const g = new THREE.Group(); root.add(g);
    const core = glowMat(0xffffff, 1), sheath = glowMat(glow, 0.55), halo = glowMat(glow, 0.2);
    const pts = boltPts(top, bottom, Math.max(8, Math.floor(top.distanceTo(bottom) / 3)), 4.5 * sc);
    g.add(new THREE.Mesh(polyTube(pts, 1.1 * sc), core), new THREE.Mesh(polyTube(pts, 3 * sc), sheath));
    if (sc >= 0.8) g.add(new THREE.Mesh(polyTube(pts, 7.5 * sc), halo));
    for (let k = 0; k < (sc >= 0.8 ? 9 : 3); k++) {
      const st = pts[3 + Math.floor(Math.random() * Math.max(1, pts.length - 7))]!, dv = v3(rnd(2), -rr(0.2, 0.8), rnd(2)).normalize();
      const en = st.clone().add(dv.multiplyScalar(rr(14, 32) * sc)); en.y = Math.max(en.y, 0.4);
      const bp = boltPts(st, en, 7, 2.2 * sc);
      g.add(new THREE.Mesh(polyTube(bp, 0.35 * sc), core), new THREE.Mesh(polyTube(bp, 1.1 * sc), sheath));
    }
    const f = 0.4 + sc * 0.6;
    // los rayos de verdad parpadean: varias descargas por el mismo canal antes de apagarse
    const strobe = (t: number) => flicker > 0 && t < flicker * 0.09 ? (Math.floor(t / 0.045) % 2 ? 0.25 : 1) : 1;
    run(1.5 * f, k => { const st = strobe(k * 1.5 * f), cf = flicker > 0 ? Math.max(0, 1 - Math.max(0, k * 1.5 * f - flicker * 0.09) / 0.25) : Math.max(0, 1 - k / (0.2 / f + 0.001)); core.opacity = cf * st; sheath.opacity = 0.55 * Math.max(0, 1 - k * 1.6) * st; halo.opacity = 0.2 * (1 - k) * st; }, 0, () => dispose(g));
  };
  /** Explosión de luz: esfera que se hincha, columna hasta el cielo y anillo. */
  const lightExplosion = (at: THREE.Vector3, radius: number, gold = GOLD) => {
    const g = new THREE.Group(); g.position.copy(at); root.add(g);
    const sm = glowMat(0xfff7d9, 0.9), cm = glowMat(0xfff2cc, 0.8);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), sm); ball.scale.setScalar(2); g.add(ball);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(3, 9, 140, 24, 1, true), cm); col.position.y = 70; col.scale.set(0.2, 1, 0.2); g.add(col);
    run(1.4, k => {
      ball.scale.setScalar(2 + (radius * 1.4 - 2) * E.outExpo(clamp01(k / 0.5))); sm.opacity = 0.9 * (1 - E.inQuad(clamp01(k / 0.8)));
      const c = clamp01(k / 0.18); col.scale.set(lerp(0.2, 1.4, E.outQuad(c)), 1, lerp(0.2, 1.4, E.outQuad(c))); cm.opacity = 0.8 * (1 - clamp01((k - 0.14) / 0.86));
    }, 0, () => dispose(g));
    ringFx(at, radius * 1.3, gold, 0.7);
    d.flash(1);
  };
  /** Lluvia local (segmentos) sobre un cuadrado de lado 2·half alrededor de c. */
  const localRain = (c: THREE.Vector3, half: number, n = 700): LocalRain => {
    const pos = new Float32Array(n * 6), vel = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = c.x + rnd(half * 2), y = Math.random() * 48, z = c.z + rnd(half * 2); pos.set([x, y, z, x + 0.1, y + 0.7, z], i * 6); vel[i] = 22 + Math.random() * 8; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xa6c7f2, transparent: true, opacity: 0, depthWrite: false })); lines.frustumCulled = false; root.add(lines);
    const r: LocalRain = { lines, on: false, k: 0, c: c.clone(), half, vel };
    rains.add(r); return r;
  };
  const rains = new Set<LocalRain>();
  const stepRain = (r: LocalRain, dt: number) => {
    r.k = clamp01(r.k + (r.on ? dt : -dt / 1.5)); (r.lines.material as THREE.LineBasicMaterial).opacity = 0.55 * r.k;
    if (!r.on && r.k === 0) { rains.delete(r); dispose(r.lines); return; }
    const a = r.lines.geometry.getAttribute("position") as THREE.BufferAttribute, p = a.array as Float32Array;
    for (let i = 0; i < r.vel.length; i++) {
      const j = i * 6; let y = p[j + 1]! - r.vel[i]! * dt, x = p[j]!, z = p[j + 2]!;
      if (y < 0) { y = 44 + Math.random() * 6; x = r.c.x + rnd(r.half * 2); z = r.c.z + rnd(r.half * 2); }
      p[j] = x; p[j + 1] = y; p[j + 2] = z; p[j + 3] = x + 0.1; p[j + 4] = y + 0.7; p[j + 5] = z;
    }
    a.needsUpdate = true;
  };
  /** Bola de nube low-poly (tormenta, cielo del juicio, copas del árbol). */
  const puffGeo = new THREE.IcosahedronGeometry(1, 1); puffGeo.userData.keep = true;

  // ================= El Purgatorio =================
  /** Casteo: la tierra se agrieta y se hunde delante del mago, se abre una sima de lava y sube el rey en su trono. */
  const hellKing = (center: THREE.Vector3, ct: number): King => {
    const kdir = toCam(center).negate(), PR = 15;
    const g = new THREE.Group(); g.position.copy(center).addScaledVector(kdir, 30); g.position.y = 0;
    g.rotation.y = Math.atan2(-kdir.x, -kdir.z); root.add(g); // +Z hacia el mago
    const lava = new THREE.MeshBasicMaterial({ color: 0xff6a14, map: noise(3, 3), transparent: true }), dark = solidMat(0x140808, { rough: 1 });
    const rock = solidMat(0x52453a, { rough: 1 }), grass = solidMat(0x6bb34d);
    // grietas de lava
    for (let i = 0; i < 12; i++) {
      const a = (TAU * i) / 12 + Math.random() * 0.3, c = new THREE.Mesh(new THREE.BoxGeometry(rr(8, 16), 0.1, rr(0.6, 1.4)), lava);
      c.position.set(Math.cos(a) * (PR + 3), 0.12, Math.sin(a) * (PR + 3)); c.rotation.y = -a; c.scale.x = 0.01; g.add(c);
      run(ct * 0.25, k => { c.scale.x = Math.max(0.01, E.outQuad(k)); });
    }
    // losas que se inclinan y caen a la sima
    for (let i = 0; i < 16; i++) {
      const a = (TAU * i) / 16, s = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(PR * 0.42, 1.6, PR * 0.55), rock), top = new THREE.Mesh(new THREE.BoxGeometry(PR * 0.42, 0.2, PR * 0.55), grass);
      top.position.y = 0.85; s.add(slab, top); s.position.set(Math.cos(a) * PR * 0.7, -0.7, Math.sin(a) * PR * 0.7); s.rotation.y = -a + Math.PI / 2; g.add(s);
      const tilt = rr(0.6, 1.1) * (i % 2 ? -1 : 1);
      run(0.9, k => { s.rotation.x = tilt * E.inQuad(clamp01(k / 0.66)); s.position.y = lerp(-0.7, -22, E.inQuad(k)); }, ct * 0.18 + Math.random() * ct * 0.1, () => { s.visible = false; });
    }
    // borde de la sima y lava al fondo
    const rim = new THREE.Mesh(new THREE.TorusGeometry(PR + 1, 1.5, 6, 32), dark); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.1; rim.scale.set(0.01, 0.01, 0.5); g.add(rim);
    run(0.5, k => { const s = Math.max(0.01, k); rim.scale.set(s, s, 0.5); }, ct * 0.25);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(PR, 40), lava); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.15; pool.scale.setScalar(0.01); g.add(pool);
    run(0.6, k => { pool.scale.setScalar(Math.max(0.01, E.outQuad(k))); }, ct * 0.3);
    // el trono y el rey
    const throne = new THREE.Group(); throne.position.y = -40; g.add(throne);
    const stone = solidMat(0x291f21, { emissive: 0x991f05, ei: 0.35, rough: 0.6 }), gold = solidMat(0xd98c26, { emissive: 0xff660d, ei: 0.8, metal: 0.8, rough: 0.3 });
    const body = solidMat(0x730f0d, { emissive: 0xe6330a, ei: 0.45, map: noise(2, 2), rough: 0.7 }), armor = solidMat(0x1f1a1f, { metal: 0.6, rough: 0.35 });
    const fireM = glowMat(0xff8c1a, 0.95), eyeM = glowMat(0xfff299, 1);
    const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z), cone = (r: number, h: number, s = 6) => new THREE.ConeGeometry(r, h, s);
    const bt = new Builder();
    bt.add(box(24, 4, 20), stone, [0, 2, 0]).add(box(20, 2, 4), stone, [0, 1, 11]).add(box(16, 6, 12), stone, [0, 7, -1]).add(box(18, 34, 3), stone, [0, 21, -7]);
    for (let i = 0; i < 7; i++) { const x = lerp(-8, 8, i / 6), h = 10 - Math.abs(x) * 0.6; bt.add(cone(1.3, h), i === 3 ? gold : stone, [x, 38 + h * 0.5, -7]); }
    for (const sx of [-1, 1]) {
      bt.add(box(3, 4, 12), stone, [sx * 9.5, 12, -1]).add(new THREE.SphereGeometry(1.5, 8, 6), gold, [sx * 9.5, 15, 4.5], undefined, [1, 0.87, 1]).add(cone(1.2, 14), stone, [sx * 11, 30, -6], [0, 0, -sx * 0.3]);
    }
    bt.add(box(14, 0.4, 0.4), gold, [0, 36, -5.4]);
    // el rey sentado
    bt.add(new THREE.CylinderGeometry(6, 4.2, 14, 8), body, [0, 17, -2], undefined, [1, 1, 0.7]).add(box(10, 7, 6), armor, [0, 21, -0.8]);
    bt.add(new THREE.TorusGeometry(4.45, 0.45, 6, 16), gold, [0, 11.5, -2], [Math.PI / 2, 0, 0], [1, 0.75, 1]);
    for (const sx of [-1, 1]) {
      bt.add(box(3.6, 3.6, 10), body, [sx * 3, 11.5, 3]).add(box(3.2, 9, 3.2), body, [sx * 3, 7.5, 7.5]).add(box(3.8, 2.4, 5), armor, [sx * 3, 4.2, 8.5]);
      bt.add(new THREE.SphereGeometry(3.4, 8, 6), armor, [sx * 7.2, 23.5, -1.5], undefined, [1, 0.6, 1]).add(cone(0.9, 4, 5), gold, [sx * 8.5, 26.5, -1.5], [0, 0, -sx * 0.6]);
    }
    bt.add(box(3, 9, 3), body, [8.2, 17.5, -1.5], [0.3, 0, 0]).add(box(3, 3, 8), body, [9.2, 13.5, 2.5]);
    const king = bt.build(); throne.add(king);
    const head = new THREE.Group(); head.position.set(0, 28, -1); throne.add(head);
    const hb = new Builder();
    hb.add(new THREE.SphereGeometry(3.6, 8, 5), body, [0, 0, 0], undefined, [1, 0.89, 1]).add(box(4.6, 2.2, 2.6), body, [0, -2.4, 1.6]);
    for (const sx of [-1, 1]) {
      hb.add(new THREE.SphereGeometry(0.6, 6, 4), eyeM, [sx * 1.4, 0.4, 3.2], undefined, [1.5, 0.55, 0.5]);
      hb.add(cone(1.1, 9), armor, [sx * 3.8, 4.5, -0.5], [0.3, 0, -sx * 0.8]).add(cone(0.6, 4), fireM, [sx * 7.2, 8.2, -1.6], [0, 0, sx * 0.2]);
    }
    for (let i = 0; i < 7; i++) { const a = lerp(-1.2, 1.2, i / 6); hb.add(cone(0.55, 3 + (i === 3 ? 2 : 0), 4), fireM, [Math.sin(a) * 3, 3.4 + Math.cos(a) * 0.4, Math.cos(a) - 0.5], [0, 0, -a * 0.4]); }
    hb.add(box(7, 0.6, 7), gold, [0, 2.8, -0.4], undefined, [1, 1, 0.8]);
    head.add(hb.build()); head.rotation.x = 0.5;
    // brazo del pacto con el orbe de fuego
    const arm = new THREE.Group(); arm.position.set(-8, 22, -1.5); throne.add(arm);
    const ab = new Builder(); ab.add(box(3.2, 10, 3.2), body, [0, -5, 0]).add(new THREE.SphereGeometry(2, 8, 6), body, [0, -10.5, 0], undefined, [1, 0.6, 1]); arm.add(ab.build());
    const orb = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 8), eyeM); orb.position.y = -12.3; orb.scale.setScalar(0.001); arm.add(orb);
    arm.rotation.set(0.35, 0, -0.15);
    // secuencia: el trono sube de la sima, el rey alza la cabeza y tiende la mano
    run(ct * 0.4, k => { throne.position.y = lerp(-40, -2, E.outCubic(k)); d.shake(0.3 * (1 - 0.6 * k)); }, ct * 0.3);
    run(ct * 0.12, k => { head.rotation.x = lerp(0.5, -0.1, k); }, ct * 0.7);
    run(ct * 0.18, k => { const e = E.inOutSine(k); arm.rotation.set(lerp(0.35, 1.25, e), 0, lerp(-0.15, -0.05, e)); orb.scale.setScalar(Math.max(0.001, 1.8 * k)); }, ct * 0.82);
    lava.map!.repeat.set(3, 3);
    const K: King = { root: g, throne, orb, mats: [lava, dark, rock, grass, stone, gold, body, armor, fireM, eyeM], fireOn: false, pr: PR };
    after(ct * 0.3, () => { K.fireOn = true; });
    run(ct + 30, (_k, dt) => { lava.map!.offset.x += dt * 0.05; lava.map!.offset.y += dt * 0.03; if (K.fireOn) emitPit(K, dt); }, 0, undefined, g);
    return K;
  };
  const kp = v3();
  const emitPit = (K: King, dt: number) => {
    const n = Math.round(dt * 90 + Math.random());
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = K.pr * rr(0.6, 1);
      K.root.localToWorld(kp.set(Math.cos(a) * r, 0.4, Math.sin(a) * r));
      parts.g(kp.x, kp.y, kp.z, rnd(1), rr(6, 14), rnd(1), Math.random() < 0.5 ? 0xffa040 : 0xff5a10, rr(1.2, 3), rr(1.2, 1.8), { grav: -1, drag: 1.2, grow: -0.3 });
    }
    // capa de llamas detrás del rey
    if (K.throne.position.y > -30) for (let i = 0; i < n; i++) { K.throne.localToWorld(kp.set(rnd(18), 12 + rnd(20), -6 + rnd(4))); parts.g(kp.x, kp.y, kp.z, rnd(1), rr(3, 7), rnd(1), Math.random() < 0.5 ? 0xffa040 : 0xff5a10, rr(1, 2.4), 1.4, { grav: -1, drag: 1.5, grow: -0.3 }); }
  };
  /** Final del pacto: el rey entrega el fuego al mago, se hunde con su trono y la sima se cierra. */
  const kingRelease = (K: King, mage: THREE.Vector3 | null, ok: boolean) => {
    if (ok && mage) {
      const from = K.orb.getWorldPosition(v3());
      beam(from, mage.clone().setY(1.5), 0xff8020, 0.9, 10, 0.6); beam(from, mage.clone().setY(1), 0xffa040, 0.5, 8, 0.5);
      d.flash(0.5); shakeAt(mage, 0.8, 60);
    }
    const y0 = K.throne.position.y;
    run(1.6, k => { K.throne.position.y = lerp(y0, -45, E.inCubic(k)); }, ok ? 1.2 : 0, () => { K.fireOn = false; });
    fadeOut(K.root, 1.5, ok ? 1.3 : 0.1, K.mats);
    after((ok ? 1.3 : 0.1) + 1.6, () => tasks.cancel(K.root));
  };
  /** El golpe del Purgatorio: columna y anillos de pilares de fuego, muros giratorios, ceniza roja y meteoros. */
  const purgatory = (p: THREE.Vector3, radius: number) => {
    const c = v3(p.x, 0, p.z), g = new THREE.Group(); g.position.copy(c); root.add(g);
    const flame = (a: number, rx = 2, color = 0xff6b14) => { const t = noise(rx, 1); return glowMat(color, a, true, t); };
    const mats: THREE.MeshBasicMaterial[] = [];
    // 1) columna central
    const colM = flame(0.85, 2, 0xffbf59); mats.push(colM);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(4, 9, 120, 20, 1, true), colM); pillar.position.y = 60; pillar.scale.set(0.2, 0.01, 0.2); g.add(pillar);
    run(1.4, k => { if (k < 0.14) { const e = E.outQuad(k / 0.14); pillar.scale.set(lerp(0.2, 1, e), lerp(0.01, 1, e), lerp(0.2, 1, e)); } else if (k > 0.5) { const e = E.inQuad((k - 0.5) / 0.5); pillar.scale.set(lerp(1, 0.05, e), lerp(1, 1.2, e), lerp(1, 0.05, e)); } }, 0, () => { pillar.visible = false; });
    impact(c, "fire", 5, true); shakeAt(c, 0.95, radius * 3);
    // 2) sello ardiente
    const sig = sigil(radius, 0xffa040); g.add(sig);
    run(5, k => { sig.rotation.y = Math.PI * k; });
    // 3) anillos de pilares de fuego hacia fuera
    const pm = flame(0.7); mats.push(pm);
    const coneG = new THREE.ConeGeometry(1, 1, 10, 1, true); coneG.translate(0, 0.5, 0);
    for (let kk = 1; kk <= 4; kk++) {
      const rk = (radius * kk) / 4, n = 5 + kk * 4;
      after(0.15 + kk * 0.2, () => {
        ringFx(c, rk, 0xffd27a, 0.5); shakeAt(c, 0.35, radius * 3);
        for (let i = 0; i < n; i++) {
          const a = (TAU * i) / n + kk * 0.3, pp = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(rk * rr(0.9, 1.05));
          const mi = new THREE.Mesh(coneG, pm); mi.userData.shared = true; mi.position.copy(pp); g.add(mi);
          const hh = rr(9, 18) * (1.2 - kk * 0.1), w = rr(1.4, 2.6), hold = rr(0.4, 0.9);
          run(0.18 + hold + 0.5, (k, _dt) => {
            const t = k * (0.18 + hold + 0.5);
            if (t < 0.18) { const e = E.outBack(t / 0.18); mi.scale.set(w, Math.max(0.05, hh * e), w); }
            else if (t > 0.18 + hold) { const e = E.inQuad((t - 0.18 - hold) / 0.5); mi.scale.set(lerp(w, w * 0.3, e), lerp(hh, 0.1, e), lerp(w, w * 0.3, e)); }
          }, 0, () => mi.removeFromParent());
          if (i % 4 === 0) impact(c.clone().add(pp), "fire", 1.8, false);
        }
      });
    }
    // 4) muros de fuego que giran (exterior e interior) y techo de ceniza roja
    const wm = flame(0.55, 8); mats.push(wm);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.02, radius, 42, 48, 1, true), wm); wall.position.y = 21; wall.scale.y = 0.01; g.add(wall);
    const wm2 = flame(0.4, 5); mats.push(wm2);
    const wall2 = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.45, radius * 0.7, 80, 40, 1, true), wm2); wall2.position.y = 40; wall2.scale.y = 0.01; g.add(wall2);
    run(0.4, k => { wall.scale.y = Math.max(0.01, E.outBack(k)); }, 0.9);
    run(0.9, k => { wall2.scale.y = Math.max(0.01, E.outQuad(k)); }, 0.3);
    const ashM = glowMat(0x380f0d, 0, false, noise(4, 4));
    const ash = new THREE.Mesh(new THREE.SphereGeometry(radius * 3.2, 40, 10), ashM); ash.scale.y = 11 / (radius * 3.2); ash.position.y = 85; g.add(ash);
    run(1, k => { ashM.opacity = 0.38 * k; });
    // 5) lluvia de meteoros
    for (let i = 0; i < 14; i++) { const a = Math.random() * TAU, tgt = c.clone().add(v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius * Math.sqrt(Math.random()) * 0.95)); after(0.5 + Math.random() * 2.2, () => meteor(tgt)); }
    // llamas que suben de todo el círculo y texturas que corren
    let rise = true;
    run(7, (_k, dt) => {
      for (const [i, m] of mats.entries()) { m.map!.offset.x += dt * 0.3 * (i % 2 ? -1 : 1); m.map!.offset.y -= dt * 1.6; }
      wall.rotation.y += dt * 0.8; wall2.rotation.y -= dt * 1.3; ash.rotation.y += dt * 0.1; ashM.map!.offset.x += dt * 0.04;
      if (rise) for (let i = 0; i < Math.round(dt * 110); i++) { const a = Math.random() * TAU, r = rr(0.5, radius); parts.g(c.x + Math.cos(a) * r, 0.3, c.z + Math.sin(a) * r, 0, rr(6, 15), 0, Math.random() < 0.5 ? 0xffa040 : 0xff5a10, rr(1.2, 2.6), rr(1.2, 1.6), { grav: -1, drag: 1, grow: -0.4 }); }
    });
    after(4.2, () => {
      rise = false;
      const a0 = mats.map(m => m.opacity);
      run(1.8, k => {
        const e = E.inQuad(clamp01(k / 0.45)); wall.scale.set(1.05, Math.max(0.01, 1 - e), 1.05); wall2.scale.set(1.05, Math.max(0.01, 1 - e), 1.05);
        mats.forEach((m, i) => { m.opacity = a0[i]! * (1 - clamp01(k / 0.66)); }); ashM.opacity = 0.38 * (1 - k); sig.scale.y = Math.max(0.01, 1 - clamp01(k / 0.66));
        matsOf(sig).forEach(m => { m.opacity = 0.9 * (1 - k); });
      }, 0, () => after(1.5, () => dispose(g)));
      modTo("fire", 0, 2.2);
    });
  };
  /** Meteoro: cae del cielo con estela de fuego y revienta. */
  const meteor = (target: THREE.Vector3) => {
    const start = target.clone().add(v3(rnd(60), 95, rnd(60))), m = new THREE.Mesh(new THREE.SphereGeometry(2, 8, 5), glowMat(0xff8030, 1)); m.position.copy(start); root.add(m);
    run(0.9, k => {
      m.position.lerpVectors(start, target, E.inQuad(k));
      for (let i = 0; i < 6; i++) parts.g(m.position.x + rnd(1.5), m.position.y + rnd(1.5), m.position.z + rnd(1.5), rnd(2), 2, rnd(2), i % 2 ? 0xffb347 : 0xff5a10, rr(1, 2.2), 0.5, { grav: -1, drag: 2, grow: -0.4 });
      if (Math.random() < 0.5) parts.s(m.position.x, m.position.y, m.position.z, rnd(1), 0.5, rnd(1), 0x4a403a, 2.2, 1.2, { grav: -0.3, drag: 1.5, grow: 1.4, alpha: 0.3 });
    }, 0, () => { dispose(m); ringFx(target, 7, 0xffd27a, 0.5); impact(target, "fire", 3.4, false); shakeAt(target, 0.25, 40); });
  };

  // ================= Ecatombe =================
  /** Tormenta sobre el mago: remolino de nubes oscuras con un ojo de luz, embudo, haz, relámpagos dentro y lluvia. */
  const stormClouds = (center: THREE.Vector3, radius: number, grow: number): Storm => {
    const g = new THREE.Group(); g.position.set(center.x, 0, center.z); root.add(g);
    const vortex = new THREE.Group(); vortex.position.y = STORM_Y; g.add(vortex);
    const shades = [0x1a1c2b, 0x333854, 0x5c6694, 0x99ade6, 0xd9ebff];
    const cm = shades.map(s => { const m = new THREE.MeshStandardMaterial({ color: s, emissive: s, emissiveIntensity: 0.6, roughness: 1, flatShading: true, transparent: true, opacity: 0 }); return m; });
    const xf: THREE.Matrix4[][] = shades.map(() => []);
    const arms = 5, per = 26, span = radius * 3.4, q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let layer = 0; layer < 3; layer++) for (let a = 0; a < arms; a++) for (let i = 0; i < per; i++) {
      const t = i / per, ang = (TAU * a) / arms + t * 4.6 + layer * 0.5 + rnd(0.3), r = 14 + t * span + rnd(6);
      const sz = (10 + t * 22) * rr(0.8, 1.3) * (layer === 1 ? 1 : 0.8), y = -t * 12 + (layer - 1) * sz * 0.5 + rnd(4);
      const lit = clamp01(1 - r / (span * 0.75)), band = Math.max(0, Math.min(4, Math.floor(lit * 2.8) + (layer === 2 ? 1 : 0) - (layer === 0 ? 1 : 0)));
      xf[band]!.push(new THREE.Matrix4().compose(v3(Math.cos(ang) * r, y, Math.sin(ang) * r), q.setFromEuler(e.set(0, Math.random() * TAU, 0)), v3(sz, sz * 0.8, sz)));
    }
    xf.forEach((l, b) => { if (!l.length) return; const im = new THREE.InstancedMesh(puffGeo, cm[b]!, l.length); im.userData.shared = true; l.forEach((m, j) => im.setMatrixAt(j, m)); im.frustumCulled = false; vortex.add(im); });
    const eyeM = glowMat(0xb3d9ff, 0); const eye = new THREE.Mesh(new THREE.SphereGeometry(15, 24, 8), eyeM); eye.scale.y = 0.2; eye.position.y = -9; vortex.add(eye);
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) { const ir = 19 + i * 9, m = new THREE.Mesh(new THREE.TorusGeometry(ir + 0.8 + i * 0.3, 0.8 + i * 0.3, 6, 48), eyeM); m.rotation.x = Math.PI / 2; m.scale.z = 0.18; m.position.y = -9.5 - i; vortex.add(m); rings.push(m); }
    const shaftM = glowMat(0xb3d9ff, 0); const shaft = new THREE.Mesh(new THREE.CylinderGeometry(11, 5, STORM_Y - 9, 24, 1, true), shaftM); shaft.position.y = (STORM_Y - 9) / 2; g.add(shaft);
    const funM = glowMat(0x1f2438, 0, false, noise(3, 2));
    const funnel = new THREE.Group(); funnel.position.y = STORM_Y - 4; g.add(funnel);
    const fm = new THREE.Mesh(new THREE.CylinderGeometry(34, 5, 48, 28, 1, true), funM); fm.position.y = -24; funnel.add(fm); funnel.scale.y = 0.05;
    const S: Storm = { root: g, vortex, funnel, funMat: funM, shaft: shaftM, fade: [...cm, eyeM, shaftM, funM], rings, rain: localRain(center, radius * 2.2), t: 0, alive: true };
    after(grow * 0.4, () => { S.rain.on = true; });
    vortex.scale.set(0.15, 0.5, 0.15);
    run(grow, k => {
      const s = lerp(0.15, 1, E.outCubic(k)); vortex.scale.set(s, lerp(0.5, 1, E.outCubic(k)), s);
      cm.forEach(m => { m.opacity = 0.92 * clamp01(k / 0.7); }); eyeM.opacity = 0.6 * k; shaftM.opacity = 0.13 * k;
      funM.opacity = 0.6 * clamp01((k - 0.2) / 0.8); funnel.scale.y = Math.max(0.05, E.inOutSine(clamp01(k / 0.95)));
    });
    modTo("storm", 1, grow);
    run(grow + 12, (_k, dt) => {
      if (!S.alive) return;
      S.t += dt; const t = S.t;
      vortex.rotation.y = -(t * 0.25 + t * t * 0.06);
      rings.forEach((r, i) => { r.rotation.z = t * (2.5 + i) * (i % 2 ? -1 : 1); });
      funM.map!.offset.x += dt * 0.35; funM.map!.offset.y -= dt * 0.5;
      shaftM.color.setHex(0xb3d9ff).multiplyScalar(1 + 0.8 * Math.sin(t * 23) * Math.sin(t * 7));
    }, 0, undefined, g);
    // relámpagos dentro de las nubes, que las iluminan por dentro
    for (let i = 0; i < Math.floor(grow * 4); i++) after(grow * 0.2 + Math.random() * grow * 0.8, () => {
      if (!S.alive) return;
      const a = Math.random() * TAU, r1 = rr(10, radius * 2.6), p0 = v3(g.position.x + Math.cos(a) * r1, STORM_Y - 4, g.position.z + Math.sin(a) * r1);
      beam(p0, p0.clone().add(v3(rnd(52), rr(-22, -4), rnd(52))), 0xbfe0ff, 0.9, 9, 0.4); d.flash(0.1);
    });
    return S;
  };
  /** Disipa la tormenta (nubes, lluvia, ojo y cielo oscuro) y la borra. */
  const stormFade = (S: Storm, wait: number) => {
    after(wait, () => {
      S.rain.on = false;
      const a0 = S.fade.map(m => m.opacity);
      run(2.2, k => S.fade.forEach((m, i) => { m.opacity = a0[i]! * (1 - k); }), 0, () => { S.alive = false; tasks.cancel(S.root); dispose(S.root); });
      modTo("storm", 0, 3);
    });
  };
  /** Del ojo de la tormenta baja un rayo colosal, la descarga corre por el suelo y llueven rayos sobre el campo. */
  const ecatombe = (p: THREE.Vector3, radius: number, S0: Storm | undefined) => {
    const c = v3(p.x, 0, p.z), S = S0 ?? stormClouds(c, radius, 0.6), top = c.clone().setY(STORM_Y - 10), col = ELEMENTS.lightning.color, glow = 0xdde8ff;
    const f0 = S.funMat.opacity;
    run(0.7, k => { S.funnel.scale.y = Math.max(0.05, 1 - k); S.funMat.opacity = f0 * (1 - k); }, 0.3);
    // 1) el líder: ramas finas que bajan a saltos desde la nube buscando el suelo, y una que sube del suelo a su encuentro
    const lead = new THREE.Group(); root.add(lead);
    const leadM = glowMat(0xeaf2ff, 0.9), leadS = glowMat(glow, 0.35);
    for (let b = 0; b < 6; b++) {
      const end = c.clone().add(v3(rnd(26), b === 0 ? 4 : rr(12, 34), rnd(26))), pts = boltPts(top, end, 14, 4);
      pts.forEach((pt, i) => after(0.02 + (i / pts.length) * 0.3 * (b === 0 ? 1 : rr(0.8, 1.3)), () => {
        if (i === 0) return; const a = pts[i - 1]!;
        lead.add(new THREE.Mesh(polyTube([a, pt], b === 0 ? 0.28 : 0.14, 4), leadM), new THREE.Mesh(polyTube([a, pt], b === 0 ? 0.9 : 0.45, 4), leadS));
      }));
    }
    after(0.18, () => { const up = boltPts(c.clone().setY(0.2), c.clone().setY(5), 4, 0.8); lead.add(new THREE.Mesh(polyTube(up, 0.25, 4), leadM)); sparks(c.clone().setY(0.4), "lightning", 30, 5, 0.6); });
    after(0.35, () => dispose(lead));
    // el suelo se carga: chispas que suben y pelos de luz en todo el círculo
    run(0.35, (_k, dt) => { for (let i = 0; i < Math.round(dt * 220); i++) { const a = Math.random() * TAU, r = Math.random() * radius * 0.6; parts.g(c.x + Math.cos(a) * r, 0.3, c.z + Math.sin(a) * r, 0, rr(2, 6), 0, 0xdfe9ff, rr(0.15, 0.35), 0.35, { drag: 1 }); } });
    after(0.35, () => {
      // 2) la descarga de retorno: tres rayos colosales por el mismo canal, que parpadean
      for (let k = 0; k < 3; k++) after(k * 0.11, () => { megaBolt(top, c.clone().add(v3(rnd(4) * k, 0.3, rnd(4) * k)), glow, k === 0 ? 1.35 : 0.85, k === 0 ? 5 : 2); d.flash(1 - k * 0.2); });
      for (const t of [0.09, 0.2, 0.33]) after(t, () => d.flash(0.75));
      d.hole(c.x, c.z, Math.min(8, radius * 0.28), 3.6);
      const g = new THREE.Group(); g.position.copy(c); root.add(g);
      const pm = glowMat(0xe0f0ff, 0.85), pillar = new THREE.Mesh(new THREE.CylinderGeometry(8, 13, STORM_Y - 10, 24, 1, true), pm); pillar.position.y = (STORM_Y - 10) / 2; g.add(pillar);
      const dm = glowMat(0xccdeff, 0.45), dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 14, 0, TAU, 0, Math.PI / 2), dm); dome.scale.setScalar(3); g.add(dome);
      const ballM = glowMat(0xffffff, 1), ball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), ballM); ball.position.y = 2; g.add(ball);
      run(1, k => {
        const s = lerp(0.05, 1, 1 - E.inQuad(clamp01(k / 0.9))); pillar.scale.set(s, 1, s); pm.opacity = 0.85 * (1 - clamp01(k / 0.9));
        dome.scale.setScalar(lerp(3, radius * 1.5, E.outCubic(k))); dm.opacity = 0.45 * (1 - E.inQuad(k));
        ball.scale.setScalar(2 + 10 * E.outExpo(clamp01(k / 0.25))); ballM.opacity = 1 - clamp01(k / 0.4);
      }, 0, () => { pillar.visible = dome.visible = ball.visible = false; });
      // 3) vidrio fundido en el cráter: un aro y grietas al blanco que se enfrían a naranja y se apagan
      const hr = Math.min(8, radius * 0.28), glass = new THREE.Color(), hot = new THREE.Color(0xf4f8ff), warm = new THREE.Color(0xff8a2a);
      const rimM = glowMat(0xf4f8ff, 0.95), rim = new THREE.Mesh(new THREE.RingGeometry(hr * 0.86, hr * 1.06, 64), rimM); rim.rotation.x = -Math.PI / 2; rim.position.y = 0.06; g.add(rim);
      const fulM = glowMat(0xf4f8ff, 0.95);
      for (let i = 0; i < 18; i++) {
        const a = (TAU * i) / 18 + rnd(0.25), from = v3(Math.cos(a) * hr, 0.06, Math.sin(a) * hr), pts = boltPts(from, v3(Math.cos(a) * hr * rr(1.8, 3.4), 0.06, Math.sin(a) * hr * rr(1.8, 3.4)), 8, 1.6).map(q => q.setY(0.06));
        const m = new THREE.Mesh(polyTube(pts, rr(0.08, 0.2), 4), fulM); m.scale.y = 0.3; g.add(m);
      }
      const bottomM = glowMat(0xbfd6ff, 0.8), bottom = new THREE.Mesh(new THREE.CircleGeometry(hr * 0.6, 40), bottomM); bottom.rotation.x = -Math.PI / 2; bottom.position.y = -3.6 * 0.8; g.add(bottom);
      run(12, (k, dt) => {
        glass.copy(hot).lerp(warm, smooth(0, 0.45, k)); rimM.color.copy(glass); fulM.color.copy(glass);
        rimM.opacity = 0.95 * (1 - smooth(0.5, 1, k)); fulM.opacity = 0.95 * (1 - smooth(0.3, 0.85, k)); bottomM.opacity = 0.8 * (1 - smooth(0.2, 0.9, k));
        if (Math.random() < dt * 8 * (1 - k)) { const a = Math.random() * TAU; parts.s(c.x + Math.cos(a) * hr * rr(0.3, 1), 0.3, c.z + Math.sin(a) * hr * rr(0.3, 1), 0, rr(1, 2.5), 0, 0x5c5a60, rr(1.5, 3), 2.5, { grow: 1.4, drag: 0.6, alpha: 0.35 }); }
      }, 0, () => dispose(g));
      impact(c, "lightning", 9, true); ringFx(c, radius * 1.6, glow, 1); ringFx(c, radius, glow, 0.7); ringFx(c, radius * 0.5, glow, 0.45);
      shakeAt(c, 1, radius * 4);
      for (let i = 0; i < 14; i++) {
        const a = (TAU * i) / 14 + Math.random() * 0.3, mid = c.clone().add(v3(Math.cos(a + 0.2), 0, Math.sin(a + 0.2)).multiplyScalar(radius * 0.5)).setY(0.4), end = c.clone().add(v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius)).setY(0.3);
        beam(c.clone().setY(0.4), mid, col, 0.6, 6, 0.6); beam(mid, end, col, 0.4, 6, 0.6);
      }
      sparks(c.clone().setY(0.3), "lightning", 200, 16, 1.5);
    });
    // 4) arcos que reptan por el suelo cargado durante unos segundos
    run(4, (k, dt) => {
      if (Math.random() > dt * 14 * (1 - k * 0.6)) return;
      const a = Math.random() * TAU, r = rr(2, radius * 0.9), p0 = c.clone().add(v3(Math.cos(a) * r, 0.25, Math.sin(a) * r)), p1 = p0.clone().add(v3(rnd(7), 0, rnd(7))).setY(0.25);
      beam(p0, p1, col, 0.18, 6, 0.18);
    }, 0.7);
    // 5) lluvia de rayos sobre el campo; los más gordos dejan su cráter
    for (let i = 0; i < 34; i++) after(0.9 + Math.random() * 3.4, () => {
      const a = Math.random() * TAU, tgt = c.clone().add(v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius * Math.sqrt(Math.random())));
      const tp = c.clone().add(v3(Math.cos(a) * rr(4, 24), STORM_Y - 12, Math.sin(a) * rr(4, 24))), big = i % 4 === 0;
      megaBolt(tp, tgt.clone().setY(0.3), glow, big ? 0.55 : 0.35, big ? 3 : 1); d.flash(big ? 0.45 : 0.25); impact(tgt, "lightning", big ? 3.6 : 2.8, false); shakeAt(tgt, big ? 0.45 : 0.3, 50);
      if (big) { d.hole(tgt.x, tgt.z, rr(1.4, 2.2), 1.1); ringFx(tgt, 6, glow, 0.4); }
    });
    stormFade(S, 4.5);
  };

  // ================= Era de hielo =================
  const iceMat = () => new THREE.MeshStandardMaterial({ color: 0xb8e6ff, emissive: 0x4a9fe0, emissiveIntensity: 0.55, roughness: 0.1, metalness: 0.05, transparent: true, opacity: 0.88, flatShading: true });
  const spikeGeo = new THREE.ConeGeometry(1, 1, 5); spikeGeo.translate(0, 0.5, 0);
  /** Casteo: el suelo se congela desde el mago, crecen cristales en el sello y empieza a nevar. */
  const channelIce = (ch: Chan) => {
    const g = new THREE.Group(); ch.circle.add(g);
    const fm = new THREE.MeshStandardMaterial({ color: 0xd9f0ff, map: noise(6, 6), transparent: true, opacity: 0.8, roughness: 0.1, metalness: 0.3 });
    const frost = new THREE.Mesh(new THREE.CircleGeometry(ch.radius, 48), fm); frost.rotation.x = -Math.PI / 2; frost.position.y = 0.08; frost.scale.setScalar(0.02); g.add(frost);
    run(ch.dur, k => { frost.scale.setScalar(Math.max(0.02, E.outQuad(k))); }, 0, undefined, ch.owner);
    const im = iceMat();
    for (let i = 0; i < 14; i++) {
      const a = (TAU * i) / 14, c = new THREE.Mesh(spikeGeo, im); c.userData.shared = true;
      c.position.set(Math.cos(a) * ch.radius * 0.93, 0, Math.sin(a) * ch.radius * 0.93); c.rotation.set(rnd(0.6), 0, rnd(0.6)); c.scale.set(0.9, 0.01, 0.9); g.add(c);
      const h = rr(4, 8);
      run(0.4, k => { const e = E.outBack(k); c.scale.set(0.9 + 0.36 * e, Math.max(0.01, h * e), 0.9 + 0.36 * e); }, (ch.dur * i) / 14 * 0.8, undefined, ch.owner);
    }
    ch.ice = g;
  };
  /** Glaciar colosal en el centro, oleadas de picos de hielo hacia fuera y ventisca; al final, todo estalla en esquirlas. */
  const iceAge = (p: THREE.Vector3, radius: number) => {
    const c = v3(p.x, 0, p.z), g = new THREE.Group(); g.position.copy(c); root.add(g);
    const im = iceMat(), HOLD = EPICS.blizzard.field?.sec ?? 45; // el campo de hielo dura lo que el del servidor (daña y ralentiza) y luego se derrite
    const spikes: THREE.Mesh[] = [];
    const spike = (pos: THREE.Vector3, rot: THREE.Euler | null, h: number, w: number, dur: number, delay = 0) => {
      const s = new THREE.Mesh(spikeGeo, im); s.userData.shared = true; s.position.copy(pos); if (rot) s.rotation.copy(rot); s.scale.set(w, 0.01, w); g.add(s);
      spikes.push(s); run(dur, k => { s.scale.y = Math.max(0.01, h * E.outBack(k)); }, delay);
    };
    d.flash(0.7); shakeAt(c, 1, radius * 3); impact(c, "frost", 9, true);
    // 1) la capa de hielo se extiende desde el centro, brillante y con grietas blancas
    const sheetM = new THREE.MeshStandardMaterial({ color: 0xcfeeff, emissive: 0x3d8fd0, emissiveIntensity: 0.35, roughness: 0.06, metalness: 0.25, map: noise(5, 5), transparent: true, opacity: 0.82, depthWrite: false });
    const sheet = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.05, 64), sheetM); sheet.rotation.x = -Math.PI / 2; sheet.position.y = 0.07; sheet.scale.setScalar(0.02); sheet.renderOrder = 3; g.add(sheet);
    run(0.9, k => { sheet.scale.setScalar(Math.max(0.02, E.outCubic(k))); });
    const crackM = glowMat(0xf2fbff, 0.85);
    for (let i = 0; i < 22; i++) {
      const a = (TAU * i) / 22 + rnd(0.2), end = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius * rr(0.6, 1.02));
      const pts = boltPts(v3(0, 0.09, 0), end.setY(0.09), 12, 2.2).map(q => q.setY(0.09));
      const cm = new THREE.Mesh(polyTube(pts, rr(0.06, 0.16)), crackM); cm.scale.set(0.01, 1, 0.01); g.add(cm);
      run(0.9, k => { const e = Math.max(0.01, E.outCubic(k)); cm.scale.set(e, 1, e); }, 0.05);
    }
    // 2) el glaciar del centro: un racimo de cristales colosales con un brillo dentro
    spike(v3(), null, 62, 8.5, 0.45);
    for (let i = 0; i < 11; i++) {
      const a = (TAU * i) / 11 + rnd(0.2), r = rr(4, 9), tilt = rr(0.3, 0.6);
      spike(v3(Math.cos(a) * r, 0, Math.sin(a) * r), new THREE.Euler(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt), rr(18, 38), rr(2.8, 5), 0.4, rr(0, 0.15));
    }
    const coreM = glowMat(0x9fdcff, 0.3), core = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), coreM); core.position.y = 14; core.scale.set(6, 16, 6); g.add(core);
    // 3) oleadas de picos hacia fuera
    for (let kk = 1; kk <= 6; kk++) {
      const rk = (radius * kk) / 6.4, n = 7 + kk * 5;
      after(0.12 + kk * 0.15, () => {
        ringFx(c, rk, 0xbfe6ff, 0.5); shakeAt(c, 0.35, radius * 3);
        for (let i = 0; i < n; i++) {
          const a = (TAU * i) / n + Math.random() * 0.2, pp = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(rk * rr(0.9, 1.05)).setY(-0.5);
          spike(pp, new THREE.Euler(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5), rr(4, 12) * (1.3 - kk * 0.08), rr(0.9, 1.9), 0.2);
          if (i % 5 === 0) impact(c.clone().add(pp), "frost", 1.8, false);
        }
      });
    }
    // 4) la corona: un anillo de témpanos altos inclinados hacia fuera en el borde
    after(1.1, () => {
      ringFx(c, radius * 1.05, 0xe6f6ff, 0.7); shakeAt(c, 0.5, radius * 3);
      for (let i = 0; i < 44; i++) {
        const a = (TAU * i) / 44 + rnd(0.05), pp = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius * rr(0.98, 1.06)).setY(-0.4), lean = rr(0.35, 0.6);
        spike(pp, new THREE.Euler(Math.sin(a) * lean, 0, -Math.cos(a) * lean), rr(9, 18), rr(1.4, 2.6), 0.25, rr(0, 0.25));
      }
    });
    // 5) aurora boreal sobre el campo helado
    const auroraM = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uA: { value: 0 } },
      vertexShader: "varying vec2 vUv; uniform float uT; void main() { vUv = uv; vec3 p = position; p.z += sin(p.x * 0.05 + uT * 0.6) * 9.0 + sin(p.x * 0.11 - uT * 0.9) * 4.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }",
      fragmentShader: "varying vec2 vUv; uniform float uT; uniform float uA; void main() { float b = pow(1.0 - vUv.y, 1.6) * smoothstep(0.0, 0.12, vUv.y); float rays = 0.55 + 0.45 * sin(vUv.x * 90.0 + uT * 1.7) * sin(vUv.x * 37.0 - uT); vec3 col = mix(vec3(0.15, 1.0, 0.6), vec3(0.55, 0.35, 1.0), smoothstep(0.35, 1.0, vUv.y)); gl_FragColor = vec4(col * b * rays * uA * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x), 1.0); }",
    });
    for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 4.5, 34, 80, 1), auroraM); m.position.set(rnd(20), 62 + i * 9, -radius * 0.6 + i * radius * 0.6); m.rotation.y = rnd(0.5); g.add(m); }
    run(HOLD, (k, dt) => {
      auroraM.uniforms.uT!.value += dt; auroraM.uniforms.uA!.value = 0.55 * smooth(0, 0.05, k) * (1 - smooth(0.35, 0.6, k));
      coreM.opacity = 0.3 * (0.75 + 0.25 * Math.sin(k * HOLD * 2)) * (1 - smooth(0.9, 1, k));
    }, 0.6);
    // 6) ventisca: copos en torbellino y niebla helada a ras de suelo
    let wind = true;
    run(8, (_k, dt) => {
      if (!wind) return;
      for (let i = 0; i < Math.round(dt * 200); i++) { const a = Math.random() * TAU, r = rr(2, radius), y = rr(0.5, 9); parts.s(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r, -Math.sin(a) * 22 - Math.cos(a) * 2, rr(1, 3), Math.cos(a) * 22 - Math.sin(a) * 2, 0xffffff, rr(0.25, 0.6), 1.4, { drag: 0.6, alpha: 0.85 }); }
      for (let i = 0; i < Math.round(dt * 30); i++) { const a = Math.random() * TAU, r = rr(4, radius); parts.s(c.x + Math.cos(a) * r, 0.4, c.z + Math.sin(a) * r, -Math.sin(a) * 3, 0.2, Math.cos(a) * 3, 0xdcecff, rr(2, 4), 3, { grow: 1.5, drag: 0.4, alpha: 0.3 }); }
    });
    after(8, () => { wind = false; sparks(c.clone().setY(2), "frost", 160, 14, 1.3); });
    // destellos sueltos sobre el hielo mientras dura
    run(HOLD - 8, (_k, dt) => { for (let i = 0; i < Math.round(dt * 10 + Math.random() * 0.5); i++) { const a = Math.random() * TAU, r = Math.random() * radius; parts.g(c.x + Math.cos(a) * r, rr(0.2, 4), c.z + Math.sin(a) * r, 0, 0.3, 0, 0xeaf8ff, rr(0.12, 0.25), 0.8, { drag: 1 }); } }, 8);
    // 7) el deshielo: los picos se hunden goteando, la capa se apaga y se libera todo
    after(HOLD, () => {
      const h0 = spikes.map(s => s.scale.y);
      run(7, (k, dt) => {
        spikes.forEach((s, i) => { s.scale.y = Math.max(0.01, h0[i]! * (1 - E.inQuad(k))); });
        sheetM.opacity = 0.82 * (1 - k); crackM.opacity = 0.85 * (1 - k); im.opacity = 0.88 * (1 - E.inQuad(clamp01((k - 0.6) / 0.4)));
        for (let i = 0; i < Math.round(dt * 40); i++) { const a = Math.random() * TAU, r = Math.random() * radius; parts.s(c.x + Math.cos(a) * r, rr(1, 8), c.z + Math.sin(a) * r, 0, -1, 0, 0x9fd0f0, rr(0.08, 0.15), 0.8, { grav: 9, alpha: 0.8 }); }
      }, 0, () => dispose(g));
    });
  };

  // ================= Tsunami =================
  const waterMat = (alpha: number) => new THREE.MeshStandardMaterial({ color: 0x4099e6, map: noise(4, 2), transparent: true, opacity: alpha, metalness: 0.2, roughness: 0.08, emissive: 0x1a5999, emissiveIntensity: 0.6, side: THREE.DoubleSide, depthWrite: alpha > 0.9 });
  /** Casteo: el agua brota del suelo y gira en espiral alrededor del mago, cada vez más alta. */
  const channelWater = (ch: Chan) => {
    const g = new THREE.Group(); ch.circle.add(g);
    const wm = waterMat(0.55), pool = new THREE.Mesh(new THREE.CircleGeometry(ch.radius, 48), wm); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.1; pool.scale.setScalar(0.02); g.add(pool);
    let t = 0;
    run(ch.dur, (k, dt) => {
      t += dt; pool.scale.setScalar(Math.max(0.02, k)); wm.map!.offset.set(t * 0.1, t * 0.05);
      for (let i = 0; i < Math.round(dt * 130); i++) { const a = Math.random() * TAU, r = rr(5, 7); parts.g(ch.c.x + Math.cos(a) * r, 0.3, ch.c.z + Math.sin(a) * r, -Math.sin(a) * 9 + Math.cos(a) * 1.5, rr(4, 9 + t * 5), Math.cos(a) * 9 + Math.sin(a) * 1.5, Math.random() < 0.5 ? 0x5aa8e0 : 0xbfe5ff, rr(0.25, 0.5), 2, { grav: 1, drag: 0.5 }); }
    }, 0, undefined, ch.owner);
    ch.water = g;
  };
  /** Ola gigante: detrás del campo se alza, barre el círculo hacia la cámara, rompe y lo deja inundado. */
  const tsunami = (p: THREE.Vector3, radius: number) => {
    const c = v3(p.x, 0, p.z), dir = toCam(c), g = new THREE.Group(); g.position.copy(c); root.add(g);
    const H = 24, W = radius * 2.6;
    const prof: [number, number][] = [[-9, 0], [-6, H * 0.35], [-3, H * 0.75], [0, H * 0.97], [3, H], [6, H * 0.88], [7.5, H * 0.68], [6, H * 0.5], [3.5, H * 0.55], [2.5, H * 0.3], [3.5, 0]];
    const pos: number[] = [], colr: number[] = [], uv: number[] = [], segs = 24, cc = new THREE.Color(), deep = new THREE.Color(0x08335c), top = new THREE.Color(0x2699cc), foam = new THREE.Color(0xf2f8ff);
    for (let i = 0; i < segs; i++) {
      const x0 = -W / 2 + (W * i) / segs, x1 = -W / 2 + (W * (i + 1)) / segs;
      const e = (x: number) => (1 - (Math.abs(x) / (W / 2)) ** 8 * 0.7) * (1 + Math.sin(x * 0.35) * 0.08);
      for (let j = 0; j < prof.length - 1; j++) {
        const [az, ay] = prof[j]!, [bz, by] = prof[j + 1]!;
        const quad: [number, number, number, number, number][] = [[x0, ay * e(x0), az, i / segs * 6, j / prof.length * 2], [x1, ay * e(x1), az, (i + 1) / segs * 6, j / prof.length * 2], [x1, by * e(x1), bz, (i + 1) / segs * 6, (j + 1) / prof.length * 2], [x0, by * e(x0), bz, i / segs * 6, (j + 1) / prof.length * 2]];
        for (const k of [0, 1, 2, 0, 2, 3]) {
          const q = quad[k]!, hy = q[1] / H;
          cc.copy(deep).lerp(top, clamp01(hy * 1.3)); if (hy > 0.82) cc.lerp(foam, clamp01((hy - 0.82) / 0.12));
          pos.push(q[0], q[1], q[2]); colr.push(cc.r, cc.g, cc.b); uv.push(q[3], q[4]);
        }
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const wm = new THREE.MeshStandardMaterial({ vertexColors: true, map: noise(1, 1), roughness: 0.12, metalness: 0.2, emissive: 0x001a33, side: THREE.DoubleSide, transparent: true });
    wm.map!.colorSpace = THREE.NoColorSpace;
    const holder = new THREE.Group(); holder.rotation.y = Math.atan2(dir.x, dir.z); g.add(holder); // +Z hacia la cámara
    const wave = new THREE.Mesh(geo, wm); wave.position.z = -radius * 1.2; wave.scale.y = 0.02; holder.add(wave);
    const travel = 2.6, fp = v3();
    let foamOn = true;
    shakeAt(c, 0.4, radius * 3);
    run(0.7 + travel + 0.7, (k, dt) => {
      const t = k * (0.7 + travel + 0.7);
      wm.map!.offset.x += dt * 0.15; wm.map!.offset.y -= dt * 0.6;
      if (t < 0.7) wave.scale.y = Math.max(0.02, E.outBack(t / 0.7));
      else if (t < 0.7 + travel) { wave.position.z = lerp(-radius * 1.2, radius * 0.9, 1 - Math.cos(((t - 0.7) / travel) * Math.PI / 2)); shakeAt(c, 0.3, radius * 3); }
      else { if (foamOn) { foamOn = false; d.flash(0.25); shakeAt(c, 0.9, radius * 3); } const e = E.inQuad((t - 0.7 - travel) / 0.7); wave.scale.set(1, Math.max(0.05, 1 - e), 1 + 0.6 * e); }
      if (foamOn) for (let i = 0; i < Math.round(dt * 260); i++) { wave.localToWorld(fp.set(rnd(W * 0.9), H * 0.95 * wave.scale.y, 4)); const s = rr(6, 14); parts.s(fp.x, fp.y, fp.z, dir.x * s + rnd(3), s * 0.6, dir.z * s + rnd(3), 0xf0f8ff, rr(0.8, 2.6), 1.2, { grav: 12, drag: 0.8, alpha: 0.85 }); }
    }, 0, () => dispose(wave));
    const side = v3(-dir.z, 0, dir.x);
    for (let i = 0; i < 14; i++) { const f = i / 13; after(0.7 + travel * Math.sqrt(f), () => impact(c.clone().addScaledVector(dir, lerp(-radius, radius, f)).addScaledVector(side, rnd(radius * 1.6)), "water", 2.4, false)); }
    // inundación que se retira
    const flm = waterMat(0), flood = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.2, 48), flm); flood.rotation.x = -Math.PI / 2; flood.position.y = 0.25; g.add(flood);
    run(1.5, k => { flm.opacity = 0.7 * k; }, 0.9);
    run(3, k => { flm.opacity = 0.7 * (1 - k); flood.scale.setScalar(1 - 0.4 * k); flm.map!.offset.x += 0.002; }, 4.9, () => dispose(g));
    // aguacero breve sobre el círculo
    const rain = localRain(c, radius); rain.on = true; after(2.2, () => { rain.on = false; });
    for (let i = 0; i < 3; i++) ringFx(c, radius * (1 + i * 0.12), 0xbfe5ff, 1);
  };

  // ================= Espada del Juicio =================
  /** El cielo se abre en dos sobre `at`: una grieta de luz se ensancha entre nubes que se apartan y baja un haz. */
  const skyRift = (at: THREE.Vector3, ct: number): Rift => {
    const g = new THREE.Group(); g.position.set(at.x, 0, at.z); root.add(g);
    const view = toCam(at); g.rotation.y = Math.atan2(-view.x, -view.z); // la grieta cruza el cielo de lado a lado vista desde la cámara
    const riftM = glowMat(0xfff8d9, 0), rift = new THREE.Mesh(new THREE.BoxGeometry(200, 0.5, 1), riftM); rift.position.y = 90; rift.scale.z = 0.5; g.add(rift);
    const cm = new THREE.MeshStandardMaterial({ color: 0xfff8e6, emissive: 0xffedc7, emissiveIntensity: 0.85, roughness: 1, flatShading: true, transparent: true, opacity: 0 });
    const banks: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const bank = new THREE.Group(); bank.position.set(0, 92, side * 4); g.add(bank); banks.push(bank);
      for (let i = 0; i < 11; i++) { const r = rr(12, 20), m = new THREE.Mesh(puffGeo, cm); m.userData.shared = true; m.scale.set(r, r * 0.8, r); m.rotation.y = Math.random() * TAU; m.position.set(lerp(-100, 100, i / 10) + rnd(12), rr(-3, 4), side * r * 0.9); bank.add(m); }
    }
    const rayM = glowMat(0xffe699, 0), ray = new THREE.Mesh(new THREE.CylinderGeometry(9, 4, 90, 24, 1, true), rayM); ray.position.y = 45; g.add(ray);
    const R: Rift = { root: g, fade: [cm, riftM, rayM], motes: false, c: g.position.clone() };
    run(ct * 0.3, k => { cm.opacity = 0.92 * k; });
    modTo("holy", 1, ct * 0.5);
    run(ct * 0.55, k => { riftM.opacity = clamp01(k * ct * 0.55 / 0.4); rift.scale.z = lerp(0.5, 16, E.outQuad(k)); banks.forEach((b, i) => { b.position.z = lerp(i ? 4 : -4, i ? 30 : -30, E.outQuad(clamp01(k * 0.55 / 0.6 / 0.55))); }); }, ct * 0.35);
    run(ct * 0.4, k => { rayM.opacity = 0.1 * k; }, ct * 0.5, () => { R.motes = true; });
    run(60, (_k, dt) => { if (R.motes) for (let i = 0; i < Math.round(dt * 26); i++) { const a = Math.random() * TAU, r = Math.random() * 6; parts.g(R.c.x + Math.cos(a) * r, 70 + rnd(12), R.c.z + Math.sin(a) * r, rnd(1), -rr(4, 9), rnd(1), GOLD, rr(0.3, 0.7), 3, { drag: 0 }); } }, 0, undefined, g);
    return R;
  };
  const riftClose = (R: Rift, dur: number, delay = 0) => {
    after(delay, () => { R.motes = false; const a0 = R.fade.map(m => m.opacity); run(dur, k => R.fade.forEach((m, i) => { m.opacity = a0[i]! * (1 - k); }), 0, () => { tasks.cancel(R.root); dispose(R.root); }); });
  };
  /** Una espada de luz colosal cae por la grieta del cielo y se clava en el suelo, donde se queda un rato. */
  const divineSword = (at0: THREE.Vector3, radius: number, R0: Rift | undefined) => {
    const at = at0.clone().setY(0), R = R0 ?? skyRift(at, 0.6);
    const sword = new THREE.Group(); sword.position.copy(at).setY(170); sword.rotation.z = 0.12; root.add(sword);
    const blade = solidMat(0xdbe0f2, { emissive: 0xe6cc80, ei: 0.35, metal: 0.3, rough: 0.3 }), edge = glowMat(0xfff2bf, 1), gold = solidMat(0xffc74d, { emissive: 0xffb333, ei: 0.3, metal: 0.9, rough: 0.25 }), halo = glowMat(0xffd973, 0.12);
    const b = new Builder();
    const tip = new THREE.ConeGeometry(3.5, 10, 4); tip.scale(1, 1, 0.37);
    b.add(tip, blade, [0, 5, 0], [Math.PI, Math.PI / 4, 0]).add(new THREE.BoxGeometry(7, 30, 1.3), blade, [0, 25, 0]).add(new THREE.BoxGeometry(1.2, 34, 1.6), edge, [0, 22, 0]);
    b.add(new THREE.BoxGeometry(10, 42, 3), halo, [0, 20, 0]).add(new THREE.BoxGeometry(26, 2.6, 3.2), gold, [0, 41.2, 0]);
    for (const sx of [-1, 1]) b.add(new THREE.SphereGeometry(2, 10, 8), edge, [sx * 13.5, 41.2, 0]);
    b.add(new THREE.BoxGeometry(2.4, 11, 2.4), gold, [0, 48, 0]).add(new THREE.SphereGeometry(2.8, 12, 8), edge, [0, 55.5, 0]);
    sword.add(b.build());
    const flareM = glowMat(0xffe699, 0.55), flare = new THREE.Mesh(new THREE.CylinderGeometry(9, 0.5, 22, 20, 1, true), flareM); flare.position.y = 9; sword.add(flare);
    let trail = true; const tp = v3();
    run(2.8, (k, dt) => {
      const t = k * 2.8; if (t < 0.2) return;
      const e = E.inOutSine((t - 0.2) / 2.6); // cámara lenta: baja despacio y solo acelera al final
      sword.position.y = lerp(170, -9, 1 - Math.cos(((t - 0.2) / 2.6) * Math.PI / 2)); sword.rotation.z = lerp(0.12, 0, e);
      d.shake(0.25 * e * (d.actor(d.myId()) ? 1 : 0));
      if (trail) for (let i = 0; i < Math.round(dt * 160); i++) { sword.localToWorld(tp.set(rnd(10), 20 + rnd(52), rnd(4))); parts.g(tp.x, tp.y, tp.z, rnd(2), rr(2, 6), rnd(2), Math.random() < 0.5 ? GOLD : 0xffffff, rr(1, 2.6), 1.6, { drag: 1, grow: -0.4 }); }
    }, 0, () => {
      trail = false; flare.removeFromParent(); flareM.dispose();
      judgement(at, radius);
      impact(at, "lightning", 7, true); impact(at, "physical", 5, true);
      for (let i = 0; i < 10; i++) { const a = (TAU * i) / 10 + Math.random() * 0.3; beam(at.clone().setY(0.3), at.clone().add(v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius * rr(0.6, 1))).setY(0.3), GOLD, 0.3, 7, 0.6); }
      riftClose(R, 2.5, 1); modTo("holy", 0, 3, 1.6);
    });
    judgementCharge(at, radius, 2.8);
    // se queda clavada brillando ~20 s y luego se deshace en luz hacia arriba
    after(20.8, () => {
      for (let i = 0; i < 160; i++) parts.g(at.x + rnd(4), 18 + rnd(40), at.z + rnd(2), rnd(1), rr(3, 9), rnd(1), GOLD, rr(0.4, 1), 2, { grav: -2, drag: 0.5 });
      fadeOut(sword, 2);
    });
  };

  /** Mientras cae la espada: la luz se junta en el suelo donde va a clavarse y se enciende un sello que gira. */
  const judgementCharge = (at: THREE.Vector3, radius: number, fall: number) => {
    const sig = sigil(radius * 0.7, GOLD, 0); sig.position.copy(at).setY(0.02); root.add(sig);
    const sm = matsOf(sig) as THREE.MeshBasicMaterial[];
    run(fall - 0.9, (k, dt) => {
      sm.forEach(m => { m.opacity = 0.9 * E.inQuad(k); }); sig.rotation.y += dt * (0.4 + k * 3); sig.scale.setScalar(lerp(1.4, 0.8, E.inQuad(k)));
      for (let i = 0; i < Math.round(dt * 90 * (0.3 + k)); i++) { // motas que entran en espiral hacia el punto
        const a = Math.random() * TAU, r = rr(6, radius * 1.3), px = at.x + Math.cos(a) * r, pz = at.z + Math.sin(a) * r, sp = r / 0.9;
        parts.g(px, rr(0.3, 3), pz, -Math.cos(a - 0.6) * sp, rr(0, 1.5), -Math.sin(a - 0.6) * sp, Math.random() < 0.6 ? GOLD : 0xffffff, rr(0.3, 0.8), 0.85, { drag: 0.4 });
      }
    }, 0.9, () => dispose(sig));
  };
  /** El impacto de la espada: cráter enorme, explosión de luz en capas y el suelo agrietado de oro. */
  const judgement = (at: THREE.Vector3, radius: number) => {
    const holeR = Math.min(10, radius * 0.62), holeD = 5;
    d.hole(at.x, at.z, holeR, holeD);
    d.flash(1); shakeAt(at, 1, radius * 5);
    after(0.08, () => d.flash(1));
    const g = new THREE.Group(); g.position.copy(at).setY(0); root.add(g);
    // 1) núcleo blanco que se hincha de golpe y esfera dorada detrás
    const coreM = glowMat(0xffffff, 1), shellM = glowMat(0xffd56b, 0.7, true, noise(3, 2));
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), coreM), shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), shellM);
    core.position.y = shell.position.y = 3; g.add(core, shell);
    run(1.6, (k, dt) => {
      core.scale.setScalar(1 + radius * 0.95 * E.outExpo(clamp01(k / 0.3))); coreM.opacity = 1 - E.inQuad(clamp01(k / 0.55));
      shell.scale.setScalar(1 + radius * 1.9 * E.outCubic(clamp01((k - 0.04) / 0.7))); shellM.opacity = 0.7 * (1 - E.inQuad(clamp01((k - 0.15) / 0.85)));
      shell.rotation.y += dt * 0.8; shellM.map!.offset.y -= dt * 0.6;
    }, 0, () => { core.visible = shell.visible = false; });
    // 2) columna de luz hasta el cielo: se ensancha, aguanta y se afina
    const colM = glowMat(0xfff2c4, 0.85, true, noise(2, 1)), innerM = glowMat(0xffffff, 1);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(8, 12, 320, 28, 1, true), colM), inner = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 4, 320, 16, 1, true), innerM);
    col.position.y = inner.position.y = 160; col.scale.set(0.1, 1, 0.1); inner.scale.set(0.1, 1, 0.1); g.add(col, inner);
    run(3.2, (k, dt) => {
      const w = k < 0.1 ? E.outQuad(k / 0.1) : 1 - E.inQuad(clamp01((k - 0.35) / 0.65)) * 0.97;
      col.scale.set(w, 1, w); inner.scale.set(w * 1.1, 1, w * 1.1);
      colM.opacity = 0.85 * (1 - clamp01((k - 0.6) / 0.4)); innerM.opacity = 1 - clamp01((k - 0.5) / 0.5); colM.map!.offset.y -= dt * 2.2;
    }, 0, () => { col.visible = inner.visible = false; });
    // 3) estrella de haces: rayos de luz finos y largos que salen en todas direcciones y giran despacio
    const rays = new THREE.Group(); rays.position.y = 4; g.add(rays);
    const rayGeo = new THREE.BoxGeometry(1, 1, 1); rayGeo.translate(0, 0, 0.5);
    const rayMs: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 22; i++) {
      const m = glowMat(i % 3 ? GOLD : 0xffffff, 0.9); rayMs.push(m);
      const r = new THREE.Mesh(rayGeo, m); r.userData.shared = true;
      r.rotation.set(-rr(0.05, 0.9), (TAU * i) / 22 + rnd(0.2), 0, "YXZ");
      const L = rr(60, 140), w = rr(0.5, 1.6); r.scale.set(w, w * 0.4, 0.01); rays.add(r);
      run(1.8, k => { r.scale.z = Math.max(0.01, L * E.outExpo(clamp01(k / 0.25))); r.scale.x = w * (1 - k * 0.8); m.opacity = 0.9 * (1 - E.inQuad(k)); }, rr(0, 0.12));
    }
    run(2, (_k, dt) => { rays.rotation.y += dt * 0.35; }, 0, () => { rays.visible = false; });
    // 4) onda expansiva a ras de suelo y muro de polvo dorado que barre el campo
    const waveM = glowMat(0xffe7a3, 0.9), wave = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 96), waveM); wave.rotation.x = -Math.PI / 2; wave.position.y = 0.4; g.add(wave);
    const wallM = glowMat(0xffdf8a, 0.5, true, noise(6, 1)), wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 7, 64, 1, true), wallM); wall.position.y = 3.5; g.add(wall);
    run(1.4, (k, dt) => {
      const r = 2 + radius * 3 * E.outCubic(k); wave.scale.setScalar(r); wall.scale.set(r, lerp(1, 0.3, k), r);
      waveM.opacity = 0.9 * (1 - k); wallM.opacity = 0.5 * (1 - E.inQuad(k)); wallM.map!.offset.x += dt * 0.5;
      for (let i = 0; i < Math.round(dt * 160); i++) { const a = Math.random() * TAU; parts.s(at.x + Math.cos(a) * r, 0.5, at.z + Math.sin(a) * r, Math.cos(a) * 6, rr(1, 4), Math.sin(a) * 6, 0xcbb48a, rr(1.2, 2.6), 1.4, { drag: 1.6, grow: 1.6, alpha: 0.45 }); }
    }, 0.05, () => { wave.visible = wall.visible = false; });
    // 5) aureola en el cielo y segundo latido de luz
    const haloM = glowMat(GOLD, 0.9), halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 96), haloM); halo.rotation.x = Math.PI / 2; halo.position.y = 45; g.add(halo);
    run(2.4, k => { halo.scale.setScalar(4 + radius * 2.4 * E.outCubic(k)); haloM.opacity = 0.9 * (1 - k); }, 0.2, () => { halo.visible = false; });
    after(0.75, () => { lightExplosion(at.clone().setY(1), radius * 0.6); ringFx(at, radius * 2.2, 0xfff2cc, 0.9); shakeAt(at, 0.6, radius * 4); });
    // 6) roca: losas del borde del cráter que salen volando y caen
    const rock = solidMat(0x6e6455, { rough: 1 });
    for (let i = 0; i < 26; i++) {
      const a = (TAU * i) / 26 + rnd(0.2), slab = new THREE.Mesh(new THREE.BoxGeometry(rr(1.5, 3.4), rr(0.6, 1.3), rr(1.5, 3)), rock);
      const p0 = v3(Math.cos(a) * holeR * 0.8, 0, Math.sin(a) * holeR * 0.8), vel = v3(Math.cos(a) * rr(6, 16), rr(10, 22), Math.sin(a) * rr(6, 16)), spin = v3(rnd(8), rnd(8), rnd(8));
      slab.position.copy(p0); g.add(slab);
      let t = 0;
      run(3, (_k, dt) => {
        t += dt; if (slab.position.y < -0.5 && t > 0.3) return;
        slab.position.set(p0.x + vel.x * t, p0.y + vel.y * t - 15 * t * t, p0.z + vel.z * t);
        slab.rotation.set(spin.x * t, spin.y * t, spin.z * t);
        if (Math.random() < 0.3) parts.g(slab.position.x, slab.position.y, slab.position.z, 0, 0, 0, GOLD, 0.5, 0.5, { drag: 1 });
      }, 0, () => { slab.removeFromParent(); slab.geometry.dispose(); });
    }
    // 7) luz fundida en el fondo del cráter (se ve por el agujero) y grietas de oro que salen del borde
    const poolM = glowMat(0xffd98a, 0.9), pool = new THREE.Mesh(new THREE.CircleGeometry(holeR * 0.7, 48), poolM); pool.rotation.x = -Math.PI / 2; pool.position.y = -holeD * 0.78; g.add(pool);
    const crackM = glowMat(0xffd56b, 0.95);
    for (let i = 0; i < 14; i++) {
      const a = (TAU * i) / 14 + rnd(0.3), from = v3(Math.cos(a) * holeR * 0.98, 0.07, Math.sin(a) * holeR * 0.98), to = v3(Math.cos(a) * holeR * rr(1.6, 2.6), 0.07, Math.sin(a) * holeR * rr(1.6, 2.6));
      const pts = boltPts(from, to, 7, 1.4).map(p => p.setY(0.07));
      const cm = new THREE.Mesh(polyTube(pts, rr(0.12, 0.28), 4), crackM); cm.scale.y = 0.25; g.add(cm);
    }
    run(22, (k, dt) => {
      const fl = 0.85 + 0.15 * Math.sin(k * 22 * 9) * Math.sin(k * 22 * 3.3);
      poolM.opacity = 0.9 * fl * (1 - smooth(0.75, 1, k)); crackM.opacity = 0.95 * fl * (1 - smooth(0.35, 0.9, k));
      for (let i = 0; i < Math.round(dt * 40 * (1 - k)); i++) { const a = Math.random() * TAU, r = Math.random() * holeR * 0.8; parts.g(at.x + Math.cos(a) * r, -holeD * 0.6, at.z + Math.sin(a) * r, rnd(0.6), rr(3, 8), rnd(0.6), Math.random() < 0.5 ? GOLD : 0xfff6da, rr(0.3, 0.9), 2.2, { grav: -0.5, drag: 0.6 }); }
    }, 0, () => dispose(g));
    sparks(at.clone().setY(1), "light", 220, 16, 1.6);
  };

  // ================= Prisión de Yggdrasil =================
  /** El árbol del mundo: tronco de hebras retorcidas, raíces que se clavan en la tierra, ramas y copas turquesa. */
  const worldTree = () => {
    const tree = new THREE.Group();
    const bark = solidMat(0x33210f, { emissive: 0xffbf59, ei: 0.12, map: noise(1, 6), rough: 0.95 });
    const leaf = solidMat(0x38947f, { emissive: 0x59ffcc, ei: 0.22 }), bloom = solidMat(0xffd973, { emissive: 0xffcc66, ei: 0.5 });
    const b = new Builder(), H = 72;
    for (let s = 0; s < 7; s++) {
      const a0 = (TAU * s) / 7; let prev = v3(Math.cos(a0) * 9, -2, Math.sin(a0) * 9);
      for (let k = 1; k <= 8; k++) { const t = k / 8, a = a0 + t * 2.2, r = lerp(9, 3.2, t ** 0.7), p = v3(Math.cos(a) * r, t * H, Math.sin(a) * r); b.seg(prev, p, lerp(4.2, 1.8, (k - 1) / 8), lerp(4.2, 1.8, t), bark); prev = p; }
    }
    b.seg(v3(0, -2, 0), v3(0, H + 6, 0), 7, 3, bark, 9);
    for (let i = 0; i < 11; i++) { const a = (TAU * i) / 11 + Math.random() * 0.2, dd = v3(Math.cos(a), 0, Math.sin(a)), far = rr(22, 34); b.curve(dd.clone().multiplyScalar(6).setY(10), dd.clone().multiplyScalar(far * 0.55).setY(9), dd.clone().multiplyScalar(far).setY(-3), 3.2, 0.6, bark); }
    const tips: THREE.Vector3[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (TAU * i) / 9 + rnd(0.4), dd = v3(Math.cos(a), 0, Math.sin(a)), y0 = rr(48, 66), len = rr(30, 42), tip = dd.clone().multiplyScalar(len).setY(y0 + rr(14, 26));
      b.curve(dd.clone().multiplyScalar(2.5).setY(y0), dd.clone().multiplyScalar(len * 0.45).setY(y0 + 2), tip, 2.6, 0.7, bark, 4); tips.push(tip);
      const d2 = dd.clone().applyAxisAngle(v3(0, 1, 0), i % 2 ? -0.7 : 0.7), tip2 = dd.clone().multiplyScalar(len * 0.5).add(d2.multiplyScalar(16)).setY(y0 + 20);
      b.curve(dd.clone().multiplyScalar(len * 0.45).setY(y0 + 2), dd.clone().multiplyScalar(len * 0.5).setY(y0 + 10), tip2, 1.2, 0.4, bark, 3); tips.push(tip2);
    }
    tips.push(v3(0, H + 20, 0));
    tree.add(b.build());
    const crowns: THREE.Group[] = [];
    for (const tip of tips) {
      const cb = new Builder();
      for (let j = 0; j < 5; j++) { const r = rr(9, 15); cb.add(puffGeo, Math.random() < 0.12 ? bloom : leaf, [rnd(18), rr(-4, 6), rnd(18)], [0, Math.random() * TAU, 0], [r, r * 0.75, r]); }
      const cl = cb.build(); cl.position.copy(tip); tree.add(cl); crowns.push(cl);
    }
    return { tree, crowns, bark, mats: [bark, leaf, bloom] };
  };
  /** Casteo: la tierra se agrieta y detrás del enemigo crece el árbol del mundo. */
  const yggGrow = (at: THREE.Vector3, ct: number, dir0: THREE.Vector3): Tree => {
    const dir = dir0.clone().setY(0); if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1); dir.normalize();
    const g = new THREE.Group(); g.position.copy(at).setY(0).addScaledVector(dir, 30); root.add(g);
    const { tree, crowns, bark, mats } = worldTree();
    tree.scale.set(0.05, 0.01, 0.05); crowns.forEach(c => c.scale.setScalar(0.01)); g.add(tree);
    const T: Tree = { root: g, tree, crowns, bark, mats, leaves: false, c: g.position.clone() };
    for (let i = 0; i < 6; i++) { const p = g.position.clone().add(v3(rnd(40), 0, rnd(40))); after(Math.random() * ct * 0.3, () => impact(p, "physical", 2.5, false)); }
    after(ct * 0.25, () => shakeAt(g.position, 0.6, 120));
    run(ct * 0.55, k => { const e = E.outCubic(k); tree.scale.set(lerp(0.05, 1, e), lerp(0.01, 1, e), lerp(0.05, 1, e)); }, ct * 0.25, () => { T.leaves = true; });
    crowns.forEach((cl, i) => run(0.9, k => { cl.scale.setScalar(Math.max(0.01, E.outBack(k))); }, ct * 0.3 + i * 0.05 + ct * 0.25));
    run(200, (_k, dt) => { if (T.leaves) for (let i = 0; i < Math.round(dt * 30); i++) { const a = Math.random() * TAU, r = Math.random() * 45; parts.g(T.c.x + Math.cos(a) * r, 80 + rnd(30), T.c.z + Math.sin(a) * r, 0.8, -rr(0.5, 2), 0, 0x80ffcc, rr(0.8, 2), 7, { grav: 0.4, drag: 0.2 }); } }, 0, undefined, g);
    return T;
  };
  /** Las raíces brotan, envuelven a los enemigos y los arrastran a una cárcel de raíces bajo tierra. */
  const yggdrasil = (casterPos: THREE.Vector3, at0: THREE.Vector3, radius: number, T0: Tree | undefined) => {
    const at = at0.clone().setY(0), T = T0 ?? yggGrow(at, 0.8, at.clone().sub(casterPos)), DEPTH = 50;
    for (const f of d.foes(at.x, at.z, radius + 2)) {
      const grab = new THREE.Group(); grab.position.set(f.pos.x, 0, f.pos.z); root.add(grab);
      const b = new Builder();
      for (let j = 0; j < 5; j++) { const a = (TAU * j) / 5, dd = v3(Math.cos(a), 0, Math.sin(a)), side = dd.clone().cross(v3(0, 1, 0)); b.curve(dd.clone().multiplyScalar(3).setY(-1), dd.clone().multiplyScalar(2.6).setY(2.2).addScaledVector(side, 1.5), dd.clone().multiplyScalar(-0.4).setY(3.2).addScaledVector(side, 0.8), 0.45, 0.12, T.bark, 4); }
      const roots = b.build(); roots.children.forEach(m => { (m as THREE.Mesh).material = T.bark; m.userData.sharedMat = true; }); grab.add(roots); grab.scale.y = 0.01;
      impact(grab.position, "physical", 2, false);
      run(0.5, k => { grab.scale.y = Math.max(0.01, E.outBack(k)); });
      run(1.3, k => { grab.position.y = -DEPTH * E.inCubic(k); }, 1.5, () => { grab.removeFromParent(); grab.traverse(o => (o as THREE.Mesh).geometry?.dispose()); });
      run(1.3, k => d.sink(f.id, -DEPTH * E.inCubic(k)), 1.5);
      after(6.6, () => d.sink(f.id, 0)); // vuelve (si sigue viva) al acabar la escena
    }
    after(1.5, () => {
      shakeAt(at, 0.8, 120); impact(at, "physical", radius * 0.6, true);
      d.hole(at.x, at.z, 7, 3); // la sima por la que se los lleva (y por la que baja la cámara)
      run(3.5, (_k, dt) => { for (let i = 0; i < Math.round(dt * 70); i++) { const a = Math.random() * TAU, r = rr(3, 7); parts.s(at.x + Math.cos(a) * r, rr(-2, 0), at.z + Math.sin(a) * r, rnd(0.5), -rr(4, 12), rnd(0.5), 0x5a4330, rr(0.3, 0.9), 4, { grav: 6, drag: 0.2, alpha: 0.8 }); } });
    });
    rootPrison(at.clone().setY(-DEPTH), radius, T.bark, d.foes(at.x, at.z, radius + 2).map(f => v3(f.pos.x - at.x, 0, f.pos.z - at.z)));
    // el árbol se queda dos minutos y luego se marchita y se hunde
    after(120, () => {
      const c0 = T.mats.map(m => m.color.clone()), ei = T.mats.map(m => m.emissiveIntensity), wither = new THREE.Color(0x594d40);
      run(5, k => T.mats.forEach((m, i) => { m.color.copy(c0[i]!).lerp(wither, k); m.emissiveIntensity = ei[i]! * (1 - k); }));
      run(6, k => { T.tree.position.y = -120 * E.inQuad(k); }, 5, () => { tasks.cancel(T.root); dispose(T.root); });
    });
  };
  /** La cárcel bajo tierra: caverna con vetas de luz, raíces colgando, la jaula que se cierra y raíces que atan a cada preso. */
  const rootPrison = (center: THREE.Vector3, radius: number, bark: THREE.Material, captives: THREE.Vector3[]) => {
    const cave = new THREE.Group(); cave.position.copy(center); root.add(cave);
    const earth = solidMat(0x2e2016, { map: noise(4, 3), rough: 1 }); earth.side = THREE.BackSide;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(34, 28, 14), earth); shell.scale.y = 40 / 68; cave.add(shell);
    const floorM = solidMat(0x3a2a1c, { map: noise(6, 6), rough: 1 }), floor = new THREE.Mesh(new THREE.CircleGeometry(33, 40), floorM); floor.rotation.x = -Math.PI / 2; floor.position.y = -2.5; cave.add(floor);
    const glowM = glowMat(0x8cffb3, 0.25), lamp = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), glowM); lamp.position.y = 6; cave.add(lamp);
    // vetas de savia que laten en la roca (verde turquesa, el color de las copas)
    const veinM = glowMat(0x66ffc2, 0.8), vb = new Builder();
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * TAU, el = rr(-0.1, 0.9), p0 = v3(Math.cos(a) * Math.cos(el), Math.sin(el) * 0.6, Math.sin(a) * Math.cos(el)).multiplyScalar(32.5);
      let prev = p0;
      for (let k = 0; k < 6; k++) { const nx = prev.clone().add(v3(rnd(5), -rr(1, 3), rnd(5))).normalize().multiplyScalar(32.5); nx.y = Math.max(-2, nx.y * 0.6 / Math.max(0.6, Math.abs(nx.y) / 20 + 0.6)); vb.seg(prev, nx, 0.22, 0.12, veinM, 4); prev = nx; }
    }
    const veins = vb.build(); cave.add(veins);
    // setas que brillan y piedras en el suelo
    const capM = glowMat(0x7dffd0, 0.75), stemM = solidMat(0xd9e8d0, { emissive: 0x66ffc2, ei: 0.25 }), stoneM = solidMat(0x4a3a2c, { rough: 1 }), mb = new Builder();
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * TAU, r = rr(radius + 5, 30), x = Math.cos(a) * r, z = Math.sin(a) * r, h = rr(0.4, 1.6);
      if (i % 3) { mb.add(new THREE.CylinderGeometry(0.08 * h, 0.12 * h, h, 5), stemM, [x, -2.5 + h / 2, z]); mb.add(new THREE.SphereGeometry(0.45 * h, 8, 4, 0, TAU, 0, Math.PI / 2), capM, [x, -2.5 + h, z]); }
      else mb.add(new THREE.DodecahedronGeometry(rr(0.6, 1.8)), stoneM, [x, -2.3, z], [rnd(3), rnd(3), rnd(3)], [1, 0.6, 1]);
    }
    cave.add(mb.build());
    // haces de luz que entran por la sima de arriba y la tierra que cae por ellos
    const shaftM = glowMat(0xfff2c8, 0.22), shaft = new THREE.Mesh(new THREE.CylinderGeometry(6, 10, 22, 20, 1, true), shaftM); shaft.position.y = 12; cave.add(shaft);
    // raíces colgando del techo y la jaula
    const b = new Builder(), R = radius + 2;
    for (let i = 0; i < 34; i++) { const a = Math.random() * TAU, r = rr(6, 30), top = v3(Math.cos(a) * r, 19 - r * r * 0.012, Math.sin(a) * r); b.curve(top.clone().setY(top.y + 3), top.clone().add(v3(rnd(6), -4, rnd(6))), top.clone().add(v3(rnd(8), -rr(8, 16), rnd(8))), 1.1, 0.15, bark, 3); }
    for (let i = 0; i < 16; i++) { const a = (TAU * i) / 16, dd = v3(Math.cos(a), 0, Math.sin(a)); b.curve(dd.clone().multiplyScalar(2).setY(16), dd.clone().multiplyScalar(R * 1.35).setY(1), dd.clone().multiplyScalar(2).setY(-12), 1, 1, bark, 7); }
    for (const y of [-4, 7]) { let prev: THREE.Vector3 | null = null; for (let k = 0; k <= 24; k++) { const a = (TAU * k) / 24, p = v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(R * (y < 0 ? 0.92 : 0.85)).setY(y); if (prev) b.seg(prev, p, 0.55, 0.55, bark, 5); prev = p; } }
    b.seg(v3(0, 16, 0), v3(0, 21, 0), 2.6, 1.6, bark);
    const cage = b.build(); cage.children.forEach(m => { m.userData.sharedMat = true; }); cave.add(cage);
    cage.scale.set(1.5, 1.15, 1.5);
    run(1.6, k => { const s = lerp(1.5, 1, E.outBack(k)); cage.scale.set(s, lerp(1.15, 1, E.outBack(k)), s); }, 1.6); // la jaula se cierra al llegar los presos
    // raíces que se enroscan en espiral a cada preso
    const binds = new THREE.Group(); cave.add(binds);
    for (const cp of captives.slice(0, 8)) {
      const cb = new Builder();
      for (let j = 0; j < 3; j++) { let prev: THREE.Vector3 | null = null; for (let k = 0; k <= 18; k++) { const t = k / 18, a = t * TAU * 2.2 + (TAU * j) / 3, r = lerp(1.6, 0.75, Math.sin(t * Math.PI)), p = v3(cp.x + Math.cos(a) * r, lerp(-2.5, 2.6, t), cp.z + Math.sin(a) * r); if (prev) cb.seg(prev, p, 0.2, 0.18, bark, 5); prev = p; } }
      const coil = cb.build(); coil.children.forEach(m => { m.userData.sharedMat = true; }); coil.scale.y = 0.01; binds.add(coil);
      run(0.9, k => { coil.scale.y = Math.max(0.01, E.outCubic(k)); }, 2.4 + Math.random() * 0.3);
      after(2.4, () => { const w = cave.localToWorld(cp.clone().setY(-1)); for (let i = 0; i < 14; i++) parts.g(w.x, w.y, w.z, rnd(6), rr(1, 5), rnd(6), 0x8cffcf, rr(0.2, 0.5), 0.8, { grav: 6, drag: 1 }); });
    }
    run(6.4, (k, dt) => {
      const pulse = 0.55 + 0.45 * Math.sin(k * 6.4 * 2.4); veinM.opacity = 0.8 * pulse; capM.opacity = 0.5 + 0.3 * pulse; glowM.opacity = 0.2 + 0.1 * pulse;
      shaftM.opacity = 0.22 * (1 - smooth(0.7, 1, k));
      for (let i = 0; i < Math.round(dt * 30); i++) { const a = Math.random() * TAU, r = Math.random() * 28; parts.g(center.x + Math.cos(a) * r, center.y + rr(-2, 14), center.z + Math.sin(a) * r, rnd(0.6), rr(0.2, 0.8), rnd(0.6), Math.random() < 0.7 ? 0x8cffcf : 0xfff2a0, rr(0.15, 0.4), 3, { drag: 0.3, grav: -0.1 }); } // esporas
      for (let i = 0; i < Math.round(dt * 25); i++) { const a = Math.random() * TAU, r = Math.random() * 6; parts.s(center.x + Math.cos(a) * r, center.y + 22, center.z + Math.sin(a) * r, 0, -rr(2, 6), 0, 0x6a5038, rr(0.2, 0.6), 4, { grav: 5, drag: 0.2, alpha: 0.7 }); } // tierra de la sima
    });
    after(6.4, () => { for (const o of [cage, ...binds.children]) { cave.remove(o); o.traverse(n => (n as THREE.Mesh).geometry?.dispose()); } dispose(cave); });
  };
  let prisonSub: { until: number } | null = null;

  // ================= La Creación =================
  /** El Creador, un mago gigante y luminoso, baja del cielo abierto y tiende el índice hacia el del mago que levita. */
  // ================= La Creación (Génesis) =================
  // El Creador es un ser de luz (translúcido, con el borde encendido), con tres pares de alas y un mandala de geometría
  // sagrada por halo; al tocarse los dedos, la vida brota del suelo: un prado de flores de luz, mariposas y columnas
  // de luz sobre cada aliado sanado.
  let mandalaT: THREE.Texture | null = null;
  const mandalaTex = () => {
    if (mandalaT) return mandalaT;
    const S = 512, m = S / 2, c = document.createElement("canvas"); c.width = c.height = S;
    const g = c.getContext("2d")!;
    g.strokeStyle = "#ffffff"; g.shadowColor = "#ffe9a8"; g.shadowBlur = 10; g.lineWidth = 3;
    const circ = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); };
    for (const r of [250, 238, 170, 92]) circ(m, m, r);
    const fr = 46; // flor de la vida: 19 círculos
    circ(m, m, fr);
    for (let ring = 1; ring <= 2; ring++) for (let k = 0; k < 6 * ring; k++) {
      const a = (k / (6 * ring)) * TAU, rr2 = ring === 1 ? fr : fr * Math.sqrt(3) * (k % 2 ? 1 : 2 / Math.sqrt(3));
      circ(m + Math.cos(a) * rr2, m + Math.sin(a) * rr2, fr);
    }
    g.lineWidth = 2; // dos triángulos (estrella) y radios
    for (const off of [0, Math.PI]) { g.beginPath(); for (let k = 0; k <= 3; k++) { const a = off - Math.PI / 2 + (k / 3) * TAU; const x = m + Math.cos(a) * 170, y = m + Math.sin(a) * 170; if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
    for (let k = 0; k < 36; k++) { const a = (k / 36) * TAU; g.beginPath(); g.moveTo(m + Math.cos(a) * 176, m + Math.sin(a) * 176); g.lineTo(m + Math.cos(a) * (k % 3 ? 226 : 238), m + Math.sin(a) * (k % 3 ? 226 : 238)); g.stroke(); }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; g.beginPath(); g.arc(m + Math.cos(a) * 204, m + Math.sin(a) * 204, 9, 0, TAU); g.stroke(); }
    mandalaT = new THREE.CanvasTexture(c); mandalaT.colorSpace = THREE.SRGBColorSpace;
    return mandalaT;
  };
  const mandala = (size: number, color: number, opacity: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), glowMat(color, opacity, true, mandalaTex()));
    return m;
  };
  /** Ala de luz: plumas en abanico con borde festoneado (sombreador aditivo); x de 0 (hombro) a 1 (punta). */
  const wingMat = () => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uA: { value: 0 }, uT: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec2 vUv; uniform float uA; uniform float uT;
      void main() {
        vec2 p = vec2(vUv.x, vUv.y - 0.32); float r = length(p), a = atan(p.y, p.x);
        float fe = 0.5 + 0.5 * cos(a * 30.0), len = mix(0.55, 1.0, smoothstep(-0.9, 0.9, a)) * (0.9 + 0.1 * fe);
        float body = (1.0 - smoothstep(len - 0.12, len, r)) * smoothstep(-1.3, -0.5, a) * (1.0 - smoothstep(1.35, 1.6, a)) * smoothstep(0.0, 0.05, vUv.x);
        float vein = pow(fe, 6.0) * smoothstep(0.1, 0.8, r);
        float shimmer = 0.75 + 0.25 * sin(r * 22.0 - uT * 3.0);
        vec3 col = mix(vec3(1.0, 0.97, 0.88), vec3(1.0, 0.78, 0.35), smoothstep(0.2, 1.0, r));
        gl_FragColor = vec4(col * body * (0.35 + 0.65 * vein) * shimmer * uA, 1.0);
      }`,
  });
  /** Vuelve al gigante un ser de luz: translúcido, dorado y con el contorno encendido (fresnel). */
  const etherealize = (god: Character) => {
    for (const m of god.materials) {
      m.emissive.setHex(0xffd27a); m.emissiveIntensity = 0.85; m.emissiveMap = m.map; // (Character.update lo reinicia cada fotograma)
      if (m.userData.ether) continue;
      m.userData.ether = true;
      m.color.setHex(0xffe6b0); m.transparent = true; m.opacity = 0.62; m.depthWrite = false;
      m.onBeforeCompile = sh => {
        sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          float etF = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.0);
          totalEmissiveRadiance += vec3(1.0, 0.85, 0.5) * etF * 4.0; diffuseColor.a = mix(diffuseColor.a, 1.0, etF);`);
      };
      m.customProgramCacheKey = () => "epic-ether";
      m.needsUpdate = true;
    }
  };
  /** Prado de la Génesis: flores de luz que brotan en una ola desde `at`, duran `hold` s y se marchitan. */
  const meadow = (at: THREE.Vector3, R: number, hold: number) => {
    const N = 1200, stemG = new THREE.CylinderGeometry(0.03, 0.045, 1, 4).translate(0, 0.5, 0), bloomG = new THREE.IcosahedronGeometry(0.3, 0).scale(1, 0.42, 1);
    const stems = new THREE.InstancedMesh(stemG, new THREE.MeshStandardMaterial({ color: 0x5fae4a, roughness: 0.8, emissive: 0x1c3a12 }), N);
    const blooms = new THREE.InstancedMesh(bloomG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, emissive: 0xffe6b0, emissiveIntensity: 0.55 }), N);
    const PAL = [0xffffff, 0xfff0b0, 0xffd1e6, 0xcfe8ff, 0xffe08c], col = new THREE.Color();
    const fl: { x: number; z: number; h: number; s: number; t0: number; ry: number }[] = [];
    for (let i = 0; i < N; i++) {
      const a = Math.random() * TAU, r = R * Math.sqrt(Math.random()), x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      fl.push({ x, z, h: rr(0.4, 0.95), s: rr(0.8, 1.6), t0: 0.3 + r / 18 + Math.random() * 0.25, ry: Math.random() * TAU });
      blooms.setColorAt(i, col.setHex(PAL[i % PAL.length]!));
    }
    stems.frustumCulled = blooms.frustumCulled = false; root.add(stems, blooms);
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = v3(0, 1, 0);
    const total = (fl.at(-1)?.t0 ?? 0) + R / 18 + 1.5 + hold + 4;
    let t = 0;
    run(total, (_k, dt) => {
      t += dt;
      const wilt = 1 - smooth(total - 4, total, t);
      for (let i = 0; i < N; i++) {
        const f = fl[i]!, g = clamp01((t - f.t0) / 0.7), e = Math.max(0.001, E.outBack(g) * wilt), sway = Math.sin(t * 1.7 + i) * 0.08 * e;
        q.setFromAxisAngle(up, f.ry);
        mm.compose(pv.set(f.x, 0, f.z), q, sv.set(f.s, f.h * f.s * e, f.s)); stems.setMatrixAt(i, mm);
        mm.compose(pv.set(f.x + sway, f.h * f.s * e, f.z), q, sv.setScalar(f.s * e)); blooms.setMatrixAt(i, mm);
        if (g > 0 && g < 0.12 && Math.random() < 0.3) parts.g(f.x, 0.3, f.z, 0, rr(1, 2.5), 0, 0xfff2c0, 0.18, 0.9, { drag: 1.5 }); // cada flor al brotar suelta un destello
      }
      stems.instanceMatrix.needsUpdate = blooms.instanceMatrix.needsUpdate = true;
    }, 0, () => { dispose(stems); dispose(blooms); });
  };

  const creatorHand = (ch: Chan, me: EpicActor) => {
    const G = 2.6, dir = ch.dir, from = dir.clone().multiplyScalar(0.75).add(v3(0, 0.66, 0)).normalize();
    const god = new Character(playerLook(["mage", 0, 0]), { scale: G }); root.add(god.group);
    god.group.rotation.y = Math.atan2(-dir.x, -dir.z);
    const halo = mandala(2.6 * G, 0xffe39a, 0); root.add(halo); // mandala de geometría sagrada detrás de la cabeza
    const wingM = wingMat(), wings = new THREE.Group(); root.add(wings);
    for (const [side, tilt, len] of [[1, 0.75, 1], [1, 0.1, 1.15], [1, -0.55, 0.85], [-1, 0.75, 1], [-1, 0.1, 1.15], [-1, -0.55, 0.85]] as const) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0.5, 0.18, 0), wingM); w.scale.set(side * 3.4 * G * len, 2.6 * G * len, 1); w.rotation.z = side * tilt; w.userData.tilt = tilt; w.userData.side = side;
      wings.add(w);
    }
    const ground = mandala(18, GOLD, 0); ground.rotation.x = -Math.PI / 2; ground.position.copy(me.pos).setY(0.08); root.add(ground);
    run(ch.dur, k => { (ground.material as THREE.MeshBasicMaterial).opacity = 0.75 * smooth(0, 0.3, k); ground.scale.setScalar(lerp(0.3, 1, E.outCubic(k))); });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), glowMat(0xfffae6, 0)); root.add(spark);
    const rift = skyRift(me.pos.clone().addScaledVector(dir, 6), ch.dur);
    const C: Creator = { god, halo, spark, rift, from, gap: me.pos.clone().setY(2.2), u: 0, leaving: false, wings, wingM, ground, t: 0 };
    run(ch.dur * 0.4, k => { (halo.material as THREE.MeshBasicMaterial).opacity = 0.9 * k; wingM.uniforms.uA!.value = 0.9 * k; });
    run(0.6, k => { (spark.material as THREE.MeshBasicMaterial).opacity = 0.9 * k; }, ch.dur * 0.75);
    ch.creator = C;
  };
  const tip = v3(), gtip = v3();
  /** Coloca al Creador para que su dedo quede a un suspiro del del mago (u: avance del conjuro 0..1, y luego 1). */
  const placeCreator = (C: Creator, ch: Chan | undefined, me: EpicActor | undefined, dt: number) => {
    const god = C.god, G = 2.6;
    god.chant.point = smooth(0.3, 0.65, C.u);
    god.update(dt, 0); etherealize(god);
    C.t += dt; C.wingM.uniforms.uT!.value = C.t;
    C.halo.rotateZ(dt * 0.25); if (C.ground) C.ground.rotation.z += dt * 0.15;
    // las alas siguen la espalda del Creador y baten despacio
    C.wings.position.copy(god.group.position).add(v3(0, 1.45 * G * god.group.scale.x, 0)); C.wings.rotation.y = god.group.rotation.y; C.wings.scale.setScalar(god.group.scale.x);
    for (const w of C.wings.children) w.rotation.set(0, w.userData.side * (0.35 + 0.18 * Math.sin(C.t * 1.3)), w.userData.side * (w.userData.tilt + 0.06 * Math.sin(C.t * 1.3 + 0.5)));
    if (C.leaving || !me) return;
    const dir = ch?.dir ?? v3(0, 0, 1);
    if (!me.char?.fingerTip("l", tip)) tip.copy(me.pos).add(v3(0, 1.1 + (me.char?.chant.lev ?? 0), 0)).addScaledVector(dir, 0.6);
    const e = 1 - (1 - clamp01(C.u / 0.75)) ** 3, gap = lerp(0.55, 0, smooth(0.82, 1, C.u));
    if (!god.fingerTip("r", gtip)) gtip.copy(god.group.position).add(v3(0, 1.0 * G, 0)).addScaledVector(dir, -0.6 * G);
    const off = gtip.sub(god.group.position);
    god.group.position.copy(tip).addScaledVector(dir, gap).sub(off).addScaledVector(C.from, (1 - e) * 70);
    C.gap.copy(tip).addScaledVector(dir, gap * 0.5);
    C.spark.position.copy(C.gap);
    god.group.updateMatrixWorld(true);
    C.halo.position.copy(god.group.position).add(v3(0, 1.8 * G, 0)).addScaledVector(dir, 0.45 * G);
    C.halo.rotation.set(0, god.group.rotation.y, C.halo.rotation.z);
  };
  /** El Creador vuelve al cielo y se deshace en luz. */
  const creatorLeave = (C: Creator, dur: number) => {
    C.leaving = true;
    const p0 = C.god.group.position.clone(), h0 = C.halo.position.clone();
    run(dur, k => {
      const e = E.inOutSine(k); C.god.group.position.copy(p0).addScaledVector(C.from, 40 * e); C.halo.position.copy(h0).addScaledVector(C.from, 40 * e);
      C.god.group.scale.setScalar(Math.max(0.01, 1 - E.inQuad(k))); (C.halo.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k); (C.spark.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - clamp01(k * 2));
      C.wingM.uniforms.uA!.value = 0.9 * (1 - k); C.wings.position.copy(C.god.group.position).add(v3(0, 1.45 * 2.6 * C.god.group.scale.x, 0)); C.wings.scale.setScalar(C.god.group.scale.x);
    }, 0, () => { creators.delete(C); C.god.group.removeFromParent(); dispose(C.halo); dispose(C.spark); dispose(C.wings); dispose(C.ground); });
    riftClose(C.rift, dur * 1.4);
    modTo("holy", 0, 1.2);
  };
  const creators = new Set<Creator>();
  /** La Creación al soltarla: destello entre los dedos, ola de luz por todo el radio, lluvia dorada y mediodía. */
  const creation = (pos: THREE.Vector3, radius: number, C: Creator | undefined, mine: boolean) => {
    const at = pos.clone().setY(0);
    if (C) { lightExplosion(C.gap, 9); after(CREATION_HOLD * 0.55, () => creatorLeave(C, 2.6)); }
    else { d.flash(0.8); ringFx(at, 6, GOLD, 0.6); }
    // Génesis: el mandala del suelo se abre por todo el campo y la vida brota en una ola
    const gm = C?.ground ?? (() => { const m = mandala(18, GOLD, 0.75); m.rotation.x = -Math.PI / 2; m.position.copy(at).setY(0.08); root.add(m); return m; })();
    const R = Math.min(radius, 42), g0 = gm.scale.x;
    run(7, (k, dt) => { gm.scale.setScalar(lerp(g0, (R * 2.1) / 18, E.outCubic(clamp01(k / 0.35)))); (gm.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - smooth(0.4, 1, k)); gm.rotation.z += dt * 0.3; }, 0, () => dispose(gm));
    if (C) C.ground = null; // ahora lo lleva esta tarea
    meadow(at, R, 40);
    // mariposas de luz que revolotean sobre el prado
    run(9, (_k, dt) => { for (let i = 0; i < Math.round(dt * 22 + Math.random() * 0.6); i++) { const a = Math.random() * TAU, r = R * Math.sqrt(Math.random()); parts.g(at.x + Math.cos(a) * r, rr(0.4, 2), at.z + Math.sin(a) * r, rnd(1.6), rr(0.4, 1.4), rnd(1.6), Math.random() < 0.5 ? 0xfff2c0 : 0xffd1e6, rr(0.14, 0.24), rr(2.5, 4), { drag: 0.3, grav: -0.15 }); } }, 0.8);
    // una columna de luz sobre cada aliado sanado
    for (const f of d.friends(at.x, at.z, radius).slice(0, 24)) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.3, 60, 16, 1, true).translate(0, 30, 0), glowMat(0xfff2c0, 0)); col.position.copy(f.pos).setY(0); root.add(col);
      const dly = Math.min(3, Math.hypot(f.pos.x - at.x, f.pos.z - at.z) / 18) + 0.3;
      run(2.2, k => { (col.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.sin(Math.PI * k); col.scale.set(lerp(1.4, 0.5, k), 1, lerp(1.4, 0.5, k)); }, dly, () => dispose(col));
      after(dly, () => { ringFx(f.pos.clone().setY(0.1), 2.6, 0xfff2c0, 0.8); for (let i = 0; i < 26; i++) parts.g(f.pos.x + rnd(0.8), rr(0.2, 2), f.pos.z + rnd(0.8), rnd(0.5), rr(2, 5), rnd(0.5), i % 2 ? GOLD : 0xffffff, rr(0.12, 0.25), 1.4, { drag: 0.8 }); });
    }
    ringFx(at, radius, GOLD, 2.4); ringFx(at, radius * 0.6, 0xfff6da, 1.8);
    run(4, (_k, dt) => { const cp = camera.position; for (let i = 0; i < Math.round(dt * 70); i++) parts.g(cp.x + rnd(70), cp.y + 18 + rnd(4), cp.z + rnd(70), rnd(1), -rr(3, 6), rnd(1), Math.random() < 0.5 ? GOLD : 0xfff6da, rr(0.15, 0.4), 3.5, { drag: 0 }); });
    modTo("holy", 0.8, 0.8); modTo("holy", 0, 7, 0.8);
    const sec = EPICS.creation.daySec ?? 240;
    run(3, k => { d.sky.force = Math.max(d.sky.force, E.inOutSine(k)); });
    run(10, k => { d.sky.force = 1 - E.inOutSine(k); }, 3 + sec);
    if (mine) shakeAt(at, 0.4, 50);
  };

  // ================= El Juicio de las Estrellas =================
  // Un portal estelar se abre sobre el mago; al soltarlo caen siete estrellas fugaces que dejan una constelación de luz
  // en el suelo (estrellas grabadas unidas por líneas) y lazos de luz que atan a cada enemigo a la estrella más cercana.
  const STAR_C = 0xbfd4ff, STAR_Y = 58;
  let starT: THREE.Texture | null = null;
  const starTex = () => {
    if (starT) return starT;
    const S = 256, m = S / 2, c = document.createElement("canvas"); c.width = c.height = S;
    const g = c.getContext("2d")!, gr = g.createRadialGradient(m, m, 0, m, m, m);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.18, "rgba(220,232,255,.9)"); gr.addColorStop(0.5, "rgba(150,180,255,.25)"); gr.addColorStop(1, "rgba(120,150,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.fillStyle = "rgba(255,255,255,.95)"; g.beginPath(); // estrella de cinco puntas
    for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * TAU, r = k % 2 ? 24 : 92; const x = m + Math.cos(a) * r, y = m + Math.sin(a) * r; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
    g.fill();
    g.strokeStyle = "rgba(220,232,255,.8)"; g.lineWidth = 3; g.beginPath(); g.arc(m, m, 110, 0, TAU); g.stroke();
    starT = new THREE.CanvasTexture(c); starT.colorSpace = THREE.SRGBColorSpace;
    return starT;
  };
  /** Los siete puntos de la constelación: el centro y seis alrededor, girados según hacia dónde mira el mago. */
  const starPoints = (c: THREE.Vector3, R: number, ry: number) => {
    const out = [c.clone()];
    for (let i = 0; i < 6; i++) { const a = ry + (i / 6) * TAU + (i % 2 ? 0.18 : -0.1), r = R * (i % 2 ? 0.72 : 0.5); out.push(v3(c.x + Math.sin(a) * r, 0, c.z + Math.cos(a) * r)); }
    return out;
  };
  /** Disco de nebulosa que gira (el portal estelar). */
  const nebulaMat = () => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uT: { value: 0 }, uA: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec2 vUv; uniform float uT; uniform float uA;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec2 p = vUv - 0.5; float r = length(p) * 2.0, a = atan(p.y, p.x);
        float sw = sin(a * 3.0 + r * 9.0 - uT * 1.4) * 0.5 + 0.5, sw2 = sin(a * 5.0 - r * 14.0 + uT * 0.9) * 0.5 + 0.5;
        vec3 col = mix(vec3(0.25, 0.15, 0.6), vec3(0.45, 0.65, 1.0), sw) + vec3(0.9, 0.95, 1.0) * pow(sw2, 6.0) * 0.6;
        vec2 cell = floor(vUv * 90.0); float st = step(0.985, h(cell)) * (0.5 + 0.5 * sin(uT * 4.0 + h(cell + 3.0) * 40.0));
        float core = exp(-r * r * 9.0) * 1.6;
        float m = (1.0 - smoothstep(0.75, 1.0, r));
        gl_FragColor = vec4((col * (0.55 + 0.45 * sw) * m + vec3(st) * m + vec3(0.85, 0.9, 1.0) * core) * uA, 1.0);
      }`,
  });
  const channelStars = (ch: Chan) => {
    const g = new THREE.Group(); g.position.copy(ch.c); root.add(g);
    const R = Math.min(ch.radius, 30), nm = nebulaMat();
    const portal = new THREE.Mesh(new THREE.CircleGeometry(R * 0.9, 64), nm); portal.rotation.x = Math.PI / 2; portal.position.y = STAR_Y; g.add(portal);
    const ring = mandala(R * 2.1, STAR_C, 0); ring.rotation.x = Math.PI / 2; ring.position.y = STAR_Y - 0.5; g.add(ring);
    const pts = starPoints(ch.c, ch.radius, ch.ry), marks: THREE.Mesh[] = [];
    for (const [i, p] of pts.entries()) { // dónde caerán: un anillo que se cierra
      const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), glowMat(STAR_C, 0)); m.rotation.x = -Math.PI / 2; m.position.set(p.x - ch.c.x, 0.12, p.z - ch.c.z); g.add(m); marks.push(m);
      run(ch.dur, k => { const e = smooth(0.15 + i * 0.05, 0.6 + i * 0.04, k); m.scale.setScalar(lerp(6, i ? 2.2 : 3.4, e)); (m.material as THREE.MeshBasicMaterial).opacity = 0.8 * e; }, 0, undefined, ch.owner);
    }
    run(ch.dur, (k, dt) => {
      nm.uniforms.uT!.value += dt * (1 + k * 2); nm.uniforms.uA!.value = smooth(0, 0.5, k);
      portal.scale.setScalar(lerp(0.1, 1, E.outCubic(clamp01(k / 0.6)))); portal.rotation.z += dt * (0.3 + k);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.8 * smooth(0.1, 0.6, k); ring.rotation.z -= dt * 0.4;
      for (let i = 0; i < Math.round(dt * 30 * k); i++) { const a = Math.random() * TAU, r = R * Math.sqrt(Math.random()) * 0.9; parts.g(ch.c.x + Math.cos(a) * r, STAR_Y - 1, ch.c.z + Math.sin(a) * r, 0, -rr(4, 10), 0, Math.random() < 0.6 ? 0xffffff : STAR_C, rr(0.12, 0.25), 1.2, { drag: 0.2 }); } // polvo de estrellas que cae
    }, 0, undefined, ch.owner);
    ch.stars = { g, portal, nm, ring, pts, marks };
  };
  const starfall = (c: THREE.Vector3, radius: number, ry: number, S: Chan["stars"], stun: number) => {
    const g = new THREE.Group(); root.add(g);
    const pts = S?.pts ?? starPoints(c, radius, ry), hold = EPICS.starfall.field?.sec ?? 15;
    const top = S ? S.g.position.clone().setY(STAR_Y) : c.clone().setY(STAR_Y);
    const lineM = glowMat(STAR_C, 0), starM = glowMat(0xffffff, 0, true, starTex()), tetherM = glowMat(0xe6eeff, 0);
    const order = [1, 2, 3, 4, 5, 6, 0]; // el centro, la última y la más grande
    let landed = 0;
    order.forEach((i, n) => {
      const p = pts[i]!, from = top.clone().add(v3(rnd(radius * 0.5), rnd(4), rnd(radius * 0.5))), big = i === 0, dly = n * 0.17 + (big ? 0.25 : 0);
      const head = new THREE.Mesh(new THREE.SphereGeometry(big ? 1.3 : 0.8, 14, 10), glowMat(0xffffff, 0.95)); head.visible = false; g.add(head);
      const trail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, big ? 1.1 : 0.7, 1, 10, 1, true).translate(0, -0.5, 0), glowMat(STAR_C, 0.7)); trail.visible = false; g.add(trail);
      const dir = p.clone().setY(0.3).sub(from).normalize(), q = new THREE.Quaternion().setFromUnitVectors(v3(0, -1, 0), dir.clone().negate());
      run(0.42, (k, dt) => {
        head.visible = trail.visible = true;
        const e = E.inQuad(k); head.position.lerpVectors(from, p.clone().setY(0.3), e);
        trail.position.copy(head.position); trail.quaternion.copy(q); trail.scale.set(1, lerp(4, big ? 26 : 16, clamp01(k * 2)), 1);
        for (let j = 0; j < Math.round(dt * 80); j++) parts.g(head.position.x + rnd(0.4), head.position.y + rnd(0.4), head.position.z + rnd(0.4), rnd(1), rnd(1), rnd(1), Math.random() < 0.5 ? 0xffffff : STAR_C, rr(0.12, 0.3), 0.6, { drag: 1 });
      }, dly, () => {
        dispose(head); dispose(trail);
        d.flash(big ? 0.5 : 0.15); shakeAt(p, big ? 0.9 : 0.4, radius * 3); ringFx(p.clone().setY(0.15), big ? 10 : 5, STAR_C, 0.6);
        impact(p, "light", big ? 5 : 2.5, big); sparks(p.clone().setY(0.6), "light", big ? 90 : 36, big ? 12 : 8, 0.9);
        if (big) { lightExplosion(p.clone().setY(0.5), 6, 0xcfe0ff); d.hole(p.x, p.z, 2.4, 1.1); }
        // la estrella queda grabada en el suelo
        const st = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), starM); st.rotation.x = -Math.PI / 2; st.position.copy(p).setY(0.14); st.scale.setScalar(big ? 7 : 4.5); g.add(st);
        st.userData.spin = (Math.random() - 0.5) * 0.6;
        landed++;
        if (S?.marks[i]) S.marks[i]!.visible = false;
      });
    });
    // líneas de la constelación: el anillo exterior y los radios al centro, que se trazan cuando cae el centro
    const links: [number, number][] = [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1], [0, 1], [0, 3], [0, 5], [0, 2], [0, 4], [0, 6]];
    const lines = links.map(([a, b], n) => {
      const pa = pts[a]!, pb = pts[b]!, len = pa.distanceTo(pb);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.45).translate(0.5, 0, 0), lineM); m.rotation.set(-Math.PI / 2, 0, -Math.atan2(pb.z - pa.z, pb.x - pa.x)); m.position.copy(pa).setY(0.16); m.scale.x = 0.001; g.add(m);
      run(0.5, k => { m.scale.x = Math.max(0.001, len * E.outCubic(k)); }, 1.6 + n * 0.05);
      return { m, pa, pb, len };
    });
    // lazos de luz: cada enemigo dentro queda atado a la estrella más cercana mientras dura el aturdimiento
    const tethers = new Map<number, THREE.Mesh>();
    const tp = v3(), up = v3(0, 1, 0);
    let t = 0;
    run(hold + 2.5, (_k, dt) => {
      t += dt;
      const fade = 1 - smooth(hold, hold + 2.5, t);
      lineM.opacity = 0.85 * smooth(1.6, 2.2, t) * fade * (0.8 + 0.2 * Math.sin(t * 3));
      starM.opacity = 0.95 * fade * (0.85 + 0.15 * Math.sin(t * 2.3));
      for (const o of g.children) if (o.userData.spin) o.rotation.z += dt * (o.userData.spin as number);
      // chispas que suben de las líneas
      for (let i = 0; i < Math.round(dt * 26 * fade); i++) { const L = lines[Math.floor(Math.random() * lines.length)]!; tp.lerpVectors(L.pa, L.pb, Math.random()); parts.g(tp.x, 0.2, tp.z, rnd(0.2), rr(0.8, 2.2), rnd(0.2), Math.random() < 0.5 ? 0xffffff : STAR_C, rr(0.08, 0.16), 1.2, { drag: 1 }); }
      const live = t > 1.7 && t < 1.7 + stun ? d.foes(c.x, c.z, radius) : [];
      const seen = new Set<number>();
      for (const f of live) {
        seen.add(f.id);
        let tm = tethers.get(f.id);
        if (!tm) { tm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1, 6, 1, true).translate(0, 0.5, 0), tetherM); g.add(tm); tethers.set(f.id, tm); }
        let best = pts[0]!; for (const p of pts) if (p.distanceToSquared(f.pos) < best.distanceToSquared(f.pos)) best = p;
        const a = best.clone().setY(0.3), b = f.pos.clone().setY(1.1), dv = b.clone().sub(a);
        tm.position.copy(a); tm.quaternion.setFromUnitVectors(up, dv.clone().normalize()); tm.scale.set(1, dv.length(), 1);
        if (Math.random() < dt * 8) parts.g(b.x, b.y, b.z, rnd(1), rnd(1), rnd(1), 0xffffff, 0.2, 0.4, { drag: 2 });
      }
      for (const [id, tm] of tethers) if (!seen.has(id)) { dispose(tm); tethers.delete(id); }
      tetherM.opacity = 0.85 * (0.7 + 0.3 * Math.sin(t * 14));
      void landed;
    }, 0, () => dispose(g));
    // el portal se cierra
    if (S) {
      const a0 = S.nm.uniforms.uA!.value as number;
      run(2.2, (k, dt) => { S.nm.uniforms.uA!.value = a0 * (1 - k); S.nm.uniforms.uT!.value += dt * 3; (S.ring.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k); S.portal.scale.setScalar(Math.max(0.01, 1 - E.inQuad(k) * 0.6)); }, 1.4, () => dispose(S.g));
    }
  };

  // ================= Conjuro (para todos) =================
  const sub = document.createElement("div"), barT = document.createElement("div"), barB = document.createElement("div");
  for (const b of [barT, barB]) { b.style.cssText = "position:fixed;left:0;right:0;height:0;background:#000;pointer-events:none;z-index:5"; document.body.append(b); }
  barT.style.top = "0"; barB.style.bottom = "0";
  sub.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:14vh;max-width:80vw;text-align:center;pointer-events:none;z-index:6;color:#f6ecd2;font:600 26px 'Alegreya Sans',system-ui,sans-serif;text-shadow:0 2px 6px #000,0 0 18px rgba(0,0,0,.7);white-space:pre-line;opacity:0;transition:opacity .25s";
  document.body.append(sub);

  /** Empieza el conjuro de `id` (evento «chant»): sello, postura, recitado y lo que anuncia cada definitiva. */
  function startChant(id: number, sk: SkillDef, dur: number, x: number, z: number, ry: number, at?: [number, number]) {
    const key = epicKey(sk); if (!key) return;
    breakChant(id, true);
    const mine = id === d.myId(), c = v3(x, 0, z), radius = epicRadius(sk), owner = {};
    const el = ELEMENTS[sk.element ?? "physical"], fwd = v3(Math.sin(ry), 0, Math.cos(ry));
    const circle = new THREE.Group(); circle.position.copy(c); root.add(circle);
    const sig = sigil(Math.min(radius, 30), el.glow); sig.scale.set(0.05, 1, 0.05); circle.add(sig);
    run(dur, k => { const s = lerp(0.05, 1, E.outCubic(clamp01(k / 0.8))); sig.scale.set(s, 1, s); sig.rotation.y = -TAU * 0.6 * k; }, 0, undefined, owner);
    const atV = at ? v3(at[0], 0, at[1]) : c.clone().addScaledVector(fwd, 9);
    const ch: Chan = { id, key, sk, dur, t: 0, mine, c, ry, at: atV, dir: fwd, radius, owner, circle, sig, said: -1, nextAnim: 1.2, motes: 0 };
    chans.set(id, ch);
    const me = d.actor(id);
    switch (key) {
      case "purgatory": ch.king = hellKing(c, dur); modTo("fire", 1, dur); break;
      case "ecatombe": ch.storm = stormClouds(c, radius, dur); break;
      case "blizzard": channelIce(ch); break;
      case "deluge": channelWater(ch); break;
      case "divine_sword": ch.rift = skyRift(atV, dur); break;
      case "yggdrasil": ch.tree = yggGrow(atV, dur, atV.clone().sub(c)); me?.char?.cast("Cheer"); break;
      case "creation": if (me) creatorHand(ch, me); break;
      case "starfall": channelStars(ch); break;
    }
    if (!ch.creator && key !== "divine_sword" && key !== "yggdrasil") me?.char?.cast("Spellcast_Long");
    if (mine) startCine(ch);
  }
  /** Fin del conjuro: `ok` se lanzó (llega su «cast»); si no, se rompe y todo se retira. */
  function endChant(ch: Chan, ok: boolean) {
    chans.delete(ch.id);
    tasks.cancel(ch.owner);
    const circle = ch.circle;
    const s0 = circle.scale.clone();
    run(ok ? 0.6 : 0.3, k => { circle.scale.set(ok ? s0.x : Math.max(0.01, 1 - k), Math.max(0.01, 1 - k), ok ? s0.z : Math.max(0.01, 1 - k)); }, 0, () => dispose(circle));
    const me = d.actor(ch.id), pose = me?.char?.chant;
    if (pose) { // se levanta, baja al suelo y recoge los brazos
      const p0 = { ...pose }, hold = ch.creator && ok ? CREATION_HOLD * 0.5 : ok ? 1.2 : 0, levHold = ch.creator && ok ? CREATION_HOLD * 0.5 : 0;
      run(0.8, k => { pose.k = p0.k * (1 - clamp01(k / 0.6)); pose.point = p0.point * (1 - clamp01(k / 0.6)); pose.reach = p0.reach * (1 - k); }, hold);
      run(ch.creator && ok ? 1.8 : 0.5, k => { pose.lev = p0.lev * (1 - E.inOutSine(k)); }, levHold);
    }
    if (ch.king) kingRelease(ch.king, me?.pos ?? null, ok);
    if (!ok) {
      if (ch.mine) { d.log("El conjuro se rompe.", "#f2a08f"); stopCine(); }
      d.bubble(ch.id, "…");
      if (ch.key === "purgatory") modTo("fire", 0, 1.5);
      if (ch.storm) stormFade(ch.storm, 0);
      if (ch.rift) { riftClose(ch.rift, 0.8); modTo("holy", 0, 1); }
      if (ch.creator) creatorLeave(ch.creator, 1.2);
      if (ch.tree) { const T = ch.tree; run(1.5, k => { T.tree.scale.setScalar(Math.max(0.01, 1 - k)); }, 0, () => { tasks.cancel(T.root); dispose(T.root); }); }
      if (ch.ice) fadeOut(ch.ice, 0.6);
      if (ch.water) fadeOut(ch.water, 0.6);
      if (ch.stars) { const S = ch.stars, a0 = S.nm.uniforms.uA!.value as number; run(0.6, k => { S.nm.uniforms.uA!.value = a0 * (1 - k); }, 0, () => dispose(S.g)); fadeOut(S.g, 0.5); }
    } else if (ch.mine) {
      if (ch.key === "starfall") cine.style = "ground"; // conjurando mira al portal del cielo; al caer, el plano general del suelo
      holdCine(ch.key === "yggdrasil" ? 6.6 : ch.key === "creation" ? CREATION_HOLD : 3.4);
    }
  }
  function breakChant(id: number, silent = false) { const ch = chans.get(id); if (!ch) return; if (silent) { ch.mine = false; } endChant(ch, false); }

  /** Cada fotograma de un conjuro: postura, gestos, motas del sello, recitado y retumbar. */
  function tickChant(ch: Chan, dt: number) {
    ch.t += dt;
    const t = ch.t, dur = ch.dur, me = d.actor(ch.id), pose = me?.char?.chant;
    if (pose) {
      if (ch.key === "divine_sword") { pose.k = E.outQuad(clamp01(t / 0.6)); pose.point = E.outQuad(clamp01((t - dur * 0.6) / 0.35)); pose.lev = 0; }
      else if (ch.key === "creation") { pose.lev = CREATION_LEV * smooth(0, dur * 0.6, t); pose.reach = E.inOutSine(clamp01((t - dur * 0.25) / (dur * 0.35))); }
      else if (ch.key === "yggdrasil") pose.lev = 0;
      else pose.lev = Math.min(0.8, t * 0.45);
    }
    if ((ch.nextAnim -= dt) <= 0) {
      if (ch.key === "yggdrasil") { ch.nextAnim = 1.6; me?.char?.cast("Cheer"); }
      else if (ch.key !== "divine_sword" && ch.key !== "creation") { ch.nextAnim = 1.2; me?.char?.cast("Spellcast_Long"); }
      else ch.nextAnim = 99;
    }
    // motas que suben del sello
    const el = ELEMENTS[ch.sk.element ?? "physical"], R = Math.min(ch.radius, 30), small = ch.key === "creation";
    ch.motes += dt * (small ? 30 : 70);
    while (ch.motes >= 1) { ch.motes--; const a = Math.random() * TAU, r = rr(R * 0.2, R); parts.g(ch.c.x + Math.cos(a) * r, 0.2, ch.c.z + Math.sin(a) * r, -Math.sin(a) * 3, rr(1, 3), Math.cos(a) * 3, Math.random() < 0.5 ? el.glow : el.color, small ? rr(0.04, 0.1) : rr(0.12, 0.3), 1.4, { grav: -0.8, drag: 0.6 }); }
    if (ch.creator) ch.creator.u = clamp01(t / dur);
    // recitado: subtítulo para quien lo lanza, bocadillo para los demás
    const line = chantLine(EPICS[ch.key], t, dur), idx = EPICS[ch.key].chant ? Math.min(EPICS[ch.key].chant!.length - 1, Math.floor((t / dur) * EPICS[ch.key].chant!.length)) : -1;
    if (idx !== ch.said) { ch.said = idx; if (!ch.mine && line) d.bubble(ch.id, line); }
    if (ch.mine) {
      d.shake(0.03 + 0.12 * (t / dur) ** 2); // retumbar creciente
      sub.textContent = `«${line ?? ch.sk.name}»\n${ch.sk.name} · ${Math.max(0, dur - t).toFixed(1)} s`; sub.style.opacity = "1";
    }
  }

  // ================= Cámara de cine (solo quien lanza) =================
  const cine = { on: false, hold: 0, t: 0, dur: 1, c: v3(), yaw0: 0, style: "ground" as "ground" | "storm" | "king" | "ygg" | "creation", focus: v3(), k: 0, fov0: 0, dir: v3(0, 0, 1), id: -1 };
  function startCine(ch: Chan) {
    Object.assign(cine, { on: true, hold: 0, t: 0, dur: ch.dur, id: ch.id, yaw0: Math.atan2(camera.position.x - ch.c.x, camera.position.z - ch.c.z) });
    cine.c.copy(ch.c);
    cine.style = ch.key === "ecatombe" || ch.key === "starfall" ? "storm" : ch.key === "purgatory" || ch.key === "divine_sword" ? "king" : ch.key === "yggdrasil" ? "ygg" : ch.key === "creation" ? "creation" : "ground";
    if (ch.key === "purgatory" && ch.king) cine.focus.copy(ch.king.root.position);
    else if (ch.key === "divine_sword") cine.focus.copy(ch.at);
    else if (ch.key === "yggdrasil") cine.focus.copy(ch.at);
    else if (ch.key === "creation") { cine.focus.copy(ch.c).setY(2.2); cine.dir.copy(ch.dir); }
  }
  function holdCine(sec: number) { cine.hold = sec; }
  function stopCine() { cine.on = false; cine.hold = 0; sub.style.opacity = "0"; }
  const lookTmp = v3(), fwdTmp = v3();
  let hudDim = false;
  /** Después de colocar la cámara normal: la lleva (suave) al plano de cine. Devuelve 0..1 (cuánto manda el cine). */
  function cameraCine(dt: number): number {
    const ch = chans.get(cine.id);
    if (cine.hold > 0) { cine.hold -= dt; cine.t += dt; if (cine.hold <= 0) stopCine(); }
    else if (cine.on) cine.t = ch?.t ?? cine.t;
    if (prisonSub && performance.now() < prisonSub.until) { sub.textContent = "…y entre las raíces del mundo, envejecerá hasta el fin de sus días."; sub.style.opacity = "1"; }
    else if (!ch?.mine) sub.style.opacity = "0";
    cine.k = clamp01(cine.k + (cine.on ? dt / 1.3 : -dt / 0.9));
    const e = cine.k * cine.k * (3 - 2 * cine.k);
    const bh = `${11 * e}vh`; barT.style.height = bh; barB.style.height = bh;
    if (e > 0 || hudDim) { hudDim = e > 0; for (const hid of HUD_IDS) { const el = document.getElementById(hid); if (el) el.style.opacity = e > 0 ? String(1 - e) : ""; } } // solo mientras hay cine (y una vez al salir)
    if (e <= 0) { if (cine.fov0 > 0) { camera.fov = cine.fov0; camera.updateProjectionMatrix(); cine.fov0 = 0; } return 0; }
    if (cine.fov0 <= 0) cine.fov0 = camera.fov;
    if (ch?.creator) cine.focus.copy(ch.creator.gap);
    const c = cine.c, f = cine.focus, fov0 = cine.fov0, u = clamp01(cine.t / cine.dur);
    let cp: THREE.Vector3, lk: THREE.Vector3, fov = fov0;
    const kd = v3(f.x - c.x, 0, f.z - c.z); if (kd.lengthSq() < 1e-4) kd.set(0, 0, 1); kd.normalize();
    const side = v3(-kd.z, 0, kd.x);
    if (cine.style === "ygg") {
      if (cine.hold > 0) { // las raíces atrapan al pecador y la cámara baja con él a la cárcel de raíces
        const tt = 6.6 - cine.hold;
        if (tt < 1.5) { cp = f.clone().addScaledVector(kd, -16).addScaledVector(side, 9).setY(5); lk = f.clone().setY(1.5); }
        else if (tt < 2.8) { // se mete por la sima: primero se acerca al centro y luego cae por ella
          const hz = smooth(1.5, 2.15, tt), dn = smooth(1.75, 2.8, tt);
          cp = f.clone().addScaledVector(kd, -16 * (1 - hz) - 1.5).addScaledVector(side, 9 * (1 - hz)).setY(lerp(5, -40, dn)); lk = f.clone().setY(lerp(1.5, -50, smooth(1.5, 2.3, tt)));
        }
        else { const orb = (tt - 2.8) * 0.12, rad = lerp(1.5, 24, smooth(2.8, 3.9, tt)); cp = f.clone().addScaledVector(kd, -Math.cos(orb) * rad).addScaledVector(side, Math.sin(orb) * rad).setY(lerp(-40, -45, smooth(2.8, 3.9, tt))); lk = f.clone().setY(-49); }
        fov = fov0 + 14;
      } else { // detrás del bárbaro, mirando cómo crece el árbol
        cp = c.clone().addScaledVector(kd, -lerp(10, 60, u)).addScaledVector(side, lerp(8, 25, u)).setY(lerp(3, 10, u));
        lk = f.clone().setY(lerp(4, 50, smooth(0.3, 1, u))); fov = fov0 + 14 * u;
      }
    } else if (cine.style === "creation") {
      // primero desde detrás del mago, mirando al cielo por donde baja la mano; luego el fresco, de perfil y cerrado
      // sobre los dos dedos que casi se tocan; al soltarlo, la cámara se aleja hacia el mediodía
      const kd3 = cine.dir, side3 = v3(kd3.z, 0, -kd3.x);
      const profile = f.clone().addScaledVector(side3, 11).add(v3(0, 0.8, 0)).addScaledVector(kd3, -0.6);
      if (cine.hold > 0) {
        const s3 = smooth(1.3, CREATION_HOLD, CREATION_HOLD - cine.hold);
        cp = profile.clone().lerp(c.clone().addScaledVector(side3, 38).addScaledVector(kd3, -22).setY(16), s3);
        lk = f.clone().lerp(c.clone().addScaledVector(kd3, 40).setY(34), s3); fov = lerp(fov0 - 12, fov0 + 8, s3);
      } else {
        const s3 = smooth(0.42, 0.78, u), hand = ch?.creator ? ch.creator.god.group.position.clone().setY(ch.creator.god.group.position.y + 4) : f.clone().setY(f.y + 20);
        const behind = c.clone().addScaledVector(kd3, -7).addScaledVector(side3, 2.5).setY(1.2);
        cp = behind.lerp(profile.clone().addScaledVector(side3, lerp(9, 0, s3)), s3);
        lk = hand.lerp(f, smooth(0.3, 0.7, u)); fov = lerp(fov0 + 6, fov0 - 12, s3);
      }
    } else if (cine.style === "king" && cine.hold <= 0) { // por encima del hombro, mirando al rey (o al cielo que se abre)
      cp = c.clone().addScaledVector(kd, -lerp(9, 15, u)).addScaledVector(side, lerp(4, 6, u)).setY(lerp(2.5, 4, u));
      lk = f.clone().setY(lerp(2, 22, smooth(0.25, 0.75, u))); fov = fov0 + 10 * u;
    } else if (cine.style !== "storm" && cine.hold > 0) { // plano general cercano de los hechizos de suelo
      const uu = clamp01((3.4 - cine.hold) / 3.4), ang = cine.yaw0 + 0.9 + uu * 0.4, dd = lerp(42, 58, 1 - (1 - uu) ** 2);
      cp = c.clone().add(v3(Math.sin(ang) * dd, lerp(12, 20, uu), Math.cos(ang) * dd)); lk = c.clone().setY(6); fov = fov0 + 10;
    } else if (cine.style !== "storm") { // órbita lenta en contrapicado mientras recita
      const ang = cine.yaw0 + u * 1.2, dd = lerp(12, 36, smooth(0, 1, u));
      cp = c.clone().add(v3(Math.sin(ang) * dd, lerp(1.5, 9, u), Math.cos(ang) * dd)); lk = c.clone().setY(lerp(3, 8, u)); fov = fov0 + 8 * u;
    } else if (cine.hold > 0) { // tormenta: se aleja y mira al centro del impacto
      const uu = clamp01((3.4 - cine.hold) / 3.4), ang = cine.yaw0 + 1.2 + uu * 0.35, dd = lerp(75, 105, 1 - (1 - uu) ** 2);
      cp = c.clone().add(v3(Math.sin(ang) * dd, lerp(6, 14, uu), Math.cos(ang) * dd)); lk = c.clone().setY(lerp(36, 30, uu)); fov = fov0 + 14;
    } else {
      const ang = cine.yaw0 + u * 1.2, dd = lerp(14, 78, smooth(0, 1, u));
      cp = c.clone().add(v3(Math.sin(ang) * dd, lerp(1, 5, u), Math.cos(ang) * dd)); lk = c.clone().setY(lerp(3, 38, u ** 1.2)); fov = fov0 + 14 * u;
    }
    camera.getWorldDirection(fwdTmp); lookTmp.copy(camera.position).addScaledVector(fwdTmp, 30);
    camera.position.lerp(cp, e);
    lookTmp.lerp(lk, e);
    if (camera.position.distanceTo(lookTmp) > 0.5) camera.lookAt(lookTmp);
    camera.fov = lerp(fov0, fov, e); camera.updateProjectionMatrix();
    return e;
  }

  const scaleFor = () => innerHeight * Math.min(devicePixelRatio, 2) / 1.05;
  return {
    /** ¿Estás conjurando? (la tecla de otra habilidad no hace nada). */
    get busy() { return chans.get(d.myId())?.mine ?? false; },
    /** Evento «chant»: `id` empieza a conjurar. */
    chant: startChant,
    /** Evento «chantEnd»: el conjuro de `id` se rompe. */
    breakChant: (id: number) => breakChant(id),
    /** Evento «cast» de una definitiva épica (o del torbellino): el golpe. `pos`: pies de quien la lanza ahora. */
    release(id: number, sk: SkillDef, pos: THREE.Vector3) {
      const key = epicKey(sk); if (!key) return;
      if (key === "tornado") { const s = EPICS.tornado.shout; if (s) { d.bubble(id, s); if (id === d.myId()) d.log(`«${s}»`, "#ffcc80"); } return; }
      const ch = chans.get(id);
      if (ch) endChant(ch, true);
      const radius = key === "creation" ? sk.radius ?? 150 : epicRadius(sk), c = ch?.c ?? pos.clone().setY(0);
      switch (key) {
        case "purgatory": purgatory(c, radius); break;
        case "ecatombe": ecatombe(c, radius, ch?.storm); break;
        case "blizzard": iceAge(c, radius); if (ch?.ice) fadeOut(ch.ice, 1.5, 6); break;
        case "deluge": tsunami(c, radius); if (ch?.water) fadeOut(ch.water, 1.5, 3); break;
        case "divine_sword": divineSword(ch?.at ?? c.clone().add(v3(0, 0, 9)), radius, ch?.rift); break;
        case "yggdrasil": { if (ch?.mine) prisonSub = { until: 0 }; yggdrasil(c, ch?.at ?? c.clone().add(v3(0, 0, 10)), radius, ch?.tree); break; }
        case "creation": creation(c, radius, ch?.creator, id === d.myId()); break;
        case "starfall": starfall(c, radius, ch?.ry ?? 0, ch?.stars, sk.stun ?? 3); break;
      }
      if (ch?.creator) creators.add(ch.creator);
    },
    /** Evento «weather»: el cielo de todo el mapa cambia unos minutos. */
    weather(kind: WeatherKind, sec: number, text?: string) { d.weather.start(kind, sec); if (text) d.log(text, "#ffd99a"); },
    /** Cada fotograma (antes de la cámara de cine). */
    update(dt: number) {
      tasks.update(dt);
      for (const ch of chans.values()) {
        tickChant(ch, dt);
        if (ch.creator) placeCreator(ch.creator, ch, d.actor(ch.id), dt);
      }
      for (const C of creators) placeCreator(C, undefined, undefined, dt);
      for (const r of rains) stepRain(r, dt);
      parts.update(dt, scaleFor());
    },
    /** Tras colocar la cámara normal: plano de cine de tu conjuro (0: no manda). */
    camera: cameraCine,
    stats: () => ({ chans: chans.size, tasks: tasks.size, objs: root.children.length }),
  };
}
export type Epic = ReturnType<typeof createEpic>;
