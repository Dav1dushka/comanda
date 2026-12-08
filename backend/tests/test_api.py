from app.auth import create_token, hash_password, verify_password
from app.events import Broker

# -- auth ---------------------------------------------------------------------------------


def test_password_hash_roundtrip():
    stored = hash_password("s3cret")
    assert stored.startswith("scrypt$")
    assert verify_password("s3cret", stored)
    assert not verify_password("wrong", stored)
    assert hash_password("s3cret") != stored  # random salt


def test_login_wrong_password(client):
    r = client.post("/api/auth/login", json={"username": "admin", "password": "nope"})
    assert r.status_code == 401
    assert r.json() == {"error": "wrong username or password"}


def test_staff_endpoints_need_a_token(client):
    assert client.get("/api/orders").status_code == 401
    assert client.get("/api/stats", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_kitchen_cannot_edit_menu_or_see_stats(client, kitchen):
    assert client.post("/api/menu/items", headers=kitchen, json={"name": "X", "category": "Y", "price_cents": 100}).status_code == 403
    assert client.get("/api/stats", headers=kitchen).status_code == 403


def test_expired_token_is_rejected(client, monkeypatch):
    import app.auth as auth

    monkeypatch.setattr(auth, "TOKEN_TTL_SECONDS", -10)
    token = create_token("admin", "admin")
    assert client.get("/api/stats", headers={"Authorization": f"Bearer {token}"}).status_code == 401


# -- menu ---------------------------------------------------------------------------------


def test_menu_is_public_and_seeded(client, menu, extras):
    assert menu["Margherita"]["price_cents"] == 850
    assert menu["Margherita"]["available"] is True
    assert menu["Margherita"]["station"] == "forno"
    assert menu["Margherita"]["tags"] == ["veg"]
    assert menu["Diavola"]["tags"] == ["spicy"]
    assert menu["Birra Peroni"]["station"] == "bar"
    assert extras["Burrata"]["price_cents"] == 350


def test_admin_edits_menu(client, admin):
    r = client.post(
        "/api/menu/items",
        headers=admin,
        json={"name": "Calzone", "category": "Pizze", "price_cents": 1100, "description": "Folded", "station": "forno", "tags": ["veg"]},
    )
    assert r.status_code == 201
    item = r.json()
    assert item["station"] == "forno" and item["tags"] == ["veg"]
    assert client.patch(f"/api/menu/items/{item['id']}", headers=admin, json={"tags": ["veg", "spicy"]}).json()["tags"] == ["veg", "spicy"]
    assert client.patch(f"/api/menu/items/{item['id']}", headers=admin, json={"station": "grill"}).status_code == 422
    r = client.patch(f"/api/menu/items/{item['id']}", headers=admin, json={"price_cents": 1200, "available": False})
    assert r.json()["price_cents"] == 1200 and r.json()["available"] is False
    assert client.delete(f"/api/menu/items/{item['id']}", headers=admin).status_code == 204
    assert client.delete(f"/api/menu/items/{item['id']}", headers=admin).status_code == 404


def test_menu_validation(client, admin):
    r = client.post("/api/menu/items", headers=admin, json={"name": "", "category": "Pizze", "price_cents": -5})
    assert r.status_code == 422
    assert client.patch("/api/menu/items/1", headers=admin, json={}).status_code == 422


# -- orders -------------------------------------------------------------------------------


def test_place_and_track_order(client, menu):
    r = client.post(
        "/api/orders",
        json={
            "table_no": 4,
            "note": "  no basil  ",
            "items": [
                {"item_id": menu["Margherita"]["id"], "qty": 1},
                {"item_id": menu["Margherita"]["id"], "qty": 1},
                {"item_id": menu["Tiramisù"]["id"], "qty": 1},
            ],
        },
    )
    assert r.status_code == 201
    order = r.json()
    assert order["status"] == "new"
    assert order["note"] == "no basil"
    assert order["total_cents"] == 850 * 2 + 600
    assert {i["name"]: i["qty"] for i in order["items"]} == {"Margherita": 2, "Tiramisù": 1}  # lines merged
    assert client.get(f"/api/orders/{order['id']}").json()["id"] == order["id"]


def test_client_cannot_set_the_price(client, menu):
    r = client.post("/api/orders", json={"table_no": 1, "items": [{"item_id": menu["Diavola"]["id"], "qty": 1, "price_cents": 1}]})
    assert r.json()["total_cents"] == 1050


def test_order_validation(client, menu):
    assert client.post("/api/orders", json={"table_no": 1, "items": []}).status_code == 422
    assert client.post("/api/orders", json={"table_no": 0, "items": [{"item_id": 1, "qty": 1}]}).status_code == 422
    assert client.post("/api/orders", json={"table_no": 1, "items": [{"item_id": 999, "qty": 1}]}).status_code == 422
    assert client.post("/api/orders", content=b"not json").status_code == 400
    assert client.get("/api/orders/does-not-exist").status_code == 404


def test_sold_out_dish_cannot_be_ordered(client, admin, menu):
    client.patch(f"/api/menu/items/{menu['Diavola']['id']}", headers=admin, json={"available": False})
    r = client.post("/api/orders", json={"table_no": 2, "items": [{"item_id": menu["Diavola"]["id"], "qty": 1}]})
    assert r.status_code == 409
    assert "Diavola" in r.json()["error"]


def test_kitchen_workflow_and_transitions(client, kitchen, menu):
    order = client.post("/api/orders", json={"table_no": 7, "items": [{"item_id": menu["Marinara"]["id"], "qty": 1}]}).json()
    url = f"/api/orders/{order['id']}/status"

    # can't serve something that was never cooked
    r = client.patch(url, headers=kitchen, json={"status": "served"})
    assert r.status_code == 409

    for status in ("cooking", "ready", "served"):
        r = client.patch(url, headers=kitchen, json={"status": status})
        assert r.status_code == 200, r.text
        assert r.json()["status"] == status
    assert r.json()["ready_at"] is not None

    # a served order is final
    assert client.patch(url, headers=kitchen, json={"status": "cancelled"}).status_code == 409
    assert client.patch(url, headers=kitchen, json={"status": "burnt"}).status_code == 422


def test_active_board_only_shows_open_tickets(client, kitchen, menu):
    item = {"item_id": menu["Crocchè"]["id"], "qty": 1}
    a = client.post("/api/orders", json={"table_no": 1, "items": [item]}).json()
    b = client.post("/api/orders", json={"table_no": 2, "items": [item]}).json()
    client.patch(f"/api/orders/{b['id']}/status", headers=kitchen, json={"status": "cancelled"})
    board = client.get("/api/orders?status=active", headers=kitchen).json()
    assert [o["id"] for o in board] == [a["id"]]
    assert len(client.get("/api/orders?status=today", headers=kitchen).json()) == 2
    assert client.get("/api/orders?status=everything", headers=kitchen).status_code == 422


# -- stats --------------------------------------------------------------------------------


def test_stats(client, admin, kitchen, menu):
    margherita = {"item_id": menu["Margherita"]["id"], "qty": 3}
    beer = {"item_id": menu["Birra Peroni"]["id"], "qty": 2}
    first = client.post("/api/orders", json={"table_no": 1, "items": [margherita, beer]}).json()
    second = client.post("/api/orders", json={"table_no": 2, "items": [beer]}).json()
    client.patch(f"/api/orders/{first['id']}/status", headers=kitchen, json={"status": "cooking"})
    client.patch(f"/api/orders/{first['id']}/status", headers=kitchen, json={"status": "ready"})
    client.patch(f"/api/orders/{second['id']}/status", headers=kitchen, json={"status": "cancelled"})

    s = client.get("/api/stats", headers=admin).json()
    assert s["orders"] == 2
    assert s["cancelled"] == 1
    assert s["active"] == 1
    assert s["revenue_cents"] == 850 * 3 + 400 * 2  # the cancelled order does not count
    assert s["top_items"][0] == {"name": "Margherita", "qty": 3}
    assert s["avg_prep_seconds"] is not None
    assert sum(h["n"] for h in s["by_hour"]) == 2


# -- events -------------------------------------------------------------------------------


def test_broker_fans_out_and_drops_stuck_clients():
    broker = Broker()
    a, b = broker.subscribe(), broker.subscribe()
    broker.publish("order.created", id="x")
    assert a.get_nowait() == b.get_nowait() == '{"type": "order.created", "id": "x"}'
    for _ in range(101):
        broker.publish("menu.updated")
    assert broker.listeners == 0  # both queues filled up and were dropped
    broker.unsubscribe(a)  # unsubscribing twice is harmless


def test_actions_publish_events(client, admin, menu, monkeypatch):
    from app import events

    seen = []
    monkeypatch.setattr(events.broker, "publish", lambda kind, **data: seen.append((kind, data)))
    order = client.post("/api/orders", json={"table_no": 3, "items": [{"item_id": menu["Babà al rum"]["id"], "qty": 1}]}).json()
    client.patch(f"/api/orders/{order['id']}/status", headers=admin, json={"status": "cooking"})
    client.patch(f"/api/menu/items/{menu['Babà al rum']['id']}", headers=admin, json={"available": False})
    assert seen == [
        ("order.created", {"id": order["id"]}),
        ("order.updated", {"id": order["id"], "status": "cooking"}),
        ("menu.updated", {}),
    ]


# -- pizzeria: extras, takeaway, stations -------------------------------------------------


def pizza(menu, name, *extra_ids, qty=1):
    return {"item_id": menu[name]["id"], "qty": qty, "extras": list(extra_ids)}


def test_extras_are_priced_by_the_server_and_lines_merge(client, menu, extras):
    burrata, nduja = extras["Burrata"]["id"], extras["'Nduja"]["id"]
    r = client.post(
        "/api/orders",
        json={
            "table_no": 1,
            "items": [
                pizza(menu, "Margherita", burrata, nduja),
                pizza(menu, "Margherita", nduja, burrata),  # same pizza, extras in another order
                pizza(menu, "Margherita"),  # plain one stays a separate line
            ],
        },
    )
    assert r.status_code == 201, r.text
    lines = r.json()["items"]
    assert len(lines) == 2
    custom = next(line for line in lines if line["extras"])
    assert custom["qty"] == 2
    assert sorted(custom["extras"]) == ["'Nduja", "Burrata"]
    assert custom["price_cents"] == 850 + 350 + 150
    assert custom["station"] == "forno"
    assert r.json()["total_cents"] == (850 + 350 + 150) * 2 + 850


def test_extras_only_on_pizzas(client, menu, extras):
    r = client.post("/api/orders", json={"table_no": 1, "items": [pizza(menu, "Tiramisù", extras["Burrata"]["id"])]})
    assert r.status_code == 422
    assert "only be added to pizzas" in r.json()["error"]
    r = client.post("/api/orders", json={"table_no": 1, "items": [pizza(menu, "Margherita", 999)]})
    assert r.status_code == 422


def test_sold_out_extra(client, admin, menu, extras):
    bufala = extras["Buffalo mozzarella"]["id"]
    r = client.patch(f"/api/extras/{bufala}", headers=admin, json={"available": False})
    assert r.json()["available"] is False
    r = client.post("/api/orders", json={"table_no": 1, "items": [pizza(menu, "Marinara", bufala)]})
    assert r.status_code == 409 and "Buffalo mozzarella" in r.json()["error"]
    assert client.patch("/api/extras/999", headers=admin, json={"available": True}).status_code == 404


def test_takeaway_gets_a_pickup_number(client, menu):
    first = client.post(
        "/api/orders", json={"kind": "takeaway", "customer_name": " Marco ", "table_no": 4, "items": [pizza(menu, "Diavola")]}
    )
    assert first.status_code == 201, first.text
    second = client.post("/api/orders", json={"kind": "takeaway", "customer_name": "Giulia", "items": [pizza(menu, "Marinara")]})
    a, b = first.json(), second.json()
    assert a["kind"] == "takeaway" and a["customer_name"] == "Marco" and a["table_no"] is None
    assert (a["pickup_no"], b["pickup_no"]) == (1, 2)


def test_where_the_order_goes_is_required(client, menu):
    r = client.post("/api/orders", json={"kind": "takeaway", "items": [pizza(menu, "Diavola")]})
    assert r.status_code == 422 and "customer_name" in r.json()["error"]
    r = client.post("/api/orders", json={"items": [pizza(menu, "Diavola")]})
    assert r.status_code == 422 and "table_no" in r.json()["error"]


def test_stats_count_pizzas_and_takeaway(client, admin, menu):
    client.post("/api/orders", json={"table_no": 2, "items": [pizza(menu, "Margherita", qty=2), pizza(menu, "Coca-Cola")]})
    client.post("/api/orders", json={"kind": "takeaway", "customer_name": "Luca", "items": [pizza(menu, "Diavola")]})
    s = client.get("/api/stats", headers=admin).json()
    assert s["pizzas"] == 3
    assert s["takeaway"] == 1


# -- hardening ----------------------------------------------------------------------------


def test_login_is_rate_limited(client):
    for _ in range(5):
        assert client.post("/api/auth/login", json={"username": "admin", "password": "guess"}).status_code == 401
    r = client.post("/api/auth/login", json={"username": "admin", "password": "comanda"})
    assert r.status_code == 429  # even the right password waits: the attacker can't tell
    assert int(r.headers["retry-after"]) > 0


def test_ordering_is_rate_limited(client, menu):
    order = {"table_no": 1, "items": [{"item_id": menu["Marinara"]["id"], "qty": 1}]}
    codes = [client.post("/api/orders", json=order).status_code for _ in range(21)]
    assert codes[:20] == [201] * 20 and codes[20] == 429


def test_rate_limiter_window_slides():
    from app.errors import ApiError
    from app.ratelimit import RateLimiter

    now = [0.0]
    limiter = RateLimiter(clock=lambda: now[0])
    limiter.hit("k", limit=2, window=10)
    limiter.hit("k", limit=2, window=10)
    try:
        limiter.hit("k", limit=2, window=10)
        raise AssertionError("third hit should be refused")
    except ApiError as e:
        assert e.status == 429 and e.retry_after == 11
    now[0] = 10.5  # the first two hits left the window
    limiter.hit("k", limit=2, window=10)


def test_migrations_run_once(tmp_path):
    from app import db

    path = str(tmp_path / "m.db")
    db.init_db(path)
    db.init_db(path)  # second start: nothing to do, no duplicate seed
    with db.transaction(path) as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION
        assert conn.execute("SELECT COUNT(*) FROM menu_items").fetchone()[0] == len(db.SEED_MENU)


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["ok"] is True


def test_cook_can_step_back_once(client, kitchen, menu):
    order = client.post("/api/orders", json={"table_no": 9, "items": [{"item_id": menu["Diavola"]["id"], "qty": 1}]}).json()
    url = f"/api/orders/{order['id']}/status"
    for status in ("cooking", "ready"):
        client.patch(url, headers=kitchen, json={"status": status})
    back = client.patch(url, headers=kitchen, json={"status": "cooking"})  # sent back to the oven
    assert back.status_code == 200 and back.json()["ready_at"] is None
    assert client.patch(url, headers=kitchen, json={"status": "new"}).status_code == 200
    assert client.patch(url, headers=kitchen, json={"status": "ready"}).status_code == 409  # no skipping ahead
