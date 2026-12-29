// Tension index, part 1: hourly indicators from what Monitor already stores
// (owner 21.11). Pure functions, no D1: rows in, numbers out.
//
// Every indicator belongs to one family (air, sea, ground, cyber, news,
// official). The index counts families, not indicators, so two views of the
// same thing (two ADS-B feeds) never add up to "independent confirmation".
//
// Deliberately absent, from live data 21.11:
//   - civil-traffic drop over Iran: ADS-B receivers see ~0 aircraft there;
//   - AIS: the 7-second aisstream sample averages 0.09 vessels;
//   - Sentinel / aerial catalogues: retired, availability is not an event.
// Regions are coarse boxes on purpose; FIRMS cells are 1° and map approximately.

export const HOUR = 3600e3;
export const DAY = 24 * HOUR;
// Owner 22.11: Israel is its own region; Lebanon, Syria and Jordan another.
export const REGIONS = Object.freeze(['israel', 'lebanon_syria', 'iran', 'gulf', 'red_sea', 'iraq']);
export const FAMILIES = Object.freeze(['air', 'sea', 'ground', 'cyber', 'news', 'official']);

// mil_lol area names → regions. The boxes overlap (an aircraft over Israel is
// also inside eastern_mediterranean and syria_iraq), so each aircraft id is
// counted once, by the first region in MIL_CLAIM_ORDER that sees it (16.12:
// Israel and Lebanon/Syria showed the same aircraft hour after hour).
const MIL_AREAS = {
  iran: ['western_iran', 'central_eastern_iran'],
  israel: ['israel_jordan'],
  lebanon_syria: ['eastern_mediterranean', 'syria_iraq'],
  gulf: ['persian_gulf', 'gulf_of_oman'],
  red_sea: ['red_sea'],
  iraq: ['syria_iraq'],
};
// Israel first (owner 22.11); Syria-only boxes are shared with Iraq, so
// Lebanon/Syria keeps what is left after Israel and Iraq.
const MIL_CLAIM_ORDER = ['israel', 'iraq', 'gulf', 'lebanon_syria', 'red_sea', 'iran'];
// Official notices light the region for one day (16.12, owner: with 72 h a
// routine FCDO update kept Lebanon/Syria «one deviation» half of the time).
const OFFICIAL_WINDOW = DAY;
// adsb / adsb_alt point samples → regions.
const ADSB_AREAS = {
  iran: ['tehran', 'western_iran', 'northern_iran', 'eastern_iran'],
  gulf: ['persian_gulf', 'gulf_of_oman', 'hormuz'],
};
// ICAO type designators of tankers and strategic/tactical airlift.
const TANKER_AIRLIFT = new Set([
  'K35R',
  'K35E',
  'KC46',
  'KC10',
  'KC2',
  'A332',
  'A400',
  'C17',
  'C5M',
  'C130',
  'C30J',
  'IL76',
]);
// GDELT / FIPS country codes → regions.
const GDELT_COUNTRIES = {
  iran: ['IR'],
  israel: ['IS', 'GZ', 'WE'],
  lebanon_syria: ['LE', 'SY', 'JO'],
  gulf: ['SA', 'AE', 'QA', 'BA', 'KU', 'MU'],
  red_sea: ['YM'],
  iraq: ['IZ'],
};
// Free text (official titles, news headlines; EN/RU/HE) → regions.
const TEXT_REGIONS = {
  iran: /iran|tehran|irgc|иран|тегеран|ксир|איראן|טהרן/iu,
  israel:
    /israel|gaza|hamas|west bank|jerusalem|tel aviv|израил|газ[аеуы]|хамас|иерусалим|тель-авив|ישראל|עזה|חמאס|ירושלים|תל אביב/iu,
  lebanon_syria:
    /lebanon|syria|jordan|hezbollah|beirut|damascus|ливан|сири|иордан|хезболл|бейрут|дамаск|לבנון|סוריה|ירדן|חיזבאללה|ביירות|דמשק/iu,
  gulf: /persian gulf|arabian gulf|hormuz|gulf of oman|bahrain|qatar|emirates|\buae\b|kuwait|\boman\b|saudi|персидск|ормуз|оманск|бахрейн|катар|эмират|оаэ|кувейт|саудов|המפרץ|הורמוז|בחריין|קטאר|האמירויות|כווית|סעודי/iu,
  red_sea:
    /red sea|bab el|bab-el|gulf of aden|yemen|houthi|красн\p{L}*\s+мор|йемен|хусит|ים סוף|תימן|חות['׳]?י/iu,
  iraq: /iraq|baghdad|ирак|багдад|עיראק|בגדד/iu,
};
export const textRegions = text => REGIONS.filter(r => TEXT_REGIONS[r].test(String(text || '')));

// FIRMS 1° cell (integer lat/lon of the lower-left corner) → region, inside
// the collector box 44–64°E, 24–40°N. Approximate borders.
export function firmsRegion(lat, lon) {
  if (lon <= 46 && lat >= 29 && lat <= 36) return 'iraq';
  if (lon === 47 && lat >= 29 && lat <= 30) return 'iraq';
  if (lat <= 28 && lon >= 47 && lon <= 50) return 'gulf';
  if (lat <= 25 && lon >= 51 && lon <= 56) return 'gulf';
  if (lat >= 25 && lon >= 44 && lon <= 63) return 'iran';
  return null;
}

const json = s => {
  try {
    const x = JSON.parse(s || '{}');
    return x && typeof x === 'object' ? x : {};
  } catch {
    return {};
  }
};
const within = (rows, from, to) => rows.filter(r => r.observed_at >= from && r.observed_at < to);

// Indicator definitions. `rule` indicators are events (flag when value ≥ rule);
// the rest are compared with their own 14-day norm (p95), with an absolute floor.
export const INDICATORS = Object.freeze([
  // 16.12 (owner): floors raised — 3 aircraft against a norm of 2 was lifting
  // the Gulf to the top level.
  { id: 'mil_aircraft', family: 'air', regions: Object.keys(MIL_AREAS), floor: 5 },
  { id: 'mil_tanker_airlift', family: 'air', regions: Object.keys(MIL_AREAS), floor: 4 },
  { id: 'adsb_military', family: 'air', regions: Object.keys(ADSB_AREAS), floor: 4 },
  { id: 'sar_dark_vessels', family: 'sea', regions: ['gulf'], rule: 1.3 },
  { id: 'firms_hotspots', family: 'ground', regions: ['iran', 'gulf', 'iraq'], floor: 15 },
  { id: 'copernicus_activation', family: 'ground', regions: REGIONS, rule: 1 },
  { id: 'internet_outage', family: 'cyber', regions: REGIONS, rule: 1 },
  { id: 'urgent_news', family: 'news', regions: REGIONS, floor: 3 },
  // 11.12 (owner): +3 % over the usual maximum lit «news» — 30 days showed 50
  // of 278 GDELT flags were under +15 %, each one lifting a region a level.
  { id: 'gdelt_conflict', family: 'news', regions: REGIONS, floor: 10, margin: 0.15 },
  { id: 'official_notice', family: 'official', regions: REGIONS, rule: 1 },
]);

const IODA_COUNTRY = {
  IR: 'iran',
  IL: 'israel',
  PS: 'israel',
  LB: 'lebanon_syria',
  SY: 'lebanon_syria',
  JO: 'lebanon_syria',
  IQ: 'iraq',
  YE: 'red_sea',
  SA: 'gulf',
  AE: 'gulf',
  QA: 'gulf',
  BH: 'gulf',
  KW: 'gulf',
  OM: 'gulf',
};
const OFFICIAL = new Set(['easa', 'marad_official', 'fcdo', 'state_dept']);

/**
 * Values for the hour ending at `h` (exclusive), per region and indicator.
 * `data`: { obs: {source: rows[]}, news: rows[], firstSeen: {source: ms} }.
 * → Map key `${region}:${indicator}` → { value, has_data }.
 */
export function hourValues(h, data, tierOf) {
  const out = new Map();
  const put = (region, id, value, hasData, refs) =>
    out.set(region + ':' + id, { value, has_data: hasData ? 1 : 0, ...(refs?.length ? { refs } : {}) });
  const obs = s => data.obs[s] || [];

  // Air: military-tagged aircraft (mil_lol), last 6 h.
  const mil = within(obs('mil_lol'), h - 6 * HOUR, h).map(r => json(r.payload));
  const claimed = new Set();
  for (const region of MIL_CLAIM_ORDER) {
    const areas = MIL_AREAS[region];
    const ids = new Set();
    let heavy = 0;
    for (const p of mil)
      for (const a of areas) {
        const area = p.areas?.[a];
        if (!area) continue;
        for (const id of area.aircraft_ids || []) if (!claimed.has(id)) ids.add(id);
        heavy = Math.max(
          heavy,
          Object.entries(area.types || {}).reduce((n, [t, c]) => n + (TANKER_AIRLIFT.has(t) ? c : 0), 0),
        );
      }
    for (const id of ids) claimed.add(id);
    put(region, 'mil_aircraft', ids.size, mil.length > 0);
    put(region, 'mil_tanker_airlift', heavy, mil.length > 0);
  }
  // Air: database-flagged military in point samples (adsb, adsb_alt), last 6 h.
  const pts = [...obs('adsb'), ...obs('adsb_alt')].filter(
    r => r.observed_at >= h - 6 * HOUR && r.observed_at < h,
  );
  for (const [region, areas] of Object.entries(ADSB_AREAS)) {
    const mine = pts.map(r => json(r.payload)).filter(p => areas.includes(p.area));
    put(
      region,
      'adsb_military',
      Math.max(0, ...mine.map(p => Number(p.military_db_flagged) || 0)),
      mine.length > 0,
    );
  }
  // Sea: SAR detections without AIS vs the previous week (GFW computes both).
  // 29.12: Sentinel-1 passes every 3 days and the two windows are 8 days apart,
  // so a single day's ratio swung 0.7 → 1.5 with the pass, not with the ships.
  // Three consecutive days on each side cover one full cycle.
  const cycle = s =>
    obs(s)
      .filter(r => r.observed_at < h && r.observed_at >= h - 4 * DAY)
      .sort((a, b) => b.observed_at - a.observed_at)
      .slice(0, 3)
      .map(r => Number(json(r.payload).unmatched_ais_detections))
      .filter(Number.isFinite);
  const total = list => list.reduce((a, b) => a + b, 0);
  const sar = cycle('gfw_sar'),
    base = cycle('gfw_sar_baseline');
  const fullCycle = sar.length === 3 && base.length === 3 && total(base) > 0;
  put('gulf', 'sar_dark_vessels', fullCycle ? +(total(sar) / total(base)).toFixed(3) : 0, fullCycle);
  // Ground: FIRMS hotspots, the stronger of the hour's UTC day and the day before.
  // 29.12: a FIRMS reply holds only the current UTC day and is empty until the
  // daytime pass, so the value fell to zero every night and half of the norm
  // was zeros. Yesterday comes from yesterday's last stored row.
  const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
  const today = dayOf(h - 1),
    yesterday = dayOf(h - 1 - DAY);
  const firmsRows = obs('firms')
    .filter(r => r.observed_at < h)
    .sort((a, b) => a.observed_at - b.observed_at);
  const cells = new Map(); // «day/lat/lon» → count; a later row of the same day wins
  for (const r of firmsRows)
    for (const [key, n] of Object.entries(json(r.payload).counts_by_day_and_degree || {}))
      cells.set(key, Number(n) || 0);
  const fire = { [today]: {}, [yesterday]: {} };
  for (const [key, n] of cells) {
    const [day, lat, lon] = key.split('/');
    const region = fire[day] ? firmsRegion(Number(lat), Number(lon)) : null;
    if (region) fire[day][region] = (fire[day][region] || 0) + n;
  }
  const latestFirms = firmsRows[firmsRows.length - 1];
  const firmsFresh =
    latestFirms &&
    h - latestFirms.observed_at < 6 * HOUR &&
    ([...cells.keys()].some(k => k.startsWith(today)) ||
      firmsRows.some(r => dayOf(r.observed_at) === yesterday));
  for (const region of ['iran', 'gulf', 'iraq'])
    put(
      region,
      'firms_hotspots',
      Math.max(fire[today][region] || 0, fire[yesterday][region] || 0),
      Boolean(firmsFresh),
    );
  // Ground: a Copernicus EMS activation that started in the last 72 h.
  const cems = obs('copernicus_ems').map(r => json(r.payload));
  for (const region of REGIONS) {
    const n = new Set(
      cems
        .filter(p => {
          const at = Date.parse(
            (p.activation_at || '') + (/(Z|[+-]\d\d:?\d\d)$/.test(p.activation_at || '') ? '' : 'Z'),
          );
          return (
            at >= h - 3 * DAY &&
            at < h &&
            textRegions((p.countries || []).join(' ') + ' ' + (p.title || '')).includes(region)
          );
        })
        .map(p => p.activation_id),
    ).size;
    put(region, 'copernicus_activation', n, cems.length > 0);
  }
  // Cyber: an IODA outage that started in the last 24 h (IODA rows exist only for outages).
  const outages = obs('ioda').map(r => json(r.payload));
  for (const region of REGIONS) {
    const sev = outages
      .filter(p => IODA_COUNTRY[p.area] === region && p.start * 1000 >= h - DAY && p.start * 1000 < h)
      .reduce((m, p) => Math.max(m, Number(p.severity) || 0), 0);
    put(region, 'internet_outage', sev > 0 ? 1 : 0, true);
  }
  // News: urgent and important items of the last 24 h, by region keywords.
  const news = (data.news || []).filter(n => n.published_ms >= h - DAY && n.published_ms < h);
  for (const region of REGIONS) {
    const n = news.filter(x => {
      const t = tierOf(x);
      return (t === 'urgent' || t === 'important') && textRegions(x.headline).includes(region);
    }).length;
    put(region, 'urgent_news', n, true);
  }
  // News: GDELT machine-coded conflict events of the last 24 h.
  const gdelt = within(obs('gdelt_context'), h - DAY, h).map(r => json(r.payload));
  for (const [region, codes] of Object.entries(GDELT_COUNTRIES)) {
    const n = gdelt.reduce(
      (s, p) => s + codes.reduce((a, c) => a + (Number(p.by_action_country?.[c]) || 0), 0),
      0,
    );
    put(region, 'gdelt_conflict', n, gdelt.length > 0);
  }
  // Official: a new advisory or a new revision in the last OFFICIAL_WINDOW. The first
  // import of each source (its first hour) is history, not news.
  // EASA: a bulletin seen for the first time is news only if EASA revised it
  // recently. After a collection gap (16–28.11) the RSS returned revisions
  // from weeks ago as new rows; the validity index gives the real revision.
  const easaRevised = new Map();
  for (const r of data.obs.easa || []) {
    const p = json(r.payload);
    const at = Date.parse(p.revision_at || '');
    if (p.evidence === 'easa_official_index' && p.url && Number.isFinite(at))
      easaRevised.set(p.url, Math.max(at, easaRevised.get(p.url) || 0));
  }
  const notices = Object.entries(data.obs)
    .filter(([s]) => OFFICIAL.has(s))
    .flatMap(([s, rows]) =>
      within(rows, h - OFFICIAL_WINDOW, h)
        .filter(r => r.observed_at > (data.firstSeen?.[s] || 0) + HOUR)
        // EASA validity-index rows (step 6) restate standing CZIBs every week;
        // only RSS items are new bulletins.
        .filter(r => !(s === 'easa' && json(r.payload).evidence === 'easa_official_index'))
        .filter(r => {
          if (s !== 'easa') return true;
          const p = json(r.payload);
          const revised = easaRevised.get(p.url);
          if (revised !== undefined) return revised >= h - OFFICIAL_WINDOW;
          // 01.12 (owner): Information Notes are not in the validity index;
          // the Israel note of 16.11 came back on 29.11 after a gap and lit
          // «официальные» for three days. Their own date decides.
          const own = Date.parse(p.updated_at || p.published || '');
          return !Number.isFinite(own) || own >= h - OFFICIAL_WINDOW;
        })
        .map(r => {
          const p = json(r.payload);
          const text = [p.title, p.area, p.country].join(' ');
          // Country of a travel advisory (FCDO slug, State «Iran - Level 4»).
          const raw =
            s === 'fcdo' ? p.country : s === 'state_dept' ? String(p.title || '').split(' - ')[0] : '';
          const place = String(raw || '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, '-');
          return { text, source: s, at: r.observed_at, place };
        }),
    );
  // Owner 22.11: say whose notice it is. refs: the latest notice per source
  // (code and time only; the UI names the body in RU/HE).
  for (const region of REGIONS) {
    const hit = notices.filter(n => textRegions(n.text).includes(region));
    const latest = new Map();
    const count = new Map();
    const places = new Map();
    for (const n of hit) {
      count.set(n.source, (count.get(n.source) || 0) + 1);
      if (n.place) places.set(n.source, new Set([...(places.get(n.source) || []), n.place]));
      if (!(latest.get(n.source)?.at >= n.at)) latest.set(n.source, n);
    }
    const refs = [...latest.values()]
      .sort((a, b) => b.at - a.at)
      .map(n => ({
        source: n.source,
        at: n.at,
        n: count.get(n.source),
        ...(places.has(n.source) ? { places: [...places.get(n.source)].slice(0, 6) } : {}),
      }));
    put(region, 'official_notice', hit.length, true, refs);
  }
  return out;
}

// p-th percentile of a numeric list (nearest rank).
export const percentile = (values, p) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null;
};

// Minimum history before a norm-based indicator may flag (3 days of hours).
export const MIN_BASELINE_HOURS = 72;

/**
 * Flags and the 1–5 level for one hour.
 * `values`: Map from hourValues; `history`: Map key → number[] (earlier hours).
 */
export function hourIndex(h, values, history, baselineDays) {
  const regions = [];
  for (const region of REGIONS) {
    const defs = INDICATORS.filter(d => d.regions.includes(region));
    const flagged = [];
    let seen = 0;
    for (const d of defs) {
      const v = values.get(region + ':' + d.id);
      if (!v?.has_data) continue;
      seen++;
      if (d.rule !== undefined) {
        if (v.value >= d.rule)
          flagged.push({
            indicator: d.id,
            family: d.family,
            value: v.value,
            rule: d.rule,
            ...(v.refs ? { refs: v.refs } : {}),
          });
        continue;
      }
      const past = history.get(region + ':' + d.id) || [];
      if (past.length < MIN_BASELINE_HOURS) continue;
      const p95 = percentile(past, 0.95),
        median = percentile(past, 0.5);
      if (v.value > p95 * (1 + (d.margin || 0)) && v.value >= d.floor && v.value >= median * 1.5)
        flagged.push({ indicator: d.id, family: d.family, value: v.value, p95, median });
    }
    const families = [...new Set(flagged.map(f => f.family))];
    // 29.12: news measure press attention, not activity. Alone they lit a region
    // for days; they stay in `flagged` and raise the level only next to another family.
    const n = families.every(f => f === 'news') ? 0 : families.length;
    // 16.12 (owner): one step per family; an official notice no longer jumps
    // three families straight to 5 (level 4 never appeared in 14 days).
    const level = Math.min(5, n + 1);
    regions.push({ id: region, level, families, flagged, coverage: { seen, total: defs.length } });
  }
  return {
    hour_ms: h,
    baseline_days: baselineDays,
    calibrating: baselineDays < 30,
    level: Math.max(...regions.map(r => r.level)),
    regions,
  };
}
