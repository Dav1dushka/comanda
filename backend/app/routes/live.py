"""GET /api/events (Server-Sent Events) and GET /api/health."""

import asyncio

from starlette.requests import Request
from starlette.responses import JSONResponse, StreamingResponse

from .. import db
from ..events import broker


async def events(request: Request):
    queue = broker.subscribe()

    async def stream():
        try:
            yield "retry: 2000\n\n"
            while True:
                try:
                    message = await asyncio.wait_for(queue.get(), timeout=15)
                    yield f"data: {message}\n\n"
                except TimeoutError:
                    yield ": ping\n\n"  # keeps proxies from closing an idle connection
                if await request.is_disconnected():
                    break
        finally:
            broker.unsubscribe(queue)

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


async def health(request: Request):
    """For Docker and load balancers: is the process up and can it read the database?"""
    try:
        with db.transaction() as conn:
            conn.execute("SELECT 1").fetchone()
    except Exception:
        return JSONResponse({"ok": False, "database": "unreachable"}, status_code=503)
    return JSONResponse({"ok": True, "schema": db.SCHEMA_VERSION, "live_screens": broker.listeners})
