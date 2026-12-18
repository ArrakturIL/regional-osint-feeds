"""Publish a collector's validated data/status pair directly to private D1.

No Neon connection, schema initialization, Git writeback, or fallback to another
database. The existing collector table and worker-reader contract are retained.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import sys

from scripts.neon_mirror import (
    SOURCE_FILES,
    VALID_STATES,
    canonical_bytes,
    canonical_hash,
    load_snapshot,
)
from scripts.neon_to_d1 import D1Client, READ_D1_SQL, _validate_d1_row


# Cloudflare D1 limits the *combined row* to 2,000,000 bytes. Leave space
# for column values other than the two documents and SQLite record overhead.
MAX_PAIR_BYTES = 2_000_000 - 1024
_ADSB_SOURCES = frozenset(("adsb", "adsb_mil"))
_USABLE_STATES = frozenset(("ok", "partial"))
_UNHEALTHY_STATES = frozenset(("error", "stale"))
_DB_UUID = re.compile(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}")

# A writer can pass application checks and still race another Action. Put both
# monotonic conditions inside the same SQL statement that changes the pair.
UPSERT_D1_SQL = """
INSERT INTO regional_collector_cache
 (source_key, checked_at_ms, data_json, status_json, data_sha256,
  status_sha256, synced_at_ms)
VALUES (?, CAST(? AS INTEGER), ?, ?, ?, ?, CAST(? AS INTEGER))
ON CONFLICT(source_key) DO UPDATE SET
 checked_at_ms=excluded.checked_at_ms,
 data_json=excluded.data_json,
 status_json=excluded.status_json,
 data_sha256=excluded.data_sha256,
 status_sha256=excluded.status_sha256,
 synced_at_ms=excluded.synced_at_ms
WHERE excluded.checked_at_ms > regional_collector_cache.checked_at_ms
 AND (
  excluded.source_key <> 'gdelt'
  OR json_extract(regional_collector_cache.data_json, '$.latest_batch') IS NULL
  OR (
   json_type(regional_collector_cache.data_json, '$.latest_batch') = 'text'
   AND json_type(excluded.data_json, '$.latest_batch') = 'text'
   AND json_extract(excluded.data_json, '$.latest_batch') >=
       json_extract(regional_collector_cache.data_json, '$.latest_batch')
  )
 )
 AND (
  excluded.source_key IN ('adsb', 'adsb_mil')
  OR json_extract(excluded.status_json, '$.state') NOT IN ('error', 'stale')
  OR COALESCE(json_extract(regional_collector_cache.status_json, '$.state'), '') NOT IN ('ok', 'partial')
 )
RETURNING source_key
"""


def _gdelt_watermark(data: object) -> str | None:
    if not isinstance(data, dict) or data.get("source") != "gdelt_context":
        raise ValueError("invalid GDELT checkpoint source")
    cursor = data.get("latest_batch")
    if cursor is None:
        return None  # explicitly represented first-run seed
    if not isinstance(cursor, str) or re.fullmatch(r"[0-9]{14}", cursor) is None:
        raise ValueError("invalid GDELT checkpoint value")
    try:
        datetime.strptime(cursor, "%Y%m%d%H%M%S")
    except ValueError:
        raise ValueError("invalid GDELT checkpoint timestamp") from None
    return cursor


def read_d1_snapshot(client: D1Client, source_key: str) -> dict | None:
    """Return the current digest- and timestamp-validated D1 pair, if any."""
    if source_key not in SOURCE_FILES:
        raise ValueError("unknown collector source")
    rows = client.query(READ_D1_SQL, (source_key,))
    if not rows:
        return None
    if len(rows) != 1:
        raise RuntimeError("D1 snapshot readback nonunique")
    snapshot = _validate_d1_row(rows[0], source_key)
    if snapshot["status"].get("state") not in VALID_STATES:
        raise RuntimeError("D1 stored snapshot status invalid")
    if source_key == "gdelt":
        _gdelt_watermark(snapshot["data"])
    return snapshot


def publish_d1_snapshot(
    source_key: str,
    root: Path | str | None,
    client: D1Client,
    *,
    now: datetime | None = None,
) -> dict:
    """Publish then read back the data, status, dates and hashes without Neon."""
    now = now if now is not None else datetime.now(timezone.utc)
    snapshot = load_snapshot(source_key, root, now=now)
    cursor = _gdelt_watermark(snapshot.data) if source_key == "gdelt" else None
    data = canonical_bytes(snapshot.data)
    status = canonical_bytes(snapshot.status)
    if len(data) + len(status) > MAX_PAIR_BYTES:
        raise ValueError("combined D1 snapshot exceeds row cap")

    attempted_state = snapshot.status["state"]
    checked_ms = int(snapshot.checked_at.timestamp() * 1000)
    synced_ms = int(now.timestamp() * 1000)
    if checked_ms <= 0 or synced_ms <= 0:
        raise ValueError("D1 timestamps must be positive")
    changed = client.query(
        UPSERT_D1_SQL,
        (source_key, str(checked_ms), data.decode(), status.decode(),
         snapshot.data_sha256, snapshot.status_sha256, str(synced_ms)),
    )
    if changed and (len(changed) != 1 or changed[0].get("source_key") != source_key):
        raise RuntimeError("D1 snapshot write returned wrong source")
    saved = read_d1_snapshot(client, source_key)
    if saved is None:
        raise RuntimeError("D1 snapshot readback missing")

    actual_ms = saved["checked_at_ms"]
    saved_data_sha = canonical_hash(saved["data"])
    saved_status_sha = canonical_hash(saved["status"])
    retained_state = saved["status"]["state"]
    if actual_ms > checked_ms:
        result = "stale"
    elif actual_ms == checked_ms:
        if (saved_data_sha, saved_status_sha) != (snapshot.data_sha256, snapshot.status_sha256):
            raise RuntimeError("D1 equal-time conflict")
        result = "written" if changed else "unchanged"
    else:
        old_cursor = _gdelt_watermark(saved["data"]) if source_key == "gdelt" else None
        if old_cursor is not None and (cursor is None or cursor < old_cursor):
            raise RuntimeError("D1 GDELT cursor regression")
        if (not changed and source_key not in _ADSB_SOURCES
                and attempted_state in _UNHEALTHY_STATES and retained_state in _USABLE_STATES):
            result = "held_last_good"
        else:
            raise RuntimeError("D1 returned older snapshot after publication")

    return {
        "source": source_key,
        "result": result,
        "attempted_state": attempted_state,
        "retained_state": retained_state,
        "checked_at_ms": actual_ms,
        "sha_prefix": saved_data_sha[:12],
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, choices=sorted(SOURCE_FILES))
    parser.add_argument("--root", type=Path)
    args = parser.parse_args(argv)

    token = os.environ.get("CLOUDFLARE_D1_API_TOKEN", "").strip()
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    database_id = os.environ.get("REGIONAL_CORE_D1_DATABASE_ID", "").strip()
    if not token or not account:
        print("d1_snapshot unavailable: dedicated D1 configuration missing", file=sys.stderr)
        return 2
    if database_id and _DB_UUID.fullmatch(database_id) is None:
        print("d1_snapshot unavailable: invalid CORE D1 database ID", file=sys.stderr)
        return 2

    try:
        client = D1Client(account, database_id or "discover", token)
        if not database_id:
            client.database_id = client.discover_database_id("regional-osint")
        result = publish_d1_snapshot(args.source, args.root, client)
    except Exception as exc:
        # Exceptions may contain API response bodies, raw data or credentials.
        # Never print arbitrary exception messages, even on validation failures.
        reason = {
            "D1 equal-time conflict": "equal_time_conflict",
            "D1 GDELT cursor regression": "gdelt_cursor_regression",
            "combined D1 snapshot exceeds row cap": "combined_row_cap",
            "D1 digest mismatch": "digest_mismatch",
        }.get(str(exc), type(exc).__name__)
        print(f"d1_snapshot failed source={args.source} reason={reason}", file=sys.stderr)
        return 1

    print("d1_snapshot source={source} result={result} attempted={attempted_state} "
          "retained={retained_state} checked_at_ms={checked_at_ms} sha={sha_prefix}".format(**result))
    # An explicit error/stale source state is visible even when the last-good
    # row survives or ADS-B's deliberately published error pair is read back.
    return 1 if result["attempted_state"] in _UNHEALTHY_STATES else 0


if __name__ == "__main__":
    sys.exit(main())
