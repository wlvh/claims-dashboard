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

export function periodLabel(period, ym) {
  if (!ym) return period;
  if (period === periods.prior) return period + ' · ' + dateLabel(shiftMonth(ym, -12));
  if (period === periods.mavg || period === periods.qavg)
    return period + ' · report month ' + dateLabel(ym);
  return period + ' · ' + dateLabel(ym);
}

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
    function matching(index) {
      const select = (key) => (index.get(key + '|' + period) || []).filter(
        (r) => (!country || r.country === country) && (!channel || r.channel === channel) &&
          (!lob || r.lob === lob),
      );
      let candidates = select(m);
      // Some older LoB exports use the explicit Gross label. Use one measure only.
      if (!candidates.length && m === 'incurredmovements') candidates = select('grossincurredmovements');
      if (lob) return candidates;
      // Choose the all-lines figure per country/channel when provided. Other
      // countries can still have a line split only.
      const allLines = (r) => !r.lob || /^all( lines)?$/i.test(r.lob);
      const key = (r) => JSON.stringify([r.country, r.channel]);
      const totals = new Set(candidates.filter(allLines).map(key));
      return candidates.filter((r) => allLines(r) || !totals.has(key(r)));
    }
    const a = matching(main);
    const b = supplement && !channel ? matching(supp) : [];
    const sumOk = additive.has(m);
    const locations = country
      ? [country]
      : supplement && !channel
        ? unique([...portfolioCountries, ...supplementCountries])
        : portfolioCountries;
    function calculate(rows, source) {
      if (!rows.length) return null;
      if (!sumOk && (rows.length > 1 || (source === 'portfolio' && !channel))) return null;
      const represented = new Set(rows.map((r) => r.country));
      const missingCountries = locations.filter((c) => !represented.has(c));
      if (missingCountries.length && !sumOk) return null;
      const missingChannels = [];
      if (source === 'portfolio' && !channel) {
        for (const c of represented) {
          const reported = new Set(rows.filter((r) => r.country === c).map((r) => r.channel));
          const missing = [...channelsByCountry.get(c)].filter((ch) => !reported.has(ch));
          if (missing.length) missingChannels.push({ country: c, missing });
        }
      }
      const value = rows.reduce((n, r) => n + r.value, 0);
      const data = { source, rows, missingChannels, partial: missingChannels.length > 0 };
      if (!missingCountries.length) return { ...data, value };
      // Preserve a strict null for downstream comparisons, charts and checks.
      return {
        ...data, value: null, subtotal: value, partial: true, missingCountries,
        covered: represented.size, expected: locations.length,
        reason: 'No usable rows for ' + missingCountries.join(', ') + '.',
      };
    }
    const p = calculate(a, 'portfolio'),
      s = calculate(b, 'supplement');
    if (p?.value != null && s?.value != null &&
        Math.abs(p.value - s.value) > Math.max(0.000001, Math.abs(p.value) * 1e-9)) {
      return { ...p, alternative: s };
    }
    if (s?.value != null && p?.value == null) return s;
    if (p || s) return p || s;
    if (!supplement && !channel && matching(supp).length) {
      if (!sumOk && locations.length > 1)
        return absent('Rates and averages need a value for the selected population. Choose one country and channel, or select a country and review the disabled country supplement.');
      return absent('The country supplement has matching rows but is off. Review its suitability in Data sources before enabling it. It may contain synthetic values.');
    }
    if (!sumOk && (a.length || b.length))
      return absent(
        'No direct value for this selection. Rates, averages and durations need an aggregate or the underlying weights. Choose one country and channel or use an approved country value.',
      );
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
