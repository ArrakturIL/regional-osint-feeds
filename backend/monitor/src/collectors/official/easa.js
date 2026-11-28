import { EASA } from '../../config/constants.js';
import { get } from '../../network/http.js';
import { item } from '../../observations/item.js';
import { href, textOnly } from '../../utils/text.js';

// Same official EASA service; JSON export supplies validity and current status.
// RSS issue dates alone are not sufficient: a July CZIB may still be active.
const EASA_INDEX = 'https://www.easa.europa.eu/en/domains/air-operations/czibs/export-json?page&_format=json';
const REGION =
  /iran|iraq|syria|lebanon|jordan|israel|persian gulf|gulf of oman|hormuz|bahrain|kuwait|qatar|emirates|saudi arabia|oman|yemen|red sea/i;
const identity = value =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
const untilDate = value => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value || '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], 23, 59, 59));
  const valid = d.getUTCFullYear() === +m[3] && d.getUTCMonth() + 1 === +m[2] && d.getUTCDate() === +m[1];
  return valid ? d.toISOString() : null;
};
// Index rows are status records, not news. `checked_week` re-records an
// unchanged bulletin once a week (observations keep one row per distinct
// payload), so the aviation API can read a short window and a long-standing
// active CZIB never ages out of it.
const EASA_WEEK = 7 * 86_400_000;
export async function airBulletins(_env, slot = Date.now()) {
  const now = Number.isFinite(slot) ? slot : Date.now();
  const xml = await get(EASA, 'text');
  const entries = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  if (!entries.length) throw new Error('EASA feed returned no items');
  const bulletins = entries.flatMap(([, entry]) => {
    const field = name =>
      textOnly(entry.match(new RegExp('<' + name + '\\b[^>]*>([\\s\\S]*?)</' + name + '>', 'i'))?.[1]);
    const url = href(field('link'), EASA);
    const title = field('title');
    if (!url || !title) return [];
    return [
      item(url, {
        title,
        url,
        area: title,
        published: field('pubDate') || null,
        description: field('description') || null,
      }),
    ];
  });
  // Existing observations remain for provenance; their published dates never
  // establish whether a bulletin is still in force.
  let index;
  try {
    index = await get(EASA_INDEX, 'json');
    if (!Array.isArray(index?.conflict_zones)) throw new Error('unexpected EASA index');
  } catch {
    return {
      entries: bulletins.filter(x => REGION.test(x.payload.title)),
      missing: ['easa_validity_index_unavailable'],
      detail: 'EASA RSS fetched; validity and active status not verified by official JSON index',
    };
  }
  const links = new Map(bulletins.map(x => [identity(x.payload.title), x.payload.url]));
  const indexed = index.conflict_zones
    .filter(x => REGION.test(String(x.name || '') + ' ' + String(x.country || '')))
    .flatMap(x => {
      const id = String(x.Nid || '').trim();
      const title = String(x.name || '')
        .trim()
        .slice(0, 130);
      const validUntil = untilDate(x.valid_until_date);
      const status = String(x.status || '')
        .trim()
        .toLowerCase();
      if (
        !/^\d{1,9}$/.test(id) ||
        !title ||
        !validUntil ||
        !['active', 'withdrawn', 'suspended'].includes(status)
      )
        return [];
      // The export gives `updated` as plain ISO («2026-05-12T16:42:06+03:00»);
      // older exports wrapped it in <time datetime="…">.
      const rawUpdated = String(x.updated || '');
      const revisedRaw = /datetime="([^"]+)"/.exec(rawUpdated)?.[1] || rawUpdated.trim();
      const revised = Number.isFinite(Date.parse(revisedRaw)) ? revisedRaw : null;
      const match = links.get(identity(title));
      const url = match?.startsWith('https://www.easa.europa.eu/') ? match : EASA_INDEX;
      return [
        item('easa-index:' + id, {
          title,
          area: String(x.country || '').slice(0, 160),
          url,
          official_index_url: EASA_INDEX,
          published: String(x.issued_date || '') || null,
          revision_at: revised,
          valid_until: validUntil,
          status,
          nid: id,
          evidence: 'easa_official_index',
          checked_week: Math.floor(now / EASA_WEEK),
        }),
      ];
    });
  return { entries: [...bulletins.filter(x => REGION.test(x.payload.title)), ...indexed] };
}
