"""A tiny in-memory sliding-window rate limiter.

Good enough for one API process. With several instances the counters would live
in Redis (INCR + EXPIRE), the interface would stay the same.
"""

import time
from collections import deque

from .errors import ApiError


class RateLimiter:
    def __init__(self, clock=time.monotonic):
        self._hits: dict[str, deque[float]] = {}
        self._clock = clock

    def hit(self, key: str, limit: int, window: float) -> None:
        """Record one request for `key`; raise 429 if there were `limit` already in the last `window` seconds."""
        now = self._clock()
        hits = self._hits.setdefault(key, deque())
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            retry = int(hits[0] + window - now) + 1
            raise ApiError(429, f"too many requests, try again in {retry} s", retry_after=retry)
        hits.append(now)
        if len(self._hits) > 10_000:  # forget idle keys so memory stays bounded
            self._hits = {k: v for k, v in self._hits.items() if v and v[-1] > now - window}
