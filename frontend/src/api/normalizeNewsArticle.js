// Owner 21.11: «Срочно» ages out. After URGENT_TTL_MS an urgent item reads as
// «Важно» everywhere on the site; the stored tier is unchanged.
export const URGENT_TTL_MS = 6 * 3600e3;
export function effectiveTier(tier, publishedMs, now = Date.now()) {
  return tier === 'urgent' && Number.isFinite(publishedMs) && now - publishedMs > URGENT_TTL_MS
    ? 'important'
    : tier;
}
// 30.11 (owner): «Хроника событий: …» — France 24 marks live blogs «Live:»,
// and the label was translated into the headline. A live blog is a moving
// page: its text drifts away from the summary we show. The label goes, and
// the item is marked so «Главное» does not lead with it.
const RW_LIVE_ORIGINAL = /^\s*(?:live(?:\s+updates?|\s+blog)?|as it happened)\s*[:|–—-]\s*/i;
const RW_LIVE_TRANSLATED =
  /^\s*(?:хроника событий|прямой эфир|в прямом эфире|онлайн(?:-трансляция)?|live|בשידור חי|עדכונים שוטפים|עדכונים חיים|לייב)\s*[:|–—-]\s*/i;
export function rwLiveBlog(x) {
  return RW_LIVE_ORIGINAL.test(String(x?.original_headline || x?.headline || ''));
}
export function rwNormalizeNewsArticle(x) {
  const live = rwLiveBlog(x);
  return {
    id: x.event_id || x.id,
    event_id: x.event_id,
    source: x.source,
    title: live ? String(x.headline || '').replace(RW_LIVE_TRANSLATED, '').replace(RW_LIVE_ORIGINAL, '') : x.headline || '',
    live,
    original: x.headline,
    original_headline: x.original_headline || '',
    excerpt: x.summary || '',
    comment: x.comment,
    url: x.url,
    time: Number.isFinite(x.published_ms) ? new Date(x.published_ms).toISOString() : null,
    priority: x.priority,
    tier: effectiveTier(x.tier, x.published_ms),
    verification_status: x.verification_status,
    source_count: x.source_count,
    reporting_origin_count: x.reporting_origin_count,
    needs_corroboration: x.needs_corroboration === true,
    article_count: x.article_count,
    translation_state: x.translation_state,
    content_language: x.content_language,
    related: Array.isArray(x.sources)
      ? x.sources
          .filter(s => s?.url && s.article_id !== x.display_article_id)
          .map(s => ({
            id: s.article_id,
            url: s.url,
            source: s.publisher || s.source,
            title: s.source || s.publisher || '',
            time: Number.isFinite(s.published_ms) ? new Date(s.published_ms).toISOString() : null,
          }))
      : [],
  };
}
