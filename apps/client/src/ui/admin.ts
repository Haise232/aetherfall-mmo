// Panel de administración (solo cuentas con rol de administrador): solicitudes de cuenta (aprobar con contraseña
// temporal o rechazar), cuentas (contraseña temporal nueva, bloquear), jugadores conectados (expulsar),
// eventos del mundo (doble experiencia, doble recolección, luna de lobos, dragón) y avisos para todos.
// El esqueleto (cabecera, resumen, pestañas, buscador) se monta una vez; con cada actualización del servidor solo se
// redibuja la lista, sin perder lo que se está escribiendo. Las acciones delicadas se confirman en el propio botón
// (no con confirm(), que congela el juego mientras está abierto).
import { WORLD_EVENTS, type AdminOp, type ServerMsg, type WorldEventId } from "@mmorpg/shared";

type State = Extract<ServerMsg, { t: "adminState" }>;
type Result = Extract<ServerMsg, { t: "adminResult" }>;
type Tab = "pending" | "accounts" | "online" | "events" | "announce";
const TABS: [Tab, string][] = [["pending", "Solicitudes"], ["accounts", "Cuentas"], ["online", "Conectados"], ["events", "Eventos"], ["announce", "Aviso"]];
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const date = (ms?: number) => (ms ? new Date(ms).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
/** "hace 5 min", "hace 3 h", "hace 2 días" (y la fecha exacta en el título). */
function ago(ms?: number) {
  if (!ms) return "nunca";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "ahora mismo";
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400); return d === 1 ? "ayer" : `hace ${d} días`;
}
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? `${h}:${String(m).padStart(2, "0")}` : String(m)) + ":" + String(x).padStart(2, "0"); };
const ANNOUNCE_MAX = 200;

const CSS = `
#admin { position: fixed; inset: 0; z-index: 60; display: flex; align-items: flex-start; justify-content: center; padding: 24px 12px; box-sizing: border-box; background: rgba(13, 18, 28, .62); overflow: hidden auto; }
#admin[hidden] { display: none; }
#admin .ad-win { width: min(940px, 100%); background: var(--pizarra); box-shadow: 7px 7px 0 rgba(13,18,28,.5); border-top: 6px solid var(--oro); }
#admin header { display: flex; align-items: center; gap: 10px; padding: 14px 18px 10px; }
#admin header > div { flex: 1; } #admin header small { color: var(--cal-d); font-weight: 700; }
#admin h2 { margin: 0; font: 700 38px/1 var(--display); }
#admin .ad-sync { color: var(--cal-d); font-size: 13px; font-variant-numeric: tabular-nums; }
#admin button { cursor: pointer; font: 700 14px var(--text); border: 0; border-radius: 0; padding: 7px 12px; background: var(--pizarra-d); color: var(--cal); outline: 3px solid transparent; outline-offset: 2px; }
#admin button:hover { background: var(--cal); color: var(--pizarra); } #admin button:focus-visible { outline-color: var(--oro); }
#admin button.ok, #admin .ad-play { background: var(--oro); color: var(--pizarra); } #admin button.no { background: var(--gules); color: var(--cal); }
#admin button.armed { background: var(--cal) !important; color: var(--gules) !important; animation: ad-arm 3s linear both; box-shadow: inset 0 -3px 0 var(--gules); }
@keyframes ad-arm { from { box-shadow: inset 0 -3px 0 var(--gules); } to { box-shadow: inset 0 0 0 var(--gules); } }
#admin .ad-play { padding: 8px 16px; font-size: 15px; }
/* resumen: cifras que llevan a su pestaña */
#admin .ad-stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; padding: 0 18px 12px; }
#admin .ad-stats button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 8px 12px 9px; background: var(--pizarra-d); text-align: left; border-left: 4px solid var(--cal-d); }
#admin .ad-stats button.hot { border-left-color: var(--gules); } #admin .ad-stats button.live { border-left-color: var(--oro); }
#admin .ad-stats b { font: 800 26px/1 var(--text); font-variant-numeric: tabular-nums; } #admin .ad-stats span { font-size: 12px; font-weight: 700; color: var(--cal-d); text-transform: uppercase; letter-spacing: .05em; }
#admin .ad-stats button:hover span { color: var(--pizarra); }
#admin nav { display: flex; align-items: center; gap: 2px; padding: 0 18px; border-bottom: 2px solid var(--pizarra-d); }
#admin nav button { background: none; color: var(--cal-d); padding: 9px 12px; } #admin nav button[aria-pressed="true"] { background: var(--pizarra-d); color: var(--oro); }
#admin nav .n[hidden] { display: none; }
#admin nav .n { display: inline-block; min-width: 18px; padding: 0 4px; margin-left: 4px; background: var(--gules); color: var(--cal); font-size: 12px; } #admin nav .n.gray { background: var(--pizarra-d); color: var(--cal-d); }
#admin nav .find { margin-left: auto; width: min(220px, 40%); box-sizing: border-box; padding: 6px 10px; font: 500 14px var(--text); border: 0; border-radius: 0; background: var(--pizarra-d); color: var(--cal); outline: 2px solid transparent; }
#admin nav .find:focus { outline-color: var(--oro); } #admin nav .find[hidden] { display: none; } #admin nav .find::placeholder { color: var(--cal-d); }
#admin .ad-body { padding: 14px 18px 18px; }
#admin .ad-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
#admin .ad-list li { display: flex; align-items: center; gap: 12px; padding: 9px 10px; background: var(--pizarra-d); border-left: 4px solid var(--cal-d); }
#admin .ad-list li.banned { border-left-color: var(--gules); } #admin .ad-list li.banned > div { opacity: .7; } #admin .ad-list li.admin { border-left-color: var(--oro); }
#admin .ad-events li.on { border-left-color: var(--oro); }
#admin .ad-list li > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
#admin .ad-list b { font-size: 17px; } #admin .ad-list small { color: var(--cal-d); font-size: 13px; }
#admin .ad-list q { font-size: 14px; font-style: italic; }
#admin .tag { display: inline-block; margin-left: 6px; padding: 0 6px; background: var(--oro); color: var(--pizarra) !important; font-weight: 700; font-size: 12px; vertical-align: 2px; }
#admin .tag.ban { background: var(--gules); color: var(--cal) !important; } #admin .tag.gray { background: var(--cal-d); }
#admin .ad-acts { display: flex; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
#admin .ad-empty { color: var(--cal-d); margin: 6px 0; } #admin mark { background: var(--oro); color: var(--pizarra); }
#admin .left { font-variant-numeric: tabular-nums; }
#admin .ad-result { display: flex; align-items: flex-start; gap: 10px; margin: 12px 18px 0; padding: 10px 12px; background: var(--pizarra-d); border-left: 4px solid var(--sinople); }
#admin .ad-result.bad { border-left-color: var(--gules); } #admin .ad-result[hidden] { display: none; }
#admin .ad-result > div { flex: 1; } #admin .ad-result .x { padding: 2px 8px; background: none; color: var(--cal-d); font-size: 18px; line-height: 1; }
#admin .ad-result .pw { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; } #admin .ad-result .pw small { width: 100%; color: var(--cal-d); }
#admin .ad-result code { font: 700 24px/1.2 ui-monospace, monospace; padding: 4px 10px; background: var(--cal); color: var(--pizarra); user-select: all; }
#admin label { display: block; font-weight: 700; margin-bottom: 6px; }
#admin textarea { width: 100%; box-sizing: border-box; font: 500 16px var(--text); padding: 8px; border: 0; border-radius: 0; background: var(--cal); color: var(--pizarra); resize: vertical; user-select: text; }
#admin .ad-count { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin: 6px 0 8px; font-size: 13px; color: var(--cal-d); font-variant-numeric: tabular-nums; }
#admin .ad-count .over { color: #ffb38a; font-weight: 700; }
#admin .ad-sent { margin-top: 14px; } #admin .ad-sent h3 { margin: 0 0 6px; font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: var(--cal-d); }
@media (max-width: 720px) { #admin .ad-stats { grid-template-columns: repeat(3, 1fr); } #admin .ad-list li { flex-direction: column; align-items: stretch; } #admin nav { flex-wrap: wrap; } #admin nav .find { width: 100%; margin: 6px 0; } }
`;

export function createAdminPanel(op: (o: AdminOp) => void, onPlay: () => void) {
  const style = document.createElement("style"); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement("div"); el.id = "admin"; el.hidden = true;
  el.setAttribute("role", "dialog"); el.setAttribute("aria-labelledby", "admin-h");
  el.innerHTML = `<div class="ad-win">
    <header><div><small>Valdoria · beta</small><h2 id="admin-h">Administración</h2></div>
      <span class="ad-sync" aria-live="off"></span><button data-op="refresh">Actualizar</button><button class="ad-play">Jugar ▸</button></header>
    <div class="ad-stats"></div>
    <nav></nav>
    <div class="ad-result" role="status" hidden></div>
    <section class="ad-body"></section></div>`;
  document.body.append(el);
  for (const t of ["keydown", "keyup", "pointerdown", "wheel"]) el.addEventListener(t, e => e.stopPropagation());
  const statsEl = el.querySelector<HTMLElement>(".ad-stats")!, nav = el.querySelector<HTMLElement>("nav")!, bodyEl = el.querySelector<HTMLElement>(".ad-body")!;
  const resEl = el.querySelector<HTMLElement>(".ad-result")!, syncEl = el.querySelector<HTMLElement>(".ad-sync")!;
  nav.innerHTML = TABS.map(([id, l]) => `<button data-tab="${id}" aria-pressed="false">${l}<b class="n" hidden></b></button>`).join("") + `<input class="find" type="search" placeholder="Buscar cuenta o personaje…" aria-label="Buscar">`;
  const find = nav.querySelector<HTMLInputElement>(".find")!;
  let tab: Tab = "pending", state: State | null = null, timer = 0, tick = 0, syncedAt = 0, resTimer = 0, query = "", draft = "";
  const sent: { text: string; at: number }[] = [];

  // ---- acciones ----
  /** Primer clic arma el botón («¿Seguro?»), el segundo antes de 3 s ejecuta. */
  const armed = new Map<HTMLButtonElement, number>();
  const confirmed = (b: HTMLButtonElement, ask: string) => {
    if (armed.has(b)) { clearTimeout(armed.get(b)); armed.delete(b); return true; }
    const was = b.textContent; b.textContent = ask; b.classList.add("armed");
    armed.set(b, window.setTimeout(() => { armed.delete(b); b.textContent = was; b.classList.remove("armed"); }, 3000));
    return false;
  };
  el.addEventListener("click", ev => {
    const t = ev.target as HTMLElement, b = t.closest<HTMLButtonElement>("button");
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.tab) { setTab(d.tab as Tab); return; }
    if (b.classList.contains("ad-play")) { api.hide(); onPlay(); return; }
    if (b.classList.contains("x")) { resEl.hidden = true; return; }
    if (b.classList.contains("ad-copy")) { const pw = resEl.querySelector("code")?.textContent ?? ""; void navigator.clipboard?.writeText(pw).then(() => { b.textContent = "✓ Copiada"; }, () => { b.textContent = "Selecciónala y cópiala"; }); return; }
    if (d.op === "approve" || d.op === "resetPass" || d.op === "unban") { b.disabled = true; op({ op: d.op, user: d.user! }); return; }
    if (d.op === "reject" || d.op === "ban") { if (confirmed(b, d.op === "reject" ? "¿Rechazar?" : "¿Bloquear y expulsar?")) { b.disabled = true; op({ op: d.op, user: d.user! }); } return; }
    if (d.op === "kick") { if (confirmed(b, "¿Expulsar?")) { b.disabled = true; op({ op: "kick", name: d.name! }); } return; }
    if (d.op === "event") {
      const min = Number(d.min);
      if (min === 0 && !confirmed(b, "¿Terminar ya?")) return;
      op({ op: "event", id: d.id as WorldEventId, minutes: min }); return;
    }
    if (d.op === "announce") {
      const txt = draft.trim(); if (!txt || txt.length > ANNOUNCE_MAX) return;
      if (!confirmed(b, "¿Enviar a todos?")) return;
      op({ op: "announce", text: txt }); sent.unshift({ text: txt, at: Date.now() }); sent.length = Math.min(sent.length, 5); draft = ""; renderBody(true); return;
    }
    if (d.op === "refresh") { op({ op: "refresh" }); syncEl.textContent = "Actualizando…"; }
  });
  find.addEventListener("input", () => { query = find.value.trim().toLowerCase(); renderBody(); });
  bodyEl.addEventListener("input", ev => {
    const t = ev.target as HTMLTextAreaElement; if (t.id !== "ad-text") return;
    draft = t.value; const n = draft.length, c = bodyEl.querySelector<HTMLElement>(".ad-count span")!;
    c.textContent = `${n} / ${ANNOUNCE_MAX}`; c.classList.toggle("over", n > ANNOUNCE_MAX);
    bodyEl.querySelector<HTMLButtonElement>('[data-op="announce"]')!.disabled = !draft.trim() || n > ANNOUNCE_MAX;
  });

  // ---- dibujo ----
  const matches = (...s: (string | undefined)[]) => !query || s.some(x => x?.toLowerCase().includes(query));
  const hl = (s: string) => { const e = esc(s); if (!query) return e; const i = s.toLowerCase().indexOf(query); return i < 0 ? e : esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, i + query.length)) + "</mark>" + esc(s.slice(i + query.length)); };
  function setTab(t: Tab) {
    tab = t; find.hidden = t === "events" || t === "announce";
    nav.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tab === t)));
    renderBody(true);
  }
  function renderStats() {
    if (!state) { statsEl.innerHTML = ""; return; }
    const now = Date.now(), a = state.accounts;
    const pend = a.filter(x => x.status === "pending").length, act = a.filter(x => x.status === "active").length, ban = a.filter(x => x.status === "banned").length;
    const evs = state.events.filter(e => e.until > now).length;
    const tile = (t: Tab, n: number, l: string, cls = "") => `<button data-tab="${t}" class="${cls}"><b>${n}</b><span>${l}</span></button>`;
    statsEl.innerHTML = tile("pending", pend, "Solicitudes", pend ? "hot" : "") + tile("accounts", act, "Cuentas activas") + tile("accounts", ban, "Bloqueadas", ban ? "hot" : "")
      + tile("online", state.online.length, "Conectados", state.online.length ? "live" : "") + tile("events", evs, "Eventos activos", evs ? "live" : "");
    const counts: Partial<Record<Tab, [number, boolean]>> = { pending: [pend, true], online: [state.online.length, false], events: [evs, false] };
    nav.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach(b => {
      const c = counts[b.dataset.tab as Tab], n = b.querySelector<HTMLElement>(".n")!;
      n.hidden = !c || !c[0]; if (c) { n.textContent = String(c[0]); n.classList.toggle("gray", !c[1]); }
    });
  }
  function body(): string {
    if (!state) return `<p class="ad-empty">Cargando…</p>`;
    const now = Date.now();
    if (tab === "pending") {
      const list = state.accounts.filter(a => a.status === "pending" && matches(a.user, a.email, a.note)).sort((x, y) => x.created - y.created);
      return list.length ? `<ul class="ad-list">${list.map(a => `<li><div><b>${hl(a.user)}</b><small>${a.email ? hl(a.email) + " · " : ""}pedida <span title="${date(a.created)}">${ago(a.created)}</span></small>${a.note ? `<q>${esc(a.note)}</q>` : ""}</div>
        <span class="ad-acts"><button data-op="approve" data-user="${esc(a.user)}" class="ok">Aceptar</button><button data-op="reject" data-user="${esc(a.user)}" class="no">Rechazar</button></span></li>`).join("")}</ul>`
        : `<p class="ad-empty">${query ? "Ninguna solicitud coincide." : "No hay solicitudes pendientes. ✓"}</p>`;
    }
    if (tab === "accounts") {
      const list = state.accounts.filter(a => a.status !== "pending" && matches(a.user, a.email, ...a.chars))
        .sort((x, y) => (y.role === "admin" ? 1 : 0) - (x.role === "admin" ? 1 : 0) || (y.lastLogin ?? 0) - (x.lastLogin ?? 0));
      const online = new Set(state.online.map(o => o.user));
      return list.length ? `<ul class="ad-list">${list.map(a => `<li class="${a.status}${a.role === "admin" ? " admin" : ""}"><div><b>${hl(a.user)}${a.role === "admin" ? '<span class="tag">admin</span>' : ""}${a.status === "banned" ? '<span class="tag ban">bloqueada</span>' : ""}${online.has(a.user) ? '<span class="tag gray">conectado</span>' : ""}</b>
        <small>${a.chars.length ? a.chars.map(hl).join(", ") : "sin personajes"} · última vez <span title="${date(a.lastLogin)}">${ago(a.lastLogin)}</span>${a.email ? " · " + hl(a.email) : ""}</small></div>
        <span class="ad-acts"><button data-op="resetPass" data-user="${esc(a.user)}">Contraseña temporal</button>${a.role === "admin" ? "" : a.status === "banned" ? `<button data-op="unban" data-user="${esc(a.user)}">Desbloquear</button>` : `<button data-op="ban" data-user="${esc(a.user)}" class="no">Bloquear</button>`}</span></li>`).join("")}</ul>`
        : `<p class="ad-empty">Ninguna cuenta coincide.</p>`;
    }
    if (tab === "online") {
      const list = state.online.filter(o => matches(o.name, o.user)).sort((x, y) => y.level - x.level);
      return list.length ? `<ul class="ad-list">${list.map(o => `<li><div><b>${hl(o.name)}</b><small>cuenta ${hl(o.user || "—")} · nivel ${o.level}</small></div><span class="ad-acts"><button data-op="kick" data-name="${esc(o.name)}" class="no">Expulsar</button></span></li>`).join("")}</ul>`
        : `<p class="ad-empty">${query ? "Nadie conectado coincide." : "No hay nadie conectado."}</p>`;
    }
    if (tab === "events") {
      return `<ul class="ad-list ad-events">${(Object.keys(WORLD_EVENTS) as WorldEventId[]).map(id => {
        const ev = WORLD_EVENTS[id], on = state!.events.find(e => e.id === id && e.until > now);
        return `<li class="${on ? "on" : ""}"><div><b>${ev.name}${on ? `<span class="tag">activo · <span class="left" data-until="${on.until}">${clock(on.until - now)}</span></span>` : ""}</b><small>${ev.desc}</small></div>
          <span class="ad-acts">${[15, 30, 60].map(m => `<button data-op="event" data-id="${id}" data-min="${m}">${on ? "+" : ""}${m} min</button>`).join("")}${on ? `<button data-op="event" data-id="${id}" data-min="0" class="no">Terminar</button>` : ""}</span></li>`;
      }).join("")}</ul>`;
    }
    return `<label for="ad-text">Aviso para todos los jugadores conectados</label><textarea id="ad-text" rows="3" placeholder="Por ejemplo: esta noche reiniciamos el servidor a las 22:00"></textarea>
      <div class="ad-count"><span>0 / ${ANNOUNCE_MAX}</span><button data-op="announce" class="ok" disabled>Enviar aviso</button></div>
      ${sent.length ? `<div class="ad-sent"><h3>Enviados en esta sesión</h3><ul class="ad-list">${sent.map(s => `<li><div><b>${esc(s.text)}</b><small>${new Date(s.at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</small></div></li>`).join("")}</ul></div>` : ""}`;
  }
  /** Redibuja la lista. En la pestaña de avisos se conserva el borrador (y no se toca mientras se escribe). */
  function renderBody(force = false) {
    if (el.hidden) return;
    const ta = bodyEl.querySelector<HTMLTextAreaElement>("#ad-text");
    if (!force && tab === "announce" && ta && document.activeElement === ta) return;
    if (!force && armed.size) return; // un botón esperando su «¿Seguro?»: no se le quita de debajo del ratón
    const scroll = el.scrollTop;
    bodyEl.innerHTML = body();
    const nt = bodyEl.querySelector<HTMLTextAreaElement>("#ad-text");
    if (nt) { nt.value = draft; nt.dispatchEvent(new Event("input", { bubbles: true })); }
    el.scrollTop = scroll;
  }
  function renderResult(r: Result) {
    clearTimeout(resTimer);
    resEl.className = "ad-result " + (r.ok ? "ok" : "bad"); resEl.hidden = false;
    resEl.innerHTML = `<div><span>${esc(r.text)}</span>${r.tempPass ? `<div class="pw"><small>Contraseña temporal de <b>${esc(r.user ?? "")}</b> (dásela; al entrar tendrá que cambiarla):</small><code>${esc(r.tempPass)}</code><button class="ad-copy">Copiar</button></div>` : ""}</div><button class="x" aria-label="Cerrar">×</button>`;
    if (!r.tempPass) resTimer = window.setTimeout(() => { resEl.hidden = true; }, 6000); // la contraseña se queda hasta cerrarla
  }
  /** Cada segundo: cuenta atrás de los eventos y «actualizado hace…», sin redibujar nada más. */
  function everySecond() {
    const now = Date.now();
    bodyEl.querySelectorAll<HTMLElement>("[data-until]").forEach(s => { const left = Number(s.dataset.until) - now; s.textContent = clock(left); if (left <= 0) op({ op: "refresh" }); });
    if (syncedAt) { const s = Math.round((now - syncedAt) / 1000); syncEl.textContent = s < 2 ? "Actualizado" : `Actualizado hace ${s} s`; }
  }

  const api = {
    get open() { return !el.hidden; },
    show() {
      el.hidden = false; setTab(tab); renderStats(); op({ op: "refresh" });
      clearInterval(timer); timer = window.setInterval(() => op({ op: "refresh" }), 10000);
      clearInterval(tick); tick = window.setInterval(everySecond, 1000);
    },
    hide() { el.hidden = true; clearInterval(timer); clearInterval(tick); },
    setState(s: State) { state = s; syncedAt = Date.now(); renderStats(); renderBody(); everySecond(); },
    setResult(r: Result) { renderResult(r); },
  };
  return api;
}
