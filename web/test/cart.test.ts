import assert from "node:assert/strict";
import { test } from "node:test";
import { addToCart, bumpLine, cartCount, cartTotal, lineKey, MAX_QTY, pruneSoldOut, toOrderItems, unitPrice } from "../src/cart";
import { Extra, MenuItem } from "../src/types";

const margherita: MenuItem = { id: 1, name: "Margherita", description: "", category: "Pizze", price_cents: 850, available: true, station: "forno", tags: ["veg"] };
const tiramisu: MenuItem = { id: 12, name: "Tiramisù", description: "", category: "Dolci", price_cents: 600, available: true, station: "cucina", tags: [] };
const burrata: Extra = { id: 2, name: "Burrata", price_cents: 350, available: true };
const nduja: Extra = { id: 3, name: "'Nduja", price_cents: 150, available: true };

test("the same pizza is the same line whatever order the extras were picked in", () => {
  assert.equal(lineKey(1, [nduja, burrata]), lineKey(1, [burrata, nduja]));
  assert.notEqual(lineKey(1, [burrata]), lineKey(1, []));
});

test("adding merges identical pizzas and keeps different ones apart", () => {
  let cart = addToCart([], margherita, [burrata, nduja]);
  cart = addToCart(cart, margherita, [nduja, burrata]);
  cart = addToCart(cart, margherita);
  assert.equal(cart.length, 2);
  assert.equal(cart[0].qty, 2);
  assert.equal(unitPrice(cart[0]), 850 + 350 + 150);
  assert.equal(cartTotal(cart), (850 + 350 + 150) * 2 + 850);
  assert.equal(cartCount(cart), 3);
});

test("quantities stay between 1 and the maximum, a line at zero disappears", () => {
  let cart = addToCart([], tiramisu);
  for (let i = 0; i < 30; i++) cart = addToCart(cart, tiramisu);
  assert.equal(cart[0].qty, MAX_QTY);
  cart = bumpLine(cart, cart[0].key, -MAX_QTY);
  assert.deepEqual(cart, []);
});

test("sold-out dishes and extras are pruned from the cart", () => {
  const cart = addToCart(addToCart([], margherita, [burrata]), tiramisu);
  const [kept, removed] = pruneSoldOut(cart, [margherita, tiramisu], [{ ...burrata, available: false }]);
  assert.equal(removed, true);
  assert.deepEqual(kept.map((l) => l.item.name), ["Tiramisù"]);
  assert.equal(pruneSoldOut(kept, [margherita, tiramisu], [])[1], false);
});

test("the request sends ids, never prices", () => {
  const items = toOrderItems(addToCart([], margherita, [burrata]));
  assert.deepEqual(items, [{ item_id: 1, qty: 1, extras: [2] }]);
});
