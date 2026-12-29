// STATUS #10: Polymarket on /data. Markets that differ only by deadline or by person
// are one question; they are shown as one card with a row per deadline/person.

const RW_MARKET_MONTHS =
  'January|February|March|April|May|June|July|August|September|October|November|December';
const RW_MARKET_DEADLINE = new RegExp(
  '^(.*?)\\s+(?:by|before|through)\\s+(?:(?:' + RW_MARKET_MONTHS + ')[^?]*|\\d{4})\\?$',
  'i',
);
// One question asked about many people, countries or terms: `label` is the
// variant, `field` the part the variants share.
const RW_MARKET_FIELDS = [
  { kind: 'head', re: /^Will (?<label>.+) be head of state in Iran end of (?<field>\d{4})\?$/i },
  { kind: 'head', re: /^Will there be (?<label>no Head of State) in Iran end of (?<field>\d{4})\?$/i },
  { kind: 'attend', re: /^Will (?<label>.+) attend a US x Iran diplomatic meeting by (?<field>.+)\?$/i },
  { kind: 'recognize', re: /^Will (?<label>.+) recognize Israel by (?<field>.+)\?$/i },
  { kind: 'budget', re: /^Will Israel pass an? (?<label>.+) national budget by (?<field>.+)\?$/i },
  { kind: 'terms', re: /^Will (?:an? |any )?(?<label>.+) be in a US-Iran deal in (?<field>\d{4})\?$/i },
  { kind: 'terms', re: /^Will a US-Iran deal in (?<field>\d{4}) include (?<label>.+)\?$/i },
];

// Variant names, RU and HE; an unknown one stays as Polymarket writes it.
const RW_MARKET_LABELS = {
  'no head of state': ['никто, поста не будет', 'אף אחד, התפקיד לא יאויש'],
  'mojtaba khamenei': ['Моджтаба Хаменеи', 'מוג׳תבא ח׳אמנאי'],
  'reza pahlavi': ['Реза Пехлеви', 'רזא פהלווי'],
  'hassan khomeini': ['Хасан Хомейни', 'חסן ח׳ומייני'],
  'sadegh larijani': ['Садек Лариджани', 'סאדק לאריג׳אני'],
  'maryam rajavi': ['Мариам Раджави', 'מרים רג׳אווי'],
  'massoud rajavi': ['Масуд Раджави', 'מסעוד רג׳אווי'],
  'muhammad mirbaqiri': ['Мохаммад Мирбакери', 'מוחמד מירבאקרי'],
  'hassan shariatmadari': ['Хасан Шариатмадари', 'חסן שריעתמדארי'],
  'seyed hossein mousavian': ['Хосейн Мусавиан', 'חוסיין מוסוויאן'],
  'reza pirzadeh': ['Реза Пирзаде', 'רזא פירזאדה'],
  'navid shomali': ['Навид Шомали', 'נוויד שומאלי'],
  'mustafa hijri': ['Мустафа Хиджри', 'מוסטפא היג׳רי'],
  'ali motahari': ['Али Мотахари', 'עלי מוטהרי'],
  'gholam-ali haddad-adel': ['Голям-Али Хаддад-Адель', 'ע׳ולאם־עלי חדאד־עאדל'],
  'donald trump': ['Дональд Трамп', 'דונלד טראמפ'],
  'j.d. vance': ['Джей Ди Вэнс', 'ג׳יי די ואנס'],
  'marco rubio': ['Марко Рубио', 'מרקו רוביו'],
  'pete hegseth': ['Пит Хегсет', 'פיט הגסת׳'],
  'steve witkoff': ['Стив Уиткофф', 'סטיב ויטקוף'],
  'jared kushner': ['Джаред Кушнер', 'ג׳ארד קושנר'],
  'abbas araghchi': ['Аббас Аракчи', 'עבאס עראקצ׳י'],
  'masoud pezeshkian': ['Масуд Пезешкиан', 'מסעוד פזשכיאן'],
  'mohammad bagher ghalibaf': ['Мохаммад Багер Галибаф', 'מוחמד באקר קאליבאף'],
  'majid takht-ravanchi': ['Маджид Тахт-Раванчи', 'מג׳יד תח׳ת־רוואנצ׳י'],
  'kazem gharibabadi': ['Казем Гарибабади', 'כאזם ע׳ריבאבאדי'],
  'esmail qaani': ['Эсмаил Каани', 'אסמאעיל קאאני'],
  'ahmad vahidi': ['Ахмад Вахиди', 'אחמד וחידי'],
  'badr bin hamad al busaidi': ['Бадр аль-Бусаиди', 'באדר אל־בוסעידי'],
  'saudi arabia': ['Саудовская Аравия', 'ערב הסעודית'],
  lebanon: ['Ливан', 'לבנון'],
  syria: ['Сирия', 'סוריה'],
  iraq: ['Ирак', 'עיראק'],
  iran: ['Иран', 'איראן'],
  kuwait: ['Кувейт', 'כווית'],
  qatar: ['Катар', 'קטאר'],
  oman: ['Оман', 'עומאן'],
  yemen: ['Йемен', 'תימן'],
  afghanistan: ['Афганистан', 'אפגניסטן'],
  pakistan: ['Пакистан', 'פקיסטן'],
  indonesia: ['Индонезия', 'אינדונזיה'],
  malaysia: ['Малайзия', 'מלזיה'],
  bangladesh: ['Бангладеш', 'בנגלדש'],
  algeria: ['Алжир', 'אלג׳יריה'],
  tunisia: ['Тунис', 'תוניסיה'],
  libya: ['Ливия', 'לוב'],
  somalia: ['Сомали', 'סומליה'],
  'north korea': ['Северная Корея', 'קוריאה הצפונית'],
  cuba: ['Куба', 'קובה'],
  venezuela: ['Венесуэла', 'ונצואלה'],
  'one-year': ['на один год', 'חד־שנתי'],
  'two-or-more-year': ['на два года и больше', 'לשנתיים או יותר'],
  '1+ year enrichment moratorium': ['мораторий на обогащение от года', 'הקפאת ההעשרה לשנה ומעלה'],
  'dilution of iranian uranium': ['разбавление иранского урана', 'דילול האורניום האיראני'],
  'uranium enrichment % cap (1+ year)': ['любой предел обогащения от года', 'תקרת העשרה כלשהי לשנה ומעלה'],
  '≤5% uranium enrichment cap (1+ year)': [
    'обогащение не выше 5% от года',
    'תקרת העשרה של 5% לשנה ומעלה',
  ],
  'iran reconstruction funding': ['деньги на восстановление Ирана', 'מימון לשיקום איראן'],
  'surrender of iranian enriched uranium': ['передача обогащённого урана', 'מסירת האורניום המועשר'],
};

// Titles of recurring questions; anything else is shown as the original (English) text.
const RW_MARKET_TITLES = {
  'us x iran effective ceasefire': ['Прекращение огня США–Иран', 'הפסקת אש בין ארה״ב לאיראן'],
  'us x iran effective ceasefire continues': [
    'Прекращение огня США–Иран сохранится',
    'הפסקת האש בין ארה״ב לאיראן תימשך',
  ],
  'israel x iran ceasefire continues': [
    'Прекращение огня Израиль–Иран сохранится',
    'הפסקת האש בין ישראל לאיראן תימשך',
  ],
  'will the u.s. invade iran': ['Вторжение США в Иран', 'פלישה אמריקאית לאיראן'],
  'will the us officially declare war on iran': [
    'США официально объявят войну Ирану',
    'ארה״ב תכריז רשמית מלחמה על איראן',
  ],
  'us-iran nuclear deal': ['Ядерная сделка США–Иран', 'הסכם גרעין בין ארה״ב לאיראן'],
  'iran agrees to end enrichment of uranium': [
    'Иран согласится прекратить обогащение урана',
    'איראן תסכים להפסיק את העשרת האורניום',
  ],
  'iran agrees to surrender enriched uranium stockpile': [
    'Иран согласится отдать запас обогащённого урана',
    'איראן תסכים למסור את מלאי האורניום המועשר',
  ],
  'will hezbollah target israel': ['Удар Хезболлы по Израилю', 'תקיפה של חיזבאללה נגד ישראל'],
  'will reza pahlavi visit iran': ['Реза Пехлеви посетит Иран', 'רזא פהלווי יבקר באיראן'],
  'will reza pahlavi enter iran': ['Реза Пехлеви въедет в Иран', 'רזא פהלווי ייכנס לאיראן'],
  'mohammed ghalibaf out as speaker of iran parliament': [
    'Галибаф уйдёт с поста спикера парламента Ирана',
    'קאליבאף יסיים את תפקידו כיו״ר הפרלמנט האיראני',
  ],
  'iran leadership change': ['Смена руководства Ирана', 'חילופי הנהגה באיראן'],
  'israel military action against lebanon': [
    'Военная операция Израиля против Ливана',
    'פעולה צבאית של ישראל נגד לבנון',
  ],
  'iran full airspace closure': [
    'Полное закрытие воздушного пространства Ирана',
    'סגירה מלאה של המרחב האווירי של איראן',
  ],
  'us-iran final nuclear deal': ['Окончательная ядерная сделка США–Иран', 'הסכם גרעין סופי בין ארה״ב לאיראן'],
  'will iran target oman': ['Удар Ирана по Оману', 'תקיפה איראנית נגד עומאן'],
  'will iran target bahrain': ['Удар Ирана по Бахрейну', 'תקיפה איראנית נגד בחריין'],
  'us-iran hormuz agreement': ['Соглашение США–Иран по Ормузскому проливу', 'הסכם ארה״ב–איראן על מצר הורמוז'],
  'iran-oman hormuz agreement': [
    'Соглашение Иран–Оман по Ормузскому проливу',
    'הסכם איראן–עומאן על מצר הורמוז',
  ],
  'next us-iran senior diplomatic meeting': [
    'Следующая встреча США–Иран на высоком уровне',
    'הפגישה הדיפלומטית הבכירה הבאה בין ארה״ב לאיראן',
  ],
};

export function rwMarketSeries(markets) {
  const buckets = new Map();
  for (const m of Array.isArray(markets) ? markets : []) {
    const q = String(m?.question || '').trim();
    let key = 'single:' + (m?.id ?? q),
      kind = 'single',
      label = null,
      base = q,
      field = null;
    for (const f of RW_MARKET_FIELDS) {
      const x = q.match(f.re)?.groups;
      if (x) {
        kind = f.kind;
        ({ label, field } = x);
        key = kind + ':' + field.toLowerCase();
        break;
      }
    }
    if (kind === 'single') {
      const d = q.match(RW_MARKET_DEADLINE);
      if (d) {
        kind = 'deadline';
        base = d[1];
        key = 'deadline:' + d[1].toLowerCase();
      }
    }
    if (!buckets.has(key)) buckets.set(key, { key, kind, base, field, items: [] });
    buckets.get(key).items.push({ m, label });
  }
  const out = [];
  for (const b of buckets.values()) {
    if (b.items.length < 2) {
      for (const it of b.items)
        out.push({ key: 'single:' + it.m.id, kind: 'single', of: b.kind, base: b.base, field: b.field, items: [it] });
      continue;
    }
    if (b.kind === 'deadline')
      b.items.sort((a, c) => Date.parse(a.m.end || '') - Date.parse(c.m.end || '') || 0);
    else b.items.sort((a, c) => (Number(c.m.yes) || 0) - (Number(a.m.yes) || 0));
    out.push(b);
  }
  const volume = s => s.items.reduce((n, it) => n + (Number(it.m.volume) || 0), 0);
  return out.sort((a, c) => volume(c) - volume(a));
}

// [name, isOriginal] of one variant in a series.
export function rwMarketLabel(series, label, he) {
  const known = RW_MARKET_LABELS[String(label || '').toLowerCase()];
  return known ? [known[he ? 1 : 0], false] : [String(label || ''), true];
}

// [title, isOriginal]: a localized title when the question is known, else the
// original. A lone market also names its own deadline or variant.
export function rwMarketTitle(series, he) {
  const i = he ? 1 : 0;
  const { m, label } = series.items[0] || {};
  const lone = series.kind === 'single';
  const kind = lone ? series.of : series.kind;
  const until = () => ' ' + rwMarketDeadline(m?.question, m?.end, he);
  const shared = {
    head: () => (he ? 'מי יעמוד בראש איראן בסוף ' : 'Кто возглавит Иран к концу ') + series.field,
    attend: () => (he ? 'מי ישתתף בפגישה דיפלומטית בין ארה״ב לאיראן' : 'Кто придёт на встречу США–Иран') + until(),
    recognize: () => (he ? 'מי תכיר בישראל' : 'Кто признает Израиль') + until(),
    budget: () => (he ? 'איזה תקציב תאשר ישראל' : 'Какой бюджет примет Израиль') + until(),
    terms: () => (he ? 'מה ייכלל בהסכם ארה״ב–איראן ב־' : 'Что войдёт в сделку США–Иран в ') + series.field,
  }[kind];
  if (shared) return [shared() + (lone ? ': ' + rwMarketLabel(series, label, he)[0] : ''), false];
  const known = RW_MARKET_TITLES[String(series.base || '').toLowerCase()];
  if (known) return [known[i] + (lone && kind === 'deadline' ? until() : ''), false];
  return [lone ? String(m?.question || '').trim() : series.base + ' …?', true];
}

export function rwMarketPct(yes, he) {
  const v = Number(yes);
  if (!Number.isFinite(v)) return '—';
  return new Intl.NumberFormat(he ? 'he-IL' : 'ru-RU', { maximumFractionDigits: 1 }).format(v * 100) + '%';
}

export function rwMarketChange(m, he) {
  const p = Number(m?.changePoints);
  if (!Number.isFinite(p)) return null;
  const hours = Math.round((Date.parse(m.asOf || '') - Date.parse(m.comparisonFrom || '')) / 3600000);
  const span =
    Number.isFinite(hours) && hours > 0 ? (he ? ' ב־' + hours + ' שעות' : ' за ' + hours + ' ч') : '';
  if (Math.abs(p) < 0.05) return { dir: 0, text: (he ? 'ללא שינוי' : 'без изменений') + span };
  const n = new Intl.NumberFormat(he ? 'he-IL' : 'ru-RU', { maximumFractionDigits: 1 }).format(Math.abs(p));
  return { dir: p > 0 ? 1 : -1, text: (p > 0 ? '▲ ' : '▼ ') + n + (he ? ' נק׳ אחוז' : ' п.п.') + span };
}

export function rwMarketMoney(v, he) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(he ? 'he-IL' : 'ru-RU', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n);
}

export function rwMarketDate(iso, he) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return new Intl.DateTimeFormat(he ? 'he-IL' : 'ru-RU', {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
    timeZone: 'Asia/Jerusalem',
  }).format(d);
}

// "до 30 нояб." from "... by November 30?" — the question's own deadline. The close
// timestamp is often the next calendar day in Israel time, so it is only a fallback.
export function rwMarketDeadline(question, end, he) {
  const until = he ? 'עד ' : 'до ';
  const q = String(question || '');
  const md = q.match(
    new RegExp('(?:by|before|through)\\s+(' + RW_MARKET_MONTHS + ')\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?', 'i'),
  );
  if (md) {
    const month = RW_MARKET_MONTHS.split('|').findIndex(x => x.toLowerCase() === md[1].toLowerCase());
    // Without a year: the last such date before the close, which comes after midnight.
    const close = new Date(end || Date.now());
    const closeYear = close.getUTCFullYear();
    const year = md[3]
      ? Number(md[3])
      : closeYear - (Date.UTC(closeYear, month, Number(md[2])) > close.getTime() ? 1 : 0);
    const d = new Date(Date.UTC(year, month, Number(md[2]), 12));
    const sameYear = year === new Date().getUTCFullYear();
    return (
      until +
      new Intl.DateTimeFormat(he ? 'he-IL' : 'ru-RU', {
        day: 'numeric',
        month: 'short',
        year: sameYear ? undefined : 'numeric',
        timeZone: 'UTC',
      }).format(d)
    );
  }
  const y = q.match(/before\s+(\d{4})\?/i);
  if (y) return until + y[1] + (he ? '' : ' г.');
  return until + rwMarketDate(end, he);
}
