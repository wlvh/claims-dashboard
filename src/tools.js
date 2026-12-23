export const e = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );

const icons = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  shield: 'M12 3 4 6v5c0 5 4 9 8 10 4-1 8-5 8-10V6z M9 12l2 2 4-4',
  bank: 'M3 9l9-6 9 6H3z M5 18v-6m5 6v-6m4 6v-6m5 6v-6M3 21h18',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0z M12 7v5l4 2',
  layers: 'M2 8l10-5 10 5-10 5z M2 12l10 5 10-5 M2 16l10 5 10-5',
  chart: 'M3 19h18 M4 16v-4m5 4V8m5 8v-5m5 5V5 M3 8l6-5 5 3 6-4',
  report: 'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h6',
  import: 'M12 16V3M7 8l5-5 5 5M4 14v6h16v-6',
  database: 'M20 6c0 4-16 4-16 0s16-4 16 0v12c0 4-16 4-16 0V6 M4 12c0 4 16 4 16 0',
  down: 'M6 9l6 6 6-6',
  cross: 'M6 6l12 12M18 6 6 18',
  right: 'M5 12h14m-6-6 6 6-6 6',
  adjust: 'M4 7h7m4 0h5M4 17h3m4 0h9M11 5h4v4h-4zM7 15h4v4H7z',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  menu: 'M3 6h18M3 12h18M3 18h18',
  edit: 'M4 16l12-12 4 4L8 20H4z M13 7l4 4',
  check: 'M4 12l5 5L20 6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 118 0v3M12 14v3',
  file: 'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h8m-4-4v4',
  download: 'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
  calendar: 'M3 6h18v15H3zM7 3v5m10-5v5M3 11h18',
};
export const icon = (name) =>
  `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;
export const n = (v, max = 2, min = 0) =>
  v.toLocaleString('en-US', { maximumFractionDigits: max, minimumFractionDigits: min });
export const signed = (v) => (v > 0 ? '+' : '') + n(v, 1, 1);
export const money = (v, max = 2) => `${v < 0 ? '−' : ''}$${n(Math.abs(v) / 1e6, max, 1)}m`;
export function fmt(v, type) {
  if (v == null) return '—';
  if (type === 'rate') return n(v * 100, 1, 1) + '%';
  if (type === 'money')
    return v && Math.abs(v) < 10000 ? (v < 0 ? '−' : '') + '$' + n(Math.abs(v)) : money(v);
  if (type === 'average') return '$' + n(v);
  if (type === 'days') return n(v, 1, 1) + 'd';
  return n(v);
}

export function select(id, label, value, items, cls = '') {
  return `<label class="field ${cls}"><span>${e(label)}</span><select id="${id}">${items
    .map((item) => {
      const [v, t] = typeof item === 'string' ? [item, item] : item;
      return `<option value="${e(v)}" ${v === value ? 'selected' : ''}>${e(t)}</option>`;
    })
    .join('')}</select>${icon('down')}</label>`;
}

export function button(id, label, glyph, cls = 'outline') {
  return `<button type="button" data-act="${id}" class="btn ${cls}">${glyph ? icon(glyph) : ''}${e(label)}</button>`;
}

export function table(headings, rows, cls = '') {
  return `<div class="scroll"><table class="${cls}"><thead><tr>${headings.map((h) => `<th scope="col">${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

export const panel = (title, body, caption = '', action = '', cls = '') =>
  `<section class="panel ${cls}"><div class="panelhead"><div><h2>${e(title)}</h2>${caption ? `<p>${e(caption)}</p>` : ''}</div>${action}</div>${body}</section>`;
export const info = (msg, kind = '') => `<p class="notice ${kind}">${e(msg)}</p>`;
export const empty = (msg) => `<div class="empty">${e(msg)}</div>`;
export const sourceNames = {
  portfolio: 'Portfolio extract',
  supplement: 'Country supplement',
  movements: 'Large movements',
};
export const sourceOrder = Object.keys(sourceNames);
const codes = { portfolio: 'P', supplement: 'S', movements: 'M' };
export function bookLabel(book) {
  const sheet = book.sheet || (book.kind === 'movements' ? 'Extract' : 'Export');
  return [book.name, sheet, book.valueColumn && 'Column ' + book.valueColumn].filter(Boolean).join(' · ');
}
export function sourceMark(kind, book) {
  const label = e(sourceNames[kind] + (book ? ' · ' + bookLabel(book) : ''));
  return `<sup class="source-mark" role="img" data-source="${kind}" data-code="${codes[kind]}" aria-label="${label}" title="${label}"></sup>`;
}
export function cellLabel(book, row) {
  return book.valueColumn ? book.valueColumn + row : 'Row ' + row;
}
export function dateInput(id, label, ym, extra = '') {
  return `<label class="field"><span>${label}</span><input type="month" id="${id}" min="1900-01" max="2099-12" value="${ym ? ym.slice(0, 4) + '-' + ym.slice(-2) : ''}" ${extra}></label>`;
}
