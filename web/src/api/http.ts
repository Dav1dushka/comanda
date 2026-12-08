import { Api, ApiError, Extra, LiveEvent, Menu, MenuItem, MenuItemInput, NewOrder, Order, OrderStatus, Session, Stats } from "../types";

/** Talks to the real Python backend over fetch + Server-Sent Events. */
export function httpApi(base: string): Api {
  async function call<T>(path: string, init: RequestInit = {}, session?: Session): Promise<T> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (session) headers.Authorization = `Bearer ${session.token}`;
    const res = await fetch(base + path, { ...init, headers });
    if (res.status === 204) return undefined as T;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, body.error ?? `request failed (${res.status})`);
    return body as T;
  }
  const json = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) });

  return {
    mode: "live",
    menu: () => call<Menu>("/api/menu"),
    placeOrder: (order: NewOrder) => call<Order>("/api/orders", json("POST", order)),
    order: (id) => call<Order>(`/api/orders/${encodeURIComponent(id)}`),
    login: (username, password) => call<Session>("/api/auth/login", json("POST", { username, password })),
    board: (s, scope) => call<Order[]>(`/api/orders?status=${scope}`, {}, s),
    setStatus: (s, id, status: OrderStatus) => call<Order>(`/api/orders/${id}/status`, json("PATCH", { status }), s),
    createItem: (s, item: MenuItemInput) => call<MenuItem>("/api/menu/items", json("POST", item), s),
    updateItem: (s, id, patch) => call<MenuItem>(`/api/menu/items/${id}`, json("PATCH", patch), s),
    deleteItem: (s, id) => call<void>(`/api/menu/items/${id}`, { method: "DELETE" }, s),
    updateExtra: (s, id, patch) => call<Extra>(`/api/extras/${id}`, json("PATCH", patch), s),
    stats: (s) => call<Stats>("/api/stats", {}, s),
    subscribe(onEvent, onConnection) {
      // EventSource reconnects by itself; we only report the state to the UI
      const source = new EventSource(base + "/api/events");
      source.onopen = () => onConnection?.(true);
      source.onerror = () => onConnection?.(false);
      source.onmessage = (m) => onEvent(JSON.parse(m.data) as LiveEvent);
      return () => source.close();
    },
  };
}
