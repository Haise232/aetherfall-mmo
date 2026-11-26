import * as THREE from "three";
import {
  DEPART_WARN, ISLES_REGION_X, PORT, SHIP, SHIP_LINES, STOP_PIERS, shipPose, stopPlace, toLocal, type ShipPose,
} from "@mmorpg/shared";
import { Merge, noiseTexture, textSprite } from "./kit";
import { createShip, type ShipModel } from "../models/ships";

// Barcos de línea de Aldamar en el cliente (horario y rutas en shared/ships.ts): los navíos, los embarcaderos de las
// islas (el Muelle de Ultramar de Puerto Escama es un tablado más de PORT_DECKS y lo dibuja isles.ts), el tablón de
// salidas, la estela y la campana que avisa de que zarpa. La pose de cada barco sale solo de la hora del servidor:
// main.ts pasa esa hora (`ms`), la misma con la que predice a quien va a bordo.

export interface Ships {
  /** Pose de cada barco en `ms` (hora del servidor). */
  poses(ms: number): ShipPose[];
  /** Balanceo visual del barco `i` (los pasajeros suben y bajan con él). */
  bob(i: number): number;
  update(dt: number, t: number, ms: number, cam: THREE.Vector3, night: number): void;
}

const BOARD_W = 512, BOARD_H = 320;
const fmt = (s: number) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** Campana de a bordo (sintetizada): parciales inarmónicos que se apagan; `n` toques. */
function bellSound() {
  let ctx: AudioContext | null = null;
  const unlock = () => { if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return; } try { ctx = new AudioContext(); } catch { /* sin audio */ } };
  for (const ev of ["keydown", "pointerdown"]) addEventListener(ev, unlock, { capture: true });
  return (gain: number, n: number, low = false) => {
    if (!ctx || ctx.state !== "running" || gain < 0.01) return;
    const out = ctx.createGain(); out.gain.value = Math.min(0.35, gain * 0.35); out.connect(ctx.destination);
    for (let k = 0; k < n; k++) {
      const t0 = ctx.currentTime + k * 0.55;
      for (const [f, a, d] of (low ? [[196, 1, 2.6], [392, 0.4, 1.6], [588, 0.2, 1]] : [[880, 1, 1.8], [1650, 0.45, 1.1], [2390, 0.25, 0.7], [440, 0.3, 2.2]]) as [number, number, number][]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; o.type = "sine";
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(a, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t0 + d);
        o.connect(g).connect(out); o.start(t0); o.stop(t0 + d + 0.05);
      }
    }
  };
}

export function createShips(scene: THREE.Scene, water: { ripple(x: number, z: number, amp?: number): void }): Ships {
  const root = new THREE.Group(); root.visible = false; scene.add(root);
  let built = false;
  const models: ShipModel[] = [], labels: THREE.Sprite[] = [];
  const wakeT = SHIP_LINES.map(() => 0), lastEta = SHIP_LINES.map(() => Infinity), lastDocked = SHIP_LINES.map(() => -2);
  const bell = bellSound();
  // tablón de salidas del Muelle de Ultramar (lienzo que se repinta cada segundo)
  const boardCanvas = document.createElement("canvas"); boardCanvas.width = BOARD_W; boardCanvas.height = BOARD_H;
  const boardTex = new THREE.CanvasTexture(boardCanvas); boardTex.colorSpace = THREE.SRGBColorSpace;
  let boardAt = -1;

  function build() {
    built = true;
    for (const line of SHIP_LINES) {
      const m = createShip(line); root.add(m.group); models.push(m);
      const lb = textSprite(line.ship, "#" + new THREE.Color(line.color).offsetHSL(0, 0, 0.35).getHexString(), 1.2); root.add(lb); labels.push(lb);
    }
    // ---- embarcaderos de las islas: pasarela sobre pilotes, cabeza en T, norays, farolas y rótulo ----
    const M = new Merge(), G = new Merge();
    const deckMat = new THREE.MeshStandardMaterial({ map: noiseTexture(0x8a6a46, 0.22, { lines: 10, repeat: 1, seed: 73 }), roughness: 0.95 });
    const PILE = 0x3e2e1e, PLANK_D = 0x5e452c;
    for (const sp of STOP_PIERS) {
      for (const p of [sp.walk, sp.head]) {
        const top = new THREE.Mesh(new THREE.BoxGeometry(p.hw * 2, 0.3, p.hd * 2), deckMat.clone());
        const mat = top.material as THREE.MeshStandardMaterial; mat.map = deckMat.map!.clone(); mat.map.needsUpdate = true; mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; mat.map.repeat.set(p.hw / 1.5, p.hd / 1.5);
        top.position.set(p.x, -0.06, p.z); top.rotation.y = p.ry; top.receiveShadow = true; top.castShadow = true; root.add(top);
        const c = Math.cos(p.ry), s = Math.sin(p.ry);
        const at = (lx: number, lz: number) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c });
        for (let lz = -p.hd + 0.3; lz <= p.hd; lz += 2.6) for (const lx of [-p.hw + 0.2, p.hw - 0.2]) { const q = at(lx, lz); M.cyl("solid", 0.17, 0.21, 1.4, 6, q.x, -1.3, q.z, PILE); }
        for (const sd of [-1, 1]) { const q = at(sd * p.hw, 0); M.box("solid", 0.22, 0.22, p.hd * 2 + 0.1, q.x, 0.02, q.z, PLANK_D, p.ry); }
      }
      const h = sp.head, c = Math.cos(h.ry), s = Math.sin(h.ry);
      const at = (lx: number, lz: number) => ({ x: h.x + lx * c + lz * s, z: h.z - lx * s + lz * c });
      for (const lx of [-h.hw + 0.5, h.hw - 0.5]) { const q = at(lx, h.hd - 0.3); M.cyl("solid", 0.16, 0.2, 0.45, 8, q.x, 0.08, q.z, 0x2a2420); }
      { // farolas por fuera de la pasarela (sobre el agua, sujetas a los pilotes: no estorban al andar)
        const w = sp.walk, wc = Math.cos(w.ry), ws = Math.sin(w.ry);
        for (const [lx, lz] of [[-w.hw - 0.3, w.hd - 2], [w.hw + 0.3, w.hd - 2], [-w.hw - 0.3, -w.hd + 5], [w.hw + 0.3, -w.hd + 5]] as const) {
          const q = { x: w.x + lx * wc + lz * ws, z: w.z - lx * ws + lz * wc };
          M.cyl("solid", 0.07, 0.09, 3.6, 6, q.x, -0.4, q.z, 0x2e2c2b); M.box("solid", 0.32, 0.44, 0.32, q.x, 3.3, q.z, 0x2e2c2b); G.box("glow", 0.22, 0.32, 0.22, q.x, 3.3, q.z, 0xffc870);
        }
      }
      { // poste de la campana y rótulo con el nombre del embarcadero, en la raíz de la pasarela
        const q = at(-sp.walk.hw - 0.9, -h.hd - 3);
        M.cyl("solid", 0.1, 0.12, 3.4, 6, q.x, 0, q.z, PLANK_D); M.box("solid", 0.9, 0.12, 0.12, q.x, 3.3, q.z, PLANK_D, h.ry);
        M.put("solid", new THREE.CylinderGeometry(0.12, 0.28, 0.42, 10, 1, true), 0xc9a24a, q.x, 2.95, q.z);
        const sign = textSprite(sp.stop.name, "#ffe9a0", 0.85); sign.position.set(q.x, 4.4, q.z); root.add(sign);
      }
    }
    // ---- Muelle de Ultramar (Puerto Escama): dos arcos en las puntas de la T (sobre el agua), la campana colgada del
    //      del norte y el tablón de salidas colgado del del sur, alto (por debajo se pasa)
    {
      const x = PORT.x + 73.5, PLANK = 0x5e452c;
      for (const z of [-13.45, 13.45]) {
        for (const dx of [-1.6, 1.6]) M.cyl("solid", 0.17, 0.21, 6, 8, x + dx, -1, z, PLANK);
        M.box("solid", 3.8, 0.3, 0.32, x, 4.9, z, PLANK);
        for (const dx of [-1.6, 1.6]) { G.box("glow", 0.24, 0.34, 0.24, x + dx, 4.45, z, 0xffc870); M.box("solid", 0.34, 0.06, 0.34, x + dx, 4.65, z, 0x2e2c2b); }
      }
      M.put("solid", new THREE.CylinderGeometry(0.16, 0.36, 0.55, 12, 1, true), 0xc9a24a, x, 4.3, -13.45);
      M.box("solid", 0.06, 0.3, 0.06, x, 4.6, -13.45, 0x2e2c2b);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.0), new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false }));
      board.position.set(x, 3.65, 13.3); board.rotation.y = Math.PI; root.add(board);
      const back = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.2, 0.08), new THREE.MeshStandardMaterial({ color: 0x4a3320 })); back.position.set(x, 3.65, 13.36); root.add(back);
      for (const dx of [-1.2, 1.2]) M.box("solid", 0.04, 0.35, 0.04, x + dx, 4.75 - 0.05, 13.38, 0x2e2c2b);
      const t = textSprite("Muelle de Ultramar", "#bfe6ff", 1); t.position.set(x, 6.4, 0); root.add(t);
    }
    M.build(root); G.build(root, false);
  }

  function paintBoard(ms: number) {
    const g = boardCanvas.getContext("2d")!;
    g.fillStyle = "#1d2a33"; g.fillRect(0, 0, BOARD_W, BOARD_H);
    g.strokeStyle = "#c9a24a"; g.lineWidth = 6; g.strokeRect(6, 6, BOARD_W - 12, BOARD_H - 12);
    g.fillStyle = "#f3e7c4"; g.font = "bold 34px Georgia, serif"; g.textAlign = "center"; g.fillText("Salidas", BOARD_W / 2, 50);
    g.textAlign = "left";
    SHIP_LINES.forEach((l, i) => {
      const p = shipPose(i, ms), y = 110 + i * 100;
      g.fillStyle = "#" + new THREE.Color(l.color).offsetHSL(0, 0, 0.25).getHexString(); g.font = "bold 28px Georgia, serif"; g.fillText(l.ship, 30, y);
      g.fillStyle = "#e8dcc0"; g.font = "22px Georgia, serif";
      const route = l.stops.slice(1).map(s => stopPlace(s.id).replace(/^Isla (de la |del |de las )?/, "").replace(/^Islote del /, "")).join(" · ");
      g.fillText(route, 30, y + 30);
      let msg: string;
      if (p.docked === 0) msg = `En el muelle · zarpa en ${fmt(p.eta)}`;
      else { // cuánto falta para que vuelva: lo que queda de este tramo y los siguientes (con sus esperas)
        let s = 0; for (let k = 1; k < 2000 && shipPose(i, ms + s * 1000).docked !== 0; k++) s += 5;
        msg = `Llega en ${fmt(s)}`;
      }
      g.fillStyle = p.docked === 0 ? "#8fe07a" : "#f3c86a"; g.font = "bold 24px Georgia, serif"; g.textAlign = "right"; g.fillText(msg, BOARD_W - 30, y); g.textAlign = "left";
    });
    boardTex.needsUpdate = true;
  }

  const poseCache = { ms: NaN, poses: [] as ShipPose[] };
  const poses = (ms: number) => {
    if (ms !== poseCache.ms) { poseCache.ms = ms; poseCache.poses = SHIP_LINES.map((_, i) => shipPose(i, ms)); }
    return poseCache.poses;
  };
  return {
    poses,
    bob: i => models[i]?.bob.y ?? 0,
    update(dt, t, ms, cam, night) {
      const near = cam.x > ISLES_REGION_X - 200;
      if (near && !built) build();
      root.visible = near;
      if (!near) return;
      const ps = poses(ms);
      ps.forEach((p, i) => {
        const m = models[i]!, d = Math.hypot(cam.x - p.x, cam.z - p.z);
        m.group.position.set(p.x, 0, p.z); m.group.rotation.y = p.ry;
        m.group.visible = d < 900;
        // lado del muelle (atracado): hacia la raíz del embarcadero de esa parada
        let side = 0;
        if (p.docked >= 0) {
          const st = SHIP_LINES[i]!.stops[p.docked]!, sp = STOP_PIERS.find(q => q.stop.id === st.id);
          const [lx] = sp ? toLocal(p, sp.walk.x, sp.walk.z) : toLocal(p, PORT.x + 60, p.z);
          side = Math.sign(lx);
        }
        m.update(dt, t, p.speed, p.docked >= 0, side, d < 260);
        m.setNight(night);
        const lb = labels[i]!; lb.visible = d < 110; lb.position.set(p.x, 16.5, p.z);
        // estela: espuma en la proa y remolinos tras la popa
        if (p.speed > 1 && d < 220 && t - wakeT[i]! > 0.16) {
          wakeT[i] = t; const fx = Math.sin(p.ry), fz = Math.cos(p.ry), k = p.speed / SHIP.speed;
          water.ripple(p.x - fx * (SHIP.len / 2 + 0.5), p.z - fz * (SHIP.len / 2 + 0.5), 1.4 * k);
          water.ripple(p.x + fx * (SHIP.len / 2 - 1) + fz * 2.6 * (Math.random() < 0.5 ? -1 : 1), p.z + fz * (SHIP.len / 2 - 1) - fx * 2.6, 0.9 * k);
        }
        // campana: aviso de salida (3 toques) y llegada (1 grave), si se oye
        const g = Math.max(0, 1 - d / 160);
        if (p.docked >= 0 && lastEta[i]! > DEPART_WARN && p.eta <= DEPART_WARN) bell(g, 3);
        if (p.docked >= 0 && lastDocked[i] === -1) bell(g, 1, true);
        lastEta[i] = p.docked >= 0 ? p.eta : Infinity; lastDocked[i] = p.docked;
      });
      const bs = Math.floor(ms / 1000);
      if (bs !== boardAt && Math.abs(cam.x - (PORT.x + 73)) < 120 && Math.abs(cam.z) < 120) { boardAt = bs; paintBoard(ms); }
    },
  };
}
