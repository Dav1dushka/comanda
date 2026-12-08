"""comanda API for DV Pizzeria: menu, orders, kitchen workflow, stats and a live event stream.

Built on Starlette (the ASGI toolkit FastAPI runs on) with Pydantic validation.

    public:   GET   /api/menu                    dishes and pizza extras
              POST  /api/orders                  place an order: at a table or takeaway
              GET   /api/orders/{id}             track one order (id is an unguessable uuid)
              GET   /api/events                  server-sent events: what changed, not the data
              GET   /api/health                  liveness + database check
    staff:    POST  /api/auth/login              -> JWT
              GET   /api/orders?status=active    kitchen board          (kitchen, admin)
              PATCH /api/orders/{id}/status      move a ticket          (kitchen, admin)
    admin:    POST/PATCH/DELETE /api/menu/items  edit the menu, mark dishes sold out
              PATCH /api/extras/{id}             mark a topping sold out, change its price
              GET   /api/stats                   tonight's numbers

Layout: routes/ holds the endpoints, errors.py the shared parsing and role checks,
db.py the schema and its migrations, events.py the live broker.
"""

import os

from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from . import db
from .errors import ApiError, api_error
from .ratelimit import RateLimiter
from .routes import auth, live, menu, orders, stats


def create_app(init: bool = True) -> Starlette:
    if init:
        db.init_db()
    origins = [o for o in os.environ.get("COMANDA_CORS", "http://localhost:5173").split(",") if o]
    # in Docker the built frontend is served by the same process, so there is one url and no CORS
    web_dir = os.environ.get("COMANDA_WEB_DIR")
    static = [Mount("/", StaticFiles(directory=web_dir, html=True))] if web_dir and os.path.isdir(web_dir) else []
    app = Starlette(
        routes=[
            Route("/api/health", live.health),
            Route("/api/events", live.events),
            Route("/api/auth/login", auth.login, methods=["POST"]),
            Route("/api/menu", menu.get_menu),
            Route("/api/menu/items", menu.create_menu_item, methods=["POST"]),
            Route("/api/menu/items/{item_id:int}", menu.update_menu_item, methods=["PATCH"]),
            Route("/api/menu/items/{item_id:int}", menu.delete_menu_item, methods=["DELETE"]),
            Route("/api/extras/{extra_id:int}", menu.update_extra, methods=["PATCH"]),
            Route("/api/orders", orders.list_orders, methods=["GET"]),
            Route("/api/orders", orders.create_order, methods=["POST"]),
            Route("/api/orders/{order_id}", orders.get_order),
            Route("/api/orders/{order_id}/status", orders.set_order_status, methods=["PATCH"]),
            Route("/api/stats", stats.stats),
            *static,
        ],
        middleware=[
            Middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["authorization", "content-type"])
        ],
        exception_handlers={ApiError: api_error},
    )
    app.state.limits = RateLimiter()
    return app


app = create_app()
