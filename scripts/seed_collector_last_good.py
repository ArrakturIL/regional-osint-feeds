"""Read one verified CORE snapshot and seed only the collector's runner files.

Direct D1 workflows use this module before running collectors that may leave
their previous files unchanged. This command never writes to Cloudflare or Git.
"""
import argparse
import json
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

from scripts.neon_mirror import SOURCE_FILES
from scripts.neon_to_d1 import D1Client, READ_D1_SQL, _validate_d1_row

DATABASE_NAME = "regional-osint"
SEEDABLE = {
    "centcom": "centcom_dvids",
    "marad": "marad_advisories",
    "unosat": "unosat_analysis",
}
EXPECTED_SOURCE = {**SEEDABLE, "gdelt": "gdelt_context"}


def checkpoint_client():
    token = os.environ.get("CLOUDFLARE_D1_API_TOKEN", "").strip()
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    database_id = os.environ.get("REGIONAL_CORE_D1_DATABASE_ID", "").strip()
    if not token or not account:
        raise RuntimeError("missing dedicated D1 credentials")
    client = D1Client(account, database_id or "discover", token)
    if not database_id:
        client.database_id = client.discover_database_id(DATABASE_NAME)
    return client


def read_verified_checkpoint(source, client=None):
    expected_source = EXPECTED_SOURCE.get(source)
    if not expected_source:
        raise ValueError("unsupported checkpoint source")
    client = checkpoint_client() if client is None else client
    rows = client.query(READ_D1_SQL, (source,))
    if len(rows) != 1:
        raise RuntimeError("D1 checkpoint missing or not unique")
    checkpoint = _validate_d1_row(rows[0], source)
    data = checkpoint["data"]
    if (not isinstance(data, dict) or data.get("source") != expected_source
            or checkpoint["status"].get("source") != expected_source):
        raise RuntimeError("D1 checkpoint source mismatch")
    return checkpoint


def seed_last_good(source, data_dir, client=None):
    if source not in SEEDABLE:
        raise ValueError("unsupported local seed source")
    snapshot = read_verified_checkpoint(source, client)
    files = [
        (data_dir / name, json.dumps(payload, ensure_ascii=False, allow_nan=False) + "\n")
        for name, payload in zip(SOURCE_FILES[source], (snapshot["data"], snapshot["status"]))
    ]
    data_dir.mkdir(parents=True, exist_ok=True)
    temporary = []
    try:
        # Prepare both files before replacing either. A local I/O error exits
        # non-zero so the workflow must not collect or publish a partial seed.
        for destination, payload in files:
            with NamedTemporaryFile(dir=data_dir, mode="w", encoding="utf-8", delete=False) as target:
                temporary.append((Path(target.name), destination))
                target.write(payload)
        for path, destination in temporary:
            path.replace(destination)
    finally:
        for path, _ in temporary:
            path.unlink(missing_ok=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Seed local files from a verified CORE D1 snapshot")
    parser.add_argument("--source", required=True, choices=sorted(SEEDABLE))
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parents[1] / "data")
    args = parser.parse_args(argv)
    try:
        seed_last_good(args.source, args.data_dir)
    except Exception as exc:
        # Exception text may carry credentials or snapshot payloads.
        print(f"d1_snapshot_seed_failed source={args.source} type={type(exc).__name__}", file=sys.stderr)
        return 1
    print(f"d1_snapshot_seeded source={args.source}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
