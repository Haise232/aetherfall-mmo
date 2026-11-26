import * as THREE from "three";
import { CASTLE_GATE_DECOR, LAMPS, PARK_PROPS, PIER } from "@mmorpg/shared";

// Luz de noche barata (ver sky.ts para la luna, el cielo y la niebla):
// - charcos de luz cálida en el suelo bajo farolas y braseros: planos aditivos instanciados con un degradado radial (1 draw call);
// - halo alrededor de cada linterna: un único THREE.Points aditivo (1 draw call);
// - "linterna" tenue sin sombra que acompaña al jugador para que se lea su personaje y lo que tiene cerca.
// Las luces reales de las farolas siguen siendo el pool de lobby.ts (7) y 2 de parks.ts.

function radialTexture(stops: [number, string][]) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [k, col] of stops) gr.addColorStop(k, col);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createNightLights(scene: THREE.Scene) {
  // fuentes: farolas de avenida, farolas de parque y braseros de la puerta del castillo
  const src: { x: number; z: number; y: number; r: number; gy?: number }[] = [
    ...LAMPS.map(l => ({ x: l.x, z: l.z, y: 3.62, r: 7.5 })),
    ...PARK_PROPS.filter(p => p.kind === "lamp").map(p => ({ x: p.x, z: p.z, y: 3.5, r: 6.5 })),
    ...CASTLE_GATE_DECOR.braziers.map(b => ({ x: b.x, z: b.z, y: 1.6, r: 5.5 })),
    { x: PIER.x0 - 9.5, z: PIER.z + 1.3, y: 3.1, r: 3.2, gy: 0.72 }, // farol del embarcadero (lobby.ts): el charco va sobre las tablas
  ];

  // --- charcos de luz en el suelo ---
  const poolMat = new THREE.MeshBasicMaterial({
    map: radialTexture([[0, "rgba(255,190,110,1)"], [0.3, "rgba(255,160,80,.55)"], [0.65, "rgba(240,120,50,.16)"], [1, "rgba(220,100,40,0)"]]),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const poolGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, src.length);
  const o = new THREE.Object3D();
  src.forEach((s, i) => { o.position.set(s.x, s.gy ?? 0.06, s.z); o.scale.set(s.r, 1, s.r); o.updateMatrix(); pools.setMatrixAt(i, o.matrix); });
  pools.computeBoundingSphere(); pools.renderOrder = 2; pools.visible = false; scene.add(pools);

  // --- halos de las linternas ---
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute("position", new THREE.Float32BufferAttribute(src.flatMap(s => [s.x, s.y, s.z]), 3));
  const haloMat = new THREE.PointsMaterial({
    map: radialTexture([[0, "rgba(255,236,190,1)"], [0.18, "rgba(255,200,120,.6)"], [0.5, "rgba(255,160,80,.14)"], [1, "rgba(255,140,60,0)"]]),
    size: 3.6, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0,
  });
  const halos = new THREE.Points(haloGeo, haloMat);
  halos.renderOrder = 3; halos.visible = false; scene.add(halos);

  // --- linterna del jugador ---
  // Cada PointLight visible encarece el sombreado de todo (medido: ~25 % de fps con una luz más). Por eso solo está visible
  // de noche, y se enciende/apaga en el mismo fotograma que el pool de farolas de lobby.ts (umbral 0,02), que tiene una luz
  // menos para compensar: el número de luces de noche es el de antes y solo hay una recompilación de shaders al anochecer.
  const lantern = new THREE.PointLight(0xffdcb0, 0, 11, 1.6);
  lantern.castShadow = false; scene.add(lantern);
  const toCam = new THREE.Vector3();

  return {
    /** `focus`: el jugador (a la altura de la cabeza); `night`: 0 de día, 1 de noche (sky.night). */
    update(t: number, focus: THREE.Vector3, camPos: THREE.Vector3, night: number) {
      const k = night;
      pools.visible = halos.visible = k > 0.02;
      poolMat.opacity = 0.62 * k;
      haloMat.opacity = (1 + Math.sin(t * 6.3) * 0.04) * k;
      // la linterna va por encima del personaje y un poco hacia la cámara: ilumina la cara que se ve
      toCam.set(camPos.x - focus.x, 0, camPos.z - focus.z);
      const d = toCam.length(); if (d > 1e-3) toCam.multiplyScalar(1.3 / d);
      lantern.position.set(focus.x + toCam.x, focus.y + 1.1, focus.z + toCam.z);
      lantern.visible = k > 0.02; lantern.intensity = 7 * k;
    },
  };
}
