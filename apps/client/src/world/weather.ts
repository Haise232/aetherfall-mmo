import * as THREE from "three";
import type { WeatherKind } from "@mmorpg/shared";
import { SNOW as SNOW_COVER } from "./snowCover";

// Clima que dejan las definitivas épicas en todo el mapa durante unos minutos (evento «weather» del servidor):
// sol abrasador (Purgatorio), tormenta con relámpagos (Ecatombe), nieve (Invierno eterno), lluvia (Diluvio) y cielo
// despejado (La Creación, que además fuerza el mediodía: ver sky.force). Solo presentación: lluvia y nieve son
// partículas alrededor de la cámara y el resto, retoques de las luces y la niebla después de sky.update.
// `mods` son los oscurecimientos y tintes de un hechizo en curso (los pone world/epic.ts mientras se conjura).

const RAIN = 1400, SNOW = 1100, BOX = 70, TOP = 38;

export function createWeather(scene: THREE.Scene, flash: (a: number) => void) {
  let kind: WeatherKind | null = null, until = 0, k = 0; // k: intensidad (entra y sale suave)
  // lluvia: segmentos que caen alrededor de la cámara
  const rp = new Float32Array(RAIN * 6), rv = new Float32Array(RAIN);
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.BufferAttribute(rp, 3).setUsage(THREE.DynamicDrawUsage));
  const rmat = new THREE.LineBasicMaterial({ color: 0xa8bfdc, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const rain = new THREE.LineSegments(rg, rmat); rain.frustumCulled = false; rain.visible = false; rain.renderOrder = 7; scene.add(rain);
  // nieve: puntos que bajan despacio y se mecen
  const sp = new Float32Array(SNOW * 3), sph = new Float32Array(SNOW);
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
  const smat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const snow = new THREE.Points(sg, smat); snow.frustumCulled = false; snow.visible = false; snow.renderOrder = 7; scene.add(snow);
  const seeded = { rain: false, snow: false };
  const seed = (c: THREE.Vector3) => {
    if (!seeded.rain && kind && (kind === "rain" || kind === "storm")) {
      for (let i = 0; i < RAIN; i++) { const x = c.x + (Math.random() - 0.5) * BOX, y = c.y + Math.random() * TOP - 8, z = c.z + (Math.random() - 0.5) * BOX; rp.set([x, y, z, x + 0.12, y + 0.8, z], i * 6); rv[i] = 26 + Math.random() * 10; }
      seeded.rain = true;
    }
    if (!seeded.snow && kind === "snow") {
      for (let i = 0; i < SNOW; i++) { sp.set([c.x + (Math.random() - 0.5) * BOX, c.y + Math.random() * TOP - 8, c.z + (Math.random() - 0.5) * BOX], i * 3); sph[i] = Math.random() * 6.28; }
      seeded.snow = true;
    }
  };
  let boltIn = 2;
  const ca = new THREE.Color();
  const api = {
    /** Oscurecimiento y tintes de un hechizo en curso (0..1): tormenta, fuego del infierno, luz celestial. */
    mods: { storm: 0, fire: 0, holy: 0 },
    get kind() { return kind; },
    start(w: WeatherKind, sec: number) {
      if (w !== kind) { seeded.rain = seeded.snow = false; if (k > 0.5) k = 0.5; }
      kind = w; until = performance.now() + sec * 1000;
    },
    /** Después de sky.update: lluvia y nieve, luces y niebla. */
    update(dt: number, cam: THREE.Vector3, lights: { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight }, fog: THREE.Fog | null, under: number, dome?: (color: number, k: number) => void) {
      const active = !!kind && performance.now() < until && under < 0.5;
      k = Math.max(0, Math.min(1, k + (active ? dt / 3 : -dt / 6)));
      if (k === 0 && kind && !active) kind = null;
      // la nieve cuaja en todo el mapa (unos 20 s) mientras nieva y se derrite despacio al acabar (también bajo tierra)
      const snowing = kind === "snow" && performance.now() < until;
      SNOW_COVER.value = Math.max(0, Math.min(1, SNOW_COVER.value + (snowing ? dt / 20 : -dt / 45)));
      const wet = kind === "rain" || kind === "storm" ? k : 0, cold = kind === "snow" ? k : 0, hot = kind === "sun" ? k : 0;
      const stormK = Math.max(kind === "storm" ? k : 0, api.mods.storm), fireK = api.mods.fire, holyK = api.mods.holy;
      // luces y niebla
      const dark = Math.max(stormK * 0.7, wet * 0.35, cold * 0.15);
      lights.sun.intensity *= 1 - dark * 0.8;
      lights.hemi.intensity *= 1 - dark * 0.45;
      if (hot > 0) { lights.sun.color.lerp(ca.set(0xffb070), hot * 0.5); lights.sun.intensity *= 1 + hot * 0.35; lights.hemi.color.lerp(ca.set(0xffd2a0), hot * 0.35); }
      if (cold > 0) { lights.hemi.color.lerp(ca.set(0xe8f2ff), cold * 0.5); lights.hemi.intensity *= 1 + cold * 0.15; }
      if (fireK > 0) { lights.hemi.color.lerp(ca.set(0xff5a2a), fireK * 0.55); lights.sun.color.lerp(ca.set(0xff6a30), fireK * 0.6); lights.sun.intensity *= 1 - fireK * 0.4; }
      if (holyK > 0) { lights.hemi.color.lerp(ca.set(0xffe9b0), holyK * 0.6); lights.hemi.intensity *= 1 + holyK * 0.5; lights.sun.color.lerp(ca.set(0xfff0c8), holyK * 0.5); }
      if (fog) {
        if (dark > 0) { fog.color.lerp(ca.set(0x2c3442), dark * 0.75); fog.near *= 1 - dark * 0.55; fog.far *= 1 - dark * 0.45; }
        if (cold > 0) { fog.color.lerp(ca.set(0xdfe8f2), cold * 0.6); fog.near *= 1 - cold * 0.5; fog.far *= 1 - cold * 0.4; }
        if (fireK > 0) fog.color.lerp(ca.set(0x5a1a0a), fireK * 0.6);
        if (hot > 0) fog.color.lerp(ca.set(0xf2c28a), hot * 0.3);
        if (holyK > 0) fog.color.lerp(ca.set(0xfff0d0), holyK * 0.4);
      }
      if (dome) { // la cúpula del cielo
        if (dark > 0) dome(0x262c38, dark * 0.8);
        if (hot > 0) dome(0xffb46a, hot * 0.35);
        if (cold > 0) dome(0xd8e4f0, cold * 0.45);
        if (fireK > 0) dome(0x8a1e08, fireK * 0.85);
        if (holyK > 0) dome(0xffe2a0, holyK * 0.7);
      }
      // relámpagos lejanos de la tormenta
      if (kind === "storm" && k > 0.5 && (boltIn -= dt) <= 0) { boltIn = 2.5 + Math.random() * 6; flash(0.12 + Math.random() * 0.18); }
      seed(cam);
      // lluvia
      rain.visible = wet > 0.01;
      if (rain.visible) {
        rmat.opacity = 0.42 * wet;
        for (let i = 0; i < RAIN; i++) {
          const j = i * 6; let x = rp[j]!, y = rp[j + 1]! - rv[i]! * dt, z = rp[j + 2]!;
          if (y < 0 || Math.abs(x - cam.x) > BOX / 2 || Math.abs(z - cam.z) > BOX / 2) { x = cam.x + (Math.random() - 0.5) * BOX; z = cam.z + (Math.random() - 0.5) * BOX; y = cam.y + TOP * (0.5 + Math.random() * 0.5); }
          rp[j] = x; rp[j + 1] = y; rp[j + 2] = z; rp[j + 3] = x + 0.12; rp[j + 4] = y + 0.8; rp[j + 5] = z;
        }
        rg.attributes.position!.needsUpdate = true;
      }
      // nieve
      snow.visible = cold > 0.01;
      if (snow.visible) {
        smat.opacity = 0.9 * cold;
        for (let i = 0; i < SNOW; i++) {
          const j = i * 3; sph[i] = sph[i]! + dt;
          let x = sp[j]! + Math.sin(sph[i]!) * 0.6 * dt + 0.5 * dt, y = sp[j + 1]! - 1.6 * dt, z = sp[j + 2]! + Math.cos(sph[i]! * 0.7) * 0.5 * dt;
          if (y < 0 || Math.abs(x - cam.x) > BOX / 2 || Math.abs(z - cam.z) > BOX / 2) { x = cam.x + (Math.random() - 0.5) * BOX; z = cam.z + (Math.random() - 0.5) * BOX; y = cam.y + TOP * (0.5 + Math.random() * 0.5); }
          sp[j] = x; sp[j + 1] = y; sp[j + 2] = z;
        }
        sg.attributes.position!.needsUpdate = true;
      }
    },
  };
  return api;
}
export type Weather = ReturnType<typeof createWeather>;
