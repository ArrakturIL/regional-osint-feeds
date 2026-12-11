import { storyIdsForQuery } from './search.mjs';
import { CASE_GROUPS, caseGroup } from './case-group.mjs';
import { DAY, sourceText } from './shared.mjs';
import { respond, localized, fieldLocale } from './read-core.mjs';
import { allowedOnPage } from './display-policy.mjs';
import { textRegions } from '../tension/indicators.mjs';

const DATE_PREFIX = /^\d{4}-\d{2}(?:-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?)?/;

/** Locale-invariant provenance. Never regenerate dates or source links by AI. */
export function storyProvenance(data) {
  const validUrl = value => {
    if (typeof value !== 'string' || value.length > 2048) return null;
    try {
      const u = new URL(value);
      if (
        u.protocol !== 'https:' ||
        u.username ||
        u.password ||
        !u.hostname ||
        /^(?:localhost|127[.]|10[.]|192[.]168[.]|169[.]254[.]|0[.])/.test(u.hostname)
      )
        return null;
      return value;
    } catch {
      return null;
    }
  };
  const sources = [];
  const seen = new Set();
  // 19.11: kind (official | party_claim | media) and publisher, when the
  // monitor writes them, let the site say who said it.
  const add = (url, type, meta = {}) => {
    const safe = validUrl(url);
    if (safe && !seen.has(safe)) {
      const entry = { url: safe, type: typeof type === 'string' ? type.slice(0, 100) : 'source' };
      if (['official', 'party_claim', 'media'].includes(meta.kind)) entry.kind = meta.kind;
      if (typeof meta.publisher === 'string' && meta.publisher.trim())
        entry.publisher = meta.publisher.trim().slice(0, 80);
      sources.push(entry);
      seen.add(safe);
    }
  };
  // Q8: the monitor writes links under many keys (primary_url, designation_url,
  // secondary_url, primary_report, independent_reporting[], followup.url…).
  // Every https link it wrote is a source: explicit lists first, then primary
  // keys, then the classic fields, then everything else in payload order.
  const addAny = (value, type) => {
    if (typeof value === 'string') add(value, type);
    else if (Array.isArray(value))
      for (const item of value) {
        if (typeof item === 'string') add(item, type);
        else if (item && typeof item === 'object') add(item.url, item.type || type, item);
      }
    else if (value && typeof value === 'object') add(value.url, type);
  };
  addAny(data.sources, 'source');
  addAny(data.source_urls, 'listed_source');
  for (const [key, value] of Object.entries(data)) if (/primary/.test(key)) addAny(value, key);
  add(data.source, 'primary');
  add(data.source_url, 'primary');
  add(data.url, 'primary');
  for (const [key, value] of Object.entries(data)) addAny(value, key);
  // Preserve partial dates like 2026-09; inventing a day would be worse.
  // Free text after a date ("… approximate; …") is not part of it.
  const date = value => {
    const m = typeof value === 'string' && value.match(DATE_PREFIX);
    return m ? m[0] : null;
  };
  const firstDate = keys => keys.map(k => date(data[k])).find(Boolean) || null;
  const occurredAt = firstDate([
    'occurred_at',
    'incident_date',
    'event_date',
    'first_report_date',
    'published_date',
  ]);
  const announcedAt =
    date(data.announced_at) ||
    (data.incident_date ? date(data.event_date) : null) ||
    date(data.first_report_date);
  const publishedAt = firstDate([
    'published_date',
    'published_at',
    'publication_date',
    'publication_at',
    'publication_time',
    'first_publication',
  ]);
  return {
    event_date: occurredAt,
    occurred_at: occurredAt,
    announced_at: announcedAt,
    published_at: publishedAt,
    source_date: date(data.first_report_date),
    collected_at: data.first_observed_by_monitor || data.first_verified_monitor_cycle || null,
    source: data.source || null,
    sources,
    source_urls: sources.map(x => x.url),
    url: sources[0]?.url || null,
  };
}

// 28.11 (owner, GPT audit variant Б): a story carries its structure — a dated
// timeline, what is confirmed, what is only claimed, what is still unknown and
// when it last changed in substance. The monitor writes these Russian fields;
// the Hebrew page gets them only from Hebrew keys (no Russian on the HE page).
const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const textList = (v, n = 6, len = 300) =>
  (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? [v] : [])
    .map(x => clip(typeof x === 'string' ? x : x?.text || x?.claim || x?.description, len))
    .filter(Boolean)
    .slice(0, n);
export function storyDetails(data, lang) {
  const k = key => (lang === 'he' ? data[key + '_he'] : data[key]);
  const timeline = (Array.isArray(k('timeline')) ? k('timeline') : [])
    .map(x =>
      x && typeof x === 'object'
        ? { at: clip(x.at || x.date || x.time, 40), description: clip(x.description || x.text, 300) }
        : null,
    )
    .filter(x => x && x.at && x.description && Number.isFinite(Date.parse(x.at)))
    .slice(0, 12);
  const unknowns = textList(k('unknowns') ?? k('uncertainty'), 4);
  const changed =
    typeof data.last_material_change_at === 'string' &&
    Number.isFinite(Date.parse(data.last_material_change_at))
      ? data.last_material_change_at.slice(0, 40)
      : null;
  return {
    timeline,
    confirmed: textList(k('confirmed')),
    unconfirmed: textList(k('unconfirmed') ?? k('claimed')),
    unknowns,
    last_material_change_at: changed,
  };
}
// 29.11 (owner): «Безопасность» is 2/3 of the stories, so it splits by region.
// GPT may name them (payload.region / payload.regions with the tension-index
// ids); otherwise the title decides, then the summary. A story can sit in two
// regions; none found → 'other'.
export const STORY_REGIONS = ['israel', 'lebanon_syria', 'iran', 'gulf', 'red_sea', 'iraq', 'other'];
export function storyRegions(row) {
  const named = [row?.region, ...(Array.isArray(row?.regions) ? row.regions : [])]
    .map(x => String(x || '').trim())
    .filter(x => STORY_REGIONS.includes(x) && x !== 'other');
  if (named.length) return [...new Set(named)];
  const byTitle = textRegions(row?.title);
  if (byTitle.length) return byTitle;
  const bySummary = textRegions(row?.summary);
  return bySummary.length ? bySummary : ['other'];
}
// 28.11 (GPT audit): «События» filtered rubrics in the browser after a global
// LIMIT 40, so «Авиация» showed one story while two more sat at ranks 71–72.
// A light pass classifies every story of the 45-day window first; the page
// gets the newest `lim` of all plus the newest PER_GROUP of each rubric, and
// honest per-rubric counts.
const PER_GROUP = 10;
const WINDOW_ROWS = 500;
// 29.11 (GPT audit, owner): older stories of a rubric load page by page —
// `group` + `before` / `beforeId` (activity time and id of the last visible story).
// 03.12 (owner): sorting follows new facts, not the database write clock.
const storyActivitySql = `COALESCE(CASE WHEN json_valid(n.payload) THEN COALESCE(
  unixepoch(json_extract(n.payload,'$.last_material_change_at')),
  unixepoch(json_extract(n.payload,'$.occurred_at')),
  unixepoch(json_extract(n.payload,'$.incident_date')),
  unixepoch(json_extract(n.payload,'$.event_date')),
  unixepoch(json_extract(n.payload,'$.first_report_date'))
) * 1000 END,unixepoch(n.first_seen)*1000,n.updated_at_ms)`;
export async function readLocalizedStories(env, lang, lim, page = {}) {
  const since = Date.now() - 45 * DAY;
  const light = await env.CORE_DB.prepare(
    `SELECT n.event_id,n.updated_at_ms,COALESCE(CASE WHEN json_valid(n.payload) THEN json_extract(n.payload,'$.category') END,n.category) cat,CASE WHEN json_valid(n.payload) THEN json_extract(n.payload,'$.region') END region,CASE WHEN json_valid(n.payload) THEN json_extract(n.payload,'$.regions') END regions,CASE WHEN json_valid(n.payload) THEN COALESCE(json_extract(n.payload,'$.title_ru'),json_extract(n.payload,'$.headline_ru'),json_extract(n.payload,'$.title')) END title,CASE WHEN json_valid(n.payload) THEN substr(COALESCE(json_extract(n.payload,'$.summary_ru'),json_extract(n.payload,'$.description_ru'),''),1,600) END summary,${storyActivitySql} activity_at_ms FROM monitor_events n
     WHERE n.updated_at_ms>=? AND activity_at_ms>=? ORDER BY activity_at_ms DESC,n.event_id LIMIT ?`,
  )
    .bind(since, since, WINDOW_ROWS)
    .all();
  // 11.12 (owner): search — only dossiers whose payload holds the query.
  const found = page.q ? await storyIdsForQuery(env.CORE_DB, page.q, since) : null;
  const all = (light.results || []).filter(r => r && r.event_id && (!found || found.has(r.event_id)));
  const activityTimes = new Map(all.map(r => [r.event_id, r.activity_at_ms ?? r.updated_at_ms]));
  const ranks = new Map(all.map((r, i) => [r.event_id, i]));
  const regionsOf = new Map();
  for (const r of all) {
    let list = r.regions;
    try {
      if (typeof list === 'string') list = JSON.parse(list);
    } catch {
      list = null;
    }
    regionsOf.set(r.event_id, storyRegions({ ...r, regions: list }));
  }
  // 06.12 (owner): an «other» story about no region of ours (Apple iCloud,
  // US 911 outages from mid-November) is not a dossier of this site.
  const groupOf = new Map(all.map(r => [r.event_id, caseGroup(r.cat, r.title || '', r.summary || '')]));
  const index = all.filter(
    r =>
      !(r.cat && groupOf.get(r.event_id) === 'other' && regionsOf.get(r.event_id).every(x => x === 'other')),
  );
  const region_counts = Object.fromEntries(STORY_REGIONS.map(x => [x, 0]));
  const group_counts = { all: index.length, ...Object.fromEntries(CASE_GROUPS.map(g => [g, 0])) };
  const paging =
    Number.isFinite(page.before) && page.before > 0 && ['all', ...CASE_GROUPS].includes(page.group);
  const region =
    paging && page.group === 'security' && STORY_REGIONS.includes(page.region) ? page.region : null;
  const picked = new Set(paging ? [] : index.slice(0, lim).map(r => r.event_id));
  const perGroup = Object.fromEntries(CASE_GROUPS.map(g => [g, 0]));
  let more = 0;
  for (const r of index) {
    const g = groupOf.get(r.event_id);
    group_counts[g] += 1;
    if (g === 'security') for (const x of regionsOf.get(r.event_id)) region_counts[x] += 1;
    if (paging) {
      if (
        (page.group === 'all' || page.group === g) &&
        (!region || regionsOf.get(r.event_id).includes(region)) &&
        (activityTimes.get(r.event_id) < page.before ||
          (activityTimes.get(r.event_id) === page.before && page.beforeId && r.event_id > page.beforeId))
      ) {
        if (picked.size < lim) picked.add(r.event_id);
        else more += 1;
      }
    } else if (perGroup[g] < PER_GROUP) {
      perGroup[g] += 1;
      picked.add(r.event_id);
    }
  }
  if (!picked.size)
    return respond({
      requested_language: lang,
      stories: [],
      group_counts,
      localized_count: 0,
      has_more: false,
    });
  const ids = [...picked];
  const cols = 'SELECT n.event_id,n.category,n.payload,n.updated_at_ms';
  const joined =
    " FROM monitor_events n LEFT JOIN regional_i18n t ON t.kind='story' AND t.item_id=n.event_id AND t.language='he'";
  const ext =
    ',t.source_hash he_hash,t.title he_title,t.body he_body,t.commentary he_comment,t.quality_score he_quality';
  const where = ' WHERE n.event_id IN (' + ids.map(() => '?').join(',') + ') ORDER BY n.updated_at_ms DESC';
  const sql = lang === 'he' ? cols + ext + joined + where : cols + ' FROM monitor_events n' + where;
  const rows = await env.CORE_DB.prepare(sql)
    .bind(...ids)
    .all();
  const stories = await Promise.all(
    (rows.results || []).map(async n => {
      let data;
      try {
        data = JSON.parse(n.payload);
      } catch {
        return null;
      }
      const original = sourceText('story', data);
      if (!original.title) return null;
      const cache =
        lang === 'he'
          ? {
              source_hash: n.he_hash,
              title: n.he_title,
              body: n.he_body,
              commentary: n.he_comment,
              quality_score: n.he_quality,
            }
          : null;
      const t = await localized(env.CORE_DB, 'story', n.event_id, original, lang, cache);
      if (!allowedOnPage(lang, t.content_language)) return null; // B4: no RU/AR text without translation
      const story = {
        id: n.event_id,
        title: t.title,
        summary: t.body,
        ...storyProvenance(data),
        ...storyDetails(data, lang),
        category: data.category || n.category || null,
        group: groupOf.get(n.event_id) || caseGroup(data.category || n.category),
        regions: regionsOf.get(n.event_id) || ['other'],
        updated_at_ms: n.updated_at_ms,
        activity_at_ms: activityTimes.get(n.event_id),
        content_language: t.content_language,
      };
      return { ...story, ...fieldLocale(story, ['title', 'summary'], lang, t.translation_status) };
    }),
  );
  const valid = stories.filter(Boolean).sort((a, b) => ranks.get(a.id) - ranks.get(b.id));
  return respond({
    requested_language: lang,
    stories: valid,
    group_counts,
    region_counts,
    ...(paging ? { has_more: more > 0 } : {}),
    localized_count: valid.filter(x => x.localization_complete).length,
  });
}
