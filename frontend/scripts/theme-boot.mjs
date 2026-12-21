// Light theme (20.12): the theme is set before the first paint by a small
// inline script in <head>, so a reader never sees the other theme flash.
//
// No stored choice → the theme follows the device (prefers-color-scheme), live.
// The header button stores a choice only when it differs from the device; a
// choice equal to the device clears the key, and the site follows the device
// again. The button reads and changes the theme through window.rwTheme.
import { DARK_PAGE, LIGHT_PAGE } from './theme-light.mjs';

export const THEME_KEY = 'rw-theme';

// Runs in the browser as is (stringified): ES5, no imports, no closures over
// module scope — the colours are passed in.
export function rwThemeBoot(win, doc, key, pageDark, pageLight) {
  var media = win.matchMedia ? win.matchMedia('(prefers-color-scheme: light)') : null;
  var listeners = [];
  function stored() {
    try {
      var v = win.localStorage.getItem(key);
      return v === 'light' || v === 'dark' ? v : null;
    } catch (e) {
      return null;
    }
  }
  function device() {
    return media && media.matches ? 'light' : 'dark';
  }
  // Set only when storage is blocked (private mode): the choice then holds
  // for this page.
  var forced = null;
  function current() {
    return forced || stored() || device();
  }
  function apply() {
    var theme = current();
    doc.documentElement.setAttribute('data-theme', theme);
    var meta = doc.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? pageLight : pageDark);
    for (var i = 0; i < listeners.length; i++) listeners[i](theme);
  }
  function set(theme) {
    if (theme !== 'light' && theme !== 'dark') return;
    forced = null;
    try {
      if (theme === device()) win.localStorage.removeItem(key);
      else win.localStorage.setItem(key, theme);
    } catch (e) {}
    if (current() !== theme) forced = theme;
    apply();
  }
  function subscribe(fn) {
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (f) {
        return f !== fn;
      });
    };
  }
  if (media) {
    var onChange = function () {
      if (!stored() && !forced) apply();
    };
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }
  // Another tab changed the choice.
  if (win.addEventListener)
    win.addEventListener('storage', function (e) {
      if (e.key === key || e.key === null) apply();
    });
  win.rwTheme = { get: current, set: set, subscribe: subscribe };
  apply();
}

export const THEME_BOOT_SCRIPT =
  '<script>(' +
  rwThemeBoot.toString() +
  ')(window,document,' +
  JSON.stringify(THEME_KEY) +
  ',' +
  JSON.stringify(DARK_PAGE) +
  ',' +
  JSON.stringify(LIGHT_PAGE) +
  ')</script>';

// Insert right before the stylesheet, so the attribute is there before any paint.
export function withThemeBoot(html) {
  if (html.includes('function rwThemeBoot')) return html;
  const at = html.indexOf('<link rel="stylesheet"');
  if (at < 0) throw Error('theme boot: no stylesheet link');
  return html.slice(0, at) + THEME_BOOT_SCRIPT + html.slice(at);
}
