import { UI_HE, fmtTime, h, t } from '../../app/runtime.js';
import { TENSION_L } from '../Tension/Tension.js';
import { RW_MAP_H, RW_MAP_ISRAEL, RW_MAP_LAND, RW_MAP_REGIONS, RW_MAP_W } from './regionMapData.js';
// Home top (owner 27–28.11, redesign step 2): who we are in one line over a
// map of the region (variant Б: coastlines and Israel's outline — Golan, Judea
// and Samaria). Replaces the abstract SIG radar, which said nothing. The six
// points are the «Необычная активность» regions: quiet when as usual, lit when
// that region deviates — the map itself shows where it is restless.
// Module-level names are prefixed: the compatibility build concatenates modules.
export const HOMETOP_TEXT = {
  ru: {
    title: 'Израиль и Ближний Восток.',
    sub: 'События и аналитика.',
    calm: 'Во всех шести регионах — как обычно',
    above: 'выше нормы',
    asOf: 'данные на ',
  },
  he: {
    title: 'ישראל והמזרח התיכון.',
    sub: 'אירועים וניתוחים.',
    calm: 'בכל ששת האזורים — כרגיל',
    above: 'מעל הרגיל',
    asOf: 'נתונים נכון ל־',
  },
};
// Regions whose level is above «as usual» (1), in the map's fixed order.
export function homeTopHot(tension) {
  const regions = Array.isArray(tension?.regions) ? tension.regions : [];
  return regions.filter(r => r && RW_MAP_REGIONS[r.id] && Number(r.level) >= 2).map(r => r.id);
}
export function HomeTop({ tension, go }) {
  const he = UI_HE,
    L = HOMETOP_TEXT[he ? 'he' : 'ru'],
    names = TENSION_L[he ? 'he' : 'ru'].short;
  const hot = homeTopHot(tension);
  const hasData = Array.isArray(tension?.regions) && tension.regions.length > 0;
  const toTension = e => {
    const el = document.getElementById('rw-tension-head');
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ block: 'start', behavior: 'auto' });
  };
  return h(
    'section',
    { className: 'rw-home-top', 'aria-labelledby': 'rw-home-top-title' },
    h(
      'svg',
      {
        className: 'rw-home-map',
        viewBox: '0 0 ' + RW_MAP_W + ' ' + RW_MAP_H,
        preserveAspectRatio: 'xMidYMid slice',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('path', { className: 'rw-home-map-land', d: RW_MAP_LAND }),
      h('path', { className: 'rw-home-map-israel', d: RW_MAP_ISRAEL }),
      ...Object.entries(RW_MAP_REGIONS).map(([id, [x, y]]) => {
        const lit = hot.includes(id);
        return h(
          'g',
          { key: id, className: 'rw-home-map-point' + (lit ? ' rw-home-map-point--hot' : '') },
          h('circle', { cx: x, cy: y, r: lit ? 13 : 9, className: 'rw-home-map-ring' }),
          h('circle', { cx: x, cy: y, r: 3.6, className: 'rw-home-map-dot' }),
        );
      }),
    ),
    h(
      'div',
      { className: 'rw-home-top-text' },
      h('h1', { id: 'rw-home-top-title' }, L.title, h('span', null, L.sub)),
      hasData
        ? h(
            'p',
            { className: 'rw-home-top-status' },
            hot.length
              ? h(
                  'a',
                  { href: '#rw-tension-head', className: 'rw-home-top-hot', onClick: toTension },
                  hot.map(id => names[id] || id).join(', ') + ' — ' + L.above,
                )
              : h('a', { href: '#rw-tension-head', onClick: toTension }, L.calm),
            tension.as_of ? t('span', 'rw-home-top-asof', L.asOf + fmtTime(tension.as_of)) : null,
          )
        : null,
    ),
  );
}
