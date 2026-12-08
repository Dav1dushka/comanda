import { Extra, MenuItem, NewOrder } from "./types";

/** One line in the cart: a dish, the extras on it (pizzas only) and how many. */
export interface CartLine { key: string; item: MenuItem; extras: Extra[]; qty: number }

export const MAX_QTY = 20;

/** Same dish + same extras = same line, whatever order the extras were picked in. */
export const lineKey = (itemId: number, extras: Pick<Extra, "id">[]) =>
  `${itemId}:${extras.map((e) => e.id).sort((a, b) => a - b).join(",")}`;

export const unitPrice = (l: Pick<CartLine, "item" | "extras">) => l.item.price_cents + l.extras.reduce((s, e) => s + e.price_cents, 0);

export const cartTotal = (cart: CartLine[]) => cart.reduce((s, l) => s + unitPrice(l) * l.qty, 0);
export const cartCount = (cart: CartLine[]) => cart.reduce((s, l) => s + l.qty, 0);

export function addToCart(cart: CartLine[], item: MenuItem, extras: Extra[] = []): CartLine[] {
  const key = lineKey(item.id, extras);
  return cart.some((l) => l.key === key)
    ? cart.map((l) => (l.key === key ? { ...l, qty: Math.min(MAX_QTY, l.qty + 1) } : l))
    : [...cart, { key, item, extras, qty: 1 }];
}

/** +1 / -1 on a line; a line at zero disappears. */
export function bumpLine(cart: CartLine[], key: string, delta: number): CartLine[] {
  return cart.map((l) => (l.key === key ? { ...l, qty: Math.min(MAX_QTY, l.qty + delta) } : l)).filter((l) => l.qty > 0);
}

/** Drop lines whose dish or any extra is no longer available. Returns the cart and whether anything was removed. */
export function pruneSoldOut(cart: CartLine[], items: MenuItem[], extras: Extra[]): [CartLine[], boolean] {
  const ok = (l: CartLine) =>
    items.some((m) => m.id === l.item.id && m.available) && l.extras.every((x) => extras.some((e) => e.id === x.id && e.available));
  const kept = cart.filter(ok);
  return [kept, kept.length !== cart.length];
}

export function toOrderItems(cart: CartLine[]): NewOrder["items"] {
  return cart.map((l) => ({ item_id: l.item.id, qty: l.qty, extras: l.extras.map((e) => e.id) }));
}
