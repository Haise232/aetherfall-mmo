// Pantalla de entrada (beta con cuentas): entrar o solicitar cuenta, cambiar la contraseña temporal y, después,
// elegir o crear personaje. La ciudad se sigue viendo detrás del estandarte.
import { MAX_CHARS, PASS_MIN, USER_RE, classOf, lookColor, styleOf, type CharSummary } from "@mmorpg/shared";
const CSS = `
#login { position: fixed; inset: 0; z-index: 50; display: none; background: linear-gradient(90deg, rgba(13,18,28,.55), rgba(13,18,28,.12) 60%); font-family: var(--text); color: var(--cal); }
#login.open { display: block; }
/* El estandarte cuelga de un asta sobre la ciudad. */
#login .hang { position: absolute; top: 0; left: clamp(16px, 9vw, 140px); width: min(440px, calc(100vw - 32px)); max-height: 100vh; display: flex; flex-direction: column;
  filter: drop-shadow(7px 7px 0 rgba(13,18,28,.5)); transform-origin: top; }
#login.open .hang { animation: unfurl .75s cubic-bezier(.3,1.25,.5,1) both; }
@keyframes unfurl { from { transform: translateY(-104%); } to { transform: none; } }
#login .rod { flex: none; height: 14px; margin: 0 -18px; background: var(--pizarra); border-bottom: 3px solid var(--oro); }
#login form { margin: 0; padding: 26px 36px 92px; background: var(--gules); overflow: hidden auto; min-height: 0;
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 56px), 0 100%); }
#login form.shake { animation: lg-shake .38s ease-in-out; }
@keyframes lg-shake { 20% { transform: translateX(-8px); } 45% { transform: translateX(7px); } 70% { transform: translateX(-4px); } 90% { transform: translateX(2px); } }
#login .crest { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
#login svg.castle { display: block; width: 64px; height: auto; fill: var(--oro); }
#login .net { display: inline-flex; align-items: center; gap: 7px; padding: 3px 10px 4px; font-size: 13px; font-weight: 700; background: rgba(13,18,28,.35); }
#login .net i { width: 9px; height: 9px; border-radius: 50%; background: var(--oro); }
#login .net.wait i { animation: lg-pulse 1s ease-in-out infinite alternate; } #login .net.on i { background: #7fd17a; } #login .net.off i { background: var(--cal-d); }
@keyframes lg-pulse { to { opacity: .25; } }
#login h1 { margin: 8px 0 0; font: 700 clamp(56px, 11vh, 88px)/.92 var(--display); letter-spacing: 1px; }
#login .sub { margin: 8px 0 18px; font-size: 18px; line-height: 1.3; max-width: 28ch; }
#login label { display: block; font-size: 16px; font-weight: 700; margin-bottom: 5px; }
#login input { width: 100%; box-sizing: border-box; font: 500 20px var(--text); color: var(--pizarra); padding: 9px 12px 10px;
  border: 0; border-radius: 0; background: var(--cal); outline: 3px solid transparent; outline-offset: 2px; }
#login input:focus { outline-color: var(--oro); }
#login input[aria-invalid="true"] { box-shadow: inset 0 -4px 0 #d8a02a; }
#login input::placeholder { color: #8d8672; }
#login .pw { position: relative; } #login .pw input { padding-right: 84px; }
#login .pw .eye { position: absolute; right: 6px; top: 50%; translate: 0 -50%; margin: 0; width: auto; padding: 5px 9px 6px; font-size: 13px; box-shadow: none; background: var(--pizarra); color: var(--cal); }
#login .pw .eye:hover:not(:disabled) { background: var(--pizarra-d); }
#login .caps { display: none; margin-top: 5px; font-size: 13px; font-weight: 700; color: var(--oro); } #login .caps.on { display: block; }
#login .fhint { min-height: 18px; margin-top: 4px; font-size: 13px; font-weight: 500; opacity: .9; } #login .fhint.good { color: #b9f0a8; opacity: 1; } #login .fhint.bad { color: #ffd9a0; opacity: 1; }
#login .hint { font-size: 14px; margin-top: 10px; min-height: 22px; line-height: 1.3; }
#login .err { font-weight: 700; background: var(--cal); color: var(--gules); padding: 6px 9px; }
#login .hint.ok { font-weight: 700; background: var(--sinople); color: var(--cal); padding: 6px 9px; }
#login button { margin-top: 10px; width: 100%; padding: 12px; cursor: pointer; font: 800 19px var(--text); color: var(--pizarra);
  border: 0; border-radius: 0; background: var(--oro); box-shadow: 4px 4px 0 var(--pizarra-d); outline: 3px solid transparent; outline-offset: 3px; }
#login button:hover:not(:disabled) { background: var(--cal); }
#login button:focus-visible { outline-color: var(--cal); }
#login button:active:not(:disabled) { transform: translate(2px, 2px); box-shadow: 2px 2px 0 var(--pizarra-d); }
#login button:disabled { background: var(--cal-d); cursor: default; }
#login .go.busy::after { content: ""; display: inline-block; width: 12px; height: 12px; margin-left: 10px; vertical-align: -1px; border: 3px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: lg-spin .8s linear infinite; }
@keyframes lg-spin { to { transform: rotate(1turn); } }
/* Pestañas */
#login .tabs { display: flex; gap: 4px; margin: 0 0 14px; }
#login .tabs button { margin: 0; width: auto; flex: 1; padding: 7px 10px 8px; font-size: 16px; background: rgba(13,18,28,.25); color: var(--cal); box-shadow: none; }
#login .tabs button[aria-selected="true"] { background: var(--cal); color: var(--gules); }
#login .tabs button:hover:not([aria-selected="true"]) { background: rgba(13,18,28,.45); }
#login .field { margin-bottom: 8px; } #login .field small { font-weight: 500; opacity: .8; }
#login .remember { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 500; margin: 6px 0 0; cursor: pointer; }
#login .remember input { width: 20px; height: 20px; padding: 0; accent-color: var(--oro); }
#login .who { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin: 0 0 12px; font-size: 16px; }
#login .link { margin: 0; width: auto; padding: 0; background: none; box-shadow: none; color: var(--cal); font-weight: 500; font-size: 15px; text-decoration: underline; text-underline-offset: 3px; }
#login .link:hover:not(:disabled) { background: none; color: var(--oro); }
#login .note { margin: 0 0 12px; font-size: 15px; line-height: 1.35; }
/* Personajes: fichas con el color de su clase */
#login .chars { list-style: none; margin: 0 0 14px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
#login .chars button { margin: 0; display: grid; grid-template-columns: 8px 1fr auto; align-items: center; gap: 0 12px; text-align: left; padding: 0 14px 0 0; background: var(--cal); color: var(--pizarra); box-shadow: 4px 4px 0 var(--pizarra-d); }
#login .chars button:hover:not(:disabled), #login .chars button:focus-visible { background: #fff6df; }
#login .chars .stripe { align-self: stretch; background: var(--c); }
#login .chars .nm { padding: 9px 0 10px; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
#login .chars b { font: 700 24px/1 var(--display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#login .chars .cls { font-size: 14px; font-weight: 700; color: #6b6450; }
#login .chars .lv { display: flex; flex-direction: column; align-items: center; min-width: 44px; padding: 4px 6px; background: var(--pizarra); color: var(--oro); font: 800 20px/1 var(--text); }
#login .chars .lv small { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: var(--cal-d); margin-bottom: 2px; }
#login .chars kbd { font-size: 11px; margin-left: 6px; vertical-align: 2px; }
#login .empty { margin: 0 0 12px; font-size: 16px; }
#login .new { display: flex; gap: 6px; } #login .new input { flex: 1; } #login .new button { margin: 0; width: auto; padding: 0 16px; }
#login .admin-open { margin: 0 0 12px; background: var(--pizarra); color: var(--oro); }
#login .admin-open:hover:not(:disabled) { background: var(--pizarra-d); color: var(--cal); }
/* Solicitud enviada: pasos */
#login .steps { list-style: none; counter-reset: st; margin: 4px 0 8px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
#login .steps li { counter-increment: st; display: grid; grid-template-columns: 30px 1fr; gap: 10px; align-items: start; font-size: 15px; line-height: 1.35; }
#login .steps li::before { content: counter(st); display: grid; place-items: center; height: 30px; background: var(--cal); color: var(--gules); font: 800 17px var(--text); }
#login .steps li.done::before { content: "✓"; background: var(--sinople); color: var(--cal); }
/* Seguridad de la contraseña */
#login .meter { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; margin-top: 6px; }
#login .meter i { height: 6px; background: rgba(239,230,208,.28); } #login .meter[data-n="1"] i:nth-child(-n+1) { background: #ffb38a; }
#login .meter[data-n="2"] i:nth-child(-n+2) { background: var(--oro); } #login .meter[data-n="3"] i:nth-child(-n+3), #login .meter[data-n="4"] i { background: #9fe08f; }
/* Controles: plegados en una pestaña abajo a la derecha */
#login .keys { position: absolute; right: clamp(16px, 3vw, 40px); bottom: 22px; max-width: min(560px, calc(100vw - 32px)); display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
#login .keys > button { margin: 0; width: auto; padding: 8px 14px; font-size: 15px; background: var(--pizarra); color: var(--cal); box-shadow: 4px 4px 0 rgba(13,18,28,.5); }
#login .keys > button:hover { background: var(--pizarra-d); }
#login dl { margin: 0; box-sizing: border-box; max-height: calc(100vh - 110px); overflow: auto; padding: 14px 18px 16px; background: var(--pizarra); box-shadow: 4px 4px 0 rgba(13,18,28,.5);
  display: grid; grid-template-columns: auto 1fr; gap: 7px 14px; align-items: center; font-size: 14px; }
#login dl[hidden] { display: none; }
#login dt { display: flex; gap: 3px; justify-content: flex-end; } #login dd { margin: 0; }
@media (max-width: 900px) { #login .keys { display: none; } }
@media (max-height: 640px) { #login form { padding: 16px 28px 70px; } #login svg.castle { width: 46px; } #login .sub { display: none; } }
@media (max-width: 520px) { #login .hang { left: 16px; } #login form { padding-left: 22px; padding-right: 22px; } }
@media (prefers-reduced-motion: reduce) { #login.open .hang, #login form.shake, #login .net.wait i { animation: none; } }
`;

const KEYS: [string, string][] = [
  ["<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>", "Moverte (<kbd>Espacio</kbd> salta)"],
  ["<kbd>Shift</kbd> <kbd>Q</kbd>", "Rodada: mientras ruedas, los golpes no te alcanzan. Sal de las zonas rojas"],
  ["<kbd>Tab</kbd>", "Siguiente enemigo, primero los que te atacan"],
  ["<kbd>Ratón</kbd>", "Arrastra para girar la cámara; rueda para el zoom"],
  ["<kbd>Clic</kbd>", "En el suelo: ir hasta ahí. En un enemigo: seleccionarlo (otra vez o clic derecho: atacar)"],
  ["<kbd>V</kbd>", "Bloquear el ratón para mirar (<kbd>V</kbd> o <kbd>Esc</kbd> lo suelta)"],
  ["<kbd>1</kbd>–<kbd>4</kbd> <kbd>K</kbd>", "Habilidades y su progresión"],
  ["<kbd>R</kbd>", "Montura (los magos, escoba: <kbd>Espacio</kbd> sube, <kbd>Shift</kbd> baja). Junto al agua, barca"],
  ["<kbd>E</kbd>", "Hablar, sentarse o trabajar en tu oficio (tira de la caña cuando pica; golpea en la zona dorada)"],
  ["<kbd>I</kbd> <kbd>J</kbd> <kbd>M</kbd>", "Inventario, diario de misiones y mapa"],
  ["<kbd>Enter</kbd>", "Chat (<b>/pvp</b>, <b>/saludar</b>, <b>/sentarse</b>…)"],
];

export interface Login {
  /** Pantalla de cuenta (entrar o solicitar); `msg` en rojo (o en verde si `ok`). */
  showAuth(msg?: string, ok?: boolean): void;
  /** Selección de personaje de la cuenta `user` (los administradores ven también el panel). */
  showChars(user: string, chars: CharSummary[], error?: string, admin?: boolean): void;
  /** Cambio de contraseña obligatorio (después de una temporal). */
  showChange(user: string, error?: string): void;
  /** Solicitud de cuenta recibida: explica lo que viene después. */
  showRequested(text: string): void;
  hide(): void;
  /** Los botones solo se activan cuando hay conexión con el servidor. */
  setReady(ready: boolean, text?: string): void;
  /** Bloquea el formulario mientras el servidor responde. */
  busy(text: string): void;
  /** Se cortó la conexión (el sello del estandarte lo dice). */
  offline(): void;
  readonly open: boolean;
}
export interface LoginHandlers {
  login(user: string, pass: string, remember: boolean): void;
  register(user: string, email: string, note: string): void;
  changePass(pass: string): void;
  play(name: string): void;
  logout(): void;
  admin(): void;
}

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento: no pasa nada */ } },
};
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Qué le falta a un nombre de usuario (o "" si vale). */
function userProblem(v: string) {
  if (!v) return "";
  if (v.length < 3) return `Faltan ${3 - v.length} ${3 - v.length === 1 ? "carácter" : "caracteres"} (mínimo 3).`;
  if (v.length > 16) return "Máximo 16 caracteres.";
  if (!USER_RE.test(v)) return "Solo letras, números y guion bajo (_), sin espacios.";
  return "";
}
/** Seguridad orientativa de 0 a 4: largo y variedad. */
function strength(p: string) {
  if (!p) return 0;
  let n = p.length >= PASS_MIN ? 1 : 0;
  if (p.length >= 12) n++;
  const kinds = [/[a-zà-ÿ]/, /[A-ZÀ-Ý]/, /\d/, /[^\p{L}\p{N}]/u].filter(r => r.test(p)).length;
  if (kinds >= 2) n++; if (kinds >= 3) n++;
  return p.length < PASS_MIN ? Math.min(n, 1) : Math.min(4, n);
}
const STRENGTH = ["", "Débil", "Aceptable", "Buena", "Muy buena"];

export function createLogin(city: string, h: LoginHandlers): Login {
  const style = document.createElement("style"); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement("div"); el.id = "login";
  const keysOpen = store.get("keysOpen") === "1";
  el.innerHTML = `
    <div class="hang"><div class="rod"></div>
    <form autocomplete="on" novalidate>
      <div class="crest">
        <svg class="castle" viewBox="0 0 76 52" aria-hidden="true"><path d="M0 52V18h4v-6h4v6h4v-6h4v6h4v12h8V8h4V0h4v8h4V0h4v8h4V0h4v8h4v22h8V18h4v-6h4v6h4v-6h4v6h4v34H46V40a8 8 0 0 0-16 0v12z"/></svg>
        <span class="net wait" role="status"><i></i><span>Conectando…</span></span>
      </div>
      <h1></h1>
      <p class="sub">Ciudad amurallada. Dentro estás a salvo; fuera rondan los lobos.</p>
      <div class="body"></div>
      <div class="hint" role="status" aria-live="polite"></div>
    </form></div>
    <div class="keys"><button type="button" class="keys-toggle" aria-expanded="${keysOpen}">⌨ Controles</button>
      <dl ${keysOpen ? "" : "hidden"}>${KEYS.map(([k, d]) => `<dt>${k}</dt><dd>${d}</dd>`).join("")}</dl></div>`;
  document.body.appendChild(el);
  el.querySelector("h1")!.textContent = city;
  const form = el.querySelector("form")!, body = el.querySelector<HTMLElement>(".body")!, hint = el.querySelector<HTMLElement>(".hint")!;
  const net = el.querySelector<HTMLElement>(".net")!;
  let ready = false, isOpen = false, mode: "login" | "register" | "requested" | "chars" | "change" = "login", busyText = "";
  let charsUser = "", charsList: CharSummary[] = [], isAdmin = false, requestedText = "", lastReq = "";
  const $ = <T extends HTMLElement>(s: string) => body.querySelector<T>(s);
  const say = (msg = "", err = false, ok = false) => { hint.textContent = msg; hint.classList.toggle("err", err && !!msg); hint.classList.toggle("ok", ok && !!msg); };
  const shake = () => { form.classList.remove("shake"); void form.offsetWidth; form.classList.add("shake"); };
  const fail = (msg: string, field?: string) => { say(msg, true); shake(); if (field) { const f = $<HTMLInputElement>(field); f?.setAttribute("aria-invalid", "true"); f?.focus(); } };
  const open = () => { isOpen = true; el.classList.add("open"); };
  const cleanName = (v: string) => v.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 16);
  const label = () => (!ready ? "Conectando…" : busyText || ({ login: "Entrar", register: "Solicitar cuenta", requested: "Ir a Entrar", chars: "Crear personaje", change: "Guardar contraseña" } as const)[mode]);
  const syncButtons = () => {
    body.querySelectorAll<HTMLButtonElement>("button").forEach(b => { if (!b.classList.contains("tab") && !b.classList.contains("eye") && !b.classList.contains("logout")) b.disabled = !ready || !!busyText; });
    const go = $<HTMLButtonElement>(".go"); if (go) { go.textContent = label(); go.classList.toggle("busy", !!busyText || !ready); }
  };
  const pwField = (id: string, lbl: string, ac: string, ph = "") => `
    <div class="field"><label for="${id}">${lbl}</label><div class="pw"><input id="${id}" type="password" maxlength="128" autocomplete="${ac}" ${ph ? `placeholder="${ph}"` : ""}>
    <button type="button" class="eye" aria-controls="${id}" aria-pressed="false">Mostrar</button></div><div class="caps" role="status">Bloq Mayús activado</div></div>`;

  function renderAuth() {
    const reg = mode === "register", last = store.get("lastUser") ?? "";
    body.innerHTML = `
      <div class="tabs" role="tablist"><button type="button" class="tab" role="tab" data-mode="login" aria-selected="${!reg}">Entrar</button><button type="button" class="tab" role="tab" data-mode="register" aria-selected="${reg}">Solicitar cuenta</button></div>
      <div class="field"><label for="login-user">Usuario</label><input id="login-user" name="username" maxlength="16" spellcheck="false" autocapitalize="off" autocomplete="username" placeholder="De 3 a 16 letras o números" value="${reg ? esc(lastReq) : esc(last)}">
        ${reg ? `<div class="fhint" id="user-hint">Así te verán los administradores. Letras, números y _.</div>` : ""}</div>
      ${reg ? `<p class="note">La beta es por invitación: pide tu cuenta y, cuando la aprobemos, te daremos una contraseña temporal.</p>
      <div class="field"><label for="login-mail">Correo <small>(opcional, para avisarte)</small></label><input id="login-mail" type="email" maxlength="120" autocomplete="email"></div>
      <div class="field"><label for="login-note">Mensaje <small>(opcional: quién eres o quién te invita)</small></label><input id="login-note" maxlength="300" autocomplete="off"></div>`
      : `${pwField("login-pass", "Contraseña", "current-password")}
      <label class="remember"><input type="checkbox" id="login-rem" checked> Recordarme en este navegador</label>`}
      <button type="submit" class="go"></button>`;
    syncButtons();
    setTimeout(() => (!reg && last ? $<HTMLInputElement>("#login-pass") : $<HTMLInputElement>("#login-user"))?.focus(), 50);
  }
  function renderRequested() {
    body.innerHTML = `
      <p class="note">${esc(requestedText)}</p>
      <ol class="steps"><li class="done"><span>Has pedido la cuenta <b>${esc(lastReq)}</b>.</span></li><li><span>Un administrador la revisa y te da una <b>contraseña temporal</b>.</span></li><li><span>Entras con ella y eliges la tuya. ¡Y a jugar!</span></li></ol>
      <button type="button" class="go to-login"></button>`;
    syncButtons();
  }
  function renderChars() {
    const can = charsList.length < MAX_CHARS;
    body.innerHTML = `
      <p class="who"><span>Hola, <b class="me"></b>.</span><button type="button" class="link logout">Cerrar sesión</button></p>
      ${isAdmin ? `<button type="button" class="admin-open">⚙ Panel de administración</button>` : ""}
      ${charsList.length ? `<ul class="chars">${charsList.map((c, i) => {
        const cls = c.look ? classOf(c.look[0]) : undefined, st = c.look ? styleOf(c.look) : undefined;
        const col = "#" + lookColor(c.look).toString(16).padStart(6, "0");
        return `<li><button type="button" data-play="${i}" style="--c:${col}"><span class="stripe"></span><span class="nm"><b></b><span class="cls">${esc(st?.title ?? cls?.name ?? "Aventurero")}<kbd>${i + 1}</kbd></span></span><span class="lv"><small>Nivel</small>${c.level}</span></button></li>`;
      }).join("")}</ul>`
        : `<p class="empty">Aún no tienes personajes. Crea el primero:</p>`}
      ${can ? `<label for="login-name">Nuevo personaje <small>(${charsList.length} de ${MAX_CHARS})</small></label><div class="new"><input id="login-name" maxlength="16" spellcheck="false" autocomplete="off" placeholder="Por ejemplo, Aldara"><button type="submit" class="go"></button></div>`
        : `<p class="empty">Tienes el máximo de ${MAX_CHARS} personajes.</p>`}`;
    body.querySelector(".who .me")!.textContent = charsUser;
    body.querySelectorAll<HTMLElement>("[data-play] b").forEach((b, i) => { b.textContent = charsList[i]!.name; });
    syncButtons();
    setTimeout(() => (body.querySelector<HTMLElement>("[data-play]") ?? $<HTMLInputElement>("#login-name"))?.focus(), 50);
  }
  function renderChange() {
    body.innerHTML = `
      <p class="who"><span>Hola, <b class="me"></b>.</span><button type="button" class="link logout">Cerrar sesión</button></p>
      <p class="note">Estás usando una contraseña temporal. Elige la tuya para seguir.</p>
      <input type="text" name="username" autocomplete="username" hidden>
      ${pwField("login-new", "Contraseña nueva", "new-password", `Mínimo ${PASS_MIN} caracteres`)}
      <div class="meter" data-n="0" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="fhint" id="pass-hint">Mejor larga: una frase corta sirve.</div>
      ${pwField("login-new2", "Repítela", "new-password")}<div class="fhint" id="match-hint"></div>
      <button type="submit" class="go"></button>`;
    body.querySelector(".who .me")!.textContent = charsUser;
    (body.querySelector<HTMLInputElement>('input[name="username"]')!).value = charsUser;
    syncButtons();
    setTimeout(() => $<HTMLInputElement>("#login-new")?.focus(), 50);
  }
  const render = () => (mode === "chars" ? renderChars() : mode === "change" ? renderChange() : mode === "requested" ? renderRequested() : renderAuth());

  body.addEventListener("click", ev => {
    const t = ev.target as HTMLElement;
    const tab = t.closest<HTMLElement>("[data-mode]"); if (tab) { mode = tab.dataset.mode as typeof mode; say(); render(); return; }
    const eye = t.closest<HTMLButtonElement>(".eye");
    if (eye) { const inp = body.querySelector<HTMLInputElement>("#" + eye.getAttribute("aria-controls")); if (inp) { const show = inp.type === "password"; inp.type = show ? "text" : "password"; eye.textContent = show ? "Ocultar" : "Mostrar"; eye.setAttribute("aria-pressed", String(show)); inp.focus(); } return; }
    const play = t.closest<HTMLElement>("[data-play]"); if (play && ready && !busyText) { const c = charsList[Number(play.dataset.play)]; if (c) { api.busy("Entrando…"); h.play(c.name); } return; }
    if (t.closest(".logout")) { h.logout(); mode = "login"; say(); render(); return; }
    if (t.closest(".to-login")) { mode = "login"; say(); render(); const u = $<HTMLInputElement>("#login-user"); if (u) u.value = lastReq; setTimeout(() => $<HTMLInputElement>("#login-pass")?.focus(), 60); return; }
    if (t.closest(".admin-open")) h.admin();
  });
  // validación mientras se escribe
  body.addEventListener("input", ev => {
    const t = ev.target as HTMLInputElement;
    t.removeAttribute("aria-invalid");
    if (hint.classList.contains("err")) say();
    if (t.id === "login-user" && mode === "register") {
      const p = userProblem(t.value.trim()), fh = $<HTMLElement>("#user-hint")!;
      fh.textContent = !t.value ? "Así te verán los administradores. Letras, números y _." : p || "✓ Nombre válido";
      fh.className = "fhint " + (!t.value ? "" : p ? "bad" : "good");
    }
    if (t.id === "login-new" || t.id === "login-new2") {
      const a = $<HTMLInputElement>("#login-new")!.value, b = $<HTMLInputElement>("#login-new2")!.value, n = strength(a);
      $<HTMLElement>(".meter")!.dataset.n = String(n);
      const ph = $<HTMLElement>("#pass-hint")!;
      ph.textContent = !a ? "Mejor larga: una frase corta sirve." : a.length < PASS_MIN ? `Faltan ${PASS_MIN - a.length} caracteres.` : `Seguridad: ${STRENGTH[n]}`;
      ph.className = "fhint " + (!a ? "" : a.length < PASS_MIN ? "bad" : "good");
      const mh = $<HTMLElement>("#match-hint")!;
      mh.textContent = !b ? "" : a === b ? "✓ Coinciden" : "Aún no coinciden";
      mh.className = "fhint " + (!b ? "" : a === b ? "good" : "bad");
    }
  });
  // aviso de Bloq Mayús en las contraseñas
  const caps = (ev: KeyboardEvent) => {
    const t = ev.target as HTMLInputElement; if (!t.closest?.(".pw")) return;
    t.closest(".field")?.querySelector(".caps")?.classList.toggle("on", ev.getModifierState?.("CapsLock") ?? false);
  };
  body.addEventListener("keydown", caps); body.addEventListener("keyup", caps);
  // atajos 1-3 en la lista de personajes
  el.addEventListener("keydown", ev => {
    if (mode !== "chars" || (ev.target as HTMLElement).tagName === "INPUT") return;
    const n = Number(ev.key); if (n >= 1 && n <= charsList.length) { ev.preventDefault(); body.querySelector<HTMLButtonElement>(`[data-play="${n - 1}"]`)?.click(); }
  });
  el.querySelector(".keys-toggle")!.addEventListener("click", ev => {
    const b = ev.currentTarget as HTMLButtonElement, dl = el.querySelector("dl")!, show = dl.hidden;
    dl.hidden = !show; b.setAttribute("aria-expanded", String(show)); store.set("keysOpen", show ? "1" : "0");
  });
  form.addEventListener("submit", ev => {
    ev.preventDefault();
    if (!ready || busyText) return;
    if (mode === "requested") { $<HTMLButtonElement>(".to-login")?.click(); return; }
    if (mode === "chars") {
      const name = cleanName($<HTMLInputElement>("#login-name")?.value ?? "");
      if (name.length < 2) { fail("El nombre necesita al menos 2 letras o números.", "#login-name"); return; }
      api.busy("Creando…"); h.play(name); return;
    }
    if (mode === "change") {
      const a = $<HTMLInputElement>("#login-new")?.value ?? "", b = $<HTMLInputElement>("#login-new2")?.value ?? "";
      if (a.length < PASS_MIN) { fail(`La contraseña necesita al menos ${PASS_MIN} caracteres.`, "#login-new"); return; }
      if (a !== b) { fail("Las dos contraseñas no coinciden.", "#login-new2"); return; }
      api.busy("Guardando…"); h.changePass(a); return;
    }
    const user = ($<HTMLInputElement>("#login-user")?.value ?? "").trim(), pass = $<HTMLInputElement>("#login-pass")?.value ?? "", rem = $<HTMLInputElement>("#login-rem")?.checked ?? true;
    const prob = userProblem(user);
    if (!user || prob) { fail(prob || "Escribe tu usuario.", "#login-user"); return; }
    if (mode === "register") {
      lastReq = user;
      api.busy("Enviando…"); h.register(user, ($<HTMLInputElement>("#login-mail")?.value ?? "").trim(), ($<HTMLInputElement>("#login-note")?.value ?? "").trim());
    } else {
      if (!pass) { fail("Escribe tu contraseña.", "#login-pass"); return; }
      store.set("lastUser", user);
      api.busy("Entrando…"); h.login(user, pass, rem);
    }
  });
  // que las teclas del formulario no lleguen al juego
  for (const t of ["keydown", "keyup", "pointerdown", "wheel"]) el.addEventListener(t, e => e.stopPropagation());

  const api: Login = {
    showAuth(msg, ok) {
      const wasBusy = !!busyText; busyText = "";
      if (mode === "chars" || mode === "change" || mode === "requested" || ok) mode = "login";
      open(); render(); say(msg ?? "", !!msg && !ok, !!ok);
      if (msg && !ok && wasBusy) { shake(); const p = $<HTMLInputElement>("#login-pass"); if (p) { p.value = ""; p.focus(); } }
    },
    showRequested(text) { busyText = ""; requestedText = text; mode = "requested"; open(); render(); say(); },
    showChars(user, chars, error, admin) { busyText = ""; mode = "chars"; charsUser = user; charsList = chars; isAdmin = !!admin; open(); render(); say(error ?? "", !!error); if (error) shake(); },
    showChange(user, error) { busyText = ""; mode = "change"; charsUser = user; open(); render(); say(error ?? "", !!error); if (error) shake(); },
    hide() { isOpen = false; busyText = ""; el.classList.remove("open"); (document.activeElement as HTMLElement | null)?.blur?.(); },
    setReady(r, text) {
      ready = r; if (text) busyText = text; else if (!r) busyText = "";
      net.className = "net " + (r ? "on" : "wait"); net.querySelector("span")!.textContent = r ? "Conectado" : "Conectando…";
      syncButtons(); if (!r) say();
    },
    busy(text) { busyText = text; syncButtons(); say(); },
    offline() { net.className = "net off"; net.querySelector("span")!.textContent = "Sin conexión"; },
    get open() { return isOpen; },
  };
  render();
  return api;
}
