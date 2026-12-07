from __future__ import annotations

import signal
import threading
from types import FrameType

import structlog

from app.config import settings
from app.obs.logging import setup_logging

POLL_SECONDS = 5

log = structlog.get_logger()
stopping = threading.Event()


def _stop(signum: int, frame: FrameType | None) -> None:
    stopping.set()


def run_worker() -> None:
    setup_logging(settings.log_level)
    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    log.info("worker_started")
    while not stopping.wait(POLL_SECONDS):
        pass
    log.info("worker_stopped")


if __name__ == "__main__":
    run_worker()
