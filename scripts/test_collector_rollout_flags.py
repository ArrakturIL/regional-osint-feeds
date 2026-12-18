"""Regression gates for source-by-source GitHub JSON writeback retirement."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from scripts.collector_rollout_flags import selected_sources, source_enabled

ROOT = Path(__file__).resolve().parents[1]


class TestCanaryPromotion(unittest.TestCase):
    def test_config_promotes_all_eight_after_live_reader_acceptance(self):
        selected = selected_sources(ROOT / 'config/collector-rollout.json')
        self.assertEqual(selected, {
            'analysts', 'centcom', 'copernicus', 'gdelt',
            'marad', 'news_translation', 'satellite', 'unosat',
        })
        for source in selected:
            self.assertTrue(source_enabled(source, selected))

    def test_rejects_unrecognized_source_and_duplicate_entries(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'policy.json'
            for entries in [['gdelt', 'gdelt'], ['../secret'], ['all'], ['gdelt', 12]]:
                path.write_text(json.dumps({'schema_version': 1, 'stage': 'canary', 'sources': entries}), encoding='utf8')
                with self.subTest(entries=entries), self.assertRaises((ValueError, TypeError)):
                    selected_sources(path)

    def test_unknown_source_fails_closed_even_when_approved_list_exists(self):
        with self.assertRaises(ValueError):
            source_enabled('../other', {'gdelt'})

if __name__ == '__main__':
    unittest.main()
