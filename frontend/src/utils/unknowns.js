import { UI_HE } from '../app/runtime.js';
// 28.11: the monitor now writes `unknowns` (a list); old stories carry one
// `uncertainty` string. Both become a list of specific open questions.
export function rwUnknowns(story) {
  if (Array.isArray(story?.unknowns) && story.unknowns.length)
    return story.unknowns.map(x => String(x || '').trim()).filter(Boolean).slice(0, 4);
  const one = rwSpecificUnknown(story || {});
  return one ? [one] : [];
}
export function rwSpecificUnknown(story) {
  const raw = UI_HE
    ? story.uncertainty_he || (story.content_language === 'he' ? story.uncertainty : '')
    : story.uncertainty;
  const v = String(raw || '').trim();
  if (
    !v ||
    /^(?:Статус подтверждения требует уточнения|Данные мониторинга не позволяют установить степень подтверждения|המידע הזמין אינו מאפשר לאמת את כל הטענות)[.\s]*/iu.test(
      v,
    )
  )
    return null;
  return v;
}
