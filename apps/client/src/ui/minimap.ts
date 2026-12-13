// Minimapa circular + mapa completo (tecla M). El fondo se prerenderiza una sola vez a un canvas offscreen.
// El minimapa gira 45 grados para alinearse con la cámara isométrica (offset +70,+70,+70): la "arriba" de la
// pantalla es la dirección mundo (-1,-1) y el norte (castillo, -z) queda marcado con una "N" en el borde.
import { SHIP_LINES, shipRoute } from "@mmorpg/shared";
import {
  AVENUE_W, BUILDINGS, CASTLE, CASTLE_RECT, CASTLE_TOWERS, CITY_NAME, CITY_R, FIELDS, FOUNTAIN, GATE_ANGLES, GATE_NAMES,
  GATE_TOWERS, GREAT_HALL, DRAGON_LAIR, LAKE, PLAZA_R, ROAD_W, ROCKS, STALLS, TREES, WALL_SEGMENTS, WALL_TOWERS, WINDMILLS, WORLD_HALF,
  inSafeZone, WORLD_BOUNDS, CAVERN, TUNNEL, DEEP_NAME, DEEP_HOUSES, GREAT_FORGE, HIGHLANDS_X, districtAt,
  BOCAMINA, BOCAMINA_HILL, EAST_ROAD, CASTLE_ROOMS, DEEP_STAIRS, LAVA_POOLS, CAVE_PILLARS, regionAt, type RegionId,
  ISLES, OCEAN_R, LANDS, landR, MAINLAND, CITY_STREET_DEFS, CITY_GREEN, CITY_DISTRICTS, AMPHI, QUARRY, GRAND_MARKET, ISLE_HILLS, PORT, PALACE_COLLIDERS, CAPITAL_PLAZA, SPICE_MARKET, PORT_WALL, PALACE, PORT_DECKS, PORT_HOUSES, PORT_PLAZA, PORT_NAME, ISLES_NAME, ISLE_PALMS, LIGHTHOUSE, WRECK, TRAVEL_GATES,
} from "@mmorpg/shared";

export interface MapView {
  group: { position: { x: number; z: number } };
  state: { kind: string; dead: boolean; name: string };
  heading: number; // rad, 0 = +Z
  alt?: number; // altura de vuelo
}

const S = 3; // px por unidad de mundo en el fondo prerenderizado
const PAD = 10;
const B = WORLD_BOUNDS;
/** Rectángulo del fondo prerenderizado de Valdoria (mundo + margen). */
const MX0 = B.x0 - PAD, MZ0 = B.z0 - PAD, MW = B.x1 - B.x0 + 2 * PAD, MD = B.z1 - B.z0 + 2 * PAD;
const SQ = Math.SQRT1_2;
const css = (n: number) => "#" + n.toString(16).padStart(6, "0");
const SERIF = '"Alegreya Sans", "Segoe UI", Verdana, sans-serif';

function prerender(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = MW * S; c.height = MD * S;
  const g = c.getContext("2d")!;
  g.scale(S, S); g.translate(-MX0, -MZ0);
  const HW = WORLD_HALF;
  // Fuera del mundo y hierba; las tierras altas del este, de brezo
  g.fillStyle = "#1c2417"; g.fillRect(MX0, MZ0, MW, MD);
  g.fillStyle = "#4e6c39"; g.fillRect(B.x0, B.z0, B.x1 - B.x0, B.z1 - B.z0);
  const hg = g.createLinearGradient(HIGHLANDS_X - 10, 0, HIGHLANDS_X + 40, 0); hg.addColorStop(0, "rgba(107,106,66,0)"); hg.addColorStop(1, "rgba(107,106,66,.9)");
  g.fillStyle = hg; g.fillRect(HIGHLANDS_X - 10, B.z0, B.x1 - HIGHLANDS_X + 10, B.z1 - B.z0);
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = rnd() < 0.5 ? "rgba(90,125,60,.35)" : "rgba(50,80,38,.3)";
    g.beginPath(); g.arc((rnd() * 2 - 1) * HW, (rnd() * 2 - 1) * HW, 3 + rnd() * 9, 0, 7); g.fill();
  }
  // Campos
  for (const f of FIELDS) {
    g.fillStyle = "#c9ae4b"; g.fillRect(f.x0, f.z0, f.x1 - f.x0, f.z1 - f.z0);
    g.strokeStyle = "#a58c33"; g.lineWidth = 0.7;
    for (let z = f.z0 + 2; z < f.z1; z += 3) { g.beginPath(); g.moveTo(f.x0, z); g.lineTo(f.x1, z); g.stroke(); }
    g.strokeStyle = "#5b4624"; g.lineWidth = 1; g.strokeRect(f.x0, f.z0, f.x1 - f.x0, f.z1 - f.z0);
  }
  // Lago
  const lg = g.createRadialGradient(LAKE.x, LAKE.z, 2, LAKE.x, LAKE.z, LAKE.r + 3);
  lg.addColorStop(0, "#2a6a9c"); lg.addColorStop(0.85, "#3b82b4"); lg.addColorStop(1, "#8aa86a");
  g.fillStyle = lg; g.beginPath(); g.arc(LAKE.x, LAKE.z, LAKE.r + 3, 0, 7); g.fill();
  g.strokeStyle = "#233f2a"; g.lineWidth = 0.8; g.beginPath(); g.arc(LAKE.x, LAKE.z, LAKE.r + 3, 0, 7); g.stroke();
  // Guarida del dragón: claro de tierra quemada con corro de rocas y brasas
  g.fillStyle = "#3a3229"; g.beginPath(); g.arc(DRAGON_LAIR.x, DRAGON_LAIR.z, DRAGON_LAIR.r, 0, 7); g.fill();
  g.fillStyle = "#24201c"; g.beginPath(); g.arc(DRAGON_LAIR.x, DRAGON_LAIR.z, DRAGON_LAIR.r * 0.55, 0, 7); g.fill();
  g.strokeStyle = "#b8452a"; g.lineWidth = 1.2; g.setLineDash([3, 2.5]); g.beginPath(); g.arc(DRAGON_LAIR.x, DRAGON_LAIR.z, DRAGON_LAIR.r, 0, 7); g.stroke(); g.setLineDash([]);
  // Árboles y rocas
  g.fillStyle = "#2d4b27";
  for (const t of TREES) { g.beginPath(); g.arc(t.x, t.z, 1.5 * t.s, 0, 7); g.fill(); }
  g.fillStyle = "#8a8a86";
  for (const r of ROCKS) { g.beginPath(); g.arc(r.x, r.z, 1.1 * r.s, 0, 7); g.fill(); }
  // Caminos exteriores
  g.fillStyle = "#a99366";
  g.strokeStyle = "#a99366"; g.lineWidth = ROAD_W; g.lineJoin = "round"; g.beginPath(); EAST_ROAD.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z))); g.stroke();
  g.fillRect(-HW, -ROAD_W / 2, HW - CITY_R + 4, ROAD_W);
  g.fillRect(-ROAD_W / 2, CITY_R - 4, ROAD_W, HW - CITY_R + 4);
  // Molinos
  for (const w of WINDMILLS) {
    g.fillStyle = "#8b6a45"; g.beginPath(); g.arc(w.x, w.z, 4, 0, 7); g.fill();
    g.strokeStyle = "#eadfc0"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(w.x - 7, w.z - 7); g.lineTo(w.x + 7, w.z + 7); g.moveTo(w.x + 7, w.z - 7); g.lineTo(w.x - 7, w.z + 7); g.stroke();
  }
  // Suelo de la ciudad
  g.fillStyle = "#8f8569"; g.beginPath(); g.arc(0, 0, CITY_R, 0, 7); g.fill();
  g.fillStyle = "#c4b591";
  g.fillRect(-CITY_R, -AVENUE_W / 2, 2 * CITY_R, AVENUE_W);
  g.fillRect(-AVENUE_W / 2, CASTLE_RECT.z1, AVENUE_W, CITY_R - CASTLE_RECT.z1);
  // Plaza y fuente
  g.fillStyle = "#d6c8a2"; g.beginPath(); g.arc(0, 0, PLAZA_R, 0, 7); g.fill();
  g.strokeStyle = "#8c7a50"; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, PLAZA_R, 0, 7); g.stroke();
  g.fillStyle = "#4f93bd"; g.beginPath(); g.arc(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.r + 1, 0, 7); g.fill();
  g.strokeStyle = "#e8e2d0"; g.lineWidth = 1; g.stroke();
  for (const st of STALLS) { g.fillStyle = css(st.color); g.beginPath(); g.arc(st.x, st.z, 1.7, 0, 7); g.fill(); }
  // Edificios
  for (const b of BUILDINGS) {
    const sp = b.kind !== "house";
    g.fillStyle = css(b.roof); g.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d);
    g.lineWidth = sp ? 0.9 : 0.45; g.strokeStyle = sp ? "#f0cf6a" : "rgba(30,15,5,.65)";
    g.strokeRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d);
    if (!sp) { g.strokeStyle = "rgba(255,255,255,.18)"; g.lineWidth = 0.35; g.beginPath(); g.moveTo(b.x - b.w / 2, b.z); g.lineTo(b.x + b.w / 2, b.z); g.stroke(); }
  }
  // Castillo
  const { x0, x1, z0, z1 } = CASTLE_RECT;
  g.fillStyle = "#9b9479"; g.fillRect(x0, z0, x1 - x0, z1 - z0);
  g.fillStyle = "#c4b591"; g.fillRect(-CASTLE.gateHalf, z1 - 3, 2 * CASTLE.gateHalf, 8);
  g.strokeStyle = "#4a4850"; g.lineWidth = CASTLE.wallT + 1;
  g.beginPath();
  g.moveTo(-CASTLE.gateHalf, z1); g.lineTo(x0, z1); g.lineTo(x0, z0); g.lineTo(x1, z0); g.lineTo(x1, z1); g.lineTo(CASTLE.gateHalf, z1);
  g.stroke();
  g.fillStyle = "#55535e"; g.fillRect(GREAT_HALL.x - GREAT_HALL.w / 2, GREAT_HALL.z - GREAT_HALL.d / 2, GREAT_HALL.w, GREAT_HALL.d);
  g.strokeStyle = "#e0c36a"; g.lineWidth = 0.7; g.strokeRect(GREAT_HALL.x - GREAT_HALL.w / 2, GREAT_HALL.z - GREAT_HALL.d / 2, GREAT_HALL.w, GREAT_HALL.d);
  for (const t of CASTLE_TOWERS) { g.fillStyle = css(t.roof); g.beginPath(); g.arc(t.x, t.z, t.r + 0.6, 0, 7); g.fill(); g.strokeStyle = "#1c1c22"; g.lineWidth = 0.6; g.stroke(); }
  // Muralla
  g.fillStyle = "#46423c";
  for (const w of WALL_SEGMENTS) { g.save(); g.translate(w.x, w.z); g.rotate(w.a); g.fillRect(-2.4, -2.3, 4.8, 4.6); g.restore(); }
  for (const t of [...WALL_TOWERS, ...GATE_TOWERS]) {
    g.fillStyle = "#6b6e76"; g.beginPath(); g.arc(t.x, t.z, t.r + 0.6, 0, 7); g.fill();
    g.fillStyle = css(t.roof); g.beginPath(); g.arc(t.x, t.z, t.r * 0.62, 0, 7); g.fill();
    g.strokeStyle = "#17171b"; g.lineWidth = 0.6; g.beginPath(); g.arc(t.x, t.z, t.r + 0.6, 0, 7); g.stroke();
  }
  // Marca de las puertas
  for (const a of GATE_ANGLES) {
    g.fillStyle = "#f0cf6a"; g.strokeStyle = "#3a2a10"; g.lineWidth = 0.6;
    g.beginPath(); g.arc(Math.cos(a) * CITY_R, Math.sin(a) * CITY_R, 2.6, 0, 7); g.fill(); g.stroke();
  }
  // Bocamina de Forjahonda: el risco y la boca
  g.fillStyle = "#6e665a"; g.beginPath(); g.arc(BOCAMINA_HILL.x, BOCAMINA_HILL.z, BOCAMINA.r, 0, 7); g.fill();
  g.strokeStyle = "#3a352e"; g.lineWidth = 1; g.stroke();
  g.fillStyle = "#1a1410"; g.beginPath(); g.arc(BOCAMINA.x - Math.sin(BOCAMINA.ry) * 1.5, BOCAMINA.z - Math.cos(BOCAMINA.ry) * 1.5, 3.2, 0, 7); g.fill();
  g.strokeStyle = "#d8742a"; g.lineWidth = 1.2; g.stroke();
  // Salas del castillo (Sala de los Portales y Biblioteca Real) y los portales
  for (const r of CASTLE_ROOMS) { g.fillStyle = css(r.roofColor); g.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0); g.strokeStyle = "#e0c36a"; g.lineWidth = 0.7; g.strokeRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0); }
  portalsOn(g);
  // Borde del mundo
  g.strokeStyle = "#caa24a"; g.lineWidth = 1.5; g.strokeRect(B.x0, B.z0, B.x1 - B.x0, B.z1 - B.z0);
  return c;
}

/** Forjahonda (bajo tierra): la galería con su escalera y la caverna. */
const DX0 = TUNNEL.x0 - 8, DZ0 = CAVERN.z - CAVERN.r - 8, DW = CAVERN.x + CAVERN.r + 8 - DX0, DD = 2 * CAVERN.r + 16;
function prerenderDeep(): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = DW * S; c.height = DD * S;
  const g = c.getContext("2d")!; g.scale(S, S); g.translate(-DX0, -DZ0);
  g.fillStyle = "#1a1612"; g.fillRect(DX0, DZ0, DW, DD);
  g.fillStyle = "#4d4741"; g.beginPath(); g.arc(CAVERN.x, CAVERN.z, CAVERN.r, 0, 7); g.fill();
  g.fillRect(TUNNEL.x0, CAVERN.z - TUNNEL.hw, TUNNEL.x1 - TUNNEL.x0 + 4, 2 * TUNNEL.hw);
  g.fillStyle = "#7a7064"; for (let i = 0; i < 10; i++) g.fillRect(DEEP_STAIRS.x0 + i * (DEEP_STAIRS.len / 10), CAVERN.z - TUNNEL.hw, DEEP_STAIRS.len / 10 - 0.3, 2 * TUNNEL.hw);
  g.fillStyle = "#77706a"; for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { g.save(); g.translate(CAVERN.x, CAVERN.z); g.rotate(a); g.fillRect(8, -3.5, CAVERN.r - 9, 7); g.restore(); }
  g.strokeStyle = "#d8742a"; g.lineWidth = 1.4; g.beginPath(); g.arc(CAVERN.x, CAVERN.z, CAVERN.r, 0, 7); g.stroke();
  for (const h of DEEP_HOUSES) { g.save(); g.translate(h.x, h.z); g.rotate(-h.ry); g.fillStyle = h.tower ? "#8a7a6a" : "#6f655a"; g.fillRect(-h.w / 2, -h.d / 2, h.w, h.d); g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 0.4; g.strokeRect(-h.w / 2, -h.d / 2, h.w, h.d); g.restore(); }
  g.fillStyle = "#3a332c"; for (const p of CAVE_PILLARS) { g.beginPath(); g.arc(p.x, p.z, p.r, 0, 7); g.fill(); }
  g.fillStyle = "#ff6a1a"; for (const p of LAVA_POOLS) { g.beginPath(); g.arc(p.x, p.z, p.r, 0, 7); g.fill(); }
  g.fillStyle = "#ff8a2a"; g.beginPath(); g.arc(GREAT_FORGE.x, GREAT_FORGE.z, GREAT_FORGE.r, 0, 7); g.fill();
  g.strokeStyle = "#ffd27a"; g.lineWidth = 1; g.stroke();
  portalsOn(g);
  return c;
}
/** Aldamar: el mar, las tierras con su playa, Puerto Escama, el faro y el pecio. */
const IX0 = ISLES.x - OCEAN_R - 20, IZ0 = ISLES.z - OCEAN_R - 20, IW = 2 * OCEAN_R + 40, ID = IW, IS = 1.2; // menos px por metro: es grande
function prerenderIsles(): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = Math.round(IW * IS); c.height = Math.round(ID * IS);
  const g = c.getContext("2d")!; g.scale(IS, IS); g.translate(-IX0, -IZ0);
  const sea = g.createRadialGradient(ISLES.x, ISLES.z, 50, ISLES.x, ISLES.z, OCEAN_R + 20);
  sea.addColorStop(0, "#2f86b8"); sea.addColorStop(0.85, "#1d5f94"); sea.addColorStop(1, "#123e6a");
  g.fillStyle = "#0d2c4f"; g.fillRect(IX0, IZ0, IW, ID);
  g.fillStyle = sea; g.beginPath(); g.arc(ISLES.x, ISLES.z, OCEAN_R, 0, 7); g.fill();
  g.strokeStyle = "rgba(220,240,255,.5)"; g.setLineDash([6, 5]); g.lineWidth = 2; g.stroke(); g.setLineDash([]);
  const shape = (off: number) => { for (const l of LANDS) { g.beginPath(); for (let i = 0; i <= 128; i++) { const a = (i / 128) * Math.PI * 2, r = landR(l, a) + off; const x = l.x + Math.cos(a) * r, z = l.z + Math.sin(a) * r; if (i) g.lineTo(x, z); else g.moveTo(x, z); } g.fill(); } };
  g.fillStyle = "#5cc6c4"; shape(7); // aguas someras
  g.fillStyle = "#d9c793"; shape(0); // playa
  g.fillStyle = "#5f8a46"; shape(-9); // prado
  g.fillStyle = "#2d4b27"; for (const t of TREES) if (t.x > IX0) { g.beginPath(); g.arc(t.x, t.z, 2 * t.s, 0, 7); g.fill(); }
  // la ciudad entera: suelo, patios y parques, calles y paseo marítimo (las casas y el núcleo viejo se dibujan encima)
  g.fillStyle = "#dcc59d"; g.beginPath(); for (let i = 0; i <= 128; i++) { const a = (i / 128) * Math.PI * 2, r = landR(MAINLAND, a) - 12; const x = MAINLAND.x + Math.cos(a) * r, z = MAINLAND.z + Math.sin(a) * r; if (i) g.lineTo(x, z); else g.moveTo(x, z); } g.fill();
  g.fillStyle = "#6fae52"; for (const q of CITY_GREEN) g.fillRect(q.x0, q.z0, q.x1 - q.x0, q.z1 - q.z0);
  g.fillStyle = "#c99b78"; g.fillRect(GRAND_MARKET.x0, GRAND_MARKET.z0, GRAND_MARKET.x1 - GRAND_MARKET.x0, GRAND_MARKET.z1 - GRAND_MARKET.z0);
  g.fillStyle = "#b8aa92"; g.beginPath(); g.arc(QUARRY.x, QUARRY.z, QUARRY.r, 0, 7); g.fill();
  g.fillStyle = "#e8d9b8"; g.beginPath(); g.arc(AMPHI.x, AMPHI.z, AMPHI.r, 0, 7); g.fill(); g.strokeStyle = "#a88a5c"; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = "#4e8f38"; for (const h of ISLE_HILLS) { g.beginPath(); g.arc(h.x, h.z, h.r, 0, 7); g.fill(); }
  g.lineCap = "round"; g.lineJoin = "round";
  for (const d of CITY_STREET_DEFS) { g.strokeStyle = d.kind === "ring" ? "#f4e4c8" : "#efd9b8"; g.lineWidth = d.w; g.beginPath(); d.pts.forEach((p, k) => (k ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z))); g.stroke(); }
  g.lineCap = "butt";
  // capital: suelo de la ciudad dentro de la muralla, Paseo de las Palmeras, plaza de las Buganvillas, mercado, palacio y muralla
  g.fillStyle = "#dfc59c"; g.fillRect(PORT.x - 142, -50, 131, 100);
  g.fillStyle = "#e8cdb0"; g.fillRect(PORT.x - 142, -4.5, 130, 9);
  g.fillStyle = "#b9b2a2"; g.beginPath(); g.arc(PORT_PLAZA.x, PORT_PLAZA.z, PORT_PLAZA.r, 0, 7); g.fill();
  g.fillStyle = "#e0b88f"; g.beginPath(); g.arc(CAPITAL_PLAZA.x, CAPITAL_PLAZA.z, CAPITAL_PLAZA.r, 0, 7); g.fill();
  g.fillStyle = "#35c9d8"; g.beginPath(); g.arc(CAPITAL_PLAZA.x, CAPITAL_PLAZA.z, 4.4, 0, 7); g.fill();
  g.fillStyle = "#c99b78"; g.fillRect(SPICE_MARKET.x0, SPICE_MARKET.z0, SPICE_MARKET.x1 - SPICE_MARKET.x0, SPICE_MARKET.z1 - SPICE_MARKET.z0);
  g.fillStyle = "#fff0d6"; for (const b of PALACE_COLLIDERS) g.fillRect(b.x - b.hw, b.z - b.hd, b.hw * 2, b.hd * 2);
  g.fillStyle = "#16b3a6"; g.beginPath(); g.arc(PALACE.x, PALACE.z - 3.5, 5.7, 0, 7); g.fill();
  g.strokeStyle = "#a88a5c"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(PORT_WALL.x, -PORT_WALL.z); g.lineTo(PORT_WALL.x, PORT_WALL.z); g.moveTo(PORT_WALL.x, -PORT_WALL.z); g.lineTo(PORT_WALL.xEnd, -PORT_WALL.z); g.moveTo(PORT_WALL.x, PORT_WALL.z); g.lineTo(PORT_WALL.xEnd, PORT_WALL.z); g.stroke();
  g.fillStyle = "#8a6a46"; for (const r of PORT_DECKS) g.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);
  for (const h of PORT_HOUSES) { const sw = Math.abs(Math.sin(h.ry)) > 0.5; const w = sw ? h.d : h.w, d = sw ? h.w : h.d; g.fillStyle = css(h.roof); g.fillRect(h.x - w / 2, h.z - d / 2, w, d); }
  g.fillStyle = "#3f7a3a"; for (const p of ISLE_PALMS) { g.beginPath(); g.arc(p.x, p.z, 1.6, 0, 7); g.fill(); }
  g.fillStyle = "#f2eee4"; g.beginPath(); g.arc(LIGHTHOUSE.x, LIGHTHOUSE.z, 4, 0, 7); g.fill(); g.strokeStyle = "#b3332e"; g.lineWidth = 2; g.stroke();
  g.fillStyle = "#4a3320"; g.save(); g.translate(WRECK.x, WRECK.z); g.rotate(-WRECK.ry); g.fillRect(-WRECK.len / 2, -WRECK.w / 2, WRECK.len, WRECK.w); g.restore();
  // rutas de los barcos de línea (punteadas, del color de cada línea)
  SHIP_LINES.forEach((l, i) => {
    const pts = shipRoute(i, 6); g.strokeStyle = i ? "#ffd2b0" : "#dff4ff"; g.globalAlpha = 0.75; g.lineWidth = 2; g.setLineDash([6, 5]);
    g.beginPath(); pts.forEach((p, k) => (k ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z))); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  });
  portalsOn(g);
  return c;
}
function portalsOn(g: CanvasRenderingContext2D) {
  for (const p of TRAVEL_GATES) { g.fillStyle = css(p.color); g.beginPath(); g.arc(p.x, p.z, 1.6, 0, 7); g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 0.6; g.stroke(); }
}

interface Label { text: string; x: number; z: number; big?: boolean; dy?: number; lair?: boolean }
const SHORT: Record<string, string> = { cathedral: "Catedral", guild: "Gremio", market: "Mercado", tavern: "Taberna", forge: "Herrería", bank: "Banco" };
const LABELS: Label[] = [
  ...GATE_ANGLES.map((a, i) => ({ text: GATE_NAMES[i]!, x: Math.cos(a) * CITY_R, z: Math.sin(a) * CITY_R })),
  { text: "Castillo", x: 0, z: -66, big: true },
  { text: "Lago", x: LAKE.x, z: LAKE.z },
  { text: "Guarida del dragón", x: DRAGON_LAIR.x, z: DRAGON_LAIR.z, dy: 0, lair: true },
  { text: "Bocamina", x: BOCAMINA.x, z: BOCAMINA.z + 12 },
  { text: "Cumbres de Hierro", x: 280, z: -30 },
];
const DEEP_LABELS: Label[] = [
  { text: "Gran Forja", x: GREAT_FORGE.x, z: GREAT_FORGE.z - 10, big: true },
  { text: "Escalera", x: DEEP_STAIRS.x0 + DEEP_STAIRS.len / 2, z: CAVERN.z - 9 },
  { text: "Mina", x: CAVERN.x + CAVERN.r - 6, z: CAVERN.z - 9 },
];
const ISLE_LABELS: Label[] = [
  { text: PORT_NAME, x: PORT_PLAZA.x + 10, z: -30, big: true },
  ...LANDS.slice(1).map(l => ({ text: l.name, x: l.x, z: l.z - l.r - 10 })),
  { text: LANDS[0]!.name, x: LANDS[0]!.x - 40, z: LANDS[0]!.z, big: true },
];
/** Rótulos de la capital: solo en el minimapa de cerca (en el mapa grande se amontonarían con el nombre del puerto). */
const CITY_LABELS: Label[] = [
  { text: "Palacio del Almirante", x: PALACE.x, z: PALACE.z - 8 },
  { text: "Mercado de las Especias", x: (SPICE_MARKET.x0 + SPICE_MARKET.x1) / 2, z: 19 },
  ...CITY_DISTRICTS.map(d => ({ text: d.name, x: d.x, z: d.z })),
];
const BIG_LABELS: Label[] = [
  ...LABELS,
  ...BUILDINGS.filter(b => b.kind !== "house").map(b => ({ text: SHORT[b.kind] ?? b.name, x: b.x, z: b.z, dy: b.kind === "cathedral" ? -24 : 0 })),
  { text: "Plaza", x: 0, z: 0 },
  ...FIELDS.map(f => ({ text: "Campos", x: (f.x0 + f.x1) / 2, z: (f.z0 + f.z1) / 2 })),
  ...CASTLE_ROOMS.map(r => ({ text: r.id === "portals" ? "Portales" : "Biblioteca", x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 })),
];
/** Lo que hace falta para dibujar una región: su fondo (se pinta la primera vez que se entra), rectángulo y rótulos. */
interface RegionMap { off: HTMLCanvasElement | null; make: () => HTMLCanvasElement; MX0: number; MZ0: number; MW: number; MD: number; labels: Label[]; big: Label[]; title: string }
const REGIONS: Record<RegionId, RegionMap> = {
  valdoria: { off: null, make: prerender, MX0, MZ0, MW, MD, labels: LABELS, big: BIG_LABELS, title: CITY_NAME },
  deep: { off: null, make: prerenderDeep, MX0: DX0, MZ0: DZ0, MW: DW, MD: DD, labels: DEEP_LABELS, big: DEEP_LABELS, title: DEEP_NAME },
  isles: { off: null, make: prerenderIsles, MX0: IX0, MZ0: IZ0, MW: IW, MD: ID, labels: [...ISLE_LABELS, ...CITY_LABELS], big: ISLE_LABELS, title: ISLES_NAME },
};

function drawLabel(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color = "#fff6dc") {
  g.font = `bold ${size}px ${SERIF}`; g.textAlign = "center"; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = Math.max(3, size / 3); g.strokeStyle = "rgba(17,26,41,.94)"; g.strokeText(text, x, y);
  g.fillStyle = color; g.fillText(text, x, y);
}
function arrow(g: CanvasRenderingContext2D, x: number, y: number, ang: number, k: number) {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.beginPath(); g.moveTo(8 * k, 0); g.lineTo(-5.5 * k, 5.5 * k); g.lineTo(-2.5 * k, 0); g.lineTo(-5.5 * k, -5.5 * k); g.closePath();
  g.fillStyle = "#3d8bff"; g.strokeStyle = "#ffffff"; g.lineWidth = 1.6 * k; g.lineJoin = "round"; g.stroke(); g.fill();
  g.restore();
}

/** Rombo dorado: destino de la misión. */
function goalMark(g: CanvasRenderingContext2D, x: number, y: number, k: number) {
  g.save(); g.translate(x, y); g.rotate(Math.PI / 4);
  g.fillStyle = "#e2b23f"; g.strokeStyle = "#111a29"; g.lineWidth = 2 * k; g.fillRect(-5 * k, -5 * k, 10 * k, 10 * k); g.strokeRect(-5 * k, -5 * k, 10 * k, 10 * k);
  g.restore();
}

export function createMinimap() {
  let goal: { x: number; z: number } | null = null;
  let shipMarks: { x: number; z: number; ry: number; color: number }[] = [];
  /** Barquito: casco apuntando a su rumbo (ángulo de pantalla `a`). */
  const shipMark = (gg: CanvasRenderingContext2D, x: number, y: number, a: number, k: number, color: number) => {
    gg.save(); gg.translate(x, y); gg.rotate(a); gg.beginPath(); gg.moveTo(7 * k, 0); gg.lineTo(-5 * k, -3.5 * k); gg.lineTo(-5 * k, 3.5 * k); gg.closePath();
    gg.fillStyle = css(color); gg.fill(); gg.lineWidth = 1.3 * k; gg.strokeStyle = "#fff6dc"; gg.stroke(); gg.restore();
  };
  let nodes: { x: number; z: number }[] = []; // recursos de tu oficio
  let offers: { x: number; z: number }[] = []; // NPC con una misión que puedes aceptar
  const offerMark = (c: CanvasRenderingContext2D, x: number, y: number, s: number) => {
    c.beginPath(); c.arc(x, y, s, 0, 7); c.fillStyle = "#e2b23f"; c.fill(); c.lineWidth = 1.2; c.strokeStyle = "#111a29"; c.stroke();
    c.fillStyle = "#111a29"; c.font = `900 ${s * 1.5}px ${SERIF}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("!", x, y + s * 0.08);
  };
  const nodeMark = (c: CanvasRenderingContext2D, x: number, y: number, s: number) => {
    c.beginPath(); c.moveTo(x, y - s); c.lineTo(x + s, y); c.lineTo(x, y + s); c.lineTo(x - s, y); c.closePath();
    c.fillStyle = "#6fd08a"; c.fill(); c.lineWidth = 1; c.strokeStyle = "rgba(0,0,0,.8)"; c.stroke();
  };
  const el = (id: string) => document.getElementById(id)!;
  const mmCanvas = el("mm-canvas") as HTMLCanvasElement, bmCanvas = el("bm-canvas") as HTMLCanvasElement;
  const zoneEl = el("mm-zone"), coordEl = el("mm-coords"), bigEl = el("bigmap"), cityEl = el("mm-city");
  cityEl.textContent = CITY_NAME;
  el("bm-title").textContent = CITY_NAME;
  let rg = REGIONS.valdoria;
  const offOf = (r: RegionMap) => (r.off ??= r.make());
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const SIZE = 184, R = SIZE / 2;
  mmCanvas.width = mmCanvas.height = SIZE * dpr;
  const g = mmCanvas.getContext("2d")!;
  const gb = bmCanvas.getContext("2d")!;
  const ZOOMS = [1.1, 1.7, 2.6]; let zi = 1;
  mmCanvas.addEventListener("click", () => { zi = (zi + 1) % ZOOMS.length; });
  let bigOpen = false, lastSafe: boolean | null = null, lastCoord = "", seenMe = false;
  // Precalentar los fondos mientras se está en la pantalla de conexión: el primer fotograma dentro
  // del juego no paga la pintura del mapa. Aldamar y Forjahonda, solo si aún no has entrado (si no,
  // se pintarán la primera vez que viajes allí, dentro del fundido del portal).
  setTimeout(() => offOf(REGIONS.valdoria), 60);
  const warmRest = () => { if (seenMe) return; offOf(REGIONS.deep); offOf(REGIONS.isles); };
  setTimeout(warmRest, 2600);
  setTimeout(() => { if (!seenMe) warmRest(); }, 12000);

  function sizeBig() { // mismo aspecto que el mundo (más ancho que alto)
    const w = Math.max(320, Math.min(innerWidth - 60, (innerHeight - 150) * (rg.MW / rg.MD), 1300)), h = w * (rg.MD / rg.MW);
    bmCanvas.style.width = w + "px"; bmCanvas.style.height = h + "px";
    bmCanvas.width = Math.round(w * dpr); bmCanvas.height = Math.round(h * dpr);
  }
  addEventListener("resize", () => { if (bigOpen) sizeBig(); });
  addEventListener("keydown", ev => {
    if (document.activeElement instanceof HTMLInputElement) return;
    if (ev.key === "m" || ev.key === "M") { bigOpen = !bigOpen; bigEl.style.display = bigOpen ? "flex" : "none"; if (bigOpen) sizeBig(); }
    else if (ev.key === "Escape" && bigOpen) { bigOpen = false; bigEl.style.display = "none"; }
  });

  function drawMini(mx: number, mz: number, heading: number, views: Iterable<MapView>, meView: MapView | undefined) {
    const z = ZOOMS[zi]!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, SIZE, SIZE);
    g.save();
    g.beginPath(); g.arc(R, R, R - 1, 0, 7); g.clip();
    g.fillStyle = "#1d2a3f"; g.fillRect(0, 0, SIZE, SIZE);
    g.translate(R, R); g.rotate(Math.PI / 4); g.scale(z, z); g.translate(-mx, -mz);
    g.imageSmoothingEnabled = true;
    g.drawImage(offOf(rg), rg.MX0, rg.MZ0, rg.MW, rg.MD);
    g.restore();
    g.save();
    g.beginPath(); g.arc(R, R, R - 1, 0, 7); g.clip();
    const sx = (x: number, zz: number) => R + z * ((x - mx) - (zz - mz)) * SQ;
    const sy = (x: number, zz: number) => R + z * ((x - mx) + (zz - mz)) * SQ;
    for (const l of rg.labels) {
      const x = sx(l.x, l.z), y = sy(l.x, l.z);
      if (Math.hypot(x - R, y - R) < R - 8) drawLabel(g, l.text, x, y - (l.big ? 0 : 9), l.big ? 11 : 9.5, l.big ? "#ffe9a0" : l.lair ? "#ff9c6b" : "#fff6dc");
    }
    for (const v of views) {
      if (v === meView || v.state.dead) continue;
      const x = sx(v.group.position.x, v.group.position.z), y = sy(v.group.position.x, v.group.position.z);
      if (Math.hypot(x - R, y - R) > R - 4) continue;
      const wolf = v.state.kind === "mob" || v.state.kind === "boss", big = v.state.kind === "boss";
      g.beginPath(); g.arc(x, y, big ? 5.5 : wolf ? 3 : 3.4, 0, 7);
      g.fillStyle = wolf ? "#e53935" : "#f4e7a8"; g.fill(); g.lineWidth = 1.2; g.strokeStyle = "rgba(0,0,0,.85)"; g.stroke();
    }
    if (rg === REGIONS.isles) for (const b of shipMarks) {
      const x = sx(b.x, b.z), y = sy(b.x, b.z), fx = Math.sin(b.ry), fz = Math.cos(b.ry);
      if (Math.hypot(x - R, y - R) < R - 6) shipMark(g, x, y, Math.atan2((fx + fz) * SQ, (fx - fz) * SQ), 1, b.color);
    }
    for (const n of nodes) { const x = sx(n.x, n.z), y = sy(n.x, n.z); if (Math.hypot(x - R, y - R) < R - 6) nodeMark(g, x, y, 3.2); }
    for (const n of offers) { const x = sx(n.x, n.z), y = sy(n.x, n.z); if (Math.hypot(x - R, y - R) < R - 6) offerMark(g, x, y, 4.2); }
    if (goal) { // fuera del disco se queda pegado al borde, en su dirección
      let x = sx(goal.x, goal.z), y = sy(goal.x, goal.z); const dd = Math.hypot(x - R, y - R), lim = R - 10;
      if (dd > lim) { x = R + ((x - R) / dd) * lim; y = R + ((y - R) / dd) * lim; }
      goalMark(g, x, y, 1);
    }
    arrow(g, R, R, Math.atan2((Math.sin(heading) + Math.cos(heading)) * SQ, (Math.sin(heading) - Math.cos(heading)) * SQ), 1);
    g.restore();
    // N hacia el norte del mundo (-z): arriba a la derecha
    const nx = R + (R - 11) * SQ, ny = R - (R - 11) * SQ;
    g.beginPath(); g.arc(nx, ny, 8, 0, 7); g.fillStyle = "#e2b23f"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#1d2a3f"; g.stroke();
    g.font = `800 11px ${SERIF}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#1d2a3f"; g.fillText("N", nx, ny + 0.5);
  }

  function drawBig(mx: number, mz: number, heading: number, views: Iterable<MapView>, meView: MapView | undefined) {
    const W = bmCanvas.width, k = W / rg.MW, d = dpr;
    gb.setTransform(1, 0, 0, 1, 0, 0);
    gb.imageSmoothingEnabled = true;
    gb.drawImage(offOf(rg), 0, 0, W, bmCanvas.height);
    const px = (x: number) => (x - rg.MX0) * k, pz = (zz: number) => (zz - rg.MZ0) * k;
    for (const l of rg.big) drawLabel(gb, l.text, px(l.x), pz(l.z) + (l.dy ?? 0) * d - (rg.labels.includes(l) && !l.big ? 11 * d : 0), (l.big ? 15 : 11.5) * d, l.big ? "#ffe9a0" : l.lair ? "#ff9c6b" : "#fff6dc");
    for (const v of views) {
      if (v === meView || v.state.dead) continue;
      const wolf = v.state.kind === "mob" || v.state.kind === "boss";
      gb.beginPath(); gb.arc(px(v.group.position.x), pz(v.group.position.z), (v.state.kind === "boss" ? 7 : wolf ? 3.2 : 4) * d, 0, 7);
      gb.fillStyle = wolf ? "#e53935" : "#f4e7a8"; gb.fill(); gb.lineWidth = 1.3 * d; gb.strokeStyle = "rgba(0,0,0,.85)"; gb.stroke();
    }
    if (rg === REGIONS.isles) for (const b of shipMarks) shipMark(gb, px(b.x), pz(b.z), Math.atan2(Math.cos(b.ry), Math.sin(b.ry)), 1.5 * d, b.color);
    for (const n of nodes) nodeMark(gb, px(n.x), pz(n.z), 4 * d);
    for (const n of offers) offerMark(gb, px(n.x), pz(n.z), 5 * d);
    if (goal) goalMark(gb, px(goal.x), pz(goal.z), 1.4 * d);
    arrow(gb, px(mx), pz(mz), Math.atan2(Math.cos(heading), Math.sin(heading)), 1.5 * d);
    // Brújula
    const cx = W - 30 * d, cy = 34 * d;
    gb.beginPath(); gb.arc(cx, cy, 16 * d, 0, 7); gb.fillStyle = "#e2b23f"; gb.fill(); gb.lineWidth = 2 * d; gb.strokeStyle = "#1d2a3f"; gb.stroke();
    gb.font = `800 ${17 * d}px ${SERIF}`; gb.textAlign = "center"; gb.textBaseline = "middle"; gb.fillStyle = "#1d2a3f"; gb.fillText("N", cx, cy + d);
  }

  return {
    /** Destino de la misión en curso (null: ninguno). */
    setGoal(p: { x: number; z: number } | null) { goal = p; },
    /** Barcos de línea (posición, rumbo y color de su línea). */
    setShips(list: { x: number; z: number; ry: number; color: number }[]) { shipMarks = list; },
    /** Recursos de tu oficio que están disponibles (rombos verdes). */
    setNodes(list: { x: number; z: number }[]) { nodes = list; },
    /** NPC con una misión secundaria que ya puedes aceptar ("!" dorado). */
    setOffers(list: { x: number; z: number }[]) { offers = list; },
    update(me: MapView | undefined, views: Iterable<MapView>) {
      if (!me) return;
      seenMe = true;
      const mx = me.group.position.x, mz = me.group.position.z;
      const safe = inSafeZone(mx, mz);
      const reg = REGIONS[regionAt(mx)];
      if (reg !== rg) { rg = reg; el("bm-title").textContent = rg.title; if (bigOpen) sizeBig(); }
      const city = rg !== REGIONS.valdoria ? (districtAt(mx, mz) === "port" ? PORT_NAME : rg.title) : mx > HIGHLANDS_X ? DEEP_NAME : CITY_NAME;
      if (cityEl.textContent !== city) cityEl.textContent = city;
      if (safe !== lastSafe) {
        lastSafe = safe; zoneEl.textContent = safe ? "Zona segura" : "Zona salvaje";
        zoneEl.className = safe ? "safe" : "wild";
      }
      const c = `${Math.round(mx)}, ${Math.round(mz)}` + ((me.alt ?? 0) > 1 ? `   altura ${Math.round(me.alt!)} m` : "");
      if (c !== lastCoord) { lastCoord = c; coordEl.textContent = c; }
      drawMini(mx, mz, me.heading, views, me);
      if (bigOpen) drawBig(mx, mz, me.heading, views, me);
    },
  };
}
