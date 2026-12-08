import { FormEvent, useState } from "react";
import { Api, ApiError, Role, Session } from "../types";

export function Login({ api, roles, title, onSession }: { api: Api; roles: Role[]; title: string; onSession: (s: Session) => void }) {
  const [username, setUsername] = useState(roles[0]);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const s = await api.login(username.trim(), password);
      if (!roles.includes(s.role)) throw new ApiError(403, `${s.username} can't open this screen`);
      onSession(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : "login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login card" onSubmit={submit}>
      <h2>{title}</h2>
      <label>Username<input value={username} onChange={(e) => setUsername(e.target.value as Role)} autoComplete="username" /></label>
      <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy || !password}>{busy ? "Signing in…" : "Sign in"}</button>
      <p className="hint">
        Demo accounts: {roles.map((r, i) => <span key={r}>{i > 0 && " or "}<code>{r}</code></span>)}, password <code>comanda</code>
      </p>
    </form>
  );
}
