import { D, UI_HE, h, t, useEffect, useRef, useState } from '../../app/runtime.js';
import { UiIcon } from '../UiIcon/UiIcon.js';
// Q6 (QA 19.11): the post id is the segment after "analysts", not the last
// segment — "/he/analysts/" used to switch to "/analysts/analysts".
export function analystPostSuffix(pathname) {
  const parts = String(pathname || '')
    .split('/')
    .filter(Boolean);
  const post = parts[parts.indexOf('analysts') + 1];
  return parts.includes('analysts') && post ? '/' + encodeURIComponent(post) : '';
}
// Display settings (20.12 light theme; 23.12 owner: a choice «как на
// устройстве» and a text size for a reader with weak sight). One «Aa» button
// opens a small panel: theme (light / dark / device) and text size (three steps).
// Both are applied before the first paint by the inline boot script
// (scripts/theme-boot.mjs); the panel only talks to window.rwTheme. Without it
// (no boot script) there is no button.
export function viewText(he) {
  return he ? VIEW_HE : VIEW_RU;
}
const VIEW_RU = {
    open: 'Вид: тема и размер текста',
    theme: 'Тема',
    light: 'Светлая',
    dark: 'Тёмная',
    system: 'Как на устройстве',
    size: 'Размер текста',
    sizes: ['Обычный', 'Крупный', 'Очень крупный'],
};
const VIEW_HE = {
    open: 'תצוגה: ערכת צבעים וגודל טקסט',
    theme: 'ערכת צבעים',
    light: 'בהירה',
    dark: 'כהה',
    system: 'לפי המכשיר',
    size: 'גודל טקסט',
    sizes: ['רגיל', 'גדול', 'גדול מאוד'],
};
export function DisplaySettings({ he }) {
  const api = typeof window !== 'undefined' ? window.rwTheme : null;
  const [state, setState] = useState(api ? api.state() : { theme: 'dark', choice: 'system', size: '0' });
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const button = useRef(null);
  useEffect(() => (api ? api.subscribe(setState) : undefined), [api]);
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const onKey = e => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current && button.current.focus();
    };
    const onDown = e => {
      if (box.current && !box.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);
  if (!api) return null;
  const tx = viewText(he);
  const option = (key, pressed, label, onClick, content) =>
    h(
      'button',
      {
        key,
        type: 'button',
        className: 'rw-view-option',
        'aria-pressed': pressed ? 'true' : 'false',
        onClick,
      },
      content || label,
    );
  return h(
    'div',
    { className: 'rw-view', ref: box },
    h(
      'button',
      {
        type: 'button',
        ref: button,
        className: 'rw-view-toggle',
        'aria-label': tx.open,
        title: tx.open,
        'aria-expanded': open ? 'true' : 'false',
        'aria-controls': 'rw-view-panel',
        onClick: () => setOpen(!open),
      },
      h('span', { 'aria-hidden': 'true' }, 'Aa'),
    ),
    open
      ? h(
          'div',
          {
            className: 'rw-view-panel',
            id: 'rw-view-panel',
            role: 'group',
            'aria-label': tx.open,
            dir: he ? 'rtl' : 'ltr',
          },
          h('p', { className: 'rw-view-label', id: 'rw-view-theme' }, tx.theme),
          h(
            'div',
            { className: 'rw-view-options rw-view-themes', role: 'group', 'aria-labelledby': 'rw-view-theme' },
            ...[
              ['light', 'sun'],
              ['dark', 'moon'],
              ['system', 'device'],
            ].map(([c, icon]) =>
              option(c, state.choice === c, tx[c], () => api.set(c), [
                h(UiIcon, { key: 'i', name: icon, size: 16 }),
                h('span', { key: 't' }, tx[c]),
              ]),
            ),
          ),
          h('p', { className: 'rw-view-label', id: 'rw-view-size' }, tx.size),
          h(
            'div',
            { className: 'rw-view-options rw-view-sizes', role: 'group', 'aria-labelledby': 'rw-view-size' },
            ...tx.sizes.map((label, i) =>
              h(
                'button',
                {
                  key: i,
                  type: 'button',
                  className: 'rw-view-option rw-view-size-' + i,
                  'aria-pressed': state.size === String(i) ? 'true' : 'false',
                  'aria-label': label,
                  title: label,
                  onClick: () => api.setSize(String(i)),
                },
                h('span', { 'aria-hidden': 'true' }, he ? 'א' : 'A'),
              ),
            ),
          ),
        )
      : null,
  );
}
// 28.11 redesign step 2 (owner 27.11: «шапка непонятная и отвлекает»): the
// header keeps the brand and the language switch only. The source counter
// (21/23) and the owner's /ops gauge moved to the home footer line; the ☰ menu
// is gone — below desktop the five sections are a bottom tab bar.
export function GlobalHeader({ active, go, routeHref }) {
  const page = routeHref ? new URL(routeHref) : location;
  const he = UI_HE,
    section =
      active === '/events'
        ? 'events'
        : active === '/feed'
          ? 'feed'
          : active === '/data'
          ? 'data'
          : active === '/analysts'
            ? 'analysts'
            : '';
  const suffix = section === 'analysts' ? analystPostSuffix(page.pathname) : '';
  const href = (locale, slug = section, preserve = true) => {
    const path =
      (locale === 'he' ? '/he' : '') +
      (slug ? '/' + slug + (slug === 'analysts' && preserve ? suffix : '') : locale === 'he' ? '' : '/');
    return path + (preserve && slug === section ? page.search + page.hash : '');
  };
  const names = [
    ['', 'Главная', 'ראשי'],
    ['feed', 'Лента', 'עדכונים'],
    ['events', 'События', 'אירועים'],
    // 29.11 (owner): «Аналитики» before «Данные».
    ['analysts', 'Аналитики', 'פרשנים'],
    ['data', 'Данные', 'נתונים'],
  ];
  const sections = (className, id) =>
    h(
      'nav',
      {
        className,
        id,
        'aria-label': he ? 'ניווט ראשי' : 'Разделы сайта',
      },
      ...names.map(([slug, ru, iv]) =>
        h(
          'a',
          {
            key: slug,
            href: href(he ? 'he' : 'ru', slug, false),
            onClick: e => {
              if (!go || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
              e.preventDefault();
              go(href(he ? 'he' : 'ru', slug, false));
            },
            className: section === slug ? 'active' : undefined,
            'aria-current': section === slug ? 'page' : undefined,
          },
          h(UiIcon, {
            name:
              slug === 'events'
                ? 'files'
                : slug === 'feed'
                  ? 'newspaper'
                  : slug === 'data'
                  ? 'database'
                  : slug === 'analysts'
                    ? 'users'
                    : 'pulse',
            size: 17,
          }),
          he ? iv : ru,
        ),
      ),
    );
  const store = locale => {
    try {
      localStorage.setItem('rw-language', locale);
    } catch {}
  };
  return h(
    'header',
    { className: 'rw-header rw-global-header', 'data-site-nav': '1' },
    h('a', { className: 'rw-skip-link', href: '#main-content' }, he ? 'דלג לתוכן' : 'К содержимому'),
    h(
      'a',
      { className: 'brand', href: href(he ? 'he' : 'ru', '', false) },
      h(
        'svg',
        { className: 'rw-brand-mark', viewBox: '0 0 30 30', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M15 2 L28 9.5 L28 20.5 L15 28 L2 20.5 L2 9.5 Z', fill: 'none', stroke: 'currentColor', strokeWidth: '1.2' }),
        h('circle', { cx: '15', cy: '15', r: '3', fill: 'currentColor' }),
      ),
      t('strong', null, 'REGIONAL WATCH'),
    ),
    h(
      'div',
      { className: 'rw-site-actions' },
      h(DisplaySettings, { he }),
      h(
        'div',
        { className: 'rw-site-language', dir: 'ltr', 'aria-label': he ? 'בחירת שפה' : 'Выбор языка' },
        ...[
          ['ru', 'RU'],
          ['he', 'עברית'],
        ].map(([locale, title]) =>
          h(
            'a',
            {
              key: locale,
              href: href(locale),
              lang: locale,
              className: (locale === 'he') === he ? 'active' : undefined,
              'aria-current': (locale === 'he') === he ? 'page' : undefined,
              onClick: () => store(locale),
            },
            title,
          ),
        ),
      ),
    ),
    sections('rw-site-links', 'rw-site-links'),
    // 28.11: below desktop the sections are a bottom tab bar. It is portalled
    // to <body>: inside the header a fixed bar painted under the page cards
    // whatever its z-index (an ancestor stacking context).
    typeof document !== 'undefined' && D?.createPortal
      ? D.createPortal(sections('rw-tabbar', 'rw-tabbar'), document.body)
      : null,
  );
}
