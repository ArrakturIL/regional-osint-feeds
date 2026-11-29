import { UI_HE, fmtTime, h, t } from '../../app/runtime.js';
import { Card } from '../Card/Card.js';
import { External } from '../External/External.js';
// Official messages, one card per body (owner 21.11, variant A: in «Лента»,
// not in «Данные»). Moved from the Data page unchanged in look.
// 28.11 (GPT audit, owner): a source that stopped feeding us must not look
// current. `stale` = { days, site?, siteName? }: when the newest item is older
// than `days`, a plain line says since when nothing new arrived (with the year)
// and where the body publishes now. Standing advisories (MARAD, FCDO, State)
// carry no `stale` — an old date there is the document's, not a gap.
const DAY = 86400000;
export const fmtDay = x =>
  new Intl.DateTimeFormat(UI_HE ? 'he-IL' : 'ru-RU', {
    timeZone: 'Asia/Jerusalem',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(x)).replace(/\s*г\.$/, '');
// 29.11 (GPT audit): every official item says which date it shows —
// published (a release), updated (a standing page: FCDO, State Department),
// revised and valid-until (EASA CZIB, from its validity index), or that the
// source gives no date (MARAD) — and the layer says when we last checked.
const OFFICIAL_DATE_L = {
  ru: {
    published: 'Опубликовано',
    updated: 'Обновлено',
    revised: 'Пересмотрено',
    until: 'Действует до',
    active: 'Действует',
    unknown: 'Дата выпуска не указана',
    checked: 'Проверено',
  },
  he: {
    published: 'פורסם',
    updated: 'עודכן',
    revised: 'נוסח מעודכן',
    until: 'בתוקף עד',
    active: 'בתוקף',
    unknown: 'תאריך ההוצאה לא צוין',
    checked: 'נבדק',
  },
};
export function officialDates(x, he = UI_HE) {
  const L = OFFICIAL_DATE_L[he ? 'he' : 'ru'];
  const ms = v => {
    const n = Date.parse(v || '');
    return Number.isFinite(n) ? n : null;
  };
  const parts = [];
  const published = ms(x?.published || x?.published_at);
  // Fresh releases keep the hour; older documents show the day with the year.
  const when = n => (Date.now() - n < 3 * DAY ? fmtTime(new Date(n).toISOString()) : fmtDay(n));
  if (published !== null) parts.push((x?.date_kind === 'updated' ? L.updated : L.published) + ' ' + when(published));
  else if (x?.active === true) parts.push(L.unknown);
  const revised = ms(x?.revised);
  if (revised !== null && (published === null || Math.abs(revised - published) > DAY))
    parts.push(L.revised + ' ' + fmtDay(revised));
  const until = ms(x?.valid_until);
  if (until !== null) parts.push(L.until + ' ' + fmtDay(until));
  else if (x?.active === true) parts.push(L.active);
  return parts;
}
export function checkedLine(sources, ids, he = UI_HE) {
  const times = (sources || [])
    .filter(x => ids.includes(x.id))
    .map(x => Date.parse(x.succeededAt || ''))
    .filter(Number.isFinite);
  return times.length ? OFFICIAL_DATE_L[he ? 'he' : 'ru'].checked + ': ' + fmtTime(new Date(Math.max(...times)).toISOString()) : '';
}
export function staleSince(items, days, now = Date.now()) {
  const newest = Math.max(...(items || []).map(x => Date.parse(x.published || '') || 0), 0);
  return newest && now - newest > days * DAY ? newest : 0;
}
export function OfficialGroup({ name, items, empty, stale, checked }) {
  const isHe = UI_HE;
  const since = stale ? staleSince(items, stale.days) : 0;
  return (
    h(
      Card,
      null,
      h('h3', null, name),
      checked ? t('p', 'rw-official-checked', checked) : null,
      since
        ? h(
            'p',
            { className: 'rw-official-stale', role: 'note' },
            (isHe ? 'אין הודעות חדשות במקור שלנו מאז ' : 'Новых сообщений в нашем источнике нет с ') +
              fmtDay(since) +
              '.',
            stale.site
              ? [
                  ' ',
                  h(
                    External,
                    { key: 'site', url: stale.site },
                    (isHe ? 'עדכני — באתר ' : 'Актуальные — на сайте ') + (stale.siteName || name) + ' ↗',
                  ),
                ]
              : null,
          )
        : null,
      Array.isArray(items) && items.length
        ? h(
            'div',
            { className: 'rw-data-official-list' },
            ...items.slice(0, 5).map((x, i) => {
              const language = x.content_language || 'en',
                idfofficial = /^https:\/\/t\.me\/idfofficial\//.test(String(x.url || '')),
                pending = idfofficial && language !== (isHe ? 'he' : 'ru');
              return h(
                'article',
                { className: 'rw-official-row', key: x.id || i },
                h('strong', { lang: language, dir: 'auto' }, x.title || name),
                // 21.11 (concept E): time and translation state on one mono line
                // under the title instead of badges inside the title line.
                (() => {
                  const parts = [];
                  const dates = officialDates(x, isHe);
                  if (dates.length) parts.push(h('span', { key: 't' }, dates.join(' · ')));
                  if (pending)
                    parts.push(
                      h(
                        'span',
                        { key: 'p', className: 'rw-official-note', role: 'status' },
                        isHe
                          ? language === 'en'
                            ? 'המקור באנגלית · התרגום ממתין'
                            : 'המקור ברוסית · התרגום ממתין'
                          : language === 'en'
                            ? 'Оригинал на английском · перевод ожидается'
                            : 'Оригинал на иврите · перевод ожидается',
                      ),
                    );
                  else if (idfofficial && x.translation_status === 'available')
                    parts.push(
                      h(
                        'span',
                        { key: 'm', className: 'rw-official-note' },
                        isHe
                          ? 'תרגום מכונה · יש לבדוק מול המקור'
                          : 'Автоматический перевод · сверяй с оригиналом',
                      ),
                    );
                  return parts.length ? h('p', { className: 'rw-official-meta' }, ...parts) : null;
                })(),
                x.description ? h('p', { lang: language, dir: 'auto' }, x.description) : null,
                x.url ? h(External, { url: x.url }, isHe ? 'למקור ↗' : 'Первоисточник ↗') : null,
              );
            }),
          )
        : t('p', 'hint', empty),
    ));
}
