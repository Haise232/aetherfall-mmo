// Pantalla de carga (el marcado y el estilo están en index.html, para que salga antes de que baje el JavaScript).
// Fases con su tramo de la barra: `stage(texto, desde, hasta)` y `progress(0..1)` dentro del tramo.
const TIPS = [
  "Dentro de las murallas estás a salvo; fuera rondan los lobos.",
  "<kbd>Shift</kbd> o <kbd>Q</kbd>: rodada. Mientras ruedas, los golpes no te alcanzan.",
  "Las <b>zonas rojas</b> del suelo avisan de un golpe fuerte: sal de ellas a tiempo.",
  "<kbd>F</kbd> ante la estatua de la Diosa, al fondo de la catedral: reza y recibe su bendición.",
  "<kbd>E</kbd> junto a una veta, una mata o un banco de peces: trabaja en tu oficio.",
  "Pescando, tira de la caña con <kbd>E</kbd> justo cuando <b>pica</b>; antes de tiempo, el pez se asusta.",
  "<kbd>K</kbd>: progresión de habilidades. Cada nivel te da un punto.",
  "<kbd>R</kbd>: montura. Cerca del agua, <kbd>R</kbd> te sube a tu barca.",
  "<kbd>M</kbd>: mapa del reino. La flecha dorada te lleva a tu misión.",
  "Odalric, el subastador, compra tus recursos y lleva la casa de subastas.",
  "Los barcos de línea zarpan del <b>Muelle de Ultramar</b>, en Puerto Escama.",
  "Bajo la <b>Bocamina</b>, más allá de la Puerta Este, se esconde Forjahonda.",
  "Siéntate en un banco con <kbd>E</kbd> para recuperar vida fuera de combate.",
  "Escribe <b>/pvp</b> en el chat para luchar contra otros jugadores fuera de las zonas seguras.",
  "<kbd>Tab</kbd> elige al siguiente enemigo: primero los que te atacan.",
];

export function createLoading() {
  const el = document.getElementById("loading")!;
  const bar = el.querySelector<HTMLElement>(".bar")!, fill = el.querySelector<HTMLElement>(".fill")!;
  const what = el.querySelector<HTMLElement>(".what")!, pct = el.querySelector<HTMLElement>(".pct")!, tip = el.querySelector<HTMLElement>(".tip")!;
  let from = 0, to = 0, shown = -1, failed = false;
  let tipI = Math.floor(Math.random() * TIPS.length);
  const nextTip = () => {
    tip.style.opacity = "0";
    setTimeout(() => { tipI = (tipI + 1) % TIPS.length; tip.innerHTML = TIPS[tipI]!; tip.style.opacity = "1"; }, 400);
  };
  tip.innerHTML = TIPS[tipI]!;
  const tipTimer = setInterval(nextTip, 5500);
  const set = (f: number) => {
    const p = Math.max(shown, Math.min(1, f)); // nunca hacia atrás
    if (p === shown) return;
    shown = p; bar.classList.remove("busy");
    fill.style.transform = `scaleX(${p.toFixed(3)})`;
    const n = Math.round(p * 100); pct.textContent = n + " %"; el.setAttribute("aria-valuenow", String(n));
  };
  const api = {
    stage(text: string, a: number, b: number) { if (failed) return; what.textContent = text; from = a; to = b; set(a); },
    progress(f: number) { if (!failed) set(from + (to - from) * Math.max(0, Math.min(1, f))); },
    fail(msg: string) {
      failed = true; clearInterval(tipTimer);
      (window as unknown as { __loadFail(m: string): void }).__loadFail(msg);
    },
    /** Funde la pantalla y la quita. */
    done() {
      if (failed) return;
      set(1); what.textContent = "¡Bienvenido!"; clearInterval(tipTimer);
      el.classList.add("gone");
      setTimeout(() => el.remove(), 800);
    },
    get failed() { return failed; },
  };
  return api;
}
export type Loading = ReturnType<typeof createLoading>;
