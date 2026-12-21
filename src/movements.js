// Rules from the movement extract. The comparisons use the unrounded source
// amount, including the tolerances in the two Excel formula columns.
export function flags(amount) {
  if (!Number.isFinite(amount)) throw new TypeError('Expected a numeric movement amount');
  const absolute = Math.abs(amount);
  return {
    absolute,
    adverse: Number(amount > 0),
    favourable: Number(amount < 0),
    million: absolute > 999999.999999,
    fiveMillion: absolute > 4999999.9999,
  };
}

const large = ['Property', 'Casualty', 'IFL', 'Cyber'];
const small = ['Motor', 'Marine', 'Aerospace', 'Specialty'];
export const groups = Object.freeze([...large, ...small]);

const policies = new Map([
  [
    'prototype',
    (group, f) => (large.includes(group) ? f.million : small.includes(group) && f.absolute >= 500000),
  ],
  ['pivot', (group, f) => (large.includes(group) ? f.million : small.includes(group))],
  ['million', (_, f) => f.million],
  ['fiveMillion', (_, f) => f.fiveMillion],
  ['all', () => true],
]);

// Apply the amount test per record, before combining claims or ranking.
export function eligible(
  rows,
  {
    countries = [],
    start,
    end,
    group,
    threshold = 'prototype',
    includeBulk = false,
    edi,
    lead,
    tpa,
  } = {},
) {
  const accepts = policies.get(threshold);
  if (!accepts) throw new RangeError('Unknown movement threshold');
  const locations = new Set(countries);
  return rows.filter(
    (r) =>
      (includeBulk || r.bulk === 'No') &&
      (!locations.size || locations.has(r.country)) &&
      (!start || r.month >= start) &&
      (!end || r.month <= end) &&
      (!group || r.group === group) &&
      (!edi || r.edi === edi) &&
      (!lead || r.lead === lead) &&
      (!tpa || r.tpa === tpa) &&
      accepts(r.group, flags(r.amount)),
  );
}

// Align decimal places using integers to retain sub-cent precision and
// prevent cancelling values (e.g. 0.1 + 0.2 - 0.3) entering the Top 5.
export function summarize(rows) {
  let total = 0n,
    scale = 0,
    adverse = 0,
    favourable = 0;
  for (const { amount } of rows) {
    const f = flags(amount);
    adverse += f.adverse;
    favourable += f.favourable;
    const [mantissa, exponent = 0] = String(amount).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    const places = fraction.length - Number(exponent);
    if (places > scale) {
      total *= 10n ** BigInt(places - scale);
      scale = places;
    }
    total += BigInt(whole + fraction) * 10n ** BigInt(scale - places);
  }
  return { amount: Number(total + 'e-' + scale), adverse, favourable, count: rows.length };
}

function partition(rows, keyOf) {
  const buckets = new Map();
  for (const r of rows) {
    const key = keyOf(r);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }
  return buckets;
}

export function monthly(rows) {
  return Array.from(
    partition(rows, (r) => r.month),
    ([month, values]) => ({
      month,
      ...summarize(values),
    }),
  ).sort((a, b) => Number(a.month) - Number(b.month));
}

const rankingKeys = new Map([
  ['movement', []],
  ['claim', ['claim']],
  ['insured', ['insured']],
  ['excel', ['insured', 'year', 'unit', 'country']],
]);

function entry(rows) {
  const first = rows[0];
  const result = { amount: rows.length === 1 ? first.amount : summarize(rows).amount, rows };
  for (const key of ['insured', 'year', 'unit', 'country', 'claim']) {
    result[key] = rows.every((r) => r[key] === first[key]) ? first[key] : 'Multiple';
  }
  return result;
}

export function rank(rows, mode = 'movement', limit = 5) {
  const keys = rankingKeys.get(mode);
  if (!keys) throw new RangeError('Unknown ranking mode');
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Invalid ranking limit');
  const buckets = partition(rows, (r) => {
    const parts = keys.map((k) => String(r[k] ?? '').trim());
    // An incomplete grouping key cannot reliably identify the same client.
    return !parts.length || parts.includes('') ? Symbol() : JSON.stringify(parts);
  });
  const adverse = [],
    favourable = [];
  for (const bucket of buckets.values()) {
    const item = entry(bucket);
    if (item.amount > 0) adverse.push(item);
    if (item.amount < 0) favourable.push(item);
  }
  // Stable ties preserve the original worksheet order.
  return {
    adverse: adverse.sort((a, b) => b.amount - a.amount).slice(0, limit),
    favourable: favourable.sort((a, b) => a.amount - b.amount).slice(0, limit),
  };
}
