"""Errors, body parsing and role checks shared by every route."""

from pydantic import BaseModel, ValidationError
from starlette.requests import Request
from starlette.responses import JSONResponse

from .auth import decode_token


class ApiError(Exception):
    """Raised anywhere in a route; turned into {"error": message} with this status."""

    def __init__(self, status: int, message: str, retry_after: int | None = None):
        self.status, self.message, self.retry_after = status, message, retry_after


async def parse(request: Request, model: type[BaseModel]):
    try:
        return model.model_validate(await request.json())
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"]) or "body"
        raise ApiError(422, f"{where}: {first['msg']}") from None
    except ValueError:
        raise ApiError(400, "body must be JSON") from None


def require(request: Request, *roles: str) -> dict:
    header = request.headers.get("authorization", "")
    claims = decode_token(header[7:]) if header.lower().startswith("bearer ") else None
    if not claims:
        raise ApiError(401, "login required")
    if claims["role"] not in roles:
        raise ApiError(403, "not allowed for your role")
    return claims


async def api_error(request: Request, exc: ApiError):
    headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after else None
    return JSONResponse({"error": exc.message}, status_code=exc.status, headers=headers)
