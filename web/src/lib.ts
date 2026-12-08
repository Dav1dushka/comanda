import { useEffect, useRef, useState } from "react";
import { Api, LiveEvent, Role, Session } from "./types";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
export const money = (cents: number) => euro.format(cents / 100);

export function minutesSince(unixSeconds: number, nowMs = Date.now()) {
  return Math.max(0, Math.floor((nowMs / 1000 - unixSeconds) / 60));
}

export function clock(unixSeconds: number) {
  return new Date(unixSeconds * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Re-render every `ms`, for timers on tickets. */
export function useNow(ms = 15_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Subscribe to live events for the lifetime of a component. Returns whether the stream is connected. */
export function useLive(api: Api, onEvent: (e: LiveEvent) => void) {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const [online, setOnline] = useState(false);
  useEffect(() => api.subscribe((e) => handler.current(e), setOnline), [api]);
  return online;
}

/** The current hash route: "#table-4" (or the older "#/table/4") -> ["table", "4"]. */
export function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, "").split(/[/-]/).filter(Boolean);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}

const SESSION_KEY = "comanda-session";

export function useSession(allowed: Role[]) {
  const [session, setSession] = useState<Session | null>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as Session | null;
      return s && allowed.includes(s.role) ? s : null;
    } catch {
      return null;
    }
  });
  const signIn = (s: Session) => {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* ignore */ }
    setSession(s);
  };
  const signOut = () => {
    try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
    setSession(null);
  };
  return { session, signIn, signOut };
}

export const STATUS_LABEL = { new: "Received", cooking: "In the kitchen", ready: "Ready", served: "Served", cancelled: "Cancelled" } as const;
