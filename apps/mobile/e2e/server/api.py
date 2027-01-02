"""The real API, with one change: it takes the time from the page that calls it.

The tests stop the browser's clock at a lunch of their choice (e2e/support/clock.ts). The server asks its own clock
whether that lunch is today and what is open now, so every request carries the page's time in `X-E2E-Now`, in
milliseconds since 1970. Without the header it is the real time. Times that PostgreSQL writes itself (`now()`) stay real.

Run by local-api.sh as `uvicorn api:app`. Nothing under services/api knows about this file.
"""

import sys
from contextvars import ContextVar
from datetime import UTC, datetime

from app.main import app as nosh

page_time: ContextVar[datetime | None] = ContextVar("page_time", default=None)


class PageClock(datetime):
    @classmethod
    def now(cls, tz=None):
        at = page_time.get()
        return datetime.now(tz) if at is None else at.astimezone(tz)


# Who reads the clock while answering a request. Each has `from datetime import datetime`.
for name in ("app.places.service", "app.suggestions.dishes", "app.suggestions.service", "app.visits.service"):
    assert sys.modules[name].datetime is datetime, name
    sys.modules[name].datetime = PageClock


async def app(scope, receive, send):
    at = dict(scope.get("headers") or []).get(b"x-e2e-now") if scope["type"] == "http" else None
    token = page_time.set(datetime.fromtimestamp(int(at) / 1000, UTC) if at else None)
    try:
        await nosh(scope, receive, send)
    finally:
        page_time.reset(token)
