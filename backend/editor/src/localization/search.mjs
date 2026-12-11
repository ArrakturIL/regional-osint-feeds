// 11.12 (owner): search across the feed and the dossiers — the Russian, the
// Hebrew and the original text. D1 has no full-text index here, so this is a
// LIKE over a time window: the feed keeps 7 days (~450 rows), dossiers 45 days
// (~110 rows). SQLite's LIKE folds case for ASCII only, so a Russian query also
// tries its lower-case and capitalised forms.
export const SEARCH_MIN = 2,
  SEARCH_MAX = 80;

export function searchQuery(raw) {
  if (raw === null || raw === undefined) return { q: '' };
  const q = String(raw).replace(/\s+/g, ' ').trim();
  if (!q) return { q: '' };
  if (q.length < SEARCH_MIN || q.length > SEARCH_MAX) return { error: 'invalid_query' };
  return { q };
}

// Russian declines: «Хезболла» must find «Хезболлы», «Израиль» — «Израиля».
// The last word (4+ Cyrillic letters) loses its vowel/soft ending: «Газа» → «Газ».
export function russianStem(q) {
  return q.replace(/(?<![А-Яа-яЁё])([А-Яа-яЁё]{3,}?)[аяыиуюеоёйь]{1,2}$/u, (m, root) =>
    m.length >= 4 ? root : m,
  );
}

export function searchPatterns(q) {
  const esc = s => s.replace(/[\\%_]/g, c => '\\' + c);
  q = russianStem(q);
  const lower = q.toLocaleLowerCase('ru');
  const capital = lower.charAt(0).toLocaleUpperCase('ru') + lower.slice(1);
  return [...new Set([q, lower, capital])].map(s => '%' + esc(s) + '%');
}

const like = (columns, n) =>
  '(' + columns.flatMap(c => Array.from({ length: n }, () => c + " LIKE ? ESCAPE '\\'")).join(' OR ') + ')';
const binds = (columns, patterns) => columns.flatMap(() => patterns);

// Feed: event groups whose member article matches in the original, the
// Russian or the cached Hebrew text.
export async function newsEventIdsForQuery(db, q, sinceMs) {
  const patterns = searchPatterns(q);
  const columns = ['n.headline', 'n.summary', 'n.headline_ru', 'n.summary_ru', 't.title', 't.body'];
  const sql =
    'SELECT DISTINCT m.event_id FROM news_items n JOIN news_event_members m ON m.article_id=n.id' +
    " LEFT JOIN regional_i18n t ON t.kind='news' AND t.item_id=n.id AND t.language='he'" +
    ' WHERE n.published_ms>=? AND ' +
    like(columns, patterns.length) +
    ' LIMIT 400';
  const rows = await db
    .prepare(sql)
    .bind(sinceMs, ...binds(columns, patterns))
    .all();
  return new Set((rows.results || []).map(r => r.event_id));
}

// Dossiers: the whole payload holds RU and HE titles, summaries, the timeline
// and the original headlines of its sources.
export async function storyIdsForQuery(db, q, sinceMs) {
  const patterns = searchPatterns(q);
  const sql =
    'SELECT event_id FROM monitor_events WHERE updated_at_ms>=? AND ' +
    like(['payload'], patterns.length) +
    ' LIMIT 300';
  const rows = await db
    .prepare(sql)
    .bind(sinceMs, ...patterns)
    .all();
  return new Set((rows.results || []).map(r => r.event_id));
}
