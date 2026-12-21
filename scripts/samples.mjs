// Produce small, standalone XLSX fixtures. No input files or network connections.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { demoBooks } from '../src/demo.js';
import { flags } from '../src/movements.js';

const base = 'http://schemas.openxmlformats.org/';
const main = base + 'spreadsheetml/2006/main';
const relations = base + 'officeDocument/2006/relationships';
const packageRelations = base + 'package/2006/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const filters = 'Applied filters: Rep_Month_Key_MMMYYYY is Oct - 2026';
const escape = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const xml = (body) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body);
const yn = (condition) => (condition ? 'Y' : 'N');

function cell(v, r, i) {
  // Samples use at most 26 columns.
  const ref = String.fromCharCode(65 + i) + r;
  if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
  if (typeof v === 'string') return `<c r="${ref}" t="inlineStr"><is><t>${escape(v)}</t></is></c>`;
  const [formula, cached] = v;
  return `<c r="${ref}" t="${typeof cached === 'number' ? 'n' : 'str'}"><f>${escape(formula)}</f><v>${cached}</v></c>`;
}

function sheet(rows) {
  const widths = rows[0].length > 1 ? rows[0] : rows[2] || [];
  const columns = widths
    .map(
      (h, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${Math.min(50, Math.max(22, h.length + 2, i ? 0 : 44))}" customWidth="1"/>`,
    )
    .join('');
  const data = rows
    .map((row, i) => `<row r="${i + 1}">${row.map((v, j) => cell(v, i + 1, j)).join('')}</row>`)
    .join('');
  return xml(
    `<worksheet xmlns="${main}">${columns ? '<cols>' + columns + '</cols>' : ''}<sheetData>${data}</sheetData></worksheet>`,
  );
}

function workbook(sheets) {
  const files = {};
  let overrides = '',
    links = '',
    names = '';
  Object.entries(sheets).forEach(([name, rows], i) => {
    const path = 'worksheets/sheet' + (i + 1) + '.xml';
    overrides += `<Override PartName="/xl/${path}" ContentType="${mime}worksheet+xml"/>`;
    links += `<Relationship Id="rId${i + 1}" Type="${relations}/worksheet" Target="${path}"/>`;
    names += `<sheet name="${escape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
    files['xl/' + path] = sheet(rows);
  });
  files['[Content_Types].xml'] = xml(`<Types xmlns="${base}package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/>${overrides}</Types>`);
  files['_rels/.rels'] = xml(`<Relationships xmlns="${packageRelations}">
    <Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  files['xl/workbook.xml'] = xml(
    `<workbook xmlns="${main}" xmlns:r="${relations}"><sheets>${names}</sheets></workbook>`,
  );
  files['xl/_rels/workbook.xml.rels'] = xml(
    `<Relationships xmlns="${packageRelations}">${links}</Relationships>`,
  );
  return zipSync(files, { level: 6, mtime: new Date(2026, 9, 31) });
}

function source(book) {
  if (book.kind === 'portfolio') {
    const ids = [...new Set(book.rows.map((r) => r.metric))];
    const seq = {
      'Current Month': 1,
      'Prior 12 Month Avg': 2,
      'Current QTD': 4,
      'Prior 4 Qtr Avg': 5,
      'Current YTD': 7,
      'Prior YTD': 8,
    };
    return {
      Export: [
        [
          'Portfolio Sorting Table[Type of Claim]',
          'Portfolio Sorting Table[ID]',
          'Claims_details[Bu-Region Country]',
          'Claims_details[Claim Processing Channel Description]',
          'Period_SequenceB[Period_Definition]',
          'Period_SequenceB[seq]',
          '[All_Metrics]',
        ],
        ...book.rows.map((r) => [
          r.metric,
          ids.indexOf(r.metric) + 1,
          r.country,
          r.channel,
          r.period,
          seq[r.period],
          r.value,
        ]),
      ],
      'Export Details': [['Fictional data for testing only'], [filters]],
    };
  }
  if (book.kind === 'supplement') {
    return {
      Export: [
        ['Type of Claim', 'Bu-Region Country', 'Period_Definition', 'All Metrics'],
        ...book.rows.map((r) => [
          r.metric,
          r.country,
          r.period,
          /%|Ratio|Reserve to Settlement/.test(r.metric) ? (100 * r.value).toFixed(2) + '%' : r.value,
        ]),
        [],
        [filters],
      ],
    };
  }
  return {
    Extract: [
      [filters],
      ['Fictional data for testing only'],
      [
        'Insured',
        'Claim Watchlist Status',
        'Pol UW Yr',
        'Claim Trigger Yr',
        'Bu-Region Country',
        'Global Product',
        'UW Unit',
        'Incurred Movement',
        'Movement Month',
        'Claim Number',
        'EDI Grp Descr',
        'Bulk/Bordereaux Indicator',
        'Lead Follow',
        'TPA Handled Indicator',
        'PLOB',
        'Producing Office',
        'UW Group',
        'Absolute Movement',
        '$5m+-',
        'Adverse Movement',
        'Favourable Movement',
        'Movement Year',
        'Movement Month Number',
        '$1m+',
        '10m+',
        'Quarter',
      ],
      ...book.rows.map((r) => {
        const f = flags(r.amount),
          n = r.row;
        return [
          r.insured,
          'Local',
          Number(r.year),
          Number(r.year),
          r.country,
          r.group,
          r.unit,
          r.amount,
          Number(r.month),
          r.claim,
          r.edi,
          r.bulk,
          r.lead,
          r.tpa,
          r.plob,
          r.country,
          r.group,
          [`ABS(H${n})`, f.absolute],
          [`IF(R${n}>4999999.9999,"Y","N")`, yn(f.fiveMillion)],
          [`IF(H${n}>0,1,0)`, f.adverse],
          [`IF(H${n}<0,1,0)`, f.favourable],
          Number(r.month.slice(0, 4)),
          r.month.slice(4),
          [`IF(R${n}>999999.999999,"Y","N")`, yn(f.million)],
          yn(f.absolute >= 10000000),
          'Q' + Math.ceil(Number(r.month.slice(4)) / 3),
        ];
      }),
    ],
  };
}

const directory = process.argv[2] || 'samples';
mkdirSync(directory, { recursive: true });
for (const book of Object.values(demoBooks())) {
  const path = join(directory, book.name);
  writeFileSync(path, workbook(source(book)));
  console.log(path, book.rows.length, 'rows');
}
