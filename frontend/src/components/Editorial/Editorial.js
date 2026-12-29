import { UI_HE, fmtTime, h, t } from '../../app/runtime.js';
import { Card } from '../Card/Card.js';
import { External } from '../External/External.js';
import { UiIcon } from '../UiIcon/UiIcon.js';
import { FeedState } from '../FeedState/FeedState.js';
import { Loading } from '../Loading/Loading.js';
// The byline is the note's own author; a Russian remark in it stays off the Hebrew page.
function byline(author) {
  const name = String(author || '');
  return (UI_HE ? name.replace(/\([^)]*[Ѐ-ӿ][^)]*\)|[Ѐ-ӿ]+/g, '') : name).trim();
}
// 29.12: the note is written by a scheduled run, which also leaves itself run
// ids, dossier ids and reminders. The reader gets the sources only.
function checkedText(note) {
  const text = String(note || '')
    .replace(/\s*\(досье [a-z0-9-]+\)/gi, '')
    .replace(/[:,]?\s*проверено в прогоне [\w:-]+/gi, '')
    .replace(/\s*Сверено с досье [a-z0-9-]+\.?/gi, '')
    .replace(/\s*[—–-]?\s*по досье [a-z0-9-]+/gi, '')
    .replace(/\s*Сарказм только в подаче\.?/gi, '')
    .replace(/^\s*Проверено:\s*/i, '')
    .trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
export function Editorial({ notes, feed }) {
  const note = Array.isArray(notes) ? notes[0] : null;
  const author = byline(note?.author);
  return h(
    'section',
    {
      className: 'section rw-editorial-section',
      id: 'editorial',
      'aria-label': UI_HE ? 'דבר העורך' : 'Реплика редактора',
    },
    h(
      Card,
      { className: 'editorial rw-editorial-panel' },
      h(
        'div',
        { className: 'kicker rw-editorial-kicker' },
        h(UiIcon, { name: 'pen', size: 18 }),
        t('span', null, (UI_HE ? 'דבר העורך' : 'РЕПЛИКА РЕДАКТОРА') + (author ? ' · ' + author : '')),
        note?.time ? t('span', 'hint', fmtTime(note.time)) : null,
      ),
      note && note.content_language && note.content_language !== (UI_HE ? 'he' : 'ru')
        ? h(
            'small',
            { className: 'rw-translation-state', role: 'status' },
            UI_HE ? 'התרגום ממתין — הנוסח המקורי ברוסית' : 'Перевод ожидается — показан текст оригинала',
          )
        : null,
      h(
        'h2',
        { lang: note?.content_language || undefined, dir: 'auto' },
        note ? note.headline || note.title : UI_HE ? 'דבר העורך' : 'Реплика редактора',
      ),
      feed?.failure ? h(FeedState, { feed }) : null,
      note
        ? h('p', { lang: note.content_language || undefined, dir: 'auto' }, note.text || note.body || note.excerpt || '')
        : feed && !feed.value
          ? feed.failure
            ? null
            : h(Loading, { label: UI_HE ? 'טוענים את דבר העורך…' : 'Загружаем реплику редактора…' })
          : t('p', null, UI_HE ? 'אין כרגע טור מערכת מאושר בעברית.' : 'Пока нет опубликованной редакционной реплики.'),
      // #14: what the editor checked, only when it exists in the page language.
      checkedText(note?.verifiedNote) && note.verifiedLanguage === (UI_HE ? 'he' : 'ru')
        ? h(
            'p',
            { className: 'rw-editorial-check', dir: 'auto' },
            t('strong', null, UI_HE ? 'מה נבדק: ' : 'Что проверено: '),
            checkedText(note.verifiedNote),
          )
        : null,
      note?.sourceUrl || note?.url
        ? h(External, { url: note.sourceUrl || note.url }, UI_HE ? 'למקור ↗' : 'Читать источник ↗')
        : null,
    ),
  );
}
