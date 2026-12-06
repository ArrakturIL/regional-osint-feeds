import { UI_HE, fmtTime, h, t } from '../../app/runtime.js';
import { External } from '../External/External.js';
import { rwMeaningfulTimeline } from '../../utils/timeline.js';
import { rwUnknowns } from '../../utils/unknowns.js';
import {
  sourceAttribution,
  eventDateLabel,
  originalLanguageNote,
  relatedCount,
  sourceCount,
  storyUpdate,
} from '../../utils/dossierMeta.js';
const RTL_LANGS = new Set(['he', 'ar', 'fa']);
export function titleDir(lang) {
  return lang ? (RTL_LANGS.has(lang) ? 'rtl' : 'ltr') : 'auto';
}
export function StoryDossier({ story, open, onToggle }) {
  const labels = UI_HE
    ? {
        sourcesInline: 'מקורות: ',
        confirmed: 'מאומת',
        unconfirmed: 'נטען, לא מאומת',
        changed: 'עודכן לגופו של עניין: ',
        additional: 'פרטים נוספים',
        expand: 'פרטים ומקורות +',
        close: 'סגירת פרטים −',
        sources: 'מקורות',
        related: 'פרסומים קשורים',
        unclear: 'מה עדיין לא ברור',
        none: 'אין קישור מאומת לרשומת המקור',
        event: 'אירוע: ',
        recorded: 'נרשם: ',
      }
    : {
        sourcesInline: 'Источники: ',
        confirmed: 'Подтверждено',
        unconfirmed: 'Заявлено, но не подтверждено',
        changed: 'Изменилось по существу: ',
        additional: 'Дополнительные факты',
        expand: 'Подробности и источники +',
        close: 'Свернуть подробности −',
        sources: 'Первоисточники',
        related: 'Связанные публикации',
        unclear: 'Что остаётся неясным',
        none: 'Проверяемой ссылки на исходную запись нет.',
        event: 'Событие: ',
        recorded: 'В журнале: ',
      };
  const sources = Array.isArray(story.sources) ? story.sources : [],
    date = story.eventDate || story.event_date,
    status = sourceAttribution(story.sources || sources, UI_HE);
  // 28.11 (GPT audit, owner 23.11): the technical record time read as freshness
  // («Обновлено» on a three-day-old event). The event date leads when known;
  // the record time is a small secondary line, never «Обновлено».
  // «Подробности» opened onto nothing but links: the toggle now exists only
  // when there is a real timeline, a stated unknown or related coverage —
  // otherwise the sources sit inline under the summary.
  // 28.11 (variant Б): confirmed / claimed / unknown lists from the monitor.
  const timeline = rwMeaningfulTimeline(story),
    unknowns = rwUnknowns(story),
    confirmed = Array.isArray(story.confirmed) ? story.confirmed : [],
    unconfirmed = Array.isArray(story.unconfirmed) ? story.unconfirmed : [],
    // 06.12 (owner): every dossier card looks the same — the toggle is always
    // there, and a dossier from before 28.11 says it has no timeline.
    hasDetail = true;
  const list = (cls, head, items) =>
    items.length
      ? h('div', { className: cls }, t('strong', null, head), h('ul', null, ...items.map((x, i) => h('li', { key: i }, x))))
      : null;
  return h(
    'article',
    { className: 'rw-dossier', id: 'case-' + story.id, tabIndex: -1 },
    h(
      'div',
      { className: 'rw-dossier-top' },
      h(
        'div',
        { className: 'rw-story-meta' },
        story.type ? t('span', null, story.type) : null,
        date ? t('span', null, labels.event + eventDateLabel(date, UI_HE)) : t('span', null, labels.recorded + fmtTime(story.observedAt)),
      ),
      h(
        'div',
        { className: 'rw-verification-tags' },
        h(
          'span',
          {
            className:
              'rw-status-tag' + (status.warn ? ' uncertain' : '') + ' rw-status-tag--' + status.level,
          },
          status.text,
        ),
      ),
      h(
        'h3',
        // 21.11: dir=auto read a Hebrew title that opens with «AP:» as LTR.
        { dir: titleDir(story.content_language), lang: story.content_language || undefined },
        story.title,
      ),
      story.content_language && story.content_language !== (UI_HE ? 'he' : 'ru')
        ? h(
            'small',
            { className: 'rw-translation-state' },
            originalLanguageNote(story.content_language, UI_HE),
          )
        : null,
      story.last_material_change_at
        ? t('p', 'rw-event-meta', labels.changed + fmtTime(story.last_material_change_at))
        : date
          ? t('p', 'rw-event-meta', labels.recorded + fmtTime(story.observedAt))
          : null,
      t('p', null, story.summary || story.excerpt || ''),
      (u => (u && u.text ? h('p', { className: 'rw-story-update', dir: 'auto' }, t('strong', null, u.label + ': '), u.text) : null))(
        storyUpdate(story, UI_HE),
      ),
      story.context
        ? t('div', 'rw-dossier-insight', t('strong', null, labels.additional), t('p', null, story.context))
        : null,
      hasDetail
        ? h(
            'div',
            { className: 'rw-dossier-actions' },
            h(
              'button',
              {
                type: 'button',
                'aria-expanded': !!open,
                'aria-controls': 'case-details-' + story.id,
                onClick: () => onToggle(open ? null : story.id),
              },
              open ? labels.close : labels.expand,
            ),
            t(
              'span',
              null,
              [sourceCount(sources.length, UI_HE), relatedCount(story.related?.length, UI_HE)]
                .filter(Boolean)
                .join(' · '),
            ),
          )
        : h(
            'div',
            { className: 'rw-dossier-sources-inline' },
            t('span', null, sourceCount(sources.length, UI_HE) || labels.none),
            sources.length ? t('span', null, ' · ') : null,
            ...sources.map((s, i) => h(External, { key: s.url || i, url: s.url }, s.label + ' ↗')),
          ),
    ),
    open && hasDetail
      ? h(
          'div',
          { className: 'rw-dossier-detail', id: 'case-details-' + story.id },
          timeline ||
            t(
              'p',
              'hint rw-dossier-no-timeline',
              UI_HE ? 'לתיק הזה לא נוהל ציר זמן.' : 'Хронология по этому досье не велась.',
            ),
          list('rw-dossier-confirmed', labels.confirmed, confirmed),
          list('rw-dossier-claimed', labels.unconfirmed, unconfirmed),
          list('rw-dossier-unknown', labels.unclear, unknowns),
          t('strong', null, labels.sources),
          sources.length
            ? h(
                'div',
                { className: 'rw-link-list' },
                ...sources.map((s, i) => h(External, { key: s.url || i, url: s.url }, s.label + ' ↗')),
              )
            : t('p', 'hint', labels.none),
          story.related?.length
            ? h(
                'div',
                null,
                t('strong', null, labels.related),
                ...story.related.map((r, i) =>
                  h(
                    'div',
                    { className: 'rw-related-line', key: r.id || i },
                    h(External, { url: r.url }, r.title || r.source || labels.sources),
                    t('small', null, fmtTime(r.time)),
                  ),
                ),
              )
            : null,
        )
      : null,
  );
}
