import { SATELLITE_PUBLIC_HEADERS, satellitePublicResponse } from './satellite.js';

const AVIATION_HOUR = 3600000;
const AVIATION_DAY = 24 * AVIATION_HOUR;
const aviationMedian = values => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const aviationLocalHour = ms =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jerusalem',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(ms)),
  );
const aviationLocalDay = ms =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));

// Historical rows are grouped in D1 by UTC day/area/radius. Expand only the
// matching-hour measurements; never LIMIT individual samples to the latest 200
// across all regions because that truncates the seven-day baseline.
function aviationExpandHistory(rows) {
  return rows.flatMap(row => {
    if (typeof row.samples !== 'string') return [row];
    return row.samples.split(',').flatMap(sample => {
      const m = /^(\d{10,13}):(\d+)$/.exec(sample);
      if (!m) return [];
      return [
        {
          area: row.area,
          radius_nm: row.radius_nm,
          observed_at: Number(m[1]),
          n: Number(m[2]),
        },
      ];
    });
  });
}

export function aviationMeasurements(recent, historical, now = Date.now()) {
  const samples = aviationExpandHistory(historical);
  const latest = new Map();
  for (const row of recent) {
    if (
      typeof row.area !== 'string' ||
      !Number.isInteger(Number(row.n)) ||
      Number(row.n) < 0 ||
      !Number.isFinite(Number(row.observed_at))
    )
      continue;
    if (!latest.has(row.area)) latest.set(row.area, row);
  }
  return [...latest.entries()].map(([area, last]) => {
    const observed = Number(last.observed_at);
    const count = Number(last.n);
    const current = observed <= now + AVIATION_HOUR && now - observed <= 4 * AVIATION_HOUR;
    const hour = aviationLocalHour(observed);
    const byDay = new Map();
    // The seven preceding Israel-local calendar dates, excluding the current
    // date. A rolling 7-day UTC SQL window can otherwise span eight dates.
    const observedDay = aviationLocalDay(observed);
    const observedDayNumber = Date.parse(observedDay + 'T00:00:00Z') / AVIATION_DAY;
    for (const row of samples) {
      if (
        row.area !== area ||
        Number(row.radius_nm) !== Number(last.radius_nm) ||
        !Number.isInteger(Number(row.n)) ||
        Number(row.n) < 0
      )
        continue;
      const delta = Math.abs(aviationLocalHour(Number(row.observed_at)) - hour);
      if (Math.min(delta, 24 - delta) > 1) continue;
      const day = aviationLocalDay(Number(row.observed_at));
      const dayNumber = Date.parse(day + 'T00:00:00Z') / AVIATION_DAY;
      if (
        !Number.isInteger(dayNumber) ||
        observedDayNumber - dayNumber < 1 ||
        observedDayNumber - dayNumber > 7
      )
        continue;
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(Number(row.n));
    }
    const daily = [...byDay.values()].map(aviationMedian).filter(Number.isFinite);
    const usual = daily.length >= 4 ? aviationMedian(daily) : null;
    const ratio = current && usual !== null && usual > 0 ? Math.round((count / usual) * 100) / 100 : null;
    const buckets = new Map();
    for (const row of recent) {
      const at = Number(row.observed_at);
      if (row.area !== area || !Number.isFinite(at) || now - at >= AVIATION_DAY || at > now + AVIATION_HOUR)
        continue;
      const bucket = Math.floor((now - at) / (2 * AVIATION_HOUR));
      if (!buckets.has(bucket) && Number.isInteger(Number(row.n)) && Number(row.n) >= 0)
        buckets.set(bucket, { at: new Date(at).toISOString(), count: Number(row.n) });
    }
    return {
      area,
      source: 'adsb.lol',
      observed_at: new Date(observed).toISOString(),
      status: current ? 'sampled' : 'stale_sample',
      current_count: current ? count : null,
      usual_count: usual,
      baseline_days: daily.length,
      baseline_kind: 'median_of_daily_samples_at_same_local_hour_plus_minus_one',
      ratio_to_usual: ratio,
      radius_nm: Number(last.radius_nm),
      receiver_coverage_verified: false,
      sampled_only: true,
      series_24h: [...buckets.entries()].sort((a, b) => b[0] - a[0]).map(([, v]) => v),
    };
  });
}

export function activeEasaSignals(rows, now = Date.now(), verified = true) {
  if (!verified) return [];
  const seen = new Set();
  const signals = [];
  for (const row of rows) {
    let b;
    try {
      b = JSON.parse(row.payload);
    } catch {
      continue;
    }
    if (b?.evidence !== 'easa_official_index' || !/^\d{1,9}$/.test(String(b.nid || ''))) continue;
    if (seen.has(b.nid)) continue;
    seen.add(b.nid);
    const until = Date.parse(b.valid_until || '');
    if (
      b.status !== 'active' ||
      !Number.isFinite(until) ||
      until < now ||
      !String(b.title || '').trim() ||
      !String(b.url || '').startsWith('https://www.easa.europa.eu/')
    )
      continue;
    signals.push({
      id: 'easa:' + b.nid,
      category: 'official_aviation_advisory',
      title: 'EASA: ' + b.title,
      description:
        'Действующий бюллетень EASA по рискам для гражданской авиации. Он сам по себе не означает закрытия воздушного пространства.',
      region: b.area || null,
      published_at: b.published || null,
      revision_at: b.revision_at || null,
      valid_until: new Date(until).toISOString(),
      source: { name: 'EASA', url: b.url },
      confidence: 'official_active_bulletin',
      severity: 'informational',
      caveat:
        'Статус и срок действительности проверены по официальному индексу EASA. Пересмотр возможен раньше указанной даты.',
    });
  }
  return signals.sort((a, b) => b.valid_until.localeCompare(a.valid_until)).slice(0, 8);
}

export async function publicAviationApi(env, request) {
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: SATELLITE_PUBLIC_HEADERS });
  if (!['GET', 'HEAD'].includes(request.method))
    return satellitePublicResponse({ error: 'method_not_allowed' }, 405);
  const now = Date.now();
  const utcHour = new Date(now).getUTCHours();
  // Include a two-hour UTC margin for Jerusalem's winter/summer offset,
  // then verify the exact local hour in JavaScript (including DST changes).
  const hours = [-2, -1, 0, 1, 2].map(d => (utcHour + d + 24) % 24);
  const [recent, historical, official, military, states] = await env.DB.batch([
    env.DB.prepare(
      "SELECT observed_at,json_extract(payload,'$.area') area,json_extract(payload,'$.observed_aircraft') n,json_extract(payload,'$.radius_nm') radius_nm FROM observations WHERE source='adsb' AND observed_at>=? AND observed_at<=? ORDER BY observed_at DESC LIMIT 150",
    ).bind(now - AVIATION_DAY, now),
    env.DB.prepare(
      "SELECT json_extract(payload,'$.area') area,json_extract(payload,'$.radius_nm') radius_nm,date(observed_at/1000,'unixepoch') day_utc,group_concat(observed_at || ':' || CAST(json_extract(payload,'$.observed_aircraft') AS TEXT)) samples FROM observations WHERE source='adsb' AND observed_at>=? AND observed_at<? AND CAST(strftime('%H',observed_at/1000,'unixepoch') AS INTEGER) IN (?,?,?,?,?) GROUP BY area,radius_nm,day_utc ORDER BY day_utc DESC LIMIT 200",
    ).bind(now - 8 * AVIATION_DAY, now - AVIATION_DAY, ...hours),
    env.DB.prepare(
      "SELECT observed_at,payload FROM observations WHERE source='easa' AND observed_at>=? ORDER BY observed_at DESC LIMIT 100",
    ).bind(now - 15 * AVIATION_DAY),
    env.DB.prepare(
      "SELECT observed_at,payload FROM observations WHERE source='mil_lol' AND observed_at>=? ORDER BY observed_at DESC LIMIT 1",
    ).bind(now - 6 * AVIATION_HOUR),
    env.DB.prepare(
      "SELECT source,state,attempted_at,succeeded_at FROM source_status WHERE source IN ('easa','adsb','adsb_alt','mil_lol','airbridge_context') LIMIT 5",
    ),
  ]);
  const statusMap = new Map((states.results || []).map(s => [s.source, s]));
  const measurements = aviationMeasurements(recent.results || [], historical.results || [], now);
  // An EASA RSS success alone does not validate status/expiry; the collector
  // marks the source partial if its official JSON validity index is unavailable.
  const signals = activeEasaSignals(official.results || [], now, statusMap.get('easa')?.state === 'ok');
  let militaryContext = null;
  const lastMilitary = military.results?.[0];
  if (lastMilitary) {
    try {
      const p = JSON.parse(lastMilitary.payload);
      if (Number.isInteger(p.unique_regional_aircraft))
        militaryContext = {
          provider: p.provider,
          observed_at: new Date(lastMilitary.observed_at).toISOString(),
          tagged_unique_regional: p.unique_regional_aircraft,
          note: 'Только борта, помеченные провайдером как военные в перекрывающихся географических зонах. Не полная перепись военной авиации.',
        };
    } catch {
      // No military figures if the cached payload is invalid.
    }
  }
  const sources = ['easa', 'adsb', 'adsb_alt', 'mil_lol', 'airbridge_context'].map(id => {
    const status = statusMap.get(id);
    return {
      id,
      role: id === 'easa' ? 'official_advisories' : 'sampled_observations',
      state: status?.state || 'unknown',
      last_checked_at: status?.attempted_at ? new Date(status.attempted_at).toISOString() : null,
      display_raw_samples: false,
    };
  });
  const currentSamples = measurements.filter(x => x.status === 'sampled');
  const hasContent = currentSamples.length > 0 || signals.length > 0;
  return satellitePublicResponse(
    {
      schema_version: 2,
      generated_at: new Date(now).toISOString(),
      measurements,
      military_context: militaryContext,
      signals,
      sources,
      has_publishable_content: hasContent,
      display_policy: hasContent ? 'show' : 'hide',
      data_status: !measurements.length
        ? 'no_adsb_samples'
        : currentSamples.length
          ? 'sampled_observations'
          : 'stale_adsb_samples',
      interpretation:
        'Счётчики отражают обнаружения в отдельных точечных ADS-B выборках, не все полёты. Нули не означают пустого неба. Сравнение — медиана снимков за 7 предыдущих суток в сопоставимый час.',
      attribution:
        'ADS-B: adsb.lol. Military snapshot: adsb.lol / adsb.fi (when used). EASA: official Conflict Zone Information Bulletins.',
    },
    200,
    request.method === 'HEAD',
  );
}
