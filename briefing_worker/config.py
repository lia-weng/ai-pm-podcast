from __future__ import annotations

import os
from dataclasses import dataclass
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


@dataclass(frozen=True)
class WorkerConfig:
    timezone: ZoneInfo
    timezone_name: str


def load_config() -> WorkerConfig:
    timezone_name = os.getenv("BRIEFING_TIMEZONE", "America/New_York")
    try:
        timezone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError as exc:
        try:
            import tzdata  # noqa: F401
        except ModuleNotFoundError as missing_tzdata:
            raise ValueError(
                "Timezone database is not available in this Python environment. "
                "Install dependencies again (or run `pip install tzdata`) and retry."
            ) from missing_tzdata

        raise ValueError(
            f"Invalid BRIEFING_TIMEZONE '{timezone_name}'. Use an IANA timezone like 'America/New_York'."
        ) from exc

    return WorkerConfig(timezone=timezone, timezone_name=timezone_name)
