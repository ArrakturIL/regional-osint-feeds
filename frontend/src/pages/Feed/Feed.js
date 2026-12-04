import { UI_HE, h, t, useState } from '../../app/runtime.js';
import { NewsArchive } from '../../components/NewsArchive/NewsArchive.js';
import { OfficialGroup, checkedLine, officialDates } from '../../components/Official/OfficialGroup.js';
import { External } from '../../components/External/External.js';
import { Intro } from '../../components/PageIntro/Intro.js';
import { FeedState } from '../../components/FeedState/FeedState.js';
import { Loading } from '../../components/Loading/Loading.js';

// Publication date, not ingestion time: an old document is never a fresh event.
const publicationMs = x => {
  const n = Date.parse(x?.published || x?.published_at || '');
  return Number.isFinite(n) ? n : null;
};
export function recentOfficial(items, now = Date.now()) {
  return items
    .filter(x => {
      const p = publicationMs(x);
      return p !== null && p <= now + 3600000 && p >= now - 72 * 3600000;
    })
    .sort((a, b) => publicationMs(b) - publicationMs(a))
    .slice(0, 5);
}

export function FeedPage({ data, officialPosts, dataFeed, officialFeed, onRouteContext }) {
  const [view, setView] = useState(() => (location.hash === '#official' ? 'official' : 'media'));
  const L = UI_HE
    ? {
        kicker: 'כל הפרסומים · לפי סדר הזמן',
        title: 'עדכונים',
        accent: 'שוטפים',
        desc: 'כל מה שדווח, החדש ביותר קודם: כלי תקשורת וגופים רשמיים.',
        media: 'כלי תקשורת',
        official: 'גופים רשמיים',
        origin: 'כותרות של גופים זרים מוצגות בשפת המקור. תאריך האיסוף אינו תאריך הפרסום.',
        fresh: 'פרסומים רשמיים חדשים',
        freshHelp: 'פרסומים מ־72 השעות האחרונות לפי תאריך המקור.',
        noFresh: 'אין פרסומים רשמיים חדשים ב־72 השעות האחרונות במקורות המנוטרים.',
        sea: 'בטיחות ימית',
        seaHelp: 'אזהרות MARAD שעדיין מוגדרות פעילות. מסמך פעיל אינו אירוע חדש.',
        noSea: 'אין כרגע אזהרות MARAD פעילות במידע שהתקבל.',
        standing: 'הנחיות קבועות וארכיון',
        standingHelp: 'מסמכי נסיעה ומרחב אווירי ופרסומים ישנים. לכל אחד מצוין איזה תאריך מוצג: פרסום, עדכון או תוקף.',
        source: 'למקור',
        older: 'פרסומי CENTCOM ישנים',
        centcom: 'CENTCOM',
        marad: 'MARAD',
        easa: 'EASA — אזורי סכסוך',
        fcdo: 'FCDO — המלצות נסיעה',
        state: 'משרד החוץ האמריקאי',
        archiveEmpty: 'אין פרסומים.',
        fine: 'פרסום של גוף רשמי מוצג כהודעת אותו גוף; אנו מציינים מי פרסם מה.',
      }
    : {
        kicker: 'Все публикации · по времени',
        title: 'Лента',
        accent: 'публикаций',
        desc: 'Всё, что сообщили, — сначала новое: издания и официальные ведомства.',
        media: 'Издания',
        official: 'Официальные',
        origin: 'Заголовки иностранных ведомств приведены в оригинале. Дата сбора не равна дате публикации.',
        fresh: 'Новые официальные публикации',
        freshHelp: 'Сообщения за последние 72 часа по дате первоисточника.',
        noFresh: 'За последние 72 часа новых публикаций в отслеживаемых официальных каналах нет.',
        sea: 'Морская безопасность',
        seaHelp: 'Действующие предупреждения MARAD. Действующий документ не означает новое происшествие.',
        noSea: 'В полученных данных нет действующих предупреждений MARAD.',
        standing: 'Постоянные рекомендации и архив',
        standingHelp: 'Рекомендации для поездок, воздушного пространства и старые пресс-релизы. У каждого — какая это дата: публикация, обновление или срок действия.',
        source: 'Первоисточник',
        older: 'Старые публикации CENTCOM',
        centcom: 'CENTCOM',
        marad: 'MARAD',
        easa: 'EASA — зоны конфликтов',
        fcdo: 'FCDO — поездки',
        state: 'Госдеп США',
        archiveEmpty: 'Публикаций нет.',
        fine: 'Официальное сообщение приводим как заявление ведомства и указываем, кто что опубликовал.',
      };
  const adv = data?.advisories || {};
  const idf = officialPosts?.items || data?.home || [];
  const centcom = data?.centcom || [];
  const marine = (data?.marad || []).filter(x => x.active === true);
  const now = Date.now();
  const fresh = recentOfficial([
    ...idf.map(x => ({ ...x, agency: UI_HE ? 'צה״ל' : 'ЦАХАЛ' })),
    ...centcom.map(x => ({ ...x, agency: L.centcom })),
  ], now);
  const olderCentcom = centcom.filter(x => !fresh.some(y => y.url === x.url));
  const endpoints = [officialFeed, dataFeed].filter(Boolean);
  const waiting = endpoints.some(feed => !feed.value && !feed.failure);
  const failed = endpoints.filter(feed => feed.failure);
  const emptyKnown = !waiting && !failed.length;
  const pick = v => {
    setView(v);
    onRouteContext({}, v === 'official' ? '#official' : '');
  };
  // 30.11 (owner): IDF posts come from its English Telegram channel. Say so
  // when the text is not in the page language: Russian gets a machine
  // translation (pending until it lands), Hebrew has none.
  const languageNote = x => {
    if (!/^https:\/\/t\.me\/idfofficial\//.test(String(x.url || ''))) return '';
    const lang = x.content_language || 'en';
    if (UI_HE) return lang === 'he' ? '' : 'המקור באנגלית';
    return lang === 'ru' ? 'Автоматический перевод' : 'Оригинал на английском · перевод ожидается';
  };
  const compact = (x, label, active = false) =>
    h(
      'article',
      { className: 'rw-official-compact', key: x.url || x.id },
      h(
        'div',
        { className: 'rw-official-compact-main' },
        h('strong', { lang: x.content_language || 'en', dir: 'auto' }, x.title || label),
        h(
          'small',
          { className: 'rw-official-compact-meta' },
          [label, ...officialDates(active ? { ...x, active: true } : x), languageNote(x)].filter(Boolean).join(' · '),
        ),
      ),
      x.url ? h(External, { url: x.url }, L.source) : null,
    );
  return h(
    'div',
    { className: 'rw-page', id: 'feed-page' },
    h(Intro, { kicker: L.kicker, title: L.title, accent: L.accent, desc: L.desc }),
    h(
      'div',
      { className: 'filters rw-feed-views', role: 'group' },
      ...[
        ['media', L.media],
        ['official', L.official],
      ].map(([v, label]) =>
        h(
          'button',
          {
            type: 'button',
            key: v,
            'aria-pressed': view === v,
            className: view === v ? 'active' : '',
            onClick: () => pick(v),
          },
          label,
        ),
      ),
    ),
    view === 'media'
      ? h(NewsArchive, { initialSearch: location.search, onRouteContext })
      : h(
          'section',
          { className: 'section rw-official-layers', id: 'official' },
          t('p', 'hint', L.origin),
          h(
            'section',
            { className: 'rw-official-layer', 'aria-label': L.fresh },
            h('h2', null, L.fresh),
            t('p', 'hint', [L.freshHelp, checkedLine(data?.sources, ['idf_official', 'centcom_dvids'])].filter(Boolean).join(' ')),
            ...failed.map((feed, i) => h(FeedState, { key: i, feed })),
            waiting ? h(Loading, { label: UI_HE ? 'טוענים פרסומים רשמיים…' : 'Загружаем официальные публикации…' }) : null,
            fresh.length
              ? h('div', { className: 'rw-official-compact-list' }, ...fresh.map(x => compact(x, x.agency)))
              : emptyKnown ? t('p', 'hint', L.noFresh) : null,
          ),
          data ? h(
            'section',
            { className: 'rw-official-layer', 'aria-label': L.sea },
            h('h2', null, L.sea),
            t('p', 'hint', [L.seaHelp, checkedLine(data?.sources, ['marad_official'])].filter(Boolean).join(' ')),
            marine.length
              ? h(
                  'div',
                  { className: 'rw-official-compact-list' },
                  ...marine.slice(0, 3).map(x => compact(x, L.marad, true)),
                )
              : t('p', 'hint', L.noSea),
          ) : null,
          data ? h(
            'details',
            { className: 'rw-official-layer rw-official-archive' },
            h('summary', null, L.standing),
            t('p', 'hint', L.standingHelp),
            h(
              'div',
              { className: 'rw-official-archive-grid' },
              ...[
                [L.easa, adv.easa, ['easa']],
                [L.fcdo, adv.fcdo, ['fcdo']],
                [L.state, adv.state, ['state_dept']],
                [L.older, olderCentcom, ['centcom_dvids']],
              ].map(([name, items, ids]) =>
                h(OfficialGroup, {
                  key: name,
                  name,
                  items: items || [],
                  empty: L.archiveEmpty,
                  checked: checkedLine(data?.sources, ids),
                }),
              ),
            ),
          ) : null,
        ),
    t('p', 'rw-fineprint', L.fine),
  );
}
