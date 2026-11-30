import { localized, respond } from './read-core.mjs';
import { sourceText } from './shared.mjs';
import { allowedOnPage, scriptLanguage } from './display-policy.mjs';

export async function readLocalizedAnalysts(request, env, analystService, lang, path) {
  const r = await analystService.fetch(request, { DB: env.CORE_DB, AI: env.AI });
  if (!r.ok) return r;
  const old = await r.json(),
    profiles = path === '/api/analysts',
    detail = !profiles && path !== '/api/analyst-posts';
  const items = profiles ? old.analysts || [] : detail ? [old] : old.posts || [];
  const kind = profiles ? 'profile' : 'analyst';
  const ids = items
    .map(x => x?.id)
    .filter(x => typeof x === 'string' && x.length <= 180)
    .slice(0, 100);
  const cached = new Map();
  if (ids.length) {
    const sql =
      "SELECT item_id,source_hash,title,body,commentary,quality_score FROM regional_i18n WHERE kind=? AND language='he' AND item_id IN (" +
      ids.map(() => '?').join(',') +
      ')';
    const rows = await env.CORE_DB.prepare(sql)
      .bind(kind, ...ids)
      .all();
    for (const t of rows.results || []) cached.set(t.item_id, t);
  }
  const names = lang === 'he' && !profiles ? await hebrewAnalystNames(env.CORE_DB) : null;
  // 30.11 (owner, variant «б»): an analyst who writes in Hebrew is shown on the
  // HE page in his own words — the original post — not as a translation of our
  // Russian retelling.
  const originals = lang === 'he' && !profiles ? await hebrewOriginals(env.CORE_DB, items) : new Map();
  const shown = await Promise.all(
    items.map(async item => {
      const own = originals.get(item.id);
      const t = own
        ? {
            title: own.title,
            body: own.body,
            comment: '',
            content_language: 'he',
            translation_status: 'source',
          }
        : await localized(
            env.CORE_DB,
            kind,
            item.id,
            sourceText(kind, item),
            lang,
            cached.get(item.id) || {},
          );
      // B4: RU/AR text is not shown on a page in another language until translated.
      if (!allowedOnPage(lang, scriptLanguage(t.title) || t.content_language)) return null;
      const displayLanguage = t.content_language;
      const native = displayLanguage === lang && t.translation_status === 'source';
      const state = native
        ? 'original'
        : t.translation_status === 'available'
          ? 'translated'
          : t.translation_status === 'needs_review'
            ? 'needs_review'
            : 'pending';
      const available = state === 'original' || state === 'translated';
      const label =
        state === 'original'
          ? lang === 'he'
            ? 'שפת המקור'
            : 'Оригинал'
          : state === 'translated'
            ? lang === 'he'
              ? 'תורגם'
              : 'Переведено'
            : state === 'needs_review'
              ? lang === 'he'
                ? 'בבדיקת תרגום'
                : 'Перевод проверяется'
              : lang === 'he'
                ? 'ממתין לתרגום'
                : 'Перевод ожидается';
      const attrs = {
        content_language: displayLanguage,
        translation_status: t.translation_status,
        translation_state: state,
        translation_label: label,
        translation_available: available,
        requested_language: lang,
        source_language: item.original_language || 'ru',
        translation: {
          state,
          label,
          available,
          requested_language: lang,
          display_language: displayLanguage,
          source_language: item.original_language || 'ru',
        },
      };
      return profiles
        ? { ...item, display_name: t.title, description: t.body, ...attrs }
        : {
            ...item,
            headline: t.title,
            summary: t.body,
            short_quote: t.comment,
            ...(names ? { analyst: names.get(item.analyst) || '' } : {}),
            ...attrs,
          };
    }),
  );
  const translated = shown.filter(Boolean);
  if (profiles) return respond({ requested_language: lang, analysts: translated });
  if (detail) return translated[0] ? respond(translated[0]) : respond({ error: 'translation_pending' }, 404);
  return respond({
    requested_language: lang,
    posts: translated,
    // 22.11: «Показать ещё» needs the source page's has_more.
    has_more: Boolean(old.has_more),
    post_count: translated.length,
    withheld_count: shown.length - translated.length,
    localized_count: translated.filter(x => x.content_language === lang).length,
    translation_summary: {
      available: translated.filter(x => x.translation_available).length,
      pending: translated.filter(x => x.translation_state === 'pending').length,
      needs_review: translated.filter(x => x.translation_state === 'needs_review').length,
      original: translated.filter(x => x.translation_state === 'original').length,
      translated: translated.filter(x => x.translation_state === 'translated').length,
    },
    disclaimer:
      lang === 'he'
        ? 'פרשנויות הכותבים אינן בהכרח עובדות שאומתו באופן עצמאי.'
        : 'Авторские аналитические материалы, утверждения требуют независимой проверки.',
  });
}

// Author names on the HE page come from the translated analyst profiles
// (keyed by the original display name, which posts carry).
async function hebrewAnalystNames(db) {
  try {
    const rows = await db
      .prepare(
        "SELECT a.display_name name,t.title he FROM analysts a JOIN regional_i18n t ON t.kind='profile' AND t.item_id=a.id AND t.language='he' WHERE t.quality_score>=85",
      )
      .all();
    return new Map((rows.results || []).filter(x => scriptLanguage(x.he) === 'he').map(x => [x.name, x.he]));
  } catch {
    return new Map();
  }
}

// Hebrew originals of analyst posts (analyst_items.body). A Telegram post has
// no title: the first sentence (≤ 140 characters, cut at a word) is the title,
// the rest — up to 600 characters — the body.
export function hebrewOriginalParts(text) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (scriptLanguage(clean) !== 'he') return null;
  const end = clean.search(/[.!?…](\s|$)/u);
  let title = end > 0 && end < 140 ? clean.slice(0, end + 1) : clean.slice(0, 140);
  if (title.length < clean.length && !/[.!?…]$/u.test(title)) title = title.replace(/\s+\S*$/u, '') + '…';
  const rest = clean.slice(title.replace(/…$/u, '').length).trim();
  const body = rest.length > 600 ? rest.slice(0, 600).replace(/\s+\S*$/u, '') + '…' : rest;
  return { title, body };
}
async function hebrewOriginals(db, items) {
  const ids = items
    .filter(x => x?.original_language === 'he' && typeof x.id === 'string')
    .map(x => x.id)
    .slice(0, 100);
  if (!ids.length) return new Map();
  try {
    const rows = await db
      .prepare(
        'SELECT p.id,i.body FROM analyst_publications p JOIN analyst_items i ON i.id=p.item_id WHERE p.id IN (' +
          ids.map(() => '?').join(',') +
          ')',
      )
      .bind(...ids)
      .all();
    const out = new Map();
    for (const r of rows.results || []) {
      const parts = hebrewOriginalParts(r.body);
      if (parts) out.set(r.id, parts);
    }
    return out;
  } catch {
    return new Map();
  }
}
