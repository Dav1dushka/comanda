# comanda · DV Pizzeria Napoletana

The ordering system of a Neapolitan pizzeria, end to end. Guests order from their phone at the table or for takeaway and add extras to any pizza. The ticket reaches the kitchen the moment it is sent: the screen by the wood-fired oven shows only pizzas, the bar only drinks. The guest sees "ready" without refreshing, a takeaway customer gets a number to collect at the counter, and the owner sees the evening in numbers and can switch off a pizza or a topping that ran out on every phone at once.

**[Live demo →](https://dav1dushka.github.io/comanda/)** · staff password `comanda`. Start with **Live service**: a guest's phone and the kitchen screen side by side, order on the left and watch the ticket land on the right.

> *Comanda* is what Italian waiters call the order ticket. I worked in restaurants in Italy while studying; this is the system I wished we had on a busy Saturday night.

![Live service: a guest's phone and the kitchen display side by side](docs/service.png)

| Guest (phone) | Kitchen display | Admin |
|---|---|---|
| <img src="docs/guest.png" width="220" alt="Pizza with extras chosen on a phone"> | <img src="docs/kitchen.png" width="380" alt="Kitchen board with table and takeaway tickets"> | <img src="docs/admin.png" width="380" alt="Admin dashboard: revenue, pizzas, best sellers"> |

## What it does

- **Live service** (`#service`): the guest's phone and the kitchen display on one screen, the quickest way to see the whole flow.
- **Table** (`#table-5`, the QR code on the table): in Italian, English or Ukrainian; menu by section with vegetarian and spicy marks, extras on any pizza (buffalo mozzarella, burrata, 'nduja, gluten-free dough…), a cart that keeps "Margherita + burrata" apart from a plain one, a note for the pizzaiolo, live status: received → in the kitchen → ready → served.
- **Takeaway** (`#asporto`): the same menu; the guest leaves a name and gets a pickup number that restarts every day, then sees "Number 4 is ready, come to the counter!".
- **Kitchen** (`#kitchen`, staff login): tickets arrive live and move across columns with one click. Each screen picks its station: **forno** (pizzas, with their extras), **cucina** (fried starters, desserts), **bar**. A counter shows how many pizzas are waiting for the oven; tickets older than 15 minutes turn red; takeaway tickets are blue; an optional chime plays when a ticket arrives. Moves are optimistic and roll back if the server refuses, and a cook can step a ticket back once (mis-click, or a pizza sent back to the oven).
- **Admin** (`#admin`): tonight's revenue, orders and takeaway share, pizzas out of the oven, average time to ready, best sellers, orders by hour, every order of the day; menu editor with prices, station, "sold out" switch, add and remove dishes; extras with their own sold-out switch; **QR codes** for every table and the takeaway counter, ready to print and stick on the tables.

## How it works

```
 table phone ─┐                          ┌──────────── Python API (Starlette + Pydantic) ────────────┐
 takeaway    ─┤                          │ routes → validation → SQL (SQLite)                        │
 kitchen tv  ─┼── fetch (JSON) ────────► │ JWT roles: kitchen, admin                                 │
 admin       ─┘ ◄── Server-Sent Events ──│ in-process broker: "order.created", "order.updated", ...  │
                                         └───────────────────────────────────────────────────────────┘
```

- **Real time with Server-Sent Events**, not polling. Events carry only *what changed* (`{"type": "order.updated", "id": ..., "status": "ready"}`), never order contents, so the public stream leaks nothing. Each screen refetches what it is allowed to see through the normal authorised endpoints.
- **The server is the source of truth for money.** Dish and extra prices come from the database, never from the client. Each order line stores a snapshot (name, extras, unit price) so tomorrow's price change does not rewrite tonight's receipts. Identical pizzas are merged no matter in which order the extras were picked; extras on a tiramisù are rejected.
- **A small state machine** for orders: `new → cooking → ready → served`, one step back allowed before serving, cancel only from `new` or `cooking`, served and cancelled are final. Illegal moves get `409 Conflict`.
- **Stations** are data, not code: every dish says where it is made (`forno`, `cucina`, `bar`), and the kitchen screen filters on it.
- **Auth**: staff log in for an 8-hour JWT (one shift). Passwords are hashed with scrypt and a random salt and compared in constant time. The kitchen can't edit the menu or see revenue (`403`).
- **Rate limiting**: 5 login attempts a minute per address and username (`429` with `Retry-After`, even for the right password, so a guesser learns nothing), 20 orders a minute per address.
- **Schema migrations**: the schema is a list of versioned scripts; on start the API applies only those the database has not seen (`PRAGMA user_version`), so an upgrade never loses tonight's orders.
- **Validation** at the edge with Pydantic: a table order needs a table (1–99), a takeaway needs a name, 1–20 of each dish, up to 6 extras, notes up to 200 characters. SQL always uses parameters.
- **QR codes without a library or a service**: `web/src/qr.ts` implements the standard (byte mode, Reed-Solomon error correction, masking). Tested by decoding the printed page with OpenCV: every code opens its own table.
- **Three languages for guests** (Italian, English, Ukrainian, with proper Ukrainian plurals). Dish names stay Italian, descriptions and toppings are translated; staff screens are in English.
- **One frontend, two backends.** The React app talks to an `Api` interface. `api/http.ts` calls the Python server; `api/demo.ts` re-implements the same rules in the browser (localStorage + `BroadcastChannel` between tabs), which is what runs on GitHub Pages.

## Project layout

```
backend/
  app/
    main.py          the app: routes table, CORS, static files, error handler
    routes/          auth.py · menu.py · orders.py · stats.py · live.py (SSE + health)
    schemas.py       Pydantic request models and the order state machine
    db.py            schema migrations, seed menu
    auth.py          scrypt password hashing, JWT
    events.py        live event broker
    ratelimit.py     sliding-window rate limiter
  tests/             29 API tests (pytest)
web/
  src/
    api/http.ts      client for the real API (fetch + EventSource)
    api/demo.ts      the same API rules running in the browser, for the live demo
    cart.ts          cart logic as pure functions
    qr.ts            QR code generator (ISO/IEC 18004)
    i18n.ts          guest texts in Italian, English and Ukrainian
    views/           Guest (table + takeaway) · Kitchen · Admin · Login
  test/              16 tests: cart, demo API, QR codes, translations (node:test)
```

## Run it

With Docker, one container serving both the API and the app:

```bash
docker compose up --build
# http://localhost:8000      staff: admin / comanda, kitchen / comanda
```

Without Docker, two terminals:

```bash
cd backend
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```

```bash
cd web
npm install
npm run dev                                        # http://localhost:5173
```

Settings (environment variables): `COMANDA_SECRET` (JWT signing key, set a long random one in production), `COMANDA_STAFF_PASSWORD` (seeded staff password), `COMANDA_DB` (SQLite file), `COMANDA_CORS` (allowed origins for the dev server).

## Tests

```bash
cd backend && pytest -q && ruff check .    # 29 tests: roles, validation, prices and extras, sold out, takeaway numbers,
                                           # transitions, stats, events, rate limits, migrations, health
cd web && npm test && npm run typecheck    # 16 tests: cart rules, QR structure, every language complete,
                                           # and the demo API follows the same rules as the server
```

CI runs lint, both test suites and the type check on every push, then builds the Docker image and waits for it to report healthy. A second workflow publishes the demo to GitHub Pages.

## API

| Method | Path | Who | |
|---|---|---|---|
| `GET` | `/api/menu` | anyone | `{items, extras}` with availability |
| `POST` | `/api/orders` | anyone | `{kind: "table", table_no}` or `{kind: "takeaway", customer_name}`, plus `items: [{item_id, qty, extras: [id]}]`, `note` |
| `GET` | `/api/orders/{id}` | anyone with the id | track one order (ids are random UUIDs) |
| `GET` | `/api/events` | anyone | event stream (SSE) |
| `GET` | `/api/health` | anyone | process and database check |
| `POST` | `/api/auth/login` | staff | `{username, password}` → `{token, role}` |
| `GET` | `/api/orders?status=active\|today` | kitchen, admin | the board / tonight's list |
| `PATCH` | `/api/orders/{id}/status` | kitchen, admin | `{status}` |
| `POST` `PATCH` `DELETE` | `/api/menu/items[/{id}]` | admin | edit the menu |
| `PATCH` | `/api/extras/{id}` | admin | sold out / price of a topping |
| `GET` | `/api/stats` | admin | tonight's numbers |

Errors are always `{"error": "message"}` with a meaningful status code (`401`, `403`, `404`, `409`, `422`, `429`).

## What I would add next

PostgreSQL, and Redis for the event broker and the rate limiter, so the API can run as several instances (both are behind small interfaces already); delivery with an address and a rider screen; online payment; printing tickets to the thermal printer by the oven.

## License

MIT

## Stack

Python 3.13 · Starlette (the ASGI toolkit FastAPI is built on) · Pydantic 2 · SQLite · PyJWT · pytest · React 19 · TypeScript · esbuild · Server-Sent Events · Docker · GitHub Actions
