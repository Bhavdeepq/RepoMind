FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2 AS base
COPY --from=ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_LINK_MODE=copy PYTHONPATH=/app/src PYTHONDONTWRITEBYTECODE=1 PATH="/app/.venv/bin:$PATH"
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY . .
RUN useradd --create-home app

FROM base AS test
RUN uv sync --frozen
USER app
CMD ["python","-m","pytest","-q","-p","no:cacheprovider"]

FROM base AS runtime
USER app
CMD ["uvicorn","repomind.main:create_app","--factory","--host","0.0.0.0","--no-access-log"]
