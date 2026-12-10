"""Green Score Scheduler service.

Run from the scheduler folder:
    python -m uvicorn app.main:app --port 8000 --reload
"""

from fastapi import FastAPI

from app.api.routes import router
from app.core import config

app = FastAPI(
    title=config.SERVICE_NAME,
    description="Chooses an edge node for each workload by balancing carbon intensity, "
    "latency, CPU usage and queue length.",
    version="0.1.0",
)
app.include_router(router)
