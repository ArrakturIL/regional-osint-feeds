// Safety boundary: Monitor's samples are not independently verified events.
// Only its explicitly publishable signals may reach the public site.
const safePublic = signal => signal && typeof signal === 'object' && !Array.isArray(signal);

// Never forward arbitrary Monitor rows. Aviation numbers are explicitly
// whitelisted, time-limited receiver snapshots, not independent events.
const safeIso = value => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null);
const safeCount = value => (Number.isSafeInteger(value) && value >= 0 && value <= 100000 ? value : null);
const safeAviation = input => {
  if (!safePublic(input) || !/^[a-z][a-z0-9_]{1,48}$/.test(input.area || '')) return null;
  if (input.source !== 'adsb.lol' || input.sampled_only !== true) return null;
  const at = safeIso(input.observed_at);
  const status = input.status === 'sampled' ? 'sampled' : 'stale_sample';
  const count = status === 'sampled' ? safeCount(input.current_count) : null;
  if (!at || (status === 'sampled' && count === null)) return null;
  const baselineDays = Number.isInteger(input.baseline_days)
    ? Math.min(7, Math.max(0, input.baseline_days))
    : 0;
  const usual =
    baselineDays >= 4 && Number.isFinite(input.usual_count) && input.usual_count >= 0
      ? Math.min(input.usual_count, 100000)
      : null;
  const ratio = usual > 0 && count !== null ? Math.round((count / usual) * 100) / 100 : null;
  const series = Array.isArray(input.series_24h) ? input.series_24h : [];
  return {
    area: input.area,
    source: 'adsb.lol',
    observed_at: at,
    status,
    current_count: count,
    usual_count: usual,
    baseline_days: baselineDays,
    ratio_to_usual: ratio,
    radius_nm: Number.isFinite(input.radius_nm) && input.radius_nm > 0 ? input.radius_nm : null,
    sampled_only: true,
    receiver_coverage_verified: false,
    series_24h: series.slice(0, 12).flatMap(point => {
      const time = safeIso(point?.at);
      const n = safeCount(point?.count);
      return time && n !== null ? [{ at: time, count: n }] : [];
    }),
  };
};
export function publicMonitorPayload(upstream, { lang = 'ru', localized = false } = {}) {
  const allow = upstream?.has_publishable_content === true && upstream?.display_policy !== 'hide';
  const all = allow && Array.isArray(upstream.signals) ? upstream.signals.filter(safePublic) : [];
  const signals =
    lang === 'he' ? all.filter(x => x.content_language === 'he' || x.field_languages?.title === 'he') : all;
  const measurements =
    upstream?.schema_version === 2 && Array.isArray(upstream.measurements)
      ? upstream.measurements.slice(0, 8).map(safeAviation).filter(Boolean)
      : [];
  const visible = allow && (signals.length > 0 || measurements.some(x => x.status === 'sampled'));
  const base = {
    display_policy: visible ? 'show' : 'hide',
    measurements,
  };
  if (localized) return { ...base, items: signals, signals, has_publishable_content: visible };
  return { ...base, has_publishable_content: visible, signals };
}
export async function monitorPublic(request, env, { upstream, lang = 'ru' }) {
  if (!env.MONITOR?.fetch) throw Error('Missing MONITOR service binding');
  const url = new URL(request.url);
  url.pathname = upstream;
  url.searchParams.set('lang', lang);
  const r = await env.MONITOR.fetch(new Request(url, request));
  if (!r.ok) return r;
  const body = await r.json();
  const localized = new URL(request.url).pathname.startsWith('/api/rw-localized/');
  return Response.json(publicMonitorPayload(body, { lang, localized }), {
    headers: { 'Cache-Control': 'public,max-age=60', 'X-Content-Type-Options': 'nosniff' },
  });
}
