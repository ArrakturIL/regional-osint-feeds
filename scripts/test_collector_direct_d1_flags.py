"""The same fail-closed rollout is used by collectors and the reconciling job."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from scripts.collector_direct_d1_flags import load_direct_sources


class DirectRolloutTests(unittest.TestCase):
    def test_parser_rejects_unknown_duplicate_and_string_source_lists(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'test.json'
            for keys in (['gdelt', 'unknown'], ['adsb', 'adsb'], 'adsb', [False]):
                with self.subTest(keys=keys):
                    path.write_text(json.dumps({'direct_sources': keys}), encoding='utf8')
                    with self.assertRaises(ValueError):
                        load_direct_sources(path)

    def test_file_selects_only_named_source_and_cli_never_defaults_to_neon_on_error(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'test.json'
            path.write_text('{"direct_sources":["adsb"]}', encoding='utf8')
            def run(key):
                return subprocess.run([sys.executable, '-m', 'scripts.collector_direct_d1_flags',
                                       key, '--config', str(path)], capture_output=True, text=True)
            self.assertEqual(run('adsb').stdout.strip(), 'true')
            self.assertEqual(run('gdelt').stdout.strip(), 'false')
            path.unlink()
            result = run('gdelt')
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, '')
