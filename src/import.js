import { unzipSync } from 'fflate';

// Only open the XML parts needed for these exports. Do not load pivots, drill-through
// sheets, macros, external references or Power BI connections.
const MB = 1024 * 1024;
const text = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const key = (value) =>
  text(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const elements = (node, tag) => node.getElementsByTagNameNS('*', tag);

function extractParts(bytes, names, limit) {
  let used = 0;
  const seen = new Set();
  try {
    return unzipSync(bytes, {
      filter({ name, originalSize, size }) {
        if (!names.has(name)) return false;
        if (seen.has(name)) throw new Error('Duplicate workbook component.');
        seen.add(name);
        used += Math.max(originalSize, size);
        if (used > limit) throw new Error('Workbook XML exceeds the offline import limit.');
        return true;
      },
    });
  } catch (error) {
    if (error.code == null) throw error;
    throw new Error('Cannot read this workbook. Save an unencrypted .xlsx copy and try again.');
  }
}

function xml(parts, name) {
  if (!Object.hasOwn(parts, name)) throw new Error('Missing workbook component ' + name);
  const source = new TextDecoder('utf-8', { fatal: true }).decode(parts[name]);
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) {
    throw new Error('Unsupported XML declaration in workbook.');
  }
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (elements(doc, 'parsererror').length) throw new Error('Invalid workbook XML in ' + name);
  return doc;
}

function sheetPaths(bytes) {
  const workbook = 'xl/workbook.xml',
    rels = 'xl/_rels/workbook.xml.rels';
  const parts = extractParts(bytes, new Set([workbook, rels]), 2 * MB);
  const targets = new Map();
  for (const rel of elements(xml(parts, rels), 'Relationship')) {
    if (rel.getAttribute('TargetMode') === 'External') continue;
    const target = rel.getAttribute('Target') || '';
    // Both relative and package-absolute targets occur in desktop Excel exports.
    const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    if (/^xl\/worksheets\/[^/]+\.xml$/.test(path)) targets.set(rel.getAttribute('Id'), path);
  }
  const selected = new Map();
  for (const sheet of elements(xml(parts, workbook), 'sheet')) {
    const label = sheet.getAttribute('name');
    const name = text(label).toLowerCase();
    if (!['extract', 'export', 'export details'].includes(name)) continue;
    const id = Array.from(sheet.attributes).find((attr) => attr.localName === 'id')?.value;
    if (!targets.has(id)) throw new Error('Missing local worksheet for ' + name);
    selected.set(name, { label, path: targets.get(id) });
  }
  if (selected.has('extract') && selected.has('export')) {
    throw new Error('Both Export and Extract found. Use one source table per workbook.');
  }
  if (!selected.has('extract') && !selected.has('export')) {
    throw new Error('Expected an Extract or Export worksheet.');
  }
  return selected;
}

function richText(node) {
  const first = node.firstElementChild;
  if (first?.localName === 't') return first.textContent;
  return Array.from(elements(node, 't'))
    .filter((part) => part.parentNode.localName !== 'rPh')
    .map((part) => part.textContent)
    .join('');
}

function cellValue(cell, strings) {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') return cell.firstElementChild ? richText(cell.firstElementChild) : null;
  // <v> is Excel's stored result. Never evaluate <f> or fall back to zero.
  const first = cell.firstElementChild;
  const val = first?.localName === 'v' ? first.textContent : elements(cell, 'v')[0]?.textContent;
  if (val == null || val === '' || type === 'e' || type === 'b') return null;
  if (type === 's') {
    if (!/^\d+$/.test(val) || strings[val] == null) throw new Error('Invalid shared string reference.');
    return strings[val];
  }
  return !type || type === 'n' ? Number(val) : val;
}

function* readRows(doc, strings) {
  const data = elements(doc, 'sheetData')[0];
  if (!data) throw new Error('No worksheet data found.');
  let row = 0;
  // Traverse element siblings once. Repeated lookups in a live HTMLCollection
  // become expensive on the full country × channel × period export.
  for (let node = data.firstElementChild; node; node = node.nextElementSibling) {
    if (node.localName !== 'row') continue;
    row = Number(node.getAttribute('r')) || row + 1;
    const values = [];
    for (let cell = node.firstElementChild; cell; cell = cell.nextElementSibling) {
      if (cell.localName !== 'c') continue;
      const ref = cell.getAttribute('r')?.match(/^[A-Z]{1,3}/)?.[0];
      let col = 0;
      if (ref) {
        for (const letter of ref) col = col * 26 + letter.charCodeAt(0) - 64;
      } else col = values.length + 1;
      if (col <= 256) values[col - 1] = cellValue(cell, strings);
    }
    if (values.some((v) => text(v) !== '')) yield { row, values };
  }
}

const fields = {
  metric: ['Type of Claim', 'Metric'],
  country: ['Bu-Region Country', 'Country'],
  channel: ['Claim Processing Channel Description', 'Processing Channel'],
  period: ['Period_Definition'],
  value: ['All Metrics'],
  lob: ['Line of Business', 'LoB'],
  insured: ['Insured'],
  year: ['Pol UW Yr', 'Pol UW Year', 'Policy UW Year'],
  unit: ['UW Unit'],
  group: ['UW Group'],
  month: ['Movement Month'],
  claim: ['Claim Number'],
  amount: ['Incurred Movement'],
  bulk: ['Bulk/Bordereaux Indicator', 'Bulk/Bordereaux Ind', 'Bulk/BDX'],
  edi: ['EDI Grp Descr', 'EDI Group Description'],
  lead: ['Lead Follow'],
  tpa: ['TPA Handled Indicator'],
  plob: ['PLOB'],
};
const fieldNames = new Map(
  Object.entries(fields).flatMap(([field, aliases]) => aliases.map((alias) => [key(alias), field])),
);
const periods = new Map(
  [
    'Current Month',
    'Prior 12 Month Avg',
    'Current QTD',
    'Prior 4 Qtr Avg',
    'Current YTD',
    'Prior YTD',
  ].map((period) => [key(period), period]),
);

function header(values, movement) {
  const indices = {};
  const duplicates = new Set();
  values.forEach((label, index) => {
    const normalized = text(label).replace(/^.*\[([^\]]+)\]$/, '$1');
    const field = fieldNames.get(key(normalized));
    if (!field) return;
    if (field in indices) duplicates.add(field);
    indices[field] = index;
  });
  const required = movement
    ? ['country', 'month', 'group', 'amount', 'bulk']
    : ['country', 'metric', 'period', 'value'];
  if (required.filter((field) => field in indices).length < 2) return null;
  if (duplicates.size) throw new Error('Ambiguous column names for ' + [...duplicates].join(', '));
  const missing = required.filter((field) => !(field in indices));
  // A Power BI channel export without its channel key must not become a country total.
  if (
    !movement &&
    !('channel' in indices) &&
    values.some((v) => /Portfolio Sorting Table\[ID\]/i.test(v))
  ) {
    missing.push('channel');
  }
  if (missing.length)
    throw new Error('Missing required columns — ' + missing.map((f) => fields[f][0]).join(', '));
  return indices;
}

export function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let raw = text(value).replace(/−/g, '-');
  const negative = /^\(.*\)$/.test(raw);
  if (negative) raw = raw.slice(1, -1).trim();
  const percent = raw.endsWith('%');
  if (percent) raw = raw.slice(0, -1).trim();
  raw = raw.replace(/^([+-]?)\$\s*/, '$1');
  if (negative && /^[+-]/.test(raw)) return null;
  if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(raw)) return null;
  // Shift decimal places before converting so text "90.8%" and numeric 0.908
  // produce the same value when checking for duplicate metrics.
  const [mantissa, exp = '0'] = raw.replaceAll(',', '').split(/e/i);
  const number = Number(mantissa + 'e' + (Number(exp) - (percent ? 2 : 0)));
  return Number.isFinite(number) ? number * (negative ? -1 : 1) : null;
}

function reportMonth(value) {
  const match = text(value).match(
    /Rep[_ ]Month[_ ]Key(?:[_ ]MMMYYYY)?\s*(?:is|=|:)\s*([a-z]+)\s*[- ]\s*(20\d{2})/i,
  );
  if (!match) return null;
  const idx = 'jan feb mar apr may jun jul aug sep oct nov dec'
    .split(' ')
    .indexOf(match[1].slice(0, 3).toLowerCase());
  return idx < 0 ? null : match[2] + String(idx + 1).padStart(2, '0');
}

function movementRow(get) {
  const amount = parseNumber(get('amount'));
  const month = get('month').replace(/^(\d{4})[-/](\d{1,2})$/, (_, y, m) => y + m.padStart(2, '0'));
  const bulk = { yes: 'Yes', y: 'Yes', no: 'No', n: 'No' }[get('bulk').toLowerCase()];
  if (
    amount == null ||
    get('amount').includes('%') ||
    !/^(?:19|20)\d\d(0[1-9]|1[0-2])$/.test(month) ||
    !['Yes', 'No'].includes(bulk) ||
    !get('group')
  )
    return null;
  return {
    amount,
    month,
    bulk,
    group: get('group'),
    insured: get('insured'),
    year: get('year'),
    unit: get('unit'),
    claim: get('claim'),
    edi: get('edi'),
    lead: get('lead'),
    tpa: get('tpa'),
    plob: get('plob'),
  };
}

function columnLetters(index) {
  let letters = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

export function parseRows(records, sheet, name, metadata = [], sheetLabel) {
  const movement = sheet === 'extract';
  const rows = [],
    warnings = [],
    examples = [];
  const months = new Set(),
    seen = new Map();
  let indices,
    kind,
    skipped = 0,
    repeated = 0;
  function addMonth(values) {
    const month = reportMonth(values.join(' '));
    if (month) months.add(month);
  }
  for (const { values } of metadata) addMonth(values);
  for (const { row, values } of records) {
    if (/^applied filters\s*:/i.test(text(values[0]))) {
      addMonth(values);
      continue;
    }
    if (!indices) {
      if (row > 50) break;
      indices = header(values, movement);
      if (!indices) continue;
      kind = movement ? 'movements' : 'channel' in indices ? 'portfolio' : 'supplement';
      if (movement) {
        const missing = ['claim', 'insured', 'year', 'unit', 'edi', 'lead', 'tpa', 'plob'].filter(
          (k) => !(k in indices),
        );
        if (missing.length)
          warnings.push('Optional columns unavailable — ' + missing.map((k) => fields[k][0]).join(', '));
      }
      continue;
    }

    const get = (field) => text(values[indices[field]]);
    const country = get('country');
    const metric = get('metric');
    if (/^(?:grand )?total$/i.test(metric) || /^(?:grand )?total$/i.test(country)) continue;
    let record;
    if (movement) {
      record = movementRow(get);
    } else {
      const period = periods.get(key(get('period')));
      const channel = kind === 'portfolio' ? get('channel') : null;
      const value = parseNumber(values[indices.value]);
      const lob = get('lob');
      if (metric && period && channel !== '' && value != null && country) {
        const identity = JSON.stringify([country, channel, lob, metric, period]);
        const existing = seen.get(identity);
        if (existing) {
          if (existing.value !== value)
            throw new Error(
              'Conflicting values for the same metric and filters in Export rows ' +
                existing.row +
                ' and ' +
                row +
                '.',
            );
          repeated++;
          continue;
        }
        seen.set(identity, { value, row });
        record = { metric, channel, period, value, ...(lob ? { lob } : {}) };
      }
    }
    if (!country || !record) {
      skipped++;
      if (examples.length < 4) examples.push(row);
      continue;
    }
    rows.push({ row, country, ...record });
  }
  if (!indices) throw new Error('Could not find the expected column names in the first 50 rows.');
  if (!rows.length)
    throw new Error('No usable rows. Check the fields, month format and saved Excel values.');
  if (months.size > 1) throw new Error('Conflicting report months in export metadata.');
  if (skipped)
    warnings.push(
      skipped +
        ' rows with missing or invalid fields or values skipped. Check rows ' +
        examples.join(', ') +
        '.',
    );
  if (repeated) warnings.push(repeated + ' repeated metric rows ignored.');
  return {
    kind,
    rows,
    name,
    sheet: sheetLabel ?? (movement ? 'Extract' : 'Export'),
    valueColumn: columnLetters(movement ? indices.amount : indices.value),
    month: [...months][0] ?? null,
    warnings,
    skipped: skipped + repeated,
  };
}

export async function parseWorkbook(file) {
  if (file.size > 32 * MB) throw new Error('Workbook exceeds the 32 MB offline import limit.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 80 || bytes[1] !== 75) throw new Error('Expected an unencrypted .xlsx file.');
  const sheets = sheetPaths(bytes);
  const primary = sheets.has('extract') ? 'extract' : 'export';
  const shared = 'xl/sharedStrings.xml';
  const paths = Array.from(sheets.values(), (sheet) => sheet.path);
  const parts = extractParts(bytes, new Set([...paths, shared]), 48 * MB);
  const strings = parts[shared] ? Array.from(elements(xml(parts, shared), 'si'), richText) : [];
  const records = (sheet) => readRows(xml(parts, sheets.get(sheet).path), strings);
  const metadata = sheets.has('export details') ? records('export details') : [];
  return parseRows(records(primary), primary, file.name, metadata, sheets.get(primary).label);
}
