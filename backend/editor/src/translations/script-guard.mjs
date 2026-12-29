// Q1 (QA 19.11): the output must be written in its target language's script.
// Production evidence: gemini-3.5-flash-lite put Arabic letters inside Hebrew
// words (ברצועة, להופعתו) in 17% of its Hebrew output; glm cut a JSON string at
// the ASCII quote of a Hebrew acronym (מכ"ם → "מכ"). Both passed every
// meaning check. Codes:
//   mixed_script_word — one word mixes Hebrew, Arabic or Cyrillic letters;
//   foreign_script    — a word in a script the target language does not use,
//                       unless the same word stands verbatim in the source
//                       (a channel name or a quote kept as is). Russian is
//                       never exempt in Hebrew (29.12, live «(КСИР)»): the
//                       Hebrew page shows no Russian at all;
//   truncated_hebrew  — the text ends inside a Hebrew word: Hebrew words end
//                       with the final forms ך ם ן ף ץ, never with כ מ נ פ צ;
//                       acronyms (שב״כ) and Arabic transliteration (אל־מאלכ)
//                       can, so the text must also be clearly short: live
//                       truncations were 0.51–0.64 of the source length,
//                       complete translations ≥ 0.87 (p05 of all HE: 0.64).
const SCRIPTS = {
  he: /\p{Script=Hebrew}/u,
  // Arabic blocks, not Script=Arabic: harakat such as shadda (U+0651) are
  // Script=Inherited and slipped through (live 19.11: העוّל).
  ar: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u,
  ru: /\p{Script=Cyrillic}/u,
};
const FOREIGN = { he: ['ar', 'ru'], ru: ['he', 'ar'] };
const TRUNCATED_RATIO = 0.75;
const EDGE_PUNCT = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu;

const scriptsOf = word => Object.keys(SCRIPTS).filter(k => SCRIPTS[k].test(word));

// 29.12: models gloss a Hebrew name with the Russian acronym of the source,
// «משמרות המהפכה (КСИР)». The Hebrew stands without it, so the aside is cut
// instead of losing the whole translation.
export const withoutRussianAsides = text =>
  String(text ?? '').replace(/\s*\([^()]*\p{Script=Cyrillic}[^()]*\)/gu, '');
// A stored or fresh Hebrew translation as the checks and the page see it.
export const hebrewFields = row => ({
  title: withoutRussianAsides(row?.title),
  body: withoutRussianAsides(row?.body),
  comment: withoutRussianAsides(row?.comment ?? row?.commentary),
});

export function scriptIssue(source, translated, lang) {
  const t = String(translated || ''),
    s = String(source || '');
  const foreign = FOREIGN[lang];
  if (!foreign || !t.trim()) return null;
  const words = t.split(/\s+/).filter(Boolean);
  for (const word of words) if (scriptsOf(word).length > 1) return 'mixed_script_word';
  for (const word of words) {
    const core = word.replace(EDGE_PUNCT, '');
    if (!core || !scriptsOf(core).some(k => foreign.includes(k))) continue;
    if ((lang === 'he' && SCRIPTS.ru.test(core)) || !s.includes(core)) return 'foreign_script';
  }
  if (lang === 'he') {
    const last = words[words.length - 1];
    if (
      /[כמנפצ]$/u.test(last) &&
      !/[׳״'"]/u.test(last) &&
      t.trim().length < TRUNCATED_RATIO * s.trim().length
    )
      return 'truncated_hebrew';
  }
  return null;
}
