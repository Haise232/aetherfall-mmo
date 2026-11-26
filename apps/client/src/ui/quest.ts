// Interfaz de misiones: seguimiento (varias misiones; la "seguida" marca el camino), aviso para hablar, ventana de
// diálogo con NPCs (entregar, aceptar), diario (J) y carteles.
import {
  ITEMS, JOBS, MAIN_CHAIN, MAX_SIDE_QUESTS, QUESTS, jobOf, npcOf, offersOf, questDone, questLock, questOf, questStep, turnInOf,
  type JobId, type QuestDef, type QuestPlayer, type QuestProgress,
} from "@mmorpg/shared";

const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** Una línea del panel de seguimiento. */
export interface TrackEntry { id: string; kind: "main" | "side" | "hint"; title: string; text: string; dist?: number; locked?: boolean; ready?: boolean; tracked: boolean }
export interface QuestUiState {
  entries: TrackEntry[];
  /** NPC al alcance para hablar, si lo hay. */
  nearName?: string;
  /** Faena disponible con E cuando no hay nadie con quien hablar (ok: false si no es de tu oficio). */
  action?: { text: string; ok: boolean };
}

export interface TalkContext { player: QuestPlayer & { x: number; z: number }; main?: QuestProgress; sides: QuestProgress[] }

function rewardText(q: QuestDef) {
  const parts: string[] = [];
  if (q.reward.xp) parts.push(`${q.reward.xp} XP`);
  if (q.reward.coins) parts.push(`${q.reward.coins} besantes`);
  for (const it of q.reward.items ?? []) parts.push((it.qty > 1 ? it.qty + " × " : "") + (ITEMS[it.item]?.name ?? it.item));
  if (q.reward.job) parts.push("un oficio");
  return parts.join(" · ");
}

/** NPC con tienda: el botón del diálogo que la abre. */
const SHOP_LABEL: Record<string, string> = { auctioneer: "Ver la subasta", rodmaker: "Ver las cañas", shipwright: "Ver las barcas", fishmonger: "Vender pescado" };

export function createQuestUi(
  onChoose: (job: JobId) => void,
  onChangeClass: () => void,
  onQuestTalk: (npcId: string) => void,
  onClose: () => void,
  onMarket: (npcId: string) => void = () => {},
  onAccept: (id: string) => void = () => {},
  onAbandon: (id: string) => void = () => {},
  onTrack: (id: string) => void = () => {},
) {
  // seguimiento de las misiones (izquierda, bajo el estado de conexión): clic en una para seguirla
  const tracker = document.createElement("div"); tracker.id = "quest"; tracker.hidden = true;
  tracker.addEventListener("pointerdown", e => e.stopPropagation());
  tracker.addEventListener("click", e => { const el = (e.target as HTMLElement).closest<HTMLElement>("[data-id]"); if (el) onTrack(el.dataset.id!); });
  // diario de misiones (J)
  const journal = document.createElement("div"); journal.id = "journal"; journal.hidden = true;
  journal.innerHTML = `<div class="sheet" role="dialog" aria-labelledby="jr-h"><h2 id="jr-h">Diario de misiones</h2><div class="body"></div><p class="keys"><kbd>J</kbd> o <kbd>Esc</kbd> para cerrar · clic en «Seguir» para que la flecha te guíe</p></div>`;
  for (const t of ["pointerdown", "wheel", "keyup"]) journal.addEventListener(t, e => e.stopPropagation());
  journal.addEventListener("pointerdown", e => { if (e.target === journal) journal.hidden = true; });
  journal.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]"); if (!b) return;
    if (b.dataset.act === "track") { onTrack(b.dataset.id!); journal.hidden = true; }
    else if (b.dataset.act === "abandon") { if (b.dataset.sure) { onAbandon(b.dataset.id!); b.disabled = true; } else { b.dataset.sure = "1"; b.textContent = "¿Seguro?"; } }
  });
  // aviso para hablar
  const prompt = document.createElement("div"); prompt.id = "prompt"; prompt.hidden = true;
  prompt.innerHTML = `<kbd>E</kbd><span></span>`;
  // cartel (misión nueva / completada)
  const toast = document.createElement("div"); toast.id = "toast"; toast.hidden = true; toast.setAttribute("role", "status");
  toast.innerHTML = `<small></small><strong></strong><span></span>`;
  // ventana de diálogo del NPC
  const dlg = document.createElement("div"); dlg.id = "guild"; dlg.hidden = true;
  dlg.innerHTML = `
    <div class="hang" role="dialog" aria-labelledby="guild-h"><div class="rod"></div>
    <form>
      <p class="who"></p>
      <h2 id="guild-h"></h2>
      <p class="say" aria-live="polite" title="Clic para ver el texto entero"></p>
      <fieldset class="pick"><legend>Elige tu oficio</legend><div class="jobs">${JOBS.map(j => `
        <div><input type="radio" name="job" id="job-${j.id}" value="${j.id}"><label for="job-${j.id}" style="--c:${hex(j.color)}">
          <b>${j.name}</b><span>${j.desc}</span><small>Recoge: ${j.gets}</small></label></div>`).join("")}</div></fieldset>
      <div class="quests"></div>
      <p class="note"></p>
      <div class="go"><button type="submit" class="ok" disabled>Elige un oficio</button><button type="button" class="quest-action" hidden></button><button type="button" class="market-open" hidden>Ver la subasta</button><button type="button" class="change-job" hidden>Cambiar de oficio</button><button type="button" class="change-class" hidden>Cambiar de clase</button><button type="button" class="more" hidden>Seguir hablando</button><button type="button" class="no">Adiós</button></div>
      <p class="keys"><kbd>E</kbd> o <kbd>Esc</kbd> para cerrar</p>
    </form></div>`;
  document.body.append(tracker, prompt, toast, dlg, journal);
  const q = <T extends HTMLElement>(root: HTMLElement, s: string) => root.querySelector<T>(s)!;
  const say = q(dlg, ".say"), pick = q(dlg, ".pick"), note = q(dlg, ".note"), ok = q<HTMLButtonElement>(dlg, ".ok"), no = q<HTMLButtonElement>(dlg, ".no");
  const changeJob = q<HTMLButtonElement>(dlg, ".change-job"), changeClass = q<HTMLButtonElement>(dlg, ".change-class"), questAction = q<HTMLButtonElement>(dlg, ".quest-action"), more = q<HTMLButtonElement>(dlg, ".more");
  const questPanel = q<HTMLDivElement>(dlg, ".quests");
  const marketBtn = q<HTMLButtonElement>(dlg, ".market-open");
  const form = q<HTMLFormElement>(dlg, "form");

  // texto que se escribe letra a letra; un clic (o Seguir hablando) lo completa
  let typeTimer = 0, typeFull = "";
  function speak(text: string) {
    clearInterval(typeTimer); typeFull = text;
    if (reduceMotion.matches) { say.textContent = text; return; }
    let i = 0; say.textContent = "";
    typeTimer = window.setInterval(() => {
      i += 2; say.textContent = text.slice(0, i);
      if (i >= text.length) clearInterval(typeTimer);
    }, 16);
  }
  const typing = () => say.textContent !== typeFull;
  const finishTyping = () => { clearInterval(typeTimer); say.textContent = typeFull; };
  say.addEventListener("click", finishTyping);

  for (const t of ["keydown", "keyup", "pointerdown", "wheel"]) dlg.addEventListener(t, e => {
    e.stopPropagation();
    if (t !== "keydown") return;
    const k = e as KeyboardEvent;
    if (k.key === "Escape" || (k.code === "KeyE" && !k.repeat)) { k.preventDefault(); api.close(); }
    else if (k.code === "Space" && typing()) { k.preventDefault(); finishTyping(); }
  });
  dlg.addEventListener("pointerdown", e => { if (e.target === dlg) api.close(); }); // clic fuera del estandarte
  form.addEventListener("change", () => {
    const j = jobOf(q<HTMLInputElement>(dlg, "input[name=job]:checked").value);
    ok.disabled = !j; ok.textContent = j ? "Aprender el oficio de " + j.name.toLowerCase() : "Elige un oficio";
  });
  form.addEventListener("submit", ev => {
    ev.preventDefault();
    const sel = dlg.querySelector<HTMLInputElement>("input[name=job]:checked");
    if (!sel || ok.hidden) { api.close(); return; }
    ok.disabled = true; ok.textContent = "Apuntando…";
    onChoose(sel.value as JobId);
  });
  no.addEventListener("click", () => api.close());
  more.addEventListener("click", () => {
    if (typing()) { finishTyping(); return; }
    const lines = npcOf(currentNpc ?? undefined)?.dialog ?? [];
    if (!lines.length) return;
    line = (line + 1) % lines.length;
    speak(lines[line]!);
    more.textContent = line === lines.length - 1 ? "Volver a empezar" : "Seguir hablando";
  });
  changeJob.addEventListener("click", () => {
    pick.hidden = note.hidden = ok.hidden = false;
    questPanel.hidden = questAction.hidden = more.hidden = true;
    changeJob.hidden = changeClass.hidden = true;
    speak("¿A qué oficio quieres dedicarte ahora? Ten en cuenta que empezarás de aprendiz.");
    form.reset(); ok.disabled = true; ok.textContent = "Elige un oficio";
    setTimeout(() => q<HTMLInputElement>(dlg, "input[name=job]").focus(), 30);
  });
  changeClass.addEventListener("click", () => { api.close(); onChangeClass(); });
  marketBtn.addEventListener("click", () => { const id = currentNpc; api.close(); if (id) onMarket(id); }); // cierra el diálogo y abre la subasta
  questPanel.addEventListener("click", e => { // botones de cada misión: entregar / hablar / aceptar
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]"); if (!b || b.disabled) return;
    if (b.dataset.act === "accept") onAccept(b.dataset.id!);
    else if (b.dataset.act === "close") { api.close(); return; }
    else if (currentNpc) onQuestTalk(currentNpc);
    b.disabled = true; b.textContent = "…";
  });
  questAction.addEventListener("click", () => {
    if (questAction.dataset.act === "close") { api.close(); return; }
    if (currentNpc) onQuestTalk(currentNpc);
    questAction.disabled = true; questAction.textContent = "…";
  });

  let toastTimer = 0, lastTrack = "", lastPrompt = "", currentNpc: string | null = null, line = 0;
  let lastCtx: TalkContext | null = null; void lastCtx;
  const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const card = (qd: QuestDef, prog: string, btn?: { act: string; label: string }, extra = "", cls = "") =>
    `<div class="qcard ${qd.kind} ${cls}"><p class="qp-tag">${qd.kind === "main" ? "Historia · " + esc(qd.chapter ?? "") : "Secundaria"}</p><p class="qp-title">${esc(qd.title)}</p>
     <p class="quest-desc">${esc(qd.description)}</p>${prog ? `<p class="quest-prog">${esc(prog)}</p>` : ""}${extra}
     <p class="quest-reward">Recompensa: ${esc(rewardText(qd))}</p>${btn ? `<button type="button" class="qbtn" data-act="${btn.act}" data-id="${qd.id}">${btn.label}</button>` : ""}</div>`;
  /** Tarjetas de misión de un NPC: entregar, hablar, aceptar, en curso. Devuelve qué decir y qué enfocar. */
  function renderQuests(npcId: string, ctx: TalkContext): { text?: string; focus?: HTMLElement } {
    const active = [...(ctx.main ? [ctx.main] : []), ...ctx.sides];
    const html: string[] = []; let text: string | undefined;
    for (const a of active) {
      const qd = questOf(a.id); if (!qd) continue;
      const lock = questLock(qd, ctx.player);
      if (qd.id === "guild") continue;
      if (!lock && questDone(qd, a.n) && turnInOf(qd) === npcId) { html.unshift(card(qd, `${Math.min(a.n, qd.count)} de ${qd.count}`, { act: "turnin", label: "Entregar" }, "", "ready")); text ??= "¡Justo lo que te pedí! Buen trabajo. Toma, esto es para ti."; }
      else if (!lock && qd.type === "talk" && qd.target === npcId) { html.unshift(card(qd, "", { act: "talk", label: "Hablar de ello" }, "", "ready")); text ??= qd.giver !== npcId ? `¿Vienes de parte de ${npcOf(qd.giver)?.name ?? "alguien"}? Cuéntame.` : undefined; }
      else if (qd.type === "pray" && qd.giver === npcId) { html.push(card(qd, "", { act: "close", label: "Iré a rezar" }, `<p class="quest-note">Junto a la estatua pulsa <kbd>F</kbd> para rezar.</p>`)); text ??= "Ve hasta la estatua, al fondo de la nave, y reza ante ella. La diosa escucha a quien tiene paciencia."; }
      else if ((turnInOf(qd) === npcId || qd.giver === npcId) && (qd.type === "kill" || qd.type === "collect")) { html.push(card(qd, lock || `Llevas ${Math.min(a.n, qd.count)} de ${qd.count}`, undefined, "", "busy")); text ??= a.n > 0 ? "Vas por buen camino. Vuelve cuando lo tengas todo." : undefined; }
    }
    const offers = offersOf(npcId, ctx.player, active.map(a => a.id));
    const full = ctx.sides.length >= MAX_SIDE_QUESTS;
    for (const o of offers) html.push(card(o.q, o.lock, o.lock ? undefined : { act: "accept", label: full ? "Llevas demasiadas" : "Aceptar" }, "", o.lock ? "locked" : "offer"));
    if (!text && offers.some(o => !o.lock)) text = "Ya que estás aquí… tengo un encargo para ti, si te interesa.";
    questPanel.innerHTML = html.join(""); questPanel.hidden = !html.length;
    if (full) questPanel.querySelectorAll<HTMLButtonElement>('[data-act="accept"]').forEach(b => { b.disabled = true; });
    return { text, focus: questPanel.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? undefined };
  }
  function renderJournal(ctx: TalkContext, tracked?: string) {
    const step = (qd: QuestDef, n: number) => questStep(qd, n, ctx.player);
    const trackBtn = (id: string) => `<button type="button" data-act="track" data-id="${id}" ${tracked === id ? "disabled" : ""}>${tracked === id ? "Siguiendo" : "Seguir"}</button>`;
    // historia: capítulos con lo hecho, la actual y lo que falta (oculto)
    const chapters = new Map<string, string[]>();
    for (const id of MAIN_CHAIN) {
      const qd = QUESTS[id]!, done = ctx.player.completed.includes(id), cur = ctx.main?.id === id;
      const li = done ? `<li class="done">${esc(qd.title)}</li>` : cur ? `<li class="cur"><b>${esc(qd.title)}</b><span>${esc(step(qd, ctx.main!.n).text)}</span>${trackBtn(id)}</li>` : `<li class="todo">???</li>`;
      const ch = qd.chapter ?? ""; if (!chapters.has(ch)) chapters.set(ch, []); chapters.get(ch)!.push(li);
    }
    const story = [...chapters].map(([ch, lis]) => `<h4>Capítulo ${esc(ch)}</h4><ul>${lis.join("")}</ul>`).join("") + (!ctx.main ? `<p class="fin">Has llegado al final de la historia (por ahora).</p>` : "");
    const sides = ctx.sides.map(a => { const qd = questOf(a.id)!; return `<li class="cur"><b>${esc(qd.title)}</b><span>${esc(step(qd, a.n).text)}</span>${trackBtn(a.id)}<button type="button" data-act="abandon" data-id="${a.id}">Abandonar</button></li>`; }).join("");
    const active = [...(ctx.main ? [ctx.main.id] : []), ...ctx.sides.map(s => s.id)];
    const avail = Object.values(QUESTS).filter(qd => qd.kind === "side").flatMap(qd => offersOf(qd.giver, ctx.player, active).filter(o => o.q.id === qd.id))
      .map(o => `<li class="${o.lock ? "todo" : "offer"}"><b>${esc(o.q.title)}</b><span>${o.lock ? esc(o.lock) : "La ofrece " + esc(npcOf(o.q.giver)?.name ?? "")}</span>${o.lock ? "" : trackBtn("offer:" + o.q.id)}</li>`).join("");
    const nSide = ctx.player.completed.filter(id => QUESTS[id]?.kind === "side").length;
    q(journal, ".body").innerHTML = `<section><h3>Historia principal</h3>${story}</section>
      <section><h3>Secundarias (${ctx.sides.length}/${MAX_SIDE_QUESTS})</h3>${sides ? `<ul>${sides}</ul>` : `<p class="fin">Ninguna. Busca a los personajes con <b class="bang">!</b> encima.</p>`}
      <h3>Disponibles</h3>${avail ? `<ul>${avail}</ul>` : `<p class="fin">Nada más por ahora.</p>`}<p class="fin">Secundarias completadas: ${nSide}</p></section>`;
  }
  const api = {
    get open() { return !dlg.hidden; },
    get npc() { return currentNpc; },
    /** Abre el diálogo con un NPC según la misión activa. */
    talk(npcId: string, ctx: TalkContext) {
      const npc = npcOf(npcId);
      if (!npc) return;
      currentNpc = npcId; line = 0; lastCtx = ctx;
      const job = ctx.player.job;
      q(dlg, ".who").textContent = npc.title;
      q(dlg, "h2").textContent = npc.name;
      pick.hidden = note.hidden = ok.hidden = true;
      questPanel.hidden = questAction.hidden = true;
      changeJob.hidden = changeClass.hidden = true;
      const shopLabel = SHOP_LABEL[npcId];
      marketBtn.hidden = !shopLabel; if (shopLabel) marketBtn.textContent = shopLabel;
      questAction.disabled = false; delete questAction.dataset.act;
      more.hidden = npc.dialog.length < 2; more.textContent = "Seguir hablando";
      let text = npc.dialog[0] ?? "…";
      let focus: HTMLElement = more.hidden ? no : more;

      if (npcId === "guild_master" && !job) {
        text = "Así que eres nuevo en Valdoria. Aquí nadie vive solo de la espada: cada vecino tiene un oficio y el gremio lleva la cuenta. Dime a qué quieres dedicarte.";
        pick.hidden = note.hidden = ok.hidden = false; more.hidden = true;
        note.textContent = "Puedes cambiar de oficio o de clase siempre que hables con el maestro (al cambiar de oficio, empiezas desde el nivel 1).";
        form.reset(); ok.disabled = true; ok.textContent = "Elige un oficio";
        focus = q<HTMLInputElement>(dlg, "input[name=job]");
      } else {
        if (npcId === "guild_master") {
          const j = jobOf(job);
          text = j ? `Bienvenido de nuevo, ${j.name.toLowerCase()}. ${j.where} Acércate y pulsa E para trabajar: cuanto más lo hagas, más rápido irás y más cosas buenas sacarás.` : "Bienvenido de nuevo. Tu antiguo oficio ya no existe en el gremio: elige uno nuevo.";
          changeJob.hidden = changeClass.hidden = false;
        }
        if (shopLabel) focus = marketBtn;
        const r = renderQuests(npcId, ctx);
        if (r.text) text = r.text;
        if (r.focus) focus = r.focus;
      }
      speak(text);
      dlg.hidden = false;
      setTimeout(() => focus.focus(), 30);
    },
    /** Vuelve a pintar las misiones del diálogo abierto (tras aceptar una, por ejemplo) sin cambiar lo que dice. */
    refresh(ctx: TalkContext) {
      if (dlg.hidden || !currentNpc || !pick.hidden) return;
      lastCtx = ctx; const r = renderQuests(currentNpc, ctx);
      (r.focus ?? (more.hidden ? no : more)).focus();
    },
    get journalOpen() { return !journal.hidden; },
    toggleJournal(ctx?: TalkContext, tracked?: string) {
      if (!journal.hidden || !ctx) { journal.hidden = true; return; }
      renderJournal(ctx, tracked); journal.hidden = false;
    },
    closeJournal() { journal.hidden = true; },
    close() {
      if (dlg.hidden) return;
      clearInterval(typeTimer);
      dlg.hidden = true; currentNpc = null;
      onClose();
    },
    toast(kind: "new" | "done", small: string, title: string, sub = "") {
      toast.className = kind; toast.hidden = false;
      q(toast, "small").textContent = small; q(toast, "strong").textContent = title; q(toast, "span").textContent = sub;
      toast.style.animation = "none"; void toast.offsetWidth; toast.style.animation = "";
      clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { toast.hidden = true; }, 4200);
    },
    update(state: QuestUiState | null) {
      const act = !state?.nearName ? state?.action : undefined;
      const p = !dlg.hidden ? "" : state?.nearName ? "Hablar con " + state.nearName : act?.text ?? "";
      if (p !== lastPrompt) { lastPrompt = p; prompt.hidden = !p; prompt.querySelector("span")!.textContent = p; prompt.classList.toggle("off", !!act && !act.ok); }
      if (!state || !state.entries.length) { tracker.hidden = true; lastTrack = ""; return; }
      tracker.hidden = false;
      const key = JSON.stringify(state.entries);
      if (key === lastTrack) return;
      lastTrack = key;
      tracker.innerHTML = state.entries.map(e => `<div class="qe ${e.kind}${e.tracked ? " on" : ""}${e.locked ? " locked" : ""}${e.ready ? " ready" : ""}" data-id="${esc(e.id)}" title="${e.tracked ? "Misión seguida: la flecha te guía" : "Clic para seguir esta misión"}">
        <div class="qt"><small>${e.kind === "main" ? "Historia" : e.kind === "side" ? "Secundaria" : "Siguiente paso"}</small>${esc(e.title)}</div>
        ${e.tracked || e.kind === "main" ? `<div class="obj"><span class="txt">${esc(e.text)}</span><span class="d">${e.dist === undefined || e.dist < 6 ? "" : Math.round(e.dist) + " m"}</span></div>` : `<div class="obj mini"><span class="txt">${esc(e.text)}</span></div>`}</div>`).join("") + `<p class="jhint"><kbd>J</kbd> diario</p>`;
    },
  };
  return api;
}
