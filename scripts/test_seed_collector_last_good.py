"""Behavioral fixtures for the isolated D1 checkpoint boundary."""
import contextlib
import io
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import collect_centcom, collect_marad, collect_unosat
from scripts import seed_collector_last_good as seed
from scripts.neon_mirror import canonical_hash

ROOT = Path(__file__).resolve().parents[1]
CHECKED = "2026-11-17T00:00:00Z"
CHECKED_MS = 1794873600000


class SQLiteFixture:
    """D1 query interface backed by the actual SQL schema and SQLite."""
    def __init__(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript((ROOT / "storage/cloudflare/001_regional_collector_cache.sql").read_text())
        self.queries = []

    def put(self, source, data, status, *, checked_ms=CHECKED_MS, checksum=None):
        self.db.execute(
            "INSERT INTO regional_collector_cache VALUES (?,?,?,?,?,?,?)",
            (source, checked_ms, json.dumps(data), json.dumps(status),
             checksum or canonical_hash(data), canonical_hash(status), CHECKED_MS),
        )

    def query(self, sql, params):
        self.queries.append((sql, params))
        return [dict(row) for row in self.db.execute(sql, params)]


class LastGoodSeeding(unittest.TestCase):
    def setUp(self):
        self.d1 = SQLiteFixture()
        self.addCleanup(self.d1.db.close)
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.data_dir = Path(self.directory.name)

    def _materialize(self, source, data, status):
        self.d1.put(source, data, status)
        with patch.object(seed, "checkpoint_client", return_value=self.d1), \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(
                seed.main(["--source", source, "--data-dir", str(self.data_dir)]), 0,
            )
        data_path, status_path = [self.data_dir / name for name in seed.SOURCE_FILES[source]]
        return data_path, status_path

    def test_centcom_failure_keeps_verified_payload_not_the_frozen_checkout(self):
        (self.data_dir / "centcom-news.json").write_text('{"items":["frozen"]}')
        data = {"source": "centcom_dvids", "items": [{"title": "verified"}]}
        status = {"source": "centcom_dvids", "state": "ok", "checked_at": CHECKED}
        data_path, status_path = self._materialize("centcom", data, status)
        with patch.object(collect_centcom, "DATA_FILE", data_path), \
             patch.object(collect_centcom, "STATUS_FILE", status_path), \
             patch.object(collect_centcom, "fetch", side_effect=TimeoutError()), \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(collect_centcom.main(), 1)
        self.assertEqual(json.loads(data_path.read_text()), data)
        self.assertEqual(json.loads(status_path.read_text())["state"], "error")

    def test_marad_failure_keeps_verified_payload_not_the_frozen_checkout(self):
        (self.data_dir / "marad-advisories.json").write_text('{"items":["frozen"]}')
        data = {"source": "marad_advisories", "items": [{"title": "verified"}]}
        status = {"source": "marad_advisories", "state": "ok", "checked_at": CHECKED}
        data_path, status_path = self._materialize("marad", data, status)
        with patch.object(collect_marad, "NEWS_PATH", data_path), \
             patch.object(collect_marad, "STATUS_PATH", status_path), \
             patch.object(collect_marad, "get_official_html", side_effect=TimeoutError()), \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(collect_marad.main(), 1)
        self.assertEqual(json.loads(data_path.read_text()), data)
        self.assertEqual(json.loads(status_path.read_text())["state"], "error")

    def test_unosat_connectivity_failure_preserves_both_seeded_files(self):
        data = {"source": "unosat_analysis", "products": [{"service_id": "verified"}]}
        status = {"source": "unosat_analysis", "state": "ok", "checked_at": CHECKED}
        data_path, status_path = self._materialize("unosat", data, status)
        with patch.object(collect_unosat, "OUT", data_path), \
             patch.object(collect_unosat, "STATUS", status_path), \
             patch.object(collect_unosat, "collect", side_effect=TimeoutError()), \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(collect_unosat.main(), 0)
        self.assertEqual(json.loads(data_path.read_text()), data)
        self.assertEqual(json.loads(status_path.read_text()), status)

    def test_prefers_pinned_database_and_discovers_only_exact_core_name_otherwise(self):
        auth = {"CLOUDFLARE_D1_API_TOKEN": "dedicated", "CLOUDFLARE_ACCOUNT_ID": "account"}
        with patch.dict(os.environ, dict(auth, REGIONAL_CORE_D1_DATABASE_ID="core-id"), clear=True), \
             patch.object(seed, "D1Client") as factory:
            client = seed.checkpoint_client()
            factory.assert_called_once_with("account", "core-id", "dedicated")
            client.discover_database_id.assert_not_called()
        with patch.dict(os.environ, auth, clear=True), patch.object(seed, "D1Client") as factory:
            factory.return_value.discover_database_id.return_value = "resolved-core-id"
            client = seed.checkpoint_client()
            factory.assert_called_once_with("account", "discover", "dedicated")
            client.discover_database_id.assert_called_once_with("regional-osint")
            self.assertEqual(client.database_id, "resolved-core-id")

    def test_corrupt_or_wrong_source_never_touches_local_files(self):
        local = self.data_dir / "centcom-news.json"
        local.write_text("frozen")
        status = {"source": "centcom_dvids", "state": "ok", "checked_at": CHECKED}
        for data, checksum in [
            ({"source": "centcom_dvids", "items": []}, "a" * 64),
            ({"source": "marad_advisories", "items": []}, None),
        ]:
            with self.subTest(data=data, checksum=checksum):
                self.d1.db.execute("DELETE FROM regional_collector_cache")
                self.d1.put("centcom", data, status, checksum=checksum)
                with patch.object(seed, "checkpoint_client", return_value=self.d1), \
                     contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(seed.main(
                        ["--source", "centcom", "--data-dir", str(self.data_dir)],
                    ), 1)
                self.assertEqual(local.read_text(), "frozen")
                self.assertFalse((self.data_dir / "centcom-status.json").exists())


if __name__ == "__main__":
    unittest.main()
