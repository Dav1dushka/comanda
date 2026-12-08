import { useEffect, useState } from "react";
import { clock, minutesSince, useLive, useNow, useSession } from "../lib";
import { Api, CAN_CANCEL, destination, NEXT_STATUS, Order, OrderStatus, PREV_STATUS, Session, Station } from "../types";
import { Login } from "./Login";

const COLUMNS: { status: OrderStatus; title: string; action: string }[] = [
  { status: "new", title: "New", action: "Start cooking" },
  { status: "cooking", title: "Cooking", action: "Mark ready" },
  { status: "ready", title: "Ready to serve", action: "Served" },
];
const LATE_AFTER_MIN = 15;
const STATIONS: { id: Station | "all"; label: string }[] = [
  { id: "all", label: "Everything" }, { id: "forno", label: "Forno · pizzas" }, { id: "cucina", label: "Cucina" }, { id: "bar", label: "Bar" },
];

/** The screen on the kitchen wall: tickets arrive live, cooks move them across. */
export function Kitchen({ api }: { api: Api }) {
  const { session, signIn, signOut } = useSession(["kitchen", "admin"]);
  if (!session) return <Login api={api} roles={["kitchen", "admin"]} title="Kitchen display" onSession={signIn} />;
  return <Board api={api} session={session} onSignOut={signOut} />;
}

export function Board({ api, session, onSignOut }: { api: Api; session: Session; onSignOut: () => void }) {
  const [orders, setOrders] = useState<Order[] | null>(null); // null = still loading
  const [sound, setSound] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  // each screen remembers its station: the one by the oven shows only pizzas
  const [station, setStation] = useState<Station | "all">(() => {
    try { return (localStorage.getItem("dv-station") as Station) || "all"; } catch { return "all"; }
  });
  const pickStation = (s: Station | "all") => { setStation(s); try { localStorage.setItem("dv-station", s); } catch { /* ignore */ } };
  const now = useNow();

  const reload = () =>
    api.board(session, "active").then(setOrders).catch((e) => {
      setOrders((o) => o ?? []);
      if (e.status === 401) onSignOut();
      setError(e.message);
    });

  useEffect(() => { reload(); }, [api, session]);

  const online = useLive(api, (e) => {
    if (e.type === "order.created") {
      if (sound) ding();
      setFresh((s) => new Set(s).add(e.id));
      setTimeout(() => setFresh((s) => { const n = new Set(s); n.delete(e.id); return n; }), 4000);
    }
    if (e.type !== "menu.updated") reload();
  });

  async function move(order: Order, status: OrderStatus) {
    setError("");
    // optimistic: move the ticket now, put it back if the server says no
    const before = orders;
    setOrders((list) => (list ?? []).map((o) => (o.id === order.id ? { ...o, status } : o)).filter((o) => ["new", "cooking", "ready"].includes(o.status)));
    try {
      await api.setStatus(session, order.id, status);
    } catch (e) {
      setOrders(before);
      setError(e instanceof Error ? e.message : "update failed");
    }
  }

  const forStation = (o: Order) => (station === "all" ? o.items : o.items.filter((i) => i.station === station));
  const all = orders ?? [];
  const visible = all.filter((o) => forStation(o).length > 0);
  const pizzasWaiting = all
    .filter((o) => o.status === "new" || o.status === "cooking")
    .reduce((s, o) => s + o.items.filter((i) => i.station === "forno").reduce((a, i) => a + i.qty, 0), 0);

  return (
    <div className="kitchen">
      <header className="bar">
        <h1>Kitchen</h1>
        <span className={`live ${online ? "on" : ""}`}>{online ? "live" : "reconnecting…"}</span>
        <span className="oven" title="pizzas in new and cooking tickets">🔥 {pizzasWaiting} {pizzasWaiting === 1 ? "pizza" : "pizzas"} for the oven</span>
        <nav className="tabs small" aria-label="Station">
          {STATIONS.map((s) => <button key={s.id} className={station === s.id ? "on" : ""} onClick={() => pickStation(s.id)}>{s.label}</button>)}
        </nav>
        <span className="spacer" />
        <button className={`ghost sound ${sound ? "on" : ""}`} aria-pressed={sound}
          onClick={() => { if (!sound) ding(); setSound(!sound); }} title="Play a sound when a new ticket arrives">
          {sound ? "🔔 sound on" : "🔕 sound off"}
        </button>
        <span className="muted">{session.username}</span>
        <button className="ghost" onClick={onSignOut}>Sign out</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {orders === null && <p className="muted">Loading tickets…</p>}
      <div className="columns">
        {COLUMNS.map((col) => {
          const tickets = visible.filter((o) => o.status === col.status);
          return (
            <section key={col.status} className={`column ${col.status}`}>
              <h2>{col.title} <span className="count">{tickets.length}</span></h2>
              {tickets.length === 0 && <p className="empty">nothing here</p>}
              {tickets.map((o) => {
                const age = minutesSince(o.created_at, now);
                const late = col.status !== "ready" && age >= LATE_AFTER_MIN;
                return (
                  <article key={o.id} className={`ticket ${o.kind} ${late ? "late" : ""} ${fresh.has(o.id) ? "fresh" : ""}`}>
                    <header>
                      <strong>{destination(o)}</strong>
                      <span title={`ordered at ${clock(o.created_at)}`}>{age} min</span>
                    </header>
                    <ul>
                      {forStation(o).map((i, n) => (
                        <li key={n} className={i.station}>
                          <b>{i.qty}×</b> {i.name}
                          {i.extras.map((x) => <span key={x} className="extra">+ {x}</span>)}
                        </li>
                      ))}
                      {station !== "all" && o.items.length > forStation(o).length && (
                        <li className="others">+ {o.items.length - forStation(o).length} more for other stations</li>
                      )}
                    </ul>
                    {o.note && <p className="note">“{o.note}”</p>}
                    <footer>
                      <button className="primary" onClick={() => move(o, NEXT_STATUS[o.status]!)}>{col.action}</button>
                      {PREV_STATUS[o.status] && (
                        <button className="ghost" title="Move back one step" aria-label={`Move ${destination(o)} back`} onClick={() => move(o, PREV_STATUS[o.status]!)}>↩</button>
                      )}
                      {CAN_CANCEL.includes(o.status) && <button className="ghost" onClick={() => move(o, "cancelled")}>Cancel</button>}
                    </footer>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** A short two-tone chime made with WebAudio: no audio file to load. Browsers allow it after the first click. */
let audio: AudioContext | null = null;
function ding() {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.25, t + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.14 + 0.3);
      osc.connect(gain).connect(audio!.destination);
      osc.start(t + i * 0.14);
      osc.stop(t + i * 0.14 + 0.32);
    });
  } catch { /* no audio on this device: the flashing ticket is enough */ }
}
