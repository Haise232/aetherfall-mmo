import * as THREE from "three";
import { holeable } from "./stencil";
import { snowable } from "./snowCover";
import {
  CYPRESSES, FARMS, ISLE_HILLS, ISLE_PATHS, ISLE_PATH_W, MENHIRS, OLIVE_TREES, TEMPLE, TEMPLE_ALTAR, TEMPLE_COLUMNS, VINEYARD, WATCHTOWER, WINDMILL, HAMLET,
} from "@mmorpg/shared";
import { Merge, WARM, archGeo, hash2, hipGeo, noiseTexture, rng } from "./kit";

// El interior del continente de Aldamar (datos en shared/isles.ts; colisiones en shared/world.ts): colinas y el Monte Vigía,
// aldea del Olivar (casas de labor, molino, olivar, viñedo), ruinas del Templo del Mar, círculo de menhires, atalaya,
// cipreses y los caminos de tierra. Todo con la misma posición que su colisión. Merge o InstancedMesh; sin luces reales.

export interface IsleLand { update(t: number, focus: { x: number; z: number }): void }

function mergePos(parts: THREE.BufferGeometry[]) {
  const flat = parts.map(g => (g.index ? g.toNonIndexed() : g));
  const n = flat.reduce((a, g) => a + g.attributes.position!.count, 0), pos = new Float32Array(n * 3); let o = 0;
  for (const g of flat) { pos.set(g.attributes.position!.array as Float32Array, o); o += g.attributes.position!.count * 3; g.dispose(); }
  const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.computeVertexNormals();
  return out;
}

export function buildIsleLand(root: THREE.Group): IsleLand {
  const M = new Merge(), glow = new Merge(), r = rng(9090);
  const at = (x: number, z: number) => { M.at(x, z); glow.at(x, z); };

  // ---------------------------------------------------------------- caminos de tierra (cintas sobre el suelo)
  {
    const pos: number[] = [], uv: number[] = [];
    const quad = (ax: number, az: number, bx: number, bz: number, w: number, v0: number) => {
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), nx = (-dz / L) * w / 2, nz = (dx / L) * w / 2, u0 = v0, u1 = v0 + L / 3;
      pos.push(ax - nx, 0, az - nz, bx - nx, 0, bz - nz, bx + nx, 0, bz + nz, ax - nx, 0, az - nz, bx + nx, 0, bz + nz, ax + nx, 0, az + nz);
      uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
      return u1;
    };
    const build = (w: number, color: number, y: number, opacity: number, off: number) => {
      pos.length = 0; uv.length = 0;
      for (const pl of ISLE_PATHS) {
        let u = 0;
        for (let i = 0; i < pl.length - 1; i++) {
          const a = pl[i]!, b = pl[i + 1]!; u = quad(a.x, a.z, b.x, b.z, w, u);
          for (const q of i === 0 ? [a, b] : [b]) { // disco en cada unión: sin huecos en las esquinas
            const c0 = pos.length / 3, n = 10;
            for (let k = 0; k < n; k++) { const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2; pos.push(q.x, 0, q.z, q.x + Math.cos(a0) * w / 2, 0, q.z + Math.sin(a0) * w / 2, q.x + Math.cos(a1) * w / 2, 0, q.z + Math.sin(a1) * w / 2); uv.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5); }
            void c0;
          }
        }
      }
      for (let i = 0; i < pos.length; i += 9) { // cara hacia arriba: si el triángulo sale al revés, se invierte
        const ux = pos[i + 3]! - pos[i]!, uz = pos[i + 5]! - pos[i + 2]!, vx = pos[i + 6]! - pos[i]!, vz = pos[i + 8]! - pos[i + 2]!;
        if (uz * vx - ux * vz > 0) continue; // normal.y = uz·vx − ux·vz; > 0 = mira hacia arriba
        for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]!; pos[i + 3 + k] = pos[i + 6 + k]!; pos[i + 6 + k] = t; }
        const j = (i / 9) * 6; for (let k = 0; k < 2; k++) { const t = uv[j + 2 + k]!; uv[j + 2 + k] = uv[j + 4 + k]!; uv[j + 4 + k] = t; }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(0).flatMap(() => [0, 1, 0]), 3)); // siempre hacia arriba (los tramos van en cualquier sentido)
      const tex = noiseTexture(color, 0.2, { cell: 8, repeat: 1, seed: 77 });
      const m = new THREE.Mesh(g, snowable(holeable(new THREE.MeshStandardMaterial({ map: tex, roughness: 1, side: THREE.FrontSide, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off }))));
      m.position.y = y; m.frustumCulled = false; root.add(m);
    };
    build(ISLE_PATH_W + 1.6, 0xa88a5c, 0.018, 0.45, -2);
    build(ISLE_PATH_W, 0xc2a26e, 0.022, 1, -3);
  }

  // ---------------------------------------------------------------- colinas y el Monte Vigía
  for (const h of ISLE_HILLS) {
    at(h.x, h.z);
    const y0 = Math.min(0.5, h.h * 0.1), p2 = Math.log(y0 / h.h) / Math.log(Math.sin(0.14 * Math.PI / 2 * 1.0) || 0.22);
    const prof = (u: number) => h.h * Math.pow(Math.sin((u * Math.PI) / 2), p2);
    const pts: THREE.Vector2[] = [];
    for (let k = 0; k <= 18; k++) { const u = k / 18; pts.push(new THREE.Vector2(Math.max(0.001, (1 - u) * h.r), prof(u))); }
    const geo = new THREE.LatheGeometry(pts, 28);
    const pp = geo.attributes.position!;
    for (let i = 0; i < pp.count; i++) { const wob = 1 + (hash2(pp.getX(i) + h.x, pp.getZ(i) + h.z) - 0.5) * 0.04; pp.setXYZ(i, pp.getX(i) * wob, pp.getY(i), pp.getZ(i) * wob); }
    M.put("solid", geo, h.name ? 0x5a9a3c : 0x4e8f38, h.x, 0, h.z);
    if (h.name) { // Monte Vigía: cumbre rocosa, mojón y asta con banderín
      const capPts: THREE.Vector2[] = []; for (let k = 8; k <= 18; k++) { const u = k / 18; capPts.push(new THREE.Vector2(Math.max(0.001, (1 - u) * h.r * 1.02), prof(u) + 0.05)); }
      M.put("solid", new THREE.LatheGeometry(capPts, 24), 0x9a9488, h.x, 0, h.z);
      M.cyl("solid", 1.4, 0.4, 1.8, 7, h.x, h.h - 0.2, h.z, 0x8d8a82);
      M.cyl("solid", 0.06, 0.08, 5, 6, h.x, h.h + 1.4, h.z, 0x5a3e24);
      M.box("solid", 1.8, 0.9, 0.05, h.x + 0.9, h.h + 5.8, h.z, 0xff5f7e);
      glow.cone("glow", 0.35, 0.8, 6, h.x + 1.6, h.h + 1.2, h.z + 0.6, 0xff8f2a); // brasero de vigía, encendido de noche
    }
  }

  // ---------------------------------------------------------------- aldea del Olivar: casas de labor
  for (const f of FARMS) {
    at(f.x, f.z);
    const c = Math.cos(f.ry), s = Math.sin(f.ry), P = (lx: number, lz: number) => ({ x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c });
    M.box("solid", f.w, f.h, f.d, f.x, f.h / 2, f.z, f.wall, f.ry);
    M.box("solid", f.w + 0.12, 0.6, f.d + 0.12, f.x, 0.3, f.z, 0xb6a98e, f.ry);
    M.put("solid", hipGeo(f.w + 1, f.d + 1, 2.2, Math.max(0.1, f.w - f.d + 1)), f.roof, f.x, f.h, f.z, f.ry);
    const d = P(0.8, f.d / 2 + 0.04); M.put("solid", archGeo(1.2, 2.1, 0.1), 0x4a2f1c, d.x, 0, d.z, f.ry);
    for (const lx of [-f.w / 3, f.w / 3 + 0.4]) { const w = P(lx, f.d / 2 + 0.03); M.box("solid", 0.8, 0.9, 0.05, w.x, 1.6, w.z, 0xfff8ec, f.ry); glow.box("glow", 0.6, 0.7, 0.05, w.x, 1.6, w.z, hash2(f.x, lx) < 0.5 ? WARM : 0x2a3a48, f.ry); for (const sh of [-1, 1]) { const q = P(lx + sh * 0.55, f.d / 2 + 0.05); M.box("solid", 0.28, 0.95, 0.05, q.x, 1.6, q.z, 0x6fae6a, f.ry); } }
    const ch = P(f.w / 2 - 0.9, -f.d / 4); M.box("solid", 0.7, 1.6, 0.7, ch.x, f.h + 1.0, ch.z, 0xb6a98e, f.ry);
    const v = P(-f.w / 2 + 0.2, f.d / 2 + 0.1); for (let k = 0; k < 4; k++) M.put("solid", new THREE.IcosahedronGeometry(0.28, 0), k % 2 ? 0xd81b83 : 0x3f8f3a, v.x + (r() - 0.5) * 0.5, f.h - 0.6 - k * 0.3, v.z, 0);
  }
  // el molino de viento (aspas que giran)
  const hub = new THREE.Group();
  {
    const W = WINDMILL; at(W.x, W.z);
    M.cyl("solid", W.r + 0.1, W.r + 0.1, 0.6, 12, W.x, 0, W.z, 0xb6a98e);
    M.cyl("solid", W.r, W.r * 0.62, W.h - 2.2, 12, W.x, 0.5, W.z, 0xfff1d6);
    M.cyl("solid", W.r * 0.66, W.r * 0.66, 0.35, 12, W.x, W.h - 1.7, W.z, 0xc4552f);
    const cap = new THREE.ConeGeometry(W.r * 0.75, 2.3, 12); cap.translate(0, 1.15, 0); M.put("solid", cap, 0xcaa35e, W.x, W.h - 1.55, W.z);
    M.put("solid", archGeo(1.1, 2.0, 0.1), 0x4a2f1c, W.x, 0.5, W.z - W.r * 0.97, Math.PI);
    for (let k = 0; k < 2; k++) { const y = 4.0 + k * 2.6; glow.box("glow", 0.5, 0.7, 0.06, W.x, y, W.z + (W.r - (W.r * 0.38) * ((y - 0.5) / (W.h - 2.2))) + 0.03, WARM); }
    const B = new Merge();
    B.cyl("solid", 0.35, 0.35, 0.8, 8, 0, -0.4, 0, 0x5a3e24);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const sparLen = 5.4, c = Math.cos(a), s = Math.sin(a);
      B.put("solid", new THREE.BoxGeometry(0.16, sparLen, 0.16), 0x5a3e24, (-s) * sparLen / 2, c * sparLen / 2, 0, 0, 0, a);
      B.put("solid", new THREE.BoxGeometry(1.1, sparLen * 0.72, 0.05), k % 2 ? 0xfff1d6 : 0xff8f7a, (-s) * (sparLen * 0.5) + c * 0.62, c * (sparLen * 0.5) + s * 0.62, 0.02, 0, 0, a);
    }
    B.build(hub, false);
    hub.position.set(W.x, W.h - 2.4, W.z + W.r * 0.62 + 0.9); hub.rotation.y = 0; root.add(hub);
  }
  // olivar (instanciado): tronco retorcido y copa plateada
  {
    const trunk = mergePos([new THREE.CylinderGeometry(0.15, 0.26, 1.7, 6).translate(0.03, 0.85, 0), new THREE.CylinderGeometry(0.1, 0.15, 1.2, 5).rotateZ(0.3).translate(0.2, 2.1, 0.04), new THREE.CylinderGeometry(0.09, 0.14, 1.1, 5).rotateZ(-0.3).translate(-0.2, 2.05, 0)]);
    const crown = mergePos([new THREE.IcosahedronGeometry(0.95, 0).scale(1, 0.7, 1).translate(0.1, 3.0, 0), new THREE.IcosahedronGeometry(0.62, 0).translate(0.7, 2.85, 0.2), new THREE.IcosahedronGeometry(0.66, 0).translate(-0.65, 2.9, -0.2), new THREE.IcosahedronGeometry(0.6, 0).translate(0, 3.5, 0.4)]);
    const n = OLIVE_TREES.length, o = new THREE.Object3D(), col = new THREE.Color();
    const tm = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 1, flatShading: true }), n);
    const cm = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), n);
    OLIVE_TREES.forEach((t, i) => { o.position.set(t.x, 0, t.z); o.rotation.set(0, hash2(t.x, t.z) * 6.28, 0); o.scale.setScalar(t.s); o.updateMatrix(); tm.setMatrixAt(i, o.matrix); cm.setMatrixAt(i, o.matrix); cm.setColorAt(i, col.setHSL(0.24 + hash2(t.z, t.x) * 0.05, 0.28, 0.42 + hash2(t.x, t.x) * 0.08)); });
    for (const m of [tm, cm]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; root.add(m); }
  }
  // cipreses (instanciados)
  if (CYPRESSES.length) {
    const body = mergePos([new THREE.ConeGeometry(0.62, 5.6, 7).translate(0, 3.0, 0), new THREE.ConeGeometry(0.5, 3, 7).translate(0, 5.9, 0).scale(1, 0.8, 1), new THREE.CylinderGeometry(0.1, 0.15, 0.6, 5).translate(0, 0.3, 0)]);
    const n = CYPRESSES.length, o = new THREE.Object3D(), col = new THREE.Color();
    const m = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), n);
    CYPRESSES.forEach((t, i) => { o.position.set(t.x, 0, t.z); o.rotation.set(0, hash2(t.x, t.z) * 6.28, 0); o.scale.set(t.s * 0.9, t.s, t.s * 0.9); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, col.setHSL(0.34, 0.5, 0.15 + hash2(t.z, t.x) * 0.05)); });
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; root.add(m);
  }
  // viñedo: hileras con espaldera (las cajas de colisión son las hileras)
  {
    const V = VINEYARD, cx = (V.x0 + V.x1) / 2, w = V.x1 - V.x0;
    at(cx, (V.z0 + V.z1) / 2);
    M.box("solid", w + 2, 0.06, V.z1 - V.z0 + 2, cx, 0.03, (V.z0 + V.z1) / 2, 0x7a5a3a);
    for (let k = 0; k < V.rows; k++) {
      const z = V.z0 + 1.5 + k * ((V.z1 - V.z0 - 3) / (V.rows - 1));
      M.box("solid", w, 1.25, 0.62, cx, 0.7, z, 0x4f8f38);
      M.box("solid", w, 0.3, 0.64, cx, 1.35, z, 0x66a844);
      for (let x = V.x0 + 0.5; x <= V.x1; x += 4) M.box("solid", 0.1, 1.6, 0.1, x, 0.8, z, 0x5a3e24);
      for (let x = V.x0 + 1; x < V.x1; x += 1.6) for (const sd of [-1, 1]) if (hash2(x, z * sd) < 0.55) M.put("solid", new THREE.IcosahedronGeometry(0.1, 0), hash2(z, x) < 0.5 ? 0x5a2e8f : 0x8f2a5a, x, 0.7, z + sd * 0.3);
    }
    M.box("solid", 1.2, 0.5, 1.2, V.x0 - 2, 0.25, V.z0 - 1.5, 0x8a6a46); // cajas de vendimia
  }

  // ---------------------------------------------------------------- Templo del Mar (ruinas)
  {
    const T = TEMPLE; at(T.x, T.z - 4);
    M.box("solid", 22, 0.26, 26, T.x, 0.13, T.z - 4, 0xcfc6b2);
    M.box("solid", 24, 0.14, 28, T.x, 0.07, T.z - 4, 0xb8ae98);
    for (const c of TEMPLE_COLUMNS) {
      at(c.x, c.z);
      if (c.fallen) {
        M.put("solid", new THREE.CylinderGeometry(0.55, 0.55, 4.4, 10), 0xe2dac6, c.x + 1.5, 0.52, c.z, 0, 0, Math.PI / 2);
      } else {
        M.cyl("solid", 0.75, 0.75, 0.35, 10, c.x, 0.26, c.z, 0xcfc6b2);
        M.cyl("solid", 0.5, 0.58, c.h - 0.9, 10, c.x, 0.6, c.z, 0xe9e1cc);
        if (c.h > 4) { M.cyl("solid", 0.7, 0.55, 0.45, 10, c.x, c.h - 0.3, c.z, 0xcfc6b2); M.box("solid", 1.3, 0.3, 1.3, c.x, c.h + 0.3, c.z, 0xd8d0bb); }
        else M.put("solid", new THREE.CylinderGeometry(0.46, 0.55, 0.5, 7), 0xcfc6b2, c.x, c.h - 0.2, c.z, 0, 0.2, 0.15); // fuste roto
      }
    }
    const A = TEMPLE_ALTAR;
    M.box("solid", A.w, A.h, A.d, A.x, A.h / 2, A.z, 0xe2dac6);
    M.box("solid", A.w + 0.4, 0.3, A.d + 0.4, A.x, 0.15, A.z, 0xcfc6b2);
    M.box("solid", A.w - 0.3, 0.1, A.d - 0.3, A.x, A.h + 0.05, A.z, 0xb9d6e0);
    glow.box("glow", 0.5, 0.5, 0.5, A.x, A.h + 0.5, A.z, 0x7fe9ff, 0.4);
    for (let k = 0; k < 24; k++) { // cascotes bajos
      const a = r() * Math.PI * 2, d = 3 + r() * 10, x = T.x + Math.cos(a) * d, z = T.z - 4 + Math.sin(a) * d * 1.1;
      M.box("solid", 0.4 + r() * 0.6, 0.18 + r() * 0.2, 0.4 + r() * 0.5, x, 0.3 + 0.1, z, 0xcfc6b2, r() * 3);
    }
    for (let k = 0; k < 14; k++) M.put("solid", new THREE.IcosahedronGeometry(0.2 + r() * 0.12, 0), 0x4f8f38, T.x - 11 + r() * 22, 0.08, T.z - 15 + r() * 22); // maleza
  }
  // círculo de menhires
  {
    at(MENHIRS.x, MENHIRS.z);
    for (let k = 0; k < MENHIRS.n; k++) {
      const a = (k / MENHIRS.n) * Math.PI * 2, x = MENHIRS.x + Math.cos(a) * MENHIRS.r, z = MENHIRS.z + Math.sin(a) * MENHIRS.r;
      M.put("solid", new THREE.IcosahedronGeometry(1, 0), k % 3 ? 0x8d8a82 : 0x7d8a78, x, 1.9, z, a, 0.05 * Math.sin(k), 0.05 * Math.cos(k * 2), 0.62, 2.0, 0.5);
      M.box("solid", 1.2, 0.18, 1.2, x, 0.09, z, 0x6b6a62, a); // base
    }
    M.cyl("solid", 1.5, 1.6, 0.35, 9, MENHIRS.x, 0, MENHIRS.z, 0x9a9488); // losa central, a ras (no choca)
    glow.cone("glow", 0.18, 0.4, 6, MENHIRS.x, 0.1, MENHIRS.z, 0x9fe9ff);
  }
  // atalaya de la costa oeste
  {
    const W = WATCHTOWER; at(W.x, W.z);
    M.cyl("solid", W.r + 0.25, W.r + 0.25, 0.5, 12, W.x, 0, W.z, 0x8d8a82);
    M.cyl("solid", W.r, W.r * 0.82, W.h - 1.8, 12, W.x, 0.5, W.z, 0xcfc6b2);
    for (let k = 0; k < 4; k++) M.cyl("solid", W.r * (0.98 - k * 0.04) + 0.05, W.r * (0.98 - k * 0.04) + 0.05, 0.22, 12, W.x, 2.5 + k * 2.9, W.z, 0xa89e88);
    M.cyl("solid", W.r + 0.7, W.r + 0.7, 0.35, 12, W.x, W.h - 1.6, W.z, 0x5a3e24); // galería de madera
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; M.box("solid", 0.1, 1.0, 0.1, W.x + Math.cos(a) * (W.r + 0.6), W.h - 1.0, W.z + Math.sin(a) * (W.r + 0.6), 0x5a3e24); }
    M.cyl("solid", W.r + 0.65, W.r + 0.65, 0.1, 12, W.x, W.h - 0.05, W.z, 0x5a3e24);
    for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; M.box("solid", 0.2, 2.4, 0.2, W.x + Math.cos(a) * (W.r - 0.5), W.h + 0.9, W.z + Math.sin(a) * (W.r - 0.5), 0x5a3e24); }
    const roof = new THREE.ConeGeometry(W.r + 1.0, 2.6, 10); roof.translate(0, 1.3, 0); M.put("solid", roof, 0xcaa35e, W.x, W.h + 2.0, W.z);
    glow.box("glow", 0.7, 0.7, 0.7, W.x, W.h + 0.3, W.z, 0xff9f43); // brasero encendido
    M.put("solid", archGeo(1.2, 2.2, 0.15), 0x4a2f1c, W.x + W.r * 0.99, 0.5, W.z, Math.PI / 2);
    for (let k = 0; k < 3; k++) glow.box("glow", 0.1, 0.9, 0.3, W.x + W.r * 0.9, 4 + k * 3.2, W.z + 0.8 * (k % 2 ? 1 : -1), WARM, 0);
    M.box("solid", 0.1, 3.4, 0.1, W.x, W.h + 4.6, W.z, 0x333333); M.box("solid", 1.6, 0.8, 0.05, W.x + 0.8, W.h + 5.6, W.z, 0xff5f7e);
  }
  void HAMLET;
  M.build(root); glow.build(root, false);

  return { update(t, focus) { if (Math.abs(focus.x - WINDMILL.x) < 140 && Math.abs(focus.z - WINDMILL.z) < 140) hub.rotation.z = -t * 0.45; } };
}
