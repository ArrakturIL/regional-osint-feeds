import { UI_HE, h, t } from '../../app/runtime.js';
import { External } from '../External/External.js';
import { Head } from '../SectionHead/Head.js';

// 29.11 (owner): the per-region ADS-B counts were mostly civil traffic and
// zeros over Iran (no receivers) — noise for the reader. Military aircraft
// already feed «Необычная активность». The sky block keeps the one clear,
// verified fact: where EASA currently warns airlines about airspace risk.
const AVIATION_TEXT = {
  ru: {
    title: 'Небо',
    sub: 'Действующие бюллетени EASA по рискам для гражданской авиации. Бюллетень — предупреждение авиакомпаниям, а не закрытие неба.',
    lead: 'EASA предупреждает о рисках над: ',
    none: 'Действующих бюллетеней EASA по региону сейчас нет.',
    unknown: 'Сроки бюллетеней EASA сейчас не удалось проверить.',
    list: n => 'Все бюллетени (' + n + ')',
    until: 'до ',
    source: 'EASA',
  },
  he: {
    title: 'שמיים',
    sub: 'הודעות EASA בתוקף על סיכונים לתעופה האזרחית. הודעה היא אזהרה לחברות התעופה, לא סגירת המרחב האווירי.',
    lead: 'EASA מזהירה מפני סיכונים מעל: ',
    none: 'אין כרגע הודעות EASA בתוקף לאזור.',
    unknown: 'לא ניתן לאמת כרגע את תוקף הודעות EASA.',
    list: n => 'כל ההודעות (' + n + ')',
    until: 'עד ',
    source: 'EASA',
  },
};
const SKY_COUNTRIES = {
  syria: ['Сирия', 'סוריה'],
  yemen: ['Йемен', 'תימן'],
  iran: ['Иран', 'איראן'],
  iraq: ['Ирак', 'עיראק'],
  lebanon: ['Ливан', 'לבנון'],
  israel: ['Израиль', 'ישראל'],
  jordan: ['Иордания', 'ירדן'],
  'saudi arabia': ['Саудовская Аравия', 'ערב הסעודית'],
  bahrain: ['Бахрейн', 'בחריין'],
  kuwait: ['Кувейт', 'כווית'],
  qatar: ['Катар', 'קטר'],
  oman: ['Оман', 'עומאן'],
  'united arab emirates': ['ОАЭ', 'איחוד האמירויות'],
};
export function skyCountries(region, he) {
  return String(region || '')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => SKY_COUNTRIES[x.toLowerCase()]?.[he ? 1 : 0] || x);
}
const skyDate = iso => {
  const date = new Date(iso || '');
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(UI_HE ? 'he-IL' : 'ru-RU', {
        timeZone: 'Asia/Jerusalem',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(date)
    : '';
};
export function skyBulletins(data) {
  return Array.isArray(data?.signals)
    ? data.signals.filter(x => x.category === 'official_aviation_advisory' && x.valid_until)
    : [];
}
export function AviationExplainedV2({ data }) {
  if (!data) return null;
  const he = UI_HE,
    L = AVIATION_TEXT[he ? 'he' : 'ru'];
  const active = skyBulletins(data);
  const names = [...new Set(active.flatMap(x => skyCountries(x.region, he)))];
  const easaState = (data.sources || []).find(x => x.id === 'easa')?.state;
  return h(
    'section',
    { className: 'section rw-aviation-data', id: 'sky' },
    h(Head, { title: L.title, icon: 'activity', sub: L.sub }),
    active.length
      ? h(
          'div',
          null,
          h('p', { className: 'rw-sky-lead' }, t('strong', null, L.lead), names.join(', ')),
          h(
            'details',
            { className: 'rw-sky-list' },
            h('summary', null, L.list(active.length)),
            h(
              'ul',
              null,
              ...active.map(x =>
                h(
                  'li',
                  { key: x.id },
                  t('span', null, skyCountries(x.region, he).join(', ') || x.title),
                  t('small', null, L.until + skyDate(x.valid_until)),
                  x.source?.url ? h(External, { url: x.source.url }, L.source) : null,
                ),
              ),
            ),
          ),
        )
      : t('p', 'hint', easaState && easaState !== 'ok' ? L.unknown : L.none),
  );
}
