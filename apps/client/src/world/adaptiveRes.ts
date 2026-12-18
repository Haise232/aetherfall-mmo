// Resolución adaptativa: si los fotogramas van lentos de forma sostenida, se dibuja a menos resolución interna (el
// lienzo sigue ocupando la pantalla; se ve un poco más suave) y, cuando sobra margen, se vuelve a subir. Ayuda sobre
// todo en portátiles con pantalla de alta densidad, donde la resolución nativa son 4 veces más píxeles.
// Si bajar no mejora nada (el cuello de botella es el procesador, no la tarjeta), vuelve a la resolución anterior.
import type * as THREE from "three";

const WINDOW = 2; // s de muestra
const SLOW = 1000 / 45, FAST = 1000 / 57; // ms por fotograma: por encima baja, por debajo (con margen) sube
const STEP = 0.15, MIN_K = 0.7; // pasos del 15 %; como mínimo el 70 % de la resolución máxima

export function createAdaptiveRes(renderer: THREE.WebGLRenderer, max = () => Math.min(devicePixelRatio, 2)) {
  let k = 1, acc = 0, n = 0, fastFor = 0, cooldown = 3, lastAvg = 0, pendingCheck = 0, sinceUp = Infinity;
  const apply = () => { renderer.setPixelRatio(max() * k); renderer.setSize(innerWidth, innerHeight); };
  return {
    /** Fracción actual de la resolución máxima (para ?debug). */
    get scale() { return k; },
    /** Cada fotograma, con el tiempo real entre fotogramas (s, sin limitar). Pausas largas (pestaña oculta) no cuentan. */
    update(rawDt: number) {
      if (rawDt <= 0 || rawDt > 0.5) return;
      cooldown -= rawDt; sinceUp += rawDt; acc += rawDt * 1000; n++;
      if (acc < WINDOW * 1000) return;
      const avg = acc / n; acc = 0; n = 0;
      if (cooldown > 0) return;
      if (pendingCheck) { // ¿sirvió la última bajada?
        if (avg > lastAvg * 0.92) { k = Math.min(1, k + STEP); apply(); cooldown = 30; pendingCheck = 0; return; } // no: era el procesador
        pendingCheck = 0;
      }
      if (avg > SLOW && k > MIN_K + 0.001) { lastAvg = avg; k = Math.max(MIN_K, k - STEP); apply(); cooldown = sinceUp < 12 ? 60 : 3; pendingCheck = 1; fastFor = 0; return; } // subió y no aguantó: se queda así un buen rato
      if (avg < FAST && k < 1) { if ((fastFor += WINDOW) >= 6) { k = Math.min(1, k + STEP); apply(); cooldown = 3; fastFor = 0; sinceUp = 0; } }
      else fastFor = 0;
    },
  };
}
