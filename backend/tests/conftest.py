import os
import tempfile

import pytest

# point the app at a throwaway database before it is imported
os.environ["COMANDA_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["COMANDA_SECRET"] = "test-secret-at-least-32-bytes-long!!"

from starlette.testclient import TestClient  # noqa: E402

from app import db  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("COMANDA_DB", str(tmp_path / "comanda.db"))
    with TestClient(create_app()) as c:
        yield c


def login(client, username: str) -> dict:
    r = client.post("/api/auth/login", json={"username": username, "password": "comanda"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture()
def admin(client):
    return login(client, "admin")


@pytest.fixture()
def kitchen(client):
    return login(client, "kitchen")


@pytest.fixture()
def extras(client):
    return {e["name"]: e for e in client.get("/api/menu").json()["extras"]}


@pytest.fixture()
def menu(client):
    return {item["name"]: item for item in client.get("/api/menu").json()["items"]}


__all__ = ["db"]
