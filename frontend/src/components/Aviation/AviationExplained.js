import { UI_HE, fmtTime, h, t } from '../../app/runtime.js';
import { External } from '../External/External.js';
import { Head } from '../SectionHead/Head.js';

const AVIATION_TEXT = {
  ru: {
    title: 'Авиация: наблюдения',
    sub: 'ADS-B — частичные снимки приёмников, а не полный учёт полётов. Ноль не означает пустое небо.',
    current: 'В выборке',
    usual: 'Обычно в этот час',
    relative: value => 'В ' + value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' раза от обычного',
    learning: 'Для сравнения ещё недостаточно дней',
    zero: 'Медиана равна нулю: отношение не рассчитывается',
    stale: 'Нет свежей выборки',
    noData: 'Данные ADS-B сейчас недоступны. Последние известные замеры не показываются как текущие.',
    sample: 'Замер',
    baseline: days => 'Норма: ' + days + ' дн. из 7, сопоставимый час',
    series: 'Снимки за последние 24 часа',
    military: 'Помеченных провайдером как военные в регионе',
    militaryNote: 'Число не равно количеству всех военных полётов; зоны перекрываются.',
    easa: 'Действующие уведомления EASA',
    noEasa: 'Подтверждённых действующих бюллетеней в доступных данных нет.',
    easaUnknown: 'Действительность бюллетеней EASA сейчас не проверена.',
    until: 'Действует до',
    revised: 'Редакция',
    source: 'Первоисточник',
    limitation: 'Данные: adsb.lol, военные метки: adsb.lol / adsb.fi. Приёмники и охват территорий неполные; эти измерения не подтверждают военную операцию.',
    areas: {
      tehran: 'Тегеран',
      western_iran: 'Западный Иран',
      eastern_iran: 'Восточный Иран',
      persian_gulf: 'Персидский залив',
      hormuz: 'Ормузский пролив',
      gulf_of_oman: 'Оманский залив',
    },
  },
  he: {
    title: 'תעופה: מדידות',
    sub: 'נתוני ADS-B הם דגימות חלקיות מרשת מקלטים, לא ספירה מלאה של טיסות. אפס זיהויים אינו מעיד על שמיים ריקים.',
    current: 'בדגימה',
    usual: 'חציון בשעה דומה',
    relative: value => 'פי ' + value.toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' מהרגיל',
    learning: 'עדיין אין מספיק ימי מדידה להשוואה',
    zero: 'החציון אפס; אין לחשב יחס',
    stale: 'אין דגימה עדכנית',
    noData: 'נתוני ADS-B אינם זמינים כעת. מדידות ישנות אינן מוצגות כעדכניות.',
    sample: 'נדגם',
    baseline: days => 'בסיס השוואה: ' + days + ' ימים מתוך 7, בשעה דומה',
    series: 'דגימות ב־24 השעות האחרונות',
    military: 'מטוסים שסומנו כצבאיים על ידי הספק באזור',
    militaryNote: 'זו אינה ספירה מלאה של טיסות צבאיות; תחומי המדידה חופפים.',
    easa: 'הודעות EASA בתוקף',
    noEasa: 'אין הודעות פעילות מאומתות בנתונים הזמינים.',
    easaUnknown: 'לא ניתן לאמת כרגע את תוקף הודעות EASA.',
    until: 'בתוקף עד',
    revised: 'עודכן',
    source: 'למקור',
    limitation: 'נתונים: adsb.lol; סימון צבאי: adsb.lol / adsb.fi. כיסוי המקלטים והאזורים חלקי; המדידות אינן מאשרות פעילות צבאית.',
    areas: {
      tehran: 'טהרן',
      western_iran: 'מערב איראן',
      eastern_iran: 'מזרח איראן',
      persian_gulf: 'המפרץ הפרסי',
      hormuz: 'מצר הורמוז',
      gulf_of_oman: 'מפרץ עומאן',
    },
  },
};
const aviationDate = iso => {
  const date = new Date(iso || '');
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(UI_HE ? 'he-IL' : 'ru-RU', {
        timeZone: 'Asia/Jerusalem',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(date)
    : '';
};
export function AviationExplainedV2({ data }) {
  if (!data) return null;
  const L = AVIATION_TEXT[UI_HE ? 'he' : 'ru'];
  const rows = Array.isArray(data.measurements) ? data.measurements : [];
  const active = Array.isArray(data.signals)
    ? data.signals.filter(x => x.category === 'official_aviation_advisory' && x.valid_until)
    : [];
  const easaState = (data.sources || []).find(x => x.id === 'easa')?.state;
  const hasFresh = rows.some(x => x.status === 'sampled');
  const cards = rows.map(x => {
    const usual = Number.isFinite(x.usual_count) ? x.usual_count : null;
    const ratio = Number.isFinite(x.ratio_to_usual) ? x.ratio_to_usual : null;
    const series = Array.isArray(x.series_24h) ? x.series_24h.slice(-12) : [];
    const max = Math.max(1, ...series.map(s => Number(s.count) || 0));
    const description = usual === null
      ? L.learning
      : usual === 0
        ? L.zero
        : ratio !== null
          ? L.relative(ratio)
          : L.stale;
    return h(
      'article',
      { className: 'rw-av-measure', key: x.area },
      t('h3', null, L.areas[x.area] || x.area),
      h('p', { className: 'rw-av-numbers' },
        t('strong', null, x.status === 'sampled' ? String(x.current_count) : '—'),
        t('span', null, L.current),
        t('strong', null, usual === null ? '—' : String(usual)),
        t('span', null, L.usual),
      ),
      t('p', 'rw-av-comparison', description),
      t('small', 'rw-fineprint', L.baseline(Number(x.baseline_days) || 0)),
      series.length
        ? h(
            'div',
            { className: 'rw-av-spark', role: 'img', 'aria-label': L.series },
            ...series.map((v, i) =>
              h('span', {
                key: i,
                className: 'rw-av-spark-bar',
                title: aviationDate(v.at) + ' · ' + String(v.count),
                style: { height: Math.max(4, Math.round(((Number(v.count) || 0) / max) * 100)) + '%' },
              }),
            ),
          )
        : null,
      t('small', 'rw-fineprint', L.sample + ': ' + fmtTime(x.observed_at) + ' · ' + x.source),
    );
  });
  return h(
    'section',
    { className: 'section rw-aviation-data', id: 'aviation' },
    h(Head, { title: L.title, icon: 'activity', sub: L.sub }),
    hasFresh
      ? h('div', { className: 'rw-av-grid' }, ...cards)
      : t('p', 'rw-osint-panel-pending', L.noData),
    data.military_context
      ? t('p', 'rw-fineprint', L.military + ': ' + data.military_context.tagged_unique_regional + '. ' + L.militaryNote)
      : null,
    h('h3', { className: 'rw-av-easa-title' }, L.easa),
    active.length
      ? h(
          'div',
          { className: 'rw-av-easa-list' },
          ...active.map(x =>
            h(
              'article',
              { key: x.id, className: 'rw-official-compact' },
              h('div', { className: 'rw-official-compact-main' },
                t('strong', null, UI_HE ? 'EASA · ' + (x.region || '') : x.title),
                t('small', null, L.until + ': ' + aviationDate(x.valid_until) + (x.revision_at ? ' · ' + L.revised + ': ' + aviationDate(x.revision_at) : '')),
              ),
              x.source?.url ? h(External, { url: x.source.url }, L.source) : null,
            ),
          ),
        )
      : t('p', 'hint', easaState === 'ok' ? L.noEasa : L.easaUnknown),
    h('p', { className: 'rw-fineprint' },
      L.limitation,
      ' ',
      h(External, { url: 'https://adsb.lol/' }, 'adsb.lol'),
      ' · ',
      h(External, { url: 'https://adsb.fi/' }, 'adsb.fi'),
    ),
  );
}
