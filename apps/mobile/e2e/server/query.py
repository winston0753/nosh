"""One question to a throwaway database of the browser tests, for e2e/support/serverMode.ts.

Reads {"sql": ..., "args": [...], "database": ..., "write": false} from standard input and prints the rows as JSON.
Every question is read-only, except in a database whose name ends in `_retention`, which one spec file has for itself.
"""

import asyncio
import json
import os
import sys

import asyncpg
from sqlalchemy.engine import make_url


async def main() -> None:
    asked = json.load(sys.stdin)
    url = make_url(os.environ.get("E2E_DATABASE_URL", "postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_test_e2e"))
    database = asked.get("database") or url.database
    if url.host not in ("localhost", "127.0.0.1", "::1") or not {"test", "e2e"} <= set(database.split("_")):
        sys.exit(f"Refused: {database} on {url.host} is not a throwaway database.")
    write = bool(asked.get("write"))
    if write and not database.endswith("_retention"):
        sys.exit("Refused: the shared test database is only read.")
    conn = await asyncpg.connect(
        host=url.host, port=url.port or 5432, user=url.username, password=url.password, database=database,
        server_settings={} if write else {"default_transaction_read_only": "on"},
    )  # fmt: skip
    try:
        if write:
            print(json.dumps(await conn.execute(asked["sql"], *asked["args"])))
            return
        rows = await conn.fetchval(f"SELECT coalesce(json_agg(r), '[]')::text FROM ({asked['sql']}) r", *asked["args"])
        print(rows)
    finally:
        await conn.close()


asyncio.run(main())
