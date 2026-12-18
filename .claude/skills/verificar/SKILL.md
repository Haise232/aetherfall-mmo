---
name: verificar
description: Comprueba un cambio en Valdoria antes de darlo por bueno - typecheck, build y todas las pruebas de bots (tools/bots/*-check.ts), y separa lo verificado de lo que solo se leyó. Úsalo después de cualquier cambio en packages/shared, apps/server o apps/client, cuando el usuario escriba /verificar, o antes de decir que algo "funciona".
---

# Verificar un cambio

Las pruebas de bots corren **en proceso** (`new Zone(..., new SqliteStore(":memory:"))`): no necesitan el servidor arrancado ni tocan `apps/server/data/game.db`. Todas juntas tardan ~35 s (market-check ~18 s), así que se pasan **todas**, no solo las "relacionadas": `zone.ts` lo toca todo.

## Pasos

1. Estado de partida: `git status --short` y `git diff --stat`, para saber qué archivos cambiaron.
2. Tipos: `npm run typecheck`. Si falla, para aquí y arregla (o informa) antes de seguir.
3. Pruebas de bots, todas, con un resumen por archivo:

   ```bash
   for f in tools/bots/*-check.ts; do
     out=$(timeout 300 npx tsx "$f" 2>&1); rc=$?
     echo "== $(basename "$f") rc=$rc fallos=$(grep -c FALLO <<<"$out")"
     grep FALLO <<<"$out"
   done
   ```

   `load.ts` y `bench-step.ts` no son pruebas (carga contra un servidor real y medición de `step`): no los pases salvo que se pida.
4. Si cambió algo de `apps/client`: `npm run build` (Vite). Si solo cambió shared/server, basta con el typecheck.
5. ¿Los fallos son del cambio o de antes? Si hay dudas, compara con `git stash` → repetir la prueba que falla → `git stash pop` (**solo** si el usuario no tiene trabajo a medias que no quiera tocar; si no, dilo sin hacerlo).

## Cómo informar

Tabla corta con tres columnas de verdad:
- **Verificado**: compila, pruebas que pasan (con nombre), build.
- **Fallos**: cada línea `FALLO` tal cual y si viene del cambio o ya estaba.
- **Sin verificar**: lo visual o lo que solo se leyó en el código (eso se prueba en el navegador con el skill `probar`).

Nunca digas "funciona" o "verificado" sobre lo que solo se leyó.

## Si añades una mecánica nueva

Añade su prueba en `tools/bots/<tema>-check.ts` con el mismo patrón (`check(nombre, ok, extra)` que imprime `OK  ` / `FALLO`, `process.exit(fails ? 1 : 0)` al final) y menciónala en `AGENTS.md`.
