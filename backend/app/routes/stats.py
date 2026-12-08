"""GET /api/stats: tonight in numbers, for the admin."""

from starlette.requests import Request
from starlette.responses import JSONResponse

from .. import db
from ..errors import require
from ..events import broker
from .orders import start_of_today


async def stats(request: Request):
    require(request, "admin")
    since = start_of_today()
    with db.transaction() as conn:
        totals = conn.execute(
            """SELECT COUNT(*) AS orders,
                      COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_cents END), 0) AS revenue_cents,
                      SUM(status IN ('new', 'cooking', 'ready')) AS active,
                      SUM(status = 'cancelled') AS cancelled,
                      AVG(ready_at - created_at) AS avg_prep_seconds,
                      SUM(kind = 'takeaway' AND status != 'cancelled') AS takeaway
               FROM orders WHERE created_at >= ?""",
            (since,),
        ).fetchone()
        top = conn.execute(
            """SELECT oi.name, SUM(oi.qty) AS qty
               FROM order_items oi JOIN orders o ON o.id = oi.order_id
               WHERE o.created_at >= ? AND o.status != 'cancelled'
               GROUP BY oi.item_id, oi.name ORDER BY qty DESC, oi.name LIMIT 5""",
            (since,),
        ).fetchall()
        pizzas = conn.execute(
            """SELECT COALESCE(SUM(oi.qty), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id
               WHERE o.created_at >= ? AND o.status != 'cancelled' AND oi.station = 'forno'""",
            (since,),
        ).fetchone()[0]
        hourly = conn.execute(
            """SELECT CAST(strftime('%H', created_at, 'unixepoch', 'localtime') AS INTEGER) AS hour, COUNT(*) AS n
               FROM orders WHERE created_at >= ? GROUP BY hour ORDER BY hour""",
            (since,),
        ).fetchall()
    return JSONResponse(
        {
            "orders": totals["orders"],
            "revenue_cents": totals["revenue_cents"],
            "active": totals["active"] or 0,
            "cancelled": totals["cancelled"] or 0,
            "takeaway": totals["takeaway"] or 0,
            "pizzas": pizzas,
            "avg_prep_seconds": round(totals["avg_prep_seconds"]) if totals["avg_prep_seconds"] else None,
            "top_items": [dict(r) for r in top],
            "by_hour": [dict(r) for r in hourly],
            "live_screens": broker.listeners,
        }
    )
