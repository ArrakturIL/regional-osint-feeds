import json
from datetime import datetime, timezone
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock
import urllib.error

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect_analysts
import news_feed_mirror as mirror

NOW = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc)
HOST = "www.maariv.co.il"


def item(n, date="Wed, 23 Dec 2026 11:11:55 GMT", link=None, title="הכנסת אישרה את התקציב"):
    link = link or f"https://{HOST}/news/politics/article-{n}"
    return (f"<item><title>{title}</title><link>{link}</link><description>&lt;img src=&apos;x&apos; /&gt;&lt;br/&gt;"
            f"יו&quot;ר הוועדה&lt;br/&gt;</description><pubDate>{date}</pubDate></item>")


def rss(*items):
    return ("<rss version=\"2.0\"><channel>" + "".join(items) + "</channel></rss>").encode()


def refused(url):
    raise urllib.error.HTTPError(url, 403, "Forbidden", {}, None)


class NewsFeedMirror(unittest.TestCase):
    def test_items_are_plain_text_with_utc_time(self):
        [row] = mirror.parse(rss(item(1)), HOST, NOW)
        self.assertEqual(row, {
            "title": "הכנסת אישרה את התקציב", "summary": 'יו"ר הוועדה',
            "link": f"https://{HOST}/news/politics/article-1", "published_at": "2026-12-23T11:11:55Z"})

    def test_old_future_foreign_and_insecure_items_are_dropped(self):
        rows = mirror.parse(rss(
            item(1, date="Sat, 19 Dec 2026 11:00:00 GMT"), item(2, date="Thu, 24 Dec 2026 11:00:00 GMT"),
            item(3, link="https://example.org/x"), item(4, link=f"http://{HOST}/x"), item(5, date="вчера")), HOST, NOW)
        self.assertEqual(rows, [])

    def test_two_feeds_merge_without_repeats(self):
        [feed] = mirror.collect(NOW, lambda url: rss(item(1), item(2)) if "chadashot" in url else rss(item(2), item(3)))
        self.assertEqual((feed["name"], feed["state"], feed["error"], len(feed["items"])), ("Maariv", "ok", None, 3))

    def test_refusal_is_reported_once_and_not_retried(self):
        calls = []
        [feed] = mirror.collect(NOW, lambda url: (calls.append(url), refused(url)))
        self.assertEqual((feed["state"], feed["error"], feed["items"]), ("error", "HTTP 403", []))
        self.assertEqual(len(calls), len(set(calls)))

    def test_html_challenge_page_is_an_error(self):
        [feed] = mirror.collect(NOW, lambda url: b"<html><body>Just a moment</body></html>")
        self.assertEqual((feed["state"], feed["items"]), ("error", []))

    def test_analyst_snapshot_carries_feeds_and_survives_their_failure(self):
        post = {"id": "s:1", "source_id": "s", "published_at": "2026-12-23T10:00:00Z", "body": "x"}
        config = {"schema_version": 1, "analysts": [{"id": "a", "sources": [
            {"id": "s", "enabled": True, "type": "telegram_public", "feed": "https://t.me/s/x"}]}]}
        for fetcher, state in ((lambda url: rss(item(1)), "ok"), (refused, "error")):
            with tempfile.TemporaryDirectory() as tmp, \
                    mock.patch.multiple(collect_analysts, CONFIG=Path(tmp, "c"), OUT=Path(tmp, "o"), STATUS=Path(tmp, "s"),
                                        now_utc=lambda: NOW, fetch_public=lambda url: ("", 200),
                                        telegram_posts=lambda *a: [dict(post)]), \
                    mock.patch.object(mirror, "fetch", fetcher), mock.patch("builtins.print"):
                Path(tmp, "c").write_text(json.dumps(config), encoding="utf-8")
                self.assertEqual(collect_analysts.main(), 0)
                data = json.loads(Path(tmp, "o").read_text(encoding="utf-8"))
                self.assertEqual(json.loads(Path(tmp, "s").read_text(encoding="utf-8"))["state"], "ok")
            self.assertEqual([x["id"] for x in data["items"]], ["s:1"])
            self.assertEqual([(f["name"], f["state"]) for f in data["news_feeds"]], [("Maariv", state)])


if __name__ == "__main__":
    unittest.main()
