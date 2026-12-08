"""Orders: placed by guests (table or takeaway), moved along by the kitchen."""

import json
import time
import uuid
from datetime import datetime

from starlette.requests import Request
from starlette.responses import JSONResponse

from .. import db
from ..errors import ApiError, parse, require
from ..events import broker
from ..schemas import TRANSITIONS, OrderIn, StatusIn
from .auth import client_ip


def start_of_today() -> float:
    now = datetime.now()
    return now.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()


def load_order(conn, order_id: str) -> dict | None:
    o = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    if not o:
        return None
    lines = conn.execute(
        "SELECT item_id, name, station, extras, price_cents, qty FROM order_items WHERE order_id = ? ORDER BY rowid", (order_id,)
    ).fetchall()
    return {
        "id": o["id"],
        "kind": o["kind"],
        "table_no": o["table_no"],
        "customer_name": o["customer_name"],
        "pickup_no": o["pickup_no"],
        "status": o["status"],
        "note": o["note"],
        "total_cents": o["total_cents"],
        "created_at": o["created_at"],
        "updated_at": o["updated_at"],
        "ready_at": o["ready_at"],
        "items": [{**dict(line), "extras": json.loads(line["extras"])} for line in lines],
    }


async def create_order(request: Request):
    body = await parse(request, OrderIn)
    # a guest phone sends a few orders an evening; a script sending hundreds is not a guest
    request.app.state.limits.hit(f"order:{client_ip(request)}", limit=20, window=60)
    # merge identical lines: two "Margherita + burrata x1" become one "x2"
    wanted: dict[tuple[int, tuple[int, ...]], int] = {}
    for line in body.items:
        key = (line.item_id, tuple(line.extras))
        wanted[key] = wanted.get(key, 0) + line.qty

    now = time.time()
    order_id = str(uuid.uuid4())
    with db.transaction() as conn:
        item_ids = {item_id for item_id, _ in wanted}
        extra_ids = {e for _, extras in wanted for e in extras}
        items = {
            r["id"]: r for r in conn.execute(f"SELECT * FROM menu_items WHERE id IN ({','.join('?' * len(item_ids))})", tuple(item_ids))
        }
        extras = (
            {r["id"]: r for r in conn.execute(f"SELECT * FROM extras WHERE id IN ({','.join('?' * len(extra_ids))})", tuple(extra_ids))}
            if extra_ids
            else {}
        )

        lines = []
        for (item_id, extra_list), qty in wanted.items():
            item = items.get(item_id)
            if not item:
                raise ApiError(422, f"unknown menu item {item_id}")
            if not item["available"]:
                raise ApiError(409, f"sold out: {item['name']}")
            if extra_list and item["station"] != "forno":
                raise ApiError(422, f"extras can only be added to pizzas, not {item['name']}")
            for e in extra_list:
                if e not in extras:
                    raise ApiError(422, f"unknown extra {e}")
                if not extras[e]["available"]:
                    raise ApiError(409, f"sold out: {extras[e]['name']}")
            # prices always come from the database, never from the client
            unit = item["price_cents"] + sum(extras[e]["price_cents"] for e in extra_list)
            lines.append((order_id, item_id, item["name"], item["station"], json.dumps([extras[e]["name"] for e in extra_list]), unit, qty))

        pickup_no = None
        if body.kind == "takeaway":
            pickup_no = conn.execute(
                "SELECT COALESCE(MAX(pickup_no), 0) + 1 FROM orders WHERE kind = 'takeaway' AND created_at >= ?",
                (start_of_today(),),
            ).fetchone()[0]
        total = sum(unit * qty for *_, unit, qty in lines)
        conn.execute(
            "INSERT INTO orders (id, kind, table_no, customer_name, pickup_no, status, note, total_cents, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, 'new', ?, ?, ?, ?)",
            (order_id, body.kind, body.table_no, body.customer_name, pickup_no, body.note, total, now, now),
        )
        conn.executemany(
            "INSERT INTO order_items (order_id, item_id, name, station, extras, price_cents, qty) VALUES (?, ?, ?, ?, ?, ?, ?)",
            lines,
        )
        order = load_order(conn, order_id)
    broker.publish("order.created", id=order_id)
    return JSONResponse(order, status_code=201)


async def get_order(request: Request):
    with db.transaction() as conn:
        order = load_order(conn, request.path_params["order_id"])
    if not order:
        raise ApiError(404, "order not found")
    return JSONResponse(order)


async def list_orders(request: Request):
    require(request, "kitchen", "admin")
    scope = request.query_params.get("status", "active")
    with db.transaction() as conn:
        if scope == "active":
            ids = conn.execute("SELECT id FROM orders WHERE status IN ('new', 'cooking', 'ready') ORDER BY created_at").fetchall()
        elif scope == "today":
            ids = conn.execute("SELECT id FROM orders WHERE created_at >= ? ORDER BY created_at DESC", (start_of_today(),)).fetchall()
        else:
            raise ApiError(422, "status must be 'active' or 'today'")
        orders = [load_order(conn, r["id"]) for r in ids]
    return JSONResponse(orders)


async def set_order_status(request: Request):
    require(request, "kitchen", "admin")
    new_status = (await parse(request, StatusIn)).status
    order_id = request.path_params["order_id"]
    now = time.time()
    with db.transaction() as conn:
        row = conn.execute("SELECT status FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise ApiError(404, "order not found")
        if new_status not in TRANSITIONS[row["status"]]:
            raise ApiError(409, f"cannot go from {row['status']} to {new_status}")
        conn.execute(
            # ready_at feeds "average time to ready"; a pizza sent back to the oven is not ready any more
            "UPDATE orders SET status = ?, updated_at = ?, "
            "ready_at = CASE WHEN ? = 'ready' THEN ? WHEN ? IN ('cooking', 'new') THEN NULL ELSE ready_at END WHERE id = ?",
            (new_status, now, new_status, now, new_status, order_id),
        )
        order = load_order(conn, order_id)
    broker.publish("order.updated", id=order_id, status=new_status)
    return JSONResponse(order)
