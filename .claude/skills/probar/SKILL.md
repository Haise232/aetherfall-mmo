---
name: probar
description: Arranca una copia de prueba de Valdoria (otro puerto, base de datos en memoria) para ver un cambio en el navegador sin tocar el servicio en producción ni game.db, y explica los atajos ?debug. Úsalo cuando haya que ver algo visual (efectos, modelos, UI, cámara), cuando el usuario pida "pruébalo", "arráncalo" o escriba /probar.
---

# Probar en el navegador sin romper producción

El juego en producción corre como `valdoria.service` en el puerto **8787** con `apps/server/data/game.db`. **No ejecutes `npm run dev`** si el servicio está activo: comparten puerto y base de datos. Compruébalo con `systemctl is-active valdoria.service`.

## Copia de prueba (recomendada)

1. Compila el cliente: `npm run build` (el servidor sirve `apps/client/dist`).
2. Arranca un servidor aparte, en segundo plano (`run_in_background`), con base de datos en memoria:

   ```bash
   PORT=8788 DB_PATH=:memory: ADMIN_PASSWORD=prueba1234 npx tsx apps/server/src/main.ts
   ```

   - `DB_PATH=:memory:` → nada se guarda y no hace copias en `data/backups`.
   - `ADMIN_PASSWORD=prueba1234` → cuenta `admin` / `prueba1234` (modo administrador: todo al máximo, Ñ cambia de forma). **No** añadas `ALLOW_GUEST=1`: con él el servidor no exige cuenta y no crea `admin`.
   - Para probar con un cliente sin minificar (nombres de función legibles en perfiles): `cd apps/client && npx vite build --minify false --outDir <tmp>/dist-dev` y arranca con `STATIC_DIR=<tmp>/dist-dev`.
   - Espera a que `curl -s localhost:8788/salud` responda `ok`.
3. Abre `http://localhost:8788/?debug` (con el navegador que haya disponible: skill de Chrome o del navegador integrado; si no hay, da la URL al usuario).
4. Al acabar, para **solo** ese proceso (por su id de tarea), nunca el servicio.

Si se cambia el cliente, hay que volver a `npm run build` y recargar; si se cambia el servidor, reiniciar el proceso de prueba.

## Atajos de `?debug` (consola del navegador)

- `__dbg()` estado de red y predicción; `__scene` la escena de Three.js.
- `__char(clase, estilo, dx, dz)` personaje de muestra junto al tuyo.
- `__epic(clave, s)` / `__epicStep(s)` / `__epicRelease(clave)` definitivas épicas (`divine_sword`, `ecatombe`, `yggdrasil`, `starfall`…).
- `__envFx.area(skillDef, x, z)` marcas y agujeros del suelo.
- `__snow.value = 1`, `__weather.start("snow", 240)` nieve.
- `?hora=21` en la URL fija la hora del día.

## Publicar en producción

Solo si el usuario lo pide: `deploy/actualizar.sh` (sin sudo; compila y reinicia el servicio, los conectados se guardan). Es una acción visible para los jugadores: confirma antes.
