// Tiendas de Puerto Escama: cañas (Tobías), barcas (Maese Quilla) y la Lonja, que compra pescado mejor que el
// subastador. Datos y reglas puras; el servidor valida distancia, nivel de oficio y besantes.
import type { BoatId } from "./classes";
import { ITEMS, baseItem } from "./items";

export interface ShopEntry {
  id: string;
  kind: "item" | "boat";
  item?: string; boat?: BoatId;
  price: number;
  /** Nivel de pescador necesario (si lo hay). */
  minJob?: number;
  desc: string;
}
export interface ShopDef { title: string; sells: ShopEntry[]; /** Compra pescado (cualquier rareza) a este múltiplo de basePrice. */ buysFish?: number }

export const SHOPS: Record<string, ShopDef> = {
  rodmaker: {
    title: "Aparejos de Tobías",
    sells: [
      { id: "ash_rod", kind: "item", item: "ash_rod", price: 120, minJob: 2, desc: "Flexible y noble. La picada dura un poco más, pican antes y salen piezas algo mejores." },
      { id: "deep_rod", kind: "item", item: "deep_rod", price: 450, minJob: 4, desc: "Para la mar abierta: con ella se pescan los bancos de altura (atún, pez espada) desde la barca." },
      { id: "leviathan_rod", kind: "item", item: "leviathan_rod", price: 1500, minJob: 7, desc: "Dicen que la hizo un loco con barba de ballena. Lo mejor que ha visto este puerto." },
    ],
  },
  shipwright: {
    title: "Grada de Maese Quilla",
    sells: [
      { id: "rowboat", kind: "boat", boat: "rowboat", price: 150, desc: "Bote de remos: barato y lento. Para ir de una isla a otra sin mojarse." },
      { id: "sailboat", kind: "boat", boat: "sailboat", price: 700, desc: "Velero ligero: el viento hace el trabajo. Bastante más rápido." },
      { id: "carrack", kind: "boat", boat: "carrack", price: 2400, desc: "Carabela de dos palos: la más veloz del puerto. Para capitanes de verdad." },
    ],
  },
  fishmonger: { title: "La Lonja de Rosalba", sells: [], buysFish: 0.8 },
};
/** Distancia máxima al tendero. */
export const SHOP_RANGE = 4.5;
/** Precio que paga la Lonja por una unidad (0 si no lo compra). */
export function fishPrice(item: string, shop: ShopDef | undefined): number {
  const d = ITEMS[item];
  if (!shop?.buysFish || !d || ITEMS[baseItem(item)]?.cat !== "fish" || !d.basePrice) return 0;
  return Math.max(1, Math.floor(d.basePrice * shop.buysFish));
}
