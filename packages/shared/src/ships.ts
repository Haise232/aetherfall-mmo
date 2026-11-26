// Barcos de línea de Aldamar: navíos que van de puerto en puerto con horario fijo (como los barcos y zepelines de los
// MMO clásicos). Cualquiera puede subir a la cubierta mientras está atracado; el barco lleva consigo a quien va encima.
//
// El horario es determinista: la posición de cada barco sale solo del tiempo del servidor (tick × TICK_MS), así que el
// servidor y todos los clientes calculan lo mismo sin mensajes (el cliente estima ese tiempo con el reloj de los
// snapshots). Ruta = curva cerrada (Catmull-Rom) que pasa por cada atraque en línea recta; en cada parada el barco espera
// `DWELL` s y luego acelera, navega y frena hasta la siguiente. Las dos líneas tienen el mismo periodo y van desfasadas
// medio ciclo: nunca coinciden en el Muelle de Ultramar.
//
// Marco local del barco (como un Object3D con rotation.y = ry): +z proa, +x babor... en el mundo, local (1,0,0) =
// (cos ry, -sin ry) y local (0,0,1) = (sin ry, cos ry). Cubierta: rectángulo |lx| ≤ DECK.hw, DECK.z0 ≤ lz ≤ DECK.z1.
import { PORT, STOP_PIERS, seaDist } from "./isles";

export interface ShipStop { id: string; name: string; x: number; z: number; ry: number }
export interface ShipLine {
  id: string; ship: string; color: number; sail: number;
  stops: ShipStop[];
  /** Puntos de paso entre la parada i y la i+1 (la última vuelve a la primera). */
  via: { x: number; z: number }[][];
  /** Desfase del horario (ms). */
  offset: number;
}

/** Medidas del navío (casco de 25 m). La cubierta es por donde se anda; la toldilla de popa y los palos chocan. */
export const SHIP = { len: 25, beam: 7.2, deckY: 1.15, speed: 8, accel: 0.55 } as const;
export const DECK = { hw: 3.05, z0: -7.6, z1: 8.0 } as const; // (popa: toldilla; proa: castillo, más estrecho)
/** Palos de trinquete y mayor (círculos en local; el de mesana va sobre la toldilla) y la toldilla (popa, maciza) para no atravesarlos andando por cubierta. */
export const SHIP_MASTS: { lx: number; lz: number; r: number }[] = [{ lx: 0, lz: 4.4, r: 0.42 }, { lx: 0, lz: -2.4, r: 0.5 }];
/** Segundos atracado en cada parada y aviso de salida (campana). */
export const DWELL = 28, DEPART_WARN = 10;
/** Lo que la cubierta "llega" por los costados mientras está atracado (hasta el borde del muelle y un poco más). */
const GANGWAY = SHIP.beam / 2 - DECK.hw + 0.25;

const PX = PORT.x;
/** Muelle de Ultramar (cabeza en T del muelle mayor de Puerto Escama): el barco atraca por fuera, proa al sur. */
const PORT_STOP: ShipStop = { id: "escama", name: "Puerto Escama", x: PX + 75.1 + SHIP.beam / 2, z: 0, ry: 0 };
const stopOf = (id: string): ShipStop => {
  const s = STOP_PIERS.find(p => p.stop.id === id)!;
  const half = SHIP.beam / 2;
  return { id, name: s.stop.name, x: s.edge.x + s.n.x * half, z: s.edge.z + s.n.z * half, ry: Math.atan2(s.t.x, s.t.z) };
};
/** Nombre del lugar de cada parada (para "rumbo a ..."). */
const placeName: Record<string, string> = { escama: "Puerto Escama", gulls: "Isla de las Gaviotas", coral: "Atolón de Coral", faro: "Isla del Faro", tortuga: "Isla de la Tortuga", naufragio: "Islote del Naufragio" };

/** Salida y entrada de la dársena de Puerto Escama (comunes a las dos líneas): sale hacia el sur y gira al este por la
 * mitad sur de la bocana; entra por la mitad norte y gira al sur hacia el atraque. */
const BX = PORT_STOP.x, OUT = [{ x: BX, z: 45 }], IN = [{ x: 3200, z: -45 }, { x: BX, z: -45 }];

export const SHIP_LINES: ShipLine[] = [
  {
    id: "north", ship: "La Sirena", color: 0x2f6f8f, sail: 0xf3ead2, offset: 0,
    stops: [PORT_STOP, stopOf("gulls"), stopOf("coral"), stopOf("faro")],
    via: [
      [...OUT, { x: 3190, z: 45 }, { x: 3165, z: -116 }],
      [{ x: 3310, z: -116 }, { x: 3350, z: -170 }, { x: 3397.75, z: -185 }],
      [{ x: 3397.75, z: 14 }],
      [{ x: 3240, z: 14 }, ...IN],
    ],
  },
  {
    id: "south", ship: "La Estrella del Sur", color: 0x9a3b2c, sail: 0xf6e7bf, offset: 0.5,
    stops: [PORT_STOP, stopOf("tortuga"), stopOf("naufragio")],
    via: [
      [...OUT, { x: 3172, z: 45 }, { x: 3150, z: 180 }, { x: 3025.85, z: 280 }],
      [{ x: 3025.85, z: 405 }, { x: 3100, z: 405 }, { x: 3100, z: 304.6 }],
      [{ x: 3240, z: 304.6 }, ...IN],
    ],
  },
];
export const stopPlace = (id: string) => placeName[id] ?? id;

// ---- Ruta: curva por los atraques, muestreada cada STEP m de arco ----
const STEP = 0.5, RUN = 20, TURN_R = 24; // RUN: tramo recto antes y después de cada atraque; TURN_R: radio de giro
interface Built { px: Float32Array; pz: Float32Array; n: number; len: number; legs: { s0: number; len: number; t0: number; dur: number }[]; period: number }
type V = { x: number; z: number };
const fwdOf = (s: ShipStop, d: number): V => ({ x: s.x + Math.sin(s.ry) * d, z: s.z + Math.cos(s.ry) * d });
/** Tiempo de un tramo de largo L con aceleración y frenada (trapecio de velocidad). */
function legTime(L: number) {
  const v = SHIP.speed, a = SHIP.accel, da = (v * v) / (2 * a);
  return L >= 2 * da ? L / v + v / a : 2 * Math.sqrt(L / a);
}
/** Distancia recorrida a los t s de un tramo de largo L. */
function legDist(L: number, t: number) {
  const v = SHIP.speed, a = SHIP.accel, da = (v * v) / (2 * a);
  if (L < 2 * da) { const T = 2 * Math.sqrt(L / a), h = T / 2; return t < h ? 0.5 * a * t * t : L - 0.5 * a * (T - t) ** 2; }
  const ta = v / a, T = L / v + ta;
  if (t < ta) return 0.5 * a * t * t;
  if (t > T - ta) return L - 0.5 * a * (T - t) ** 2;
  return da + (t - ta) * v;
}
/**
 * Redondea las esquinas de un polígono cerrado con arcos de radio `r` (menos si los lados no dan para tanto: cada esquina
 * usa como mucho la mitad de un lado, o el lado entero si el otro extremo es recto).
 */
function fillet(c: V[], r: number): V[] {
  const n = c.length, out: V[] = [];
  const turn = (i: number) => {
    const a = c[(i - 1 + n) % n]!, b = c[i]!, d = c[(i + 1) % n]!;
    const ux = b.x - a.x, uz = b.z - a.z, vx = d.x - b.x, vz = d.z - b.z;
    return Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
  };
  for (let i = 0; i < n; i++) {
    const a = c[(i - 1 + n) % n]!, b = c[i]!, d = c[(i + 1) % n]!;
    const l1 = Math.hypot(b.x - a.x, b.z - a.z), l2 = Math.hypot(d.x - b.x, d.z - b.z);
    const ux = (b.x - a.x) / l1, uz = (b.z - a.z) / l1, vx = (d.x - b.x) / l2, vz = (d.z - b.z) / l2;
    const th = turn(i);
    if (th < 0.01) { out.push(b); continue; }
    const share = (j: number) => (turn(j) < 0.03 ? 1 : 0.5);
    const t = Math.min(r * Math.tan(th / 2), l1 * share((i - 1 + n) % n), l2 * share((i + 1) % n));
    const re = t / Math.tan(th / 2), sgn = Math.sign(ux * vz - uz * vx);
    const p0 = { x: b.x - ux * t, z: b.z - uz * t };
    const cx = p0.x - uz * re * sgn, cz = p0.z + ux * re * sgn; // centro: al lado hacia el que gira
    const a0 = Math.atan2(p0.z - cz, p0.x - cx), steps = Math.max(2, Math.ceil((th * re) / 1));
    for (let k = 0; k <= steps; k++) { const ang = a0 + sgn * th * (k / steps); out.push({ x: cx + Math.cos(ang) * re, z: cz + Math.sin(ang) * re }); }
  }
  return out;
}
/**
 * Ruta cerrada: polígono de control (tramo recto de 2·RUN m centrado en cada atraque + los puntos de paso) suavizado
 * con Chaikin (corta esquinas: curva sin rizos ni pasadas de largo) y remuestreado cada STEP m. Los puntos alineados
 * del tramo recto siguen en su recta, así que el atraque queda sobre la curva (se busca su muestra más cercana).
 */
function build(line: ShipLine): Omit<Built, "period" | "legs"> & { legLens: number[]; stopS: number[] } {
  const ctrl: V[] = [];
  line.stops.forEach((st, i) => { ctrl.push(fwdOf(st, -RUN), st, fwdOf(st, RUN), ...line.via[i]!); });
  let poly = fillet(ctrl, TURN_R);
  // empieza en el atraque de la primera parada (la muestra más cercana)
  const s0 = line.stops[0]!; let k0 = 0;
  poly.forEach((p, i) => { if (Math.hypot(p.x - s0.x, p.z - s0.z) < Math.hypot(poly[k0]!.x - s0.x, poly[k0]!.z - s0.z)) k0 = i; });
  poly = [...poly.slice(k0), ...poly.slice(0, k0), poly[k0]!];
  const xs: number[] = [poly[0]!.x], zs: number[] = [poly[0]!.z];
  let pending = 0;
  for (let i = 1; i < poly.length; i++) {
    const last = poly[i - 1]!, q = poly[i]!, d = Math.hypot(q.x - last.x, q.z - last.z);
    let used = 0;
    while (pending + d - used >= STEP) { used += STEP - pending; pending = 0; const k = used / d; xs.push(last.x + (q.x - last.x) * k); zs.push(last.z + (q.z - last.z) * k); }
    pending += d - used;
  }
  const n = xs.length;
  // posición (en muestras) de cada atraque, en orden a lo largo de la ruta
  const stopS = line.stops.map((st, i) => {
    if (i === 0) return 0;
    let best = 0, bd = Infinity;
    for (let j = 0; j < n; j++) { const d = Math.hypot(xs[j]! - st.x, zs[j]! - st.z); if (d < bd) { bd = d; best = j; } }
    return best * STEP;
  });
  const len = (n - 1) * STEP;
  const legLens = stopS.map((s, i) => (i + 1 < stopS.length ? stopS[i + 1]! : len) - s);
  return { px: Float32Array.from(xs), pz: Float32Array.from(zs), n, len, legLens, stopS };
}
const RAW = SHIP_LINES.map(build);
/** Periodo común (s): el de la línea más larga; a la más corta se le alarga la espera en sus paradas. */
export const SHIP_PERIOD = Math.ceil(Math.max(...RAW.map((r, i) => r.legLens.reduce((a, L) => a + legTime(L), 0) + DWELL * SHIP_LINES[i]!.stops.length)));
const BUILT: Built[] = RAW.map((r, i) => {
  const line = SHIP_LINES[i]!, travel = r.legLens.reduce((a, L) => a + legTime(L), 0);
  const dwell = (SHIP_PERIOD - travel) / line.stops.length;
  const legs: Built["legs"] = []; let s0 = 0, t0 = 0;
  for (const L of r.legLens) { legs.push({ s0, len: L, t0: t0 + dwell, dur: legTime(L) }); s0 += L; t0 += dwell + legTime(L); }
  void s0;
  return { ...r, legs, period: SHIP_PERIOD };
});
/** Espera (s) en cada parada de cada línea. */
export const shipDwell = (li: number) => BUILT[li]!.legs[0]!.t0;

export interface ShipPose {
  line: number; x: number; z: number; ry: number;
  /** Velocidad (m/s) y si está atracado (índice de la parada; -1 navegando). */
  speed: number; docked: number;
  /** Parada de la que salió (o en la que está) y la siguiente. */
  from: number; to: number;
  /** Segundos que faltan para zarpar (atracado) o para llegar (navegando). */
  eta: number;
}
function at(b: Built, s: number): [number, number] {
  s = ((s % b.len) + b.len) % b.len;
  const f = s / STEP, i = Math.min(b.n - 2, Math.floor(f)), k = f - i;
  return [b.px[i]! + (b.px[i + 1]! - b.px[i]!) * k, b.pz[i]! + (b.pz[i + 1]! - b.pz[i]!) * k];
}
/** Pose del barco de la línea `li` en el instante `ms` (hora del servidor). */
export function shipPose(li: number, ms: number): ShipPose {
  const b = BUILT[li]!, P = b.period;
  return shipPoseFrom(li, b, 0, ((ms / 1000 + SHIP_LINES[li]!.offset * P) % P + P) % P);
}
/** (Recorre las paradas desde la `i` con `t` s ya pasados desde que llegó a ella.) */
function shipPoseFrom(li: number, b: Built, i: number, t: number): ShipPose {
  const line = SHIP_LINES[li]!, nS = line.stops.length, dwell = b.legs[0]!.t0;
  for (; i < nS; i++) {
    const g = b.legs[i]!;
    if (t < dwell) {
      const [x, z] = at(b, g.s0), [x2, z2] = at(b, g.s0 + 3), [x1, z1] = at(b, g.s0 - 3);
      return { line: li, x, z, ry: Math.atan2(x2 - x1, z2 - z1), speed: 0, docked: i, from: i, to: (i + 1) % nS, eta: dwell - t };
    }
    t -= dwell;
    if (t < g.dur) {
      const s = g.s0 + legDist(g.len, t);
      const [x, z] = at(b, s), [x2, z2] = at(b, s + 3), [x1, z1] = at(b, s - 3);
      const v = Math.min(SHIP.speed, SHIP.accel * Math.min(t, g.dur - t));
      return { line: li, x, z, ry: Math.atan2(x2 - x1, z2 - z1), speed: v, docked: -1, from: i, to: (i + 1) % nS, eta: g.dur - t };
    }
    t -= g.dur;
  }
  return shipPoseFrom(li, b, 0, t % b.period);
}
/** Las poses de todos los barcos en `ms`. */
export function shipPoses(ms: number): ShipPose[] { return SHIP_LINES.map((_, i) => shipPose(i, ms)); }

// ---- A bordo ----
export const toLocal = (p: ShipPose, x: number, z: number): [number, number] => {
  const dx = x - p.x, dz = z - p.z, c = Math.cos(p.ry), s = Math.sin(p.ry);
  return [dx * c - dz * s, dx * s + dz * c];
};
export const toWorld = (p: ShipPose, lx: number, lz: number): [number, number] => {
  const c = Math.cos(p.ry), s = Math.sin(p.ry);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
};
/** ¿Está (x, z) sobre la cubierta de algún barco? (`m`: margen). Devuelve el índice del barco o -1. */
export function aboardShip(poses: ShipPose[], x: number, z: number, m = 0): number {
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i]!;
    if (Math.abs(x - p.x) > SHIP.len / 2 + 2 || Math.abs(z - p.z) > SHIP.len / 2 + 2) continue;
    const [lx, lz] = toLocal(p, x, z);
    // atracado, la franja entre la cubierta y el muelle (la pasarela) también cuenta: se sube y se baja sin mojarse
    if (Math.abs(lx) <= DECK.hw + m + (p.docked >= 0 ? GANGWAY : 0) && lz >= DECK.z0 - m && lz <= DECK.z1 + m) return i;
  }
  return -1;
}
/** Lleva un punto que iba sobre el barco de la pose `a` a la pose `b` (y cuánto giró). */
export function carryPoint(a: ShipPose, b: ShipPose, x: number, z: number): [number, number] {
  const [lx, lz] = toLocal(a, x, z);
  return toWorld(b, lx, lz);
}
const angDiff = (a: number, b: number) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
export const shipTurn = (a: ShipPose, b: ShipPose) => angDiff(a.ry, b.ry);
/**
 * Restricciones de quien va a bordo tras moverse (`r`: su radio): no atraviesa los palos ni la toldilla y, navegando,
 * la borda no le deja caer al mar. Atracado puede bajar a tierra por cualquier lado (al muelle o al agua).
 */
export function shipConstrain(p: ShipPose, x: number, z: number, r = 0.4): [number, number] {
  let [lx, lz] = toLocal(p, x, z);
  if (p.docked < 0) { lx = Math.max(-DECK.hw + r, Math.min(DECK.hw - r, lx)); lz = Math.max(DECK.z0 + r, Math.min(DECK.z1 - r, lz)); }
  else if (Math.abs(lx) > DECK.hw || lz > DECK.z1 || lz < DECK.z0 - 0.01) return [x, z]; // ya fuera (bajando)
  if (Math.abs(lx) < DECK.hw + r && lz < DECK.z0 + r && lz > DECK.z0 - 4) lz = DECK.z0 + r; // toldilla de popa
  for (const m of SHIP_MASTS) {
    const dx = lx - m.lx, dz = lz - m.lz, d = Math.hypot(dx, dz), min = m.r + r;
    if (d < min) { const k = d > 1e-4 ? min / d : 0; lx = m.lx + (d > 1e-4 ? dx * k : min); lz = m.lz + dz * k; }
  }
  return toWorld(p, lx, lz);
}
/** Comprobación para las pruebas: distancia mínima del casco a la costa a lo largo de la ruta (fuera de los atraques). */
export function shipRouteClearance(li: number): { min: number; x: number; z: number } {
  const b = BUILT[li]!, S = SHIP_LINES[li]!.stops;
  let best = { min: Infinity, x: 0, z: 0 };
  for (let i = 0; i < b.n; i += 4) {
    const x = b.px[i]!, z = b.pz[i]!;
    if (S.some(s => Math.hypot(x - s.x, z - s.z) < RUN + SHIP.len / 2 + 4)) continue;
    const d = seaDist(x, z);
    if (d < best.min) best = { min: d, x, z };
  }
  return best;
}
/** Puntos de la ruta (para el minimapa). */
export function shipRoute(li: number, every = 8): { x: number; z: number }[] {
  const b = BUILT[li]!, out: { x: number; z: number }[] = [];
  for (let i = 0; i < b.n; i += every) out.push({ x: b.px[i]!, z: b.pz[i]! });
  return out;
}
