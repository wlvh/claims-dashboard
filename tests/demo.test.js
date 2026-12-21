import assert from 'node:assert/strict';
import test from 'node:test';
import { demoBooks } from '../src/demo.js';
import { groups } from '../src/movements.js';

const { portfolio, supplement, movements } = demoBooks();

test('demo has unique dimensional keys, six periods and one October snapshot', () => {
  for (const [book, metricCount] of [
    [portfolio, 42],
    [supplement, 62],
  ]) {
    assert.equal(book.month, '202610');
    assert.equal(new Set(book.rows.map((r) => r.metric)).size, metricCount);
    assert.equal(new Set(book.rows.map((r) => r.period)).size, 6);
    const unique = new Set();
    for (const r of book.rows) {
      assert.ok(Number.isFinite(r.value));
      const key = [r.country, r.metric, r.period, r.channel].join('|');
      assert.equal(unique.has(key), false);
      unique.add(key);
    }
  }
});

test('synthetic bridge components, channels and transitions reconcile per country and period', () => {
  const byCountry = new Map();
  for (const r of supplement.rows) {
    const key = r.country + r.period;
    if (!byCountry.has(key)) byCountry.set(key, {});
    byCountry.get(key)[r.metric] = r.value;
  }
  for (const [key, m] of byCountry) {
    const totals = {};
    for (const r of portfolio.rows) {
      if (r.country + r.period === key) totals[r.metric] = (totals[r.metric] || 0) + r.value;
    }
    for (const metric of [
      'Open Count',
      'New Count',
      'Closing Count',
      'Reopen Count',
      'Incurred Movements',
    ]) {
      assert.equal(m[metric], totals[metric]);
    }
    const incurred = m['Incurred Movements'];
    assert.equal(m['Ceded CAP/FAC'] + m['Net and Treaty'], incurred);
    assert.equal(m['Current-year development'] + m['Prior-year development'], incurred);
    assert.equal(m['Movements <$5m'] + m['Movements >=$5m'], incurred);
    assert.equal(m['Green -> Red'] + m['Amber -> Red'], m['New Reds']);
    for (const prefix of ['HM - ', 'PC - ']) {
      assert.equal(
        Object.keys(m)
          .filter((k) => k.startsWith(prefix))
          .reduce((sum, k) => sum + m[k], 0),
        m['Open Count'],
      );
    }
    assert.ok(m['% FNOL within 8 days'] > 0 && m['% FNOL within 8 days'] <= 1);
  }
});

test('movement sample covers 22 months and eight groups with both signs and repeated claims', () => {
  const rows = movements.rows;
  assert.equal(rows[0].month, '202501');
  assert.equal(rows.at(-1).month, movements.month);
  assert.ok(new Set(rows.map((r) => r.claim)).size < rows.length);
  for (const group of groups) {
    const sample = rows.filter((r) => r.group === group && r.bulk === 'No');
    assert.equal(new Set(sample.map((r) => r.month)).size, 22);
    assert.ok(sample.some((r) => r.amount > 5000000));
    assert.ok(sample.some((r) => r.amount < -1000000));
  }
});
