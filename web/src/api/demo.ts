import { Api, ApiError, Extra, LiveEvent, MenuItem, Order, OrderKind, OrderStatus, Role, Session, Station, Stats, Tag } from "../types";

/**
 * The whole backend, re-implemented in the browser for the GitHub Pages demo.
 * Same rules as the Python API (prices and extras from the menu, sold-out
 * checks, status transitions, roles, takeaway numbers), stored in localStorage
 * and broadcast between tabs, so a guest tab and a kitchen tab update each other live.
 */

const KEY = "dv-demo-v2";
const PASSWORD = "comanda";
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ["cooking", "cancelled"], cooking: ["ready", "new", "cancelled"], ready: ["served", "cooking"], served: [], cancelled: [],
};

interface State { items: MenuItem[]; extras: Extra[]; orders: Order[]; nextItemId: number }

// same seed as backend/app/db.py
const SEED_MENU: [string, string, string, number, Station, string][] = [
  ["Pizze rosse", "Margherita", "San Marzano tomato, fior di latte, basil, olive oil", 850, "forno", "veg"],
  ["Pizze rosse", "Marinara", "San Marzano tomato, garlic, oregano, olive oil", 700, "forno", "veg"],
  ["Pizze rosse", "Diavola", "Tomato, fior di latte, spicy Neapolitan salami", 1050, "forno", "spicy"],
  ["Pizze rosse", "Capricciosa", "Tomato, fior di latte, ham, mushrooms, artichokes, olives", 1200, "forno", ""],
  ["Pizze rosse", "Bufalina", "Tomato, buffalo mozzarella DOP, basil", 1150, "forno", "veg"],
  ["Pizze bianche", "Quattro formaggi", "Fior di latte, gorgonzola, parmigiano, provola", 1150, "forno", "veg"],
  ["Pizze bianche", "Salsiccia e friarielli", "Smoked provola, sausage, Neapolitan broccoli rabe", 1250, "forno", ""],
  ["Pizze bianche", "Mortadella e pistacchio", "Fior di latte, mortadella, burrata, pistachio crumble", 1350, "forno", ""],
  ["Fritti", "Frittatina di pasta", "Fried bucatini with béchamel, peas and ham", 450, "cucina", ""],
  ["Fritti", "Montanara", "Fried pizza dough, tomato, parmigiano, basil", 500, "cucina", "veg"],
  ["Fritti", "Crocchè", "Neapolitan potato croquettes, two pieces", 400, "cucina", "veg"],
  ["Dolci", "Tiramisù", "House-made, mascarpone and coffee", 600, "cucina", "veg"],
  ["Dolci", "Babà al rum", "Neapolitan classic", 550, "cucina", "veg"],
  ["Bevande", "Acqua naturale", "0.75 l", 250, "bar", ""],
  ["Bevande", "Birra Peroni", "0.33 l", 400, "bar", ""],
  ["Bevande", "Coca-Cola", "0.33 l", 350, "bar", ""],
];
const SEED_EXTRAS: [string, number][] = [
  ["Buffalo mozzarella", 250], ["Burrata", 350], ["'Nduja", 150], ["Mushrooms", 100], ["Olives", 100], ["Extra basil", 0], ["Gluten-free dough", 250],
];

const now = () => Date.now() / 1000;
const pause = () => new Promise((r) => setTimeout(r, 120)); // feels like a network round trip
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
}

type Where = { kind: OrderKind; table_no?: number; customer_name?: string };

/** wanted: "itemId:extraId,extraId" -> qty. Same checks as create_order in backend/app/main.py. */
function buildLines(s: State, wanted: Map<string, number>) {
  return [...wanted].map(([key, qty]) => {
    const [itemId, extrasPart] = key.split(":");
    const item = s.items.find((m) => m.id === Number(itemId));
    if (!item) throw new ApiError(422, `unknown menu item ${itemId}`);
    if (!item.available) throw new ApiError(409, `sold out: ${item.name}`);
    const extraIds = extrasPart ? extrasPart.split(",").map(Number) : [];
    if (extraIds.length && item.station !== "forno") throw new ApiError(422, `extras can only be added to pizzas, not ${item.name}`);
    const extras = extraIds.map((id) => {
      const e = s.extras.find((x) => x.id === id);
      if (!e) throw new ApiError(422, `unknown extra ${id}`);
      if (!e.available) throw new ApiError(409, `sold out: ${e.name}`);
      return e;
    });
    return {
      item_id: item.id, name: item.name, station: item.station, extras: extras.map((e) => e.name),
      price_cents: item.price_cents + extras.reduce((sum, e) => sum + e.price_cents, 0), qty,
    };
  });
}

function insertOrder(s: State, where: Where, lines: Order["items"], note: string, created: number): Order {
  const takeaway = where.kind === "takeaway";
  const pickup = takeaway
    ? Math.max(0, ...s.orders.filter((o) => o.kind === "takeaway" && o.created_at >= startOfToday()).map((o) => o.pickup_no ?? 0)) + 1
    : null;
  const order: Order = {
    id: uid(), kind: where.kind, table_no: takeaway ? null : where.table_no ?? null,
    customer_name: takeaway ? where.customer_name ?? null : null, pickup_no: pickup,
    status: "new", note, created_at: created, updated_at: created, ready_at: null,
    items: lines, total_cents: lines.reduce((sum, l) => sum + l.price_cents * l.qty, 0),
  };
  s.orders.push(order);
  return order;
}

function seed(): State {
  const s: State = {
    items: SEED_MENU.map(([category, name, description, price_cents, station, tags], i) => ({
      id: i + 1, category, name, description, price_cents, available: true, station, tags: tags ? (tags.split(",") as Tag[]) : [],
    })),
    extras: SEED_EXTRAS.map(([name, price_cents], i) => ({ id: i + 1, name, price_cents, available: true })),
    orders: [],
    nextItemId: SEED_MENU.length + 1,
  };
  // an evening service already under way, so the kitchen and the stats have something to show
  // [where, [itemId, qty, extraIds][], status, minutes ago, minutes to ready, note]
  const past: [Where, [number, number, number[]][], OrderStatus, number, number?, string?][] = [
    [{ kind: "table", table_no: 2 }, [[1, 2, []], [15, 2, []]], "served", 150, 12],
    [{ kind: "takeaway", customer_name: "Giulia" }, [[3, 1, [3]], [9, 1, []]], "served", 128, 14],
    [{ kind: "table", table_no: 6 }, [[5, 1, [2]], [7, 1, []], [11, 2, []], [14, 1, []]], "served", 110, 17],
    [{ kind: "table", table_no: 1 }, [[1, 1, [7]], [4, 1, []], [12, 2, []]], "served", 85, 11],
    [{ kind: "takeaway", customer_name: "Marco" }, [[6, 2, []], [3, 1, []]], "served", 64, 15],
    [{ kind: "table", table_no: 4 }, [[2, 1, []], [13, 1, []]], "cancelled", 50],
    [{ kind: "table", table_no: 3 }, [[1, 3, []], [15, 3, []]], "cooking", 9, undefined, "one without basil"],
    [{ kind: "takeaway", customer_name: "Sofia" }, [[8, 1, [2]], [11, 2, []]], "new", 3],
    [{ kind: "table", table_no: 8 }, [[4, 1, [4, 5]], [9, 1, []], [14, 2, []]], "new", 1],
  ];
  for (const [where, lines, status, ageMin, prepMin, note] of past) {
    const wanted = new Map(lines.map(([id, qty, extras]) => [`${id}:${extras.join(",")}`, qty] as [string, number]));
    const o = insertOrder(s, where, buildLines(s, wanted), note ?? "", now() - ageMin * 60);
    o.status = status;
    if (prepMin) o.ready_at = o.created_at + prepMin * 60;
  }
  return s;
}

// Where storage is blocked (private mode, some embedded viewers) the demo keeps its state in memory.
let memory: State | null = null;

function load(): State {
  let blocked = false;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { blocked = true; /* or corrupted: fall back to memory */ }
  if (blocked && memory) return structuredClone(memory);
  const s = seed();
  save(s);
  return s;
}

function save(s: State) {
  memory = structuredClone(s);
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked: memory still has it */ }
}

export function demoApi(): Api {
  let channel: BroadcastChannel | null = null;
  try { channel = "BroadcastChannel" in window ? new BroadcastChannel("dv-demo") : null; } catch { /* sandboxed: this tab only */ }
  const listeners = new Set<(e: LiveEvent) => void>();
  channel?.addEventListener("message", (m) => listeners.forEach((l) => l(m.data)));

  function publish(e: LiveEvent) {
    listeners.forEach((l) => l(e)); // this tab
    channel?.postMessage(e);         // every other tab
  }

  function require(session: Session | undefined, ...roles: Role[]) {
    if (!session) throw new ApiError(401, "login required");
    if (!roles.includes(session.role)) throw new ApiError(403, "not allowed for your role");
  }

  return {
    mode: "demo",
    async menu() { await pause(); const s = load(); return { items: s.items, extras: s.extras }; },

    async placeOrder(input) {
      await pause();
      const s = load();
      if (!input.items.length) throw new ApiError(422, "items: add at least one dish");
      if (input.kind === "takeaway" && !input.customer_name?.trim()) throw new ApiError(422, "customer_name is required for takeaway");
      if (input.kind === "table" && !input.table_no) throw new ApiError(422, "table_no is required for a table order");
      const wanted = new Map<string, number>();
      for (const l of input.items) {
        const key = `${l.item_id}:${[...new Set(l.extras)].sort((a, b) => a - b).join(",")}`;
        wanted.set(key, (wanted.get(key) ?? 0) + l.qty);
      }
      const order = insertOrder(s, { kind: input.kind, table_no: input.table_no, customer_name: input.customer_name?.trim() },
        buildLines(s, wanted), input.note.trim(), now());
      save(s);
      publish({ type: "order.created", id: order.id });
      return order;
    },

    async order(id) {
      await pause();
      const o = load().orders.find((x) => x.id === id);
      if (!o) throw new ApiError(404, "order not found");
      return o;
    },

    async login(username, password) {
      await pause();
      if ((username !== "admin" && username !== "kitchen") || password !== PASSWORD) throw new ApiError(401, "wrong username or password");
      return { token: "demo", username, role: username as Role };
    },

    async board(session, scope) {
      require(session, "kitchen", "admin");
      await pause();
      const { orders } = load();
      return scope === "active"
        ? orders.filter((o) => ["new", "cooking", "ready"].includes(o.status)).sort((a, b) => a.created_at - b.created_at)
        : orders.filter((o) => o.created_at >= startOfToday()).sort((a, b) => b.created_at - a.created_at);
    },

    async setStatus(session, id, status) {
      require(session, "kitchen", "admin");
      await pause();
      const s = load();
      const o = s.orders.find((x) => x.id === id);
      if (!o) throw new ApiError(404, "order not found");
      if (!TRANSITIONS[o.status].includes(status)) throw new ApiError(409, `cannot go from ${o.status} to ${status}`);
      o.status = status;
      o.updated_at = now();
      if (status === "ready") o.ready_at = o.updated_at;
      if (status === "cooking" || status === "new") o.ready_at = null;
      save(s);
      publish({ type: "order.updated", id, status });
      return o;
    },

    async createItem(session, item) {
      require(session, "admin");
      await pause();
      const s = load();
      const created = { ...item, id: s.nextItemId++ };
      s.items.push(created);
      save(s);
      publish({ type: "menu.updated" });
      return created;
    },

    async updateItem(session, id, patch) {
      require(session, "admin");
      await pause();
      const s = load();
      const item = s.items.find((m) => m.id === id);
      if (!item) throw new ApiError(404, "menu item not found");
      Object.assign(item, patch);
      save(s);
      publish({ type: "menu.updated" });
      return item;
    },

    async deleteItem(session, id) {
      require(session, "admin");
      await pause();
      const s = load();
      s.items = s.items.filter((m) => m.id !== id);
      save(s);
      publish({ type: "menu.updated" });
    },

    async updateExtra(session, id, patch) {
      require(session, "admin");
      await pause();
      const s = load();
      const extra = s.extras.find((e) => e.id === id);
      if (!extra) throw new ApiError(404, "extra not found");
      Object.assign(extra, patch);
      save(s);
      publish({ type: "menu.updated" });
      return extra;
    },

    async stats(session): Promise<Stats> {
      require(session, "admin");
      await pause();
      const today = load().orders.filter((o) => o.created_at >= startOfToday());
      const live = today.filter((o) => o.status !== "cancelled");
      const prep = today.filter((o) => o.ready_at).map((o) => o.ready_at! - o.created_at);
      const qty = new Map<string, number>();
      live.forEach((o) => o.items.forEach((i) => qty.set(i.name, (qty.get(i.name) ?? 0) + i.qty)));
      const hours = new Map<number, number>();
      today.forEach((o) => { const h = new Date(o.created_at * 1000).getHours(); hours.set(h, (hours.get(h) ?? 0) + 1); });
      return {
        orders: today.length,
        revenue_cents: live.reduce((s, o) => s + o.total_cents, 0),
        active: today.filter((o) => ["new", "cooking", "ready"].includes(o.status)).length,
        cancelled: today.length - live.length,
        takeaway: live.filter((o) => o.kind === "takeaway").length,
        pizzas: live.reduce((s, o) => s + o.items.filter((i) => i.station === "forno").reduce((a, i) => a + i.qty, 0), 0),
        avg_prep_seconds: prep.length ? Math.round(prep.reduce((a, b) => a + b, 0) / prep.length) : null,
        top_items: [...qty].map(([name, q]) => ({ name, qty: q })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name)).slice(0, 5),
        by_hour: [...hours].map(([hour, n]) => ({ hour, n })).sort((a, b) => a.hour - b.hour),
        live_screens: listeners.size,
      };
    },

    subscribe(onEvent, onConnection) {
      listeners.add(onEvent);
      onConnection?.(true);
      return () => listeners.delete(onEvent);
    },
  };
}

/** Wipe the demo data and start a fresh service. */
export function resetDemo() {
  memory = null;
  try { localStorage.removeItem(KEY); } catch { /* nothing stored */ }
}
