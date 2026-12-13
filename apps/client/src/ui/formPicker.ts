// Selector de clase o forma del administrador (Ñ): un estandarte por cada forma de ADMIN_FORMS (clases, bendecidas y
// escuelas de mago). Clic (o su número) = transformarse ahí mismo; el servidor comprueba que eres administrador.
import { ADMIN_FORMS, classOf, lookColor, passiveOf, skillsOf, type LookSel } from "@mmorpg/shared";

const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
const KEYS = "1234567890QWERTYU"; // atajo de cada forma (en orden)

export function createFormPicker(pick: (form: number) => void) {
  const root = document.createElement("div");
  root.id = "formpicker"; root.hidden = true;
  document.body.append(root);
  let current: LookSel | undefined;

  const render = () => {
    root.innerHTML = `<div class="fp-win" role="dialog" aria-modal="true" aria-labelledby="fp-h">
      <header><div><small>Administración · Ñ</small><h2 id="fp-h">Elige tu forma</h2></div><button type="button" class="fp-x" aria-label="Cerrar">×</button></header>
      <div class="fp-grid">${ADMIN_FORMS.map(([cls, style], i) => {
        const look: LookSel = [cls, style, 0], c = classOf(cls)!, st = c.styles[style], name = st?.title ?? c.name;
        const on = current && current[0] === cls && current[1] === style;
        const skills = (skillsOf(look) ?? []).map(s => s.name).join(" · ");
        return `<button type="button" class="fp-card${on ? " on" : ""}" data-i="${i}" style="--c:${hex(lookColor(look))}"${on ? ' aria-current="true"' : ""}>
          <kbd>${KEYS[i] ?? ""}</kbd><strong>${name}</strong><span class="fp-pas">${passiveOf(look)?.name ?? ""}</span><span class="fp-sk">${skills}</span></button>`;
      }).join("")}</div>
      <p class="fp-hint">Todo al máximo en cualquier forma · Esc o Ñ para cerrar</p></div>`;
  };
  root.addEventListener("pointerdown", e => e.stopPropagation());
  root.addEventListener("click", e => {
    if (e.target === root) { api.close(); return; }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button"); if (!b) return;
    if (b.classList.contains("fp-x")) { api.close(); return; }
    if (b.dataset.i !== undefined) choose(Number(b.dataset.i));
  });
  const choose = (i: number) => { api.close(); if (!(current && ADMIN_FORMS[i]![0] === current[0] && ADMIN_FORMS[i]![1] === current[1])) pick(i); };
  // mientras está abierto se queda con el teclado: Esc/Ñ cierran, los atajos eligen
  addEventListener("keydown", e => {
    if (root.hidden) return;
    e.stopPropagation(); e.preventDefault();
    if (e.repeat) return;
    if (e.key === "Escape" || e.key.toLowerCase() === "ñ") { api.close(); return; }
    const i = KEYS.indexOf(e.key.toUpperCase()); if (i >= 0 && i < ADMIN_FORMS.length) choose(i);
  }, true);

  const api = {
    get open() { return !root.hidden; },
    show(look: LookSel | undefined) { current = look; render(); root.hidden = false; (root.querySelector(".fp-card.on") as HTMLElement | null ?? root.querySelector<HTMLElement>(".fp-card"))?.focus(); },
    close() { root.hidden = true; },
  };
  return api;
}
