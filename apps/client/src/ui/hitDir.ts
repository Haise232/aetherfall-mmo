// Indicador de dirección del daño recibido: un arco rojo tenue en el borde de la pantalla que apunta hacia de dónde vino
// el golpe y se desvanece. Pocos elementos reutilizados en anillo (estilos en hud.css, #hitdir).

export function createHitDir() {
  const root = document.createElement("div"); root.id = "hitdir"; document.body.appendChild(root);
  const arcs = Array.from({ length: 4 }, () => { const d = document.createElement("div"); d.className = "arc"; root.appendChild(d); return d; });
  let next = 0;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    /**
     * `angle`: radianes en sentido horario desde "delante" (arriba de la pantalla) hacia donde está el atacante.
     * `power` 0..1: opacidad y grosor.
     */
    show(angle: number, power: number) {
      const el = arcs[next]!; next = (next + 1) % arcs.length;
      const p = Math.max(0.35, Math.min(1, power));
      el.style.setProperty("--a", angle + "rad");
      el.getAnimations().forEach(a => a.cancel());
      el.animate([{ opacity: 0.85 * p }, { opacity: 0.85 * p, offset: 0.25 }, { opacity: 0 }], { duration: still ? 600 : 950, easing: "ease-out", fill: "forwards" });
    },
  };
}
