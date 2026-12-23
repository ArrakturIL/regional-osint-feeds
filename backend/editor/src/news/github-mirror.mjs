// 23.12: news feeds that refuse the Worker but open from GitHub (Maariv: 403
// here since 18.12). The analyst collector fetches them every 15 minutes and
// stores them in its D1 snapshot as `news_feeds` (scripts/news_feed_mirror.py).
// The Worker does not call these sites itself.
import { accept } from './rss.mjs';

export const VIA_GITHUB = new Set(['maariv']);
const MAX_AGE_MS = 3 * 3600000;
const MAX_ITEMS = 60;

const failed = (feed, error, http = null) => ({ name: feed[0], state: 'error', http, error, items: [] });

export async function loadFromGithub(env, feed, now) {
  let found;
  try {
    const row = await env.CORE_DB.prepare(
      "SELECT json_extract(data_json,'$.news_feeds') AS feeds FROM regional_collector_cache WHERE source_key='analysts'",
    ).first();
    found = JSON.parse(row?.feeds || '[]').find(x => x?.name === feed[0]);
  } catch {
    return failed(feed, 'GitHub mirror unavailable');
  }
  if (!found || !Array.isArray(found.items)) return failed(feed, 'GitHub mirror missing');
  const checked = Date.parse(found.checked_at);
  if (!(checked > now - MAX_AGE_MS && checked < now + 600000)) return failed(feed, 'GitHub mirror stale');
  if (found.state !== 'ok') {
    const error = String(found.error || 'error').slice(0, 60);
    return failed(feed, 'GitHub: ' + error, Number(/^HTTP (\d{3})$/.exec(error)?.[1]) || null);
  }
  const host = new URL(feed[1]).hostname;
  const items = found.items
    .slice(0, MAX_ITEMS)
    .map(x =>
      accept(
        { title: x?.title, summary: x?.summary, link: x?.link, pub: Date.parse(x?.published_at) },
        feed,
        now,
      ),
    )
    .filter(x => x && new URL(x.link).hostname === host);
  return { name: feed[0], state: items.length ? 'ok' : 'empty', http: 200, error: null, items };
}
