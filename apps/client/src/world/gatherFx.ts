import * as THREE from "three";
import { FISHING, GATHER, GATHER_NODES, LAKE, RHYTHM, hasRhythm, type GatherKind } from "@mmorpg/shared";
import type { Character, WorkPose } from "../models/character";
import { buildBobber, buildFish } from "../models/tools";
import type { Lake, LakeSplash } from "./lake";
import type { GatherSound } from "./gatherSound";

// Faenas de oficio vistas en el mundo (para todos los jugadores, según `act` del snapshot y los eventos de la faena):
// herramienta en la mano y animación del personaje, el sedal en curva con su flotador (lanzar, cabecear, la picada,
// cobrar la pieza o recoger sin ella), el pez que sale volando a la cesta, hojas al segar, chispas y lascas al picar,
// y sus sonidos. El ritmo de cada golpe se cuenta desde que este cliente ve empezar la faena (el servidor descuenta
// la latencia al validar el golpe perfecto).

type FishMode = NonNullable<WorkPose["fish"]>["mode"];
interface Actor {
  kind?: GatherKind; // faena que se está dibujando (también durante el remate)
  t0: number; // reloj local (s) en que empezó la faena
  lastPh: number;
  node?: (typeof GATHER_NODES)[number];
  fill: number; // lo que lleva en la cesta (0..1)
  outro: { until: number } | null; // remate tras terminar (pez volando, último puñado a la cesta)
  // pesca
  mode: FishMode; modeT: number; tx: number; tz: number; landed: boolean; castSnd: boolean; nibble: number; splashT: number; // nibble: cuándo mordisquea
  bob: THREE.Vector3; from: THREE.Vector3; // flotador y desde dónde salió al lanzar o recoger
  line?: THREE.Line; bobber?: THREE.Group; fish?: THREE.Group; fishOn: boolean;
  clump?: { t: number; from: THREE.Vector3 }; // puñado de hierbas camino de la cesta
}

const LINE_PTS = 22;
const DUR: Record<FishMode, number> = { cast: FISHING.cast, wait: 1, bite: 1, reel: 1.1, miss: FISHING.reel };
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const hash = (n: number) => { const x = Math.sin(n * 91.7) * 43758.5453; return x - Math.floor(x); };

/** Partículas sencillas (hojas, gotas, lascas, chispas): un único THREE.Points con gravedad y vida. */
function particles(scene: THREE.Scene, max: number, size: number, additive: boolean) {
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const tex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d")!;
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    if (additive) { gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,.7)"); gr.addColorStop(1, "rgba(255,255,255,0)"); }
    else { gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.7, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); }
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c);
  })();
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: tex, vertexColors: true, transparent: true, depthWrite: false, alphaTest: additive ? 0 : 0.3, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  pts.frustumCulled = false; pts.renderOrder = 12; scene.add(pts);
  const P = Array.from({ length: max }, () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, life: 0, g: 9, drag: 0, r: 1, gc: 1, b: 1 }));
  let head = 0, live = 0;
  const c = new THREE.Color();
  return {
    emit(x: number, y: number, z: number, n: number, o: { speed: number; up: number; color: number; jitter?: number; g?: number; drag?: number; life?: number; dir?: THREE.Vector3; spread?: number }) {
      for (let i = 0; i < n; i++) {
        const p = P[head]!; head = (head + 1) % max;
        const a = Math.random() * Math.PI * 2, s = o.speed * (0.4 + Math.random() * 0.8), sp = o.spread ?? 1;
        p.x = x; p.y = y; p.z = z;
        p.vx = Math.cos(a) * s * sp + (o.dir?.x ?? 0) * o.speed; p.vz = Math.sin(a) * s * sp + (o.dir?.z ?? 0) * o.speed; p.vy = o.up * (0.6 + Math.random() * 0.7);
        p.life = (o.life ?? 0.8) * (0.7 + Math.random() * 0.6); p.g = o.g ?? 9; p.drag = o.drag ?? 0;
        c.setHex(o.color).offsetHSL(0, 0, (Math.random() - 0.5) * (o.jitter ?? 0.15)); p.r = c.r; p.gc = c.g; p.b = c.b;
      }
      live = max;
    },
    update(dt: number) {
      if (!live) return;
      let any = 0;
      for (let i = 0; i < max; i++) {
        const p = P[i]!;
        if (p.life > 0) {
          p.life -= dt; const k = Math.exp(-p.drag * dt);
          p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          if (p.y < 0.03) { p.y = 0.03; p.vy *= -0.25; p.vx *= 0.5; p.vz *= 0.5; }
          any++;
        }
        const f = p.life > 0 ? Math.min(1, p.life * 4) : 0; // se apaga al final
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.life > 0 ? p.y : -99; pos[i * 3 + 2] = p.z;
        col[i * 3] = p.r * f; col[i * 3 + 1] = p.gc * f; col[i * 3 + 2] = p.b * f;
      }
      geo.attributes.position!.needsUpdate = true; geo.attributes.color!.needsUpdate = true;
      if (!any) live = 0;
    },
  };
}

export interface GatherFxDeps {
  scene: THREE.Scene; lake: Lake; splash: LakeSplash; sound: GatherSound;
  nodes: { poke(id: number, power?: number): void; isDown(id: number): boolean };
}
export type GatherFx = ReturnType<typeof createGatherFx>;

export function createGatherFx({ scene, lake, splash, sound, nodes }: GatherFxDeps) {
  const actors = new Map<number, Actor>();
  const soft = particles(scene, 260, 0.13, false); // hojas, lascas, gotas
  const glow = particles(scene, 120, 0.16, true); // chispas
  const lineMat = new THREE.LineBasicMaterial({ color: 0xece6d6, transparent: true, opacity: 0.85 });
  let now = 0;

  /** Punto del agua donde cae el flotador: frente al banco de peces más cercano, un poco hacia la orilla. */
  function bobberTarget(a: Actor, x: number, z: number, id: number) {
    let best = GATHER_NODES[0]!, bd = Infinity;
    for (const n of GATHER_NODES) if (n.kind === "fish") { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
    const ang = hash(id + a.t0) * Math.PI * 2, r = 0.4 + hash(id * 3 + a.t0) * 0.9;
    let tx = best.x + Math.cos(ang) * r, tz = best.z + Math.sin(ang) * r;
    const dc = Math.hypot(tx - LAKE.x, tz - LAKE.z), maxR = LAKE.r - 2.2; // siempre dentro del agua
    if (dc > maxR) { tx = LAKE.x + ((tx - LAKE.x) / dc) * maxR; tz = LAKE.z + ((tz - LAKE.z) / dc) * maxR; }
    a.tx = tx; a.tz = tz;
  }
  function nearestNode(kind: GatherKind, x: number, z: number) {
    let best: (typeof GATHER_NODES)[number] | undefined, bd = GATHER[kind].range + 1.5;
    for (const n of GATHER_NODES) if (n.kind === kind) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
    return best;
  }
  function setMode(a: Actor, m: FishMode) { a.mode = m; a.modeT = now; }
  function fishObjs(a: Actor) {
    if (!a.line) {
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(LINE_PTS * 3), 3));
      a.line = new THREE.Line(g, lineMat); a.line.frustumCulled = false; a.line.renderOrder = 5; scene.add(a.line);
      a.bobber = buildBobber(); a.bobber.scale.setScalar(1.7); scene.add(a.bobber); // algo mayor que en la realidad: que se lea de lejos
      a.fish = buildFish(); a.fish.scale.setScalar(1.6); a.fish.visible = false; scene.add(a.fish);
    }
  }
  function hideFish(a: Actor) { if (a.line) { a.line.visible = false; a.bobber!.visible = false; a.fish!.visible = false; } }
  function stop(a: Actor, ch?: Character) {
    a.kind = undefined; a.outro = null; a.clump = undefined; hideFish(a);
    ch?.setWork(null); ch?.setTool(null);
  }
  /** Sedal: curva de la punta de la caña al flotador (o al pez), con comba según lo tenso que va. */
  function drawLine(a: Actor, tip: THREE.Vector3, end: THREE.Vector3, sag: number, water: number) {
    const pos = a.line!.geometry.attributes.position as THREE.BufferAttribute;
    v3.copy(tip).add(end).multiplyScalar(0.5); v3.y -= sag;
    for (let i = 0; i < LINE_PTS; i++) {
      const u = i / (LINE_PTS - 1), iu = 1 - u;
      const x = iu * iu * tip.x + 2 * iu * u * v3.x + u * u * end.x;
      let y = iu * iu * tip.y + 2 * iu * u * v3.y + u * u * end.y;
      const z = iu * iu * tip.z + 2 * iu * u * v3.z + u * u * end.z;
      if (y < water + 0.01 && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r) y = water + 0.01; // se apoya en el agua
      else if (y < 0.02) y = 0.02;
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true; a.line!.visible = true;
  }

  /** Pesca: flotador, sedal, caña doblada y el pez, según el momento. */
  function fishFrame(a: Actor, ch: Character, own: boolean, id: number, t: number) {
    fishObjs(a);
    const rod = ch.tool?.rod, water = lake.level(t);
    const tip = ch.toolTip(v1); if (!tip || !rod) { hideFish(a); return; }
    let k = (now - a.modeT) / DUR[a.mode];
    if (a.mode === "miss" && k >= 1) { setMode(a, "cast"); a.landed = false; a.castSnd = false; k = 0; } // vuelve a lanzar solo
    const bob = a.bobber!, fish = a.fish!; bob.visible = true;
    let sag = 0.05, bend = 0.12, side = 0;
    const target = v2.set(a.tx, water, a.tz);
    if (a.mode === "cast") {
      if (k < 0.55) { a.bob.copy(tip).y -= 0.35; a.from.copy(a.bob); sag = 0.02; bend = -0.35 * Math.sin(clamp(k / 0.55) * Math.PI); } // cuelga de la punta mientras echa la caña atrás
      else {
        const u = clamp((k - 0.55) / 0.45), arc = Math.sin(u * Math.PI) * (1.6 + a.from.distanceTo(target) * 0.12);
        a.bob.lerpVectors(a.from, target, u); a.bob.y += arc;
        sag = 0.15 * a.from.distanceTo(target) * (1 - u) + 0.05; bend = 0.1;
        if (!a.castSnd) { a.castSnd = true; sound.play("cast", tip.x, tip.y, tip.z, own); }
        if (u >= 1 && !a.landed) { a.landed = true; lake.ripple(target.x, target.z, 0.7); splash.splash(target.x, target.z, 5, 0.5); sound.play("plop", target.x, water, target.z, own); }
      }
      if (k >= 1) setMode(a, "wait");
    }
    if (a.mode === "wait") {
      a.bob.set(a.tx, water + 0.015 + Math.sin(t * 2.3 + id) * 0.012, a.tz);
      // mordisqueos de vez en cuando: el flotador da un toquecito
      if (now >= a.nibble) { a.nibble = now + 1.2 + Math.random() * 2.5; lake.ripple(a.tx, a.tz, 0.25); }
      const since = now - (a.nibble - 1.2), nb = since > 0 && since < 0.15 ? Math.sin(since / 0.15 * Math.PI) : 0; // toquecito justo al programar el siguiente
      a.bob.y -= nb * 0.03;
      sag = Math.max(0.05, tip.distanceTo(a.bob) * 0.1); bend = 0.1 + nb * 0.1;
    } else if (a.mode === "bite") {
      const j = Math.sin(now * 26), dunk = clamp((now - a.modeT) * 8);
      a.bob.set(a.tx + Math.sin(now * 13) * 0.05, water - 0.1 * dunk + j * 0.03, a.tz + Math.cos(now * 11) * 0.05);
      if (now - a.splashT > 0.35) { a.splashT = now; splash.splash(a.tx, a.tz, 4, 0.45); lake.ripple(a.tx, a.tz, 0.5); }
      sag = 0.01; bend = 0.55 + j * 0.15; side = Math.sin(now * 7) * 0.6;
    } else if (a.mode === "reel" || a.mode === "miss") {
      const kk = clamp(k), catchIt = a.mode === "reel";
      if (catchIt) {
        // el pez sale del agua y vuela en arco hasta la cesta (o la mano), coleando
        const u = clamp((kk - 0.12) / 0.7);
        const dest = ch.basketPos(v3) ?? v3.copy(tip);
        fish.visible = u > 0 && u < 1; a.fishOn = true;
        fish.position.lerpVectors(a.from, dest, u); fish.position.y += Math.sin(u * Math.PI) * 2.2;
        fish.rotation.set(Math.sin(now * 30) * 0.4 + (u - 0.5) * 2, Math.atan2(dest.x - a.from.x, dest.z - a.from.z), Math.sin(now * 25) * 0.5);
        fish.scale.setScalar(1.6 * (u > 0.85 ? (1 - u) / 0.15 : 1));
        a.bob.copy(fish.position); a.bob.y += 0.15;
        bend = 0.9 * (1 - u * 0.7); sag = 0.02;
        if (u >= 1 && a.fishOn && a.fill < 1) { a.fill = Math.min(1, a.fill + 0.25); ch.tool?.basket?.setFill(a.fill); a.fishOn = false; }
        bob.visible = u < 1;
      } else { // recoge el sedal vacío: el flotador vuelve rozando el agua
        const u = clamp(kk * 1.15);
        a.bob.lerpVectors(a.from, v3.copy(tip).setY(tip.y - 0.35), u); a.bob.y = Math.max(a.bob.y, water + 0.02 + Math.sin(u * Math.PI) * 0.3 * u);
        bend = 0.3 * (1 - u); sag = 0.03;
      }
    }
    rod.bend(bend, side);
    bob.position.copy(a.bob); bob.rotation.set(a.mode === "bite" ? Math.sin(now * 20) * 0.4 : 0, 0, a.mode === "cast" ? (now * 8) % 6.28 : 0);
    drawLine(a, tip, a.bob, sag, water);
    if (a.mode !== "reel") fish.visible = false;
  }

  return {
    /** Cada fotograma por cada personaje (jugadores): faena según el snapshot. */
    update(id: number, ch: Character, st: { act?: GatherKind; dead?: boolean; swim?: boolean }, x: number, z: number, own: boolean, t: number) {
      let a = actors.get(id);
      const act = st.dead || st.swim ? undefined : st.act;
      if (!a) {
        if (!act) return;
        a = { t0: now, lastPh: 0, fill: 0, outro: null, mode: "cast", modeT: now, tx: x, tz: z, landed: false, castSnd: false, nibble: 0, splashT: -9, bob: new THREE.Vector3(), from: new THREE.Vector3(), fishOn: false };
        actors.set(id, a);
      }
      if (act && act !== a.kind) { // empieza (o cambia) la faena
        a.kind = act; a.t0 = now; a.lastPh = 0; a.outro = null; a.clump = undefined;
        if (a.fill >= 1) a.fill = 0; // cesta llena: se vació en casa
        a.node = act === "skin" ? undefined : nearestNode(act, x, z);
        if (act === "fish") { setMode(a, "cast"); a.landed = false; a.castSnd = false; bobberTarget(a, x, z, id); }
        ch.setTool(act);
        if (a.fill > 0) ch.tool?.basket?.setFill(a.fill);
      } else if (!act && a.kind) {
        if (!a.outro || now > a.outro.until) { stop(a, ch); return; } // cancelada, o terminó el remate
      }
      if (!a.kind) return;
      const kind = a.kind;
      // fase del golpe (hierbas, mineral, desuello): el impacto en RHYTHM.hit
      const per = kind === "skin" ? 0.9 : RHYTHM.period;
      const ph = (((now - a.t0) / per) % 1 + 1) % 1, crossed = (from: number) => a!.lastPh < from && ph >= from || (a!.lastPh > ph && (ph >= from || a!.lastPh < from));
      const working = !!act;
      if (kind !== "fish" && working) {
        if (crossed(RHYTHM.hit)) { // impacto
          if (kind === "herb" && a.node) {
            nodes.poke(a.node.id, 1); soft.emit(a.node.x, 0.55, a.node.z, 9, { speed: 1.6, up: 2.4, color: 0x5d9a3c, jitter: 0.25, g: 3.5, drag: 2.2, life: 1.1 });
            if (!nodes.isDown(a.node.id)) soft.emit(a.node.x, 0.8, a.node.z, 3, { speed: 1.2, up: 2, color: 0xd96a7a, g: 3, drag: 2, life: 1 });
            sound.play("sickle", a.node.x, 0.5, a.node.z, own);
            a.clump = { t: now, from: ch.toolTip(new THREE.Vector3()) ?? new THREE.Vector3(a.node.x, 0.4, a.node.z) };
          } else if (kind === "ore" && a.node) {
            const tip = ch.toolTip(v1), px = tip ? tip.x : a.node.x, pz = tip ? tip.z : a.node.z, py = tip ? Math.max(0.3, tip.y) : 0.8;
            nodes.poke(a.node.id, 1);
            glow.emit(px, py, pz, 14, { speed: 3.2, up: 3, color: 0xffb347, jitter: 0.2, g: 9, drag: 1, life: 0.45 });
            soft.emit(px, py, pz, 8, { speed: 2, up: 2.6, color: 0x77716a, jitter: 0.3, g: 9.5, life: 0.9 });
            sound.play("pick", px, py, pz, own);
          } else if (kind === "skin") sound.play("knife", x, 0.4, z, own, 1);
        }
      }
      // el puñado cortado vuela de la hoz a la cesta
      if (a.clump) {
        const u = (now - a.clump.t) / 0.35, dest = ch.basketPos(v2);
        if (u >= 1 || !dest) { a.clump = undefined; if (dest) { a.fill = Math.min(1, a.fill + 0.17); ch.tool?.basket?.setFill(a.fill); soft.emit(dest.x, dest.y + 0.1, dest.z, 4, { speed: 0.6, up: 1.2, color: 0x6aa84a, g: 4, drag: 3, life: 0.6 }); } }
        else if (u > 0.45) { v3.lerpVectors(a.clump.from, dest, (u - 0.45) / 0.55); v3.y += Math.sin(((u - 0.45) / 0.55) * Math.PI) * 0.3; soft.emit(v3.x, v3.y, v3.z, 1, { speed: 0.2, up: 0.2, color: 0x5d9a3c, g: 2, life: 0.3 }); }
      }
      a.lastPh = ph;
      const fishK = (now - a.modeT) / DUR[a.mode];
      ch.setWork({ kind, ph, fish: kind === "fish" ? { mode: a.mode, k: clamp(fishK) } : undefined });
      if (kind === "fish") fishFrame(a, ch, own, id, t); else hideFish(a);
    },
    /** Avanza el reloj y las partículas (una vez por fotograma). */
    tick(dt: number) { now += dt; soft.update(dt); glow.update(dt); },
    /** Picada (evento bite): el flotador se hunde y la caña se dobla. */
    bite(id: number, own: boolean) {
      const a = actors.get(id); if (!a || a.kind !== "fish") return;
      if (a.mode === "cast") { a.landed = true; }
      setMode(a, "bite"); a.splashT = now;
      lake.ripple(a.tx, a.tz, 1.1); splash.splash(a.tx, a.tz, 12, 0.9);
      sound.play("bite", a.tx, 0.1, a.tz, own);
    },
    /** El pez se escapa: recoge el sedal vacío y vuelve a lanzar. */
    miss(id: number) {
      const a = actors.get(id); if (!a || a.kind !== "fish") return;
      a.from.copy(a.bob); setMode(a, "miss");
      if (a.bobber) sound.play("reel", a.tx, 0.5, a.tz, false, 1.1);
    },
    /** Faena terminada: remate (el pez sale volando a la cesta; el último puñado cae en ella). */
    gathered(id: number, kind: GatherKind, own: boolean) {
      const a = actors.get(id); if (!a || !a.kind) return;
      if (kind === "fish") {
        a.from.copy(a.bob); setMode(a, "reel"); a.outro = { until: now + DUR.reel };
        splash.splash(a.tx, a.tz, 16, 1.2); lake.ripple(a.tx, a.tz, 1.2);
        sound.play("catch", a.tx, 0.2, a.tz, own); sound.play("reel", a.tx, 0.6, a.tz, own);
      } else a.outro = { until: now + (hasRhythm(kind) ? 0.45 : 0.2) };
    },
    /** Golpe perfecto (hierbas o mineral): más chispas u hojas y una campanilla. */
    perfect(id: number, x: number, z: number, own: boolean) {
      const a = actors.get(id); if (!a?.node) return;
      glow.emit(a.node.x, 0.9, a.node.z, 16, { speed: 1.8, up: 2.8, color: 0xffe08a, g: 2, drag: 1.5, life: 0.8 });
      sound.play("perfect", x, 1.2, z, own);
    },
    /** Datos de tu faena para la barra: inicio (reloj de este módulo), momento de la pesca y desde cuándo. */
    info(id: number) { const a = actors.get(id); return a?.kind ? { kind: a.kind, t0: a.t0, now, mode: a.mode, modeT: a.modeT } : undefined; },
    forget(id: number) { const a = actors.get(id); if (!a) return; for (const o of [a.line, a.bobber, a.fish]) if (o) scene.remove(o); a.line?.geometry.dispose(); actors.delete(id); },
  };
}
