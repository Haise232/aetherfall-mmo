# Modelos de personajes

Los archivos `.glb` de esta carpeta son del paquete **KayKit: Adventurers Character Pack 1.0**,
de Kay Lousberg (www.kaylousberg.com), con licencia **CC0 1.0** (dominio público, uso comercial permitido).

Origen: https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
Licencia completa: `KAYKIT-LICENSE.txt`.

`Ranger.glb` (clase Explorador) junta, sin cambiar las mallas, tres paquetes de Kay Lousberg, todos **CC0 1.0**:
- **KayKit: Adventurers Character Pack 2.0 (FREE)**: el personaje Ranger y el arco (`bow_withString`).
- **KayKit: Character Animations 1.1**: clips del esqueleto Rig_Medium (movimiento, combate cuerpo a cuerpo y a distancia,
  arco, general y descanso), renombrados a los nombres que usa el juego (p. ej. `Melee_1H_Attack_Chop` → `1H_Melee_Attack_Chop`).
Lo monta `tools/assets/build-ranger.mjs`.

`Mage.glb` (clase Mago) se monta igual con `tools/assets/build-mage.mjs`: el personaje Mage de **Adventurers 2.0 (FREE)**
(la cara y el pelo largo de la ilustración del pack), su bastón (`staff`), varita (`wand`) y libro abierto (`spellbook_open`),
y los clips de **Character Animations 1.1**; todo CC0 1.0. Los focos elementales de la punta del arma son procedurales.

`anim/RigMedium.glb` son solo las animaciones (sin mallas) de **KayKit: Character Animations 1.1** (CC0 1.0): las 130
del esqueleto Rig_Medium (andares A/B/C, saludar, vítores, reposos, guardias, lanzar hechizos, `Skeletons_*`...). Todos
los personajes, los vecinos y los esqueletos enemigos las comparten. Lo monta `tools/assets/build-anims.mjs`.

# Dragón

`Dragon.glb` es **Dragon Rigged** de **na3ee1**, con licencia **CC-BY 3.0** (hay que citar al autor), obtenido en Poly Pizza:
https://poly.pizza/m/WIOTISRjeX — Licencia: https://creativecommons.org/licenses/by/3.0/
Sin cambios en el archivo; las animaciones (aleteo, cola, cuello, mandíbula) se hacen por código en `src/models/dragon.ts`.
