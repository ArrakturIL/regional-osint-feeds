import { UI_HE, h } from '../../app/runtime.js';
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
  },
  he: {
    title: 'ישראל והמזרח התיכון.',
    sub: 'אירועים וניתוחים.',
  },
};
// 28.11 (owner): the top is only the title over the map. A text line about
// the lit regions repeated the «Необычная активность» block right below it.
// Regions whose level is above «as usual» (1), in the map's fixed order.
export function homeTopHot(tension) {
  const regions = Array.isArray(tension?.regions) ? tension.regions : [];
  return regions.filter(r => r && RW_MAP_REGIONS[r.id] && Number(r.level) >= 2).map(r => r.id);
}
export function HomeTop({ tension, go }) {
  const L = HOMETOP_TEXT[UI_HE ? 'he' : 'ru'];
  const hot = homeTopHot(tension);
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
    ),
  );
}
