from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.config import get_settings

# Supabase's session pooler allows about 15 connections in all on the smallest
# plans.  At most 5 per server leaves room for a second server during a deploy,
# the migration step and the owner's jobs.
POOL_SIZE = 5


class Base(DeclarativeBase):
    pass


def _make_engine(url: str | None = None) -> AsyncEngine:
    settings = get_settings()
    db_url = url or settings.async_database_url
    # Database errors reach the log with their query.  Its parameters can hold a
    # user's coordinates, so keep them out.
    return create_async_engine(
        db_url,
        echo=False,
        pool_pre_ping=True,
        pool_size=POOL_SIZE,
        max_overflow=0,
        hide_parameters=True,
    )


_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def get_engine() -> AsyncEngine:
    global _engine
    if _engine is None:
        _engine = _make_engine()
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    global _session_factory
    if _session_factory is None:
        _session_factory = async_sessionmaker(
            get_engine(), class_=AsyncSession, expire_on_commit=False
        )
    return _session_factory


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    factory = get_session_factory()
    async with factory() as session:
        yield session
