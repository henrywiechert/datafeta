# Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
"""Main FastAPI application."""
import os
import shutil
import tempfile
import logging # Import logging
import json
from pathlib import Path
from datetime import datetime, timezone
from fastapi import FastAPI, Request, status
from fastapi.staticfiles import StaticFiles
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from .routers import app_config, connection, demo, metadata, query, relationships, kaggle, huggingface, influxdb, snapshot
from .config import snapshot_storage_dir
# Import custom exceptions
from .exceptions import (
    AppException, InvalidInputError, DataSourceConnectionError,
    QueryGenerationError, QueryExecutionError, FileProcessingError,
    error_payload,
)

# --- Logging Configuration --- #
log_level_name = os.environ.get("LOG_LEVEL", "INFO").upper()
log_level = getattr(logging, log_level_name, logging.INFO)

# Configure logging to both file and console.
# LOG_FILE lets desktop/packaged runs write outside the (possibly read-only) install dir.
log_file = Path(os.environ["LOG_FILE"]) if os.environ.get("LOG_FILE") else Path(__file__).parent / "backend.log"
try:
    log_file.parent.mkdir(parents=True, exist_ok=True)
except OSError:
    pass
logging.basicConfig(
    level=log_level,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    handlers=[
        logging.FileHandler(log_file),
        logging.StreamHandler()
    ]
)

logger = logging.getLogger(__name__) # Get logger for this module
logger.info(f"Logging configured with level: {logging.getLevelName(log_level)}")
logger.info(f"Logging to file: {log_file}")

# Load version info
VERSION_INFO = None
version_file = Path(__file__).parent / 'version.json'
if version_file.exists():
    with open(version_file, 'r') as f:
        VERSION_INFO = json.load(f)
else:
    VERSION_INFO = {
        'version': 'debug',
        'gitHash': None,
        'gitTag': None,
        'buildDate': datetime.now(timezone.utc).isoformat()
    }
logger.info(f"Backend version: {VERSION_INFO['version']}")

app = FastAPI(
    title="Data Analytics Platform API",
    description="API for connecting to data sources and exploring data.",
    version="0.1.0",
)

# CORS configuration
# "Failed to fetch" during CSV connect when using the all-in-one Docker image was caused by the
# frontend making requests from origin http://localhost:8000 while only http://localhost and
# http://localhost:3000 were allowed. FastAPI's CORS requires exact scheme+host+port matches.
# We now:
#  1. Support an environment variable CORS_ALLOW_ORIGINS (comma-separated) for overrides.
#  2. Provide sensible development defaults including explicit port variants.
cors_origins_env = os.environ.get("CORS_ALLOW_ORIGINS")
if cors_origins_env:
    origins = [o.strip() for o in cors_origins_env.split(",") if o.strip()]
else:
    origins = [
        "http://localhost",           # (rarely matched unless no port in Origin)
        "http://localhost:3000",      # CRA dev server
        "http://localhost:8000",      # All-in-one container serving both frontend+backend
        "http://127.0.0.1:3000",
        "http://127.0.0.1:8000",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],  # Allow all methods (GET, POST, etc.)
    allow_headers=["*"],  # Allow all headers
)
logger.info(f"CORS configured for origins: {origins}")

# Mount all routers with /api/v1/data prefix for backward compatibility
app.include_router(connection.router, prefix="/api/v1/data", tags=["connection"])
app.include_router(metadata.router, prefix="/api/v1/data", tags=["metadata"])
app.include_router(query.router, prefix="/api/v1/data", tags=["query"])
app.include_router(relationships.router, prefix="/api/v1/data", tags=["relationships"])
app.include_router(kaggle.router, prefix="/api/v1/data/kaggle", tags=["kaggle"])
app.include_router(huggingface.router, prefix="/api/v1/data/huggingface", tags=["huggingface"])
app.include_router(influxdb.router, prefix="/api/v1/data/influxdb", tags=["influxdb"])
app.include_router(snapshot.router, prefix="/api/v1", tags=["snapshots"])
app.include_router(app_config.router, prefix="/api/v1", tags=["app-config"])
app.include_router(demo.router, prefix="/api/v1", tags=["demo"])

# Lightweight informational endpoints to avoid confusing 404s when users hit version or data roots directly
@app.get("/api/v1", include_in_schema=False)
def api_version_root():
    return {"message": "Data Slicer API root", "version": app.version, "data_endpoints": "/api/v1/data/*"}

@app.get("/api/v1/data", include_in_schema=False)
def api_data_root():
    return {"message": "Data endpoints root. See /docs for full schema.", "examples": ["POST /api/v1/data/connect", "GET /api/v1/data/tables"]}

@app.get("/api/v1/health", include_in_schema=False)
def health():
    """Liveness check used by deploy scripts to verify the container is up."""
    return {"status": "ok", "version": VERSION_INFO.get("version", "unknown")}

@app.get("/api/version")
def get_version():
    """Return version information."""
    return VERSION_INFO

@app.on_event("startup")
def startup_event():
    """Initialize application-scoped directories."""
    # Upload root directory: env override for desktop/packaged runs, else a temp dir.
    try:
        upload_root_dir = os.environ.get("UPLOAD_ROOT_DIR")
        if upload_root_dir:
            os.makedirs(upload_root_dir, exist_ok=True)
        else:
            upload_root_dir = tempfile.mkdtemp(prefix="datafeta_csv_")
        app.state.upload_root_dir = upload_root_dir
        logger.info(f"Created upload root directory: {upload_root_dir}")
    except Exception:
        logger.exception("Failed to create upload root directory")
        raise
    
    # Snapshot storage directory (persistent)
    try:
        from backend.services.snapshot_service import SnapshotService
        snapshot_service = SnapshotService(storage_dir=snapshot_storage_dir())
        snapshot_service.ensure_storage_dir()
        logger.info(f"Snapshot storage directory ready: {snapshot_service.storage_dir}")
    except Exception:
        logger.exception("Failed to initialize snapshot storage directory")
        # Non-fatal: continue startup even if snapshots aren't available

# FRONTEND_STATIC_DIR / DOCS_STATIC_DIR let the desktop app point at bundled assets.
FRONTEND_BUILD_DIR = os.path.abspath(
    os.environ.get("FRONTEND_STATIC_DIR")
    or os.path.join(os.path.dirname(__file__), "static")
)
DOCS_BUILD_DIR = os.path.abspath(
    os.environ.get("DOCS_STATIC_DIR")
    or os.path.join(os.path.dirname(__file__), "..", "site")
)

# If the user manual has been built, serve it at /help (must be mounted before the SPA frontend at /)
if os.path.isdir(DOCS_BUILD_DIR):
    logger.info(f"Serving user manual from: {DOCS_BUILD_DIR}")
    app.mount("/help", StaticFiles(directory=DOCS_BUILD_DIR, html=True), name="docs")

# If a frontend build has been copied into backend/static (e.g. via Docker multi-stage build) serve it.
# Use app.frontend() with SPA fallback so client routes like /visualize return index.html on
# hard reload. StaticFiles(html=True) alone only serves index.html for directories / 404.html —
# it does not fall back unknown paths to the SPA shell (Starlette 1.x).
if os.path.isdir(FRONTEND_BUILD_DIR):
    logger.info(f"Serving frontend build from: {FRONTEND_BUILD_DIR}")
    app.frontend("/", directory=FRONTEND_BUILD_DIR, fallback="index.html")

    @app.get("/health", include_in_schema=False)
    def health_check():  # lightweight health endpoint; API routes take priority over frontend
        return {"status": "ok"}

    @app.get("/api-info", include_in_schema=False)
    def api_info():
        return {"message": "Data Analytics Platform API", "version": app.version}
else:
    @app.get("/")
    def read_root():
        return {"message": "Welcome to the Data Analytics Platform API"}

@app.on_event("shutdown")
def shutdown_event():
    """Clean up the temporary upload directory on application shutdown."""
    try:
        upload_root_dir = getattr(app.state, "upload_root_dir", None)
        if upload_root_dir and os.path.exists(upload_root_dir):
             shutil.rmtree(upload_root_dir)
             # Use logger
             logger.info(f"Cleaned up temporary directory: {upload_root_dir}")
    except Exception:
        # Use logger, log exception info
        logger.exception("Error cleaning up upload root directory")

# --- Custom Exception Handlers --- #

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    # Log the full error details to the console
    logger.error(f"Request validation error: {exc.errors()}")
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": exc.errors(), "code": "validation_error"},
    )

@app.exception_handler(AppException)
async def app_exception_handler(request: Request, exc: AppException):
    # Catch-all for our custom base exception
    return JSONResponse(
        status_code=exc.status_code,
        content=error_payload(exc),
    )

@app.exception_handler(DataSourceConnectionError)
async def data_source_exception_handler(request: Request, exc: DataSourceConnectionError):
    # Log using logger
    logger.error(f"Data Source Connection Error: {exc.detail}", exc_info=False) # Don't need stack trace here
    return JSONResponse(
        status_code=exc.status_code,
        content=error_payload(exc),
    )

@app.exception_handler(QueryExecutionError)
async def query_execution_exception_handler(request: Request, exc: QueryExecutionError):
    # Log using logger
    logger.error(f"Query Execution Error: {exc.detail}", exc_info=False)
    return JSONResponse(
        status_code=exc.status_code,
        content=error_payload(exc),
    )

@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    # Catch all unhandled exceptions
    logger.error(f"Unhandled exception: {exc}", exc_info=True)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An unexpected error occurred.", "code": AppException.code},
    )

# Add more specific handlers if needed (e.g., for InvalidInputError)
# TODO: Add CORS middleware if frontend is served from a different origin - DONE