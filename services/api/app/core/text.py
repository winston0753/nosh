from __future__ import annotations

from typing import Final

# PostgreSQL text cannot hold a NUL character: it must be refused as bad input, or
# the query fails.  A pattern for the request strings that reach the database.
NO_NUL: Final = r"^[^\x00]*$"
