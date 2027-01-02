"""Tests for the Supabase identity deletion client — no network.

Only the last test, on database errors, needs a database (integration).
"""

from __future__ import annotations

import json
import traceback
import uuid
from typing import Any

import httpx
import pytest

from app.auth.admin import (
    IdentityAdminUnavailableError,
    IdentityDeletionError,
    SupabaseIdentityAdmin,
    get_identity_admin,
)
from app.core.errors import NoshError

_KEY = "test-service-role-key"
_URL = "https://example.supabase.co"
_USER_ID = uuid.UUID("aaaaaaaa-0000-0000-0000-000000000001")


def _admin(handler: Any) -> SupabaseIdentityAdmin:
    return SupabaseIdentityAdmin(_URL, _KEY, transport=httpx.MockTransport(handler))


async def test_sends_a_hard_delete_for_exactly_this_user() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={})

    assert await _admin(handler).delete_identity(_USER_ID) is True

    (request,) = seen
    assert request.method == "DELETE"
    assert str(request.url) == f"{_URL}/auth/v1/admin/users/{_USER_ID}"
    assert request.headers["apikey"] == _KEY
    assert request.headers["authorization"] == f"Bearer {_KEY}"
    assert json.loads(request.content) == {"should_soft_delete": False}


@pytest.mark.parametrize("field", ["error_code", "code"])
async def test_identity_already_gone_is_success(field: str) -> None:
    admin = _admin(lambda _: httpx.Response(404, json={field: "user_not_found"}))
    assert await admin.delete_identity(_USER_ID) is False


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(401, json={"error_code": "no_authorization"}),
        httpx.Response(403, json={"error_code": "not_admin"}),
        httpx.Response(429),
        httpx.Response(500, json={"error_code": "unexpected_failure"}),
        # A 404 that does not say the user is missing, such as a wrong URL.
        httpx.Response(404, text="Not found"),
        httpx.Response(404, json=["user_not_found"]),
        httpx.Response(302, headers={"location": "https://example.com"}),
    ],
)
async def test_other_answers_are_failures_and_log_no_secret(
    response: httpx.Response, caplog: pytest.LogCaptureFixture
) -> None:
    with pytest.raises(IdentityDeletionError):
        await _admin(lambda _: response).delete_identity(_USER_ID)
    assert f"HTTP {response.status_code}" in caplog.text
    assert _KEY not in caplog.text


async def test_unreachable_auth_service_is_a_failure() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(IdentityDeletionError):
        await _admin(handler).delete_identity(_USER_ID)


async def test_access_check_only_reads_this_user() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"id": str(_USER_ID)})

    await _admin(handler).check_access(_USER_ID)

    (request,) = seen
    assert request.method == "GET"
    assert str(request.url) == f"{_URL}/auth/v1/admin/users/{_USER_ID}"
    assert request.headers["apikey"] == _KEY
    assert request.headers["authorization"] == f"Bearer {_KEY}"


@pytest.mark.parametrize("field", ["error_code", "code"])
async def test_access_check_accepts_an_identity_already_gone(field: str) -> None:
    await _admin(lambda _: httpx.Response(404, json={field: "user_not_found"})).check_access(
        _USER_ID
    )


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(401, json={"error_code": "no_authorization"}),
        httpx.Response(403, json={"error_code": "not_admin"}),
        httpx.Response(429),
        httpx.Response(500, json={"error_code": "unexpected_failure"}),
        httpx.Response(404, text="Not found"),
        httpx.Response(302, headers={"location": "https://example.com"}),
    ],
)
async def test_access_check_refuses_any_other_answer(
    response: httpx.Response, caplog: pytest.LogCaptureFixture
) -> None:
    with pytest.raises(IdentityAdminUnavailableError):
        await _admin(lambda _: response).check_access(_USER_ID)
    assert f"HTTP {response.status_code}" in caplog.text
    assert _KEY not in caplog.text


async def test_access_check_refuses_when_auth_service_is_unreachable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down", request=request)

    with pytest.raises(IdentityAdminUnavailableError):
        await _admin(handler).check_access(_USER_ID)


async def test_access_check_refuses_an_invalid_supabase_url() -> None:
    admin = SupabaseIdentityAdmin("https://example.supabase.co:port", _KEY)
    with pytest.raises(IdentityAdminUnavailableError):
        await admin.check_access(_USER_ID)


@pytest.fixture
def settings_env(monkeypatch: pytest.MonkeyPatch) -> Any:
    from app.config import get_settings

    def apply(**env: str) -> None:
        for name, value in env.items():
            monkeypatch.setenv(name, value)
        get_settings.cache_clear()

    yield apply
    monkeypatch.undo()
    get_settings.cache_clear()


@pytest.mark.parametrize(
    ("key", "url", "local_dev"),
    [
        ("", _URL, "false"),
        ("   ", _URL, "false"),
        (_KEY, "", "false"),
        # Local-dev callers can claim any user ID, so a real key must not be used.
        (_KEY, _URL, "true"),
    ],
)
def test_fails_closed_without_a_usable_credential(
    settings_env: Any, key: str, url: str, local_dev: str
) -> None:
    settings_env(SUPABASE_SERVICE_ROLE_KEY=key, SUPABASE_URL=url, AUTH_LOCAL_DEV=local_dev)
    with pytest.raises(NoshError) as exc:
        get_identity_admin()
    assert (exc.value.status_code, exc.value.code) == (503, "account_deletion_unavailable")


@pytest.mark.parametrize("bad", ["\u2019", "\u00e9", "\n", " ", "\x00"])
def test_a_key_that_cannot_be_sent_is_refused_without_showing_it(bad: str) -> None:
    """Sending it would raise an error that quotes the key."""
    key = f"secret-start{bad}secret-end"
    with pytest.raises(NoshError) as exc:
        SupabaseIdentityAdmin(_URL, key)
    assert (exc.value.status_code, exc.value.code) == (503, "account_deletion_unavailable")
    assert exc.value.__cause__ is None and exc.value.__context__ is None
    assert "secret-" not in repr(exc.value) + str(exc.value)


def test_a_non_ascii_key_in_the_settings_is_refused(settings_env: Any) -> None:
    settings_env(
        SUPABASE_SERVICE_ROLE_KEY="caf\u00e9-key", SUPABASE_URL=_URL, AUTH_LOCAL_DEV="false"
    )
    with pytest.raises(NoshError) as exc:
        get_identity_admin()
    assert (exc.value.status_code, exc.value.code) == (503, "account_deletion_unavailable")


def test_configured_server_gets_the_supabase_client(settings_env: Any) -> None:
    settings_env(SUPABASE_SERVICE_ROLE_KEY=_KEY, SUPABASE_URL=_URL, AUTH_LOCAL_DEV="false")
    assert isinstance(get_identity_admin(), SupabaseIdentityAdmin)


def test_the_key_is_hidden_when_settings_are_printed(settings_env: Any) -> None:
    from app.config import get_settings

    settings_env(SUPABASE_SERVICE_ROLE_KEY=_KEY)
    assert _KEY not in repr(get_settings())


@pytest.mark.integration
async def test_database_errors_do_not_carry_parameters() -> None:
    """Query parameters can hold a user's coordinates (D061)."""
    from sqlalchemy import text
    from sqlalchemy.exc import DBAPIError
    from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

    from app.core.database import _make_engine
    from tests.conftest import DB_URL

    async def error_text(engine: AsyncEngine) -> str:
        try:
            async with engine.connect() as conn:
                with pytest.raises(DBAPIError) as exc:
                    await conn.execute(
                        text("SELECT ST_GeogFromText(:point), 1 / 0"),
                        {"point": "SRID=4326;POINT(-12.345678 65.432109)"},
                    )
            return "".join(traceback.format_exception(exc.value))
        finally:
            await engine.dispose()

    # Without the setting, this same failure does show the value.
    assert "65.432109" in await error_text(create_async_engine(DB_URL))

    shown = await error_text(_make_engine(DB_URL))
    assert "division by zero" in shown
    assert "65.432109" not in shown
