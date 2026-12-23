import test from 'node:test';
import assert from 'node:assert/strict';
import { movementChart } from '../src/chart.js';
import { monthly } from '../src/movements.js';

function point(month, amount, count = 2) {
  return { month, amount, count, adverse: count / 2, favourable: count / 2 };
}

test('signed amounts use a separate scale and preserve full precision in the readout', () => {
  const svg = movementChart('Marine', [
    point('202511', -2200155.378),
    point('202512', 0),
    point('202601', 1250000),
  ]);
  const heights = [...svg.matchAll(/<circle cx="[^"]+" cy="([^"]+)"/g)].map((match) => Number(match[1]));
  assert.equal(heights.length, 3);
  assert.ok(heights[0] > heights[1] && heights[1] > heights[2]);
  assert.match(svg, /USD -2,200,155\.378/);
  assert.match(svg, /1 adverse · 1 favourable/);
  assert.match(svg, /data-group="Marine" data-month="202601"/);
  assert.match(svg, /Jan 2026/);
});

test('Gross line and details use signed monthly totals, preserving cancellation and both counts', () => {
  const rows = monthly([
    { month: '202401', amount: 1000000 },
    { month: '202401', amount: -3000000 },
    { month: '202402', amount: -1000000 },
    { month: '202402', amount: 1000000 },
  ]);
  const svg = movementChart('Property', rows);
  assert.match(svg, />Gross incurred movement \(USD m\)<\/text>/);
  assert.match(svg, /aria-label="Property, Jan 2024, Gross USD -2,000,000, 1 adverse · 1 favourable/);
  assert.match(svg, />Gross USD -2,000,000<\/text>/);
  assert.match(svg, /Feb 2024, Gross USD 0, 1 adverse · 1 favourable/);
  assert.doesNotMatch(svg, /4,000,000/);
});

test('line breaks for absent rows and explicit missing months', () => {
  const svg = movementChart('IFL', [
    point('202507', 2),
    point('202508', 0, 0),
    point('202509', 1),
    point('202511', 4),
    point('202512', 5),
  ]);
  const path = svg.match(/<path d="([^"]+)"/)[1];
  assert.equal(path.replace(/[^ML]/g, ''), 'MMML');
  assert.doesNotMatch(svg, /data-month="202508"/);
  assert.equal(svg.match(/role="button"/g).length, 4);
});

test('date labels leave enough space at each report length', () => {
  for (let span = 2; span <= 36; span++) {
    const data = Array.from({ length: span }, (_, i) =>
      point(String(202501 + Math.floor(i / 12) * 100 + (i % 12)), 1),
    );
    const chart = movementChart('Motor', data);
    const positions = [...chart.matchAll(/<text x="([^"]+)" y="230"/g)].map((match) => Number(match[1]));
    assert.ok(positions.length >= 2);
    assert.ok(positions.every((v, i) => !i || v - positions[i - 1] > 63));
  }
});

test('handles missing, flat and 22-month series, and escapes untrusted text', () => {
  assert.match(movementChart('Marine', []), /No matching movements/);
  assert.match(movementChart('Marine', [point('202601', 0, 0)]), /No matching movements/);
  const flat = movementChart('A & "B"><script>', [point('202606', 0)]);
  assert.doesNotMatch(flat, /<script>|NaN|Infinity/);
  assert.match(flat, /A &amp; &quot;B&quot;&gt;&lt;script&gt;/);
  const chart = movementChart(
    'Motor',
    Array.from({ length: 22 }, (_, i) =>
      point(String(202501 + Math.floor(i / 12) * 100 + (i % 12)), -i * 1000),
    ),
  );
  assert.equal(chart.match(/role="button"/g).length, 22);
  assert.equal(chart.match(/text-anchor="middle"/g).length, 6);
  assert.match(chart, /y="230" text-anchor="middle">Oct 2026/);
  assert.throws(() => movementChart('Motor', [point('202601"><script>', 6)]), /YYYYMM/);
});
