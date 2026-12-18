import { defineConfig } from "vite";

// El navegador habla con el servidor de juego por el mismo puerto que la página (/ws),
// así solo hay que abrir un puerto en el cortafuegos.
export default defineConfig({
  // ES2022: await en el nivel superior de main.ts (la pantalla de carga avanza entre bloque y bloque del mundo).
  build: { target: "es2022" },
  server: {
    host: true,
    proxy: { "/ws": { target: "ws://localhost:8787", ws: true, rewriteWsOrigin: true } },
  },
});
