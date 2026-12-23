// Text size (23.12, a reader with weak sight asked for a bigger-font button).
//
// The stylesheet sets type in px. The build multiplies every font size by one
// custom property, so the reader's choice enlarges the text only: layout widths,
// gaps and icons stay, lines wrap (WCAG 1.4.4). em and % sizes already follow
// their parent and are left alone.
//
//   font-size:14px                → font-size:calc(14px*var(--rw-text,1))
//   font:600 12px/1.4 var(--mono) → font:600 calc(12px*var(--rw-text,1))/1.4 var(--mono)
//   font-size:clamp(20px,2vw,26px)→ font-size:calc(clamp(20px,2vw,26px)*var(--rw-text,1))
//
// --rw-text follows --rw-text-root from html[data-text-size] (set before the
// first paint by the boot script); a component can cap it locally with
// --rw-text:min(var(--rw-text-root,1),N) — the header and the tab bar do.

export const TEXT_SIZES = Object.freeze([
  { id: '0', scale: 1, ru: 'Обычный', he: 'רגיל' },
  { id: '1', scale: 1.2, ru: 'Крупный', he: 'גדול' },
  { id: '2', scale: 1.4, ru: 'Очень крупный', he: 'גדול מאוד' },
]);

const VAR = 'var(--rw-text,1)';
const scaled = size => 'calc(' + size + '*' + VAR + ')';

function mask(css) {
  const kept = [];
  const masked = css.replace(
    /\/\*[\s\S]*?\*\/|url\((?:"[^"]*"|'[^']*'|[^)]*)\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    m => {
      kept.push(m);
      return '\u0001' + (kept.length - 1) + '\u0001';
    },
  );
  return { masked, restore: s => s.replace(/\u0001(\d+)\u0001/g, (m, i) => kept[+i]) };
}

// A size token: a px/rem length, or a clamp/min/max/calc of them.
const SIZE = /(?:clamp|min|max|calc)\((?:[^()]|\([^()]*\))*\)|-?\d*\.?\d+(?:px|rem)\b/;

export function scaleFontSizes(css) {
  const { masked, restore } = mask(css);
  const out = masked.replace(
    /([{;](?:\s|\u0001\d+\u0001)*)(font-size|font)(\s*:\s*)([^;{}]*)(?=[;}])/g,
    (m, pre, prop, colon, value) => {
      if (value.includes('--rw-text')) return m;
      if (prop === 'font-size') {
        const v = value.trim().match(/^(.*?)(\s*!important)?$/);
        if (!new RegExp('^(?:' + SIZE.source + ')$').test(v[1])) return m;
        return pre + prop + colon + scaled(v[1]) + (v[2] || '');
      }
      // Shorthand: [style] [variant] [weight] [stretch] size[/line-height] family.
      // The size is the first length token; a weight is a bare number, never a length.
      const at = value.search(SIZE);
      if (at < 0) return m;
      const token = value.slice(at).match(SIZE)[0];
      return pre + prop + colon + value.slice(0, at) + scaled(token) + value.slice(at + token.length);
    },
  );
  return restore(out);
}

export function textScaleCss() {
  return TEXT_SIZES.filter(s => s.scale !== 1)
    .map(s => 'html[data-text-size="' + s.id + '"]{--rw-text-root:' + s.scale + '}')
    .join('')
    .concat(':root{--rw-text:var(--rw-text-root,1)}');
}
