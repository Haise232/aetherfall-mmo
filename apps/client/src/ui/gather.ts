// Barra de faena (pescando, picando, recogiendo, desollando). Los tiempos los decide el servidor; aquí se dibuja lo que
// ve tu personaje: el avance; en hierbas y mineral, el indicador de ritmo con su zona dorada (E en ella = golpe
// perfecto); y en la pesca, la espera y el aviso grande "¡Pica! (E)" mientras dura la ventana para tirar.
import { FISHING, GATHER, RHYTHM, hasRhythm, type GatherKind } from "@mmorpg/shared";

export interface GatherBarState {
  kind: GatherKind;
  /** Duración de la faena (s) y lo que lleva (s, reloj local). */
  dur: number; elapsed: number;
  /** Pesca: momento y segundos desde que empezó. */
  fish?: { mode: "cast" | "wait" | "bite" | "reel" | "miss"; since: number };
}

export function createGatherBar() {
  const el = document.createElement("div"); el.id = "gatherbar"; el.hidden = true;
  el.innerHTML = `<span class="lbl"></span><div class="track"><div class="fill"></div><i class="zone"></i><b class="cur"></b></div><small></small>`;
  document.body.append(el);
  const lbl = el.querySelector<HTMLSpanElement>(".lbl")!, fill = el.querySelector<HTMLDivElement>(".fill")!, hint = el.querySelector("small")!;
  const zone = el.querySelector<HTMLElement>(".zone")!, cur = el.querySelector<HTMLElement>(".cur")!;
  zone.style.left = RHYTHM.zone0 * 100 + "%"; zone.style.width = (RHYTHM.zone1 - RHYTHM.zone0) * 100 + "%";
  let kind: GatherKind | undefined, bonus = 0, mode = "";
  const set = (cls: string, text: string, sub: string) => {
    if (mode === cls + text) return; mode = cls + text;
    el.className = cls; lbl.textContent = text; hint.textContent = sub;
  };
  return {
    /** Cada fotograma con la faena de tu personaje (o undefined). */
    update(st: GatherBarState | undefined) {
      if (st?.kind !== kind) { kind = st?.kind; el.hidden = !st; bonus = 0; mode = ""; }
      if (!st) return;
      const def = GATHER[st.kind];
      if (st.kind === "fish") {
        const f = st.fish ?? { mode: "wait", since: 0 };
        if (f.mode === "bite") {
          set("bite", "¡Pica! (E)", "¡Tira ya! E o clic");
          fill.style.width = Math.max(0, 1 - f.since / FISHING.window) * 100 + "%";
        } else {
          const txt = f.mode === "cast" ? "Lanzando…" : f.mode === "miss" ? "Se ha escapado…" : f.mode === "reel" ? "¡Lo tienes!" : "Esperando la picada" + ".".repeat(1 + (Math.floor(f.since * 2) % 3));
          set("fish" + (f.mode === "reel" ? " got" : ""), txt, "Cuando pique, pulsa E o haz clic · Muévete para cancelar");
          fill.style.width = f.mode === "cast" ? Math.min(1, f.since / FISHING.cast) * 100 + "%" : f.mode === "reel" ? "100%" : "0%";
        }
        return;
      }
      const rh = hasRhythm(st.kind);
      set(rh ? "rhythm" : "", def.doing + "…", rh ? "E en la zona dorada: golpe perfecto · Muévete para cancelar" : "Muévete para cancelar");
      fill.style.width = Math.min(100, (st.elapsed / Math.max(0.1, st.dur - bonus)) * 100) + "%";
      if (rh) cur.style.left = ((st.elapsed / RHYTHM.period) % 1) * 100 + "%";
    },
    /** Golpe perfecto: destello y la barra avanza lo que se ahorra. */
    perfect() { bonus += RHYTHM.bonus; el.classList.remove("perfect"); void el.offsetWidth; el.classList.add("perfect"); },
  };
}
