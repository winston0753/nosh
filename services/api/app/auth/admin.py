"""Deletes sign-in identities through the Supabase Auth admin API (D061).

Server only.  The key can act on every account, so it is read from settings,
sent only to Supabase Auth, and never logged, returned or given to the app.
"""

from __future__ import annotations

import logging
import uuid
from typing import Annotated, Protocol

import httpx
from fastapi import Depends

from app.config import get_settings
from app.core.errors import NoshError

logger = logging.getLogger(__name__)

_TIMEOUT_SECONDS = 10.0


class IdentityDeletionError(Exception):
    """The identity may still exist: the request failed or its result is unknown."""


class IdentityAdminUnavailableError(Exception):
    """The admin API cannot be used now, so a deletion must not start."""


class IdentityAdmin(Protocol):
    async def check_access(self, user_id: uuid.UUID) -> None:
        """Confirm, without changing anything, that identities can be deleted.

        Succeeds if this identity is already gone.  Raises
        IdentityAdminUnavailableError when access is not confirmed.
        """
        ...

    async def delete_identity(self, user_id: uuid.UUID) -> bool:
        """Delete the sign-in identity.  Succeeds if it is already gone.

        Returns False if Supabase does not know it: it was deleted before, or this is
        another project.  Raises IdentityDeletionError when deletion is not confirmed.
        """
        ...


class SupabaseIdentityAdmin:
    def __init__(
        self,
        supabase_url: str,
        service_role_key: str,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        # Sending any other key fails with an error that quotes it.
        if not _is_sendable(service_role_key):
            raise account_deletion_unavailable()
        self._users_url = f"{supabase_url}/auth/v1/admin/users"
        self._headers = {
            "apikey": service_role_key,
            "Authorization": f"Bearer {service_role_key}",
        }
        self._transport = transport

    async def check_access(self, user_id: uuid.UUID) -> None:
        try:
            async with httpx.AsyncClient(
                transport=self._transport, timeout=_TIMEOUT_SECONDS
            ) as http:
                response = await http.get(f"{self._users_url}/{user_id}", headers=self._headers)
        except (httpx.HTTPError, httpx.InvalidURL) as exc:
            logger.warning("Identity admin check failed: %s", type(exc).__name__)
            raise IdentityAdminUnavailableError from exc

        if response.is_success or _is_user_not_found(response):
            return
        logger.warning("Identity admin check failed: HTTP %d", response.status_code)
        raise IdentityAdminUnavailableError

    async def delete_identity(self, user_id: uuid.UUID) -> bool:
        try:
            async with httpx.AsyncClient(
                transport=self._transport, timeout=_TIMEOUT_SECONDS
            ) as http:
                # A soft delete would keep the row, so ask for a real one.
                response = await http.request(
                    "DELETE",
                    f"{self._users_url}/{user_id}",
                    headers=self._headers,
                    json={"should_soft_delete": False},
                )
        except httpx.HTTPError as exc:
            logger.warning("Identity deletion failed: %s", type(exc).__name__)
            raise IdentityDeletionError from exc

        if response.is_success:
            return True
        if _is_user_not_found(response):
            return False
        logger.warning("Identity deletion failed: HTTP %d", response.status_code)
        raise IdentityDeletionError


def account_deletion_unavailable() -> NoshError:
    return NoshError(
        code="account_deletion_unavailable",
        message="Account deletion is not available on this server. Nothing was deleted.",
        status_code=503,
    )


def _is_sendable(key: str) -> bool:
    """Whether the key can go in an HTTP header: printable ASCII without spaces."""
    return key.isascii() and key.isprintable() and " " not in key


def _is_user_not_found(response: httpx.Response) -> bool:
    """Tell "already deleted" from a 404 caused by, say, a wrong URL."""
    if response.status_code != 404:
        return False
    try:
        body = response.json()
    except ValueError:
        return False
    # Supabase Auth names the code "error_code", or "code" in its newer format.
    return isinstance(body, dict) and "user_not_found" in (
        body.get("error_code"),
        body.get("code"),
    )


def get_identity_admin() -> IdentityAdmin:
    """Fail closed: without a usable credential, account deletion does not start.

    Refused in local-dev mode even with a key set, because there any caller can
    claim any user ID.
    """
    settings = get_settings()
    key = settings.supabase_service_role_key.get_secret_value().strip()
    if settings.auth_local_dev or not key or not settings.normalised_supabase_url:
        raise account_deletion_unavailable()
    return SupabaseIdentityAdmin(settings.normalised_supabase_url, key)


IdentityAdminDep = Annotated[IdentityAdmin, Depends(get_identity_admin)]
