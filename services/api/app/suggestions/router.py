from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import CurrentUser
from app.core.database import get_db
from app.suggestions import dishes, schemas, service

router = APIRouter(tags=["suggestions"])


@router.post(
    "/suggestion-sessions",
    response_model=schemas.SessionResponse,
    status_code=201,
)
async def create_or_get_session(
    body: schemas.SessionCreateRequest,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> schemas.SessionResponse:
    location = (body.location.longitude, body.location.latitude) if body.location else None
    session = await service.get_or_create_session(
        db,
        current_user,
        body.meal_window_key,
        location=location,
        area=body.area,
        offering_id=body.offering_id,
        repick=body.repick,
    )
    result = await service.session_to_response(db, session)
    return result  # type: ignore[return-value]


@router.get("/areas", response_model=schemas.AreasResponse)
async def list_areas(
    current_user: CurrentUser, db: AsyncSession = Depends(get_db)
) -> schemas.AreasResponse:
    """The areas with at least one dish for lunch."""
    return schemas.AreasResponse(areas=await dishes.list_areas(db))


@router.post("/suggestion-options", response_model=schemas.OptionsResponse)
async def list_options(
    body: schemas.OptionsRequest, current_user: CurrentUser, db: AsyncSession = Depends(get_db)
) -> schemas.OptionsResponse:
    """What the next dish pick could be, best first.  Reads only."""
    return await service.list_options(
        db,
        current_user,
        body.meal_window_key,
        body.area,
        nearby=body.nearby,
        after_another=body.after_another,
        repick=body.repick,
        price_limit_cents=body.price_limit_cents,
    )


@router.get(
    "/suggestion-sessions/{session_id}",
    response_model=schemas.SessionResponse,
)
async def get_session(
    session_id: uuid.UUID,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> schemas.SessionResponse:
    session = await service.get_session(db, session_id, current_user)
    result = await service.session_to_response(db, session)
    return result  # type: ignore[return-value]


@router.post(
    "/suggestion-sessions/{session_id}/price-raise",
    response_model=schemas.SessionResponse,
)
async def raise_price_limit(
    session_id: uuid.UUID,
    body: schemas.PriceRaiseRequest,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> schemas.SessionResponse:
    """Allow a higher price for this meal only, and look again if there is no pick."""
    session = await service.raise_price_limit(
        db, session_id, current_user, body.price_limit_cents, offering_id=body.offering_id
    )
    result = await service.session_to_response(db, session)
    return result  # type: ignore[return-value]


@router.post(
    "/proposals/{proposal_id}/responses",
    response_model=schemas.ResponseResult,
    status_code=201,
    responses={
        409: {
            "description": (
                "`proposal_stale`: the dish can no longer be eaten there. Repeat "
                "POST /v1/suggestion-sessions to get its replacement. "
                "`conflict`: already answered differently."
            )
        }
    },
)
async def respond_to_proposal(
    proposal_id: uuid.UUID,
    body: schemas.ResponseRequest,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> schemas.ResponseResult:
    outcome = await service.record_response(
        db,
        proposal_id,
        current_user,
        body.response,
        body.client_event_id,
        offering_id=body.offering_id,
    )
    return schemas.ResponseResult(
        response=outcome.response.response,
        session_state=outcome.session_state,
        next_proposal=outcome.next_proposal,
        no_candidates=outcome.no_candidates,
    )
