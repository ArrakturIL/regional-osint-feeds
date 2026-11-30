import { UI_HE, h, t } from '../../app/runtime.js';
import { External } from '../External/External.js';
import { Head } from '../SectionHead/Head.js';

// 29.11 (owner): the per-region ADS-B counts were mostly civil traffic and
// zeros over Iran (no receivers) — noise for the reader. Military aircraft
// already feed «Необычная активность». The sky block keeps the one clear,
// verified fact: where EASA currently warns airlines about airspace risk.
// 30.11 (owner): «Небо» held only EASA, and the travel advice (FCDO, US State
// Department) lived only in «Лента». Both are now one block «Предупреждения»,
// second on «Данные», each body with what it is, what it says and the source.
const WARN_TEXT = {
  ru: {
    title: 'Предупреждения',
    sub: 'Что официальные органы советуют авиакомпаниям и путешественникам. Это рекомендации, а не запреты.',
    easa: 'EASA — небо',
    easaWhat:
      'Европейское агентство авиационной безопасности предупреждает авиакомпании о рисках в воздушном пространстве. Это не закрытие неба: решение лететь принимает авиакомпания.',
    lead: 'Действующие предупреждения над: ',
    none: 'Действующих бюллетеней EASA по региону сейчас нет.',
    unknown: 'Сроки бюллетеней EASA сейчас не удалось проверить.',
    list: n => 'Все бюллетени (' + n + ')',
    until: 'до ',
    source: 'EASA',
    fcdo: 'МИД Великобритании — поездки',
    fcdoWhat:
      'Советы британцам по поездкам. Обновление не всегда значит ухудшение: часто на странице правят детали.',
    changed: 'Что изменилось (на английском): ',
    updated: 'обновлено ',
    state: 'Госдеп США — поездки',
    stateWhat:
      'Шкала Госдепа: 1 — обычные меры, 2 — повышенная осторожность, 3 — пересмотрите поездку, 4 — не ездите.',
    level: n => 'Уровень ' + n + ' из 4: ' + ({ 1: 'обычные меры', 2: 'повышенная осторожность', 3: 'пересмотрите поездку', 4: 'не ездите' }[n] || ''),
    empty: 'Свежих обновлений нет.',
  },
  he: {
    title: 'אזהרות',
    sub: 'מה גופים רשמיים ממליצים לחברות התעופה ולמטיילים. אלה המלצות, לא איסורים.',
    easa: 'EASA — שמיים',
    easaWhat:
      'סוכנות בטיחות התעופה האירופית מזהירה את חברות התעופה מפני סיכונים במרחב האווירי. זו לא סגירת השמיים: ההחלטה לטוס היא של חברת התעופה.',
    lead: 'אזהרות בתוקף מעל: ',
    none: 'אין כרגע הודעות EASA בתוקף לאזור.',
    unknown: 'לא ניתן לאמת כרגע את תוקף הודעות EASA.',
    list: n => 'כל ההודעות (' + n + ')',
    until: 'עד ',
    source: 'EASA',
    fcdo: 'משרד החוץ הבריטי — נסיעות',
    fcdoWhat: 'המלצות נסיעה לבריטים. עדכון לא תמיד אומר החמרה: לעיתים קרובות מתקנים פרטים בדף.',
    changed: 'מה השתנה (באנגלית): ',
    updated: 'עודכן ',
    state: 'מחלקת המדינה האמריקאית — נסיעות',
    stateWhat: 'הסולם של מחלקת המדינה: 1 — זהירות רגילה, 2 — זהירות מוגברת, 3 — לשקול מחדש, 4 — לא לנסוע.',
    level: n => 'רמה ' + n + ' מתוך 4: ' + ({ 1: 'זהירות רגילה', 2: 'זהירות מוגברת', 3: 'לשקול מחדש את הנסיעה', 4: 'לא לנסוע' }[n] || ''),
    empty: 'אין עדכונים חדשים.',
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
  egypt: ['Египет', 'מצרים'],
  'the occupied palestinian territories': ['Палестинские территории', 'השטחים הפלסטיניים'],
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
// EASA part: one line of countries, the list behind a tap.
export function EasaCard({ data }) {
  if (!data) return null;
  const he = UI_HE,
    L = WARN_TEXT[he ? 'he' : 'ru'];
  const active = skyBulletins(data);
  const names = [...new Set(active.flatMap(x => skyCountries(x.region, he)))];
  const easaState = (data.sources || []).find(x => x.id === 'easa')?.state;
  return active.length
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
    : t('p', 'hint', easaState && easaState !== 'ok' ? L.unknown : L.none);
}
// «Israel travel advice» / gov.uk/foreign-travel-advice/israel → country.
const fcdoCountry = (x, he) => {
  const slug = (String(x.url || '').match(/foreign-travel-advice\/([a-z-]+)/) || [])[1];
  return skyCountries(slug ? slug.replace(/-/g, ' ') : String(x.title || '').replace(/ travel advice$/i, ''), he)[0];
};
// «United Arab Emirates - Level 3: Reconsider Travel» → country and level.
export function stateAdvice(x) {
  const [country] = String(x.title || '').split(/\s+-\s+/);
  const level = Number((String(x.title || '').match(/Level\s*(\d)/i) || [])[1]) || null;
  return { country, level };
}
const warnCard = (id, title, what, body) =>
  h('article', { className: 'panel rw-warn', id: 'warn-' + id, key: id }, t('h3', null, title), t('p', 'rw-warn-what', what), body);
export function Warnings({ aviation, advisories }) {
  const he = UI_HE,
    L = WARN_TEXT[he ? 'he' : 'ru'];
  const fcdo = advisories?.fcdo || [],
    state = advisories?.state || [];
  const list = (items, row) => (items.length ? h('ul', { className: 'rw-warn-list' }, ...items.map(row)) : t('p', 'hint', L.empty));
  return h(
    'section',
    { className: 'section rw-warnings', id: 'warnings' },
    h(Head, { title: L.title, icon: 'activity', sub: L.sub }),
    h(
      'div',
      { className: 'rw-warn-grid' },
      warnCard('easa', L.easa, L.easaWhat, aviation ? h(EasaCard, { data: aviation }) : t('p', 'hint', L.unknown)),
      warnCard(
        'fcdo',
        L.fcdo,
        L.fcdoWhat,
        list(fcdo, x =>
          h(
            'li',
            { key: x.url },
            t('strong', null, fcdoCountry(x, he)),
            t('small', null, L.updated + skyDate(x.published)),
            x.description ? h('p', null, L.changed, h('span', { lang: 'en', dir: 'ltr' }, x.description)) : null,
            h(External, { url: x.url }, 'GOV.UK'),
          ),
        ),
      ),
      warnCard(
        'state',
        L.state,
        L.stateWhat,
        list(state, x => {
          const a = stateAdvice(x);
          return h(
            'li',
            { key: x.url },
            t('strong', null, skyCountries(a.country, he)[0] || a.country),
            t('small', null, L.updated + skyDate(x.published)),
            a.level ? h('p', { className: 'rw-warn-level rw-warn-l' + a.level }, L.level(a.level)) : null,
            h(External, { url: x.url }, 'travel.state.gov'),
          );
        }),
      ),
    ),
  );
}
