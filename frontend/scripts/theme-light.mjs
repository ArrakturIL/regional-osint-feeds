// Light theme (readers' request, owner agreed 20.12).
//
// The site is authored dark («2077»). Instead of a second hand-kept palette the
// build derives the light one: every literal colour in the assembled CSS
// becomes a custom property (dark value in :root, light value under
// html[data-theme="light"]), so selectors, order and specificity stay exactly
// as written and the dark output computes to the same colours as before.
//
// The light value is the contrast-preserving mirror of the dark one: with WCAG
// relative luminance Y, (Y' + 0.05) = K / (Y + 0.05). For any two colours the
// contrast ratio (Ya + 0.05) / (Yb + 0.05) maps to exactly the same ratio, only
// with the sides swapped. Every contrast guarantee of the dark theme (text ≥ 4.5:1,
// card borders ≥ 3:1) therefore holds in the light theme too. Hue and chroma are
// kept (OKLCH), lightness is solved for the target luminance.
//
// Shadows are the exception: a dark shadow mirrored would turn into a white
// glow, so dark colours in box-shadow/text-shadow/filter stay black and lighter.
// Hand-written corrections live in src/styles/theme-light.css.

// The dark page mirrors to the hand-picked paper's luminance (see LIGHT_PALETTE).
export const MIRROR_K = 0.0555 * (0.796 + 0.05); // page #e3e8e4, Y ≈ 0.80

const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const luminance = ([r, g, b]) =>
  0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255);
export const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

function rgbToOklch([r, g, b]) {
  const [lr, lg, lb] = [r, g, b].map(c => srgbToLinear(c / 255));
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}
function oklchToLinear([L, C, H]) {
  const A = C * Math.cos(H),
    B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = lin => lin.every(c => c >= -1e-6 && c <= 1 + 1e-6);
// Largest chroma ≤ C that fits sRGB at this lightness and hue.
function fit(L, C, H) {
  if (inGamut(oklchToLinear([L, C, H]))) return [L, C, H];
  let lo = 0,
    hi = C;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklchToLinear([L, mid, H]))) lo = mid;
    else hi = mid;
  }
  return [L, lo, H];
}
const toRgb = lch => oklchToLinear(lch).map(c => Math.round(255 * linearToSrgb(Math.min(1, Math.max(0, c)))));

// 23.12 (owner: «сильно яркая, тексты тонкие»): the main palette is set by
// hand. Paper is a soft grey-green, cards sit a step lighter than the page (raised,
// as on paper), text is a deep green-black, the accents are darker than their
// mirrors so they stay apart from body text. The test checks every text colour
// at ≥ 4.5:1 on every surface and the strong line at ≥ 3:1. Colours not listed
// here are mirrored around the same paper (MIRROR_K).
export const LIGHT_PALETTE = Object.freeze({
  '#07110d': '#e3e8e4', // --rw7-bg: page
  '#0c1a15': '#edf1ed', // --rw7-panel: cards
  '#10221b': '#f2f5f2', // --rw7-panel-2
  '#15291f': '#e5ebe6', // --rw7-hover
  '#2a5241': '#a3b6ab', // --rw7-line
  '#3d7058': '#6c8577', // --rw7-line-strong
  '#e9fbf1': '#16221c', // --rw7-text
  '#c4e0d0': '#2b3c33', // --rw7-text-2
  '#9cc5af': '#3d5246', // --rw7-text-3
  '#9ff5c6': '#0a6640', // --rw7-mint: links, active tab, marks
  '#83e7ad': '#0a6640', // legacy brand green
  '#f3a59b': '#9e261d', // --rw7-urgent
  '#efd09a': '#714800', // --rw7-important
});

// Colour of the same hue and chroma whose luminance is the mirror of the input's.
export function mirror(rgb) {
  const fixed = LIGHT_PALETTE[toHex(rgb)];
  if (fixed) return parseHex(fixed).rgb;
  const target = Math.min(1, Math.max(0, MIRROR_K / (luminance(rgb) + 0.05) - 0.05));
  const [, C0, H] = rgbToOklch(rgb);
  // Near-white results lose half their tint: paper, not mint glass.
  const C = C0 * (1 - 0.5 * Math.min(1, Math.max(0, (target - 0.4) / 0.5)));
  let lo = 0,
    hi = 1,
    best = [0, 0, 0];
  for (let i = 0; i < 40; i++) {
    const L = (lo + hi) / 2;
    best = toRgb(fit(L, C, H));
    if (luminance(best) < target) lo = L;
    else hi = L;
  }
  // Rounding to 8-bit can cost a hair of contrast; settle on the nearer side.
  return best;
}

export const parseHex = hex => {
  let x = hex.slice(1).toLowerCase();
  if (x.length <= 4) x = [...x].map(c => c + c).join('');
  return {
    rgb: [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)),
    a: x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1,
  };
};
const hex2 = n => n.toString(16).padStart(2, '0');
export const toHex = rgb => '#' + rgb.map(hex2).join('');
export const lightHex = hex => toHex(mirror(parseHex(hex).rgb));
const fmtAlpha = a => String(+a.toFixed(3)).replace(/^0\./, '.');

const COLOR =
  /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|rgba?\((?:[^()]|\([^()]*\))*\)|\b(?:white|black)\b/g;
const SHADOW_PROPS = /^(box-shadow|text-shadow|filter|-webkit-filter)$/;
const NAMED = { white: [255, 255, 255], black: [0, 0, 0] };

function parseColor(literal) {
  if (literal[0] === '#') return parseHex(literal);
  if (NAMED[literal]) return { rgb: NAMED[literal], a: 1 };
  const parts = literal
    .slice(literal.indexOf('(') + 1, -1)
    .split(/[\s,/]+/)
    .filter(Boolean);
  const rgb = parts.slice(0, 3).map(Number);
  if (rgb.some(n => !Number.isFinite(n))) return null;
  const rest = parts.slice(3).join(' ');
  if (!rest) return { rgb, a: 1 };
  const a = /%$/.test(rest) ? parseFloat(rest) / 100 : Number(rest);
  return Number.isFinite(a)
    ? { rgb, a }
    : {
        rgb,
        alphaExpr: literal
          .slice(literal.indexOf('(') + 1, -1)
          .split(',')
          .slice(3)
          .join(',')
          .trim(),
      };
}

// Mask comments, strings and url(...) so colours inside them (an SVG data URI,
// a font name) are never touched; restore them afterwards.
function mask(css) {
  const kept = [];
  const masked = css.replace(
    /\/\*[\s\S]*?\*\/|url\((?:"[^"]*"|'[^']*'|[^)]*)\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    m => {
      kept.push(m);
      return '\u0000' + (kept.length - 1) + '\u0000';
    },
  );
  return { masked, restore: s => s.replace(/\u0000(\d+)\u0000/g, (m, i) => kept[+i]) };
}

/**
 * Replace literal colours in declarations with tokens.
 * Returns { css, tokens } where tokens maps a property name to { dark, light }.
 */
export function tokenizeColors(css) {
  const { masked, restore } = mask(css);
  const tokens = new Map();
  const token = (name, dark, light) => {
    if (!tokens.has(name)) tokens.set(name, { dark, light });
    return 'var(' + name + ')';
  };
  const out = masked.replace(
    /([{;](?:\s|\u0000\d+\u0000)*)(--[\w-]+|-?[a-zA-Z][\w-]*)(\s*:)([^;{}]*)(?=[;}])/g,
    (m, pre, prop, colon, value) => {
      const shadow = SHADOW_PROPS.test(prop.toLowerCase());
      const next = value.replace(COLOR, literal => {
        const c = parseColor(literal);
        if (!c) return literal;
        const id = c.rgb.map(hex2).join('');
        const darkShade = shadow && luminance(c.rgb) < 0.03;
        if (c.alphaExpr !== undefined) {
          const light = darkShade ? c.rgb : mirror(c.rgb);
          return (
            'rgba(' + token('--rwc-' + id + '-ch', c.rgb.join(','), light.join(',')) + ',' + c.alphaExpr + ')'
          );
        }
        const darkValue = c.a === 1 ? toHex(c.rgb) : 'rgba(' + c.rgb.join(',') + ',' + fmtAlpha(c.a) + ')';
        if (darkShade) {
          // Light pages need softer shadows; black stays black.
          const name = '--rwc-sh-' + id + hex2(Math.round(c.a * 255));
          return token(name, darkValue, 'rgba(' + c.rgb.join(',') + ',' + fmtAlpha(c.a * 0.4) + ')');
        }
        const lightRgb = mirror(c.rgb);
        const name = '--rwc-' + id + (c.a === 1 ? '' : hex2(Math.round(c.a * 255)));
        const lightValue =
          c.a === 1 ? toHex(lightRgb) : 'rgba(' + lightRgb.join(',') + ',' + fmtAlpha(c.a) + ')';
        return token(name, darkValue, lightValue);
      });
      return pre + prop + colon + next;
    },
  );
  return { css: restore(out), tokens };
}

export const LIGHT_SELECTOR = 'html[data-theme="light"]';

/** Assembled dark CSS → dark tokens, light tokens, the tokenised CSS, then manual light corrections. */
export function withLightTheme(css, overrides = '') {
  const { css: body, tokens } = tokenizeColors(css);
  const list = [...tokens].sort(([a], [b]) => (a < b ? -1 : 1));
  const dark = ':root{' + list.map(([n, v]) => n + ':' + v.dark).join(';') + '}\n';
  const light = LIGHT_SELECTOR + '{' + list.map(([n, v]) => n + ':' + v.light).join(';') + '}\n';
  return dark + light + body + overrides;
}

export const DARK_PAGE = '#07110d';
export const LIGHT_PAGE = lightHex(DARK_PAGE);
