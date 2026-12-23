"""News RSS feeds that answer GitHub but refuse the Cloudflare Worker.

Maariv has answered the Editor Worker with HTTP 403 since 18.12.2026 while the
same public feed opens from GitHub. The analyst collector already runs every 15
minutes and writes its snapshot to D1, so it carries these feeds along as
`news_feeds`; the Editor applies its usual news filter to them.

One plain request per URL with our own User-Agent. A refusal (403, 429, a bot
challenge) is recorded as an error, never retried or worked around, and never
affects the analyst part of the snapshot.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import html
import re
import urllib.error
import urllib.parse
import urllib.request
from xml.etree import ElementTree as ET

UA = "RegionalWatch/1.0 (+https://regional-watch.pages.dev; public noncommercial OSINT)"
MAX_RESPONSE = 400_000
MAX_ITEMS = 60
MAX_AGE = timedelta(hours=72)
FEEDS = (
    {"name": "Maariv", "urls": (
        "https://www.maariv.co.il/rss/rsschadashot",
        "https://www.maariv.co.il/rss/rssfeedspolitimedini",
    )},
)


def fetch(url: str) -> bytes:
    host = urllib.parse.urlsplit(url).hostname
    request = urllib.request.Request(url, headers={
        "User-Agent": UA, "Accept": "application/rss+xml,application/xml,text/xml"})
    with urllib.request.urlopen(request, timeout=12) as response:
        final = urllib.parse.urlsplit(response.url)
        if final.scheme != "https" or final.hostname != host:
            raise ValueError("unexpected off-domain redirect")
        body = response.read(MAX_RESPONSE + 1)
    if len(body) > MAX_RESPONSE:
        raise ValueError("feed exceeds maximum")
    return body


def _text(node: ET.Element, tag: str, limit: int) -> str:
    # <description> holds escaped HTML: an image, then the text.
    raw = re.sub(r"<[^>]+>", " ", node.findtext(tag) or "")
    return re.sub(r"\s+", " ", html.unescape(raw)).strip()[:limit]


def parse(xml: bytes, host: str, now: datetime) -> list[dict]:
    root = ET.fromstring(xml)
    if root.tag != "rss":
        raise ValueError("not an RSS document")
    out = []
    for node in root.iter("item"):
        link = (node.findtext("link") or "").strip()
        try:
            url = urllib.parse.urlsplit(link)
            published = parsedate_to_datetime((node.findtext("pubDate") or "").strip())
        except (TypeError, ValueError, IndexError):
            continue
        if published.tzinfo is None or not now - MAX_AGE <= published <= now + timedelta(minutes=10):
            continue
        title = _text(node, "title", 260)
        if not title or url.scheme != "https" or url.hostname != host or len(link) > 1000:
            continue
        out.append({
            "title": title,
            "summary": _text(node, "description", 340),
            "link": link,
            "published_at": published.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        })
    return out


def collect(now: datetime, fetcher=fetch, feeds=FEEDS) -> list[dict]:
    result = []
    for feed in feeds:
        items, errors, loaded = {}, [], 0
        for url in feed["urls"]:
            try:
                for item in parse(fetcher(url), urllib.parse.urlsplit(url).hostname, now):
                    items.setdefault(item["link"], item)
                loaded += 1
            except urllib.error.HTTPError as exc:
                errors.append(f"HTTP {exc.code}")
            except (OSError, ValueError, ET.ParseError) as exc:
                errors.append(type(exc).__name__)
        newest = sorted(items.values(), key=lambda x: x["published_at"], reverse=True)
        result.append({
            "name": feed["name"],
            "state": "ok" if loaded else "error",
            "error": errors[0] if errors else None,
            "checked_at": now.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "items": newest[:MAX_ITEMS],
        })
    return result
