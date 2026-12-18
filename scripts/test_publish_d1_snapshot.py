"""Behavioral tests of direct snapshot publication; never contact production."""
from datetime import datetime, timedelta, timezone
import io
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from scripts.neon_mirror import SOURCE_FILES, canonical_hash
from scripts.neon_to_d1 import READ_D1_SQL
from scripts.publish_d1_snapshot import main, publish_d1_snapshot, read_d1_snapshot

ROOT = Path(__file__).resolve().parents[1]
NOW = datetime(2026, 12, 18, 12, tzinfo=timezone.utc)
INITIAL = NOW - timedelta(minutes=15)


class SQLiteD1:
    """Executes the exact REST SQL and parameter list against real SQLite."""

    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(
            (ROOT / "storage/cloudflare/001_regional_collector_cache.sql").read_text(encoding="utf-8")
        )
        self.calls = []
        self.database_id = "test-db"
        self.discoveries = []

    def discover_database_id(self, name):
        self.discoveries.append(name)
        return self.database_id

    def query(self, sql, parameters=()):
        self.calls.append((sql, parameters))
        return [dict(row) for row in self.db.execute(sql, parameters).fetchall()]


class DirectD1Test(unittest.TestCase):
    def setUp(self):
        self.d1 = SQLiteD1()
        self.addCleanup(self.d1.db.close)
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        (self.root / "data").mkdir()

    def files(self, source, checked=INITIAL, data=None, *, state="ok", status_extra=None):
        data = {"entries": ["тест"]} if data is None else data
        files = SOURCE_FILES[source]
        checked_at = checked.isoformat()
        if files[1] is None:
            data = {**data, "generated_at": checked_at}
        else:
            status = {"checked_at": checked_at, "state": state, **(status_extra or {})}
            (self.root / "data" / files[1]).write_text(
                json.dumps(status, ensure_ascii=False), encoding="utf-8"
            )
        (self.root / "data" / files[0]).write_text(
            json.dumps(data, ensure_ascii=False), encoding="utf-8"
        )
        return data

    def publish(self, source):
        return publish_d1_snapshot(source, self.root, self.d1, now=NOW)

    def test_cli_writes_full_pair_without_neon_git_or_ddl(self):
        data = self.files("adsb", state="partial")
        stdout = io.StringIO()
        with patch.dict(os.environ, {"CLOUDFLARE_D1_API_TOKEN": "not-a-real-token",
                                    "CLOUDFLARE_ACCOUNT_ID": "test-account"}, clear=True):
            with patch("scripts.publish_d1_snapshot.D1Client", return_value=self.d1):
                with redirect_stdout(stdout):
                    self.assertEqual(main(["--source", "adsb", "--root", str(self.root)]), 0)
        self.assertIn("source=adsb result=written", stdout.getvalue())
        self.assertNotIn("not-a-real-token", stdout.getvalue())
        self.assertEqual(self.d1.discoveries, ["regional-osint"])
        self.assertEqual(len(self.d1.calls), 2)
        self.assertTrue(self.d1.calls[0][0].lstrip().startswith("INSERT"))
        self.assertEqual(self.d1.calls[1][0], READ_D1_SQL)
        row = self.d1.query(READ_D1_SQL, ("adsb",))[0]
        self.assertEqual(row["data_sha256"], canonical_hash(data))
        self.assertEqual(json.loads(row["data_json"]), data)
        self.assertEqual(json.loads(row["status_json"])["state"], "partial")
        self.assertEqual(row["status_sha256"], canonical_hash(json.loads(row["status_json"])))

    def test_translation_synthesizes_status_from_generated_at(self):
        self.files("news_translation", data={"entries": ["a"]})
        self.assertEqual(self.publish("news_translation")["result"], "written")
        snapshot = read_d1_snapshot(self.d1, "news_translation")
        self.assertEqual(snapshot["status"], {
            "state": "ok", "checked_at": INITIAL.isoformat(), "source": "news_localization"
        })

    def test_identical_retry_is_noop_equal_timestamp_conflict_is_visible(self):
        self.files("analysts")
        self.assertEqual(self.publish("analysts")["result"], "written")
        self.assertEqual(self.publish("analysts")["result"], "unchanged")
        self.files("analysts", status_extra={"detail": "changed status only"})
        with self.assertRaisesRegex(RuntimeError, "equal-time conflict"):
            self.publish("analysts")
        row = self.d1.query(READ_D1_SQL, ("analysts",))[0]
        self.assertNotIn("detail", json.loads(row["status_json"]))

    def test_delayed_writer_cannot_replace_newer_pair(self):
        latest = self.files("centcom", NOW, {"entries": ["latest"]})
        self.assertEqual(self.publish("centcom")["result"], "written")
        self.files("centcom", INITIAL, {"entries": ["stale"]})
        self.assertEqual(self.publish("centcom")["result"], "stale")
        self.assertEqual(read_d1_snapshot(self.d1, "centcom")["data"], latest)

    def test_new_status_cannot_move_gdelt_cursor_backward_even_with_new_timestamp(self):
        self.files("gdelt", data={"source": "gdelt_context", "latest_batch": "20261218113000"})
        self.assertEqual(self.publish("gdelt")["result"], "written")
        for cursor in ("20261218111500", None):
            self.files("gdelt", NOW, data={"source": "gdelt_context", "latest_batch": cursor})
            with self.assertRaisesRegex(RuntimeError, "cursor regression"):
                self.publish("gdelt")
        kept = read_d1_snapshot(self.d1, "gdelt")
        self.assertEqual(kept["data"]["latest_batch"], "20261218113000")
        self.files("gdelt", NOW, data={"source": "gdelt_context", "latest_batch": "20261218113000"})
        self.assertEqual(self.publish("gdelt")["result"], "written")
        self.files("gdelt", NOW + timedelta(minutes=1),
                   data={"source": "gdelt_context", "latest_batch": "20261218114500"})
        self.assertEqual(self.publish("gdelt")["result"], "written")

    def test_gdelt_seed_may_have_no_cursor_but_rejects_bad_nonempty_cursor(self):
        self.files("gdelt", data={"source": "gdelt_context", "latest_batch": None})
        self.assertEqual(self.publish("gdelt")["result"], "written")
        self.files("gdelt", NOW, data={"source": "gdelt_context", "latest_batch": "20261224999999"})
        self.d1.calls.clear()
        with self.assertRaisesRegex(ValueError, "checkpoint"):
            self.publish("gdelt")
        self.assertEqual(self.d1.calls, [])

    def test_combined_utf8_row_cap_enforced_before_rest_call(self):
        self.files("satellite", data={"raw": "я" * 500_000}, status_extra={"raw": "я" * 501_000})
        with self.assertRaisesRegex(ValueError, "combined D1"):
            self.publish("satellite")
        self.assertEqual(self.d1.calls, [])

    def test_error_pair_keeps_verified_last_good_for_legacy_source_and_fails_cli(self):
        self.files("analysts")
        self.assertEqual(self.publish("analysts")["result"], "written")
        self.files("analysts", NOW, {"entries": []}, state="error")
        result = self.publish("analysts")
        self.assertEqual((result["result"], result["attempted_state"], result["retained_state"]),
                         ("held_last_good", "error", "ok"))
        self.assertEqual(read_d1_snapshot(self.d1, "analysts")["data"], {"entries": ["тест"]})
        with patch.dict(os.environ, {"CLOUDFLARE_D1_API_TOKEN": "not-real",
                                    "CLOUDFLARE_ACCOUNT_ID": "test-account"}, clear=True):
            with patch("scripts.publish_d1_snapshot.D1Client", return_value=self.d1), redirect_stdout(io.StringIO()):
                self.assertEqual(main(["--source", "analysts", "--root", str(self.root)]), 1)

    def test_adsb_error_remains_visible_to_worker_and_fails_cli(self):
        self.files("adsb")
        self.assertEqual(self.publish("adsb")["result"], "written")
        self.files("adsb", NOW, {"entries": []}, state="error")
        with patch.dict(os.environ, {"CLOUDFLARE_D1_API_TOKEN": "not-real",
                                    "CLOUDFLARE_ACCOUNT_ID": "test-account",
                                    "REGIONAL_CORE_D1_DATABASE_ID":
                                        "c052acf3-b821-444a-92e4-ffd472a131f0"}, clear=True):
            with patch("scripts.publish_d1_snapshot.D1Client", return_value=self.d1), redirect_stdout(io.StringIO()):
                self.assertEqual(main(["--source", "adsb", "--root", str(self.root)]), 1)
        self.assertEqual(self.d1.discoveries, [])
        self.assertEqual(read_d1_snapshot(self.d1, "adsb")["status"]["state"], "error")

    def test_first_error_is_published_as_error_not_faked_healthy(self):
        self.files("marad", state="error")
        result = self.publish("marad")
        self.assertEqual((result["result"], result["retained_state"]), ("written", "error"))

    def test_failed_readback_never_reported_as_success(self):
        self.files("adsb_mil")
        actual_query = self.d1.query

        def corrupt(sql, params):
            rows = actual_query(sql, params)
            if sql == READ_D1_SQL:
                rows[0]["data_json"] = "{}"
            return rows

        with patch.object(self.d1, "query", side_effect=corrupt):
            with self.assertRaisesRegex(RuntimeError, "digest mismatch"):
                self.publish("adsb_mil")

    def test_cli_fails_closed_on_missing_credentials_or_failed_transport(self):
        self.files("adsb")
        stderr = io.StringIO()
        with patch.dict(os.environ, {}, clear=True), redirect_stderr(stderr):
            self.assertEqual(main(["--source", "adsb", "--root", str(self.root)]), 2)
        with patch.dict(os.environ, {"CLOUDFLARE_D1_API_TOKEN": "hidden",
                                    "CLOUDFLARE_ACCOUNT_ID": "account"}, clear=True):
            with patch("scripts.publish_d1_snapshot.D1Client", side_effect=RuntimeError("hidden")):
                with redirect_stderr(stderr):
                    self.assertEqual(main(["--source", "adsb", "--root", str(self.root)]), 1)
        self.assertNotIn("hidden", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
