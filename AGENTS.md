# Notas para agentes de código

## Convenciones del proyecto

- Monorepo con `packages/shared` (lógica y datos compartidos) y `apps/client` / `apps/server`.
- TypeScript estricto. Ejecuta `npm run typecheck` y `npm run build` después de cualquier cambio significativo.
- El cliente usa Three.js con gráficos procedurales (geometrías básicas, canvas para texturas).
- El servidor es autoritativo: el cliente envía intenciones, el servidor valida y difunde snapshots.
- No modifiques la base de datos SQLite manualmente; el servidor migra columnas automáticamente en `store.ts`.

## Cómo probar

```bash
npm run typecheck
npm run build
npm run dev
```

Luego abre `http://localhost:8787`.

Skills del proyecto (`.claude/skills/`): `/verificar` (typecheck, todas las pruebas de `tools/bots/*-check.ts` y build), `/probar` (copia de prueba en el puerto 8788 con `DB_PATH=:memory:`, sin tocar `valdoria.service` ni `game.db`) y `/confirmar` (commit en español sin atribución a Claude, actualizando antes `AGENTS.md` y la memoria).

## Puntos clave del código

### Clases y aspectos
- Definidos en `packages/shared/src/classes.ts`.
- `LookSel = [ClassId, styleIndex, toneIndex]`.
- Los estilos pueden marcar `hidden: true` para no aparecer en la creación inicial (útil para transformaciones).
- `blessedLook(look)` convierte Mago → Mago de la Luz y Caballero → Paladín.
- Las formas bendecidas son estilos con campos propios (`title`, `color`, `glow`, `aura`, `unarmed`, `shield`, `skills`). Usa siempre `skillsOf(look)` y `lookColor(look)` en vez de `classOf(...).skills/.color`.
- Habilidades: cualquier `SkillDef` puede llevar `heal` (fracción de vida máxima); el tipo `heal` solo cura. El servidor emite el evento `heal`.
- Al completar un rezo el servidor emite `bless` (`transformed` si cambió de forma); el cliente lo dibuja con `fx.bless`.

### Misiones
- Catálogo en `packages/shared/src/quests.ts`: `QUESTS`, `NPCS`, `JOBS`.
- Progresión en el servidor (`apps/server/src/zone.ts`):
  - `progressKill` / `progressCollect` se llaman al matar o recibir loot.
  - `progressPray` se llama desde el cliente con `questProgress`.
  - `talkToNpc` / `advanceQuest` / `completeQuest` manejan la entrega.
- Persistencia: columnas `quest`, `quest_count`, `completed_quests` en SQLite.

### Misiones principales y secundarias (guiado y cadenas)
- `QUESTS` en `quests.ts`: `kind` "main" (una sola cadena, `MAIN_CHAIN`, capítulos) o "side". Tipos `talk` (habla con `target`), `kill`, `collect`, `pray`, `visit` (`place`). `turnIn` (a quién se entrega), `minLevel`/`job`/`requires` (`questLock`), `next` (la siguiente se acepta sola), recompensa con `coins`.
- Servidor: principal en `p.quest`/`questCount`; secundarias en `p.sides` (columna `side_quests`, máx. `MAX_SIDE_QUESTS`). Mensajes `questAccept`/`questAbandon`; `questTalk` entrega/completa todo lo de ese NPC. Bloqueadas por requisito no avanzan. Partidas sin principal siguen con `resumeMain`. Las continuaciones abandonadas se vuelven a ofrecer (`offersOf`).
- Guiado (`questGuide.ts`): `questStep` da el texto y el destino (NPC, zona de la criatura, punto de recolección o lugar); `npcsWithOffers` = NPC con "!". Cliente: panel con todas (clic = seguir; la seguida mueve la flecha y el minimapa; si la principal está bloqueada sugiere el "!" más cercano), diálogo con fichas (Entregar/Aceptar), diario con J (`ui/quest.ts`).
- Pruebas: `npx tsx tools/bots/quest-check.ts`.

### Rezar
- Cliente inicia rezo con `F` cerca de `GODDESS_STATUE` (al fondo de la nave de la catedral, a menos de `PRAY_RANGE`).
- Duración 21 s, con fade out del audio y del aro de luz en el último segundo.
- Al terminar envía `{ t: "questProgress", kind: "pray" }`.
- La transformación se aplica en el servidor y se sincroniza por snapshot.

### Catedral
- Es hueca y transitable: medidas en `CATHEDRAL` (`packages/shared/src/world.ts`), geometría en `cathedral()` (`apps/client/src/world/buildings.ts`).
- Los muros son losas (se ven por fuera y por dentro); si cambias medidas, actualiza también sus colisionadores en `COLLIDERS` y `CATHEDRAL_ROOMS` (límites de la cámara interior, usados en `main.ts`).
- Los colisionadores con `y0` (tejados) solo afectan a quien vuela por encima de esa altura.

### Gran salón del castillo (salón del trono)
- Hueco y transitable: se entra por el arco de la puerta del castillo (`HALL.gateZ`). Medidas en `GREAT_HALL`/`HALL` y muebles en `HALL_PROPS` (`shared/world.ts`): el servidor saca de ahí las colisiones y el cliente los dibuja (`hallInterior` en `castle.ts`, muros en `greatHall` de `buildings.ts`).
- La cámara usa sus entradas en `INTERIOR_ROOMS`. Si cambias medidas, revisa las torres de `CASTLE_TOWERS` que lo rodean (no deben invadir el salón).
- NPCs: Reina Isolda, el senescal Bertrand y la juglar Lira (`NPCS` en `quests.ts`).

### Interiores (Gremio y casas-taller)
- `isEnterable(b)`: el Gremio y las casas con `style: "workshop"`. Marco local y muebles en `interiorFrame` / `interiorProps` (`shared/world.ts`): el servidor saca de ahí las colisiones y el cliente los dibuja (`interiorShell` / `furnish` en `buildings.ts`).
- Las plantas huecas (`hollowFloors`) se dibujan con paños de muro; las de arriba siguen siendo macizas. La cámara usa `INTERIOR_ROOMS` (catedral + interiores).
- El maestro del gremio y el peletero están dentro del Gremio.

### Cuentas (beta)
- `apps/server/src/auth.ts`: registro e inicio de sesión (scrypt con sal, asíncrono), bloqueo de 1 min tras 5 fallos, sesiones de 30 días guardadas como hash SHA-256 del token. Tablas `accounts` y `sessions`; columna `characters.account`.
- Protocolo: `register`, `login`, `resume` (token recordado), `logout`; el servidor responde `auth` (con los personajes de la cuenta) o `authError`. `join` exige sesión y que el personaje sea de la cuenta (`MAX_CHARS` por cuenta). Los personajes antiguos sin dueño los reclama la primera cuenta que entre con ese nombre.
- El servidor real exige cuenta; `ALLOW_GUEST=1` permite entrar sin ella (bots locales). `new Zone(send, store)` sin tercer argumento no la exige (pruebas en proceso).
- Cliente: `ui/login.ts` (Entrar / Solicitar cuenta, cambio de contraseña temporal y selección de personaje); el token va en `localStorage` como `session`. Píldora de conexión (`offline()`), Mostrar/Ocultar y aviso de Bloq Mayús, último usuario en `lastUser`, validación del nombre en vivo, vista «Solicitud enviada» (`showRequested`, tras el mensaje `registered`), medidor de seguridad de la contraseña nueva, fichas de personaje con color de clase y atajos 1–3, controles plegables (`keysOpen`).

### Administración (beta por invitación)
- Registro = solicitud pendiente (sin contraseña). Un administrador la aprueba en el panel (`ui/admin.ts`) y se genera una contraseña temporal (`must_change`): el jugador debe cambiarla (`changePass`) antes de jugar. Columnas `role`, `status`, `must_change`, `note` en `accounts`.
- Primer arranque del servidor real: crea `admin` con `ADMIN_PASSWORD` o, si no hay, `admin` (obliga a cambiarla al entrar). `ADMIN_RESET=1` la restablece. Los administradores entran directos al panel.
- Panel: solicitudes (aceptar/rechazar), cuentas (contraseña temporal nueva, bloquear), conectados (expulsar → mensaje `kicked`), eventos del mundo (`WORLD_EVENTS`: `xp2`, `gather2`, `wolfmoon`, con duración; mensaje `world`) y avisos (evento `announce`). Mensajes `admin` con `AdminOp`; el servidor comprueba rol y que la contraseña ya no sea temporal.
- `ui/admin.ts` lleva su CSS dentro. Casillas de cifras que llevan a su pestaña, buscador con resaltado, recuadro de la contraseña temporal con Copiar. Las acciones peligrosas (rechazar, bloquear, expulsar, terminar evento, enviar aviso) se confirman con un segundo clic en 3 s (`confirmed`), sin `window.confirm`. El refresco automático (`adminState` llega tras cada acción) no repinta mientras escribes el aviso o hay un botón armado.

### Modo administrador (personaje al máximo)
- Las cuentas con `role: "admin"` (y sin contraseña temporal) juegan con todo al máximo: `adminMax` en `zone.ts` al entrar, al cambiar de clase y al reiniciar habilidades (nivel `ADMIN_LEVEL`, todas las habilidades con `maxedSkills`, oficio `ADMIN_JOB_LEVEL`, todas las monturas y barcas, caña del Leviatán y herramientas, `ADMIN_COINS`; constantes en `shared/progression.ts`).
- Ñ (cliente, solo si `account.admin`) manda `adminForm`: pasa a la siguiente de `ADMIN_FORMS` (cada clase y cada estilo con `title`: bendecidas y escuelas de mago) en cualquier sitio, conservando el tono. La forma nueva llega en el snapshot y el cliente lo hace visible: `onAdminForm` (columna de luz del color de la clase con `fx.transform`, alas si es bendecida, destello de pantalla, sacudida y rótulo `#formbanner` con su nombre); el cambio de forma ajeno (gremio, bendiciones) se marca con un destello suave (`onLookChange`, sin duplicar la bendición).
- Pruebas: `npx tsx tools/bots/admin-check.ts`.

- Selector (`ui/formPicker.ts`): Ñ abre una cuadrícula con todas las `ADMIN_FORMS` (nombre, pasiva y habilidades; atajos 1-0 y Q-U, Esc o Ñ cierra) y manda `adminForm {form}` con la elegida (sin `form`, pasa a la siguiente).

### Habilidades que cambian el entorno
- Reglas en `shared/env.ts`: `envOfArea(sk)` / `envOfStrike(sk)` dicen qué marca deja cada habilidad (quemado, escarcha, cráter, rayo, mojado, luz, flechas) y si derriba o quema árboles (`fell`, `fellR`). `TREE_COLLIDERS` (mismo índice que `TREES`) y `Collider.off`: un árbol caído deja de chocar.
- Servidor (`zone.ts`): `fellTrees` en las habilidades de área (nunca en zona segura); vuelven a crecer a los `TREE_REGROW_SEC`. Evento `fell {trees, x, z, how}` y en el snapshot `felled` (pares árbol, forma).
- Cliente: `world/envFx.ts` (calcas en el suelo, cráteres con piedras, carámbanos, ascuas, flechas clavadas, golpes en muros cercanos con grietas, hollín o escarcha, árboles que caen o arden y tocón; todo con pools fijos) y `grass.setSpots` (hierba quemada, helada, aplastada o mojada). Árboles por instancia en `lobby.trees`.
- Agujeros de verdad (`holes` en `EnvImpact`: Terremoto y golpes sísmicos, meteoros, definitivas de rayo): disco de plantilla que recorta el suelo (`world/stencil.ts`: `holeable(mat)` en todo material de suelo o pegado a él, incluido el plano exterior `outer` de `lobby.ts`, que está justo debajo) y cuenco de tierra; la hierba desaparece dentro (zona de tipo 5) y los personajes bajan con `envFx.groundAt`. El renderizador necesita `stencil: true`. Si añades un suelo nuevo, márcalo con `holeable` o tapará los agujeros.
- Pruebas: `npx tsx tools/bots/env-check.ts`. En el navegador con `?debug`: `__envFx.area(skillDef, x, z)` provoca las marcas y agujeros sin lanzar nada.
- Las escenas épicas abren sus propios agujeros con `envFx.hole(x, z, r, d)` (dependencia `hole` de `createEpic`): la Espada del Juicio deja un cráter enorme con luz fundida y grietas de oro, la Ecatombe un cráter vitrificado y cráteres pequeños de los rayos gordos, y Yggdrasil la sima por la que baja la cámara a la cárcel de raíces.
- Fuego en el terreno: las zonas de hierba quemada (tipo 1) llevan su edad en la parte decimal del tipo (`k = 1 + s/100`, lo pone `envFx` al pasarlas a `grass.setSpots`): el sombreador hace avanzar un frente de llamas desde el centro (puntas al rojo con brillo propio) y deja brasas y rastrojo negro; `burnFront` echa llamas y humo por el frente. Los árboles de pie alrededor de un fuego (`charTrees`, radio ×1,3) se chamuscan (color de instancia), arden y humean en la copa y se recuperan a los ~150 s.
- Nieve en todo el mapa (`world/snowCover.ts`): `SNOW.value` (0..1) cuaja en ~20 s mientras dura el clima `snow` (la Era de hielo deja 240 s) y se derrite en ~45 s. `snowable(mat, "ground" | "top")` (llámalo después de cualquier otro `onBeforeCompile`; encadena y tiene su propia clave de caché de programa) en suelos, caminos, copas y rocas de Valdoria y Aldamar; la hierba se blanquea y se hunde y las flores desaparecen. `?debug`: `__snow.value = 1`, `__weather.start("snow", 240)`.
- Hierba: además del viento, ondas de brillo de las ráfagas (`vWave`) y corros de otro tono (`vHue`).
- Era de hielo (`blizzard`, radio 34): deja un campo (`EpicDef.field`: `sec`, `every`, `mult`) que el servidor lleva en `Zone.fields` (`stepFields`: tic de daño sin aturdir y ralentización a los enemigos dentro). El cliente mantiene el glaciar, la capa de hielo, la corona de témpanos y la aurora lo mismo (`HOLD = field.sec`) y luego se derrite. Los árboles del área se congelan (`charTrees(..., true)`): la escarcha va codificada en la parte entera del color de instancia (`frostColor` de `snowCover.ts`) y la pinta el sombreador de `snowable`. Pruebas: `npx tsx tools/bots/field-check.ts`.
- Marcas del suelo más duraderas (`MARK` en `envFx.ts`: quemado y cráteres 300 s, escarcha 150 s; agujeros `HOLE_LIFE` 300 s).
- La Creación (Mago de la Luz) es una «Génesis»: el Creador es un ser de luz (`etherealize`: translúcido con fresnel dorado, hay que reaplicar el brillo cada fotograma porque `Character.update` lo reinicia), con tres pares de alas (`wingMat`), un mandala de halo y otro en el suelo (`mandalaTex`). Al soltarla, el mandala se abre, brota un prado de flores de luz (`meadow`, 40 s), mariposas de luz y una columna de luz sobre cada aliado (`EpicDeps.friends`).
- Definitivas alternativas (`ALT_ULTIMATES` en `progression.ts`, por título de forma): la casilla 4 tiene varias opciones como las demás (claves `u`, `u1`, `u2`…; no reordenar), se eligen con `skillPick {slot: 3}` (cambiar cuesta 2 s de recarga y la de la definitiva se mantiene) y se guardan en `pick[3]`. Si la forma no tiene esa opción, se usa la suya. El Mago de la Luz tiene «El Juicio de las Estrellas» (`starfall`): portal estelar durante el conjuro (cámara de la tormenta), siete estrellas fugaces, constelación en el suelo con líneas y lazos de luz a los enemigos aturdidos, y un campo de 15 s (`field.slow`) que daña y ralentiza.
- Probar definitivas épicas con `?debug`: `__epic(clave, s)` conjura y suelta (clave de `EPICS`: `divine_sword`, `ecatombe`, `yggdrasil`...). En máquinas lentas (el `dt` se limita a 0,1 s): `__epic(clave, 0)`, `__epicStep(s)` (adelanta la escena y la cámara de cine) y `__epicRelease(clave)`.

### Animaciones compartidas (personajes vivos)
- `public/models/anim/RigMedium.glb` (KayKit Character Animations 1.1, solo clips): `sharedClips()` de `models/character.ts` se los añade a todo `Character` (sin pisar los propios) y a los `RigMob` con `shared: true`.
- `Character`: `opts.gait` (A/B/C: cada vecino anda distinto), guardia tras luchar (`fightT`, `stance()` según el arma), gesto suelto de reposo (`Idle_B`), `gesture()` para los gestos del chat. Los PNJ saludan con `Waving`.
- Esqueletos nuevos (`skeleton_minion`, `skeleton_rogue`, `skeleton_mage` en `mobs.ts`, modelo en `models/mobs/skeletonKin.ts`): comparten el claro del guerrero; el hechicero lanza una llama fatua a distancia (`kite`).

### Progresión de habilidades y de clase
- `shared/progression.ts`: casillas 1–3 con tres opciones cada una (`skillOptions`: la de la clase o forma bendecida y dos de `ALT_SKILLS`, que se desbloquean a nivel 3 y 8 con un punto) y la definitiva (4) de `ULTIMATES`, a nivel `ULT_LEVEL`. Estado `SkillState` (`ranks` por clave `s{casilla}o{opción}` / `u`, y `pick` de cada casilla); usa `equippedSkills` para lo que se lanza y `rankedSkill` para aplicar el rango.
- Un punto por nivel (`freePoints`); `canRankUp` valida. Mensajes `skillUp {slot,opt}`, `skillPick {slot,opt}` (cambiar cuesta 2 s de recarga) y `skillReset` (fuera de combate). El evento `cast` lleva la clave `k`. Cambiar de clase devuelve los puntos. Se guarda en `InvState.skills` y en la columna `skill_ranks` (JSON; `validSkills` acepta el formato antiguo).
- Títulos de clase por nivel (`CLASS_TITLES`, `CLASS_RANK_LEVELS`): +5 % de vida y daño por rango, aplicado en `playerStats`.
- Cliente: ventana `ui/progression.ts` (K), barra `ui/skills.ts` (rangos, definitiva bloqueada) y barra superior `ui/topbar.ts` (I, K con los puntos sin gastar, M).
- Sonido ambiente: `world/ambience.ts` (agua, pájaros, grillos, viento, hojas; WebAudio sintetizado; `renderTest` para medir con OfflineAudioContext).

### Aspecto de los magos
- `Mage.glb` es el Mago de KayKit Adventurers 2.0 (cara de la ilustración del pack) con los clips compartidos y bastón, varita y libro (`tools/assets/build-mage.mjs`). El bastón va girado para quedar de pie en reposo (en el `handslot` de la mano, «arriba» es −X).
- Escuelas: cada una con su `palette` (túnica, ribetes, sombrero y gemas; sin `tint`, que teñía también la cara) y su arma en `unarmed` (fuego, hielo y agua: bastón; rayo: varita y libro). `playerLook` pone `focus` = elemento de la escuela y `Character.syncFocus` cuelga en la punta del arma el foco de `models/magicFocus.ts` (llama, cristal con esquirlas, arcos eléctricos, orbe de agua con anillo).
- `?debug`: `__char(clase, estilo, dx, dz)` pone un personaje de muestra junto al tuyo (para comparar aspectos). Ojo: el servidor guarda en memoria lo que sirve de `dist`; si cambias un .glb (mismo nombre), reinícialo antes de probar.

### Pasivas y monturas
- `passive` (`PassiveDef`) y `mount` (`MountId`) en cada clase; las formas bendecidas pueden sobrescribirlos en su estilo. Usa `passiveOf(look)` y `mountOf(look)`.
- Las pasivas las aplica el servidor (`damage`, `step`, enfriamientos en `skill`); el cliente replica velocidad y enfriamiento para la predicción y la barra.
- Solo la escoba vuela (`MOUNTS[...].flies`); `fly` en el protocolo significa "montado".
- Control de vuelo (`control()` en `main.ts`): W vuela recto; Espacio sube y Shift/C baja. Solo mientras diriges la cámara con el ratón (botón derecho o V) avanzar sigue la mirada, respecto a la inclinación que tenía al empezar (`flyRef`); antes se medía contra una inclinación fija y con la cámara baja se subía sin parar. Sin subir ni bajar, `pred.y` se acerca a la `y` del servidor.

### Cielo y ciclo de día y noche
- `apps/client/src/world/sky.ts`: cúpula con shader (degradado, sol, luna, estrellas, nubes) y control de luces, niebla, farolas y ventanas.
- La hora sale de `Date.now()` y `DAY_CYCLE_SEC` (shared): todos los clientes coinciden sin mensajes. `?hora=21` en la URL fija la hora para pruebas.
- `sky.night` (0 día, 1 noche) es el factor que enciende farolas y ventanas; úsalo para lo nocturno. De noche: luna fría direccional más fuerte que el relleno del cielo (contraste), halo de luna, resplandor en el horizonte y niebla azul más cercana.
- `world/nightLights.ts`: charcos de luz en el suelo (InstancedMesh aditivo con textura radial de canvas) y halos (`THREE.Points`) en farolas de avenida y de parque, braseros y farol del embarcadero, más una linterna tenue sin sombra sobre el jugador (PointLight visible solo de noche). Cada PointLight visible cuesta mucho (una más bajó ~25 % los fps) y cambiar cuántas hay recompila todos los materiales: ahora lo gestiona `world/lightBudget.ts` (ver «Carga y fluidez»). No añadas luces reales para efectos nocturnos: usa planos/sprites aditivos.
- `world/fireflies.ts`: ~770 luciérnagas en un único `THREE.Points` con shader (deriva, parpadeo y fundido por distancia en GPU; la CPU solo pone uniforms). Enjambres deterministas en parques, orilla del lago, bordes del bosque y prados; nunca en calles, mercado ni edificios. Visibles a < 80 m del jugador, con `sky.night` > ~0,35.

### NPCs
- Renderizados con `createNpcs` en `apps/client/src/world/npcs.ts`.
- Cada NPC tiene hitbox, etiqueta de nombre, `!` de misión y flecha guía.
- El diálogo se maneja en `apps/client/src/ui/quest.ts`.

### Oficios de recolección
- Oficios: Pescador, Peletero, Recolector y Minero (`JOBS` en `quests.ts`). Reglas, botín y puntos en `packages/shared/src/gather.ts` (`GATHER`, `GATHER_LOOT`, `GATHER_NODES`, `GATHER_TOOL`).
- E interactúa: habla si hay un NPC al lado; si no, empieza la faena en el recurso más cercano (mensaje `gather`). Durante la faena, E (y en la picada también el clic) manda `hook`. El servidor valida oficio, herramienta, distancia y que el punto no esté agotado; la faena se cancela al moverse, atacar o montar.
- El maestro del gremio entrega la herramienta al elegir oficio (y al entrar, si falta). Cambiar de oficio reinicia su nivel.
- Snapshot: `down` (puntos agotados), `act` en la entidad (faena en curso), `skinned` (lobo ya desollado). Eventos `note` (aviso privado), `gathered`, `bite`, `fishMiss` y `perfect`; mensaje `hook`.
- Cliente: `world/nodes.ts` (vetas, matas, bancos de peces, destellos de tu oficio), `ui/gather.ts` (barra de faena), rombos verdes en el minimapa.
- Herramientas en la mano y animación de faena (para todos, según `act` del snapshot y los eventos): `models/tools.ts` (caña en tramos que se dobla con anillas y carrete, hoz, pico, cuchillo, cesta en la mano izquierda al recoger hierbas y nasa en la cadera al pescar, flotador y pez), `Character.setTool` (cuelga de `handslotr` y oculta el arma; giro por herramienta en `TOOL_ROT`) y `Character.setWork` (capa por código encima del mezclador, como el nado: agachado con tajo de hoz, de rodillas con el cuchillo, lanzar/sostener/cobrar con la caña; el pico recorre el clip `2H_Melee_Attack_Chop` según la fase). Todo lo del mundo (sedal en curva, flotador que cabecea y se hunde, pez volando a la cesta, hojas, chispas y lascas, sacudida de la mata con `nodes.poke`) en `world/gatherFx.ts`; sonido sintetizado en `world/gatherSound.ts` (`renderTest`).
- Pesca con picada (`FISHING` en `gather.ts`): el servidor programa la picada (`fishBiteDelay`) y emite `bite {id}`; hay `window` s (+ el rtt que el cliente manda en `ping`, acotado a `maxLag`, + un tick) para mandar `hook` (E o clic). A tiempo: captura con `rarityBonus` niveles de más en la tirada de rareza. Tarde o sin pulsar: `fishMiss` y vuelve a lanzar solo (la faena sigue hasta que te mueves). Pulsar antes de la picada (ya lanzado) asusta al pez: `fishMiss {early}` y otra espera; mientras lanza o recoge, pulsar no cuenta. Así aporrear E nunca pesca.
- Ritmo en hierbas y mineral (`RHYTHM`): cada golpe dura `period` s; `hook` con la fase en la zona dorada (descontando el rtt) es un golpe perfecto (`perfect {id}`, la faena termina `bonus` s antes). Un intento por golpe. Sin pulsar, todo dura lo de siempre. La barra (`ui/gather.ts`) dibuja el cursor y la zona; en la pesca, "¡Pica! (E)" grande mientras dura la ventana.
- Pruebas: `npx tsx tools/bots/gather-check.ts`.
- Rarezas: `RARITIES` en `items.ts` (común, poco común, rara, épica, legendaria; multiplican precio y experiencia de oficio). Cada recurso recolectable tiene sus variantes registradas en `ITEMS` con id `base@r` (r = 1..4); usa `baseItem`, `rarityOf`, `withRarity`. La tirada (`rollRarity`) mejora con el nivel del oficio; los puntos ricos (`rollRichness`, `rich` en el snapshot) brillan de su color y la garantizan a menudo. Las misiones de recolectar cuentan cualquier rareza.

### Casa de subastas y moneda
- Moneda: besantes (`coins` del personaje, columna en SQLite). Entra dinero solo vendiendo recursos al subastador (`npcBuyPrice`, la mitad de `basePrice`).
- Reglas y constantes puras en `packages/shared/src/market.ts` (tasa 2 % al publicar, impuesto 5 % al vender, límites, `isTradable`). Solo se comercian recursos.
- Servidor: `apps/server/src/market.ts` (`MarketBook`: libro en memoria, casado precio-tiempo sin cruzar con uno mismo, transacciones SQLite, tabla `market_orders`). `zone.ts` solo valida acceso (distancia `MARKET_RANGE` al subastador, rate limit) y delega. Regla: jugador conectado = se modifica su `Ent`; desconectado = SQL (`addCoins`/`addItems`).
- Protocolo `mk*` en `protocol.ts`; eventos `sold`/`bought`.
- Cliente: ventana `ui/market.ts` (se abre desde el diálogo de Odalric), plaza 3D `world/market.ts` (pavimento, mostrador, tablón de precios con `setBoard`, puestos `MARKET_ROW`). Posiciones en `world.ts` (`MARKET_SQUARE`, `AUCTIONEER`, `PRICE_BOARD`...).
- Pruebas: `npx tsx tools/bots/market-check.ts`.

### Colisiones
- Todas en `COLLIDERS` (`shared/world.ts`); el servidor las usa para todos y el cliente para predecir. Lo que se dibuje a la altura del cuerpo (0,5–1,8 m) fuera de la huella de un edificio necesita su colisión aquí, con la misma fórmula de posición que el dibujo (`faceXZ` = `onFace` del cliente).
- Cámara: `rayBlockDist` (solo obstáculos grandes y altos) y `INTERIOR_ROOMS` para los interiores.
- Auditoría: guion que construye la escena en Node y cruza geometría con colisiones (ver memoria del proyecto).

### Barrios, parques y descanso
- `shared/parks.ts`: `DISTRICTS` (nombre, color, paletas de casas), `PARKS`, `PARK_PROPS` (huellas = colisiones), `SEATS`, `TOWNSFOLK_SEATS` (reservados a vecinos), `EMOTES`. `districtAt(x,z)` está en `world.ts` (parks.ts no importa nada para evitar ciclos).
- Sentarse: mensaje `sit`; el servidor fija la postura (`pose` en la entidad), cura `REST_REGEN` fuera de combate y levanta al moverse, atacar, montar o recibir un golpe. Gestos por chat (`/saludar`, `/aplaudir`, `/vitorear`, `/sentarse`, `/tumbarse`) → evento `emote`.
- Cliente: `world/parks.ts` (parques y vecinos), `Character.setPose`, rótulo `#district` al cambiar de barrio y nombre del barrio en el pendón del minimapa.

### Inventario
- `ui/inventory.ts`: ficha, equipo, oficio con su herramienta y mochila en cuadrícula con pestañas. Cada ítem tiene `cat` (icono y pestaña) en `items.ts`.

### Cambio de clase/oficio
- Protocolo: `changeClass` y `job`.
- UI: selector de clase reutilizable (`createCreator` en modo `changeClass`) y diálogo del gremio.

### Jefe dragón y montura de dragón
- Modelo `public/models/Dragon.glb` ("Dragon Rigged" de na3ee1, **CC-BY 3.0**: mantener el crédito en `CREDITOS.md` y el README). Trae esqueleto pero no animaciones: `models/dragon.ts` (`Dragon`) anima por código girando huesos sobre ejes del modelo (alas `ShoulderL/R`, `ForearmL/R`, cola `Tail001..007`, cuello `Spine007/009`, `Jaw001`; GLTFLoader quita los puntos de los nombres) y dibuja el aliento de fuego. `createLair` dibuja la guarida (`DRAGON_LAIR` en `world.ts`, sin árboles ni lobos alrededor).
- Servidor: evento del mundo `dragon` (panel → Eventos) → `syncDragon` crea una entidad `kind: "boss"` con las cifras de `DRAGON` (`sim.ts`). IA en `stepDragon` (persigue sin alejarse de la guarida; sin nadie vuelve y se cura), mordisco normal y `breath` en cono (evento `breath`). Al morir (`dragonSlain`): experiencia a quien luchó y la montura `dragon` a quien hizo al menos `minShare` del daño; el cadáver se va a los `despawnSec` y el evento termina.
- `Dragon` monta el modelo en su pose de enlace (`skeleton.pose()`: el GLB trae el ala derecha doblada). Materiales procedurales con `onBeforeCompile` (escamas, membrana, ojos emisivos), aliento en `models/dragonFx.ts` (`FireFx`: inspira 0,4 s y escupe 1,2 s). API: `ready`, `bone()`, `roar()`, `flinch()`, `lookAt()`, `busy` y callbacks `onWingbeat`/`onBreath`/`onRoar`.
- Montura: silla y arreos en `models/dragonSaddle.ts` (se ajusta al lomo con un rayo), sonido sintetizado en `world/dragonSound.ts` (alas, rugido, fuego; con `renderTest`). La guarida sale en el minimapa (`ui/minimap.ts`).
- Monturas ganadas: `Ent.mounts`/`mountSel` (columna `mounts`, JSON `{have, sel}`), en `InvState.mounts`/`mount` y `EntityState.mount`. Usa siempre `mountFor(e)` en el servidor y `mountIdOf(state)` en el cliente (no `mountOf(look)` a secas). Mensaje `pickMount` (selector en el inventario).

### Enemigos por niveles
- Catálogo en `packages/shared/src/mobs.ts` (`MOBS`, `mobOf`, `MOB_SPAWN_POINTS`; separación mínima entre puntos `MOB_SPACING`): lobo 1, jabalí 3, araña 5, bandido 7, esqueleto 9, trol 12, cada uno con sus cifras, botín, experiencia y zona. Las zonas (`MOB_ZONES` en `world.ts`) son claros sin árboles para que se vea el combate. Solo se desuellan los que tienen `skin`.
- Servidor: `spawnMob`, y en `step` las cifras salen de `mobOf(e.mob)`; `reward(p, id)` usa el botín y la experiencia del tipo y `progressKill(p, id)`. El snapshot lleva `mob`.
- Cliente: `models/mobs/` (registro `createMobModel` en `index.ts`, contrato `MobModel` en `types.ts`). Animales en `animals.ts` (lobo y araña: modelos CC0 de Quaternius en `public/models/mobs/`; jabalí procedural en `quadruped.ts`). Humanoides en `humanoids.ts` (bandido = KayKit Rogue_Hooded repintado; esqueleto = KayKit Skeletons, CC0; trol = rig del Barbarian deformado en `troll.ts`; carga común en `rig.ts`). Créditos en `public/models/mobs/CREDITOS-*.md`.

### PvP (combate entre jugadores)
- Reglas en `PVP` (`shared/combat.ts`): solo se pegan dos jugadores con el modo activado y fuera de zona segura; daño ×`dmgMult`; para quitarse el modo hacen falta `offAfter` s sin combate contra jugadores (`Ent.pvpAt`). Sin recompensa por matar a otro jugador.
- Servidor: `hostile()` es la única puerta (golpes, áreas, autoataque; antes las áreas dañaban a cualquier jugador cercano). Mensaje `pvp {on}`; snapshot `pvp`. Al perder el modo, quien lo tenía de objetivo lo suelta.
- Cliente: `/pvp` en el chat o el botón `#pvpbadge`; `isFoe(state)`/`isPvpFoe` deciden qué se puede seleccionar y atacar (Tab incluido); nombre con ⚔ en rojizo; aviso «⚔ X ha derrotado a Y».
- Pruebas: `npx tsx tools/bots/pvp-check.ts`.

### Lago y nado
- `SWIM`, `inWater(x, z)` y `PIER` en `world.ts`: el lago ya no es colisionador; dentro se nada (55 % de velocidad, sin atacar, habilidades, saltar, recolectar, sentarse ni montar en monturas de tierra; la escoba y el dragón vuelan por encima). Los enemigos no entran al agua ni eligen a un nadador. Snapshot: `swim`.
- Cliente: agua con shader propio, orilla, juncos, nenúfares y peces en `world/lake.ts`; salpicaduras, ondas y chapoteo en `world/swimFx.ts`; animación de nado procedural en `Character.setSwimming` (`models/character.ts`).

### Carga y fluidez
- Pantalla de carga: marcado y CSS en `index.html` (`#loading`, solo animaciones de `transform`/`opacity` para que no se congele con el hilo ocupado; `window.__loadFail` y un escuchador de `error` muestran «Volver a intentarlo») y control en `ui/loading.ts` (`stage`, `progress`, `fail`, `done`, consejos). `main.ts` usa `await` de nivel superior (por eso `build.target: "es2022"` en `vite.config.ts`) y `boot()` al final: espera los modelos, calienta un personaje de cada `ADMIN_FORMS` y cada criatura de `MOBS` fuera de la vista, sube las texturas (`uploadTextures`) y compila y enlaza todos los programas por tandas (`compileAll` sobre `renderer.info.programs`) antes del primer fotograma. Antes el primer `render` lo hacía todo de golpe y la página se quedaba en blanco ~30 s.
- `models/gltf.ts`: `loadGltf(url)` (caché compartida, 5 reintentos; un fallo ya no se queda guardado) y `gltfProgress()` para la barra. Úsalo para todo .glb nuevo.
- `models/cull.ts`: los personajes y criaturas (mallas con piel, `frustumCulled = false`) se registran con `track(cull)` y `cullAll` (en `frame()`) los oculta fuera de cámara o lejos; ocultos tampoco se anima el mezclador (se acumula el `dt`).
- `world/lightBudget.ts`: siempre hay exactamente 8 PointLight reales (`LIGHT_BUDGET`, nombre «luz-real»); cualquier otra PointLight de la escena pasa a «virtual» (capa 31, se detecta sola cada 2 s) y las reales copian las 8 virtuales encendidas que más alumbran cerca del jugador, con fundido. Así el número de luces no cambia nunca y no hay recompilaciones al anochecer ni al entrar en salas. Las luces con `castShadow` no se tocan.
- `world/adaptiveRes.ts`: baja la resolución interna en pasos del 15 % (mínimo 70 %) si los fotogramas van por debajo de ~45 fps sostenidos y la vuelve a subir con margen; si bajar no mejora, era el procesador y vuelve atrás.
- Servidor estático (`http.ts`): `ETag` débil (tamaño + fecha) y 304 con `If-None-Match`; pasada la hora de caché los modelos no se vuelven a bajar.
- `?debug`: `__cull()` (personajes registrados/dibujados), `__lights()` (reales, virtuales, en uso), `__res()` (fracción de resolución).

### Despliegue (PC propio + Cloudflare Tunnel)
- Producción: `npm run build` y `npm start`. El servidor (`apps/server/src/http.ts`) sirve `apps/client/dist` (comprimido con gzip al arrancar) y acepta el WebSocket en `/ws` (o `/`) del mismo puerto. `/salud` responde `ok`.
- `main.ts`: límites `MAX_CONN`/`MAX_PER_IP` (IP real de `CF-Connecting-IP` si llega del propio equipo), ping cada 30 s, copia `VACUUM INTO` al arrancar y cada día en `data/backups` (últimas `BACKUP_KEEP`), y apagado limpio con SIGTERM (guarda a todos y cierra con código 1012; el cliente espera a `/salud` y recarga solo).
- Servicios systemd en `deploy/` (`valdoria.service` aislado: solo ve el proyecto y escribe en `apps/server/data`; `valdoria-tunnel.service` con el túnel rápido). Scripts: `sudo deploy/instalar.sh`, `deploy/direccion.sh` (dirección actual), `deploy/actualizar.sh` (compila y reinicia), `sudo deploy/desinstalar.sh`.
- No ejecutes `npm run dev` a la vez que el servicio: comparten puerto 8787 y base de datos.

### Red y movimiento propio
- Snapshot por receptor (`sendSnapshots` en `zone.ts`): solo lo que está a `VIEW_RADIUS` (110 m, se suelta a +15 m; el jefe siempre); campos fijos (`ENTITY_STATIC_KEYS`) solo la primera vez y cada 40 ticks (`EntityWire`; el cliente completa con `mergeEntity`). Eventos privados (`to`) solo a su dueño. Login: snapshot a 2 Hz. WebSocket con permessage-deflate (`WS_DEFLATE=0` lo apaga). `online` = jugadores en todo el mundo.
- `ping`/`pong` cada 2 s: latencia en el HUD. `zone.subTick` (solo el servidor real): la entrada cuenta desde que llega dentro del tick.
- Cliente: los demás se dibujan 100 ms en el pasado interpolando muestras (`sampleAt`). Propio: andando solo corrige si se sale > 2,5 m del camino reciente (`histNearest`); quieto, corrige cuando el servidor también está quieto. No depende del rtt. `?debug` expone `window.__dbg()` (y `__scene` para inspeccionar la escena).
- Ratón: clic en el suelo = `moveTo` (anillo dorado), los dos botones = avanzar, V = bloquear el ratón (pointer lock, mira `#crosshair`; clic actúa sobre el centro). Simulación de la parada: ver memoria del proyecto.

### Combate (esquiva, ataques anunciados, combo, IA)
- Decisiones y cifras (primer ajuste) en `docs/adr/002-combate.md`. Reglas compartidas en `shared/combat.ts`: `DODGE`, `COMBO`, `dodgeStep` (rodada con colisiones, la usan servidor y predicción), `inTeleZone` (forma de los ataques anunciados).
- Esquiva: mensaje `dodge {dx,dz}` (Shift o Q a pie; en escoba Shift baja). Servidor: `Ent.dodge`/`dodgeCd`/`iframe`; durante `iframe` `damage` no hace daño y emite `evade`. Eventos `dodge {id,dx,dz}`. Cliente: `myDodge` en `control()` (cuenta como moverse para la reconciliación), animación con los clips `Dodge_*` del modelo, casilla propia en `ui/skills.ts`.
- Ataques anunciados: `special` de cada tipo en `mobs.ts` (forma, preparación, recarga, ×daño, `dash` = salto/embestida). Servidor: `startTele`/`resolveTele` (evento `telegraph`, `ms: 0` = cancelado al aturdir o morir). Cliente: `world/telegraph.ts` (zona roja que se llena, rastro de la esquiva, marca sobre quien te tiene de objetivo); la postura (inclinación de `rot`) en `combatFrame` de `main.ts`.
- IA en `stepMob` (`zone.ts`): reparto en ángulo alrededor del objetivo (`attackers`), pasos laterales, `kite` (araña a distancia), `flee` (lobo y bandido < 20 %), `callHelp` (mismo tipo a < 12 m, con la rejilla `mobGrid`). Todo O(n) por tick salvo la separación dentro de cada grupo.
- Combo: `autoHit` (3.er golpe seguido sin moverse > 0,5 s: ×1,5 y empujón; `hit.combo`). Snapshot: `tgt` (a quién persigue una criatura).
- Cliente (`main.ts`, bloque «Combate»): `combatEvents` se llama antes del bucle general de eventos; habilidades optimistas (`pendingCast`, se devuelve la recarga si no llega su `cast` en 300 ms + rtt), cola (`queued`, 0,4 s), primer golpe local (`localSwing`), Tab (`cycleTarget`) y paso al siguiente atacante (`nextAttacker`).
- Pruebas: `npx tsx tools/bots/combat-check.ts`.
- Elementos (ADR 002, «Habilidades y elementos»): cada `SkillDef` lleva `element` (fuego, escarcha, rayo, arcano, luz, sombra, físico); reglas y cifras en `shared/elements.ts` (`BURN`, `SLOW`, `CHAIN`, `ARCANE_BONUS`, `chainTargets`). Servidor: `damage(..., { el, dot, chain })` aplica quemadura (`Ent.burn`, tics en `burnTick`), ralentización (`Ent.slow`, solo criaturas, en `moveMob`; no cuenta mientras está aturdida) y +15 % arcano a objetivos con estado; la cadena de rayo se calcula en `cast` y viaja en `cast.chain`. Snapshot: `fx` (máscara `FX_BURN`/`FX_SLOW`, dinámico). `hit` lleva `el`, `dot` (tic: número pequeño, sin sacudida) y `chain`. Las claves `s{casilla}o{opción}` dependen del orden: para cambiar una habilidad, sustituye su contenido (así se cambió Tormenta por Cadena de relámpagos), no reordenes.
- Efectos de habilidades: `world/spellFx.ts` (no en `fx.ts`, que es del sistema de golpes). `spellFx.cast(sk, {...})` desde `onCast` de `main.ts` (devuelve true si ya dibujó el proyectil/rayo), `spellFx.hit` en los `hit` con `el` y `spellFx.update(dt, collectStatus())` cada fotograma para los estados. Todo con pools fijos y un shader polar de placas (modos en `M`); sin luces reales. `vfx: "slam"` en una habilidad física = onda de choque en el suelo en vez de tajo. La mano para sacar el hechizo se busca por nombre (`handslotr`) en el modelo, sin tocar `Character`.

### Regiones del mundo
- El mundo son tres regiones separadas en el plano (todo a y = 0), sin paso a pie entre ellas salvo por puertas: Valdoria y las Cumbres (rectángulo `WORLD_BOUNDS`), Forjahonda bajo tierra (x < `DEEP_REGION_X`) y Aldamar (x > `ISLES_REGION_X`, círculo de mar `OCEAN_R`). `regionAt(x)`; para limitar usa siempre `clampXZ(x, z)` (ya no existen `clampX`/`clampZ`).
- Lo nuevo de cada región se añade **al final** de `TREES`, `ROCKS`, `GATHER_NODES` y `MOB_SPAWN_POINTS` (no mover ids). La rejilla de colisiones admite |x| < ~5000.
- Cliente: cada región se dibuja aparte (la de Aldamar se construye la primera vez que la cámara se acerca; el portal lo tapa con el fundido). Minimapa por regiones (`REGIONS` en `ui/minimap.ts`, fondo prerenderizado al entrar).

### Tierras del este y Forjahonda (capital minera bajo tierra)
- Datos en `packages/shared/src/deepforge.ts` (sin dependencias). Cumbres de Hierro (x > `HIGHLANDS_X`): pinar, rocas, vetas/hierbas, esqueletos y troles extra (`HIGHLAND_MOB_ZONES`). El camino de la Puerta Este es una polilínea (`EAST_ROAD`, `eastRoadDist`) que tuerce al noreste hasta la **Bocamina** (`BOCAMINA`, risco `BOCAMINA_HILL`): no está alineada con la puerta.
- Ya no hay montaña: Forjahonda está en su propia región subterránea. La Bocamina tiene una escalera que baja (puerta `mine_down` de `TRAVEL_GATES`) al pie de la escalera de la galería (`DEEP_STAIRS`, maciza); la galería (`TUNNEL`) lleva a la caverna (`CAVERN`, techo `domeH`). Subir la escalera (`mine_up`) devuelve a la Bocamina.
- Colisiones: anillo en la pared de la caverna, paredes de la galería, la escalera y, arriba, el risco y los pilares de la boca. `clampFlyY` mantiene a los voladores bajo el techo. `undergroundAt` = 1 en toda la región (sin sol, niebla cercana, sin pájaros).
- Ciudad: `DEEP_HOUSES`, Gran Forja, lava, pilares, estalagmitas, farolas, estatuas, vagonetas, mina con 4 vetas; zona segura (`inDeepCity`). Quien muere en las Cumbres o bajo tierra reaparece en `DEEP_SPAWN`. NPC: Hilda, Brunilda y Bruno.
- Cliente: `world/deepforge.ts` (`bocaminaHill`, `bocaminaGate`, `farRange` en la superficie; galería con la escalera y el pozo de luz, caverna y ciudad bajo tierra; cada grupo solo se ve en su región).
- Pruebas: `npx tsx tools/bots/deep-check.ts`.

### Salas del castillo y portales (viajes)
- `packages/shared/src/castleRooms.ts`: `CASTLE_ROOMS`, dos alas huecas a los lados del patio del castillo con la puerta al patio delantero (muro sur): la **Sala de los Portales** (este; portales de viaje, estrado con orrery `PORTAL_DAIS`, braseros de cristal, estanterías, estatuas; archimago Eldrin) y la **Biblioteca Real** (oeste; hileras de estanterías, mesas, globo, atril, chimenea; archivera Sabina). Cada mueble (`RoomProp`) es una caja: el servidor saca de ahí sus colisiones (`world.ts`) y el cliente lo dibuja con el mismo dato (`world/castleRooms.ts`). Las alfombras (`rug`) no chocan. `castleRoomAt`/`castleRoomOf`.
- Muros con el hueco de la puerta y dintel (`y0`), tejado solo para quien vuela, y sus entradas en `INTERIOR_ROOMS`. Ocupan el sitio de cuatro torrecillas del patio (ya no están en `CASTLE_TOWERS`); las pasarelas y el viaducto de `castle.ts` buscan sus torres por posición, no por índice.
- Suelos de las salas: planos con más desplazamiento de profundidad que el enlosado del patio (que cubre todo el recinto). Por fuera, zócalo y cornisa son franjas junto a los muros, nunca una losa maciza sobre la planta.
- `packages/shared/src/travel.ts`: `TRAVEL_GATES` con los portales de la Sala (`CASTLE_PORTALS`, en su muro norte) y los de vuelta desde `DEEP_PORTAL` y `PORT_PORTAL`, y la escalera de la Bocamina en los dos sentidos. Cada puerta tiene su cota `y` (todas a 0 ahora) y la llegada la suya (`dest.y`); `gateAt(x, z, y)`.
- El servidor, al pisar la zona (también volando bajo), lleva al jugador a `dest` y emite `travel {id, gate}`; `TRAVEL_COOLDOWN` evita rebotes. El cliente hace el fundido (`#travelfade`) y recoloca la predicción.
- Cliente: `world/portals.ts` (portales con shader de remolino y el orrery; exporta `runeTexture`). Sin luces reales: cada sala usa una luz de interior del pool de `lobby.ts`.

### Césped
- `world/grass.ts`: matas de hierba alrededor de la cámara (una malla instanciada, unas 28 000 matas en 46 m; todo en la GPU, viento con ráfagas largas en el sombreador). Cada hoja son dos tramos y punta (`aH`: altura en la hoja, el mecido se curva con su cuadrado; `aB`: tono propio por hoja) y el degradado va de pie oscuro a punta fresca, amarilleando con la sequedad (`vDry`). En las zonas lozanas asoman margaritas (segunda malla instanciada de `FLOWER_R` m: tallo, cinco pétalos y botón dorado; `aF` 0 tallo · 1 pétalo · 2 centro). Un mapa por región (`valdoriaAt`, `islesAt`: densidad y sequedad) dice dónde hay hierba: nada en la ciudad, caminos, lago, campos, guarida, granjas, molinos ni la Bocamina; rala y seca en las Cumbres. Los colores del sombreador van en espacio lineal (como los del suelo).
- La máscara de una región son ~300k celdas y calculada de golpe congela el juego más de 1 s: `startMask`/`stepMask` la rellenan por filas en orden de bisección con un presupuesto por fotograma (7 ms la región donde estás, 3 ms las que se precalintan) y suben la textura cada pocas filas, así la hierba asoma en franjas sin parar ningún fotograma. Ambas máscaras se encolan al arrancar (Valdoria primero, Aldamar detrás) y `update` adelanta la de tu región.
- `groundDetail(material)`: manchas de hierba seca y lozana y grano fino en coordenadas del mundo para el suelo de Valdoria.

### Aldamar y Puerto Escama (continente rodeado de mar)
- `packages/shared/src/isles.ts` (sin dependencias): `LANDS` (continente y 5 islas; costa = radio + armónicos, `landR`, `coastDist`, `seaDist`, `landAt`), `PORT` (punto de costa del puerto) y todo lo de Puerto Escama: `PORT_DECKS` (tablados sobre el mar: se camina, no son agua; `onDeck`), `PORT_AREA` (zona segura, `inPortCity`), `PORT_PLAZA`/`PORT_SPAWN`, `PORT_HOUSES` (en tierra y palafitos), Lonja (`FISH_STALLS`), grúas, farolas, `SHIPYARD`, barcas amarradas; `LIGHTHOUSE`, `WRECK`, `ISLE_PALMS`, `ISLE_MOB_ZONES` y `SEA_FISH` (bancos de costa `sea: 1` y de altura `sea: 2`).
- El mar es agua como el lago: `inWater` cubre los dos. El límite de la región es el mar (círculo `OCEAN_R`, `clampXZ`). Quien muere en Aldamar reaparece en `PORT_SPAWN`.
- Cliente: `world/isles.ts` (textura de distancia a la costa que usan el shader del mar —profundidad, espuma, recorte— y el suelo —arena y prado—; puerto, faro con haz, pecio, palmeras instanciadas). El bosque y las rocas del continente están en `TREES`/`ROCKS` (los dibuja `lobby.ts`). `swimFx` y `gatherFx` usan un intermediario de agua (lago o mar según dónde estés) en `main.ts`.

### Capital tropical de Puerto Escama
- Datos en la sección «---- Capital ----» de `shared/isles.ts` (`PALACE`/`PALACE_COLLIDERS`, `CAPITAL_PLAZA`, `CAPITAL_FOUNTAIN`, `SPICE_MARKET`/`SPICE_STALLS`, `ARBORS`, `CAPITAL_PLANTS`, `GARLAND_POLES`, `PORT_PROPS`, `BEACH_DECOR`, `BEACH_PALMS`, paletas `TROPIC_WALLS`/`TROPIC_ROOFS`); colisiones en el bloque Aldamar de `COLLIDERS`. La muralla está ahora en `PORT_WALL.x = PX-142` (barrio del Almirante al oeste).
- Cliente: `world/portCity.ts` (casas pastel, casas especiales, muralla, palacio, plazas, mercado, guirnaldas, escollera, balizas, playa) e `world/isleLand.ts` (caminos, colinas, aldea, molino, olivar, viñedo, templo, menhires, atalaya, cipreses), llamados desde `world/isles.ts`.
- Pasillos reservados (sin obstáculos; los usan los vecinos): Paseo de las Palmeras z ∈ [-4.5, 4.5] de PX-142 a PX-12, calles de las Redes z = ±22, anillo de la Plaza del Ancla, malecón x ∈ [PX, PX+5]. La dársena al este de PX+75 es de los navíos.
- Vida: `world/isleLife.ts` (gaviotas, pelícanos, loros, flamencos, cangrejos, mariposas, gatos, delfines, ballena, tortugas, bancos de peces y ~19 `Character`: vecinos, pescadores, vendedor, niños y guardias; solo visual) e `world/isleSound.ts` (oleaje, gaviotas, loros, ranas y grillos; `renderTest`).

### Barcos de línea (ships.ts)
- Decisiones en `docs/adr/004-barcos-de-linea.md`. `shared/ships.ts`: `SHIP_LINES` (La Sirena, norte: Gaviotas, Atolón, Faro; La Estrella del Sur, sur: Tortuga, Naufragio), mismo periodo (`SHIP_PERIOD`) y desfase de medio ciclo; parten del Muelle de Ultramar (T al final del muelle mayor, en `PORT_DECKS`). Embarcaderos de las islas: `ISLE_STOPS`/`STOP_PIERS`/`ISLE_PIERS` en `isles.ts` (`onDeck` los cuenta como tablado).
- La pose sale solo del tiempo del servidor: `shipPose(línea, ms)` con `ms = tick × TICK_MS` (servidor) o `shipClock(now)` (cliente). Sin mensajes ni entidades nuevas. Las rutas se redondean con `fillet` (radio 24 m); si cambias puntos de paso, pasa `tools/bots/ships-check.ts`.
- A bordo (`aboardShip`, con la pasarela si está atracado): el servidor (`step`, al principio de cada entidad) lleva al jugador con `carryPoint` y gira su `ry`; tras moverse, `shipConstrain` (palos, toldilla y, navegando, la borda). A bordo no se nada; volando no te lleva.
- Cliente (`main.ts`): `control()` lleva la predicción, el historial, el destino y `lastSrv`; `reconcile` pasa la posición del servidor al barco de ahora antes de comparar; a los demás se les pasa del barco de `renderTime` al de ahora. `View.deck` sube al personaje a `SHIP.deckY`. Modelo en `models/ships.ts` (velas que se recogen al atracar, tripulación), escena en `world/ships.ts` (embarcaderos, tablón de salidas, estela, campana) y aviso `#shipinfo`. Minimapa: rutas punteadas y barquitos (`setShips`).
- NPC Nácar (contramaestre) y misión `s_ferry`. Pruebas: `npx tsx tools/bots/ships-check.ts`.

### Barcas
- `BoatId` (`rowboat`, `sailboat`, `carrack`) son `MountId` con `boat: true` en `MOUNTS`; se guardan en `Ent.mounts` pero no se eligen como montura de tierra (`pickMount` y `mountFor` las ignoran). Casco: `BOAT_BOW`/`BOAT_BEAM`; `boatFits` exige agua en el centro, la proa y los costados (misma regla en servidor y predicción).
- Mensaje `boat {on}` (R): en el agua o a menos de 6 m de ella sube a la más rápida (el servidor busca un hueco donde quepa mire hacia donde mire); R otra vez baja a tierra cercana (o al agua). En barca: no se nada, no se lucha ni se esquiva, sí se pesca. Snapshot: `boat`.
- Cliente: `models/boats.ts` (casco procedural, remos y velas animadas), dibujo y estela en el bloque de monturas de `main.ts`.

### Tiendas, cañas y pesca de mar
- `packages/shared/src/shop.ts`: `SHOPS` por NPC (Tobías: cañas; Quilla: barcas; Rosalba, la Lonja: compra pescado a `buysFish` × precio base, `fishPrice`). Mensajes `shopBuy`/`shopSell` → `shopResult`. Cliente: `ui/shop.ts` (se abre desde el botón del diálogo, `SHOP_LABEL` en `ui/quest.ts`).
- Cañas (`RODS` en `gather.ts`): cualquiera sirve para pescar (`hasTool`, `bestRod`); las mejores amplían la ventana de la picada, acortan la espera y suben la rareza. Los bancos de altura piden `DEEP_ROD_TIER`. Botín de mar en `SEA_LOOT`.
- Pruebas: `npx tsx tools/bots/isles-check.ts` (salas del castillo, portales, mar, barcas, tiendas, cañas y pesca de altura).

## Cosas a tener en cuenta

- `Character.setLook` y `playerLook` son la fuente de verdad del aspecto visual. El tinte ahora se aplica a todas las mallas.
- El minimapa recibe un único objetivo con `setGoal`; se actualiza desde `main.ts` según la quest activa.
- Los estilos ocultos no deben mostrarse en `createCreator`; filtra por `style.hidden`.
- Si cambias el protocolo, actualiza también los tipos en `protocol.ts` y maneja los mensajes en ambos lados.
