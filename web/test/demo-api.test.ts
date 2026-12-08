import { resetStorage } from "./setup";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { demoApi } from "../src/api/demo";
import { ApiError, LiveEvent, Session } from "../src/types";

// The demo must follow the same rules as the Python API: these mirror backend/tests/test_api.py.
const kitchen: Session = { token: "demo", username: "kitchen", role: "kitchen" };
const admin: Session = { token: "demo", username: "admin", role: "admin" };

beforeEach(() => resetStorage());

async function setup() {
  const api = demoApi();
  const menu = await api.menu();
  const item = (name: string) => menu.items.find((m) => m.name === name)!.id;
  const extra = (name: string) => menu.extras.find((e) => e.name === name)!.id;
  return { api, menu, item, extra };
}

async function rejects(p: Promise<unknown>, status: number) {
  await assert.rejects(p, (e: unknown) => e instanceof ApiError && e.status === status);
}

test("prices with extras come from the menu, identical pizzas merge", async () => {
  const { api, item, extra } = await setup();
  const order = await api.placeOrder({
    kind: "table", table_no: 5, note: " well done ",
    items: [
      { item_id: item("Margherita"), qty: 1, extras: [extra("Burrata"), extra("'Nduja")] },
      { item_id: item("Margherita"), qty: 1, extras: [extra("'Nduja"), extra("Burrata")] },
      { item_id: item("Diavola"), qty: 1, extras: [] },
    ],
  });
  assert.equal(order.items.length, 2);
  assert.equal(order.items[0].qty, 2);
  assert.equal(order.total_cents, (850 + 350 + 150) * 2 + 1050);
  assert.equal(order.note, "well done");
});

test("extras only on pizzas; sold-out things are refused", async () => {
  const { api, item, extra } = await setup();
  await rejects(api.placeOrder({ kind: "table", table_no: 1, note: "", items: [{ item_id: item("Tiramisù"), qty: 1, extras: [extra("Burrata")] }] }), 422);
  await api.updateExtra(admin, extra("Burrata"), { available: false });
  await rejects(api.placeOrder({ kind: "table", table_no: 1, note: "", items: [{ item_id: item("Margherita"), qty: 1, extras: [extra("Burrata")] }] }), 409);
  await api.updateItem(admin, item("Diavola"), { available: false });
  await rejects(api.placeOrder({ kind: "table", table_no: 1, note: "", items: [{ item_id: item("Diavola"), qty: 1, extras: [] }] }), 409);
});

test("takeaway needs a name and gets the next pickup number", async () => {
  const { api, item } = await setup();
  const line = [{ item_id: item("Marinara"), qty: 1, extras: [] }];
  await rejects(api.placeOrder({ kind: "takeaway", customer_name: "  ", note: "", items: line }), 422);
  const a = await api.placeOrder({ kind: "takeaway", customer_name: "Marco", note: "", items: line });
  const b = await api.placeOrder({ kind: "takeaway", customer_name: "Giulia", note: "", items: line });
  assert.equal(b.pickup_no, a.pickup_no! + 1);
  assert.equal(a.table_no, null);
});

test("status machine: forward, one step back, served is final", async () => {
  const { api, item } = await setup();
  const o = await api.placeOrder({ kind: "table", table_no: 2, note: "", items: [{ item_id: item("Margherita"), qty: 1, extras: [] }] });
  await rejects(api.setStatus(kitchen, o.id, "served"), 409);
  await api.setStatus(kitchen, o.id, "cooking");
  const ready = await api.setStatus(kitchen, o.id, "ready");
  assert.ok(ready.ready_at);
  const back = await api.setStatus(kitchen, o.id, "cooking");
  assert.equal(back.ready_at, null);
  await api.setStatus(kitchen, o.id, "ready");
  await api.setStatus(kitchen, o.id, "served");
  await rejects(api.setStatus(kitchen, o.id, "cancelled"), 409);
});

test("roles: the kitchen can't edit the menu or see the money", async () => {
  const { api, item } = await setup();
  await rejects(api.updateItem(kitchen, item("Margherita"), { price_cents: 1 }), 403);
  await rejects(api.stats(kitchen), 403);
  await rejects(api.login("admin", "wrong"), 401);
  assert.equal((await api.login("kitchen", "comanda")).role, "kitchen");
});

test("every change is published to live screens", async () => {
  const { api, item } = await setup();
  const seen: LiveEvent["type"][] = [];
  const stop = api.subscribe((e) => seen.push(e.type));
  const o = await api.placeOrder({ kind: "table", table_no: 3, note: "", items: [{ item_id: item("Margherita"), qty: 1, extras: [] }] });
  await api.setStatus(kitchen, o.id, "cooking");
  await api.updateItem(admin, item("Diavola"), { available: false });
  stop();
  assert.deepEqual(seen, ["order.created", "order.updated", "menu.updated"]);
});

test("stats count pizzas and takeaway, not cancelled orders", async () => {
  const { api, item } = await setup();
  const before = await api.stats(admin);
  await api.placeOrder({ kind: "table", table_no: 4, note: "", items: [{ item_id: item("Margherita"), qty: 2, extras: [] }, { item_id: item("Coca-Cola"), qty: 1, extras: [] }] });
  await api.placeOrder({ kind: "takeaway", customer_name: "Luca", note: "", items: [{ item_id: item("Diavola"), qty: 1, extras: [] }] });
  const c = await api.placeOrder({ kind: "table", table_no: 7, note: "", items: [{ item_id: item("Marinara"), qty: 1, extras: [] }] });
  await api.setStatus(kitchen, c.id, "cancelled");
  const after = await api.stats(admin);
  assert.equal(after.pizzas - before.pizzas, 3);
  assert.equal(after.takeaway - before.takeaway, 1);
  assert.equal(after.cancelled - before.cancelled, 1);
  assert.equal(after.revenue_cents - before.revenue_cents, 850 * 2 + 350 + 1050);
});

test("with storage blocked the demo still keeps its orders in memory", async () => {
  const real = globalThis.localStorage;
  const blocked = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); }, removeItem() {} };
  (globalThis as any).localStorage = blocked;
  try {
    const api = demoApi();
    const menu = await api.menu();
    const o = await api.placeOrder({ kind: "table", table_no: 1, note: "", items: [{ item_id: menu.items[0].id, qty: 1, extras: [] }] });
    const board = await api.board(kitchen, "active");
    assert.ok(board.some((x) => x.id === o.id));
  } finally {
    (globalThis as any).localStorage = real;
  }
});
