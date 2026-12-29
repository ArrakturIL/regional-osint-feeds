import { sourceText } from './shared.mjs';
import { allowedOnPage, scriptLanguage } from './display-policy.mjs';
import { respond, localized, fieldLocale } from './read-core.mjs';

export async function readLocalizedEditorialNotes(env, lang, lim) {
  const cols = 'SELECT n.id,n.headline,n.text,n.source_url,n.published_ms,n.author,n.verified_note';
  const joined =
    " FROM editorial_notes n LEFT JOIN regional_i18n t ON t.kind='editorial' AND t.item_id=n.id AND t.language='he'";
  const ext =
    ',t.source_hash he_hash,t.title he_title,t.body he_body,t.commentary he_comment,t.quality_score he_quality';
  const sql =
    lang === 'he'
      ? cols + ext + joined + ' ORDER BY n.published_ms DESC LIMIT ?'
      : cols + ' FROM editorial_notes n ORDER BY n.published_ms DESC LIMIT ?';
  const rows = await env.NEWS_DB.prepare(sql).bind(lim).all();
  const read = await Promise.all(
    (rows.results || []).map(async n => {
      const cache =
        lang === 'he'
          ? {
              source_hash: n.he_hash,
              title: n.he_title,
              body: n.he_body,
              commentary: n.he_comment,
              quality_score: n.he_quality,
            }
          : null;
      const t = await localized(env.NEWS_DB, 'editorial', n.id, sourceText('editorial', n), lang, cache);
      // B4: no Russian note on the Hebrew page; it appears once translated.
      if (!allowedOnPage(lang, scriptLanguage(t.title) || t.content_language)) return null;
      const note = {
        id: n.id,
        headline: t.title,
        text: t.body,
        source_url: n.source_url,
        published_ms: n.published_ms,
        author: n.author,
        // 21.11: verified_note is written in Russian only; ?lang=he leaves it out.
        verified_note: lang === 'he' ? null : n.verified_note,
        content_language: t.content_language,
      };
      const locale = fieldLocale(
        note,
        lang === 'he' ? ['headline', 'text'] : ['headline', 'text', 'verified_note'],
        lang,
        t.translation_status,
      );
      const status = locale.field_translation_status;
      const good = new Set(['source', 'available', 'not_applicable']);
      const coreReady = ['headline', 'text'].every(k => good.has(status[k]));
      return {
        ...note,
        ...locale,
        core_translation_status: coreReady
          ? 'available'
          : ['headline', 'text'].some(k => status[k] === 'needs_review')
            ? 'needs_review'
            : 'pending',
        pending_fields: Object.keys(status).filter(
          k => status[k] === 'pending' || status[k] === 'needs_review',
        ),
      };
    }),
  );
  const notes = read.filter(Boolean);
  return respond({
    requested_language: lang,
    notes,
    withheld_count: read.length - notes.length,
    localized_count: notes.filter(x => x.localization_complete).length,
  });
}
