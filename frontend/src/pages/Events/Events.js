import { FeedState } from '../../components/FeedState/FeedState.js';
import { normalizeCase } from '../../api/normalizeCase.js';
import { UI_HE, h, t, useEffect, useRef, useState } from '../../app/runtime.js';
import { Loading } from '../../components/Loading/Loading.js';
import { Intro } from '../../components/PageIntro/Intro.js';
import { Head } from '../../components/SectionHead/Head.js';
import { StoryDossier } from '../../components/StoryDossier/StoryDossier.js';
import { SearchBox } from '../../components/SearchBox/SearchBox.js';
const STORY_REGION_KEYS = ['israel', 'lebanon_syria', 'iran', 'gulf', 'red_sea', 'iraq', 'other'];
const STORY_GROUPS = ['security', 'aviation', 'maritime', 'other'];
export function CasesPageV2({ visible, cases, error, feed, onRouteContext }) {
  const query = new URLSearchParams(location.search);
  const requestedGroup = query.get('group'), requestedRegion = query.get('region');
  const [group, setGroup] = useState(STORY_GROUPS.includes(requestedGroup) ? requestedGroup : 'all'),
    [expanded, setExpanded] = useState(null),
    deepLinkVisited = useRef(null);
  // 11.12 (owner): search across all dossiers of 45 days (RU, HE, originals).
  const [q, setQ] = useState((query.get('q') || '').slice(0, 80)),
    [found, setFound] = useState(null);
  useEffect(() => {
    if (!q) return setFound(null);
    let alive = true;
    setFound({ state: 'loading', items: [] });
    fetch('/api/stories?lang=' + (UI_HE ? 'he' : 'ru') + '&limit=40&q=' + encodeURIComponent(q))
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(body => alive && setFound({ state: 'ok', items: (body?.stories || []).map(normalizeCase) }))
      .catch(() => alive && setFound({ state: 'error', items: [] }));
    return () => {
      alive = false;
    };
  }, [q]);
  const search = value => {
    setQ(value);
    setExpanded(null);
    onRouteContext?.({ q: value, story: '' });
  };
  const path = '/' + (UI_HE ? 'he/' : '') + 'events';
  const strings = UI_HE
    ? {
        kicker: 'תיקי אירוע · ממקור למסקנה',
        title: 'אירועים',
        accent: 'וציר הזמן שלהם',
        desc: 'לא רק כותרות: תיעוד האירועים, מועד התרחשותם ומי דיווח מה.',
        head: 'תיקי אירוע',
        sub: 'כל תיק מאחד מקורות ופרסומים.',
        all: 'הכול',
        security: 'ביטחון',
        aviation: 'תעופה',
        maritime: 'ים',
        other: 'אחר',
        count: n => (n === 1 ? 'תיק אחד' : n + ' תיקים'),
        missing: 'התרגום לתיק המבוקש אינו זמין כרגע.',
        switchOriginal: 'הצג את הגרסה הרוסית',
        empty: 'אין כרגע תיקים בקטגוריה זו.',
        partial: 'בקטגוריה זו יש תיקים, אבל אף אחד מהם לא הופיע ברשימה שנטענה.',
        shown: (n, m) => 'מוצגים ' + n + ' האחרונים מתוך ' + m + ' מ־45 הימים האחרונים.',
        more: 'הצגת עוד',
        moreLoading: 'טוענים…',
        moreError: 'הטעינה נכשלה. אפשר לנסות שוב.',
        load: 'טוענים תיקי אירוע…',
        search: 'חיפוש בתיקים',
        searchHint: 'מילה או שם — בעברית, ברוסית או במקור',
        found: n => (n === 1 ? 'נמצא תיק אחד' : 'נמצאו ' + n + ' תיקים'),
        notFound: 'לא נמצאו תיקים. החיפוש עובר על 45 הימים האחרונים.',
        searchError: 'החיפוש אינו זמין כרגע. נסו שוב מאוחר יותר.',
        searching: 'מחפשים…',
        disclaimer: 'אנו מסכמים מקורות ומציינים מי דיווח מה.',
        regionLabel: 'אזור',
        allRegions: 'כל האזורים',
        regions: {
          israel: 'ישראל ועזה',
          lebanon_syria: 'לבנון וסוריה',
          iran: 'איראן',
          gulf: 'המפרץ',
          red_sea: 'תימן וים סוף',
          iraq: 'עיראק',
          other: 'אחר',
        },
      }
    : {
        kicker: 'СОБЫТИЯ · ОТ ИСТОЧНИКА К ВЫВОДАМ',
        title: 'Хронология',
        accent: 'событий',
        desc: 'Не поток заголовков: хронология, что подтверждено, что заявлено и что остаётся неясным — со ссылками на первоисточники.',
        head: 'Досье событий',
        sub: 'В каждом досье собраны публикации о событии и о том, как оно развивалось.',
        all: 'Все',
        security: 'Безопасность',
        aviation: 'Авиация',
        maritime: 'Море',
        other: 'Прочее',
        count: n => n + ' досье',
        missing: 'Запрошенное досье не найдено.',
        switchOriginal: 'Открыть оригинал',
        empty: 'В этой категории пока нет записей.',
        partial: 'В этой категории есть досье, но ни одного нет в загруженном списке.',
        shown: (n, m) => 'Показаны последние ' + n + ' из ' + m + ' за 45 дней.',
        more: 'Показать ещё',
        moreLoading: 'Загружаем…',
        moreError: 'Не удалось загрузить. Попробуйте ещё раз.',
        load: 'Загружаем досье…',
        search: 'Поиск по досье',
        searchHint: 'Слово или имя — по-русски, на иврите или в оригинале',
        found: n => 'Найдено досье: ' + n,
        notFound: 'Ничего не найдено. Поиск идёт по досье за последние 45 дней.',
        searchError: 'Поиск сейчас недоступен. Попробуйте позже.',
        searching: 'Ищем…',
        disclaimer: 'Мы пересказываем источники и указываем, кто что сообщил.',
        regionLabel: 'Регион',
        allRegions: 'Все регионы',
        regions: {
          israel: 'Израиль и Газа',
          lebanon_syria: 'Ливан и Сирия',
          iran: 'Иран',
          gulf: 'Залив',
          red_sea: 'Йемен и Красное море',
          iraq: 'Ирак',
          other: 'Прочее',
        },
      };
  const list = Array.isArray(cases?.stories) ? cases.stories : [];
  // 29.11 (GPT audit, owner): older stories of a rubric load page by page;
  // pages are kept per rubric and merged with the first page by id.
  const [pages, setPages] = useState({}),
    [paging, setPaging] = useState(null);
  const seenIds = new Set(list.map(x => x.id));
  const activityTime = story => story.activity_at_ms ?? story.updated_at_ms ?? 0;
  const all = [
    ...list,
    ...Object.values(pages)
      .flatMap(p => p.items)
      .filter(x => x?.id && !seenIds.has(x.id) && seenIds.add(x.id)),
  ]
    .sort((a, b) => activityTime(b) - activityTime(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(normalizeCase);
  // Owner 21.11: a chip shows how many stories it holds, so a rare group
  // (aviation is often one story) reads as rare rather than broken.
  const inGroup = key => all.filter(x => key === 'all' || x.group === key);
  // 29.11 (owner): «Безопасность» — 2/3 of all stories — splits by region.
  const [region, setRegion] = useState(
    requestedGroup === 'security' && STORY_REGION_KEYS.includes(requestedRegion) ? requestedRegion : 'all',
  );
  const pickGroup = next => {
    setGroup(next);
    onRouteContext?.({ group: next === 'all' ? '' : next, region: next === 'security' && region !== 'all' ? region : '', story: '' });
  };
  const pickRegion = next => {
    setRegion(next);
    onRouteContext?.({ group: 'security', region: next === 'all' ? '' : next, story: '' });
  };
  const byRegion = group === 'security' && region !== 'all';
  const filtered = inGroup(group).filter(x => !byRegion || (x.regions || []).includes(region));
  const pk = byRegion ? 'security:' + region : group;
  // 29.11 (owner): «не больше 10 на категорию, включая „Все“»; each tap adds 10.
  const STEP = 10;
  const [cap, setCap] = useState({});
  const limit = cap[pk] || STEP;
  const visibleList = filtered.slice(0, limit);
  // 28.11: chip numbers are the server's per-rubric totals for 45 days, not a
  // count inside whatever slice the page happens to hold.
  const total = key => (Number.isFinite(cases?.groupCounts?.[key]) ? cases.groupCounts[key] : inGroup(key).length);
  const regionTotal = key =>
    Number.isFinite(cases?.regionCounts?.[key])
      ? cases.regionCounts[key]
      : inGroup('security').filter(x => (x.regions || []).includes(key)).length;
  const shownTotal = byRegion ? regionTotal(region) : total(group);
  const loadMore = async () => {
    const g = pk,
      next = limit + STEP;
    // The first page is contiguous only at the top (newest 40 + newest 10 per
    // rubric), so every tap asks the server for the 10 right after the last
    // visible story; anything already held merges by id.
    if (pages[g]?.done) {
      setCap(c => ({ ...c, [g]: next }));
      return;
    }
    const last = visibleList.at(-1);
    if (!last || !activityTime(last) || paging?.state === 'loading') return;
    setPaging({ group: g, state: 'loading' });
    try {
      const r = await fetch(
        '/api/stories?lang=' +
          (UI_HE ? 'he' : 'ru') +
          '&limit=' +
          STEP +
          '&group=' +
          encodeURIComponent(group) +
          (byRegion ? '&region=' + encodeURIComponent(region) : '') +
          '&before=' +
          activityTime(last) +
          '&before_id=' +
          encodeURIComponent(last.id),
      );
      if (!r.ok) throw new Error(String(r.status));
      const body = await r.json();
      const items = Array.isArray(body?.stories) ? body.stories : [];
      setPages(p => ({ ...p, [g]: { items: [...(p[g]?.items || []), ...items], done: !body.has_more } }));
      setCap(c => ({ ...c, [g]: next }));
      setPaging(null);
    } catch {
      setPaging({ group: g, state: 'error' });
    }
  };
  const canMore =
    !!cases &&
    visibleList.length > 0 &&
    shownTotal > visibleList.length &&
    (filtered.length > visibleList.length || !pages[pk]?.done);
  // A region holds fewer than 10 of the first page → fetch up to 10 at once.
  useEffect(() => {
    if (byRegion && cases && visibleList.length < Math.min(STEP, shownTotal) && !pages[pk]?.done && !paging)
      loadMore();
  }, [pk, cases, pages[pk]?.done]);
  const id = query.get('story');
  useEffect(() => {
    if (!id || deepLinkVisited.current === id || !all.some(x => x.id === id)) return;
    deepLinkVisited.current = id;
    setGroup('all');
    const at = all.findIndex(x => x.id === id);
    if (at >= STEP) setCap(c => ({ ...c, all: Math.ceil((at + 1) / STEP) * STEP }));
    setExpanded(id);
    const timer = setTimeout(() => {
      const el = document.getElementById('case-' + id);
      el?.scrollIntoView({ block: 'center', behavior: 'auto' });
      el?.focus({ preventScroll: true });
    }, 120);
    return () => clearTimeout(timer);
  }, [cases, id]);
  const cats = [
    ['all', strings.all],
    ['security', strings.security],
    ['aviation', strings.aviation],
    ['maritime', strings.maritime],
    ['other', strings.other],
  ];
  return h(
    'div',
    { className: 'rw-page', hidden: !visible, id: 'events-page' },
    h(Intro, {
      kicker: strings.kicker,
      title: strings.title,
      accent: strings.accent,
      desc: strings.desc,
    }),
    h(
      'section',
      { className: 'section' },
      h(Head, {
        title: strings.head,
        sub: strings.sub,
        icon: 'files',
        right: cases ? t('span', 'hint', strings.count(shownTotal)) : null,
      }),
      h(SearchBox, {
        id: 'rw-events-search',
        value: q,
        label: strings.search,
        placeholder: strings.searchHint,
        onSearch: search,
      }),
      q
        ? h(
            'div',
            { className: 'rw-search-results', 'aria-live': 'polite' },
            !found || found.state === 'loading'
              ? h(Loading, { label: strings.searching })
              : found.state === 'error'
                ? t('p', 'hint', strings.searchError)
                : found.items.length
                  ? [
                      t('p', 'hint', strings.found(found.items.length)),
                      h(
                        'div',
                        { className: 'rw-dossier-list', key: 'found' },
                        ...found.items.map(story =>
                          h(StoryDossier, { key: story.id, story, open: expanded === story.id, onToggle: setExpanded }),
                        ),
                      ),
                    ]
                  : t('p', 'hint', strings.notFound),
          )
        : null,
      q
        ? null
        : h(
        'div',
        { className: 'filters' },
        ...cats.map(([key, label]) => {
          const n = total(key);
          return h(
            'button',
            {
              type: 'button',
              key,
              'aria-pressed': group === key,
              className: (group === key ? 'active' : '') + (cases && !n ? ' rw-filter-empty' : ''),
              disabled: !!cases && !n && group !== key,
              onClick: () => pickGroup(key),
            },
            label,
            cases ? h('b', { className: 'rw-filter-count' }, String(n)) : null,
          );
        }),
      ),
      !q && group === 'security' && cases
        ? h(
            'div',
            { className: 'filters rw-region-filters', role: 'group', 'aria-label': strings.regionLabel },
            ...[['all', strings.allRegions], ...STORY_REGION_KEYS.map(k => [k, strings.regions[k]])].map(
              ([key, label]) => {
                const n = key === 'all' ? total('security') : regionTotal(key);
                return key !== 'all' && !n
                  ? null
                  : h(
                      'button',
                      {
                        type: 'button',
                        key,
                        'aria-pressed': region === key,
                        className: region === key ? 'active' : '',
                        onClick: () => pickRegion(key),
                      },
                      label,
                      h('b', { className: 'rw-filter-count' }, String(n)),
                    );
              },
            ),
          )
        : null,
      cases && error ? h(FeedState, { feed }) : null,
      id && cases && !all.some(s => s.id === id)
        ? h(
            'p',
            { className: 'rw-he-notice', role: 'status' },
            strings.missing,
            UI_HE
              ? h('a', { href: '/events?story=' + encodeURIComponent(id) }, strings.switchOriginal)
              : null,
          )
        : null,
      q
        ? null
        : cases
        ? h(
            'div',
            { className: 'rw-dossier-list' },
            ...visibleList.map(story =>
              h(StoryDossier, { key: story.id, story, open: expanded === story.id, onToggle: setExpanded }),
            ),
          )
        : error
          ? h(FeedState, { feed })
          : h(Loading, { label: strings.load }),
      !q && cases && !filtered.length ? t('p', 'hint', shownTotal > 0 ? strings.partial : strings.empty) : null,
      !q && cases && visibleList.length && shownTotal > visibleList.length
        ? t('p', 'hint', strings.shown(visibleList.length, shownTotal))
        : null,
      !q && canMore
        ? h(
            'button',
            {
              type: 'button',
              className: 'more',
              disabled: paging?.state === 'loading',
              onClick: loadMore,
            },
            paging?.state === 'loading' && paging.group === pk ? strings.moreLoading : strings.more,
          )
        : null,
      paging?.state === 'error' && paging.group === pk ? t('p', 'hint', strings.moreError) : null,
    ),
    t('p', 'rw-fineprint', strings.disclaimer),
  );
}
