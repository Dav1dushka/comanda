"""In-process event broker for Server-Sent Events.

Each connected browser gets its own queue. Events carry only a type and an id
(never order contents), so the public stream leaks nothing: clients refetch
what they are allowed to see through the normal, authorised endpoints.
"""

import asyncio
import json


class Broker:
    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue] = set()

    def subscribe(self) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue) -> None:
        self._subscribers.discard(queue)

    def publish(self, event_type: str, **data) -> None:
        message = json.dumps({"type": event_type, **data})
        for queue in list(self._subscribers):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:  # a stuck client must not block everyone else
                self._subscribers.discard(queue)

    @property
    def listeners(self) -> int:
        return len(self._subscribers)


broker = Broker()  # one per process; with several API instances this becomes Redis pub/sub
