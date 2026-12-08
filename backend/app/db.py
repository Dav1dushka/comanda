"""SQLite storage: schema, connection helper and demo seed data.

SQLite keeps the project runnable with zero setup. Every query goes through
plain SQL with parameters (never string formatting), so switching to
PostgreSQL later means changing the driver, not the queries.
"""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from .auth import hash_password

# Version 1 of the schema. A future change appends a new script to MIGRATIONS;
# init_db() runs only the ones the database has not seen (tracked in PRAGMA user_version).
SCHEMA_V1 = """
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('admin', 'kitchen'))
);

CREATE TABLE IF NOT EXISTS menu_items (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category    TEXT NOT NULL,
    price_cents INTEGER NOT NULL CHECK (price_cents > 0),
    available   INTEGER NOT NULL DEFAULT 1,
    position    INTEGER NOT NULL DEFAULT 0,
    -- which part of the kitchen makes it: the wood-fired oven, the kitchen, or the bar
    station     TEXT NOT NULL DEFAULT 'cucina' CHECK (station IN ('forno', 'cucina', 'bar')),
    tags        TEXT NOT NULL DEFAULT ''          -- comma separated: veg, spicy
);

-- toppings a guest can add to any pizza (station = 'forno')
CREATE TABLE IF NOT EXISTS extras (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    available   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
    id            TEXT PRIMARY KEY,
    kind          TEXT NOT NULL DEFAULT 'table' CHECK (kind IN ('table', 'takeaway')),
    table_no      INTEGER,                        -- set for 'table'
    customer_name TEXT,                           -- set for 'takeaway'
    pickup_no     INTEGER,                        -- takeaway number called at the counter, restarts daily
    status        TEXT NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    total_cents INTEGER NOT NULL,
    created_at  REAL NOT NULL,
    updated_at  REAL NOT NULL,
    ready_at    REAL
);

CREATE TABLE IF NOT EXISTS order_items (
    order_id    TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    item_id     INTEGER NOT NULL,
    name        TEXT NOT NULL,
    station     TEXT NOT NULL,
    extras      TEXT NOT NULL DEFAULT '[]',       -- JSON list of extra names, a snapshot at order time
    price_cents INTEGER NOT NULL,                 -- unit price including extras
    qty         INTEGER NOT NULL CHECK (qty > 0)
);

CREATE INDEX IF NOT EXISTS idx_orders_status  ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
"""

MIGRATIONS = [SCHEMA_V1]
SCHEMA_VERSION = len(MIGRATIONS)

# A Neapolitan pizzeria: (category, name, description, price in cents, station, tags)
SEED_MENU = [
    ("Pizze rosse", "Margherita", "San Marzano tomato, fior di latte, basil, olive oil", 850, "forno", "veg"),
    ("Pizze rosse", "Marinara", "San Marzano tomato, garlic, oregano, olive oil", 700, "forno", "veg"),
    ("Pizze rosse", "Diavola", "Tomato, fior di latte, spicy Neapolitan salami", 1050, "forno", "spicy"),
    ("Pizze rosse", "Capricciosa", "Tomato, fior di latte, ham, mushrooms, artichokes, olives", 1200, "forno", ""),
    ("Pizze rosse", "Bufalina", "Tomato, buffalo mozzarella DOP, basil", 1150, "forno", "veg"),
    ("Pizze bianche", "Quattro formaggi", "Fior di latte, gorgonzola, parmigiano, provola", 1150, "forno", "veg"),
    ("Pizze bianche", "Salsiccia e friarielli", "Smoked provola, sausage, Neapolitan broccoli rabe", 1250, "forno", ""),
    ("Pizze bianche", "Mortadella e pistacchio", "Fior di latte, mortadella, burrata, pistachio crumble", 1350, "forno", ""),
    ("Fritti", "Frittatina di pasta", "Fried bucatini with béchamel, peas and ham", 450, "cucina", ""),
    ("Fritti", "Montanara", "Fried pizza dough, tomato, parmigiano, basil", 500, "cucina", "veg"),
    ("Fritti", "Crocchè", "Neapolitan potato croquettes, two pieces", 400, "cucina", "veg"),
    ("Dolci", "Tiramisù", "House-made, mascarpone and coffee", 600, "cucina", "veg"),
    ("Dolci", "Babà al rum", "Neapolitan classic", 550, "cucina", "veg"),
    ("Bevande", "Acqua naturale", "0.75 l", 250, "bar", ""),
    ("Bevande", "Birra Peroni", "0.33 l", 400, "bar", ""),
    ("Bevande", "Coca-Cola", "0.33 l", 350, "bar", ""),
]

SEED_EXTRAS = [
    ("Buffalo mozzarella", 250),
    ("Burrata", 350),
    ("'Nduja", 150),
    ("Mushrooms", 100),
    ("Olives", 100),
    ("Extra basil", 0),
    ("Gluten-free dough", 250),
]


def database_path() -> str:
    return os.environ.get("COMANDA_DB", str(Path(__file__).resolve().parent.parent / "comanda.db"))


def connect(path: str | None = None) -> sqlite3.Connection:
    conn = sqlite3.connect(path or database_path())
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def transaction(path: str | None = None):
    """Open a connection, commit on success, roll back on error, always close."""
    conn = connect(path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(path: str | None = None) -> None:
    """Create tables and, on an empty database, the demo menu and staff accounts."""
    with transaction(path) as conn:
        current = conn.execute("PRAGMA user_version").fetchone()[0]
        for version, script in enumerate(MIGRATIONS[current:], start=current + 1):
            conn.executescript(script)
            conn.execute(f"PRAGMA user_version = {version}")
        if conn.execute("SELECT COUNT(*) FROM menu_items").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO menu_items (category, name, description, price_cents, station, tags, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [(c, n, d, p, st, t, i) for i, (c, n, d, p, st, t) in enumerate(SEED_MENU)],
            )
        if conn.execute("SELECT COUNT(*) FROM extras").fetchone()[0] == 0:
            conn.executemany("INSERT INTO extras (name, price_cents) VALUES (?, ?)", SEED_EXTRAS)
        if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
            password = os.environ.get("COMANDA_STAFF_PASSWORD", "comanda")
            conn.executemany(
                "INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)",
                [("admin", hash_password(password), "admin"), ("kitchen", hash_password(password), "kitchen")],
            )
