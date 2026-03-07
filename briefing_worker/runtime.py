from __future__ import annotations

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class RunContext:
    run_date: date
    timezone_name: str


def run_worker(context: RunContext) -> None:
    """Worker execution placeholder for upcoming stories."""
    print(
        f"briefing_worker initialized for run_date={context.run_date.isoformat()} "
        f"timezone={context.timezone_name}"
    )
