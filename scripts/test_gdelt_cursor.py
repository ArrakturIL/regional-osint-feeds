"""ARCH-05: realistic GDELT export-gap and backlog regression (offline)."""
import contextlib
import hashlib
import json
import tempfile
import os
import re
import shlex
import subprocess
import sys
from pathlib import Path
import io
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from scripts import collect_gdelt as gdelt


NOW = datetime(2026, 11, 17, 0, 0, tzinfo=timezone.utc)
ZIP_CONTENT = b"test-export-payload"


def stamp(hour, minute):
    return f"20261116{hour:02d}{minute:02d}00"


def run_collector(previous_batch, latest_batch, failures=(), *, use_real_checkpoint=False):
    seen, emitted = [], []

    def request(url, *, limit):
        if url.endswith("/lastupdate.txt"):
            return (f"{len(ZIP_CONTENT)} {hashlib.md5(ZIP_CONTENT).hexdigest()} "
                    f"https://data.gdeltproject.org/gdeltv2/{latest_batch}.export.CSV.zip").encode()
        s = url.rsplit("/", 1)[1].split(".", 1)[0]
        seen.append(s)
        if s in failures:
            raise ValueError("simulated upstream archive unavailable")
        return ZIP_CONTENT

    def parse_export(payload, s):
        assert payload == ZIP_CONTENT
        return 1, [{
            "id": s, "action_country": "IR", "root_code": "18",
            "domain": "example.org", "reported_sources": 2,
            "reported_articles": 3,
        }]

    checkpoint = contextlib.nullcontext() if use_real_checkpoint else patch.object(
        gdelt, "load_previous", return_value={"source": "gdelt_context", "latest_batch": previous_batch},
    )
    with patch.object(gdelt, "utcnow", return_value=NOW), \
         checkpoint, \
         patch.object(gdelt, "request", side_effect=request), \
         patch.object(gdelt, "parse_export", side_effect=parse_export), \
         patch.object(gdelt, "emit", side_effect=lambda *args: emitted.append(args)), \
         contextlib.redirect_stdout(io.StringIO()):
        code = gdelt.collect()
    return code, seen, emitted[-1]


class GdeltWatermarkSafety(unittest.TestCase):
    def test_no_new_export_pairs_fresh_status_with_the_checkpoint_data(self):
        # 18.11 13:20Z: this branch wrote only the status; the frozen repo copy of
        # gdelt-context.json (latest_batch 15.11) was then published as current.
        code, seen, (checked, state, detail, batch, data) = run_collector(stamp(23, 45), stamp(23, 45))
        self.assertEqual((code, state, seen), (0, "ok", []))
        self.assertIsNotNone(data, "data file must be rewritten from the checkpoint")
        self.assertEqual(data["latest_batch"], stamp(23, 45))

    def test_upstream_failure_keeps_the_checkpoint_data_paired_with_error_status(self):
        code, seen, (checked, state, detail, batch, data) = run_collector(
            stamp(22, 0), stamp(23, 45), failures={stamp(h, m) for h in (22, 23) for m in (0, 15, 30, 45)})
        if state == "error":
            self.assertIsNotNone(data)
            self.assertEqual(data["latest_batch"], stamp(22, 0))

    def test_fresh_upstream_gap_is_partial_and_keeps_the_cursor(self):
        # 21.11 19:37Z and 22:18Z: lastupdate.txt listed batches whose archives
        # were not downloadable yet; the run failed although nothing was lost.
        allgone = {stamp(h, m) for h in (22, 23) for m in (0, 15, 30, 45)}
        code, seen, (checked, state, detail, batch, data) = run_collector(stamp(22, 0), stamp(23, 45), allgone)
        self.assertEqual((code, state), (0, "partial"))
        self.assertEqual(data["latest_batch"], stamp(22, 0))

    def test_long_upstream_gap_stays_an_error(self):
        allgone = {stamp(h, m) for h in range(19, 24) for m in (0, 15, 30, 45)}
        code, seen, (checked, state, detail, batch, data) = run_collector(stamp(19, 0), stamp(23, 45), allgone)
        self.assertEqual((code, state), (1, "error"))
        self.assertEqual(data["latest_batch"], stamp(19, 0))

    def test_failed_middle_export_does_not_advance_past_gap(self):
        previous = stamp(22, 30)
        lost = stamp(23, 0)
        code, seen, result = run_collector(previous, stamp(23, 15), {lost})
        self.assertEqual(code, 0, "partial export data can remain available")
        self.assertEqual(seen, [stamp(22, 45), lost, stamp(23, 15)])
        self.assertEqual(result[1], "partial")
        self.assertEqual(result[4]["latest_batch"], stamp(22, 45),
                         "next cron must retry the missing 23:00 export")
        self.assertEqual(result[4]["batches"], [stamp(22, 45), stamp(23, 15)])

    def test_backlog_within_catch_up_budget_is_drained_oldest_first(self):
        # GitHub cron really fires every 4-10 h, not hourly (E-02): a 15-batch
        # backlog must be drained in one run, still strictly chronologically.
        previous = stamp(20, 0)
        code, seen, result = run_collector(previous, stamp(23, 45))
        self.assertEqual(code, 0)
        self.assertEqual(seen, sorted(seen), "never leapfrog older archives")
        self.assertEqual(seen[0], stamp(20, 15))
        self.assertEqual(seen[-1], stamp(23, 45))
        self.assertEqual(len(seen), 15)
        self.assertEqual(result[1], "ok")
        self.assertEqual(result[4]["latest_batch"], stamp(23, 45))
        self.assertEqual(result[4]["batch_count"], 15)
        self.assertLessEqual(len(result[4]["batches"]), 8, "Monitor contract caps listed batches at 8")
        self.assertEqual(result[4]["batches"][-1], stamp(23, 45))

    def test_36h_backlog_advances_a_full_catch_up_budget_per_run(self):
        latest = datetime(2026, 11, 16, 23, 45, tzinfo=timezone.utc)
        previous = (latest - timedelta(hours=36)).strftime("%Y%m%d%H%M%S")
        code, seen, result = run_collector(previous, latest.strftime("%Y%m%d%H%M%S"))
        self.assertEqual(code, 0)
        self.assertEqual(len(seen), gdelt.MAX_BATCHES)
        self.assertGreaterEqual(gdelt.MAX_BATCHES, 96, "one run must cover >= 24 h of exports")
        self.assertEqual(seen, sorted(seen))
        self.assertEqual(result[1], "partial")
        self.assertEqual(result[4]["latest_batch"], seen[-1])
        self.assertEqual(result[4]["batch_count"], gdelt.MAX_BATCHES)
        self.assertLessEqual(len(result[4]["batches"]), 8)

    def test_latest_export_failure_retries_it_after_earlier_successes(self):
        code, seen, result = run_collector(stamp(22, 30), stamp(23, 15), {stamp(23, 15)})
        self.assertEqual(code, 0)
        self.assertEqual(seen, [stamp(22, 45), stamp(23, 0), stamp(23, 15)])
        self.assertEqual(result[4]["latest_batch"], stamp(23, 0))
        self.assertEqual(result[1], "partial")

    def test_successful_short_window_reaches_latest_without_spurious_partial(self):
        code, seen, result = run_collector(stamp(22, 30), stamp(23, 15))
        self.assertEqual(code, 0)
        self.assertEqual(seen, [stamp(22, 45), stamp(23, 0), stamp(23, 15)])
        self.assertEqual(result[4]["latest_batch"], stamp(23, 15))
        self.assertEqual(result[1], "ok")


    def test_neon_primary_checkpoint_advances_beyond_old_git_fallback(self):
        with tempfile.TemporaryDirectory() as temp:
            git_file = Path(temp) / "gdelt-context.json"
            git_file.write_text(json.dumps({"source": "gdelt_context",
                                             "latest_batch": "20261115174500"}))
            with patch.object(gdelt, "SNAP", git_file), \
                 patch.dict(os.environ, {"NEON_DATABASE_URL": "postgresql://private-neon"}, clear=True), \
                 patch.object(gdelt, "_load_neon_checkpoint", create=True,
                              return_value={"source": "gdelt_context",
                                            "latest_batch": "20261115194500"}):
                self.assertEqual(gdelt.load_previous()["latest_batch"], "20261115194500",
                                 "Neon-primary must not start each hourly catch-up from stale GitHub JSON")

    def test_neon_checkpoint_failure_does_not_silently_fall_back_to_stale_github(self):
        with tempfile.TemporaryDirectory() as temp:
            git_file = Path(temp) / "gdelt-context.json"
            git_file.write_text(json.dumps({"source": "gdelt_context",
                                             "latest_batch": "20261115174500"}))
            with patch.object(gdelt, "SNAP", git_file), \
                 patch.dict(os.environ, {"NEON_DATABASE_URL": "postgresql://private-neon"}, clear=True), \
                 patch.object(gdelt, "_load_neon_checkpoint", create=True,
                              side_effect=OSError("postgresql://sensitive-password")):
                with self.assertRaisesRegex(RuntimeError, "Neon checkpoint unavailable") as error:
                    gdelt.load_previous()
                self.assertNotIn("sensitive-password", str(error.exception))

    def test_newer_github_checkpoint_preserved_if_neon_snapshot_is_older(self):
        with tempfile.TemporaryDirectory() as temp:
            git_file = Path(temp) / "gdelt-context.json"
            git_file.write_text(json.dumps({"source": "gdelt_context",
                                             "latest_batch": "20261116194500"}))
            with patch.object(gdelt, "SNAP", git_file), \
                 patch.dict(os.environ, {"NEON_DATABASE_URL": "postgresql://private-neon"}, clear=True), \
                 patch.object(gdelt, "_load_neon_checkpoint", create=True,
                              return_value={"source": "gdelt_context",
                                            "latest_batch": "20261115194500"}):
                self.assertEqual(gdelt.load_previous()["latest_batch"], "20261116194500")



    def test_direct_d1_loads_verified_cursor_before_touching_git_or_neon(self):
        from scripts import seed_collector_last_good as seed
        from scripts.test_seed_collector_last_good import SQLiteFixture, CHECKED

        fake = SQLiteFixture()
        self.addCleanup(fake.db.close)
        expected = {"source": "gdelt_context", "latest_batch": stamp(22, 30)}
        fake.put("gdelt", expected,
                 {"source": "gdelt_context", "state": "ok", "checked_at": CHECKED})
        with patch.dict(os.environ, {"REGIONAL_COLLECTOR_DIRECT_D1": "1",
                                     "NEON_DATABASE_URL": "postgresql://must-not-use"}, clear=True), \
             patch.object(gdelt, "SNAP") as git_path, \
             patch.object(gdelt, "_load_neon_checkpoint") as neon, \
             patch.object(seed, "checkpoint_client", return_value=fake):
            code, seen, emitted = run_collector(
                None, stamp(23, 15), {stamp(23, 0)}, use_real_checkpoint=True,
            )
            self.assertEqual((code, emitted[1]), (0, "partial"))
            self.assertEqual(seen, [stamp(22, 45), stamp(23, 0), stamp(23, 15)])
            self.assertEqual(emitted[4]["latest_batch"], stamp(22, 45))
            git_path.read_text.assert_not_called()
            neon.assert_not_called()
        self.assertEqual([params for _, params in fake.queries], [("gdelt",)])

    def test_missing_invalid_or_unavailable_d1_checkpoint_fails_before_collection(self):
        from scripts import seed_collector_last_good as seed
        from scripts.test_seed_collector_last_good import SQLiteFixture, CHECKED

        fake = SQLiteFixture()
        self.addCleanup(fake.db.close)
        status = {"source": "gdelt_context", "state": "ok", "checked_at": CHECKED}
        with patch.dict(os.environ, {"REGIONAL_COLLECTOR_DIRECT_D1": "1"}, clear=True), \
             patch.object(gdelt, "SNAP") as git_path, \
             patch.object(gdelt, "request") as fetch, \
             patch.object(seed, "checkpoint_client", return_value=fake):
            for cursor in (None, "20261132000000"):
                with self.subTest(cursor=cursor):
                    # First response has no row; the second is hash-valid but an invalid date.
                    if cursor is not None:
                        fake.put("gdelt", {"source": "gdelt_context", "latest_batch": cursor},
                                 status)
                    with self.assertRaisesRegex(RuntimeError, "^D1 checkpoint unavailable$"):
                        gdelt.collect()
            git_path.read_text.assert_not_called()
            fetch.assert_not_called()
        with patch.dict(os.environ, {"REGIONAL_COLLECTOR_DIRECT_D1": "1"}, clear=True), \
             patch.object(seed, "checkpoint_client",
                          side_effect=OSError("sensitive fake token")):
            with self.assertRaisesRegex(RuntimeError, "^D1 checkpoint unavailable$") as err:
                gdelt.load_previous()
            self.assertNotIn("sensitive fake token", str(err.exception))

    def test_actual_actions_entrypoint_can_import_verified_neon_reader(self):
        # Execute the actual command recorded in gdelt.yml in a subprocess,
        # with a fake Neon connector. It must reach psycopg.connect; executing
        # scripts/collect_gdelt.py as a file hides the root scripts package.
        root = Path(__file__).resolve().parents[1]
        workflow = (root / ".github/workflows/gdelt.yml").read_text(encoding="utf8")
        match = re.search(r"^\s+run: (python (?:-m )?scripts[./]collect_gdelt(?:\.py)?)\s*$", workflow, re.M)
        self.assertIsNotNone(match, "GDELT action must expose its actual collector command")
        with tempfile.TemporaryDirectory() as temp:
            (Path(temp) / "psycopg.py").write_text(
                'def connect(*args, **kwargs):\n'
                '    print("GDELT_CHECKPOINT_READER_REACHED")\n'
                '    raise OSError("synthetic database failure")\n',
                encoding="utf8",
            )
            env = dict(os.environ)
            env["NEON_DATABASE_URL"] = "postgresql://test-only"
            env["PYTHONPATH"] = temp
            command = [sys.executable] + shlex.split(match.group(1))[1:]
            result = subprocess.run(command, cwd=root, env=env,
                                    capture_output=True, text=True, timeout=15)
            self.assertNotEqual(result.returncode, 0, "fake connection must fail closed")
            self.assertIn("GDELT_CHECKPOINT_READER_REACHED", result.stdout,
                          "collector must import scripts.neon_mirror and reach private checkpoint reader")
            self.assertIn("Neon checkpoint unavailable", result.stderr)


if __name__ == "__main__":
    unittest.main()
