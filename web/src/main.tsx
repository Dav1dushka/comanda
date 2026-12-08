import { Component, ReactNode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { demoApi, resetDemo } from "./api/demo";
import { httpApi } from "./api/http";
import { useRoute } from "./lib";
import { Logo } from "./Logo";
import { Api } from "./types";
import { Admin } from "./views/Admin";
import { Guest } from "./views/Guest";
import { Board, Kitchen } from "./views/Kitchen";
import "./styles.css";

function App() {
  const api: Api = useMemo(() => (COMANDA_API === "demo" ? demoApi() : httpApi(COMANDA_API)), []);
  const [page, arg] = useRoute();

  let view;
  if (page === "table") view = <Guest key={`t${arg}`} api={api} kind="table" table={clamp(Number(arg) || 1)} />;
  else if (page === "asporto") view = <Guest key="takeaway" api={api} kind="takeaway" />;
  else if (page === "kitchen") view = <Kitchen api={api} />;
  else if (page === "admin") view = <Admin api={api} />;
  else if (page === "service") view = <Service api={api} />;
  else view = <Home api={api} />;

  return (
    <>
      {page && (
        <nav className="topnav">
          <a href="#" className="brand"><Logo size={26} /> DV</a>
          <a href="#service" className={page === "service" ? "on" : ""}>Live service</a>
          <a href="#table-5" className={page === "table" ? "on" : ""}>Table</a>
          <a href="#asporto" className={page === "asporto" ? "on" : ""}>Takeaway</a>
          <a href="#kitchen" className={page === "kitchen" ? "on" : ""}>Kitchen</a>
          <a href="#admin" className={page === "admin" ? "on" : ""}>Admin</a>
        </nav>
      )}
      <main className={page || "home"}>
        <ErrorBoundary key={page}>{view}</ErrorBoundary>
      </main>
    </>
  );
}

/** The whole flow on one screen: table 5's phone on the left, the kitchen display on the right. */
function Service({ api }: { api: Api }) {
  // the demo has no real accounts, so the kitchen half signs itself in; against the real API it asks for a login
  const demoKitchen = { token: "demo", username: "kitchen", role: "kitchen" as const };
  return (
    <div className="service-split">
      <section className="phone" aria-label="Guest phone, table 5">
        <div className="phone-screen"><Guest api={api} kind="table" table={5} /></div>
      </section>
      <section className="kitchen-side" aria-label="Kitchen display">
        {api.mode === "demo" ? <Board api={api} session={demoKitchen} onSignOut={() => { location.hash = "#"; }} /> : <Kitchen api={api} />}
      </section>
    </div>
  );
}

/** A bug in one screen shows a friendly message instead of a blank page. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card crash" role="alert">
        <h2>Something went wrong on this screen.</h2>
        <p className="muted">{this.state.error.message}</p>
        <button className="primary" onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

const clamp = (n: number) => Math.min(99, Math.max(1, Math.round(n)));

function Home({ api }: { api: Api }) {
  return (
    <div className="home-wrap">
      <header className="hero">
        <Logo size={88} />
        <div>
          <h1>DV <span>Pizzeria Napoletana</span></h1>
          <p className="lead">Wood-fired Neapolitan pizza. Order from your table or for takeaway: the pizzaiolo sees your order the second you send it.</p>
        </div>
      </header>

      {api.mode === "demo" && (
        <p className="demo-note">
          <b>Live demo.</b> The server is simulated in your browser, nothing is shared with anyone. Start with <b>Live service</b>: a guest's
          phone and the kitchen screen side by side, order on the left and watch the ticket land on the right. Staff password: <code>comanda</code>.{" "}
          <button className="link" onClick={() => { resetDemo(); location.reload(); }}>Reset demo data</button>
        </p>
      )}

      <a className="role card service-card" href="#service">
        <span className="emoji" aria-hidden>⚡</span>
        <span><strong>Live service</strong><span className="muted"> · the guest's phone and the kitchen screen side by side: order, cook, serve.</span></span>
      </a>

      <h2 className="section">For guests</h2>
      <div className="roles two">
        <a className="role card" href="#table-5">
          <span className="emoji" aria-hidden>🍕</span><strong>Order at table 5</strong>
          <span className="muted">What a guest sees after scanning the QR code on the table: menu, extras on any pizza, live order status.</span>
        </a>
        <a className="role card" href="#asporto">
          <span className="emoji" aria-hidden>🥡</span><strong>Takeaway</strong>
          <span className="muted">Order for pickup: leave your name, get a number, see when it comes out of the oven.</span>
        </a>
      </div>

      <h2 className="section">For the staff</h2>
      <div className="roles two">
        <a className="role card" href="#kitchen">
          <span className="emoji" aria-hidden>🔥</span><strong>Kitchen display</strong>
          <span className="muted">Tickets arrive live. The screen by the oven shows only pizzas, the bar only drinks.</span>
        </a>
        <a className="role card" href="#admin">
          <span className="emoji" aria-hidden>📊</span><strong>Admin</strong>
          <span className="muted">Tonight's revenue, pizzas baked, best sellers, rush hours; menu and extras with a sold-out switch.</span>
        </a>
      </div>

      <p className="muted small footer-note">
        React + TypeScript · Python (Starlette, Pydantic) · SQLite · Server-Sent Events · JWT · Docker ·{" "}
        <a href="https://github.com/Dav1dushka/comanda">source on GitHub</a>
      </p>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
