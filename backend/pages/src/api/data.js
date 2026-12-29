// Pages /api/data from D1 observations. Market sentiment is not verified evidence.
import { ISO, assembleSources } from './sources.js';
const json = s => {
  try {
    const x = typeof s === 'string' ? JSON.parse(s) : s;
    return x && typeof x === 'object' && !Array.isArray(x) ? x : {};
  } catch {
    return {};
  }
};
const str = x => (typeof x === 'string' ? x.trim() : '');
// 29.12: official feeds keep HTML entities («Egypt &nbsp;due to»). They are
// decoded here, not in the collector: a changed stored payload would look like
// a new official warning to the tension index.
const NAMED = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};
const prose = x =>
  str(x)
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => {
      if (name) return NAMED[name.toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
const numeric = x => (Number.isFinite(Number(x)) ? Number(x) : 0);
const yesPrice = x => {
  // Gamma outcome order is not the YES/NO order; null is not zero.
  const outcomes = Array.isArray(x?.outcomes) ? x.outcomes : [];
  const prices = Array.isArray(x?.outcome_prices) ? x.outcome_prices : [];
  const matches = outcomes.flatMap((o, i) =>
    String(o ?? '')
      .trim()
      .toLowerCase() === 'yes'
      ? [i]
      : [],
  );
  if (matches.length !== 1) return null;
  const raw = prices[matches[0]];
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const price = Number(raw);
  return Number.isFinite(price) && price >= 0 && price <= 1 ? price : null;
};
const validHttps = x => {
  try {
    const u = new URL(String(x || ''));
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};
function marketSnapshots(rows, nowMs) {
  const groups = new Map();
  for (const row of rows) {
    const p = json(row.payload),
      id = str(p.market_id);
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push({ at: Number(row.observed_at) || 0, payload: p });
  }
  const markets = [];
  for (const [id, items] of groups) {
    items.sort((a, b) => b.at - a.at);
    const latest = items[0],
      previous = items[1] || null,
      p = latest.payload,
      yes = yesPrice(p),
      end = Date.parse(p.ends_at || '');
    if (
      yes === null ||
      p.closed === true ||
      p.active === false ||
      !Number.isFinite(end) ||
      end <= nowMs ||
      !str(p.question)
    )
      continue;
    const url = validHttps(p.url);
    if (!url || !url.startsWith('https://polymarket.com/event/')) continue;
    const prior = previous && yesPrice(previous.payload);
    const changePoints = typeof prior === 'number' ? (yes - prior) * 100 : null;
    markets.push({
      id,
      question: p.question,
      yes,
      volume: numeric(p.volume_24h),
      liquidity: numeric(p.liquidity),
      url,
      asOf: ISO(latest.at),
      end: p.ends_at,
      changePoints,
      comparisonFrom: changePoints === null ? null : ISO(previous.at),
      price_kind: 'yes_token_price',
      independent_probability: false,
      market_status: 'active',
      caveat:
        'Цена YES-токена отражает сделки и правила рынка, а не независимо подтверждённую вероятность события.',
    });
  }
  return markets.sort((a, b) => b.volume - a.volume || a.id.localeCompare(b.id));
}
function officialGroups(rows) {
  const by = { idf_official: [], marad_official: [], centcom_dvids: [] };
  const seen = { idf_official: new Set(), marad_official: new Set(), centcom_dvids: new Set() };
  for (const row of rows) {
    if (!Object.hasOwn(by, row.source)) continue;
    const raw = json(row.payload),
      url = validHttps(raw.url),
      source = row.source;
    if (!url || seen[source].has(url) || by[source].length >= 3) continue;
    seen[source].add(url);
    const maritime = source === 'marad_official',
      military = source === 'idf_official';
    const item = {
      title: prose(raw.title),
      id: maritime ? str(raw.advisory_id) : '',
      active: maritime && raw.status === 'active',
      description: prose(military ? raw.excerpt : raw.caveat),
      url,
      published: str(raw.published_at) || null,
      observed: ISO(row.observed_at),
    };
    if (item.title) by[source].push(item);
  }
  by.marad_official.sort((a, b) => b.id.localeCompare(a.id));
  by.centcom_dvids.sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0));
  return { home: by.idf_official, marad: by.marad_official, centcom: by.centcom_dvids };
}
// 21.11 (owner, variant A): the advisories Monitor already collects but the
// site never showed — EASA, FCDO, US State Department — for «Лента».
// Titles stay in the original language.
const ADVISORY_SOURCES = Object.freeze(['easa', 'fcdo', 'state_dept']);
function advisoryGroups(rows) {
  const out = { easa: [], fcdo: [], state: [] };
  const key = { easa: 'easa', fcdo: 'fcdo', state_dept: 'state' };
  const seen = new Set();
  // 29.11 (GPT audit): explicit dates. EASA's validity index (step 6) gives the
  // revision, status and «valid until» of each CZIB page; the RSS row is the
  // item, the index row enriches it and is never shown on its own.
  const easaIndex = new Map();
  for (const row of rows) {
    if (row.source !== 'easa') continue;
    const raw = json(row.payload);
    const url = validHttps(raw.url);
    if (raw.evidence === 'easa_official_index' && url && !easaIndex.has(url)) easaIndex.set(url, raw);
  }
  for (const row of rows) {
    const k = key[row.source];
    if (!k) continue;
    const raw = json(row.payload),
      url = validHttps(raw.url);
    if (raw.evidence === 'easa_official_index') continue;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const published = str(raw.updated_at) || str(raw.published) || null;
    const item = {
      title: prose(raw.title),
      url,
      published:
        published && Number.isFinite(Date.parse(published))
          ? new Date(Date.parse(published)).toISOString()
          : null,
      description:
        row.source === 'fcdo'
          ? prose(raw.change_description)
          : row.source === 'state_dept'
            ? prose(raw.description).slice(0, 300)
            : '',
      observed: ISO(row.observed_at),
      // FCDO and the State Department date a standing page by its last update.
      date_kind: row.source === 'easa' ? 'published' : 'updated',
    };
    const index = row.source === 'easa' ? easaIndex.get(url) : null;
    if (index) {
      const iso = v => (v && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);
      item.valid_until = iso(index.valid_until);
      item.revised = iso(index.revision_at);
      item.active = String(index.status || '').toLowerCase() === 'active';
    }
    if (item.title) out[k].push(item);
  }
  // Newest first by the source's own date, three per body.
  for (const k of Object.keys(out))
    out[k] = out[k]
      .sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0))
      // EASA keeps one URL per revision (…-r3, …-r4): the newest of a title wins.
      .filter((x, i, all) => all.findIndex(y => y.title === x.title) === i)
      .slice(0, 3);
  return out;
}
function satelliteItems(rows) {
  const seen = new Set(),
    out = [];
  for (const row of rows) {
    const p = json(row.payload),
      id = str(p.scene_id);
    if (!id || seen.has(id)) continue;
    const url = validHttps(p.item_url);
    if (!url) continue;
    seen.add(id);
    out.push({ id, area: str(p.area), acquiredAt: str(p.acquired_at) || null, cloudCover: null, url });
    if (out.length >= 10) break;
  }
  return out;
}
export function assembleData({
  marketRows = [],
  officialRows = [],
  sceneRows = [],
  advisoryRows = [],
  statusRows = [],
  nowMs = Date.now(),
  lang = 'ru',
} = {}) {
  const official = officialGroups(officialRows);
  const he = lang === 'he';
  // 21.11: the Russian market caveat and Russian source labels stay out of ?lang=he.
  const markets = marketSnapshots(marketRows, nowMs);
  const sources = assembleSources(statusRows);
  return {
    generatedAt: ISO(nowMs),
    markets: he ? markets.map(({ caveat, ...m }) => m) : markets,
    home: official.home,
    airbridge: null,
    aviationSamples: [],
    providerLimits: [],
    satelliteScenes: satelliteItems(sceneRows),
    marad: official.marad,
    centcom: official.centcom,
    advisories: advisoryGroups(advisoryRows),
    alt: null,
    sources: he ? sources.map(x => ({ ...x, label: x.label_he })) : sources,
  };
}
export async function dataFromD1(env, nowMs = Date.now(), lang = 'ru') {
  const db = env.DB;
  if (!db?.batch) throw new Error('Missing CORE DB binding');
  const marketSql =
    "WITH ranked AS (SELECT observed_at,payload,ROW_NUMBER() OVER(PARTITION BY json_extract(payload,'$.market_id') ORDER BY observed_at DESC) n FROM observations WHERE source='polymarket' AND observed_at>?) SELECT observed_at,payload FROM ranked WHERE n<=2";
  const officialSql =
    "WITH latest AS (SELECT source,observed_at,payload,ROW_NUMBER() OVER(PARTITION BY source,json_extract(payload,'$.url') ORDER BY observed_at DESC) ver FROM observations WHERE source IN ('idf_official','marad_official','centcom_dvids')), unique_rows AS (SELECT source,observed_at,payload,ROW_NUMBER() OVER(PARTITION BY source ORDER BY observed_at DESC) n FROM latest WHERE ver=1) SELECT source,observed_at,payload FROM unique_rows WHERE n<=3 ORDER BY source,observed_at DESC";
  const scenesSql =
    "WITH ranked AS (SELECT observed_at,payload,ROW_NUMBER() OVER(PARTITION BY json_extract(payload,'$.scene_id') ORDER BY observed_at DESC) n FROM observations WHERE source='sentinel_catalog') SELECT observed_at,payload FROM ranked WHERE n=1 ORDER BY observed_at DESC,json_extract(payload,'$.acquired_at') DESC LIMIT 10";
  const advisorySql =
    "WITH latest AS (SELECT source,observed_at,payload,ROW_NUMBER() OVER(PARTITION BY source,json_extract(payload,'$.url'),json_extract(payload,'$.evidence') ORDER BY observed_at DESC) ver FROM observations WHERE source IN ('" +
    ADVISORY_SOURCES.join("','") +
    "')), unique_rows AS (SELECT source,observed_at,payload,ROW_NUMBER() OVER(PARTITION BY source ORDER BY observed_at DESC) n FROM latest WHERE ver=1) SELECT source,observed_at,payload FROM unique_rows WHERE n<=40 ORDER BY source,observed_at DESC";
  const [markets, official, scenes, status, advisories] = await db.batch([
    // 22.11: only the last 72 h — the full history (~2k rows, growing) was
    // scanned on every /api/data call; a market with no quote in 72 h is stale.
    db.prepare(marketSql).bind(nowMs - 72 * 3600 * 1000),
    db.prepare(officialSql),
    db.prepare(scenesSql),
    db.prepare('SELECT source,attempted_at,succeeded_at,state,detail FROM source_status ORDER BY source'),
    db.prepare(advisorySql),
  ]);
  return assembleData({
    advisoryRows: advisories?.results || [],
    marketRows: markets.results || [],
    officialRows: official.results || [],
    sceneRows: scenes.results || [],
    statusRows: status.results || [],
    nowMs,
    lang,
  });
}

// Collector JSON kept in the repository (data/), read through the edge cache.
// UCDP and AirLabs run only in GitHub Actions (no Monitor/D1 mirror): this is
// the one place the site reads them. A failure is null, never an error page.
export const GITHUB_DATA = 'https://raw.githubusercontent.com/ArrakturIL/regional-osint-feeds/main/data/';
export async function githubJson(name, ttlSeconds = 3600, fetcher = globalThis.fetch) {
  try {
    const r = await fetcher(GITHUB_DATA + name, {
      cf: { cacheTtl: ttlSeconds, cacheEverything: true },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const x = await r.json();
    return x && typeof x === 'object' && !Array.isArray(x) ? x : null;
  } catch {
    return null;
  }
}

// UCDP GED Candidate: per region the last months (events, deaths), plus the
// latest events. Weeks behind real time; the Data page shows it collapsed.
const UCDP_REGIONS = ['israel', 'lebanon_syria', 'iran', 'gulf', 'red_sea', 'iraq'];
export function ucdpView(raw) {
  if (!raw || raw.source !== 'ucdp_ged_candidate' || !raw.regions || typeof raw.regions !== 'object')
    return null;
  const n = x => (Number.isSafeInteger(Number(x)) && Number(x) >= 0 ? Number(x) : 0);
  const regions = UCDP_REGIONS.map(id => {
    const months = Object.entries(raw.regions[id] || {})
      .filter(([m]) => /^\d{4}-\d{2}$/.test(m))
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .slice(0, 4)
      .map(([month, v]) => ({
        month,
        events: n(v?.events),
        deaths: n(v?.deaths_best),
        civilians: n(v?.deaths_civilians),
      }));
    return { id, months };
  });
  const latest = (Array.isArray(raw.latest) ? raw.latest : []).slice(0, 6).map(e => ({
    date: str(e?.date).slice(0, 10),
    region: UCDP_REGIONS.includes(e?.region) ? e.region : null,
    where: str(e?.where).slice(0, 120),
    sides: [str(e?.side_a), str(e?.side_b)].filter(Boolean).join(' — ').slice(0, 160),
    deaths: n(e?.deaths_best),
  }));
  return { version: str(raw.version), generatedAt: str(raw.generated_at), regions, latest };
}
