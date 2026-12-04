import { ErrorBoundary } from '../components/ErrorBoundary/ErrorBoundary.js';
import { rwNormalizeNewsArticle } from '../api/normalizeNewsArticle.js';
import { D, UI_HE, h, useEffect, useRef, useState } from './runtime.js';
import { GlobalHeader } from '../components/Header/Header.js';
import { useFeed } from '../hooks/useFeed.js';
import { rwFocusMain, rwFollowInitialHash } from '../utils/routeFocus.js';
import { HE_TEXT } from '../i18n/meta.js';
import { AnalystShared } from '../pages/Analysts/Analysts.js';
import { DataRoomV2 } from '../pages/DataRoom/DataRoom.js';
import { CasesPageV2 } from '../pages/Events/Events.js';
import { FeedPage } from '../pages/Feed/Feed.js';
import { HomeV2 } from '../pages/Home/Home.js';
// The document served on the first request defines the public site origin, even
// on a preview. Only the canonical section pages are in the sitemap; filters,
// fragments and analyst-detail URLs still belong to their section's document.
export function rwSyncRouteMetadata(doc, route, he) {
  const canonical = doc.head.querySelector('link[rel="canonical"]');
  if (!canonical?.href) return;
  const ru = new URL(route, canonical.href).href;
  const rtl = new URL(route === '/' ? '/he' : '/he' + route, ru).href;
  canonical.href = he ? rtl : ru;
  for (const lang of ['ru', 'he', 'x-default']) {
    const link = doc.head.querySelector('link[rel="alternate"][hreflang="' + lang + '"]');
    if (link) link.href = lang === 'he' ? rtl : ru;
  }
}
export function App() {
  const normalizePath = () => {
    const p = UI_HE ? location.pathname.replace(/^\/he(?=\/|$)/, '') || '/' : location.pathname;
    return p.startsWith('/analysts')
      ? '/analysts'
      : p.startsWith('/data')
        ? '/data'
        : p.startsWith('/events')
          ? '/events'
          : p.startsWith('/feed')
            ? '/feed'
            : '/';
  };
  const [visit, setVisit] = useState(() => ({ route: normalizePath(), href: location.href, key: 0 }));
  const { route, href, key } = visit;
  const current = useRef(visit);
  current.current = visit;
  const scrollPositions = useRef({ '/': 0, '/feed': 0, '/events': 0, '/data': 0, '/analysts': 0 });
  function switchRoute(path, fromPop) {
    const nextPath = new URL(path, location.origin),
      p = UI_HE ? nextPath.pathname.replace(/^\/he(?=\/|$)/, '') || '/' : nextPath.pathname;
    const target = p.startsWith('/analysts')
      ? '/analysts'
      : p.startsWith('/data')
        ? '/data'
        : p.startsWith('/events')
          ? '/events'
          : p.startsWith('/feed')
            ? '/feed'
            : '/';
    if (nextPath.href === current.current.href) return;
    scrollPositions.current[current.current.route] = window.scrollY;
    if (!fromPop)
      history.pushState({ path: target }, '', nextPath.pathname + nextPath.search + nextPath.hash);
    const render = () => setVisit(state => ({ route: target, href: nextPath.href, key: state.key + 1 }));
    if (D.flushSync) D.flushSync(render);
    else render();
    requestAnimationFrame(() => {
      const anchor = nextPath.hash
        ? document.getElementById(decodeURIComponent(nextPath.hash.slice(1)))
        : null;
      if (anchor) anchor.scrollIntoView({ block: 'start' });
      else window.scrollTo({ top: scrollPositions.current[target] || 0, behavior: 'instant' });
      if (!fromPop && !anchor) rwFocusMain(document);
    });
  }
  function go(path) {
    if (document.startViewTransition) document.startViewTransition(() => switchRoute(path, false));
    else switchRoute(path, false);
  }
  function onRouteContext(params, hash) {
    const url = new URL(location.href);
    for (const [name, value] of Object.entries(params)) {
      if (value) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    }
    if (hash !== undefined) url.hash = hash;
    if (url.href === location.href) return;
    history.replaceState(history.state, '', url);
    setVisit(state => ({ ...state, href: url.href }));
  }
  useEffect(() => rwFollowInitialHash(document, window), []);
  useEffect(() => {
    const pop = () => switchRoute(location.pathname + location.search + location.hash, true);
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    rwSyncRouteMetadata(document, route, UI_HE);
    document.title =
      (UI_HE
        ? HE_TEXT[
            route === '/events'
              ? 'events'
              : route === '/feed'
                ? 'feed'
                : route === '/data'
                ? 'data'
                : route === '/analysts'
                  ? 'analysts'
                  : 'home'
          ][0]
        : route === '/events'
          ? 'Хронология событий'
          : route === '/feed'
            ? 'Лента публикаций'
            : route === '/data'
            ? 'Данные и источники'
            : route === '/analysts'
              ? 'Аналитики и публикации'
              : 'Обстановка в регионе') + ' — REGIONAL WATCH';
  }, [route]);
  const overview = useFeed('/api/overview' + (UI_HE ? '?lang=he' : ''), 60000, true);
  const news = useFeed(
    '/api/news?lang=' + (UI_HE ? 'he' : 'ru') + '&limit=40&sort=latest',
    60000,
    route === '/',
  );
  const cases = useFeed(
    '/api/stories?lang=' + (UI_HE ? 'he' : 'ru') + '&limit=40',
    60000,
    route === '/' || route === '/events',
  );
  const editorial = useFeed(
    '/api/editorial-notes?lang=' + (UI_HE ? 'he' : 'ru') + '&limit=20',
    120000,
    route === '/',
  );
  const data = useFeed('/api/data' + (UI_HE ? '?lang=he' : ''), 120000, route === '/data' || route === '/feed');
  const officialPosts = useFeed(
    '/api/official-posts?lang=' + (UI_HE ? 'he' : 'ru') + '&limit=5',
    120000,
    route === '/feed',
  );
  const heAviation = useFeed('/api/rw-localized/aviation', 180000, UI_HE && route === '/data');
  const heSatellite = useFeed('/api/rw-localized/satellite', 180000, UI_HE && route === '/data');
  const ruAviation = useFeed('/api/rw/aviation', 180000, !UI_HE && route === '/data');
  const ruSatellite = useFeed('/api/rw/satellite', 180000, !UI_HE && route === '/data');
  const heProfiles = useFeed('/api/rw-localized/profiles', 300000, UI_HE && route === '/analysts');
  const readyNews = Array.isArray(news.value?.articles)
    ? news.value.articles.map(rwNormalizeNewsArticle)
    : [];
  const normalizedEditorial = Array.isArray(editorial.value?.notes)
    ? editorial.value.notes.map(x => ({
        id: x.id,
        headline: x.headline || x.title,
        text: x.text || x.body || '',
        sourceUrl: x.source_url || x.url,
        time: Number.isFinite(x.published_ms) ? new Date(x.published_ms).toISOString() : null,
        author: x.author,
        content_language: x.content_language,
        translation_status: x.translation_status,
        verifiedNote: x.verified_note || '',
        verifiedLanguage: x.field_languages?.verified_note || x.content_language,
      }))
    : [];
  const normalizedNews =
    news.value || editorial.value
      ? {
          stories: readyNews,
          editorials: normalizedEditorial,
          feedPending: !news.value && !news.error,
          feedLoaded: !!news.value,
        }
      : null;
  const readyCases = Array.isArray(cases.value?.stories) ? cases.value.stories : [];
  const normalizedCases = cases.value
    ? {
        stories: readyCases,
        groupCounts: cases.value.group_counts || null,
        regionCounts: cases.value.region_counts || null,
        sourceCoverage: {
          hasKnownGaps:
            Array.isArray(overview.value?.sources) &&
            overview.value.sources.some(s => s.state === 'error' || s.state === 'partial'),
        },
      }
    : null;
  return h(
    'div',
    { className: 'app-container' },
    h(GlobalHeader, { active: route, overview: overview.value, go, routeHref: href }),
    h(
      'main',
      { id: 'main-content', tabIndex: -1 },
      h(
        ErrorBoundary,
        { level: 'page', resetKey: route },
        route === '/'
          ? h(HomeV2, {
              visible: true,
              overview: overview.value,
              news: normalizedNews,
              cases: normalizedCases,
              go,
              errors: { news: news.error, cases: cases.error },
              feeds: { news, cases, editorial },
            })
          : null,
        route === '/events'
          ? h(CasesPageV2, { key, visible: true, cases: normalizedCases, error: cases.error, feed: cases, onRouteContext })
          : null,
        route === '/feed'
          ? h(FeedPage, { key, data: data.value, officialPosts: officialPosts.value, dataFeed: data, officialFeed: officialPosts, onRouteContext })
          : null,
        route === '/data'
          ? h(DataRoomV2, {
              visible: true,
              data: data.value,
              tension: overview.value?.tension,
              error: data.error,
              feed: data,
              aviation: UI_HE ? heAviation.value : ruAviation.value,
              satellite: UI_HE ? heSatellite.value : ruSatellite.value,
              aviationError: UI_HE ? heAviation.error : ruAviation.error,
              satelliteError: UI_HE ? heSatellite.error : ruSatellite.error,
              aviationPending: UI_HE
                ? !heAviation.value && !heAviation.error
                : !ruAviation.value && !ruAviation.error,
              satellitePending: UI_HE
                ? !heSatellite.value && !heSatellite.error
                : !ruSatellite.value && !ruSatellite.error,
            })
          : null,
        route === '/analysts' ? h(AnalystShared, { key, heProfiles, onRouteContext }) : null,
      ),
    ),
    // 28.11 (owner): the owner's service page lives in the page footer on
    // every page — quiet, but findable.
    h(
      'footer',
      { className: 'rw-site-footer' },
      h('span', null, 'REGIONAL WATCH'),
      h('a', { href: '/ops', className: 'rw-site-footer-ops' }, UI_HE ? 'לוח בקרה' : 'Служебный пульт'),
    ),
  );
}
