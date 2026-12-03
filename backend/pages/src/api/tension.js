// Tension index (owner 21.11): read the latest hour computed by the Editor
// (backend/editor/src/tension). Fails soft: a missing table or a stale row
// gives null, so the overview and /ops never break on it.
const HOUR = 3600e3;

export async function readTension(db, now = Date.now()) {
  try {
    const row = await db
      .prepare('SELECT hour_ms,index_json FROM tension_hours ORDER BY hour_ms DESC LIMIT 1')
      .first();
    if (!row || now - row.hour_ms > 3 * HOUR) return null;
    return JSON.parse(row.index_json);
  } catch {
    return null;
  }
}

function publicRefs(refs) {
  const result = [];
  for (const x of refs) {
    if (x.source === 'mscio') continue;
    const entry = {
      source: String(x.source),
      at: new Date(Number(x.at)).toISOString(),
      n: Math.max(1, Number(x.n) || 1),
    };
    if (Array.isArray(x.places)) {
      entry.places = x.places.filter(v => typeof v === 'string').slice(0, 6);
    }
    result.push(entry);
    if (result.length === 4) break;
  }
  return result;
}

// Public shape: codes and numbers only (labels live in the UI, RU and HE).
export function publicTension(index) {
  if (!index || !Array.isArray(index.regions)) return null;
  return {
    as_of: new Date(index.hour_ms).toISOString(),
    level: index.level,
    calibrating: Boolean(index.calibrating),
    baseline_days: index.baseline_days,
    regions: index.regions.map(r => ({
      id: r.id,
      level: r.level,
      families: r.families || [],
      signals: (r.flagged || []).map(f => f.indicator),
      // «Данные» shows each signal against its norm (numbers only).
      details: (r.flagged || []).map(f => ({
        indicator: f.indicator,
        value: f.value,
        ...(f.rule !== undefined ? { rule: f.rule } : { p95: f.p95, median: f.median }),
        ...(Array.isArray(f.refs) ? { refs: publicRefs(f.refs) } : {}),
      })),
      coverage: r.coverage,
    })),
  };
}

const PEAK_REGIONS = ['israel', 'lebanon_syria', 'iran', 'gulf', 'red_sea', 'iraq'];
const PEAK_FAMILIES = new Set(['air', 'sea', 'ground', 'cyber', 'news', 'official']);
const DAY_MS = 24 * HOUR;
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });

// 03.12 (owner): history includes only stored signals strictly above their published threshold.
export async function readTensionHistory(db, now = Date.now()) {
  try {
    const today = dayFormat.format(now);
    const todayUtc = Date.parse(today + 'T00:00:00Z');
    const days = Array.from({ length: 7 }, (_, i) =>
      new Date(todayUtc - i * DAY_MS).toISOString().slice(0, 10),
    );
    const rows = await db
      .prepare(
        'SELECT hour_ms,index_json FROM tension_hours WHERE hour_ms>=? AND hour_ms<=? ORDER BY hour_ms LIMIT 192',
      )
      .bind(todayUtc - 6 * DAY_MS - 4 * HOUR, now)
      .all();
    const regions = Object.fromEntries(
      PEAK_REGIONS.map(id => [id, days.map(day => ({ day, partial: day === today, hours: 0, peak: null }))]),
    );
    const dayIndex = new Map(days.map((day, i) => [day, i]));
    for (const row of rows.results || []) {
      let value;
      try {
        value = JSON.parse(row.index_json);
      } catch {
        continue;
      }
      const index = dayIndex.get(dayFormat.format(row.hour_ms));
      if (index === undefined || !Array.isArray(value?.regions)) continue;
      for (const region of value.regions) {
        if (
          !PEAK_REGIONS.includes(region?.id) ||
          !Number.isInteger(region.level) ||
          region.level < 1 ||
          region.level > 5 ||
          !Number.isInteger(region.coverage?.seen) ||
          region.coverage.seen <= 0
        )
          continue;
        const bucket = regions[region.id][index];
        bucket.hours++;
        const exceeded = (Array.isArray(region.flagged) ? region.flagged : []).filter(d => {
          const limit = d?.rule ?? d?.p95;
          return (
            typeof d?.indicator === 'string' &&
            /^[a-z0-9_]{1,48}$/.test(d.indicator) &&
            PEAK_FAMILIES.has(d.family) &&
            Number.isFinite(limit) &&
            Number.isFinite(d.value) &&
            d.value > limit
          );
        });
        const families = [...new Set(exceeded.map(d => d.family))];
        if (!families.length || bucket.peak?.families.length >= families.length) continue;
        bucket.peak = {
          as_of: new Date(row.hour_ms).toISOString(),
          level: region.level,
          families,
          coverage: {
            seen: region.coverage.seen,
            total: Number.isInteger(region.coverage.total) ? region.coverage.total : null,
          },
          calibrating: Boolean(value.calibrating),
          details: exceeded.slice(0, 12).map(d => ({
            indicator: d.indicator,
            ...Object.fromEntries(
              ['value', 'rule', 'p95', 'median'].filter(k => Number.isFinite(d[k])).map(k => [k, d[k]]),
            ),
          })),
        };
      }
    }
    return { time_zone: 'Asia/Jerusalem', regions };
  } catch {
    return null;
  }
}
