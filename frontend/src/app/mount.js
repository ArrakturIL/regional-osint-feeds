import { D, h } from './runtime.js';
import { App } from './App.js';
import { ErrorBoundary } from '../components/ErrorBoundary/ErrorBoundary.js';
// 29.11 (owner): the device remembers the language. The switch stores it
// (Header.js); a visit that starts on the site in the other language — a typed
// address, a bookmark, a search result — moves to the same page in the stored
// one. Moves inside the site and links shared to the other language from our
// own pages keep the reader where they clicked.
export function preferredLanguageTarget(loc, stored, referrer) {
  if (stored !== 'he' && stored !== 'ru') return null;
  try {
    if (referrer && new URL(referrer).origin === loc.origin) return null;
  } catch {}
  const he = loc.pathname === '/he' || loc.pathname.startsWith('/he/');
  if ((stored === 'he') === he || loc.pathname.startsWith('/ops')) return null;
  const path = stored === 'he' ? '/he' + (loc.pathname === '/' ? '' : loc.pathname) : loc.pathname.replace(/^\/he(?=\/|$)/, '') || '/';
  return path + loc.search + loc.hash;
}
let rwStoredLanguage = null;
try {
  rwStoredLanguage = localStorage.getItem('rw-language');
} catch {}
const rwLanguageTarget = preferredLanguageTarget(location, rwStoredLanguage, document.referrer);
if (rwLanguageTarget) location.replace(rwLanguageTarget);
const root = document.getElementById('root');
if (!rwLanguageTarget) D.createRoot(root).render(h(ErrorBoundary, { level: 'app' }, h(App)));
