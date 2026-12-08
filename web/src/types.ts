export type OrderStatus = "new" | "cooking" | "ready" | "served" | "cancelled";
export type Role = "admin" | "kitchen";
export type Station = "forno" | "cucina" | "bar";
export type Tag = "veg" | "spicy";
export type OrderKind = "table" | "takeaway";

export interface MenuItem {
  id: number;
  name: string;
  description: string;
  category: string;
  price_cents: number;
  available: boolean;
  station: Station; // forno = the wood-fired oven, only pizzas take extras
  tags: Tag[];
}

export interface Extra {
  id: number;
  name: string;
  price_cents: number;
  available: boolean;
}

export interface Menu {
  items: MenuItem[];
  extras: Extra[];
}

export interface OrderLine {
  item_id: number;
  name: string;
  station: Station;
  extras: string[];
  price_cents: number; // unit price including extras
  qty: number;
}

export interface Order {
  id: string;
  kind: OrderKind;
  table_no: number | null;
  customer_name: string | null;
  pickup_no: number | null;
  status: OrderStatus;
  note: string;
  total_cents: number;
  created_at: number; // unix seconds
  updated_at: number;
  ready_at: number | null;
  items: OrderLine[];
}

export interface Session {
  token: string;
  username: string;
  role: Role;
}

export interface Stats {
  orders: number;
  revenue_cents: number;
  active: number;
  cancelled: number;
  takeaway: number;
  pizzas: number;
  avg_prep_seconds: number | null;
  top_items: { name: string; qty: number }[];
  by_hour: { hour: number; n: number }[];
  live_screens: number;
}

export type LiveEvent =
  | { type: "order.created"; id: string }
  | { type: "order.updated"; id: string; status: OrderStatus }
  | { type: "menu.updated" };

export type NewOrder = {
  kind: OrderKind;
  table_no?: number;
  customer_name?: string;
  note: string;
  items: { item_id: number; qty: number; extras: number[] }[];
};
export type MenuItemInput = Omit<MenuItem, "id">;

/** Everything the UI needs from a backend. Two implementations: real HTTP and an in-browser demo. */
export interface Api {
  readonly mode: "live" | "demo";
  menu(): Promise<Menu>;
  placeOrder(order: NewOrder): Promise<Order>;
  order(id: string): Promise<Order>;
  login(username: string, password: string): Promise<Session>;
  board(session: Session, scope: "active" | "today"): Promise<Order[]>;
  setStatus(session: Session, id: string, status: OrderStatus): Promise<Order>;
  createItem(session: Session, item: MenuItemInput): Promise<MenuItem>;
  updateItem(session: Session, id: number, patch: Partial<MenuItemInput>): Promise<MenuItem>;
  deleteItem(session: Session, id: number): Promise<void>;
  updateExtra(session: Session, id: number, patch: Partial<Pick<Extra, "available" | "price_cents">>): Promise<Extra>;
  stats(session: Session): Promise<Stats>;
  /** Calls back on every change anywhere in the restaurant. Returns an unsubscribe function. */
  subscribe(onEvent: (e: LiveEvent) => void, onConnection?: (online: boolean) => void): () => void;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = { new: "cooking", cooking: "ready", ready: "served" };
export const CAN_CANCEL: OrderStatus[] = ["new", "cooking"];
/** One step back for a mis-click or a pizza sent back to the oven. */
export const PREV_STATUS: Partial<Record<OrderStatus, OrderStatus>> = { cooking: "new", ready: "cooking" };

/** "Table 5" or "Takeaway #3 · Marco" */
export function destination(o: Pick<Order, "kind" | "table_no" | "pickup_no" | "customer_name">) {
  return o.kind === "takeaway" ? `Takeaway #${o.pickup_no} · ${o.customer_name}` : `Table ${o.table_no}`;
}
