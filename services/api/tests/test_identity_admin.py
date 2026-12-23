"""Unit tests for the Supabase identity deletion client — no network, no database."""

from __future__ import annotations

import json
import uuid
from typing import Any

import httpx
import pytest

from app.auth.admin import IdentityDeletionError, SupabaseIdentityAdmin, get_identity_admin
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

    await _admin(handler).delete_identity(_USER_ID)

    (request,) = seen
    assert request.method == "DELETE"
    assert str(request.url) == f"{_URL}/auth/v1/admin/users/{_USER_ID}"
    assert request.headers["apikey"] == _KEY
    assert request.headers["authorization"] == f"Bearer {_KEY}"
    assert json.loads(request.content) == {"should_soft_delete": False}


@pytest.mark.parametrize("field", ["error_code", "code"])
async def test_identity_already_gone_is_success(field: str) -> None:
    await _admin(lambda _: httpx.Response(404, json={field: "user_not_found"})).delete_identity(
        _USER_ID
    )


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


def test_configured_server_gets_the_supabase_client(settings_env: Any) -> None:
    settings_env(SUPABASE_SERVICE_ROLE_KEY=_KEY, SUPABASE_URL=_URL, AUTH_LOCAL_DEV="false")
    assert isinstance(get_identity_admin(), SupabaseIdentityAdmin)


def test_the_key_is_hidden_when_settings_are_printed(settings_env: Any) -> None:
    from app.config import get_settings

    settings_env(SUPABASE_SERVICE_ROLE_KEY=_KEY)
    assert _KEY not in repr(get_settings())


async def test_database_errors_do_not_carry_parameters() -> None:
    """Query parameters can hold a user's coordinates (D061)."""
    from app.core.database import _make_engine

    engine = _make_engine("postgresql+asyncpg://nosh:x@localhost:1/nosh_test")
    assert engine.sync_engine.hide_parameters is True
    await engine.dispose()
