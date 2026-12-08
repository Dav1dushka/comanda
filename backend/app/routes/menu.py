"""The menu: dishes and pizza extras. Reading is public, editing is for the admin."""

from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from .. import db
from ..errors import ApiError, parse, require
from ..events import broker
from ..schemas import ExtraPatch, MenuItemIn, MenuItemPatch


def menu_row(r) -> dict:
    return {
        "id": r["id"],
        "name": r["name"],
        "description": r["description"],
        "category": r["category"],
        "price_cents": r["price_cents"],
        "available": bool(r["available"]),
        "station": r["station"],
        "tags": [t for t in r["tags"].split(",") if t],
    }


def extra_row(r) -> dict:
    return {"id": r["id"], "name": r["name"], "price_cents": r["price_cents"], "available": bool(r["available"])}


async def get_menu(request: Request):
    with db.transaction() as conn:
        rows = conn.execute("SELECT * FROM menu_items ORDER BY position, id").fetchall()
        extras = conn.execute("SELECT * FROM extras ORDER BY id").fetchall()
    return JSONResponse({"items": [menu_row(r) for r in rows], "extras": [extra_row(e) for e in extras]})


async def create_menu_item(request: Request):
    require(request, "admin")
    body = await parse(request, MenuItemIn)
    with db.transaction() as conn:
        position = conn.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM menu_items").fetchone()[0]
        cur = conn.execute(
            "INSERT INTO menu_items (name, description, category, price_cents, available, station, tags, position) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (
                body.name,
                body.description,
                body.category,
                body.price_cents,
                int(body.available),
                body.station,
                ",".join(body.tags),
                position,
            ),
        )
        row = conn.execute("SELECT * FROM menu_items WHERE id = ?", (cur.lastrowid,)).fetchone()
    broker.publish("menu.updated")
    return JSONResponse(menu_row(row), status_code=201)


async def update_menu_item(request: Request):
    require(request, "admin")
    item_id = request.path_params["item_id"]
    changes = (await parse(request, MenuItemPatch)).model_dump(exclude_none=True)
    if not changes:
        raise ApiError(422, "nothing to change")
    if "available" in changes:
        changes["available"] = int(changes["available"])
    if "tags" in changes:
        changes["tags"] = ",".join(changes["tags"])
    # column names come from the Pydantic model, never from the client
    assignments = ", ".join(f"{column} = ?" for column in changes)
    with db.transaction() as conn:
        cur = conn.execute(f"UPDATE menu_items SET {assignments} WHERE id = ?", (*changes.values(), item_id))
        if cur.rowcount == 0:
            raise ApiError(404, "menu item not found")
        row = conn.execute("SELECT * FROM menu_items WHERE id = ?", (item_id,)).fetchone()
    broker.publish("menu.updated")
    return JSONResponse(menu_row(row))


async def delete_menu_item(request: Request):
    require(request, "admin")
    with db.transaction() as conn:
        cur = conn.execute("DELETE FROM menu_items WHERE id = ?", (request.path_params["item_id"],))
    if cur.rowcount == 0:
        raise ApiError(404, "menu item not found")
    broker.publish("menu.updated")
    return Response(status_code=204)


async def update_extra(request: Request):
    require(request, "admin")
    changes = (await parse(request, ExtraPatch)).model_dump(exclude_none=True)
    if not changes:
        raise ApiError(422, "nothing to change")
    if "available" in changes:
        changes["available"] = int(changes["available"])
    assignments = ", ".join(f"{column} = ?" for column in changes)
    with db.transaction() as conn:
        cur = conn.execute(f"UPDATE extras SET {assignments} WHERE id = ?", (*changes.values(), request.path_params["extra_id"]))
        if cur.rowcount == 0:
            raise ApiError(404, "extra not found")
        row = conn.execute("SELECT * FROM extras WHERE id = ?", (request.path_params["extra_id"],)).fetchone()
    broker.publish("menu.updated")
    return JSONResponse(extra_row(row))
