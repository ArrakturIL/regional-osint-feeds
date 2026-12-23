// Display settings, set before the first paint by a small inline script in
// <head>, so a reader never sees the other theme or text size flash.
//
// Theme (20.12, light theme): the reader's choice is light, dark or «как на
// устройстве» (system, the default: follows prefers-color-scheme, live).
// Text size (23.12): 0 normal, 1 large, 2 extra large (scripts/text-scale.mjs).
// Both are kept in localStorage; the header panel talks to window.rwTheme.
import { DARK_PAGE, LIGHT_PAGE } from './theme-light.mjs';

export const THEME_KEY = 'rw-theme';
export const TEXT_KEY = 'rw-text-size';

// Runs in the browser as is (stringified): ES5, no imports, no closures over
// module scope — keys and colours are passed in.
export function rwThemeBoot(win, doc, keys, pageDark, pageLight) {
  var media = win.matchMedia ? win.matchMedia('(prefers-color-scheme: light)') : null;
  var listeners = [];
  // Used only when storage is blocked (private mode): choices then hold for this page.
  var memory = {};
  function read(key, ok) {
    var v = null;
    try {
      v = win.localStorage.getItem(key);
    } catch (e) {}
    if (v === null && memory[key] !== undefined) v = memory[key];
    return ok(v) ? v : null;
  }
  function write(key, value) {
    memory[key] = value;
    try {
      if (value === null) win.localStorage.removeItem(key);
      else win.localStorage.setItem(key, value);
      delete memory[key];
    } catch (e) {}
  }
  function isTheme(v) {
    return v === 'light' || v === 'dark';
  }
  function isSize(v) {
    return v === '1' || v === '2';
  }
  function device() {
    return media && media.matches ? 'light' : 'dark';
  }
  function choice() {
    return read(keys.theme, isTheme) || 'system';
  }
  function theme() {
    var c = choice();
    return c === 'system' ? device() : c;
  }
  function size() {
    return read(keys.text, isSize) || '0';
  }
  function state() {
    return { theme: theme(), choice: choice(), size: size() };
  }
  function apply() {
    var root = doc.documentElement,
      s = state();
    root.setAttribute('data-theme', s.theme);
    if (s.size === '0') root.removeAttribute('data-text-size');
    else root.setAttribute('data-text-size', s.size);
    var meta = doc.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', s.theme === 'light' ? pageLight : pageDark);
    for (var i = 0; i < listeners.length; i++) listeners[i](s);
  }
  function setTheme(c) {
    if (c !== 'light' && c !== 'dark' && c !== 'system') return;
    write(keys.theme, c === 'system' ? null : c);
    apply();
  }
  function setSize(v) {
    v = String(v);
    if (v !== '0' && !isSize(v)) return;
    write(keys.text, v === '0' ? null : v);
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
      if (choice() === 'system') apply();
    };
    if (media.addEventListener) media.addEventListener('change', onChange);
    else if (media.addListener) media.addListener(onChange);
  }
  // Another tab changed a choice.
  if (win.addEventListener)
    win.addEventListener('storage', function (e) {
      if (e.key === keys.theme || e.key === keys.text || e.key === null) apply();
    });
  win.rwTheme = {
    get: theme,
    state: state,
    set: setTheme,
    setSize: setSize,
    subscribe: subscribe,
  };
  apply();
}

export const THEME_BOOT_SCRIPT =
  '<script>(' +
  rwThemeBoot.toString() +
  ')(window,document,' +
  JSON.stringify({ theme: THEME_KEY, text: TEXT_KEY }) +
  ',' +
  JSON.stringify(DARK_PAGE) +
  ',' +
  JSON.stringify(LIGHT_PAGE) +
  ')</script>';

// Insert right before the stylesheet, so the attributes are there before any paint.
export function withThemeBoot(html) {
  if (html.includes('function rwThemeBoot')) return html;
  const at = html.indexOf('<link rel="stylesheet"');
  if (at < 0) throw Error('theme boot: no stylesheet link');
  return html.slice(0, at) + THEME_BOOT_SCRIPT + html.slice(at);
}
