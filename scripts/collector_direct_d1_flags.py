"""Single checked-in authority for each collector's current publication route."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from scripts.neon_mirror import SOURCE_FILES

DEFAULT_CONFIG = Path(__file__).resolve().parents[1] / "config" / "collector-direct-d1.json"


def load_direct_sources(path: Path = DEFAULT_CONFIG) -> frozenset[str]:
    try:
        config = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError):
        raise ValueError("direct D1 rollout config unreadable") from None
    if not isinstance(config, dict) or set(config) != {"direct_sources"}:
        raise ValueError("invalid direct D1 rollout config")
    sources = config["direct_sources"]
    if (not isinstance(sources, list)
            or any(not isinstance(source, str) or source not in SOURCE_FILES for source in sources)
            or len(sources) != len(set(sources))):
        raise ValueError("invalid direct D1 source allowlist")
    return frozenset(sources)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", choices=sorted(SOURCE_FILES))
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    args = parser.parse_args(argv)
    try:
        direct_sources = load_direct_sources(args.config)
    except ValueError as exc:
        parser.exit(2, f"{exc}\n")
    print("true" if args.source in direct_sources else "false")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
