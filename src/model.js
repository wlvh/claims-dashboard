// The period values in the exports are already computed. They are never added
// across time, and a quarter average is never used as the previous quarter.
export const periods = {
  ytd: 'Current YTD',
  prior: 'Prior YTD',
  quarter: 'Current QTD',
  qavg: 'Prior 4 Qtr Avg',
  month: 'Current Month',
  mavg: 'Prior 12 Month Avg',
};

export function normalize(metric) {
  return metric
    .toLowerCase()
    .replace(/≥/g, '>=')
    .replace(/→/g, '->')
    .replace(/[^a-z0-9%$#<>=]/g, '');
}

export function unit(metric) {
  if (/%|ratio|reserve to settlement/i.test(metric)) return 'rate';
  if (/^age to/i.test(metric)) return 'days';
  if (/^avg closed/i.test(metric)) return 'average';
  if (
    /movement|development|reserves|receivables|recovery|fraud \(|net (?:and|&) treaty|ceded/i.test(metric)
  )
    return 'money';
  return 'count';
}

// Only these measures can be added across mutually exclusive dimensions.
// Unknown measures remain available for single-row inspection.
const additive = new Set(
  [
    'Open Count',
    'Closing Count',
    'New Count',
    'Reopen Count',
    'Open Red',
    'Open Amber',
    'New Reds',
    'New Ambers',
    'Amber >90 days last reviewed',
    'Red >90 days last reviewed',
    '3/4 Coded Claims (>90 days)',
    'ALAE Legal Movements',
    'ALAE Movements',
    'ALAE Non-Legal Movements',
    'Declinatures Count',
    'Fraud ($)',
    'Fraud Identified',
    'Incurred Movements',
    'Indemnity Movements',
    'Receivables Paid',
    'Recovery (Incurred)',
    'Static Claims #',
    'Static OS Reserves $',
    'Zero Reserved Claims (>180 days)',
    'Zero Reserved Claims (>90 days)',
    'Movements >=$5m',
    'Movements <$5m',
    'Current-year development',
    'Prior-year development',
    'Net and Treaty',
    'Ceded CAP/FAC',
    'Amber -> Red',
    'Green -> Amber',
    'Green -> Red',
    'Unchanged G/A/R',
    'PC - EDI',
    'PC - ESS',
    'PC - Onshore',
    'PC - TPA Direct',
    'HM - Bulk/Bdx',
    'HM - EDI',
    'HM - ESS Handled',
    'HM - Onshore Follow',
    'HM - Onshore Lead',
    'HM - TPA',
    'Gross Incurred Movements',
  ].map(normalize),
);

export const unique = (values) => [...new Set(values.filter(Boolean))].sort();
export function shiftMonth(ym, n) {
  const index = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(4)) - 1 + n;
  return String(Math.floor(index / 12)) + String((index % 12) + 1).padStart(2, '0');
}
export function quarterStart(ym) {
  return shiftMonth(ym, -((Number(ym.slice(4)) - 1) % 3));
}
export function dateLabel(ym) {
  return ym
    ? 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[Number(ym.slice(-2)) - 1] +
        ' ' +
        ym.slice(0, 4)
    : 'Unknown';
}
export const absent = (reason) => ({ value: null, source: '', rows: [], reason });

function indexRows(rows) {
  const index = new Map();
  for (const row of rows) {
    const k = normalize(row.metric) + '|' + row.period;
    if (!index.has(k)) index.set(k, []);
    index.get(k).push(row);
  }
  return index;
}

export function reportMonth(books) {
  const sourceMonths = unique([books.portfolio?.month, books.supplement?.month]);
  if (sourceMonths.length > 1)
    throw new Error(
      'The two portfolio exports refer to different reporting months. Replace one of them.',
    );
  return sourceMonths[0] || books.movements?.month || null;
}

export function buildModel(books) {
  const primary = books.portfolio?.rows || [];
  const extra = books.supplement?.rows || [];
  const movements = books.movements?.rows || [];
  const main = indexRows(primary),
    supp = indexRows(extra);
  const all = [...primary, ...extra];
  const countries = unique([...all, ...movements].map((r) => r.country));
  const portfolioCountries = unique(primary.map((r) => r.country));
  const supplementCountries = unique(extra.map((r) => r.country));
  const channels = unique(primary.map((r) => r.channel));
  const lines = unique(all.map((r) => r.lob));
  const metrics = unique(all.map((r) => r.metric));
  const months = unique(movements.map((r) => r.month));
  const month = reportMonth(books);
  const channelsByCountry = new Map();
  for (const row of primary) {
    if (!channelsByCountry.has(row.country)) channelsByCountry.set(row.country, new Set());
    channelsByCountry.get(row.country).add(row.channel);
  }
  function get(metric, period, { country = '', channel = '', lob = '', supplement = false } = {}) {
    const m = normalize(metric);
    const id = m + '|' + period;
    function matching(index) {
      const candidates = (index.get(id) || []).filter(
        (r) => (!country || r.country === country) && (!channel || r.channel === channel),
      );
      if (lob) return candidates.filter((r) => r.lob === lob);
      // Prefer explicit all-lines figures, never add a total and a line split.
      const totals = candidates.filter((r) => !r.lob || /^all( lines)?$/i.test(r.lob));
      return totals.length ? totals : candidates;
    }
    const a = matching(main);
    const b = supplement && !channel ? matching(supp) : [];
    const sumOk = additive.has(m);
    const locations = country
      ? [country]
      : supplement
        ? unique([...portfolioCountries, ...supplementCountries])
        : portfolioCountries;
    function calculate(rows, source) {
      if (!rows.length) return null;
      if (!sumOk && (rows.length > 1 || (source === 'portfolio' && !channel))) return null;
      if (locations.length > new Set(rows.map((r) => r.country)).size) return null;
      const partial =
        source === 'portfolio' &&
        !channel &&
        locations.some((c) => {
          const selected = rows.filter((r) => r.country === c);
          return new Set(selected.map((r) => r.channel)).size < (channelsByCountry.get(c)?.size || 0);
        });
      return { value: rows.reduce((n, r) => n + r.value, 0), source, rows, partial };
    }
    const p = calculate(a, 'portfolio'),
      s = calculate(b, 'supplement');
    if (p && s && Math.abs(p.value - s.value) > Math.max(0.000001, Math.abs(p.value) * 1e-9)) {
      return { ...p, alternative: s };
    }
    if (p || s) return p || s;
    if (!sumOk && (a.length || b.length))
      return absent(
        'Needs an aggregate value or the underlying weights. Select one country and channel, or enable its country supplement.',
      );
    if (a.length || b.length)
      return absent('Coverage is incomplete across countries. Select one country.');
    return absent('No source row for these filters and this period.');
  }
  return {
    books,
    get,
    countries,
    portfolioCountries,
    supplementCountries,
    channels,
    lines,
    metrics,
    movements,
    months,
    month,
  };
}

export function change(a, b, type) {
  if (a == null || b == null) return null;
  if (type === 'rate') return (a - b) * 100;
  if (b === 0) return null;
  return ((a - b) / Math.abs(b)) * 100;
}

// Avoid comparing a partial sum with a full period, or switching sources
// between the current figure and the comparator without any indication.
export function comparable(a, b) {
  if (a.value == null || b.value == null || a.partial || b.partial || a.source !== b.source) return false;
  const keys = (rows) =>
    JSON.stringify(rows.map((r) => JSON.stringify([r.country, r.channel, r.lob])).sort());
  return keys(a.rows) === keys(b.rows);
}
