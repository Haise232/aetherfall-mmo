# ADR 004 · Barcos de línea en Aldamar

Fecha: 2026-11-23 · Estado: aceptado (cifras de primer ajuste, revisables)

## Contexto
Se pidió que Puerto Escama fuera una capital "con barcos moviéndose entre puertos como en el WoW": navíos que van de
puerto en puerto con horario y en los que el jugador sube, se queda en cubierta y le llevan.

## Decisiones
1. **Horario determinista, sin mensajes nuevos.** La pose de cada barco sale solo de la hora del servidor
   (`tick × TICK_MS`) con `shipPose(línea, ms)` (`shared/ships.ts`). El servidor la usa para llevar a los pasajeros; el
   cliente la calcula con la hora estimada a partir de los snapshots (`shipClock` en `main.ts` = reloj de los snapshots
   + medio rtt). No hay entidades "barco" en la red ni en la base de datos.
2. **Dos líneas con el mismo periodo, desfasadas medio ciclo**, que comparten el Muelle de Ultramar (cabeza en T del
   muelle mayor) sin coincidir nunca: *La Sirena* (norte: Gaviotas, Atolón de Coral, Faro) y *La Estrella del Sur*
   (sur: Tortuga, Naufragio). Periodo ≈ 294 s, espera en cada parada ≥ 28 s, aviso de salida (campana) 10 s antes.
   Velocidad 8 m/s con aceleración 0,55 m/s². Gratis (lo paga "el Almirantazgo"). *Opinión mía:* cifras a ajustar.
3. **Rutas**: polígono de control (tramo recto de 40 m centrado en cada atraque + puntos de paso) con las esquinas
   redondeadas por arcos de radio 24 m (`fillet`), remuestreado cada 0,5 m. Se comprueba que el casco pasa a más de
   12 m de cualquier costa y que no hay saltos ni giros bruscos (`tools/bots/ships-check.ts`).
4. **A bordo** = dentro del rectángulo de cubierta en el marco local del barco (`aboardShip`; atracado, también la
   franja hasta el muelle). Cada tick, el servidor lleva a quien estaba en cubierta de la pose anterior a la nueva
   (`carryPoint`, y gira su orientación) antes de nada; tras moverse, `shipConstrain` impide atravesar los palos y la
   toldilla y, navegando, caer por la borda. A bordo no se nada. Volando no te lleva.
5. **Cliente**: la predicción propia hace lo mismo cada fotograma (y lleva también el historial, el destino del clic y
   la última posición del servidor); la reconciliación lleva la posición del servidor al barco de ahora antes de
   comparar (si no, el desfase de hora haría corregir sin parar). A los demás se les interpola 100 ms en el pasado y
   luego se les pasa del barco de ese instante al barco que ves. Altura de cubierta visual (`SHIP.deckY`).
6. Valdoria no tiene costa: el viaje entre continentes sigue siendo por portal. Un puerto en Valdoria queda pendiente.
