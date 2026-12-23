import { parseWorkbook } from './import.js';
import { buildModel, dateLabel, reportMonth, unique, shiftMonth, normalize } from './model.js';
import { flags, summarize } from './movements.js';
import { pages, reportView } from './pages.js';
import { e, n, button, icon, select, dateInput, info, table, sourceNames, sourceOrder, sourceMark, bookLabel, cellLabel } from './tools.js';

const $ = (selector) => document.querySelector(selector);
const workspace = $('#workspace'),
  drawer = $('#drawer');
const defaults = {
  page: 0,
  frequency: 'quarter',
  channel: '',
  mix: 'channels',
  band: 'large',
  policy: 'prototype',
  history: 'all',
  topPolicy: 'million',
  ranking: 'movement',
  topPeriod: 'report',
  edi: '',
  lead: '',
  tpa: '',
  bulk: false,
};
let model,
  s,
  view,
  draft,
  loading = false,
  notes = new Map(),
  toastTimer,
  detailState;
const validMonth = (ym) => /^(19|20)\d{2}(0[1-9]|1[0-2])$/.test(ym);
const documentMonth = () => ($('#month')?.value || '').replace('-', '');
const hasSources = () => Object.keys(model.books).length > 0;
const status = () => (hasSources() ? 'Local workbooks' : 'No data loaded');
const channel = () => s.channel || 'All channels';
function start(books = {}, ym = '', enable = !!books.supplement) {
  model = buildModel(books);
  s = {
    ...defaults,
    ym,
    supplement: enable,
    country: model.portfolioCountries[0] || model.supplementCountries[0] || '',
  };
  if (books.movements && !books.portfolio && !books.supplement) s.page = 5;
  notes = new Map();
  render();
}
const summary = () =>
  [
    status(),
    dateLabel(s.ym),
    s.country || 'All countries',
    channel(),
    s.frequency === 'quarter' ? 'Quarterly' : 'Monthly',
    'USD',
    model.books.portfolio && 'P = Portfolio extract',
    model.books.supplement && (s.supplement
      ? s.channel ? 'S excluded for channel' : 'S = Country supplement (may be synthetic)'
      : 'Supplement off'),
    model.books.movements && 'M = Large movements',
  ].filter(Boolean).join('  ·  ');
function key(id, month = s.ym) {
  const settings = [month, s.country, s.frequency, s.channel, s.supplement, id];
  if (id === 0) settings.push(s.mix);
  if ([2, 4, 5].includes(id)) settings.push(s.bulk, s.edi, s.lead, s.tpa);
  if (id === 2) settings.push(s.ranking, s.topPolicy, s.topPeriod);
  if ([4, 5].includes(id)) settings.push(s.policy);
  if (id === 5) settings.push(s.history);
  return JSON.stringify(settings);
}
function commentary(id, print = false) {
  const note = notes.get(key(id)) || '';
  const previous = notes.get(key(id, shiftMonth(s.ym, s.frequency === 'quarter' ? -3 : -1)));
  const prior = previous
    ? `<p class="muted">Previous reporting cycle</p><p class="text">${e(previous)}</p>`
    : '';
  return print
    ? note || prior
      ? `<div class="printed-note"><h3>Commentary</h3><p class="text">${e(note)}</p>${prior}</div>`
      : ''
    : `<section class="panel comment" id="commentary"><div class="panelhead"><h2>Section commentary</h2>
    <small id="saved">${note ? 'Saved in this tab' : 'For this report selection'}</small></div>
    <textarea maxlength="5000" rows="3" aria-label="Section commentary" placeholder="Add your conclusions and follow-up actions…">${e(note)}</textarea>
    <div class="end"><small>Saved in memory. Download notes before reloading or replacing the report.</small>${button('notes', 'Manage notes', 'edit', 'textbtn')}</div>${prior}</section>`;
}
function printContent() {
  return pages
    .slice(0, 6)
    .map(
      ([title], i) =>
        `<article class="printed"><small>CLAIMS REVIEW &nbsp; / &nbsp; 0${i + 1} &nbsp; · &nbsp; ${e(summary())}</small>
    <h1>${title}</h1>${view.page(i, true)}${commentary(i, true)}</article>`,
    )
    .join('');
}
function exportReport() {
  return `<section class="panel"><div class="panelhead"><div><h2>Report contents</h2><p>${e(summary())}</p></div>
    ${button('print', 'Print / Save PDF', 'print', 'primary')}</div>
    ${table(
      ['Section', 'Includes', 'Notes'],
      pages
        .slice(0, 6)
        .map(
          ([title, , desc], i) =>
            `<tr><th><button class="ref" data-page="${i}">0${i + 1} &nbsp; ${title}</button></th><td>${desc}</td><td>${notes.get(key(i)) ? 'Included' : '—'}</td></tr>`,
        ),
      'contents',
    )}
    ${info('Both movement groups will print. Review missing metrics and supplementary values before distribution. The report includes workbook filenames and may include insured names.')}</section>
    <div class="preview">${printContent()}</div>`;
}
function sourceKey() {
  const entries = sourceOrder.filter((kind) => model.books[kind]).map((kind) => {
    const b = model.books[kind];
    const state = kind !== 'supplement' ? '' : !s.supplement ? 'Off' : s.channel ? 'Excluded by channel' : '';
    return `<div class="source-entry${state ? ' inactive' : ''}" title="${e(bookLabel(b))}">
      ${sourceMark(kind, b)}<div><b>${sourceNames[kind]}</b>
      <span class="sheet">${e(b.sheet)} · ${e(b.valueColumn)}</span>
      ${state ? `<em>${state}</em>` : ''}
      <div class="filename">${e(b.name)}</div></div></div>`;
  });
  return `<section class="source-key" aria-label="Workbook and worksheet key">${entries.join('')}</section>`;
}
function sourceControls() {
  if (!hasSources())
    return `<button class="drop welcome" data-act="import">${icon('import')}<span>
      <b>Choose Excel workbooks or drop them here</b>
      <small>Apply sources to populate the report. A dash means no value is available.</small>
    </span>${icon('right')}</button>`;
  const warningCount = Object.values(model.books).reduce((num, b) => num + b.warnings.length, 0);
  const active = sourceOrder.filter((k) => model.books[k] && (k !== 'supplement' || s.supplement));
  const inScope = active.filter((k) => k !== 'supplement' || !s.channel);
  const notices = [
    active.length < sourceOrder.length && 'Partial report.',
    s.supplement && 'Country supplement enabled · may contain synthetic values.',
    model.books.supplement && !s.supplement && 'Country supplement off.',
    s.supplement && s.channel && 'Portfolio channel selected. Country values excluded.',
    warningCount && 'Review import warnings under Data sources.',
    active.some((k) => !model.books[k].month) && 'Verify undated workbooks against the report month.',
  ].filter(Boolean);
  return `<section class="toolbar">${select('country', 'Country', s.country, [['', 'All countries'], ...model.countries])}
    ${select('frequency', 'Report frequency', s.frequency, [
      ['quarter', 'Quarterly'],
      ['month', 'Monthly'],
    ])}
    ${select('channel', 'Portfolio channel', s.channel, [['', 'All channels'], ...model.channels])}
    <div class="field month"><span>Reporting period</span><b>${dateLabel(s.ym)}</b></div>
    ${button('import', 'Sources' + (warningCount ? ' · ' + warningCount + ' alerts' : ''), 'adjust', 'textbtn')}</section>
    ${sourceKey()}
    <div class="ribbon">${active.length < 3 || s.channel ? '<b>In use</b> · ' + (inScope.map((k) => sourceNames[k]).join(' · ') || 'No active sources') + ' · ' : ''}${active.length} of ${Object.keys(model.books).length} loaded sources enabled.
    ${notices.join(' ')} ${model.books.supplement && !s.supplement ? '<button data-act="import">Review country supplement</button>' : ''}</div>`;
}
function render() {
  const [title, , desc] = pages[s.page];
  const loaded = hasSources();
  view = reportView(model, s);
  const report = s.page === 6 ? exportReport() : view.page(s.page) + (loaded ? commentary(s.page) : '');
  workspace.innerHTML = `<aside>
    <div class="brand"><svg width="33" height="33" viewBox="0 0 36 36" fill="none"><rect width="36" height="36" rx="10" fill="#1CB9A4"/><path d="M8 25V14l5-4v15zm8 0V8h5v17zm8 0V16l5-4v13z" fill="white"/></svg><div>Claims review<span>Reporting workspace</span></div></div>
    <nav><p class="label">Report sections</p>
      ${pages.map(([name, glyph], i) => `${i === 6 ? '<hr>' : ''}<button data-page="${i}" ${!loaded && i === 6 ? 'disabled' : ''} ${s.page === i ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${name}</span></button>`).join('')}
      <p class="label">Workspace</p>
      <button data-act="import">${icon('database')}<span>Data sources</span><small>${Object.keys(model.books).length}/3</small></button>
      <button data-act="notes" ${loaded ? '' : 'disabled'}>${icon('edit')}<span>Report notes</span></button>
    </nav><div class="privacy">${icon('lock')}<div>Local processing<span>Files stay on this device</span></div></div>
  </aside><button aria-label="Close navigation" data-act="menu" class="scrim"></button>
  <div class="shell"><header>${button('menu', 'Menu', 'menu', 'menu')}
    <div class="crumb">${loaded ? `${icon('calendar')}${dateLabel(s.ym)} <span>/</span> ${e(s.country || 'All countries')}` : icon('database') + 'New report'}</div>
    <div class="actions"><span class="badge ${loaded ? '' : 'idle'}">${status()}</span>${button('import', 'Import Excel', 'import', 'primary')}</div>
  </header>
  <main><div class="heading"><div><div class="eyebrow">${s.page === 6 ? 'Management output' : 'Report &nbsp; / &nbsp; 0' + (s.page + 1)}</div><h1>${title}</h1><p>${desc}</p></div>
    <div class="actions">${!loaded ? '' : s.page === 6 ? button('notes', 'Report notes', 'edit') : button('comment', 'Commentary', 'edit') + button('export', 'Export', 'download')}</div>
  </div>
    ${sourceControls()}
    ${report}
    ${loaded ? `<footer>${e(dateLabel(s.ym))} · USD · Select a figure for source rows or an underlined dash for missing data. <span>Δ = change vs comparator · pp = percentage points</span></footer>` : ''}
  </main></div>`;
}
function go(page) {
  s.page = page;
  workspace.classList.remove('open');
  render();
  window.scrollTo(0, 0);
}
function toast(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 3500);
}
function modal(title, html, wide = false) {
  workspace.classList.remove('open');
  drawer.className = wide ? 'wide' : '';
  drawer.innerHTML = `<div class="modalhead"><h2 id="drawer-title">${e(title)}</h2><button data-act="close" aria-label="Close dialog">${icon('cross')}</button></div>${html}`;
  if (!drawer.open) drawer.showModal();
  drawer.scrollTop = 0;
}
function importDialog(error = '') {
  const { books } = draft;
  let mismatch = '';
  const known = unique([books.portfolio?.month, books.supplement?.month]);
  if (known.length > 1) mismatch = 'Portfolio months differ. Replace or remove one of the exports.';
  const cards = sourceOrder
    .map((kind) => {
      const b = books[kind];
      const line = b
        ? `${e(bookLabel(b))} · ${n(b.rows.length)} rows · ${b.month ? dateLabel(b.month) : 'Month not supplied'}`
        : {
            portfolio: 'Export · country and channel',
            supplement: 'Export · country-level metrics',
            movements: 'Extract · Gross incurred movements by month',
          }[kind];
      return `<div class="book">${b ? sourceMark(kind, b) : icon('file')}<div><b>${sourceNames[kind]}</b><p>${line}</p>
      ${b ? b.warnings.map((w) => info(w, 'amber')).join('') : ''}</div>
      ${b ? `<button aria-label="Remove ${sourceNames[kind]}" data-remove="${kind}">${icon('cross')}</button>` : ''}</div>`;
    })
    .join('');
  modal(
    'Data sources',
    `<div class="modalbody">
    <p>Choose one to three Excel workbooks. We identify the sources by their columns. All processing happens here in your browser.</p>
    <label class="drop" id="drop">${icon('import')}<b>${loading ? 'Reading workbooks…' : 'Choose files or drop them here'}</b>
    <span>Unencrypted .xlsx · max 32 MB each</span><input type="file" id="files" accept=".xlsx" multiple aria-label="Choose Excel workbooks" ${loading ? 'disabled' : ''}></label>
    ${error || mismatch ? info(error || mismatch, 'amber') : ''}
    ${draft.fresh && Object.keys(books).length < 3 ? info('New report. Previously applied files have been removed from this selection. Add any remaining files before applying.') : ''}
    <div class="booklist">${cards}</div>
    ${dateInput('month', 'Reporting month', draft.ym, known.length ? 'disabled' : '')}
    ${!known.length && Object.keys(books).length ? info('Check the reporting month. The latest movement date is only a suggestion.') : ''}
    ${books.movements && draft.ym && unique(books.movements.rows.map((r) => r.month)).at(-1) !== draft.ym ? info('Latest movement month differs from the reporting month. The charts stop at the reporting month.', 'amber') : ''}
    ${books.supplement ? `<label class="toggle"><input type="checkbox" id="enable" ${draft.enable ? 'checked' : ''}> Use country supplement · enabled on import · may contain synthetic data</label>` : ''}
    <details><summary>Calculation and source rules</summary>
    <p>Channel values are summed only for additive metrics. Country ratios and averages require the supplement or an explicit channel. P marks Portfolio extract values, S marks Country supplement values and M marks Large movements. Select a change to see both inputs. ! marks conflicting totals or incomplete channel coverage. Subtotals show the number of countries with rows. Changes are hidden for incomplete or different populations. Select a figure for its source rows and missing countries or channels.</p>
    <p>Gross figures use signed Incurred Movement. Positive rows are adverse and negative rows are favourable. Only threshold checks use absolute amounts. Report mode uses $500k for Motor, Marine, Aerospace and Specialty. Excel mode keeps all available rows for these groups.</p>
    <p>Blank values stay missing. Pivot sheets and Detail tabs are ignored. The reader does not refresh connections. Save updated source values before importing.</p></details>
    ${notes.size && draft.changed ? info('Replacing the report clears notes in memory. Download your current notes first.', 'amber') : ''}
    </div><div class="modalfoot">
    ${hasSources() ? button('clear', 'Clear report', '', 'textbtn') : '<span></span>'}
    <button class="btn primary" data-act="apply" ${mismatch || !Object.keys(books).length || loading ? 'disabled' : ''}>Apply sources ${icon('right')}</button></div>`,
  );
}
function openImport() {
  draft = { books: { ...model.books }, enable: s.supplement, ym: s.ym, changed: false };
  importDialog();
}
async function readFiles(files) {
  if (loading || !files?.length) return;
  if (files.length > 3) return importDialog('Choose at most three workbooks at once.');
  const request = draft;
  loading = true;
  importDialog();
  let error = '';
  try {
    const batch = {};
    for (const file of files) {
      const book = await parseWorkbook(file);
      if (batch[book.kind])
        throw new Error(
          'Two files match the same source. Choose only one ' + sourceNames[book.kind] + '.',
        );
      batch[book.kind] = book;
    }
    // Replacing a workbook in an applied report starts a fresh snapshot.
    // Adding a missing source still works one file at a time.
    const fresh = !request.changed && Object.keys(batch).some((k) => request.books[k]);
    const next = { ...(fresh ? {} : request.books), ...batch };
    const ym = reportMonth(next) || unique((next.movements?.rows || []).map((r) => r.month)).at(-1) || '';
    Object.assign(request, {
      books: next,
      ym,
      changed: true,
      // A newly selected supplement is active regardless of import order.
      // Preserve an explicit opt-out when adding a different source.
      enable: !!next.supplement && (!!batch.supplement || request.enable),
      fresh,
    });
  } catch (err) {
    error = 'Import cancelled. ' + err.message;
  } finally {
    loading = false;
    if (draft && drawer.open && $('#files')) importDialog(request === draft ? error : '');
  }
}
function applyBooks() {
  const ym = documentMonth();
  if (!validMonth(ym)) return importDialog('Choose a reporting month to continue.');
  if (draft.changed || ym !== s.ym) {
    if (notes.size && !confirm('Replace the report and clear its notes from this tab?')) return;
    start(draft.books, ym, !!draft.enable);
  } else {
    s.supplement = !!draft.enable;
    if (!s.supplement) s.mix = 'channels';
    render();
  }
  drawer.close();
  window.scrollTo(0, 0);
}

function sourceDetails({ metric, caption, result, extra, comparison }) {
  const gross = ['incurredmovements', 'grossincurredmovements'].includes(normalize(metric));
  const title = gross ? 'Incurred movements (Gross)' : metric;
  const context = '<p>' + e([caption, s.country || 'All countries', extra?.channel || channel(), extra?.lob]
    .filter(Boolean).join(' · ')) + '</p>';
  if (!result.rows.length) {
    return modal(title, `<div class="modalbody">${context}${info(result.reason, 'amber')}
      ${button('import', 'Review data sources', 'database')}</div>`);
  }
  const block = (data) => {
    const book = model.books[data.source];
    const columns = ['Excel cell', 'Country', 'Channel', 'LoB', 'Stored value'];
    const rows = data.rows.map(
      (r) =>
        `<tr><th>${e(cellLabel(book, r.row))}</th><td>${e(r.country)}</td><td>${e(r.channel || 'All')}</td><td>${e(r.lob || '—')}</td><td>${e(String(r.value))}</td></tr>`,
    );
    const amount = n(data.value ?? data.subtotal, 10);
    const label = data.subtotal != null
      ? `Subtotal · ${data.covered}/${data.expected} countries`
      : rows.length > 1 ? 'Sum of available rows' : 'Stored figure';
    const coverage = data.missingCountries?.length
      ? info(data.reason + ' Missing countries are excluded. The full total and change are unavailable.', 'amber') : '';
    const gaps = data.missingChannels.map(({ country, missing }) => country + ' (' + missing.join(', ') + ')');
    const channels = gaps.length
      ? info('Channels without a row for this selection — ' + gaps.join(' · ') + '. Only available rows are included.', 'amber') : '';
    return `<h3>${sourceMark(data.source, book)} ${sourceNames[data.source]} · ${e(bookLabel(book))}</h3>
      <p>${e(data.rows[0].metric)} · ${label} · <b>${amount}</b></p>${coverage}${channels}${table(columns, rows, 'detail')}`;
  };
  const showValue = (data) => block(data) + (data.alternative ?
    info('The country supplement differs. The report uses the channel export for this figure.', 'amber') +
    block(data.alternative) : '');
  if (comparison) {
    const { prior, currentPeriod, priorPeriod, formula } = comparison;
    return modal(title + ' · Change', `<div class="modalbody">${context}
      ${info(formula)}<h3>${e(currentPeriod)}</h3>${showValue(result)}
      <h3>${e(priorPeriod)}</h3>${showValue(prior)}</div>`, true);
  }
  modal(title, `<div class="modalbody">${context}${showValue(result)}</div>`, true);
}
function movementDetails(detail, offset = 0) {
  const { title, rows } = detail;
  const book = model.books.movements;
  const totals = summarize(rows);
  const cells = rows.slice(offset, offset + 100).map((r) => {
    const { million, fiveMillion } = flags(r.amount);
    const data = [
      r.insured,
      r.claim,
      r.country,
      r.group,
      r.unit,
      r.year,
      r.bulk,
      r.edi,
      r.lead,
      r.tpa,
      million ? 'Y' : 'N',
      fiveMillion ? 'Y' : 'N',
    ];
    return `<tr><td>${e(cellLabel(book, r.row))}</td><td>${r.month}</td><td class="${r.amount > 0 ? 'red' : r.amount < 0 ? 'green' : ''}">${n(r.amount, 12, 2)}</td>${data.map((x) => `<td>${e(x || '—')}</td>`).join('')}</tr>`;
  });
  detailState = { detail, offset };
  modal(
    title,
    `<div class="modalbody"><p>${sourceMark('movements', book)} ${e(bookLabel(book))} · ${n(totals.count)} ${totals.count === 1 ? 'row' : 'rows'} · ${n(totals.adverse)} adverse · ${n(totals.favourable)} favourable</p>
    <h3>Incurred movement (Gross) &nbsp; USD ${n(totals.amount, 10, 2)}</h3>
    ${table(['Excel cell', 'Month', 'Gross USD', 'Insured', 'Claim number', 'Country', 'UW group', 'Unit', 'Year', 'Bulk', 'EDI', 'Lead', 'TPA', '$1m+', '$5m+'], cells, 'detail')}
    <div class="end">${offset > 0 ? button('prev', 'Previous') : '<span></span>'} <small>${offset + 1}–${offset + cells.length} of ${rows.length}</small> ${offset + cells.length < rows.length ? button('next', 'Next') : ''}</div>
    </div>`,
    true,
  );
}
function notesDialog(error = '') {
  modal(
    'Report notes',
    `<div class="modalbody"><p>Notes follow the selected month, filters and report section. Save a local copy to carry notes into another session.</p>
    ${error ? info(error, 'amber') : ''}
    <div class="booklist">${pages
      .slice(0, 6)
      .map(
        ([t], id) =>
          `<div class="book">${icon('edit')}<div><b>${t}</b><p class="text">${e(notes.get(key(id)) || 'No commentary for this selection.')}</p></div></div>`,
      )
      .join('')}</div>
    <p>${n(notes.size)} notes across selections. A matching previous cycle will appear as a read-only reference. The JSON file can contain sensitive commentary.</p>
    <label class="btn outline">${icon('import')}Load notes<input id="note-file" type="file" accept=".json" hidden></label>
    ${button('save', 'Download notes', 'download', 'primary')}</div>`,
  );
}
function saveNotes() {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ version: 1, demo: false, notes: [...notes] }, null, 2)], {
      type: 'application/json',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'claims-notes-' + s.ym + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function loadNotes(file) {
  if (!file) return;
  try {
    if (file.size > 2e6) throw new Error('Notes file exceeds 2 MB.');
    const data = JSON.parse(await file.text());
    if (data.version !== 1 || data.demo !== false || !Array.isArray(data.notes))
      throw new Error('Choose a notes file matching this report mode.');
    const next = new Map(notes);
    let overlap = 0;
    for (const [id, text] of data.notes) {
      if (
        typeof text !== 'string' ||
        text.length > 5000 ||
        typeof id !== 'string' ||
        !Array.isArray(JSON.parse(id))
      )
        throw new Error('Invalid note.');
      if (next.has(id)) overlap++;
      next.set(id, text);
    }
    if (overlap && !confirm('Replace ' + overlap + ' matching notes?')) return;
    notes = next;
    render();
    notesDialog();
  } catch (err) {
    notesDialog(err.message);
  }
}
function chartClick(g) {
  const { group, month } = g.dataset;
  const rows = view.movementRows.filter((r) => r.group === group && r.month === month);
  if (rows.length) movementDetails({ rows, title: group + ' · ' + dateLabel(month) });
}
const actions = {
  menu: () => workspace.classList.toggle('open'),
  import: openImport,
  close: () => drawer.close(),
  clear: () => {
    if (loading || !confirm(notes.size
      ? 'Clear all workbooks and notes from this tab? Download your notes first if needed.'
      : 'Clear all workbooks from this tab? The original files will stay on your device.')) return;
    drawer.close();
    start();
    window.scrollTo(0, 0);
  },
  apply: applyBooks,
  comment: () => {
    $('textarea').focus();
    $('#commentary').scrollIntoView({ behavior: 'smooth' });
  },
  export: () => go(6),
  print: () => window.print(),
  notes: () => notesDialog(),
  save: saveNotes,
  prev: () => movementDetails(detailState.detail, detailState.offset - 100),
  next: () => movementDetails(detailState.detail, detailState.offset + 100),
};
document.addEventListener('click', (event) => {
  const hit = event.target.closest('[data-group][data-month]');
  if (hit) return chartClick(hit);
  const btn = event.target.closest('button');
  if (!btn) return;
  const { act, page, band, remove, ref, gap } = btn.dataset;
  if (gap != null) return sourceDetails(view.refs[Number(gap)]);
  if (act) return actions[act]();
  if (page != null) return go(Number(page));
  if (band) {
    s.band = band;
    render();
  }
  if (ref != null) {
    const item = view.refs[Number(ref)];
    return item.rows ? movementDetails(item) : sourceDetails(item);
  }
  if (remove && !loading) {
    delete draft.books[remove];
    draft.changed = true;
    draft.ym =
      reportMonth(draft.books) ||
      unique((draft.books.movements?.rows || []).map((r) => r.month)).at(-1) ||
      '';
    if (remove === 'supplement') draft.enable = false;
    importDialog();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') workspace.classList.remove('open');
  const hit = event.target.closest('[data-group][data-month]');
  if (hit && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    chartClick(hit);
  }
});
document.addEventListener('input', (event) => {
  const el = event.target;
  if (el.matches('textarea')) {
    const id = key(s.page);
    if (el.value.trim()) notes.set(id, el.value);
    else notes.delete(id);
    $('#saved').textContent = el.value.trim() ? 'Saved in this tab' : 'No note saved';
  }
});
document.addEventListener('change', (event) => {
  const el = event.target;
  if (el.id === 'files') return readFiles(Array.from(el.files));
  if (el.id === 'note-file') return loadNotes(el.files[0]);
  if (el.id === 'enable') {
    draft.enable = el.checked;
    return;
  }
  if (el.id === 'month') {
    draft.ym = documentMonth();
    return;
  }
  if (Object.hasOwn(s, el.id)) {
    const opened = $('.movement-controls details')?.open;
    s[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.id === 'channel' && s.channel) s.mix = 'channels';
    render();
    if (opened && $('.movement-controls details')) $('.movement-controls details').open = true;
    $('#' + el.id)?.focus({ preventScroll: true });
  }
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (event) => {
  event.preventDefault();
  if (!event.dataTransfer.files.length) return;
  if (!drawer.open) openImport();
  if ($('#files')) readFiles(Array.from(event.dataTransfer.files));
});
drawer.addEventListener('close', () => {
  drawer.innerHTML = '';
  draft = null;
  detailState = null;
});
window.addEventListener('beforeprint', () => {
  if (s.page !== 6) toast('Use Export report to include every section.');
});
start();
