# The Nosh API as a standard container (D012): nothing here is specific to a host.
# Build from this folder: docker build -t nosh-api .
#
# jobs/ is left out on purpose. The owner runs jobs from their own machine, and
# nothing in app/ or alembic/ imports them.

FROM python:3.12-slim-bookworm AS build
COPY --from=docker.io/astral/uv:0.11.32 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /srv
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-cache

FROM python:3.12-slim-bookworm
RUN useradd --system --uid 10001 --create-home nosh
WORKDIR /srv
COPY --from=build /srv/.venv ./.venv
COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app
RUN python -m compileall -q app alembic
ENV PATH=/srv/.venv/bin:$PATH PYTHONUNBUFFERED=1
USER nosh
EXPOSE 8080
# The host's proxy ends TLS, so trust its forwarded headers. Without them,
# redirects would point at http://. The app uses the client address for nothing.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--forwarded-allow-ips", "*", "--no-server-header"]
