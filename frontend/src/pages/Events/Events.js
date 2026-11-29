import { FeedState } from '../../components/FeedState/FeedState.js';
import { normalizeCase } from '../../api/normalizeCase.js';
import { UI_HE, h, t, useEffect, useRef, useState } from '../../app/runtime.js';
import { Loading } from '../../components/Loading/Loading.js';
import { Intro } from '../../components/PageIntro/Intro.js';
import { Head } from '../../components/SectionHead/Head.js';
import { ruPlural } from '../../utils/ruPlural.js';
import { StoryDossier } from '../../components/StoryDossier/StoryDossier.js';
export function CasesPageV2({ visible, cases, error, feed }) {
  const [group, setGroup] = useState('all'),
    [expanded, setExpanded] = useState(null),
    deepLinkVisited = useRef(null);
  const path = '/' + (UI_HE ? 'he/' : '') + 'events';
  const strings = UI_HE
    ? {
        kicker: 'תיקי אירועים · ממקור למסקנה',
        title: 'אירועים',
        accent: 'והקשר',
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
        shown: (n, m) => 'מוצגים ' + n + ' האחרונים מתוך ' + m + ' מ־45 הימים האחרונים.',
        more: 'הצגת עוד',
        moreLoading: 'טוענים…',
        moreError: 'הטעינה נכשלה. אפשר לנסות שוב.',
        load: 'טוענים תיקי אירועים…',
        disclaimer: 'אנו מסכמים מקורות ומציינים מי דיווח מה.',
      }
    : {
        kicker: 'ИСТОРИИ · ОТ ПЕРВОИСТОЧНИКА ДО ВЫВОДА',
        title: 'Истории',
        accent: 'событий',
        desc: 'Не поток заголовков: хронология, что подтверждено, что заявлено и что остаётся неясным — со ссылками на первоисточники.',
        head: 'Все истории',
        sub: 'Каждая история собирает публикации о событии и его развитии.',
        all: 'Все',
        security: 'Безопасность',
        aviation: 'Авиация',
        maritime: 'Море',
        other: 'Прочее',
        count: n => n + ' ' + ruPlural(n, ['история', 'истории', 'историй']),
        missing: 'Запрашиваемой истории нет в этой ленте.',
        switchOriginal: 'Открыть оригинал',
        empty: 'В этой категории пока нет записей.',
        shown: (n, m) => 'Показаны последние ' + n + ' из ' + m + ' за 45 дней.',
        more: 'Показать ещё',
        moreLoading: 'Загружаем…',
        moreError: 'Не удалось загрузить. Попробуй ещё раз.',
        load: 'Загружаем журнал мониторинга…',
        disclaimer: 'Мы пересказываем источники и указываем, кто что сообщил.',
      };
  const list = Array.isArray(cases?.stories) ? cases.stories : [];
  // 29.11 (GPT audit, owner): older stories of a rubric load page by page;
  // pages are kept per rubric and merged with the first page by id.
  const [pages, setPages] = useState({}),
    [paging, setPaging] = useState(null);
  const seenIds = new Set(list.map(x => x.id));
  const all = [
    ...list,
    ...Object.values(pages)
      .flatMap(p => p.items)
      .filter(x => x?.id && !seenIds.has(x.id) && seenIds.add(x.id)),
  ]
    .sort((a, b) => (b.updated_at_ms || 0) - (a.updated_at_ms || 0))
    .map(normalizeCase);
  // Owner 21.11: a chip shows how many stories it holds, so a rare group
  // (aviation is often one story) reads as rare rather than broken.
  const inGroup = key => all.filter(x => key === 'all' || x.group === key);
  const filtered = inGroup(group);
  // 29.11 (owner): «не больше 10 на категорию, включая „Все“»; each tap adds 10.
  const STEP = 10;
  const [cap, setCap] = useState({});
  const limit = cap[group] || STEP;
  const visibleList = filtered.slice(0, limit);
  // 28.11: chip numbers are the server's per-rubric totals for 45 days, not a
  // count inside whatever slice the page happens to hold.
  const total = key => (Number.isFinite(cases?.groupCounts?.[key]) ? cases.groupCounts[key] : inGroup(key).length);
  const loadMore = async () => {
    const g = group,
      next = limit + STEP;
    // The first page is contiguous only at the top (newest 40 + newest 10 per
    // rubric), so every tap asks the server for the 10 right after the last
    // visible story; anything already held merges by id.
    if (pages[g]?.done) {
      setCap(c => ({ ...c, [g]: next }));
      return;
    }
    const shown = visibleList.map(x => x.updated_at_ms).filter(Number.isFinite);
    if (!shown.length || paging?.state === 'loading') return;
    setPaging({ group: g, state: 'loading' });
    try {
      const r = await fetch(
        '/api/stories?lang=' +
          (UI_HE ? 'he' : 'ru') +
          '&limit=' +
          STEP +
          '&group=' +
          encodeURIComponent(g) +
          '&before=' +
          Math.min(...shown),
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
    total(group) > visibleList.length &&
    (filtered.length > visibleList.length || !pages[group]?.done);
  const id = new URLSearchParams(location.search).get('story');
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
        right: t('span', 'hint', strings.count(total(group))),
      }),
      h(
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
              onClick: () => setGroup(key),
            },
            label,
            cases ? h('b', { className: 'rw-filter-count' }, String(n)) : null,
          );
        }),
      ),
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
      cases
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
      cases && !filtered.length ? t('p', 'hint', strings.empty) : null,
      cases && visibleList.length && total(group) > visibleList.length
        ? t('p', 'hint', strings.shown(visibleList.length, total(group)))
        : null,
      canMore
        ? h(
            'button',
            {
              type: 'button',
              className: 'more',
              disabled: paging?.state === 'loading',
              onClick: loadMore,
            },
            paging?.state === 'loading' && paging.group === group ? strings.moreLoading : strings.more,
          )
        : null,
      paging?.state === 'error' && paging.group === group ? t('p', 'hint', strings.moreError) : null,
    ),
    t('p', 'rw-fineprint', strings.disclaimer),
  );
}
