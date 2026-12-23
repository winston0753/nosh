from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.admin import IdentityAdminDep
from app.auth.dependencies import CurrentUser
from app.core.database import get_db
from app.users import schemas, service

router = APIRouter(prefix="/me", tags=["users"])


@router.get("", response_model=schemas.ProfileResponse)
async def get_me(
    current_user: CurrentUser, db: AsyncSession = Depends(get_db)
) -> schemas.ProfileResponse:
    profile = await service.get_or_create_profile(db, current_user)
    return schemas.ProfileResponse.model_validate(profile)


@router.delete("/product-data", status_code=204)
async def delete_my_product_data(
    current_user: CurrentUser, db: AsyncSession = Depends(get_db)
) -> None:
    """Delete all Nosh product data owned by the current user.

    This endpoint removes: suggestion sessions (cascades to proposals and
    responses), the meal schedule, visits, notification deliveries, place
    states, device tokens, and the Nosh profile row.

    It does NOT delete the sign-in identity; DELETE /v1/me/account does.  The
    user can still sign in and gets a fresh profile on next access.
    """
    await service.delete_product_data(db, current_user)


@router.delete(
    "/account",
    status_code=204,
    responses={
        502: {
            "description": (
                "`identity_deletion_failed`: product data is deleted but the sign-in identity "
                "may remain. Repeat the request to finish."
            )
        },
        503: {
            "description": (
                "`account_deletion_unavailable`: the server cannot delete identities now "
                "(no usable key, or Supabase Auth did not confirm it). Nothing was deleted."
            )
        },
    },
)
async def delete_my_account(
    current_user: CurrentUser,
    identity_admin: IdentityAdminDep,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete the current user's product data and their sign-in identity.

    Idempotent: repeating it, also after a partial failure, finishes the job and
    returns 204.
    """
    await service.delete_account(db, current_user, identity_admin)
