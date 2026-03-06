#!/usr/bin/env python3
"""Generate a Gmail filter query from newsletter_senders.txt."""

from __future__ import annotations

import argparse
from pathlib import Path


def load_senders(path: Path) -> list[str]:
    senders: list[str] = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        senders.append(line)
    return senders


def build_filter(senders: list[str], wrap_from: bool) -> str:
    joined = " OR ".join(senders)
    if wrap_from:
        return f"from:({joined})"
    return joined


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build a Gmail filter string from a sender list file."
    )
    parser.add_argument(
        "--input",
        "-i",
        default="newsletter_senders.txt",
        help="Path to sender list file (default: newsletter_senders.txt)",
    )
    parser.add_argument(
        "--no-from",
        action="store_true",
        help="Do not wrap output in from:(...)",
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    if not input_path.exists():
        raise SystemExit(f"Input file not found: {input_path}")

    senders = load_senders(input_path)
    if not senders:
        raise SystemExit("No sender addresses found. Add entries to newsletter_senders.txt.")

    print(build_filter(senders, wrap_from=not args.no_from))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
