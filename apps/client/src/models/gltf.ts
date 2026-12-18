// Carga común de los .glb: una sola descarga por archivo, reintentos si falla la red (antes una descarga fallida se
// quedaba en la caché y ese modelo no aparecía hasta recargar la página) y cuenta de lo que falta, para la pantalla de carga.
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();
const TRIES = 5; // 1 + 4 reintentos: 0,8 s, 1,6 s, 3,2 s, 6,4 s
let pending = 0, done = 0, failed = 0;
/** Bytes por archivo (`[cargados, total]`) mientras bajan, para la barra. */
const bytes = new Map<string, [number, number]>();
const listeners = new Set<() => void>();
const notify = () => { for (const f of listeners) f(); };

async function fetchGltf(url: string): Promise<GLTF> {
  pending++; notify();
  try {
    for (let i = 1; ; i++) {
      try {
        return await loader.loadAsync(url, e => { if (e.total) { bytes.set(url, [e.loaded, e.total]); notify(); } });
      } catch (err) {
        if (i >= TRIES) throw err;
        console.warn(`No se pudo cargar ${url} (intento ${i}); se reintenta.`);
        await new Promise(r => setTimeout(r, 400 * 2 ** i));
      }
    }
  } catch (err) {
    failed++; cache.delete(url); // la próxima vez que alguien lo pida se vuelve a intentar
    throw err;
  } finally {
    pending--; done++; const b = bytes.get(url); if (b) b[0] = b[1]; notify();
  }
}

/** El .glb de `url` (compartido: no clonar la escena aquí). */
export function loadGltf(url: string): Promise<GLTF> {
  let p = cache.get(url);
  if (!p) { p = fetchGltf(url); cache.set(url, p); }
  return p;
}

/** Progreso de las descargas de modelos: cuántos quedan y la fracción de bytes ya recibida (0..1). */
export function gltfProgress() {
  let got = 0, total = 0;
  for (const [a, b] of bytes.values()) { got += a; total += b; }
  return { pending, done, failed, frac: total ? got / total : pending ? 0 : 1 };
}
export function onGltfProgress(f: () => void) { listeners.add(f); return () => listeners.delete(f); }
