import logging
import uuid
from contextlib import asynccontextmanager
from threading import Event, Thread

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException

from repomind.api.auth import router
from repomind.api.public import desktop, personal
from repomind.api.public import router as public_router
from repomind.github.client import GitHub
from repomind.jobs.indexer import serve
from repomind.settings import Settings
from repomind.storage.db import ready


def create_app(settings: Settings | None = None, transport=None):
    cfg = settings or Settings()
    engine = create_engine(
        cfg.database_url.get_secret_value(),
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 4},
    )
    github = GitHub(cfg, transport)

    @asynccontextmanager
    async def lifespan(_app):
        stop = Event()
        worker = None
        if cfg.local_public_index and cfg.index_worker:
            worker = Thread(target=serve, args=(engine, stop), daemon=True, name="index-worker")
            worker.start()
        try:
            yield
        finally:
            stop.set()
            if worker:
                worker.join(timeout=2)
            github.http.close()
            engine.dispose()

    app = FastAPI(
        title="RepoMind",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url="/api/v1/openapi.json",
    )
    app.state.config, app.state.engine, app.state.github = cfg, engine, github
    app.include_router(router, prefix="/api/v1")
    if cfg.local_public_index:
        app.include_router(public_router, prefix="/api/v1/public", dependencies=[Depends(desktop)])
        app.include_router(
            public_router, prefix="/api/v1/workspace", dependencies=[Depends(personal)]
        )

    @app.middleware("http")
    async def headers(request: Request, call_next):
        request.state.request_id = uuid.uuid4().hex
        response = await call_next(request)
        response.headers.update(
            {
                "Cache-Control": "private, no-store",
                "X-Request-ID": request.state.request_id,
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
            }
        )
        return response

    @app.exception_handler(SQLAlchemyError)
    @app.exception_handler(RequestValidationError)
    @app.exception_handler(HTTPException)
    async def problem(request, exc):
        if isinstance(exc, HTTPException):
            status, detail = exc.status_code, exc.detail
        elif isinstance(exc, RequestValidationError):
            status, detail = 422, "Invalid input"
        else:
            status, detail = 503, "Database unavailable"
            logging.error(
                "db_error request_id=%s type=%s", request.state.request_id, type(exc).__name__
            )
        return JSONResponse(
            {
                "status": status,
                "code": f"HTTP_{status}",
                "detail": detail,
                "requestId": request.state.request_id,
            },
            status_code=status,
            headers=getattr(exc, "headers", None),
            media_type="application/problem+json",
        )

    @app.get("/api/v1/health/live")
    def live():
        flags = {}
        if cfg.local_public_index:
            flags["localPublicIndex"] = True
        if cfg.google_client_id:
            flags["googleConfigured"] = True
        return {
            "status": "ok",
            "githubConfigured": bool(cfg.github_client_id),
            **flags,
        }

    @app.get("/internal/ready")
    def readiness():
        if not ready(engine):
            raise HTTPException(503, "Check migration and database role")
        return {"status": "ready"}

    return app
