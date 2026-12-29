// 11.12 (owner): search across the feed and the dossiers — the Russian, the
// Hebrew and the original text. D1 has no full-text index here, so this is a
// scan over a time window: the feed keeps 7 days (~450 rows), dossiers 45 days
// (~110 rows). SQLite folds case for ASCII only, so a Russian query also tries
// its lower-case and capitalised forms.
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

const STOP = new Set(
  'и в во на с со к ко о об у а но по из за от до для при не the of in and to a'.split(' '),
);
const WORDS_MAX = 6;

// 29.12: each word is looked for on its own, in any order («переговоры Израиля
// и Ливана» finds «Израиль и Ливан: переговоры»). A word is a list of forms:
// as typed, lower-case, capitalised; Latin is lower-cased on both sides.
export function searchWords(q) {
  const typed = q
    .split(/\s+/)
    .map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, ''))
    .filter(Boolean);
  const main = typed.filter(w => !STOP.has(w.toLocaleLowerCase('ru')));
  const list = [...new Set(main.length ? main : typed.length ? typed : [q])].slice(0, WORDS_MAX);
  return list.map(word => {
    const stem = russianStem(word);
    const lower = stem.toLocaleLowerCase('ru');
    const capital = lower.charAt(0).toLocaleUpperCase('ru') + lower.slice(1);
    return [...new Set([stem, lower, capital].map(x => x.replace(/[A-Z]+/g, m => m.toLowerCase())))];
  });
}

// SQL condition over the columns; parameters are numbered from `first`, so a
// form is bound once however many columns there are. instr(), not LIKE: D1
// refuses LIKE patterns over 50 bytes, that is 25 Cyrillic or Hebrew letters,
// and every longer query answered 503.
export function searchWhere(columns, q, first = 1) {
  const args = [];
  const words = searchWords(q).map(forms => {
    const any = forms.flatMap(form => {
      const n = first + args.push(form) - 1;
      return columns.map(c => 'instr(lower(' + c + '),?' + n + ')>0');
    });
    return '(' + any.join(' OR ') + ')';
  });
  return { sql: '(' + words.join(' AND ') + ')', args };
}

// Feed: event groups whose member article matches in the original, the
// Russian or the cached Hebrew text.
export async function newsEventIdsForQuery(db, q, sinceMs) {
  const columns = ['n.headline', 'n.summary', 'n.headline_ru', 'n.summary_ru', 't.title', 't.body'];
  const where = searchWhere(columns, q, 2);
  const sql =
    'SELECT DISTINCT m.event_id FROM news_items n JOIN news_event_members m ON m.article_id=n.id' +
    " LEFT JOIN regional_i18n t ON t.kind='news' AND t.item_id=n.id AND t.language='he'" +
    ' WHERE n.published_ms>=?1 AND ' +
    where.sql +
    ' LIMIT 400';
  const rows = await db
    .prepare(sql)
    .bind(sinceMs, ...where.args)
    .all();
  return new Set((rows.results || []).map(r => r.event_id));
}

// Dossiers: the whole payload holds RU and HE titles, summaries, the timeline
// and the original headlines of its sources.
export async function storyIdsForQuery(db, q, sinceMs) {
  const where = searchWhere(['payload'], q, 2);
  const sql = 'SELECT event_id FROM monitor_events WHERE updated_at_ms>=?1 AND ' + where.sql + ' LIMIT 300';
  const rows = await db
    .prepare(sql)
    .bind(sinceMs, ...where.args)
    .all();
  return new Set((rows.results || []).map(r => r.event_id));
}
