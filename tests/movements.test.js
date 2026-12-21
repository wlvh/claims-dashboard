import test from 'node:test';
import assert from 'node:assert/strict';
import { flags, eligible, groups, monthly, rank, summarize } from '../src/movements.js';

function movement(amount, extra = {}) {
  return {
    insured: 'Example A',
    claim: 'M-1',
    year: '2025',
    group: 'Property',
    country: 'France',
    unit: 'Unit 1',
    month: '202605',
    bulk: 'No',
    edi: 'Non-EDI',
    lead: 'Lead',
    tpa: 'No',
    amount,
    ...extra,
  };
}

test('Excel thresholds include exact millions and preserve formula tolerances', () => {
  assert.deepEqual(flags(-5_000_000), {
    absolute: 5_000_000,
    million: true,
    fiveMillion: true,
    adverse: 0,
    favourable: 1,
  });
  assert.equal(flags(999999.999999).million, false);
  assert.equal(flags(-999999.9999995).million, true);
  assert.equal(flags(1_000_000).million, true);
  assert.equal(flags(-4999999.9999).fiveMillion, false);
  assert.equal(flags(4999999.99995).fiveMillion, true);
  assert.deepEqual(flags(0), {
    absolute: 0,
    million: false,
    fiveMillion: false,
    adverse: 0,
    favourable: 0,
  });
  assert.throws(() => flags(null), TypeError);
  assert.throws(() => flags(NaN), TypeError);
});

test('the dashboard and the observed pivot impose different limits for four groups', () => {
  const rows = groups.flatMap((group) =>
    [499999.99, -500000, 999999.99, 1000000, -5000000].map((n) => movement(n, { group })),
  );
  for (const group of ['Property', 'Casualty', 'IFL', 'Cyber']) {
    for (const threshold of ['pivot', 'prototype']) {
      assert.deepEqual(
        eligible(rows, { group, threshold }).map((r) => r.amount),
        [1000000, -5000000],
      );
    }
  }
  for (const group of ['Motor', 'Marine', 'Aerospace', 'Specialty']) {
    assert.equal(eligible(rows, { group, threshold: 'pivot' }).length, 5);
    assert.equal(eligible(rows, { group })[0].amount, -500000);
    assert.equal(eligible(rows, { group }).length, 4);
  }
  assert.equal(eligible(rows, { threshold: 'million' }).length, 16);
  assert.equal(eligible(rows, { threshold: 'fiveMillion' }).length, 8);
  assert.equal(eligible(rows, { threshold: 'all' }).length, 40);
  assert.equal(eligible([movement(1000000, { group: '' })]).length, 0);
  assert.throws(() => eligible(rows, { threshold: 'invalid' }), RangeError);
});

test('row selection is inclusive and filters all configured dimensions', () => {
  const rows = [
    {},
    { month: '202606', country: 'Germany' },
    { bulk: 'Yes' },
    { bulk: null },
    { month: '202604' },
    { month: '202607' },
    { country: 'Spain' },
    { group: 'Cyber' },
    { edi: 'EDI' },
    { lead: 'Follow' },
    { tpa: 'Yes' },
  ].map((fields) => movement(1000000, fields));
  const options = {
    countries: ['France', 'Germany'],
    start: '202605',
    end: '202606',
    group: 'Property',
    edi: 'Non-EDI',
    lead: 'Lead',
    tpa: 'No',
  };
  assert.deepEqual(eligible(rows, options), rows.slice(0, 2));
  assert.deepEqual(eligible(rows, { ...options, includeBulk: true }), rows.slice(0, 4));
  assert.equal(eligible(rows, { countries: [] }).length, rows.length - 2);
});

test('signed monthly totals count movements including repeated claim IDs', () => {
  const rows = Array.from({ length: 30 }, (_, i) =>
    movement(i < 17 ? 2_700_000 : -1_000_000, { row: i + 4 }),
  );
  const may = { month: '202605', amount: 32_900_000, adverse: 17, favourable: 13, count: 30 };
  const april = { month: '202604', amount: -1_000_000, adverse: 0, favourable: 1, count: 2 };
  rows.push(movement(-1_000_000, { month: '202604' }), movement(0, { month: '202604' }));
  assert.deepEqual(monthly(rows), [april, may]);
  assert.deepEqual(summarize([]), { amount: 0, count: 0, adverse: 0, favourable: 0 });
});

test('exact decimal cancellation and small values do not produce phantom ranks', () => {
  const rows = [0.1, 0.2, -0.3, 1e12, -1e12].map((n) => movement(n));
  assert.deepEqual(rank(rows, 'insured'), { adverse: [], favourable: [] });
  assert.equal(summarize([...rows, movement(-1.2e-7)]).amount, -1.2e-7);
});

test('eligible rows can rank independently or roll up into net claim, insured and pivot groups', () => {
  const rows = [
    movement(1_500_000),
    movement(-1_200_000),
    movement(3_000_000, { claim: 'M-2', year: '2024' }),
    movement(-2_000_000, { claim: 'M-3', year: '2024' }),
    movement(-500_000),
  ];
  const filtered = eligible(rows);
  const line = rank(filtered);
  assert.deepEqual(
    line.adverse.map((r) => r.amount),
    [3_000_000, 1_500_000],
  );
  assert.deepEqual(
    line.favourable.map((r) => r.amount),
    [-2_000_000, -1_200_000],
  );
  const claim = rank(filtered, 'claim');
  assert.equal(claim.adverse[1].amount, 300_000);
  assert.deepEqual(claim.adverse[1].rows, rows.slice(0, 2));
  const insured = rank(filtered, 'insured').adverse;
  assert.equal(insured.length, 1);
  assert.equal(insured[0].year, 'Multiple');
  assert.equal(insured[0].amount, 1_300_000);
  assert.deepEqual(
    rank(filtered, 'excel').adverse.map((x) => x.amount),
    [1_000_000, 300_000],
  );
});

test('incomplete keys stay distinct, limits apply per sign and ties retain input order', () => {
  const rows = Array.from({ length: 14 }, (_, row) =>
    movement(row % 2 ? -100 : 100, {
      claim: '',
      insured: '  ',
      row,
    }),
  );
  for (const mode of ['movement', 'claim', 'insured', 'excel']) {
    const top = rank(rows, mode);
    assert.equal(top.adverse.length, 5);
    assert.equal(top.favourable.length, 5);
    assert.equal(top.adverse[0].rows[0], rows[0]);
    assert.equal(top.favourable[0].rows[0], rows[1]);
    assert.equal(rank(rows, mode, 1).adverse.length, 1);
  }
  assert.throws(() => rank(rows, 'unknown'), RangeError);
});
