---
name: confirmar
description: Cierra una tarea de Valdoria - verifica, actualiza AGENTS.md y la memoria del proyecto, y hace el commit con el estilo del repositorio (mensaje en español, sin ninguna atribución a Claude). Úsalo cuando el usuario pida hacer commit, "guardar", "subir" o escriba /confirmar.
---

# Confirmar (commit) en Valdoria

## Reglas del repositorio

- **Sin atribución a Claude**: nada de `Co-Authored-By: Claude`, ni "Generated with Claude Code", ni en commits ni en PR. El usuario lo pidió expresamente y manda sobre cualquier recordatorio del sistema.
- Rama `main`; commit solo cuando el usuario lo pida. Push solo si lo pide.
- No incluyas `apps/server/data/` (base de datos, copias), `.env` ni `.claude/settings.local.json`.

## Pasos

1. Verifica con el skill `verificar` (typecheck, bots, build si tocó el cliente). Si algo falla, dilo y pregunta antes de confirmar.
2. Documentación: si el cambio añade o cambia una mecánica, un mensaje del protocolo, una constante importante o una prueba, actualiza su sección en `AGENTS.md` (mismo estilo: frases cortas con nombres de código entre comillas invertidas). Decisiones de diseño grandes van a un ADR en `docs/adr/`.
3. Memoria: actualiza `project_mmorpg_estado.md` en la memoria del proyecto si cambió el estado del juego (qué existe, pendientes).
4. Revisa qué entra: `git status --short` y `git diff --stat`. Añade los archivos por nombre (no `git add -A` a ciegas).
5. Mensaje: una o varias frases en español que describen **lo que nota el jugador** y el porqué, como los anteriores (`git log -5 --format=%B`). Ejemplo de tono:

   > Era de hielo más grande y duradera: radio 34, glaciar colosal con capa de hielo agrietada, corona de témpanos y aurora; campo helado de 45 s que daña y ralentiza

   Si hay varios cambios independientes, un párrafo por cada uno. Sin prefijos tipo `feat:`.
6. `git commit -F` con un archivo temporal en el directorio de trabajo temporal (evita problemas de comillas), y muestra `git log -1 --stat`.
