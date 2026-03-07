from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta
from typing import Sequence

from briefing_worker.config import WorkerConfig, load_config
from briefing_worker.runtime import RunContext, run_worker


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="briefing_worker",
        description="Run the daily newsletter briefing worker.",
    )
    parser.add_argument(
        "--run-date",
        help="Run date in YYYY-MM-DD format. Defaults to yesterday in configured timezone.",
    )
    return parser


def resolve_run_date(run_date_value: str | None, config: WorkerConfig) -> date:
    if run_date_value:
        try:
            return datetime.strptime(run_date_value, "%Y-%m-%d").date()
        except ValueError as exc:
            raise ValueError("--run-date must use YYYY-MM-DD format.") from exc

    now_local = datetime.now(config.timezone)
    return (now_local - timedelta(days=1)).date()


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        config = load_config()
        run_date = resolve_run_date(args.run_date, config)
    except ValueError as exc:
        parser.error(str(exc))
        return 2

    context = RunContext(run_date=run_date, timezone_name=config.timezone_name)
    run_worker(context)
    return 0
