// 28.11 (GPT audit): the rubric a story belongs to on «События». The page used
// to classify in the browser after a global LIMIT 40, so an older aviation
// story fell out of «Авиация» entirely. The reader now classifies server-side
// before choosing rows; frontend/src/api/normalizeCase.js keeps the same words
// (a test pins both to the same answers) and prefers the server's `group`.
const CASE_MARITIME = new Set([
  'maritime',
  'sea',
  'ship',
  'shipping',
  'naval',
  'navy',
  'vessel',
  'tanker',
  'port',
  'hormuz',
  'carrier',
]);
const CASE_AVIATION = new Set([
  'aviation',
  'airspace',
  'flight',
  'flights',
  'airline',
  'airlines',
  'airport',
  'adsb',
  'notam',
]);
const CASE_AIR_SECURITY = new Set(['defence', 'defense', 'campaign', 'strike', 'strikes', 'attack']);
const CASE_SECURITY = new Set([
  'military',
  'security',
  'defense',
  'defence',
  'strike',
  'airstrike',
  'attack',
  'missile',
  'interception',
  'drone',
  'campaign',
  'plot',
  'assassination',
  'intelligence',
  'threat',
  'sanctions',
  'coordination',
  'preparation',
  'readiness',
  'protective',
  'warning',
  'israel',
  'iran',
  'proxy',
  'gaza',
  'war',
  'nuclear',
  'terror',
]);
export const CASE_GROUPS = Object.freeze(['security', 'aviation', 'maritime', 'other']);
export function caseGroup(category) {
  const words = String(category || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  if (words.some(w => CASE_MARITIME.has(w))) return 'maritime';
  if (words.some((w, i) => CASE_AVIATION.has(w) || (w === 'air' && !CASE_AIR_SECURITY.has(words[i + 1]))))
    return 'aviation';
  if (words.some(w => CASE_SECURITY.has(w))) return 'security';
  return 'other';
}
