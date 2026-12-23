import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { build } from 'esbuild';
import { zipSync, strToU8 } from 'fflate';
import { chromium } from 'playwright';
import { parseWorkbook, parseNumber, parseRows } from '../src/import.js';

const countryColumns = ['Type of Claim', 'Bu-Region Country', 'Period_Definition', 'All Metrics'];
const movementColumns = [
  'Movement Month',
  'Incurred Movement',
  'Absolute Movement',
  'Bulk/Bordereaux Indicator',
  'UW Group',
  'Bu-Region Country',
  'Claim Number',
  'Pol UW Yr',
  'Insured',
  'UW Unit',
  'PLOB',
  'EDI Grp Descr',
  'Lead Follow',
  'TPA Handled Indicator',
];
const rows = (...data) => data.map((values, i) => ({ row: i + 1, values }));

test('parse native percentages, text percentages, grouped amounts and zero without coercing blank cells', () => {
  assert.equal(parseNumber(1.081), 1.081);
  assert.equal(parseNumber('108.1%'), 1.081);
  assert.equal(parseNumber(' 90.8 % '), 0.908);
  assert.equal(parseNumber('($1,002.30)'), -1002.3);
  assert.equal(parseNumber('−$1,500'), -1500);
  assert.equal(parseNumber('0.0'), 0);
  for (const item of ['1,2', '-', '$', '', ' ', null, undefined, NaN, '3 xyz', '#DIV/0!', '=3+4']) {
    assert.equal(parseNumber(item), null);
  }
});

test('Power BI aliases, dimensions and report month from Export Details', () => {
  const result = parseRows(
    rows(
      [
        'Portfolio Sorting Table[ID]',
        'Claims_details[Bu-Region Country]',
        'Portfolio Sorting Table[Type of Claim]',
        'Period_SequenceB[Period_Definition]',
        '[All_Metrics]',
        'Claims_details[Claim Processing Channel Description]',
        'LoB',
      ],
      [1, 'Country X', 'Open Count', 'Current QTD', 51, 'Channel A', 'Marine'],
      [1, 'Country X', 'Open Count', 'Current QTD', 73, 'Channel A', 'Property'],
    ),
    'export',
    'any-name.xlsx',
    rows(['Applied filters:ClaimRep_Month_Key_MMMYYYY is Oct - 2026Legal Entity']),
  );
  assert.equal(result.kind, 'portfolio');
  assert.equal(result.sheet, 'Export');
  assert.equal(result.valueColumn, 'E');
  assert.equal(result.month, '202610');
  assert.deepEqual(result.rows[0], {
    country: 'Country X',
    metric: 'Open Count',
    period: 'Current QTD',
    channel: 'Channel A',
    lob: 'Marine',
    value: 51,
    row: 2,
  });
  assert.equal(result.rows.length, 2);
});

test('synthetic data skips totals, invalid periods and blank values, preserving zero and footer month', () => {
  const result = parseRows(
    rows(
      countryColumns,
      ['Open Count', 'Country X', 'Prior YTD', 0],
      ['Rate', 'Country X', 'Current YTD', '90.8%'],
      ['Total', '', '', 100],
      ['Open Count', 'Country X', 'Current Month', ''],
      ['Open Count', 'Country X', 'Prior Year', 9],
      ['Applied filters: Rep_Month_Key_MMMYYYY is Dec - 2024'],
    ),
    'export',
    'Monthly.xlsx',
  );
  assert.equal(result.kind, 'supplement');
  assert.equal(result.sheet, 'Export');
  assert.equal(result.valueColumn, 'D');
  assert.equal(result.month, '202412');
  assert.equal(result.rows[0].channel, null);
  assert.deepEqual(
    result.rows.map((r) => r.value),
    [0, 0.908],
  );
  assert.equal(result.skipped, 2);
  assert.match(result.warnings[0], /5, 6/);
});

test('the source column follows header reordering, including columns past Z', () => {
  for (const [index, letters] of [[0, 'A'], [25, 'Z'], [26, 'AA'], [52, 'BA'], [255, 'IV']]) {
    const headers = countryColumns.slice(0, 3);
    const values = ['Open Count', 'Country X', 'Current Month'];
    if (index === 0) {
      headers.unshift('All Metrics');
      values.unshift(17);
    } else {
      headers[index] = 'All Metrics';
      values[index] = 17;
    }
    const result = parseRows(rows(headers, values), 'export', 'reordered.xlsx');
    assert.equal(result.valueColumn, letters);
    assert.equal(result.rows[0].value, 17);
  }
});

test('duplicates never silently change portfolio values', () => {
  const a = ['Open Count', 'Country X', 'Current Month', 19];
  const same = parseRows(rows(countryColumns, a, a), 'export', 'sample.xlsx');
  assert.equal(same.skipped, 1);
  assert.equal(same.rows.length, 1);
  assert.throws(
    () => parseRows(rows(countryColumns, a, [...a.slice(0, 3), 18]), 'export', 'sample.xlsx'),
    /2 and 3/,
  );
  assert.throws(
    () => parseRows(rows([...countryColumns, 'Portfolio Sorting Table[ID]']), 'export', 'sample.xlsx'),
    /Channel/,
  );
  assert.throws(
    () => parseRows(rows([...countryColumns, '[All_Metrics]']), 'export', 'sample.xlsx'),
    /Ambiguous/,
  );
});

test('Extract row numbers, repeated claims and signed movement are independent of prefilled absolute values', () => {
  const sample = [
    202603,
    '($1,234,567.89)',
    999,
    'No',
    'Motor',
    'Country X',
    '00001',
    2021,
    'Example',
    'Unit A',
    'Line A',
    'Non-EDI',
    'Lead',
    'No',
  ];
  const result = parseRows(
    rows(
      ['Applied filters: month key is 202502'],
      ['source'],
      movementColumns,
      sample,
      sample,
      ['202613', ...sample.slice(1)],
      ['202603', '', ...sample.slice(2)],
      [...sample.slice(0, 3), '', ...sample.slice(4)],
    ),
    'extract',
    'anything.xlsx',
  );
  assert.equal(result.kind, 'movements');
  assert.equal(result.sheet, 'Extract');
  assert.equal(result.valueColumn, 'B');
  assert.equal(result.month, null);
  assert.equal(result.skipped, 3);
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows[0], {
    row: 4,
    month: '202603',
    amount: -1234567.89,
    bulk: 'No',
    group: 'Motor',
    country: 'Country X',
    claim: '00001',
    year: '2021',
    insured: 'Example',
    unit: 'Unit A',
    plob: 'Line A',
    edi: 'Non-EDI',
    lead: 'Lead',
    tpa: 'No',
  });
  assert.throws(
    () => parseRows(rows(['Movement Month', 'UW Group', 'Bu-Region Country']), 'extract', 'sample.xlsx'),
    /Incurred Movement/,
  );
});

test('unsupported containers are rejected before loading XML', async () => {
  await assert.rejects(parseWorkbook(new File(['not an Excel workbook'], 'sample.xlsx')), /unencrypted/);
  await assert.rejects(parseWorkbook({ size: 33 * 1024 * 1024 }), /32 MB/);
});

// Exercise real browser DOMParser, ZIP decompression, rich text, hidden rows and
// cached formulas. The remaining tests also run on machines without a browser.
const executablePath = [
  process.env.CHROMIUM_PATH,
  chromium.executablePath(),
  '/usr/lib/chromium/chromium',
].find((path) => path && existsSync(path));
test(
  'XLSX reader ignores unrelated sheets, never evaluates formula strings and reads cached numbers',
  {
    skip: executablePath ? false : 'Install Chromium to run the XLSX integration test',
  },
  async (t) => {
    const browser = await chromium.launch({ executablePath });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const bundle = await build({
      entryPoints: ['src/import.js'],
      bundle: true,
      write: false,
      globalName: 'reader',
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const workbook = zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook xmlns:r="urn:test"><sheets><sheet name="EXPORT" r:id="a"/><sheet name="Detail1" r:id="b"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships><Relationship Id="a" Target="/xl/worksheets/sheet7.xml"/><Relationship Id="b" Target="worksheets/sheet8.xml"/></Relationships>',
      ),
      'xl/sharedStrings.xml': strToU8('<sst><si><r><t>Open </t></r><r><t>Count</t></r></si></sst>'),
      'xl/worksheets/sheet8.xml': strToU8('Invalid XML in an unused sheet'),
      'xl/worksheets/sheet7.xml': strToU8(`<worksheet xmlns="urn:test"><sheetData>
      <row r="2">${countryColumns.map((label) => '<c t="inlineStr"><is><t>' + label + '</t></is></c>').join('')}</row>
      ${[3, 9]
        .map(
          (n) => `<row r="${n}" hidden="1">
        <c r="A${n}" t="s"><v>0</v></c><c r="B${n}" t="str"><v>A &amp; B</v></c>
        <c r="C${n}" t="str"><v>Current YTD</v></c><c r="D${n}"><f>1+1</f>${n === 3 ? '<v>42</v>' : ''}</c>
      </row>`,
        )
        .join('')}</sheetData></worksheet>`),
    });
    const result = await page.evaluate(
      (input) => window.reader.parseWorkbook(new File([new Uint8Array(input)], 'quarter.xlsx')),
      Array.from(workbook),
    );
    assert.equal(result.sheet, 'EXPORT');
    assert.equal(result.valueColumn, 'D');
    assert.deepEqual(result.rows, [
      {
        row: 3,
        metric: 'Open Count',
        country: 'A & B',
        channel: null,
        period: 'Current YTD',
        value: 42,
      },
    ]);
    assert.equal(result.skipped, 1);
  },
);
