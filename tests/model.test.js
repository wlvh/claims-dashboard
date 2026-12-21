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
