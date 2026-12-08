"""POST /api/auth/login: staff sign in and get a JWT for one shift."""

from starlette.requests import Request
from starlette.responses import JSONResponse

from .. import db
from ..auth import create_token, verify_password
from ..errors import ApiError, parse
from ..schemas import LoginIn


async def login(request: Request):
    body = await parse(request, LoginIn)
    # 5 attempts a minute per address and username: slows down password guessing
    request.app.state.limits.hit(f"login:{client_ip(request)}:{body.username}", limit=5, window=60)
    with db.transaction() as conn:
        user = conn.execute("SELECT * FROM users WHERE username = ?", (body.username,)).fetchone()
    if not user or not verify_password(body.password, user["password_hash"]):
        raise ApiError(401, "wrong username or password")
    return JSONResponse({"token": create_token(user["username"], user["role"]), "username": user["username"], "role": user["role"]})


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"
