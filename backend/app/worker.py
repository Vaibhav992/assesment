from __future__ import annotations

import signal
import threading
from types import FrameType

import structlog

from app.config import settings
from app.db import queries
from app.ingest.pipeline import run_job
from app.obs.logging import setup_logging
from app.obs.tracing import shutdown_tracing

POLL_SECONDS = 5
STALE_LOCK_SECONDS = 600
MAX_JOB_ATTEMPTS = 3

log = structlog.get_logger()
stopping = threading.Event()


def _stop(signum: int, frame: FrameType | None) -> None:
    stopping.set()


def process_next_job() -> bool:
    claimed = queries.claim_next_job(STALE_LOCK_SECONDS)
    if claimed is None:
        return False
    job_id, attempts = claimed
    if attempts > MAX_JOB_ATTEMPTS:
        log.warning("job_abandoned", job_id=str(job_id), attempts=attempts)
        queries.fail_job(job_id, "Indexing stopped unexpectedly several times. Please try again.")
        return True
    run_job(job_id)
    return True


def run_worker() -> None:
    setup_logging(settings.log_level)
    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    log.info("worker_started")
    while not stopping.is_set():
        try:
            worked = process_next_job()
        except Exception:
            log.exception("worker_loop_error")
            worked = False
        if not worked:
            stopping.wait(POLL_SECONDS)
    shutdown_tracing()
    log.info("worker_stopped")


if __name__ == "__main__":
    run_worker()
