// 23.12 (owner): the «Политика» section — Israel's domestic politics: the
// government, the Knesset, parties, elections and what surrounds them.
// Neutrality by construction: every party and leader is matched by the same
// rule; before this the news filter knew Netanyahu but not Eisenkot, Lapid or
// the Knesset, so one side's news passed and the other's was dropped.
const any = (...parts) => parts.join('|');
const HE_WORD = list => `(?<![\\p{L}"״])[ושלבמכה]{0,3}(?:${list})(?![\\p{L}])`;
const RU_WORD = list => `(?<!\\p{L})(?:${list})(?!\\p{L})`;
const re = (...parts) => new RegExp(any(...parts), 'iu');
const all = (...parts) => new RegExp(any(...parts), 'giu');

const LEADERS_EN =
  'Eisenkot|Netanyahu|Lapid|Bennett|(?:Avigdor\\s+)?Liberman|Avigdor\\s+Lieberman|Ben[- ]Gvir|Smotrich|Yair\\s+Golan|Benny\\s+Gantz|Gantz|(?:Aryeh\\s+)?Deri|Gafni|Yariv\\s+Levin|(?:Nir\\s+)?Barkat|Chikli|Karhi|Goldknopf|Edelstein|Miri\\s+Regev|Mansour\\s+Abbas|Ayman\\s+Odeh|Ahmad\\s+Tibi';
const LEADERS = [
  `\\b(?:${LEADERS_EN})\\b`,
  HE_WORD(
    "איי?זנקוט|נתניהו|לפיד|בנט|ליברמן|בן[ -]גביר|סמוטריץ[׳']?|יאיר\\s+גולן|גנץ|דרעי|גפני|יריב\\s+לוין|ניר\\s+ברקת|שיקלי|קרעי|גולדקנופף|אדלשטיין|מירי\\s+רגב|מנסור\\s+עבאס|איימן\\s+עודה|אחמד\\s+טיבי",
  ),
  RU_WORD(
    'Айзенкот\\p{L}{0,2}|Нетан[ьи]я[гх]у|Лапид\\p{L}{0,2}|Беннет\\p{L}{0,3}|Либерман\\p{L}{0,2}|Бен[- ]Гвир\\p{L}{0,2}|Смотрич\\p{L}{0,2}|Яир\\p{L}?\\s+Голан\\p{L}{0,2}|Ганц\\p{L}{0,2}|Дери|Гафни|Ярив\\p{L}?\\s+Левин\\p{L}{0,2}|Баркат\\p{L}{0,2}|Шикли|Карай|Гольдкнопф\\p{L}{0,2}|Эдельштейн\\p{L}{0,2}|Мири\\s+Регев|Мансур\\p{L}?\\s+Аббас\\p{L}{0,2}|Айман\\p{L}?\\s+Уд[аеуы]|Ахмад\\p{L}?\\s+Тиби',
  ),
];
const LEADER = re(...LEADERS),
  LEADER_ALL = all(...LEADERS);

// Names of Israeli institutions and parties: enough on their own.
// «בית הכנסת» is a synagogue, not the Knesset.
const INSTITUTION = re(
  "\\bKnesset\\b|\\bMKs?\\b|\\bLikud\\b|\\bYesh\\s+Atid\\b|\\bYashar\\b|\\bShas\\b|\\bUTJ\\b|\\bUnited\\s+Torah\\s+Judaism\\b|\\bOtzma\\s+Yehudit\\b|\\bReligious\\s+Zionis[mt]\\s+Party\\b|\\bYisrael\\s+Bey?te(?:i)?nu\\b|\\bRa['’]am\\b|\\bHadash[- ]Ta['’]al\\b|\\bJoint\\s+List\\b|\\bBaharav[- ]Miara\\b|\\bJudicial\\s+Selection\\s+Committee\\b|\\b(?:haredi|ultra-orthodox)\\s+(?:draft|conscription|enlistment)\\b",
  '(?<!\\p{L})(?<!(?:בית|בתי)[\\s-]+)[ושלבמכה]{0,3}כנסת(?!\\p{L})',
  HE_WORD(
    'ח["״]כ(?:ים)?|ליכוד|יש\\s+עתיד|ש["״]ס|יהדות\\s+התורה|עוצמה\\s+יהודית|ציונות\\s+הדתית|ישראל\\s+ביתנו|רע["״]ם|חד["״]ש[- ]תע["״]ל|רשימה\\s+המשותפת|יועמ["״]?שית|יועצת\\s+המשפטית\\s+לממשלה|חוק\\s+הגיוס|ועדה\\s+לבחירת\\s+שופטים|בג["״]ץ',
  ),
  RU_WORD(
    'кнессет\\p{L}{0,2}|Ликуд\\p{L}{0,2}|Еш\\s+Атид|ШАС|Яадут\\s+а-?Тора|Оцма\\s+(?:Йе|Ие|Е)худит|Наш\\s+дом\\s+Израиль|НДИ|РААМ|Объедин[её]нн\\p{L}+\\s+(?:арабск\\p{L}+\\s+)?список|БАГАЦ\\p{L}{0,2}|закон\\p{L}{0,2}\\s+о\\s+призыве|Баг?х?арав-Миар\\p{L}',
  ),
);

// Domestic vocabulary: needs an Israeli anchor in the headline.
const DOMESTIC = re(
  "\\b(?:coalition|opposition|elections?|exit\\s+polls?|(?:state\\s+)?budget|no[- ]confidence|swear(?:s|ing)?[- ]in|sworn\\s+in|judicial\\s+(?:overhaul|reform)|judiciary|(?:High|Supreme)\\s+Court|attorney[- ]general|lawmakers|new\\s+gov(?:ernment|['’]?t))\\b",
  HE_WORD(
    'בחירות|קואליצי\\p{L}*|אופוזיצי\\p{L}*|תקציב\\s+המדינה|תקציב|ממשלה\\s+(?:החדשה|הקודמת|הנוכחית)|מנדטים|חוק\\s+ההסדרים|אי[- ]אמון',
  ),
  RU_WORD(
    'коалици\\p{L}+|оппозици\\p{L}+|выбор(?:ы|ов|ам|ами|ах)|бюджет\\p{L}{0,3}|вотум\\p{L}{0,2}|нов\\p{L}+\\s+правительств\\p{L}+|юридическ\\p{L}+\\s+советник\\p{L}*|Верховн\\p{L}+\\s+суд\\p{L}*|мандат\\p{L}*',
  ),
);
// Words that are politics only next to a named Israeli leader.
const PERSONAL = re(
  "\\b(?:indict\\w*|corruption|bribery|trial|resign\\w*|appoint\\w*|party|ministers?|gov(?:ernment|['’]?t)|chief\\s+of\\s+staff\\s+to|quit)\\b",
  HE_WORD(
    'משפט|כתב\\s+אישום|שחיתות|התפטר\\p{L}*|מינה|מינוי|מפלגה|שר|שרים|מתקפה\\s+(?:חריפה|על)|תקף|תוקף|תוקפת|ממשלת|ממשלה',
  ),
  RU_WORD(
    'суд(?:а|у|ом|е)?|судебн\\p{L}+|обвинени\\p{L}+|коррупци\\p{L}+|отставк\\p{L}+|назнач\\p{L}+|парти\\p{L}{1,3}|министр\\p{L}*|правительств\\p{L}+',
  ),
);
const DISPUTE =
  /\b(?:accus\w+|claims?|feud\w*|clash\w*|blam\w+|slams?|scandal|disputes?|sabotag\w*|political|credibility|not\s+informed|lies)\b|האשי|מאשי|עימות|טוען|טען|(?<!\p{L})(?:обвин|раскритик|скандал|спор(?:а|у|ят|ит)?(?!\p{L}))/iu;
const PROTEST =
  /\b(?:protest\w*|rall(?:y|ies)|demonstrat\w+)\b|מחאה|מחאת|הפגנ|מפגינ|протест|демонстрац|митинг/iu;
const PROTEST_CAUSE =
  /\bgov(?:ernment|['’]?t)\b|\bright-wing\b|\bKaplan\b|ממשל|קפלן|ימין|правительств|Каплан/iu;
const ISRAEL =
  /(?<!(?:anti|pro)[- ])\bIsrael(?:i|is|['’]s)?\b|(?<!\p{L})[ובלמהש]{0,2}ישראל(?:י|ית|ים)?(?!\p{L})|(?<![\p{L}-])Израил\p{L}{1,2}(?!\p{L})|(?<![\p{L}-])израильск\p{L}+/iu;
// Another country or armed group in the headline: diplomacy or the war, unless
// an Israeli institution or a leader with domestic vocabulary is named too.
const FOREIGN =
  /\b(?:Iran\w*|Tehran|Gaza|Hamas|Hezbollah|Houthis?|Leban\w+|Beirut|Syria\w*|Yemen\w*|Iraq\w*|Jordan\w*|Egypt\w*|Turk(?:ey|ish)|Qatar\w*|Saudi|UAE|Palestinian\w*|West\s+Bank|US|U\.S\.|American?|Trump|UK|British|French|German\w*|Russia\w*|Ukrain\w*|EU|UN|Emirat\w+|Morocc\w+|Greek|Greece|Cypr\w+)\b|איראנ|איראן|עזה|חמאס|חיזבאללה|לבנון|סוריה|תימן|עיראק|ירדן|מצרים|טורקי|קטאר|סעודי|אמירויות|מרוקו|פלסטינ|ארה["״]ב|טראמפ|רוסיה|אוקראינ|(?<!\p{L})(?:Иран|Газ[аеуы](?!\p{L})|ХАМАС|Хезболл|Ливан|Сири|Йемен|Ирак|Иордан|Егип|Турци|Катар|Саудов|палестин|США|Трамп|Росси|Украин|Герман|Франц)/iu;
// An attack near the Knesset is an attack first.
const VIOLENT_EVENT =
  /\b(?:sirens?|rockets?|missiles?|drones?|airstrikes?|terror(?:ist)?\s+attack|stabbing|shooting|ramming|explosion|kill(?:s|ed)?|assassinat\w+)\b|אזעק|טיל|רקט|כטב["״]?ם|פיגוע|דקירה|ירי\s|נהרג|נרצח|(?<!\p{L})(?:сирен[аы]|ракет|беспилотник|теракт|взрыв|убит|погиб|обстрел)/iu;

// A leader, a party or the Knesset is about Israel even when «Israel» is not said.
export const israeliPoliticalName = text => LEADER.test(text) || INSTITUTION.test(text);

// A whole post, not a headline: is it about Israel's domestic politics at all?
export const mentionsIsraeliPolitics = text =>
  israeliPoliticalName(text) || (DOMESTIC.test(text) && ISRAEL.test(text));

// «Ликуд: …», «ראש הממשלה איזנקוט: …», a party or office release: somebody's own
// words, not analysis. A prefix such as «פרסום - …» marks the author's report.
const SPEAKER = /^([^:\n]{2,140}):(?!\d)/u;
const OFFICE =
  /^[^\p{L}]*(?:(?:לשכת|דוברות|הודעה|הודעת|מפלגת|סיעת)(?!\p{L})|(?:Пресс-служба|Канцелярия|Заявление)(?!\p{L}))/iu;
const OWN_REPORT =
  /(?<!\p{L})(?:פרסום|פרסמתי|בלעדי|חשיפה|תחקיר|ניתוח|הערכה|להערכתי|פרשנות|סקר|анализ|мнение|опрос|эксклюзив|почему)(?!\p{L})/iu;
export function isPoliticalStatement(text) {
  const body = String(text || '').trim();
  const speaker = SPEAKER.exec(body)?.[1] ?? '';
  if (OWN_REPORT.test(speaker)) return false;
  return OFFICE.test(body) || israeliPoliticalName(speaker);
}

export function isIsraeliPolitics(headline, summary = '') {
  const title = String(headline || '');
  if (VIOLENT_EVENT.test(title)) return false;
  if (INSTITUTION.test(title)) return true;
  const leaders = new Set((title.match(LEADER_ALL) || []).map(x => x.toLowerCase()));
  const foreign = FOREIGN.test(title);
  if (leaders.size && DOMESTIC.test(title)) return true;
  // Rivals arguing about a strike is politics; two ministers ordering one is not.
  if (leaders.size >= 2 && (!foreign || DISPUTE.test(title))) return true;
  if (foreign) return false;
  if (leaders.size && (PERSONAL.test(title) || PROTEST.test(title) || INSTITUTION.test(String(summary))))
    return true;
  // Hebrew outlets do not say «Israel» about their own elections and budget.
  const anchored = ISRAEL.test(title) || /[\u0590-\u05ff]/u.test(title);
  return anchored && (DOMESTIC.test(title) || (PROTEST.test(title) && PROTEST_CAUSE.test(title)));
}

// Figurative «strikes» and «attacks»: a court strikes down a law, unions go on
// strike, sides strike a deal, a politician attacks a rival. Removed before the
// text is checked for real strikes — otherwise a ruling was marked «срочно».
const FIGURATIVE = new RegExp(
  [
    '\\b(?:strikes?|struck|striking)\\s+down(?!\\s+(?:[\\p{L}\\p{N}-]+\\s+){0,3}(?:drones?|missiles?|rockets?|jets?|aircraft|planes?|helicopters?|UAVs?))\\b',
    '\\b(?:strikes?|struck|striking)\\s+(?:an?\\s+)?(?:[\\p{L}-]+\\s+){0,2}(?:deals?|agreements?|accords?|balance|tone|compromise)\\b',
    "\\b(?:general|labou?r|hunger|teachers['’]?|doctors['’]?|nurses['’]?|students['’]?|transport|rail)\\s+strikes?\\b",
    '\\b(?:unions?|teachers|doctors|nurses|Histadrut)\\s+(?:(?:to|will|may|threatens?|launch|begin|declare|announce|call|a|general|nationwide|national|one-(?:hour|day))\\s+){0,4}strikes?\\b',
    '\\b(?:go(?:es|ing)?|went|remain|are)\\s+on\\s+strike\\b',
    '\\bstrikes?\\s+over\\s+(?:pay|wages?|salar(?:y|ies)|budget|conditions|pensions)\\b',
    '\\bheart\\s+attacks?\\b',
    `\\b(?:${LEADERS_EN}|MKs?|lawmakers?|opposition\\s+leader)\\s+attack(?:s|ed)\\b(?!\\s+(?:in|on|near|at)\\b)`,
  ].join('|'),
  'giu',
);
export const literalText = text => String(text || '').replace(FIGURATIVE, ' ');
