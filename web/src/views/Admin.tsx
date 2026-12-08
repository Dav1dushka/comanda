import { FormEvent, useEffect, useState } from "react";
import { clock, money, STATUS_LABEL, useLive, useSession } from "../lib";
import { Api, destination, Extra, Menu, MenuItem, Order, Session, Station, Stats } from "../types";
import { qrSvg } from "../qr";
import { Login } from "./Login";

/** Owner's view: today's numbers and the menu editor. */
export function Admin({ api }: { api: Api }) {
  const { session, signIn, signOut } = useSession(["admin"]);
  if (!session) return <Login api={api} roles={["admin"]} title="Admin" onSession={signIn} />;
  return <Dashboard api={api} session={session} onSignOut={signOut} />;
}

function Dashboard({ api, session, onSignOut }: { api: Api; session: Session; onSignOut: () => void }) {
  const [tab, setTab] = useState<"today" | "menu" | "tables">("today");
  const [stats, setStats] = useState<Stats | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [menu, setMenu] = useState<Menu>({ items: [], extras: [] });
  const [error, setError] = useState("");

  const fail = (e: any) => {
    if (e?.status === 401) onSignOut();
    setError(e?.message ?? "something went wrong");
  };
  const reload = () => {
    api.stats(session).then(setStats).catch(fail);
    api.board(session, "today").then(setOrders).catch(fail);
    api.menu().then(setMenu).catch(fail);
  };
  useEffect(reload, [api, session]);
  const online = useLive(api, reload);

  return (
    <div className="admin">
      <header className="bar">
        <h1>Admin</h1>
        <span className={`live ${online ? "on" : ""}`}>{online ? "live" : "reconnecting…"}</span>
        <nav className="tabs small">
          <button className={tab === "today" ? "on" : ""} onClick={() => setTab("today")}>Today</button>
          <button className={tab === "menu" ? "on" : ""} onClick={() => setTab("menu")}>Menu</button>
          <button className={tab === "tables" ? "on" : ""} onClick={() => setTab("tables")}>Tables &amp; QR</button>
        </nav>
        <span className="spacer" />
        <button className="ghost" onClick={onSignOut}>Sign out</button>
      </header>
      {error && <p className="error" role="alert" onClick={() => setError("")}>{error}</p>}
      {tab === "today" && <Today stats={stats} orders={orders} />}
      {tab === "menu" && <MenuEditor api={api} session={session} menu={menu} setMenu={setMenu} onError={fail} />}
      {tab === "tables" && <Tables />}
    </div>
  );
}

function Today({ stats, orders }: { stats: Stats | null; orders: Order[] }) {
  if (!stats) return <p className="muted">Loading…</p>;
  const maxHour = Math.max(1, ...stats.by_hour.map((h) => h.n));
  const maxQty = Math.max(1, ...stats.top_items.map((t) => t.qty));
  const prep = stats.avg_prep_seconds == null ? "—" : stats.avg_prep_seconds < 60 ? "< 1 min" : `${Math.round(stats.avg_prep_seconds / 60)} min`;
  return (
    <>
      <div className="kpis">
        <Kpi label="Revenue" value={money(stats.revenue_cents)} />
        <Kpi label="Orders" value={String(stats.orders)} sub={`${stats.takeaway} takeaway · ${stats.active} open${stats.cancelled ? ` · ${stats.cancelled} cancelled` : ""}`} />
        <Kpi label="Pizzas out of the oven" value={String(stats.pizzas)} />
        <Kpi label="Avg. time to ready" value={prep} />
      </div>
      <div className="grid2">
        <section className="card">
          <h3>Best sellers</h3>
          {stats.top_items.length === 0 && <p className="muted">No orders yet today.</p>}
          {stats.top_items.map((t) => (
            <div key={t.name} className="hbar"><span>{t.name}</span><i style={{ width: `${(t.qty / maxQty) * 100}%` }} /><b>{t.qty}</b></div>
          ))}
        </section>
        <section className="card">
          <h3>Orders by hour</h3>
          <div className="vbars">
            {stats.by_hour.map((h) => (
              <div key={h.hour} title={`${h.n} orders`}><i style={{ height: `${(h.n / maxHour) * 100}%` }} /><span>{h.hour}h</span></div>
            ))}
          </div>
        </section>
      </div>
      <section className="card">
        <h3>Today's orders</h3>
        <table className="orders">
          <thead><tr><th>Time</th><th>For</th><th>Items</th><th>Status</th><th className="num">Total</th></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className={o.status}>
                <td>{clock(o.created_at)}</td>
                <td>{destination(o)}</td>
                <td>{o.items.map((i) => `${i.qty}× ${i.name}${i.extras.length ? ` (+${i.extras.join(", ")})` : ""}`).join(", ")}</td>
                <td><span className={`pill ${o.status}`}>{STATUS_LABEL[o.status]}</span></td>
                <td className="num">{money(o.total_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="kpi card"><span className="muted">{label}</span><strong>{value}</strong>{sub && <small className="muted">{sub}</small>}</div>;
}

function MenuEditor({ api, session, menu, setMenu, onError }: {
  api: Api; session: Session; menu: Menu; setMenu: (m: Menu) => void; onError: (e: unknown) => void;
}) {
  const [draft, setDraft] = useState({ name: "", category: "Pizze rosse", description: "", price: "", station: "forno" as Station });
  const categories = [...new Set(menu.items.map((m) => m.category))];

  // optimistic: show the change at once, roll back if the server refuses
  const update = (m: MenuItem, patch: Partial<MenuItem>) => {
    setMenu({ ...menu, items: menu.items.map((x) => (x.id === m.id ? { ...x, ...patch } : x)) });
    api.updateItem(session, m.id, patch).catch((e) => { setMenu(menu); onError(e); });
  };
  const updateExtra = (x: Extra, available: boolean) => {
    setMenu({ ...menu, extras: menu.extras.map((e) => (e.id === x.id ? { ...e, available } : e)) });
    api.updateExtra(session, x.id, { available }).catch((e) => { setMenu(menu); onError(e); });
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    const price_cents = Math.round(parseFloat(draft.price.replace(",", ".")) * 100);
    if (!draft.name.trim() || !(price_cents > 0)) return onError(new Error("name and a price above zero are required"));
    try {
      await api.createItem(session, {
        name: draft.name.trim(), category: draft.category.trim() || "Other", description: draft.description.trim(),
        price_cents, available: true, station: draft.station, tags: [],
      });
      setDraft({ ...draft, name: "", description: "", price: "" });
    } catch (err) {
      onError(err);
    }
  }

  return (
    <section className="card">
      <h3>Menu <span className="muted">· changes reach every table instantly</span></h3>
      <table className="menu-table">
        <thead><tr><th>Dish</th><th>Section</th><th>Made at</th><th className="num">Price, €</th><th>On the menu</th><th /></tr></thead>
        <tbody>
          {menu.items.map((m) => (
            <tr key={m.id} className={m.available ? "" : "off"}>
              <td><strong>{m.name}</strong><br /><span className="muted">{m.description}</span></td>
              <td>{m.category}</td>
              <td>{m.station}</td>
              <td className="num">
                <input key={m.price_cents} className="price-input" defaultValue={(m.price_cents / 100).toFixed(2)} aria-label={`Price of ${m.name}`}
                  onBlur={(e) => {
                    const cents = Math.round(parseFloat(e.target.value.replace(",", ".")) * 100);
                    if (cents > 0 && cents !== m.price_cents) update(m, { price_cents: cents });
                    else e.target.value = (m.price_cents / 100).toFixed(2);
                  }} />
              </td>
              <td>
                <label className="switch">
                  <input type="checkbox" checked={m.available} onChange={(e) => update(m, { available: e.target.checked })} />
                  <span>{m.available ? "available" : "sold out"}</span>
                </label>
              </td>
              <td><button className="ghost" onClick={() => confirmDelete(m) && api.deleteItem(session, m.id).catch(onError)}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="add-item" onSubmit={add}>
        <input placeholder="New dish" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={60} />
        <input placeholder="Section" list="sections" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} maxLength={30} />
        <datalist id="sections">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <input placeholder="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={200} />
        <input placeholder="Price" inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
        <select value={draft.station} onChange={(e) => setDraft({ ...draft, station: e.target.value as Station })} aria-label="Made at">
          <option value="forno">forno</option><option value="cucina">cucina</option><option value="bar">bar</option>
        </select>
        <button className="primary">Add dish</button>
      </form>

      <h3 className="extras-title">Pizza extras <span className="muted">· out of burrata? switch it off</span></h3>
      <div className="chips">
        {menu.extras.map((x) => (
          <label key={x.id} className={`chip ${x.available ? "on" : ""}`}>
            <input type="checkbox" checked={x.available} onChange={(e) => updateExtra(x, e.target.checked)} />
            {x.name} <span>{x.price_cents ? `+${money(x.price_cents)}` : "free"}</span>
          </label>
        ))}
      </div>
    </section>
  );
}

// a two-click delete instead of window.confirm, which blocks the page
const armed = new Set<number>();
function confirmDelete(m: MenuItem) {
  if (armed.has(m.id)) return true;
  armed.add(m.id);
  setTimeout(() => armed.delete(m.id), 3000);
  alertOnce(`Click "Remove" again within 3 seconds to delete ${m.name}.`);
  return false;
}
let toastTimer: number | undefined;
function alertOnce(text: string) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    document.body.append(el);
  }
  el.textContent = text;
  el.className = "show";
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.className = "", 3000);
}

/** QR codes to print and stick on the tables, plus one for the takeaway counter. Generated in the browser, no service. */
function Tables() {
  const [count, setCount] = useState(() => {
    try { return Number(localStorage.getItem("dv-tables")) || 12; } catch { return 12; }
  });
  const base = `${location.origin}${location.pathname}`;
  const cards = [
    ...Array.from({ length: count }, (_, i) => ({ title: `Table ${i + 1}`, hint: "Scan to order", url: `${base}#table-${i + 1}` })),
    { title: "Takeaway", hint: "Scan, order, we call your number", url: `${base}#asporto` },
  ];
  const change = (n: number) => {
    const v = Math.min(60, Math.max(1, n || 1));
    setCount(v);
    try { localStorage.setItem("dv-tables", String(v)); } catch { /* ignore */ }
  };
  return (
    <section className="card tables">
      <div className="tables-bar no-print">
        <h3>Tables &amp; QR codes <span className="muted">· print, cut, stick on the table</span></h3>
        <label>Tables <input type="number" min={1} max={60} value={count} onChange={(e) => change(Number(e.target.value))} /></label>
        <button className="primary" onClick={() => { try { window.print(); } catch { /* blocked in some embedded viewers */ } }}>Print</button>
      </div>
      <div className="qr-grid">
        {cards.map((c) => (
          <figure key={c.url} className="qr-card">
            <figcaption><strong>{c.title}</strong><span>DV Pizzeria Napoletana</span></figcaption>
            {/* the svg is built locally from our own url, nothing user-supplied goes into it */}
            <div className="qr" dangerouslySetInnerHTML={{ __html: qrSvg(c.url, 168) }} />
            <small>{c.hint}</small>
            <a className="no-print" href={c.url} target="_blank" rel="noreferrer">open</a>
          </figure>
        ))}
      </div>
    </section>
  );
}
