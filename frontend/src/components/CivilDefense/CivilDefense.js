import { UI_HE, h, t } from '../../app/runtime.js';
import { External } from '../External/External.js';
// Home Front Command links on the overview (owner 21.11, variant A): safety
// first and on the home page, not inside «Данные». We do not relay live alerts.
export function CivilDefense() {
  const L = UI_HE
    ? {
        note: 'התרעות בזמן אמת — רק במקורות הרשמיים:',
        oref: 'פיקוד העורף',
        history: 'היסטוריית התרעות',
        notices: 'הודעות רשמיות',
      }
    : {
        note: 'Тревоги мы не транслируем — только официальные источники:',
        oref: 'Служба тыла',
        history: 'История предупреждений',
        notices: 'Официальные сообщения',
      };
  // 28.11 (owner, redesign): one line instead of a half-screen block.
  return h(
    'p',
    { className: 'rw-civil rw-civil-line', role: 'note' },
    h('span', null, L.note),
    ' ',
    h(External, { url: 'https://www.oref.org.il/' }, L.oref + ' ↗'),
    ' · ',
    h(External, { url: 'https://alerts-history.oref.org.il/' }, L.history + ' ↗'),
    ' · ',
    h(External, { url: 'https://t.me/PikudHaOref_all' }, L.notices + ' ↗'),
  );
}
