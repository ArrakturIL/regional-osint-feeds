import { UI_HE, h, useEffect, useState } from '../../app/runtime.js';

// 11.12 (owner): search in the feed and in the dossiers — Russian, Hebrew and
// the original text. The query applies on «Найти» / Enter, not on each key, so
// a phone keyboard does not fire a request per letter.
export function SearchBox({ value = '', onSearch, label, placeholder, id }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const L = UI_HE
    ? { find: 'חיפוש', clear: 'ניקוי החיפוש', short: 'לפחות 2 תווים' }
    : { find: 'Найти', clear: 'Очистить поиск', short: 'Хотя бы 2 символа' };
  const q = draft.replace(/\s+/g, ' ').trim();
  const tooShort = q.length > 0 && q.length < 2;
  return h(
    'form',
    {
      className: 'rw-search',
      role: 'search',
      onSubmit: e => {
        e.preventDefault();
        if (!tooShort) onSearch(q.slice(0, 80));
      },
    },
    h('label', { className: 'rw-visually-hidden', htmlFor: id }, label),
    h('input', {
      id,
      type: 'search',
      value: draft,
      maxLength: 80,
      placeholder,
      enterKeyHint: 'search',
      autoComplete: 'off',
      'aria-invalid': tooShort || undefined,
      title: tooShort ? L.short : undefined,
      onChange: e => setDraft(e.target.value),
    }),
    value
      ? h(
          'button',
          {
            type: 'button',
            className: 'rw-search-clear',
            'aria-label': L.clear,
            onClick: () => {
              setDraft('');
              onSearch('');
            },
          },
          '×',
        )
      : null,
    h('button', { type: 'submit', className: 'rw-search-go', disabled: tooShort }, L.find),
  );
}
