"""Direct D1 polling must advance the paired heartbeat after an actual check."""
import io
import json
import os
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import collect_centcom as centcom
from scripts import collect_marad as marad


FIRST = datetime(2026, 12, 18, 13, tzinfo=timezone.utc)
SECOND = FIRST + timedelta(minutes=15)
OLD = [{"url": "https://example.test/official", "title": "Original title"}]
CORRECTED = [{"url": "https://example.test/official", "title": "Corrected title"}]


class CollectorHeartbeatTest(unittest.TestCase):
    def collect_twice(self, name, direct, second_items):
        with TemporaryDirectory() as directory:
            data = Path(directory) / "data.json"
            status = Path(directory) / "status.json"
            route = {"REGIONAL_COLLECTOR_DIRECT_D1": "1" if direct else ""}
            if name == "centcom":
                fetch = (patch.object(centcom, "fetch", return_value=b"unused"),
                         patch.object(centcom, "parse_rss", side_effect=[
                             ("DVIDS", OLD, FIRST, 1), ("DVIDS", second_items, FIRST, 1)
                         ]))
                clock = patch.object(centcom, "utcnow", side_effect=[FIRST, SECOND])
                paths = {"DATA_FILE": data, "STATUS_FILE": status}
                collector = centcom
            else:
                fetch = (patch.object(marad, "get_official_html", return_value="unused"),
                         patch.object(marad, "parse", side_effect=[(OLD, 1), (second_items, 1)]))
                clock = patch.object(marad, "datetime", wraps=datetime)
                paths = {"NEWS_PATH": data, "STATUS_PATH": status}
                collector = marad
            with (patch.dict(os.environ, route), patch.multiple(collector, **paths),
                  fetch[0], fetch[1], clock as mocked_clock, redirect_stdout(io.StringIO())):
                if name == "marad":
                    mocked_clock.now.side_effect = [FIRST, SECOND]
                self.assertEqual(collector.main(), 0)
                previous_payload = json.loads(data.read_text(encoding="utf-8"))
                previous_status = json.loads(status.read_text(encoding="utf-8"))
                self.assertEqual(collector.main(), 0)
                return (previous_payload, previous_status, json.loads(data.read_text(encoding="utf-8")),
                        json.loads(status.read_text(encoding="utf-8")))

    def test_centcom_direct_quiet_poll_advances_heartbeat_not_data(self):
        old, before, new, after = self.collect_twice("centcom", True, OLD)
        self.assertEqual(old, new)
        self.assertEqual(before["checked_at"], centcom.iso(FIRST))
        self.assertEqual(after["checked_at"], centcom.iso(SECOND))
        self.assertEqual(after["state"], "ok")

    def test_centcom_direct_title_correction_can_publish_even_when_metadata_unchanged(self):
        old, before, new, after = self.collect_twice("centcom", True, CORRECTED)
        self.assertEqual(old["items"], OLD)
        self.assertEqual(new["items"], CORRECTED)
        self.assertEqual(after["items"], before["items"])
        self.assertEqual(after["latest_news_publication"], before["latest_news_publication"])
        self.assertEqual(after["checked_at"], centcom.iso(SECOND))

    def test_centcom_legacy_quiet_poll_still_throttles_heartbeat(self):
        old, before, new, after = self.collect_twice("centcom", False, OLD)
        self.assertEqual(old, new)
        self.assertEqual(before, after)

    def test_marad_direct_quiet_poll_advances_heartbeat_not_data(self):
        old, before, new, after = self.collect_twice("marad", True, OLD)
        self.assertEqual(old, new)
        self.assertEqual(before["checked_at"], marad.iso(FIRST))
        self.assertEqual(after["checked_at"], marad.iso(SECOND))
        self.assertEqual(after["state"], "ok")

    def test_marad_direct_title_correction_can_publish_even_when_count_unchanged(self):
        old, before, new, after = self.collect_twice("marad", True, CORRECTED)
        self.assertEqual(old["items"], OLD)
        self.assertEqual(new["items"], CORRECTED)
        self.assertEqual(after["count"], before["count"])
        self.assertEqual(after["official_active_count"], before["official_active_count"])
        self.assertEqual(after["checked_at"], marad.iso(SECOND))

    def test_marad_legacy_quiet_poll_still_throttles_heartbeat(self):
        old, before, new, after = self.collect_twice("marad", False, OLD)
        self.assertEqual(old, new)
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
