# ADR 002: Combate (esquiva, ataques anunciados, combo, IA de las criaturas y fluidez)

Estado: aceptado como primer ajuste. **Las decisiones son opinión de diseño** (tomadas por delegación del usuario, que pidió
mejorar mecánicas, enemigos más listos y fluidez/control) y **todos los números son un primer ajuste**: se esperan cambios
tras jugarlo. Las cifras viven en `packages/shared/src/combat.ts` (`DODGE`, `COMBO`) y en `packages/shared/src/mobs.ts`
(`special`, `flee`, `kite` de cada criatura); la IA en `apps/server/src/zone.ts` (`stepMob`).

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Esquiva | Shift (a pie; en escoba Shift sigue bajando) o Q. 5 m en 0,35 s con curva que frena (1 − (1 − u)²), invulnerable 0,3 s, recarga 4 s. No nadando, montado, sentado/tumbado, aturdido ni muerto; cancela la faena y el destino del clic (mantiene el objetivo). | Da una respuesta activa a los ataques fuertes. Movimiento real con colisiones (`dodgeStep`), no teletransporte, para que el cliente pueda predecirlo igual que el servidor. |
| Dirección | La del movimiento (teclas o clic); quieto, hacia atrás de la cámara. | Lo que espera quien juega a juegos de acción. |
| Predicción | El cliente rueda al instante con la misma función. Durante la rodada cuenta como "moviéndose", así que la reconciliación compara con el camino reciente (`histNearest`) y no corrige la latencia. Si el servidor la rechaza, la recarga se devuelve y la reconciliación normal te recoloca. | No romper la reconciliación existente. |
| Ataques anunciados | Cada criatura tiene uno (`special`): lobo salto en línea (0,8 s, ×2), jabalí embestida en línea larga (1,1 s, ×2,2), araña escupitajo en círculo donde estabas (1 s, ×2), bandido tajo en cono (0,9 s, ×2,2), esqueleto golpe pesado en círculo pequeño (1 s, ×2,5), trol pisotón en círculo grande (1,2 s, ×2,2). Recargas de 7 a 10 s; solo con objetivo a `trigger` m. | Leer la zona roja y salir (o rodar) premia la atención sin hacer el combate injusto. |
| Evento | `telegraph {id, shape, x, z, ry, r, len?, a?, ms}`; `ms: 0` cancela (aturdida o muerta). El daño lo decide el servidor al terminar (`inTeleZone`). | La zona se fija al empezar: esquivar o salir funciona aunque la criatura siga girando. |
| Aturdir | Aturdir a una criatura cancela su ataque anunciado. | Da valor a las habilidades con aturdimiento. |
| Combo | 3.er golpe normal seguido al mismo objetivo: +50 % y empujón de 1,2 m. Se rompe si te mueves con WASD más de 0,5 s entre golpes o pasan 2,5 s sin golpear. `hit.combo` en el evento. | Premia quedarse a pelear frente a correr en círculos. |
| Separación | Las que van a por el mismo objetivo se reparten en ángulo alrededor de él (a ~0,7 × su alcance). | Se veían amontonadas en el mismo punto. |
| Rodear | Entre golpe y golpe, pasos laterales cortos (cambian cada 1–2,5 s). | Que no parezcan estatuas. |
| Distancia | La araña escupe de lejos (alcance 8 m) y se mantiene entre 4,5 y 7,5 m; si te acercas, retrocede. | Variedad: no todo es cuerpo a cuerpo. |
| Huida | Lobo y bandido con < 20 % de vida huyen 4 s hacia su aparición (una vez por vida, sin curarse) y luego pueden volver. | Sensación de animal/persona, no de máquina. |
| Llamada | Al atacar a una criatura, las del mismo tipo libres a < 12 m se unen. | Manadas de lobos y grupos de bandidos. |
| Coste | Rejilla de criaturas (celdas de 12 m) y lista de atacantes por objetivo, rehechas cada tick en O(n). La separación es O(k²) solo dentro de cada grupo (k pequeño). | Nada de O(n²) global. Medido: ver abajo. |
| Fluidez | Habilidades optimistas (animación y recarga al pulsar; si no llega su `cast` en 300 ms + rtt, se devuelve con un aviso), cola de 0,4 s, primer golpe del auto-ataque animado al instante si ya está a tiro, Tab prioriza a quien te ataca y al más cercano al centro de la pantalla, al morir tu objetivo pasa al siguiente que te ataque, marca roja sobre quien te tiene de objetivo (`tgt` en el snapshot). | Que el control responda sin esperar al servidor. |

## Consecuencias

- Protocolo: `dodge` (cliente), eventos `dodge`, `evade`, `telegraph`, `hit.combo` y `EntityState.tgt` (dinámico).
- Pruebas: `npx tsx tools/bots/combat-check.ts` (sin red) cubre esquiva, recarga, nado/montura, combo, huida, llamada,
  separación y distancia de la araña.
- Pendiente de ajustar jugando: daño de los especiales frente a niveles bajos, recarga de la esquiva y si la araña a
  distancia es demasiado molesta para los cuerpo a cuerpo.

## Habilidades y elementos

Estado: aceptado como primer ajuste. **Las decisiones son opinión de diseño** (tomadas por delegación: el usuario pidió
habilidades más vistosas y que dentro del mago se notaran los distintos elementos) y **las cifras son un primer ajuste**.
Reglas en `packages/shared/src/elements.ts` (`ELEMENTS`, `BURN`, `SLOW`, `CHAIN`, `ARCANE_BONUS`, `chainTargets`);
el servidor las aplica en `apps/server/src/zone.ts` (`cast`, `damage`, `burnTick`, `moveMob`); el cliente las dibuja en
`apps/client/src/world/spellFx.ts`.

| Tema | Decisión | Por qué |
|---|---|---|
| Elemento | Cada `SkillDef` lleva `element` (fuego, escarcha, rayo, arcano, luz, sombra o físico; sin él, físico). Todas las habilidades (de clase, alternativas, definitivas y formas bendecidas) lo tienen. | Que el elemento decida a la vez el efecto en el juego y el aspecto. |
| Mago | Casilla 1: Descarga arcana (arcano), Bola de fuego (fuego), Rayo de hielo (escarcha). Casilla 2: Nova de escarcha (escarcha), Llamarada (fuego), **Cadena de relámpagos** (rayo, nueva). Casilla 3: Parpadeo, Escudo de maná y Meditación (arcano). Definitiva: Lluvia de meteoros (fuego). | Elegir entre fuego, escarcha, rayo y arcano. La cadena **sustituye a «Tormenta»** en la misma casilla y opción (`s1o2`): los rangos guardados se conservan y no cambia el formato de `SkillState`. |
| Fuego | Quemadura: 3 tics en 3 s que suman el 30 % del golpe; no se acumula, un golpe nuevo de fuego la renueva. Sigue aunque el objetivo esté aturdido; se apaga si quien la causó ya no está. Los tics no se bloquean, no son críticos ni se esquivan. | Daño en el tiempo clásico y fácil de leer. Para compensar, Bola de fuego baja de ×2,4 a ×2,0, Llamarada de ×1,8 a ×1,5 y Lluvia de meteoros de ×2,5 a ×2,2 (con la quemadura quedan parecidas a antes). |
| Escarcha | Ralentiza un 40 % durante 3 s (solo criaturas). Si además congela (aturde), los 3 s empiezan a contar al descongelarse. | Control sin aturdir más; que la nova siga sirviendo para escapar. |
| Rayo | Al golpear salta 2 veces al enemigo más cercano (criaturas y jefe, nunca jugadores) a < 6 m del último, con el 60 % del daño; no repite objetivo. Cadena de relámpagos ×1,4, recarga 11 s (Tormenta era ×1,0 en área de 8 m, 12 s). | Varios objetivos sin ser otra área. Evento `cast.chain` con los saltos en orden para dibujarla. |
| Arcano | **Elegido: +15 % de daño a objetivos con estado** (quemado, ralentizado o aturdido). Descartado «atravesar el bloqueo»: las criaturas no bloquean, no haría nada. | Premia combinar: nova o fuego y luego descarga arcana. |
| Luz | Lo que ya tenía (cura, deslumbra = aturde). | Sin cambios de juego; solo aspecto. |
| Sombra / físico | Sin estado extra (el sangrado del pícaro queda como idea). | No inflar el pícaro sin probarlo. |
| Red | Estado en el snapshot como máscara dinámica `EntityState.fx` (1 quemándose, 2 ralentizada; no está en `ENTITY_STATIC_KEYS`). `hit` gana `el` (elemento si no es físico), `dot` (tic de quemadura) y `chain` (salto). | Pocos bytes; el cliente pinta los tics pequeños y las llamas/escarcha mientras dura. |
| Aspecto | `spellFx.ts`: círculo mágico del color del elemento bajo quien lanza y brillo en la mano (se busca el hueso `handslotr` del modelo); orbes con estela (fuego con chispas y humo, escarcha cristalina, arcano con runas), rayo quebrado que se rehace cada 50 ms y saltos de la cadena, meteoros con sombra previa, anillo de fuego, nova con cristales de hielo que brotan, sol con rayos, tajos en media luna o en remolino del color de la clase, onda de choque con polvo y cascotes para los golpes contra el suelo (`vfx: "slam"`), polvo o humo en las cargas, implosión/estallido en el parpadeo. Criaturas quemándose (envoltura naranja y llamas) o heladas (envoltura azul, destellos y suelo escarchado). | Pools fijos: 2 bolsas de partículas, 32 placas con un único shader polar, 10 rayos, 1 InstancedMesh de cristales y 16 envolturas. **Sin luces reales** (ver AGENTS.md: cada PointLight visible cuesta ~25 % de fps); los destellos son placas aditivas. Shaders precalentados al arrancar. |
| Iconos | Barra y ventana K: acento y brillo del color del elemento, y el nombre y efecto del elemento en la descripción. | Que se entienda qué hace cada una. |

Consecuencias:

- Pruebas: `combat-check.ts` añade quemadura (3 tics del 30 %, no se acumula), escarcha (congela y luego ×0,6 de
  velocidad durante 3 s), cadena (2 saltos al 60 %, sin repetir ni pasar de 6 m) y arcano (+15 % al aturdido).
- Medido en navegador (Chrome con GPU, 1100×650, mago contra 4 lobos): con vsync se mantienen 60 fps lanzando sin parar;
  los draw calls suben de ~300 a ~305–345 mientras hay efectos.
- Pendiente de ajustar jugando: si la quemadura y el +15 % arcano hacen al mago demasiado fuerte, si 6 m de salto es
  mucho en manadas, y si la ralentización debería afectar también al ritmo de ataque de las criaturas.
