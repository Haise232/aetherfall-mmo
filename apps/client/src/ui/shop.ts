// Tiendas de Puerto Escama (ver shop.ts en shared): cañas de Tobías, barcas de Maese Quilla y la Lonja de Rosalba,
// que compra pescado. Ventana sencilla con el mismo lenguaje que la casa de subastas. El servidor decide (shopResult).
import { ITEMS, MOUNTS, RARITIES, SHOPS, baseItem, fishPrice, fmtCoins, npcOf, rarityOf, type ClientMsg, type InvState } from "@mmorpg/shared";

export function createShop(send: (m: ClientMsg) => void) {
  const root = document.createElement("div");
  root.id = "shop"; root.hidden = true;
  root.innerHTML = `
    <div class="sh-win" role="dialog" aria-modal="true" aria-labelledby="sh-h">
      <div class="sh-rod"></div>
      <header class="sh-head">
        <div><p class="sh-who"></p><h2 id="sh-h"></h2></div>
        <p class="sh-coins">Saldo <b></b></p>
        <button type="button" class="sh-x" aria-label="Cerrar la tienda">×</button>
      </header>
      <div class="sh-list"></div>
      <p class="sh-msg" aria-live="polite"></p>
    </div>`;
  document.body.append(root);
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const list = $<HTMLDivElement>(".sh-list"), msg = $<HTMLParagraphElement>(".sh-msg");
  let npc: string | null = null, inv: InvState | null = null;
  root.addEventListener("pointerdown", e => e.stopPropagation());
  root.addEventListener("click", e => {
    if (e.target === root) { api.close(); return; }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || !npc) return;
    if (b.classList.contains("sh-x")) { api.close(); return; }
    if (b.dataset.buy) send({ t: "shopBuy", npc, id: b.dataset.buy });
    if (b.dataset.sell) send({ t: "shopSell", npc, item: b.dataset.sell, qty: Number(b.dataset.qty) });
    if (b.dataset.sellall) for (const [id, n] of fishList()) send({ t: "shopSell", npc, item: id, qty: n });
  });
  addEventListener("keydown", e => { if (!root.hidden && e.key === "Escape") { e.stopPropagation(); api.close(); } }, true);

  const fishList = () => Object.entries(inv?.inv ?? {}).filter(([id, n]) => n > 0 && fishPrice(id, npc ? SHOPS[npc] : undefined) > 0)
    .sort((a, b) => fishPrice(b[0], SHOPS[npc!]) - fishPrice(a[0], SHOPS[npc!]));
  const color = (id: string) => "#" + RARITIES[rarityOf(id)]!.color.toString(16).padStart(6, "0");

  function render() {
    if (!npc) return;
    const shop = SHOPS[npc]!, n = npcOf(npc);
    $(".sh-who").textContent = n ? `${n.name} · ${n.title}` : "";
    $("#sh-h").textContent = shop.title;
    $(".sh-coins b").textContent = fmtCoins(inv?.coins ?? 0);
    const rows: string[] = [];
    for (const e of shop.sells) {
      const name = e.boat ? MOUNTS[e.boat].name : ITEMS[e.item!]?.name ?? e.id;
      const have = e.boat ? inv?.mounts?.includes(e.boat) : (inv?.inv[e.item!] ?? 0) > 0;
      const lockJob = e.minJob && (inv?.job !== "fisher" || (inv?.jobLevel ?? 1) < e.minJob);
      const poor = (inv?.coins ?? 0) < e.price;
      const why = have ? "Ya lo tienes" : lockJob ? `Pescador nivel ${e.minJob}` : poor ? "No te llega" : "";
      rows.push(`<div class="sh-row"><div class="sh-txt"><b>${name}</b><span>${e.desc}</span>${e.boat ? `<em>Velocidad ×${MOUNTS[e.boat].speedMult}</em>` : ""}</div>
        <div class="sh-buy"><b class="sh-price">${fmtCoins(e.price)}</b><button type="button" data-buy="${e.id}" ${why ? "disabled" : ""}>${why || "Comprar"}</button></div></div>`);
    }
    if (shop.buysFish) {
      const fish = fishList();
      rows.push(`<p class="sh-note">La Lonja paga el pescado a ${Math.round(shop.buysFish * 100)} % de su valor (el subastador de Valdoria, a la mitad).</p>`);
      if (!fish.length) rows.push(`<p class="sh-note">No llevas pescado. Pesca en los muelles, en la orilla o mar adentro.</p>`);
      for (const [id, q] of fish) {
        const p = fishPrice(id, shop);
        rows.push(`<div class="sh-row"><div class="sh-txt"><b style="color:${color(id)}">${ITEMS[baseItem(id)]?.name ?? id}</b><span>${rarityOf(id) ? "Calidad " + RARITIES[rarityOf(id)]!.name + " · " : ""}${q} en la mochila · ${fmtCoins(p)} cada una</span></div>
          <div class="sh-buy"><button type="button" data-sell="${id}" data-qty="1">Vender 1</button><button type="button" data-sell="${id}" data-qty="${q}">Todo (${fmtCoins(p * q)})</button></div></div>`);
      }
      if (fish.length > 1) rows.push(`<div class="sh-all"><button type="button" data-sellall="1">Vender todo el pescado (${fmtCoins(fish.reduce((a, [id, q]) => a + fishPrice(id, shop) * q, 0))})</button></div>`);
    }
    list.innerHTML = rows.join("");
  }

  const api = {
    get open() { return !root.hidden; },
    get npc() { return npc; },
    show(id: string, state: InvState | null) { npc = id; inv = state; msg.textContent = ""; render(); root.hidden = false; },
    setInv(state: InvState) { inv = state; if (!root.hidden) render(); },
    setResult(r: { ok: boolean; text: string }) { msg.textContent = r.text; msg.className = "sh-msg " + (r.ok ? "ok" : "bad"); },
    close() { root.hidden = true; npc = null; },
  };
  return api;
}
