from __future__ import annotations

import time

import structlog

from app.obs.logging import setup_logging


def run_worker() -> None:
    setup_logging()
    log = structlog.get_logger()
    log.info("worker_started")

    while True:
        time.sleep(5)


if __name__ == "__main__":
    run_worker()
