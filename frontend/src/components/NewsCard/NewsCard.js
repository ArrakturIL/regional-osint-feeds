import { ruPlural } from '../../utils/ruPlural.js';
import { UI_HE, fmtTime, h, safeLink, t } from '../../app/runtime.js';
import { External } from '../External/External.js';
function reportingOutlets(item) {
  return [
    ...new Set(
      [item.source, ...(Array.isArray(item.related) ? item.related.map(r => r.title || r.source) : [])]
        .map(x => String(x || '').trim())
        .filter(Boolean),
    ),
  ].slice(0, 4);
}
export function NewsCard({ item, open, onToggle, read, markRead }) {
  const id = item.id || item.url || item.title;
  const related = Array.isArray(item.related)
    ? item.related
    : Array.isArray(item.sources)
      ? item.sources
          .filter(x => x && (x.url || x.source_url))
          .map(x => ({
            url: x.url || x.source_url,
            source: x.publisher || x.name || x.source || '',
            title: x.title || x.headline || '',
            time: x.published_at || x.time || x.published_ms,
          }))
      : [];
  const priority = Number(item.priority);
  const verified = item.verified === true || item.confirmed === true || item.confidence === 'confirmed';
  const risk = String(item.severity || item.riskLevel || '').toLowerCase();
  // 21.11: the badge shows the same urgency as «Главное сейчас» (tier) when the
  // API provides it; the old priority scale stays only as a fallback.
  const tone = item.tier
    ? item.tier === 'urgent'
      ? [UI_HE ? 'דחוף' : 'Срочно', 'critical']
      : item.tier === 'important'
        ? [UI_HE ? 'חשוב' : 'Важно', 'high']
        : [UI_HE ? 'רגיל' : 'Обычное', 'normal']
    : verified && ['critical', 'imminent', 'emergency'].includes(risk)
      ? [UI_HE ? 'קריטי' : 'Критично', 'critical']
      : priority >= 9
        ? [UI_HE ? 'חשיבות גבוהה' : 'Высокий приоритет', 'high']
        : priority >= 7
          ? [UI_HE ? 'חשיבות בינונית' : 'Средний приоритет', 'medium']
          : [UI_HE ? 'רגיל' : 'Обычное', 'normal'];
  const isNew = !read && item.discoveredAt && Date.now() - Date.parse(item.discoveredAt) < 86400000;
  return h(
    'article',
    { className: 'news-card' + (isNew ? ' new' : ''), 'data-rw-importance': tone[1] },
    h(
      'div',
      { className: 'news-head' },
      t('span', null, item.source || item.publisher || (UI_HE ? 'מקור' : 'Источник')),
      h('time', { dateTime: item.time }, fmtTime(item.time)),
    ),
    isNew ? t('span', 'kicker', UI_HE ? 'חדש' : 'НОВОЕ') : null,
    h(
      'span',
      {
        className: 'rw-importance-badge',
        'data-tone': tone[1],
        'aria-label': UI_HE ? 'דחיפות הידיעה' : 'Срочность новости',
      },
      tone[0],
    ),
    h(
      'h3',
      { dir: 'auto', lang: item.content_language || undefined },
      item.title || item.original || (UI_HE ? 'פרסום' : 'Публикация'),
    ),
    item.translation_state === 'pending' || item.translation_state === 'needs_review'
      ? h(
          'span',
          { className: 'rw-news-translation-state' },
          UI_HE ? 'התרגום ממתין; מוצג נוסח המקור' : 'Перевод ожидается; показан оригинал',
        )
      : null,
    item.comment &&
      !/(?:\b(?:killed|dead|death|dies|murdered|fatalities|slain)\b|погиб|убит|смерт|жертв|נהרג|נרצח|הרוג|מתו)/i.test(
        String(item.title || item.original || '') + ' ' + String(item.excerpt || ''),
      )
      ? h(
          'div',
          { className: 'news-comment' },
          t('b', null, UI_HE ? 'הערת מערכת · AI' : 'РЕПЛИКА · ИИ'),
          t('p', null, item.comment),
        )
      : null,
    // 19.11: who reports it, not what was not checked; one outlet is already
    // named on the card, so the line appears only for several outlets.
    reportingOutlets(item).length > 1
      ? h(
          'p',
          { className: 'rw-reporting-origin' },
          (UI_HE ? 'מדווחים: ' : 'Сообщают: ') + reportingOutlets(item).join(', '),
        )
      : null,
    h(
      'div',
      { className: 'news-actions' },
      h(
        'button',
        {
          type: 'button',
          'aria-expanded': !!open,
          onClick: () => {
            onToggle(open ? null : id);
            markRead(id);
          },
        },
        open
          ? UI_HE
            ? 'סגירת פרטים'
            : '− Скрыть подробности'
          : '+ ' +
              (related.length
                ? (UI_HE ? 'על האירוע · ' : 'Об этом событии · ') +
                  (related.length + 1) +
                  (UI_HE
                    ? ' פרסומים'
                    : ' ' + ruPlural(related.length + 1, ['публикация', 'публикации', 'публикаций']))
                : UI_HE
                  ? 'מה ידוע מהמקור'
                  : 'Что известно из источника'),
      ),
      h(
        External,
        { url: item.url, onClick: () => markRead(id) },
        UI_HE ? 'למקור ↗' : 'Читать первоисточник ↗',
      ),
    ),
    open
      ? h(
          'div',
          { className: 'news-detail' },
          t('b', null, (UI_HE ? 'מתקציר המקור · ' : 'ПО RSS-АННОТАЦИИ · ') + fmtTime(item.time)),
          t(
            'p',
            null,
            item.excerpt ||
              (UI_HE
                ? 'התקציר עדיין אינו זמין. ניתן לקרוא את המקור.'
                : 'Русская аннотация готовится. Полный материал доступен по ссылке на первоисточник.'),
          ),
          related.length
            ? h(
                'div',
                null,
                t('b', null, UI_HE ? 'פרסומים קשורים' : 'СВЯЗАННЫЕ ПУБЛИКАЦИИ'),
                h(
                  'ul',
                  { className: 'news-related' },
                  ...related
                    .filter(x => safeLink(x.url))
                    .map(x =>
                      h(
                        'li',
                        { key: x.id || x.url },
                        h(External, { url: x.url }, x.title || x.source || (UI_HE ? 'מקור' : 'Источник')),
                        t('div', 'hint', (x.source || '') + ' · ' + fmtTime(x.time)),
                      ),
                    ),
                ),
              )
            : null,
          t(
            'small',
            'hint',
            UI_HE
              ? 'תקציר מתוך ה-RSS. הכתבה המלאה — בקישור.'
              : 'Краткая аннотация из RSS. Полный текст — по ссылке.',
          ),
        )
      : null,
  );
}
