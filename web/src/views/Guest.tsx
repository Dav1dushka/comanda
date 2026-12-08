import { useEffect, useMemo, useState } from "react";
import { Logo } from "../Logo";
import { Dict, Lang, LANGS, menuText, useLang } from "../i18n";
import { money, useLive } from "../lib";
import { addToCart, bumpLine, cartCount, cartTotal, CartLine, pruneSoldOut, toOrderItems, unitPrice } from "../cart";
import { Api, Extra, Menu, MenuItem, Order, OrderKind, OrderStatus } from "../types";

const STEPS: OrderStatus[] = ["new", "cooking", "ready", "served"];

/**
 * The guest's phone. kind = "table": scanned the QR code on table N.
 * kind = "takeaway": ordering for pickup at the counter, leaves a name, gets a number.
 */
export function Guest({ api, kind, table }: { api: Api; kind: OrderKind; table?: number }) {
  const [menu, setMenu] = useState<Menu>({ items: [], extras: [] });
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [open, setOpen] = useState<number | null>(null); // pizza being customised
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const storageKey = kind === "takeaway" ? "dv-takeaway" : `dv-table-${table}`;
  const { lang, t, choose } = useLang();

  const loadMenu = () =>
    api.menu().then(setMenu).catch((e) => setError(e.message)).finally(() => setLoading(false));

  useEffect(() => {
    loadMenu();
    // orders this browser placed here, so tracking survives a reload
    let ids: string[] = [];
    try { ids = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]"); } catch { /* ignore */ }
    Promise.all(ids.map((id) => api.order(id).catch(() => null))).then((list) => setOrders(list.filter(Boolean) as Order[]));
  }, [api, storageKey]);

  useLive(api, (e) => {
    if (e.type === "menu.updated") loadMenu();
    if (e.type === "order.updated" && orders.some((o) => o.id === e.id)) {
      api.order(e.id).then((fresh) => setOrders((list) => list.map((o) => (o.id === fresh.id ? fresh : o))));
    }
  });

  // something sold out while it sat in the cart: drop it and say so
  useEffect(() => {
    if (!menu.items.length) return;
    const [kept, removed] = pruneSoldOut(cart, menu.items, menu.extras);
    if (removed) {
      setCart(kept);
      setError(t.soldOutRemoved);
    }
  }, [menu]);

  const categories = useMemo(() => [...new Set(menu.items.map((m) => m.category))], [menu]);
  const shown = category || categories[0];
  const total = cartTotal(cart);
  const count = cartCount(cart);

  function add(item: MenuItem, extras: Extra[] = []) {
    setCart((c) => addToCart(c, item, extras));
    setOpen(null);
  }
  const bump = (key: string, delta: number) => setCart((c) => bumpLine(c, key, delta));

  async function send() {
    if (kind === "takeaway" && !name.trim()) return setError(t.needName);
    setSending(true);
    setError("");
    try {
      const order = await api.placeOrder({
        kind, table_no: kind === "table" ? table : undefined, customer_name: kind === "takeaway" ? name.trim() : undefined, note,
        items: toOrderItems(cart),
      });
      const next = [order, ...orders];
      setOrders(next);
      try { sessionStorage.setItem(storageKey, JSON.stringify(next.map((o) => o.id))); } catch { /* ignore */ }
      setCart([]);
      setNote("");
      scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      // server messages are in English; the guest gets a translated line, the detail stays for support
      setError(e instanceof Error && e.message.startsWith("sold out") ? `${t.soldOut}: ${e.message.slice(10)}` : t.sendFailed);
      loadMenu();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="guest">
      <header className="guest-head">
        <Logo size={56} />
        <h1>DV Pizzeria Napoletana</h1>
        <span className="table-chip">{kind === "takeaway" ? t.takeawayChip : t.table(table ?? 1)}</span>
        <LangSwitch lang={lang} choose={choose} />
      </header>

      {orders.map((o) => <Tracker key={o.id} order={o} t={t} />)}

      <nav className="tabs" aria-label="Menu sections">
        {categories.map((c) => (
          <button key={c} className={c === shown ? "on" : ""} onClick={() => setCategory(c)}>{c}</button>
        ))}
      </nav>

      {loading && <ul className="menu-list skeleton" aria-label={t.loadingMenu}>{[1, 2, 3, 4].map((i) => <li key={i}><div /><div /></li>)}</ul>}

      <ul className="menu-list">
        {menu.items.filter((m) => m.category === shown).map((m) => {
          const inCart = cart.filter((l) => l.item.id === m.id).reduce((s, l) => s + l.qty, 0);
          const pizza = m.station === "forno";
          return (
            <li key={m.id} className={m.available ? "" : "sold-out"}>
              <div className="dish">
                <strong>
                  {m.name}
                  {m.tags.includes("veg") && <span className="tag veg" title="vegetarian">{t.veg}</span>}
                  {m.tags.includes("spicy") && <span className="tag spicy" title="spicy">🌶</span>}
                </strong>
                <span className="muted">{menuText(lang, m.name, m.description)}</span>
              </div>
              <div className="buy">
                <span className="price">{m.available ? money(m.price_cents) : t.soldOut}</span>
                {m.available && (
                  <button className={`add ${inCart ? "has" : ""}`} aria-label={t.add(m.name)} data-dish={m.name} aria-expanded={pizza ? open === m.id : undefined}
                    onClick={() => (pizza ? setOpen(open === m.id ? null : m.id) : add(m))}>
                    {inCart ? inCart : "+"}
                  </button>
                )}
              </div>
              {open === m.id && <Customise item={m} extras={menu.extras} t={t} lang={lang} onAdd={(x) => add(m, x)} onClose={() => setOpen(null)} />}
            </li>
          );
        })}
      </ul>

      {error && <p className="error" role="alert">{error}</p>}

      {count > 0 && (
        <div className="cart-bar">
          <ul className="cart-lines">
            {cart.map((l) => (
              <li key={l.key}>
                <span><b>{l.item.name}</b>{l.extras.length > 0 && <small> + {l.extras.map((e) => menuText(lang, e.name, e.name)).join(", ")}</small>}</span>
                <span className="qty">
                  <button onClick={() => bump(l.key, -1)} aria-label={`One less ${l.item.name}`}>−</button>
                  <output>{l.qty}</output>
                  <button onClick={() => bump(l.key, 1)} aria-label={`One more ${l.item.name}`}>+</button>
                </span>
                <span className="price">{money(unitPrice(l) * l.qty)}</span>
              </li>
            ))}
          </ul>
          {kind === "takeaway" && (
            <input placeholder={t.yourName} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Your name" />
          )}
          <input placeholder={t.note} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          <button className="primary send" onClick={send} disabled={sending}>
            {sending ? t.sending : t.send(count, money(total))}
          </button>
        </div>
      )}
    </div>
  );
}

function Customise({ item, extras, t, lang, onAdd, onClose }: {
  item: MenuItem; extras: Extra[]; t: Dict; lang: Lang; onAdd: (x: Extra[]) => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const chosen = extras.filter((e) => picked.includes(e.id));
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <div className="customise">
      <p className="muted small">{t.makeItYours}</p>
      <div className="chips">
        {extras.map((e) => (
          <button key={e.id} className={`chip ${picked.includes(e.id) ? "on" : ""}`} disabled={!e.available} aria-pressed={picked.includes(e.id)} onClick={() => toggle(e.id)}>
            {menuText(lang, e.name, e.name)} <span>{e.available ? (e.price_cents ? `+${money(e.price_cents)}` : t.free) : t.soldOut}</span>
          </button>
        ))}
      </div>
      <div className="customise-actions">
        <button className="ghost" onClick={onClose}>{t.close}</button>
        <button className="primary" onClick={() => onAdd(chosen)}>{t.addWithPrice(item.name, money(unitPrice({ item, extras: chosen })))}</button>
      </div>
    </div>
  );
}

function Tracker({ order, t }: { order: Order; t: Dict }) {
  const step = STEPS.indexOf(order.status);
  const takeaway = order.kind === "takeaway";
  const n = order.pickup_no ?? 0;
  const headline =
    order.status === "ready" ? (takeaway ? t.readyTakeaway(n) : t.readyTable)
    : takeaway && order.status !== "cancelled" && order.status !== "served" ? t.takeawayStatus(n, t.status[order.status])
    : t.status[order.status];
  return (
    <section className={`tracker card ${order.status}`} aria-live="polite">
      <div className="tracker-top">
        <strong>{headline}</strong>
        <span className="muted">{order.items.map((i) => `${i.qty}× ${i.name}${i.extras.length ? ` (+${i.extras.join(", ")})` : ""}`).join(", ")} · {money(order.total_cents)}</span>
      </div>
      {order.status !== "cancelled" && (
        <ol className="steps">
          {STEPS.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>{s === "served" && takeaway ? t.pickedUp : t.status[s]}</li>)}
        </ol>
      )}
    </section>
  );
}

function LangSwitch({ lang, choose }: { lang: Lang; choose: (l: Lang) => void }) {
  return (
    <div className="lang" role="group" aria-label="Language">
      {LANGS.map((l) => <button key={l.id} className={lang === l.id ? "on" : ""} aria-pressed={lang === l.id} onClick={() => choose(l.id)}>{l.label}</button>)}
    </div>
  );
}
