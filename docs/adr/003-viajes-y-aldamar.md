# ADR 003 — Torre del mago, portales, Forjahonda bajo tierra y Aldamar

Fecha: 2026-11-19 · Estado: aceptada (primer ajuste; cifras y sitios revisables)

## Contexto

Se pidió:
- una torre del mago con portales (al estilo de WoW) para moverse por el mundo;
- un continente lejano rodeado de mar (no de montañas), al que se llega por portal;
- en él, una ciudad pesquera sobre el mar, con cañas mejores en venta y barcas (bote, velero, barco) para ir entre islas;
- y que Forjahonda no esté alineada con la Puerta Este ni sea una montaña, sino que esté de verdad bajo tierra.

El motor es plano: todo está a y = 0. Las colisiones son 2D y solo quien vuela tiene altura.

## Decisiones

1. **Regiones separadas en el mismo plano.** Valdoria y las Cumbres siguen donde estaban. Forjahonda pasa a x ≈ −2600 y Aldamar a x ≈ 3000. Entre regiones no se puede andar: se va por "puertas" (`TRAVEL_GATES`). El servidor sigue siendo una sola zona y el interés por área (`VIEW_RADIUS`) ya separa lo que ve cada uno. *Alternativa descartada:* poner altura de terreno (rampas que bajan de verdad). Habría que tocar movimiento, predicción, colisiones, cámara, NPC, nodos y efectos; es demasiado riesgo para ahora.
2. **"Bajo tierra" = otra región cerrada por roca.** Se baja por la escalera de la Bocamina con un fundido a negro. Abajo no hay cielo (`undergroundAt` = 1 en toda la región). La Bocamina está en las Cumbres, a (452, 118), al final de un camino que tuerce al noreste.
3. **Puertas decididas por el servidor.** Al pisar la zona del umbral, el servidor te mueve al destino y avisa con `travel`. No hay coste ni nivel mínimo (*opinión mía*: así es en WoW con los portales de las capitales). Hay 2 s de espera para que no rebote.
4. **El límite de Aldamar es el mar.** Es un círculo de 640 m alrededor del centro; ahí "las corrientes" no dejan seguir (`clampXZ`). Más allá solo se ve mar con niebla.
5. **Barcas = monturas de agua.** Usan el mismo sistema de monturas ganadas (`mounts`), sin columna nueva en la base de datos. Solo navegan: el centro, la proa y los costados tienen que estar en el agua (`boatFits`). En barca no se lucha pero sí se pesca. Velocidades (*mías*): bote ×1,5, velero ×2,3, carabela ×2,9.
6. **Economía de la pesca (*cifras mías, pendientes de ajuste*).**
   - Cañas: fresno 120 b (pescador nivel 2), altura 450 b (nivel 4; hace falta para los bancos de altura) y Leviatán 1500 b (nivel 7).
   - Barcas: 150, 700 y 2400 b.
   - La Lonja paga el pescado al 80 % de su precio base; el subastador, al 50 %.
   - Pescado de mar: sardina 5, dorada 9, pulpo 28, atún 16, pez espada 34 y perla negra 90.
7. **Criaturas de Aldamar:** se reutilizan tipos que ya existen (jabalíes, arañas, bandidos como contrabandistas y esqueletos como ahogados). No hay tipos nuevos.

## Consecuencias

- `clampX`/`clampZ` desaparecen: hay que usar `clampXZ`.
- Lo de cada región nueva se añade al final de las listas deterministas, para no mover ids.
- La región de Aldamar se construye en el cliente la primera vez que te acercas, con un pequeño parón que tapa el fundido del portal.
- Pendiente:
  - un barco de pasaje (ferry) con ruta fija;
  - criaturas marinas propias;
  - elegir barca en el inventario (ahora va la más rápida);
  - sonido de olas en la costa;
  - probar en un PC con GPU el rendimiento del mar a pantalla completa.

## Cambio (mismo día): la torre al castillo y los portales a la azotea

- A petición del jugador, la torre se movió de junto a la Plaza Mayor al patio del castillo (lado este, puerta al sur). Encaja con la descripción del mago: «estudió en la torre del castillo». La plaza recupera sus casas.
- Los portales están en la azotea, a 30 m, para poder llegar con montura voladora. Como la mayoría de clases no vuela, en el vestíbulo hay un círculo de luz que sube (y arriba otro que baja). Para eso se añadió un "suelo elevado" mínimo (`floorAt`), limitado a la azotea; no es un sistema general de alturas.
- Enemigos: reaparición un 30 % más lenta (lobo 13 s … trol 45 s) y 5,5 m de separación mínima entre puntos de aparición (antes 4). Cifras mías.

## Cambio (después): fuera la torre; los portales, en una sala del castillo

- La torre del mago se quitó (y con ella la azotea, los círculos de luz y el suelo elevado `floorAt`). En su lugar, las dos alas del patio del castillo son ahora salas huecas y amuebladas: la Sala de los Portales (este) y la Biblioteca Real (oeste). Los portales están dentro de la primera; el archimago Eldrin, también. La biblioteca tiene a Sabina, la archivera.
- Se quitaron cuatro torrecillas decorativas del patio para hacer sitio, y se acortaron las dos alas macizas del fondo.
- Al revisar esto apareció un fallo anterior: las pasarelas y el viaducto se referían a las torres por su índice en la lista, que se descolocaba al quitar una. Ahora buscan cada torre por su posición.
- Césped: matas de hierba en la GPU alrededor de la cámara y más matices en el suelo (ver AGENTS.md, «Césped»).
