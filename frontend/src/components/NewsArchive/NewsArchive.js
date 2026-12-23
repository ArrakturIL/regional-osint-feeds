import { classifyFailure, failureText } from '../../utils/feedFailure.js';
import { rwNormalizeNewsArticle } from '../../api/normalizeNewsArticle.js';
import { D, UI_HE, h, t, useEffect, useRef, useState } from '../../app/runtime.js';
import { Loading } from '../Loading/Loading.js';
import { NewsMasonry } from '../NewsMasonry/NewsMasonry.js';
import { Head } from '../SectionHead/Head.js';
import { SearchBox } from '../SearchBox/SearchBox.js';

const archiveDefaults = () => ({
  q: '',
  sort: 'latest',
  source: '',
  category: '',
  verification: '',
  minPriority: '',
  period: 'all',
  fromDate: '',
  toDate: '',
});

// Freeze relative ranges when Apply is pressed: page 2 must query the same
// interval and order hash as page 1, even if the clock crosses a minute.
export function rwArchiveRange({ period = 'all', fromDate = '', toDate = '' } = {}, now = Date.now()) {
  if (period === '24h' || period === '72h' || period === '7d')
    return { fromMs: now - { '24h': 24, '72h': 72, '7d': 168 }[period] * 3600000, toMs: null };
  if (period !== 'custom') return { fromMs: null, toMs: null };
  const midnight = value => {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError('invalid_date');
    const ms = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value)
      throw new RangeError('invalid_date');
    return ms;
  };
  const fromMs = midnight(fromDate),
    toStart = midnight(toDate);
  const toMs = toStart === null ? null : toStart + 86400000 - 1;
  if (fromMs !== null && toMs !== null && fromMs > toMs) throw new RangeError('reversed_dates');
  return { fromMs, toMs };
}

// Never sort or filter a single fetched page client-side. The API applies
// conditions globally before pagination and returns a locale-stable hash.
export function rwArchiveRequest({
  language = 'ru',
  page = 1,
  pageSize = 12,
  sort = 'latest',
  source = '',
  category = '',
  verification = '',
  minPriority = '',
  fromMs = null,
  toMs = null,
  expectedHash = null,
  q: query = '',
} = {}) {
  const q = new URLSearchParams();
  q.set('lang', language);
  q.set('limit', String(pageSize));
  q.set('offset', String((page - 1) * pageSize));
  q.set('sort', sort);
  if (String(query).trim()) q.set('q', String(query).trim().slice(0, 80));
  if (String(source).trim()) q.set('source', String(source).trim());
  if (category) q.set('category', category);
  if (verification) q.set('verification', verification);
  if (minPriority !== '' && minPriority !== null) q.set('min_priority', String(minPriority));
  if (fromMs !== null) q.set('from_ms', String(fromMs));
  if (toMs !== null) q.set('to_ms', String(toMs));
  if (page > 1 && expectedHash) q.set('expected_order_hash', expectedHash);
  return '/api/news?' + q.toString();
}

export function rwArchiveValidatePayload(body, lang, offset, pageSize) {
  const valid =
    body &&
    typeof body === 'object' &&
    body.requested_language === lang &&
    Array.isArray(body.articles) &&
    Number.isInteger(body.total_events) &&
    body.total_events >= 0 &&
    body.offset === offset &&
    body.articles.length <= pageSize &&
    typeof body.feed_order_hash === 'string' &&
    /^[a-f0-9]{64}$/i.test(body.feed_order_hash) &&
    (body.next_offset === null || body.next_offset === offset + pageSize) &&
    body.total_events >= offset + body.articles.length &&
    body.articles.every(
      (x, i) => x && typeof x.event_id === 'string' && x.event_id && x.feed_rank === offset + i,
    );
  if (!valid) throw Object.assign(new Error('Invalid news page response'), { rwInvalid: true });
  return body;
}

const RW_ARCHIVE_QUERY = {
  sort: ['priority'],
  category: ['politics', 'strike', 'military', 'negotiation', 'diplomacy', 'election', 'governance', 'sanctions', 'statement', 'other'],
  period: ['24h', '72h', '7d'],
  verification: ['multi_outlet_reporting'],
  source: null,
  q: null,
};
export function rwArchiveFiltersFromSearch(search, now = Date.now()) {
  const q = new URLSearchParams(search);
  const filters = archiveDefaults();
  for (const [name, choices] of Object.entries(RW_ARCHIVE_QUERY)) {
    const value = q.get(name);
    if (choices ? choices.includes(value) : value?.trim() && value.length <= 160)
      filters[name] = value.trim();
  }
  return { ...filters, ...rwArchiveRange(filters, now) };
}
function rwArchiveFilterParams(filters) {
  const defaults = archiveDefaults();
  return Object.fromEntries(Object.keys(RW_ARCHIVE_QUERY).map(name => [
    name, filters[name] === defaults[name] ? '' : filters[name],
  ]));
}

export function NewsArchive({ initialSearch = '', onRouteContext } = {}) {
  const [page, setPage] = useState(1),
    [expanded, setExpanded] = useState(null),
    [read, setRead] = useState({}),
    [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(null),
    [refresh, setRefresh] = useState(0);
  const [applied, setApplied] = useState(() => rwArchiveFiltersFromSearch(initialSearch)),
    [sheet, setSheet] = useState(false),
    [outlets, setOutlets] = useState([]);
  const [notice, setNotice] = useState(null);
  const orderHash = useRef(null);
  const filterOpener = useRef(null);
  const pageSize = 12,
    label = UI_HE;
  const strings = label
    ? {
        heading: 'כל העדכונים',
        search: 'חיפוש בחדשות',
        searchHint: 'מילה או שם — בעברית, ברוסית או במקור',
        sub: 'פרסומים משבעת הימים האחרונים.',
        latest: 'החדשות ביותר',
        priority: 'החשובות',
        sortLabel: 'מיון',
        filterTitle: 'סינון החדשות',
        source: 'מקור',
        sourceHint: 'שם מדויק של מקור',
        category: 'נושא',
        politics: 'פוליטיקה',
        allFeed: 'כל העדכונים',
        sectionLabel: 'מדור',
        politicsSub: 'הממשלה, הכנסת, מפלגות ובחירות בישראל. כל אמירה מובאת בשם המקור, האתר אינו תומך באף מפלגה.',
        verification: 'סיקור',
        importance: 'חשיבות',
        period: 'תקופה',
        from: 'מתאריך (UTC)',
        to: 'עד תאריך (UTC)',
        any: 'הכול',
        strike: 'תקיפה',
        military: 'צבאי',
        negotiation: 'משא ומתן',
        diplomacy: 'דיפלומטיה',
        election: 'בחירות',
        governance: 'ממשל',
        sanctions: 'סנקציות',
        statement: 'הצהרה',
        other: 'אחר',
        multiple: 'כמה מערכות חדשות',
        single: 'מקור דיווח אחד',
        p24: '24 שעות',
        p72: '3 ימים',
        p7: '7 ימים',
        custom: 'תאריכים',
        p4: '4 ומעלה',
        p7min: '7 ומעלה',
        p9: '9 ומעלה',
        apply: 'החל מסננים',
        filters: 'מסננים',
        done: 'סיום',
        anySource: 'כל המקורות',
        multiOnly: 'רק מה שדיווחו כמה מערכות',
        remove: 'הסרת המסנן',
        reset: 'איפוס',
        badDate: 'טווח תאריכים לא תקין.',
        changed: 'הסדר השתנה. חזרנו לעמוד הראשון כדי למנוע כפילויות.',
        loading: 'טוענים עמוד חדשות…',
        loadError: 'לא ניתן לטעון את עמוד החדשות. ',
        retry: 'נסו שוב',
        empty: 'אין פרסומים התואמים למסננים.',
        prev: 'הקודם',
        next: 'הבא',
        page: 'עמוד',
        of: 'מתוך',
        nav: 'דפדוף חדשות',
      }
    : {
        heading: 'Все публикации',
        search: 'Поиск по новостям',
        searchHint: 'Слово или имя — по-русски, на иврите или в оригинале',
        sub: 'Публикации за последние семь дней.',
        latest: 'Последние',
        priority: 'Важные',
        sortLabel: 'Сортировка',
        filterTitle: 'Фильтры ленты',
        source: 'Источник',
        sourceHint: 'Точное название источника',
        category: 'Категория',
        politics: 'Политика',
        allFeed: 'Вся лента',
        sectionLabel: 'Раздел',
        politicsSub: 'Правительство, Кнессет, партии и выборы в Израиле. Все заявления приведены по источникам, сайт не поддерживает ни одну партию.',
        verification: 'Освещение',
        importance: 'Важность',
        period: 'Период',
        from: 'С даты (UTC)',
        to: 'По дату (UTC)',
        any: 'Все',
        strike: 'Удары',
        military: 'Военные',
        negotiation: 'Переговоры',
        diplomacy: 'Дипломатия',
        election: 'Выборы',
        governance: 'Власть',
        sanctions: 'Санкции',
        statement: 'Заявления',
        other: 'Прочее',
        multiple: 'Несколько редакций',
        single: 'Одна цепочка сообщений',
        p24: '24 часа',
        p72: '3 дня',
        p7: '7 дней',
        custom: 'Свои даты',
        p4: 'От 4',
        p7min: 'От 7',
        p9: 'От 9',
        apply: 'Применить',
        filters: 'Фильтры',
        done: 'Готово',
        anySource: 'Все издания',
        multiOnly: 'Только то, о чём сообщили несколько редакций',
        remove: 'Убрать фильтр',
        reset: 'Сбросить',
        badDate: 'Некорректный диапазон дат.',
        changed: 'Лента изменилась. Перешли к первой странице, чтобы не дублировать новости.',
        loading: 'Загружаем страницу новостей…',
        loadError: 'Не удалось загрузить страницу. ',
        retry: 'Повторить',
        empty: 'По выбранным фильтрам публикаций нет.',
        prev: 'Назад',
        next: 'Далее',
        page: 'Страница',
        of: 'из',
        nav: 'Страницы новостей',
      };
  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setResult(null);
    (async () => {
      const timer = setTimeout(() => ctrl.abort(), 14000);
      try {
        const url = rwArchiveRequest({
          language: label ? 'he' : 'ru',
          page,
          pageSize,
          ...applied,
          expectedHash: orderHash.current,
        });
        const resp = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        if (resp.status === 409) {
          if (alive) {
            orderHash.current = null;
            setNotice(strings.changed);
            setPage(1);
            if (page === 1) setRefresh(x => x + 1);
          }
          return;
        }
        if (!resp.ok) throw Object.assign(new Error('HTTP ' + resp.status), { rwStatus: resp.status });
        let json;
        try {
          json = await resp.json();
        } catch {
          throw Object.assign(new Error('invalid JSON'), { rwInvalid: true });
        }
        const body = rwArchiveValidatePayload(json, label ? 'he' : 'ru', (page - 1) * pageSize, pageSize);
        if (alive) {
          if (page === 1) orderHash.current = body.feed_order_hash;
          setResult(body);
        }
      } catch (e) {
        // F-04: reader-facing reason, never a raw "HTTP 503" or parser message.
        if (alive) setError(failureText(classifyFailure(e, e?.rwStatus), !!label));
      } finally {
        clearTimeout(timer);
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [page, applied, refresh]);

  const list = Array.isArray(result?.articles) ? result.articles.map(rwNormalizeNewsArticle) : [];
  const total = Number.isInteger(result?.total_events) ? result.total_events : 0;
  const pages = Math.max(1, Math.ceil(total / pageSize)),
    current = Math.min(page, pages),
    begin = (page - 1) * pageSize;
  // 29.11 (owner): the filter box took ~650 px on a phone and asked for an
  // «importance from 4/7/9» and an exact outlet name. One row now: order and a
  // «Фильтры» button; the sheet changes the feed at once; active filters are
  // chips with a cross.
  const restart = () => {
    orderHash.current = null;
    setExpanded(null);
    setNotice(null);
    setPage(1);
  };
  const setFilter = (key, value) => {
    const changed = { ...applied, [key]: value };
    const next = key === 'period' ? { ...changed, ...rwArchiveRange(changed) } : changed;
    setApplied(next);
    onRouteContext?.(rwArchiveFilterParams(next));
    restart();
  };
  const reset = () => {
    const section = applied.category === 'politics' ? { category: 'politics' } : null;
    const next = { ...archiveDefaults(), ...section, sort: applied.sort, fromMs: null, toMs: null };
    setApplied(next);
    onRouteContext?.(rwArchiveFilterParams(next));
    restart();
  };
  const sortBy = sort => {
    if (applied.sort === sort) return;
    setFilter('sort', sort);
  };
  const move = next => {
    if (next < 1 || next > pages) return;
    setExpanded(null);
    setPage(next);
    requestAnimationFrame(() =>
      document.getElementById('all-news')?.scrollIntoView({ block: 'start', behavior: 'auto' }),
    );
  };
  // Outlets for the sheet: those present in the newest page of the feed.
  useEffect(() => {
    if (!sheet || outlets.length) return;
    fetch('/api/news?lang=' + (label ? 'he' : 'ru') + '&limit=40&sort=latest')
      .then(r => (r.ok ? r.json() : null))
      .then(body => {
        const names = (body?.articles || []).map(x => x?.source).filter(Boolean);
        setOutlets([...new Set(names)].sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => {});
  }, [sheet]);
  useEffect(() => {
    if (!sheet) return;
    const dialog = document.getElementById('rw-filter-sheet');
    const opener = filterOpener.current;
    const background = document.getElementById('root');
    if (!dialog || !opener) return;

    // The sheet is outside the app root so the background can be made inert.
    const wasInert = background?.inert;
    if (background) background.inert = true;
    const focusable = () =>
      Array.from(dialog.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')).filter(
        el => !el.matches(':disabled') && el.tabIndex >= 0 && el.getClientRects().length,
      );
    const onKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSheet(false);
      } else if (e.key === 'Tab') {
        const items = focusable();
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) {
          e.preventDefault();
          dialog.focus();
        } else if (!items.includes(document.activeElement) || document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    (focusable()[0] || dialog).focus();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (background) background.inert = wasInert;
      if (opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [sheet]);
  const CATEGORIES = [
    ['politics', strings.politics],
    ['strike', strings.strike],
    ['military', strings.military],
    ['negotiation', strings.negotiation],
    ['diplomacy', strings.diplomacy],
    ['election', strings.election],
    ['governance', strings.governance],
    ['sanctions', strings.sanctions],
    ['statement', strings.statement],
    ['other', strings.other],
  ];
  const PERIODS = [
    ['all', strings.any],
    ['24h', strings.p24],
    ['72h', strings.p72],
    ['7d', strings.p7],
  ];
  const active = [
    // The «Политика» tab above already shows this choice.
    applied.category && applied.category !== 'politics' && ['category', (CATEGORIES.find(c => c[0] === applied.category) || [])[1] || applied.category, ''],
    applied.period !== 'all' && ['period', (PERIODS.find(c => c[0] === applied.period) || [])[1] || applied.period, 'all'],
    applied.verification && ['verification', strings.multiple, ''],
    applied.source && ['source', applied.source, ''],
    applied.q && ['q', '«' + applied.q + '»', ''],
  ].filter(Boolean);
  const chip = (key, value, text, on) =>
    h(
      'button',
      {
        type: 'button',
        key: key + ':' + value,
        'aria-pressed': on,
        className: on ? 'active' : '',
        onClick: () => setFilter(key, value),
      },
      text,
    );
  const controls = h(
    'div',
    { className: 'rw-archive-controls rw-archive-bar' },
    h(
      'div',
      { className: 'rw-archive-sections', role: 'group', 'aria-label': strings.sectionLabel },
      ...[
        ['', strings.allFeed],
        ['politics', strings.politics],
      ].map(([value, text]) => {
        const on = value === 'politics' ? applied.category === 'politics' : applied.category !== 'politics';
        return h(
          'button',
          {
            type: 'button',
            key: value || 'all',
            'aria-pressed': on,
            className: on ? 'active' : '',
            onClick: () => on || setFilter('category', value),
          },
          text,
        );
      }),
    ),
    h(SearchBox, {
      id: 'rw-feed-search',
      value: applied.q || '',
      label: strings.search,
      placeholder: strings.searchHint,
      onSearch: value => setFilter('q', value),
    }),
    h(
      'div',
      { className: 'rw-archive-row' },
      h(
        'div',
        { className: 'rw-archive-sort', role: 'group', 'aria-label': strings.sortLabel },
        ...[
          ['latest', strings.latest],
          ['priority', strings.priority],
        ].map(([sort, text]) =>
          h(
            'button',
            {
              type: 'button',
              key: sort,
              'aria-pressed': applied.sort === sort,
              className: applied.sort === sort ? 'active' : '',
              onClick: () => sortBy(sort),
            },
            text,
          ),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'rw-archive-open' + (active.length ? ' active' : ''),
          'aria-haspopup': 'dialog',
          'aria-expanded': sheet,
          'aria-controls': sheet ? 'rw-filter-sheet' : undefined,
          ref: filterOpener,
          onClick: () => setSheet(true),
        },
        strings.filters + (active.length ? ' · ' + active.length : ''),
      ),
    ),
    active.length
      ? h(
          'div',
          { className: 'rw-archive-active' },
          ...active.map(([key, text, empty]) =>
            h(
              'button',
              {
                type: 'button',
                key,
                'aria-label': strings.remove + ': ' + text,
                onClick: () => setFilter(key, empty),
              },
              t('bdi', null, text),
              h('span', { 'aria-hidden': 'true' }, ' ×'),
            ),
          ),
        )
      : null,
    // Portalled to <body>: inside the page the sheet loses to the fixed tab bar
    // (an ancestor stacking context), as the tab bar itself once did.
    sheet
      ? D.createPortal(h(
          'div',
          { className: 'rw-sheet-backdrop', onClick: e => e.target === e.currentTarget && setSheet(false) },
          h(
            'div',
            {
              className: 'rw-sheet',
              id: 'rw-filter-sheet',
              tabIndex: -1,
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': strings.filterTitle,
            },
            h(
              'div',
              { className: 'rw-sheet-head' },
              t('strong', null, strings.filterTitle),
              h('button', { type: 'button', onClick: () => setSheet(false) }, strings.done),
            ),
            h('p', { className: 'rw-sheet-label' }, strings.category),
            h(
              'div',
              { className: 'rw-sheet-chips' },
              chip('category', '', strings.any, !applied.category),
              ...CATEGORIES.map(([v, text]) => chip('category', v, text, applied.category === v)),
            ),
            h('p', { className: 'rw-sheet-label' }, strings.period),
            h(
              'div',
              { className: 'rw-sheet-chips' },
              ...PERIODS.map(([v, text]) => chip('period', v, text, applied.period === v)),
            ),
            h(
              'label',
              { className: 'rw-sheet-toggle' },
              h('input', {
                type: 'checkbox',
                checked: applied.verification === 'multi_outlet_reporting',
                onChange: e => setFilter('verification', e.target.checked ? 'multi_outlet_reporting' : ''),
              }),
              h('span', null, strings.multiOnly),
            ),
            h(
              'label',
              { className: 'rw-sheet-select' },
              h('span', { className: 'rw-sheet-label' }, strings.source),
              h(
                'select',
                { value: applied.source, onChange: e => setFilter('source', e.target.value) },
                h('option', { value: '' }, strings.anySource),
                ...[...new Set([...outlets, ...(applied.source ? [applied.source] : [])])].map(x =>
                  h('option', { key: x, value: x }, x),
                ),
              ),
            ),
            active.length
              ? h('button', { type: 'button', className: 'rw-sheet-reset', onClick: reset }, strings.reset)
              : null,
          ),
        ), document.body)
      : null,
  );
  const feedback = loading
    ? h(Loading, { label: strings.loading })
    : error
      ? h(
          'div',
          { className: 'rw-news-page-error', role: 'alert' },
          h('p', null, strings.loadError + error),
          h('button', { type: 'button', onClick: () => setRefresh(x => x + 1) }, strings.retry),
        )
      : list.length
        ? h(NewsMasonry, {
            stories: list,
            expandedId: expanded,
            onToggle: setExpanded,
            read,
            markRead: id => setRead(x => ({ ...x, [id]: true })),
          })
        : t('p', 'hint', strings.empty);
  return h(
    'section',
    { className: 'section rw-news-archive', id: 'all-news' },
    h(Head, {
      title: strings.heading,
      icon: 'newspaper',
      sub: applied.category === 'politics' ? strings.politicsSub : strings.sub,
      right: t(
        'span',
        'hint',
        !loading && !error && total
          ? begin + 1 + '–' + Math.min(begin + pageSize, total) + ' / ' + total
          : '—',
      ),
    }),
    controls,
    notice ? h('p', { className: 'rw-archive-notice', role: 'status' }, notice) : null,
    feedback,
    !loading && !error && pages > 1
      ? h(
          'nav',
          { className: 'rw-pagination', 'aria-label': strings.nav },
          h(
            'button',
            { type: 'button', disabled: current === 1, onClick: () => move(current - 1) },
            strings.prev,
          ),
          h(
            'span',
            { className: 'rw-pagination-count', 'aria-live': 'polite' },
            strings.page + ' ' + current + ' ' + strings.of + ' ' + pages,
          ),
          h(
            'button',
            { type: 'button', disabled: current === pages, onClick: () => move(current + 1) },
            strings.next,
          ),
        )
      : null,
  );
}
