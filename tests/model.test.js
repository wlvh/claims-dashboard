import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, change, periods, shiftMonth, quarterStart, unit } from '../src/model.js';

const metric = 'Open Count',
  rate = '% FNOL within 8 days',
  period = periods.ytd;
const row = (channel, value, other = {}) => ({
  metric,
  period,
  country: 'France',
  channel,
  value,
  ...other,
});
const scope = { country: 'France', supplement: true };
const make = (rows, sup = []) => buildModel({ portfolio: { rows }, supplement: { rows: sup } });

test('channel totals take precedence and flag independent country differences', () => {
  const model = make([row('A', 12), row('B', 38)], [row(null, 55)]);
  const result = model.get(metric, period, scope);
  assert.equal(result.value, 50);
  assert.equal(result.alternative.value, 55);
  assert.equal(model.get(metric, period, { ...scope, channel: 'A' }).value, 12);
  assert.equal(model.get(metric, period, { ...scope, channel: 'Z' }).value, null);
  assert.equal(model.get(metric, period, { ...scope, supplement: false }).alternative, undefined);
  assert.equal(model.get(metric, periods.prior, scope).value, null);
});

test('ratios, days and average costs have no synthesized totals or unweighted means', () => {
  for (const m of [rate, 'Age to Close', 'Avg Closed ALAE', 'Closing Ratio (in %)']) {
    const model = make(
      [row('A', 1, { metric: m }), row('B', 0.9, { metric: m })],
      [row(null, 0.92, { metric: m })],
    );
    assert.equal(model.get(m, period).value, null);
    assert.equal(model.get(m, period, { channel: 'A' }).value, 1);
    assert.equal(model.get(m, period, scope).value, 0.92);
    assert.equal(model.get(m, period, { ...scope, channel: 'C' }).value, null);
  }
  const two = make(
    [],
    [row(null, 0.91, { metric: rate }), row(null, 0.99, { metric: rate, country: 'Japan' })],
  );
  assert.equal(two.get(rate, period, { supplement: true }).value, null);
  assert.equal(two.get(rate, period, scope).value, 0.91);
  assert.equal(unit('Static OS Reserves $%'), 'rate');
  assert.equal(unit('Static OS Reserves $'), 'money');
});

test('zero, absence, partial country coverage and non-overlapping periods stay distinct', () => {
  const model = make([row('A', 0), row('A', 12, { country: 'Belgium', period: periods.prior })]);
  assert.equal(model.get(metric, period, scope).value, 0);
  assert.equal(model.get(metric, period).value, null);
  assert.equal(change(null, 1), null);
  assert.equal(change(10, 0), null);
  assert.equal(change(0.8, 0.7, 'rate').toFixed(1), '10.0');
  assert.equal(change(-50, -100), 50);
  assert.equal(quarterStart('202605'), '202604');
  assert.equal(shiftMonth('202601', -1), '202512');
  assert.equal(shiftMonth('202612', 1), '202701');
});

test('rejects incompatible month-end snapshots', () => {
  assert.throws(
    () => buildModel({ portfolio: { month: '202610' }, supplement: { month: '202611' } }),
    /different reporting months/,
  );
});

test('line-of-business totals are never added to their own components', () => {
  const model = make([row('A', 8, { lob: 'Marine' }), row('A', 12, { lob: 'Motor' }), row('A', 20)]);
  assert.equal(model.get(metric, period, scope).value, 20);
  assert.equal(model.get(metric, period, { ...scope, lob: 'Marine' }).value, 8);
  assert.equal(model.get(metric, period, { ...scope, lob: 'Cyber' }).value, null);
});

test('sparse channel coverage leaves comparisons unavailable without filling gaps with zero', async () => {
  const { comparable } = await import('../src/model.js');
  const model = make([row('A', 1), row('B', 4), row('A', 2, { period: periods.prior })]);
  const current = model.get(metric, period, scope);
  const prior = model.get(metric, periods.prior, scope);
  assert.equal(prior.partial, true);
  assert.equal(current.partial, false);
  assert.equal(comparable(current, prior), false);
  const oneChannel = { ...scope, channel: 'A' };
  assert.equal(
    comparable(model.get(metric, period, oneChannel), model.get(metric, periods.prior, oneChannel)),
    true,
  );
});

test('a partial country subtotal stays separate from a comparable total, including zero', () => {
  const model = make([
    row('A', 5), row('B', -5), row('B', 8, { country: 'Other', period: periods.prior }),
  ]);
  const part = model.get(metric, period);
  assert.equal(part.value, null);
  assert.equal(part.subtotal, 0);
  assert.equal(part.partial, true);
  assert.deepEqual(part.missingCountries, ['Other']);
  assert.equal(part.covered, 1);
  assert.equal(part.expected, 2);
  assert.equal(part.rows.length, 2);
  const none = model.get(metric, periods.month);
  assert.equal(none.value, null);
  assert.equal(none.subtotal, undefined);
  assert.equal(model.get(metric, period, { channel: 'B' }).subtotal, -5);
});

test('a supplement may supply a whole total only when enabled and never fills individual gaps', () => {
  const model = make(
    [row('A', 10), row('A', 12, { country: 'Other', period: periods.prior })],
    [row(null, 25), row(null, 35, { country: 'Other' }), row(null, 0.57, { metric: rate })],
  );
  assert.equal(model.get(metric, period).subtotal, 10);
  const total = model.get(metric, period, { supplement: true });
  assert.equal(total.source, 'supplement');
  assert.equal(total.value, 60);
  assert.equal(total.alternative, undefined);
  assert.equal(model.get(metric, period, { channel: 'A', supplement: true }).subtotal, 10);
  assert.match(model.get(rate, period, { country: 'France' }).reason, /supplement.*off/);
  assert.equal(model.get(rate, period, { supplement: true }).subtotal, undefined);
  assert.equal(model.get(rate, period, { supplement: true }).value, null);
});

test('Gross uses signed Incurred Movements and a legacy-only export remains readable', () => {
  const current = 'Incurred Movements', legacy = 'Gross Incurred Movements';
  const line = { ...scope, lob: 'Marine' };
  const model = make([
    row('A', 500, { metric: current, lob: 'Marine' }),
    row('B', -800, { metric: current, lob: 'Marine' }),
    row('A', 500, { metric: legacy, lob: 'Marine' }),
    row('B', -800, { metric: legacy, lob: 'Marine' }),
    row('B', -25, { metric: legacy, lob: 'Marine', period: periods.prior }),
    row('A', 1200, { metric: 'Net and Treaty', lob: 'Marine' }),
  ]);
  assert.equal(model.get(current, period, line).value, -300);
  assert.equal(model.get(current, period, scope).value, -300);
  assert.equal(model.get('Net and Treaty', period, line).value, 1200);
  const prior = model.get(current, periods.prior, line);
  assert.equal(prior.value, -25);
  assert.deepEqual(prior.missingChannels, [{ country: 'France', missing: ['A'] }]);
});

test('explicit all-lines totals in one country preserve line-only exports in other countries', () => {
  const model = make([
    row('A', 8, { lob: 'Marine' }), row('A', 12, { lob: 'Motor' }), row('A', 20),
    row('B', 2, { lob: 'Marine', country: 'Other' }), row('B', 3, { lob: 'Motor', country: 'Other' }),
  ]);
  assert.equal(model.get(metric, period).value, 25);
  assert.equal(model.get(metric, period, { lob: 'Marine' }).value, 10);
});
