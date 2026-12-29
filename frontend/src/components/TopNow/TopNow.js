import { UI_HE, fmtTime, h, t } from '../../app/runtime.js';
import { GoLink } from '../Navigation/GoLink.js';
import { ruPlural } from '../../utils/ruPlural.js';
// «Главное сейчас» (owner 21.11; rebuilt 28.11): up to three events of equal
// weight, chosen by the rules above topEvents. The reading protocol, the lead
// card and the source network strip are gone (the source count lives in the
// home footer line).
const TOP_RANK = { urgent: 0, important: 1 };
// Owner 23.11: an outlet with a one-sided line (Al Jazeera) reaches the front
// page only when a second, independent outlet reported the same event.
export const corroborated = s =>
  !s?.needs_corroboration || Number(s.reporting_origin_count || s.source_count || 1) >= 2;
// 28.11 (owner, GPT audit): «Главное сейчас» is an EVENT of the last 12 hours,
// not a text about it, and it must earn its place:
//  · only «срочно»/«важно», published within TOP_WINDOW_MS, shown in the page
//    language;
//  · not a report, opinion, live blog, interview or «what happens now» piece;
//  · reported by ≥2 different outlets — the feed keeps one item per outlet, so
//    items are grouped here by their headline words — or an official statement
//    by the IDF / CENTCOM / Pentagon, labelled as such;
//  · at most TOP_MAX events; none qualifies → the block says so in one line.
export const TOP_WINDOW_MS = 12 * 3600e3;
export const TOP_MAX = 3;
const TOP_STOP = new Set(
  'после против время также который которые заявил заявила заявили сообщил сообщила сообщили сообщение будет может более года году этом израиль израиля израиле израильский израильская израильские израильского израильских иран ирана иране иранский иранская ישראל ישראלי איראן'.split(' '),
);
export const topWords = text =>
  new Set(
    (String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
      .filter(w => w.length >= 4 && !TOP_STOP.has(w))
      .map(w => w.slice(0, 5)),
  );
// Proper names (capitalised, not the first word): two titles that both name
// places or people must share one, so «удар по Сане» ≠ «удар по Тайзу».
export const topNames = text =>
  new Set(
    (String(text || '').match(/[\p{L}\p{N}]+/gu) || [])
      .slice(1)
      .filter(w => /^\p{Lu}/u.test(w) && w.length >= 3)
      .map(w => w.toLowerCase().slice(0, 4)),
  );
const topSame = (a, b) => {
  let n = 0;
  for (const w of a.words) if (b.words.has(w)) n += 1;
  if (!(n >= 3 || (n >= 2 && n / Math.min(a.words.size, b.words.size) >= 0.34))) return false;
  if (!a.names.size || !b.names.size) return true;
  for (const w of a.names) if (b.names.has(w)) return true;
  return false;
};
// Commentary and digests: titles that announce a report, opinion or live page.
const TOP_COMMENTARY =
  /(^|[\s:«"(])(report|analysis|opinion|op-ed|interview|podcast|explainer|live|what happens|доклад|отч[её]т|мнение|анализ|колонка|интервью|обзор|прямой эфир|что будет|что дальше|сообщение:|דוח|ניתוח|דעה|ראיון|סקירה|מה הלאה)/iu;
export const isCommentary = s => TOP_COMMENTARY.test(String(s?.title || '')) || /\?\s*$/.test(String(s?.title || ''));
const TOP_OFFICIAL = /^(ЦАХАЛ|IDF|CENTCOM|Пентагон|Pentagon|Минобороны США|צה["״]ל|דובר צה["״]ל)/u;
export const officialClaim = s => TOP_OFFICIAL.test(String(s?.title || '').trim());
export const outletOf = s => String(s?.source || '').split(' / ')[0].trim();
export function topEvents(stories, lang, now = Date.now()) {
  const shown = s => s.translation_state !== 'pending' || s.content_language === lang;
  const pool = (Array.isArray(stories) ? stories : []).filter(
    s =>
      s &&
      s.title &&
      (s.tier === 'urgent' || s.tier === 'important') &&
      shown(s) &&
      !isCommentary(s) &&
      Number.isFinite(Date.parse(s.time)) &&
      now - Date.parse(s.time) <= TOP_WINDOW_MS,
  );
  const groups = [];
  for (const s of pool) {
    // 29.11 (live): grouped by the translated title, Hebrew found 1 event where
    // Russian found 3 — Hebrew prefixes (ו/ה/ב/ל…) and the lack of capitals
    // break word and name matching. The source headline is the same for both
    // pages, so «Главное» is the same set of events in RU and HE.
    const key = s.original_headline || s.title;
    const k = { s, words: topWords(key), names: topNames(key) };
    const g = groups.find(x => x.items.some(y => topSame(k, y)));
    if (g) g.items.push(k);
    else groups.push({ items: [k] });
  }
  return groups
    .map(g => {
      const items = g.items.map(x => x.s);
      const outlets = [...new Set(items.map(outletOf).filter(Boolean))];
      const tier = items.some(x => x.tier === 'urgent') ? 'urgent' : 'important';
      // A live blog never leads when the group has a regular article.
      const pool = items.some(x => !x.live) ? items.filter(x => !x.live) : items;
      const lead =
        pool.find(x => x.tier === tier && !x.needs_corroboration && !officialClaim(x)) ||
        pool.find(x => x.tier === tier) ||
        pool[0];
      const time = items.map(x => x.time).sort()[0];
      const official = items.find(officialClaim);
      return { id: lead.id, lead, items, outlets, tier, time, official: !!official };
    })
    // Two outlets settle it; a lone official statement counts unless it came
    // only through a one-sided outlet (owner 23.11).
    .filter(e => e.outlets.length >= 2 || (e.official && e.items.every(x => !x.needs_corroboration)))
    .sort(
      (a, b) =>
        TOP_RANK[a.tier] - TOP_RANK[b.tier] ||
        b.outlets.length - a.outlets.length ||
        Date.parse(b.time) - Date.parse(a.time),
    )
    .slice(0, TOP_MAX);
}
export const outletCount = n => n + ' ' + ruPlural(n, ['издание', 'издания', 'изданий']);
// Owner 21.11: a top card must say when the news is from. Age is relative to
// render time; the absolute stamp (Israel time) sits beside it.
export function topAge(time, now, he) {
  const n = now - Date.parse(time);
  if (!Number.isFinite(n) || n < 0) return '';
  const m = Math.floor(n / 60000);
  if (m < 1) return he ? 'עכשיו' : 'только что';
  if (m < 60) return he ? 'לפני ' + m + ' דק׳' : m + ' мин назад';
  const hr = Math.floor(m / 60);
  if (hr < 24) return he ? 'לפני ' + hr + ' שע׳' : hr + ' ч назад';
  const d = Math.floor(hr / 24);
  if (he) return d === 1 ? 'לפני יום' : d === 2 ? 'לפני יומיים' : 'לפני ' + d + ' ימים';
  return d + ' ' + ruPlural(d, ['день', 'дня', 'дней']) + ' назад';
}
// Owner 22.11: many feeds send the headline again as the summary. A summary
// that only repeats the title (or is part of it) adds nothing; skip it.
const plainText = x =>
  String(x || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export function leadExcerpt(s) {
  const ex = plainText(s?.excerpt);
  const ti = plainText(s?.title);
  if (!ex || ex === ti || ti.includes(ex) || ex.includes(ti) && ex.length - ti.length < 24) return '';
  return trimExcerpt(s.excerpt);
}
// Owner 23.11: the excerpt ended mid-word («израильско…»): CSS clamped it at
// the third line. Cut in code instead: whole sentences up to the limit, else
// the last whole word plus «…»; a source summary already cut mid-word loses
// its broken tail.
export const EXCERPT_MAX = 220;
export function trimExcerpt(text, max = EXCERPT_MAX) {
  let x = String(text || '').trim();
  const cutIn = /(?:…|\.\.\.)$/.test(x);
  if (cutIn) x = x.replace(/(?:…|\.\.\.)$/, '').trim();
  if (x.length <= max && !cutIn) return x;
  const head = x.slice(0, max + 1);
  let end = -1;
  for (const m of head.matchAll(/[.!?](?:[»"”)])?(?=\s|$)/g)) end = m.index + m[0].length;
  if (end >= 80 && end <= max) return head.slice(0, end);
  const words = (x.length <= max ? x : head).split(/\s+/);
  if (x.length > max || cutIn) words.pop();
  return words.join(' ').replace(/[\s,;:—–-]+$/, '') + '…';
}
export function TopNow({ events, go }) {
  const he = UI_HE;
  const L = he
    ? {
        head: 'עיקר הדברים עכשיו',
        tier: { urgent: 'דחוף', important: 'חשוב' },
        many: names => 'דיווחו ' + names.length + ' כלי תקשורת: ' + names.join(', '),
        official: name => 'הודעה רשמית · דיווח: ' + name,
        none: 'ב־12 השעות האחרונות לא היו אירועים מרכזיים שדווחו בכמה כלי תקשורת.',
        all: 'לכל העדכונים ←',
      }
    : {
        head: 'Главное сейчас',
        tier: { urgent: 'Срочно', important: 'Важно' },
        many: names => 'Сообщили ' + outletCount(names.length) + ': ' + names.join(', '),
        official: name => 'Официальное заявление · сообщил ' + name,
        none: 'За последние 12 часов крупных событий, о которых сообщили несколько изданий, не было.',
        all: 'Вся лента →',
      };
  const list = Array.isArray(events) ? events : [];
  const card = e =>
    h(
      'article',
      { key: e.id, className: 'rw-top-card rw-top-' + e.tier },
      h(
        'p',
        { className: 'rw-top-meta' },
        h('span', { className: 'rw-top-tier rw-top-tier-' + e.tier }, L.tier[e.tier]),
        e.time
          ? h(
              'time',
              { className: 'rw-top-time', dateTime: e.time, title: fmtTime(e.time) },
              h('bdi', { dir: he ? 'rtl' : 'ltr' }, fmtTime(e.time)),
              topAge(e.time, Date.now(), he) ? ' · ' + topAge(e.time, Date.now(), he) : '',
            )
          : null,
      ),
      h(
        'h3',
        { className: 'rw-top-title' },
        e.lead.url
          ? h('a', { href: e.lead.url, target: '_blank', rel: 'noopener noreferrer' }, e.lead.title)
          : e.lead.title,
      ),
      leadExcerpt(e.lead) ? t('p', 'rw-top-excerpt', trimExcerpt(leadExcerpt(e.lead), 160)) : null,
      t('p', 'rw-top-verify', e.outlets.length >= 2 ? L.many(e.outlets) : L.official(e.outlets[0] || '')),
    );
  return h(
    'section',
    { className: 'rw-top', 'aria-labelledby': 'rw-top-head' },
    h(
      'div',
      { className: 'rw-top-main' },
      h('h2', { className: 'rw-top-head', id: 'rw-top-head' }, L.head),
      list.length ? h('div', { className: 'rw-top-list' }, ...list.map(card)) : t('p', 'rw-top-none', L.none),
      h(GoLink, { to: (he ? '/he' : '') + '/feed', go, className: 'rw-more-link rw-top-all' }, L.all),
    ),
  );
}
