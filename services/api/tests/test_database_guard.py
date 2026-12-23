"""The tests must never run against a database that holds real data."""

from __future__ import annotations

import os
import subprocess

import pytest

from tests.conftest import is_test_database


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("postgresql+asyncpg://nosh:nosh_dev@localhost:5433/nosh_test", True),
        ("postgresql+psycopg2://nosh:nosh_dev@localhost:5432/nosh_test", True),
        ("postgresql+asyncpg://nosh:nosh_dev@localhost:5432/nosh_dev", False),
        ("postgresql+asyncpg://test:test@test/postgres", False),
        ("postgresql+asyncpg://nosh:nosh_dev@localhost:5432/latest", False),
        ("postgresql+asyncpg://nosh:nosh_dev@localhost:5432", False),
        ("", False),
    ],
)
def test_only_a_name_with_test_in_it_is_a_test_database(url: str, expected: bool) -> None:
    assert is_test_database(url) is expected


def test_pytest_refuses_another_database() -> None:
    # Port 1 and --collect-only: harmless even if the guard is gone.
    url = "postgresql+asyncpg://nosh:secret@localhost:1/nosh_dev"
    result = subprocess.run(
        ["uv", "run", "--frozen", "pytest", "tests/", "-q", "--collect-only"],
        capture_output=True,
        text=True,
        env={**os.environ, "DATABASE_URL": url},
    )
    output = result.stdout + result.stderr
    assert result.returncode == 4, output
    assert "does not name a test database" in output
    assert "secret" not in output
