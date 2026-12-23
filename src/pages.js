import {
  absent,
  comparable,
  change,
  periods as P,
  periodLabel,
  unit,
  dateLabel,
  quarterStart,
  shiftMonth,
  unique,
} from './model.js';
import { groups, eligible, rank, summarize, monthly } from './movements.js';
import { movementChart } from './chart.js';
import { button, info, empty, select, panel, table, e, fmt, n, signed, money, icon, sourceMark, sourceNames, bookLabel, cellLabel } from './tools.js';

export const pages = [
  ['Portfolio overview', 'grid', 'Claim volumes, incurred amounts and handling mix'],
  ['Technical excellence', 'shield', 'Watchlist activity and reserving discipline'],
  ['Financial movements', 'bank', 'Financial splits and the largest signed changes'],
  ['Operational excellence', 'clock', 'Claims lifecycle, controls and outcomes'],
  ['Line of business', 'layers', 'Portfolio availability and large movements by business line'],
  ['Large movements', 'chart', 'Monthly movement counts and Gross incurred movements'],
  ['Export report', 'report', 'Review the full report and print to PDF'],
];
const basic = [
  ['Open Count', 'Open claims'],
  ['New Count', 'New claims'],
  ['Closing Count', 'Closed claims'],
  ['Reopen Count', 'Reopened claims'],
  ['Incurred Movements', 'Incurred movements (Gross)'],
];
const lifecycle = [
  ['% FNOL within 8 days', 'FNOL within 8 days'],
  ['% Claims First Incurred Net within 90 Days', 'First incurred within 90 days'],
  ['Age to First Ind. Incurred Net', 'Time to first incurred'],
  ['Age to First Ind. Payment', 'Time to first payment'],
  ['Age to Close', 'Time to close'],
];
const technical = [
  ['Open Red', 'Open red'],
  ['New Reds', 'New red'],
  ['Red >90 days last reviewed', 'Red overdue >90d'],
  ['Open Amber', 'Open amber'],
  ['New Ambers', 'New amber'],
  ['Amber >90 days last reviewed', 'Amber overdue >90d'],
];
const reserve = [
  ['Reserve to Settlement: 1st Reserve (Indemnity)', 'First reserve to settlement'],
  ['Reserve to Settlement: 90 days from close', 'Reserve 90 days from close'],
  lifecycle[2],
  lifecycle[1],
];
const controls = [
  'Static Claims #',
  'Static Claims #%',
  'Static OS Reserves $',
  'Static OS Reserves $%',
  'Zero Reserved Claims (>90 days)',
  'Zero Reserved Claims (>180 days)',
  '3/4 Coded Claims (>90 days)',
];
const outcomes = [
  'Receivables Paid',
  'Fraud Identified',
  'Fraud ($)',
  'Recovery (Incurred)',
  'ALAE Movements',
  'ALAE Legal Movements',
  'ALAE Non-Legal Movements',
  'Declinatures Count',
  'Closing Ratio (in %)',
  'Reopen Ratio (in %)',
];
const pc = ['PC - EDI', 'PC - ESS', 'PC - Onshore', 'PC - TPA Direct'];
const hm = [
  'HM - Bulk/Bdx',
  'HM - EDI',
  'HM - ESS Handled',
  'HM - Onshore Follow',
  'HM - Onshore Lead',
  'HM - TPA',
];
const policies = [
  ['prototype', 'Report · $1m / $500k'],
  ['pivot', 'Excel · $1m / all'],
  ['million', 'All groups · $1m+'],
  ['fiveMillion', 'All groups · $5m+'],
  ['all', 'No amount filter'],
];
const rankings = [
  ['movement', 'Individual movement'],
  ['claim', 'Claim number'],
  ['insured', 'Insured'],
  ['excel', 'Insured + year + unit + country'],
];
const display = (arr, key) => arr.find(([k]) => k === key)?.[1];
const combos = (items) => items.map((x) => (typeof x === 'string' ? [x, x] : x));
const annual = (ym) => ym.slice(0, 4) + '01';

export function reportView(model, state) {
  const s = state;
  const refs = [];
  const { country, channel, frequency, ym } = s;
  const scope = { country, channel, supplement: s.supplement };
  const val = (metric, period, extra) => model.get(metric, period, { ...scope, ...extra });
  const quarterly = frequency === 'quarter';
  const curr = quarterly ? P.quarter : P.month;
  const comp = quarterly ? P.qavg : P.mavg;
  const labels = [
    periodLabel('YTD', ym),
    periodLabel(P.prior, ym),
    'Δ',
    quarterly ? 'QTD' : 'Month',
    quarterly ? '4Q avg' : '12M avg',
    'Δ',
  ];
  const activePeriod = quarterly ? 'Quarter to date' : 'Current month';
  const start = ym && quarterly ? quarterStart(ym) : ym;
  const filters = {
    countries: country ? [country] : [],
    end: ym,
    includeBulk: s.bulk,
    edi: s.edi,
    lead: s.lead,
    tpa: s.tpa,
  };
  const history = model.months.filter((m) => m <= ym);
  const historyStart = ym &&
    (s.history === 'all' ? history[0] || ym : s.history === 'year' ? annual(ym) : shiftMonth(ym, -11));
  const monthList = [];
  for (let t = historyStart; t && t <= ym && monthList.length < 2400; t = shiftMonth(t, 1)) monthList.push(t);
  const movementRows = eligible(model.movements, {
    ...filters,
    start: historyStart,
    threshold: s.policy,
  });
  const range = ym ? dateLabel(historyStart) + ' – ' + dateLabel(ym) : '';
  const mark = (kind) => sourceMark(kind, model.books[kind]);
  const origin = (kind, rows) => {
    const book = model.books[kind];
    const where = rows.length === 1 ? cellLabel(book, rows[0].row) : n(rows.length) + ' rows';
    return sourceNames[kind] + ' · ' + bookLabel(book) + ' · ' + where;
  };
  const sourceNote = !model.books.supplement ? 'Country supplement unavailable'
    : !s.supplement ? 'Country supplement off'
    : channel ? 'Channel selection excludes the country supplement' : 'Country supplement on';
  const dates = quarterly ? 'QTD vs prior 4-quarter average' : 'Month vs prior 12-month average';
  const hint = ym ? dates + ' · ' + sourceNote + ' · Select an underlined dash or flagged value for details' : '';
  const amountNote = 'Gross amounts use Incurred Movement in USD with its original sign.';
  const limitations =
    'These Gross amounts cover selected large movements only. Full portfolio totals require a portfolio export by line of business.';
  const noMov = () => empty(model.books.movements
    ? 'No movement records match. Review the country, dates and source filters.'
    : 'Import the large movements workbook to see these figures.');
  function ref(detail, label, cls = '', title = 'Open source rows') {
    const id = refs.push(detail) - 1;
    return `<button class="ref ${cls}" data-ref="${id}" title="${e(title)}">${label}</button>`;
  }
  function gap(metric, caption, reason, extra) {
    if (!ym || !(model.books.portfolio || model.books.supplement)) return '<span class="na">—</span>';
    const id = refs.push({ metric, caption, result: absent(reason), extra }) - 1;
    return `<button class="na gap" data-gap="${id}" title="${e(reason)}" aria-label="${e(metric + ' · ' + caption + ' · ' + reason)}">—</button>`;
  }
  function cell(metric, period, result, extra) {
    const subtotal = result.subtotal != null;
    if (result.value == null && !subtotal)
      return gap(metric, periodLabel(period, ym), result.reason, extra);
    const title =
      origin(result.source, result.rows) + ' · ' +
      periodLabel(period, ym) +
      (subtotal ? ' · Subtotal · ' + result.reason : '') +
      (result.alternative ? ' · Sources differ' : '') +
      (result.missingChannels.length ? ' · Incomplete channels' : '');
    const figure = fmt(result.value ?? result.subtotal, unit(metric)) +
      mark(result.source) +
      (result.alternative || result.missingChannels.length ? '<sup class="warn">!</sup>' : '');
    return ref(
      { metric, caption: periodLabel(period, ym), result, extra },
      subtotal
        ? `<span>${figure}</span><span class="coverage">Subtotal · ${result.covered}/${result.expected} countries</span>`
        : figure,
      subtotal ? 'subtotal' : '',
      title,
    );
  }
  function delta(metric, a, b, p = P.ytd, q = P.prior, extra) {
    const type = unit(metric);
    const sameScope = comparable(a, b);
    const d = sameScope ? change(a.value, b.value, type) : null;
    if (d == null) {
      const caption = periodLabel(p, ym) + ' vs ' + periodLabel(q, ym);
      const missing = [[a, p], [b, q]].filter(([r]) => r.reason)
        .map(([r, period]) => period + ' — ' + r.reason);
      const reason = missing.length ? missing.join(' ')
        : a.partial || b.partial ? 'Channel coverage is incomplete. Select the marked figure to see missing channels.'
        : a.source !== b.source ? 'The two values come from different sources.'
        : !sameScope ? 'The two periods cover different countries, channels or lines of business.'
        : 'A percentage change is undefined when the comparison value is zero.';
      return gap(metric, caption, 'Change unavailable. ' + reason, extra);
    }
    const currentPeriod = periodLabel(p, ym), priorPeriod = periodLabel(q, ym);
    const caption = currentPeriod + ' vs ' + priorPeriod;
    const label = signed(d) + (type === 'rate' ? ' pp' : '%');
    const prior = n(b.value, 10);
    const inputs = n(a.value, 10) + ' − ' + (b.value < 0 ? '(' + prior + ')' : prior);
    const formula = (type === 'rate'
      ? 'Percentage points · (' + inputs + ') × 100'
      : 'Change · (' + inputs + ') ÷ |' + prior + '| × 100') + ' = ' + label;
    // comparable() guarantees both inputs use the same workbook.
    return ref(
      { metric, caption, result: a, extra, comparison: { prior: b, currentPeriod, priorPeriod, formula } },
      label + mark(a.source),
      'delta ' + (d === 0 ? 'flat' : d > 0 ? 'up' : 'down'),
      bookLabel(model.books[a.source]) + ' · ' + caption + ' · ' + formula,
    );
  }
  function pair(metric, p, q, extra) {
    const a = val(metric, p, extra),
      b = val(metric, q, extra);
    return `<td>${cell(metric, p, a, extra)}</td><td>${cell(metric, q, b, extra)}</td><td>${delta(metric, a, b, p, q, extra)}</td>`;
  }
  function comparison(metrics, first = 'Metric') {
    return table(
      [first, ...labels],
      combos(metrics).map(([metric, label, extra]) =>
        !metric
          ? `<tr class="band"><th colspan="7">${e(label)}</th></tr>`
          : `<tr><th scope="row">${e(label)}</th>${pair(metric, P.ytd, P.prior, extra)}${pair(metric, curr, comp, extra)}</tr>`,
      ),
    );
  }
  function overview() {
    const cards = basic
      .filter((_, i) => i !== 3)
      .map(([metric, label]) => {
        const a = val(metric, P.ytd),
          b = val(metric, P.prior);
        return `<section class="kpi"><div>${label}<small>YTD</small></div><strong>${cell(metric, P.ytd, a)}</strong><div class="vs">${delta(metric, a, b)}<span>vs ${ym ? dateLabel(shiftMonth(ym, -12)) + ' YTD' : 'prior year'}</span></div></section>`;
      })
      .join('');
    const byChannel = model.channels
      .filter((ch) => !channel || channel === ch)
      .map((ch) => ['Open Count', ch, { channel: ch }]);
    const options = [['channels', 'Processing channel']];
    if (s.supplement && !channel)
      options.push(['pc', 'Supplement · PC'], ['hm', 'Supplement · handling mix']);
    const mode = options.some(([k]) => k === s.mix) ? s.mix : 'channels';
    const breakdown = mode === 'channels' ? byChannel : combos(mode === 'pc' ? pc : hm);
    const values = breakdown.map(([k, label, extra]) => {
      const result = val(k, P.ytd, extra);
      return { label: label.replace(/^(PC|HM) - /, ''), v: result.value, source: result.source };
    });
    const total = values.reduce((n, { v }) => n + (v || 0), 0);
    const actual = val('Open Count', P.ytd).value;
    const complete = values.length > 0 && values.every(({ v }) => v != null && v >= 0);
    const diff = complete && actual != null && Math.abs(total - actual) > 1e-5;
    const strip =
      complete && total > 0
        ? `<div class="mixstrip">${values.map(({ label, v }, i) => `<div style="width:${(v / total) * 100}%;background:var(--c${i % 6})" title="${e(label)} · ${n(v)}"></div>`).join('')}</div>
      <div class="mixlabels">${values.map(({ label, v, source }, i) => `<span><i style="background:var(--c${i % 6})"></i>${e(label)} <b>${n((v / total) * 100, 1)}%</b> ${mark(source)}</span>`).join('')}</div>`
        : '';
    const warning = diff
      ? info(
          `YTD breakdown totals ${n(total)} vs ${n(actual)} open claims. Difference ${n(total - actual)}. The figures are shown separately.`,
          'amber',
        )
      : '';
    return (
      `<div class="kpis">${cards}</div>` +
      panel('Core portfolio movement', comparison(basic), hint) +
      panel(
        'Open claims by channel',
        strip +
          warning +
          (breakdown.length
            ? comparison(breakdown, 'Channel')
            : empty(ym ? 'Add a channel export or enable the country supplement.' : '—')),
        ym ? 'YTD composition · ' + display(options, mode) : '',
        ym ? select('mix', 'Breakdown', mode, options) : '',
      ) +
      (model.metrics.length
        ? `<details class="explorer"><summary>Explore all ${model.metrics.length} imported metrics</summary>${comparison(model.metrics)}</details>`
        : '')
    );
  }
  function excellence() {
    const trans = ['Green -> Amber', 'Green -> Red', 'Amber -> Red', 'Unchanged G/A/R', 'New Reds'];
    const transTable = table(
      ['Status', 'QTD', 'Previous quarter', 'Δ'],
      trans.map(
        (m) =>
          `<tr><th>${e(m.replace('->', '→'))}</th><td>${cell(m, P.quarter, val(m, P.quarter))}</td><td>—</td><td>—</td></tr>`,
      ),
    );
    return (
      panel('Watchlist effectiveness', comparison(technical), hint) +
      panel(
        'Watchlist transitions',
        transTable,
        'Previous-quarter actuals are absent. A four-quarter average cannot provide this comparison.',
      ) +
      panel(
        'Reserving effectiveness',
        comparison(reserve),
        'Rates use percentage-point changes. For missing totals, choose one channel or enable the country supplement.',
      )
    );
  }
  function operational() {
    return (
      panel('Claims lifecycle', comparison(lifecycle), hint) +
      panel(
        'Operational controls',
        comparison(controls),
        'Static claims and reserves use the definitions in the export.',
      ) +
      panel('Operational outcomes', comparison(outcomes), 'Money in USD · pp means percentage points') +
      panel(
        'Average closed costs',
        comparison(model.metrics.filter((m) => /^avg closed/i.test(m))),
        'Source averages only · no unweighted averaging',
      )
    );
  }
  function moveOptions(top = false) {
    const selects = [
      ['edi', 'EDI'],
      ['lead', 'Lead / follow'],
      ['tpa', 'TPA handled'],
    ]
      .map(([key, label]) =>
        select(key, label, s[key], [['', 'All'], ...unique(model.movements.map((r) => r[key]))]),
      )
      .join('');
    const summary = [s.bulk ? 'Bulk included' : 'Bulk excluded', s.edi, s.lead, s.tpa]
      .filter(Boolean)
      .join(' · ');
    return `<div class="movement-controls"><div class="fields">${
      top
        ? select('ranking', 'Rank by', s.ranking, rankings) +
          select('topPolicy', 'Amount per row', s.topPolicy, policies) +
          select('topPeriod', 'Rank period', s.topPeriod, [
            ['report', activePeriod],
            ['month', 'Reporting month'],
            ['quarter', 'Quarter to date'],
            ['year', 'Year to date'],
          ])
        : select('policy', 'Amount per row', s.policy, policies) +
          select('history', 'History', s.history, [
            ['all', 'All available'],
            ['year', 'Year to date'],
            ['12', 'Last 12 months'],
          ])
    }</div>
      <details><summary>Movement filters · ${e(summary)}</summary><div class="fields">${selects}<label class="toggle"><input type="checkbox" id="bulk" ${s.bulk ? 'checked' : ''}>Include Bulk / BDX</label></div></details></div>`;
  }
  function movementRef(rows, title, label) {
    return ref({ rows, title }, label + mark('movements'), '', origin('movements', rows));
  }
  function financial() {
    const splits = [
      basic[4],
      ['', 'Movement size'],
      ['Movements >=$5m', 'Movements ≥ $5m'],
      ['Movements <$5m', 'Movements < $5m'],
      ['', 'Trigger year'],
      'Current-year development',
      'Prior-year development',
      ['', 'Net and ceded'],
      'Net and Treaty',
      'Ceded CAP/FAC',
    ];
    const topStart = ym && { report: start, month: ym, quarter: quarterStart(ym), year: annual(ym) }[
      s.topPeriod
    ];
    const filtered = eligible(model.movements, { ...filters, start: topStart, threshold: s.topPolicy });
    const top = rank(filtered, s.ranking);
    const rankTable = (items) =>
      items.length
        ? table(
            ['Insured', 'UW year', 'Unit', 'Country', 'Gross USD'],
            items.map(
              (item) =>
                `<tr><th>${ref({ rows: item.rows, title: 'Ranked movements' }, e(item.insured || 'Unspecified'), '', origin('movements', item.rows))}</th><td>${e(item.year)}</td><td>${e(item.unit)}</td><td>${e(item.country)}</td><td>${movementRef(item.rows, 'Ranked movements', money(item.amount))}</td></tr>`,
            ),
            'ranking',
          )
        : empty('No qualifying records for this direction.');
    const rule =
      display(rankings, s.ranking) +
      ' · ' +
      dateLabel(topStart) +
      ' – ' +
      dateLabel(ym) +
      ' · ' +
      display(policies, s.topPolicy);
    const checks = [
      [2, 3],
      [5, 6],
      [8, 9],
    ]
      .map(([i, j]) => {
        const m1 = combos([splits[i]])[0][0],
          m2 = combos([splits[j]])[0][0];
        const a = val(m1, P.ytd).value,
          b = val(m2, P.ytd).value,
          c = val('Incurred Movements', P.ytd).value;
        if ([a, b, c].includes(null) || Math.abs(a + b - c) < 0.01) return '';
        return info(
          `${splits[i - 1][1]} · YTD components differ from Gross incurred movements by ${fmt(a + b - c, 'money')}.`,
          'amber',
        );
      })
      .join('');
    return (
      panel(
        'Financial bridge',
        comparison(splits) + checks,
        'Portfolio amounts · USD · ' + sourceNote + ' · Country-level splits are shown independently',
      ) +
      panel(
        'Top five movements',
        !model.books.movements ? noMov() : moveOptions(true) +
          `<p class="caption">${e(rule)} · Row filters apply before ranking. ${amountNote}</p>` +
          `<div class="two"><div><h3 class="red">Adverse</h3>${rankTable(top.adverse)}</div><div><h3 class="green">Favourable</h3>${rankTable(top.favourable)}</div></div>`,
        model.books.movements ? 'Large movements · Select an insured or amount to review the Excel cells' : '',
      )
    );
  }
  function byLine() {
    if (!ym)
      return panel('Portfolio by line of business', empty('Import a portfolio export with a line-of-business column.')) +
        panel('Selected large movements by UW group', noMov());
    const lines = model.lines.filter((x) => !/^all( lines)?$/i.test(x));
    const metrics = [basic[0], basic[1], basic[2], basic[4]];
    const year = shiftMonth(ym, -12);
    const current = eligible(model.movements, { ...filters, start: annual(ym), threshold: s.policy });
    const previous = eligible(model.movements, {
      ...filters,
      start: annual(year),
      end: year,
      threshold: s.policy,
    });
    const data = unique([...current, ...previous].map((r) => r.group)).map((g) => {
      const a = current.filter((r) => r.group === g),
        b = previous.filter((r) => r.group === g);
      const sum = summarize(a),
        prior = summarize(b);
      const direction = (name, count, sign) => {
        if (!a.length) return '—';
        return count ? movementRef(a.filter((r) => Math.sign(r.amount) === sign),
          g + ' · ' + name + ' · ' + labels[0], n(count)) : '0' + mark('movements');
      };
      return `<tr><th>${e(g)}</th>
        <td>${a.length ? movementRef(a, g + ' · Gross ' + labels[0], money(sum.amount)) : '—'}</td>
        <td>${b.length ? movementRef(b, g + ' · Gross ' + labels[1], money(prior.amount)) : '—'}</td>
        <td>${direction('Adverse', sum.adverse, 1)}</td>
        <td>${direction('Favourable', sum.favourable, -1)}</td></tr>`;
    });
    return (
      panel(
        'Portfolio by line of business',
        lines.length
          ? table(
              ['Line', 'Metric', ...labels.slice(0, 3)],
              lines.flatMap((lob) =>
                metrics.map(
                  ([metric, label]) =>
                    `<tr><th>${e(lob)}</th><td>${label}</td>${pair(metric, P.ytd, P.prior, { lob })}</tr>`,
                ),
              ),
            )
          : info(
              'The portfolio export has no line-of-business field. Supply a LoB or Line of Business column with Open Count, New Count, Closing Count and Incurred Movements (Gross) to populate this view.',
              'amber',
            ),
        'Year to date · source values only',
      ) +
      panel(
        'Selected large movements by UW group',
        info(limitations) +
          (data.length
            ? table(['UW group', 'Gross ' + labels[0], 'Gross ' + labels[1], 'Adverse YTD', 'Favourable YTD'], data)
            : noMov()),
        display(policies, s.policy) + ' · ' + amountNote,
      )
    );
  }
  function charts(showAll = false) {
    const views = ['large', 'small'];
    const list = showAll ? groups : s.band === 'large' ? groups.slice(0, 4) : groups.slice(4);
    const unknown = unique(model.movements.map((r) => r.group).filter((x) => !groups.includes(x)));
    const header = panel(
      'Monthly activity',
      (model.books.movements ? moveOptions() : noMov()) +
        `<div class="legend"><span><i class="adv"></i>Adverse count</span><span><i class="fav"></i>Favourable count</span><span><i class="line"></i>Gross incurred movement · USD m</span></div>` +
        (unknown.length ? info('Outside the eight chart groups — ' + unknown.join(', '), 'amber') : '') +
        (s.policy === 'pivot'
          ? info(
              'Excel mode applies no minimum to Motor, Marine, Aerospace and Specialty. Source coverage below $1m is unconfirmed.',
              'amber',
            )
          : '') +
        (showAll
          ? ''
          : `<div class="tabs">${views.map((id, i) => `<button data-band="${id}" aria-pressed="${id === s.band}">${i ? 'Motor, Marine, Aerospace, Specialty' : 'Property, Casualty, IFL, Cyber'}</button>`).join('')}</div>`),
      model.books.movements ? range + ' · ' + amountNote : '',
    );
    const cards = list.map((g) => {
      const rows = movementRows.filter((r) => r.group === g);
      const summary = summarize(rows);
      const map = new Map(monthly(rows).map((o) => [o.month, o]));
      const series = monthList.map(
        (month) => map.get(month) || { month, count: 0, amount: 0, adverse: 0, favourable: 0 },
      );
      const minimum = {
        prototype: groups.indexOf(g) < 4 ? '$1m+' : '$500k+',
        pivot: groups.indexOf(g) < 4 ? '$1m+' : 'All amounts',
        million: '$1m+',
        all: 'All amounts',
        fiveMillion: '$5m+',
      }[s.policy];
      const body = rows.length
        ? `<div class="chart">${movementChart(g, series)}</div><div class="totals"><span>${n(summary.adverse)} adverse</span><span>${n(summary.favourable)} favourable</span>${movementRef(rows, g + ' · ' + range, 'Gross ' + money(summary.amount) + ' ' + icon('right'))}</div>`
        : noMov();
      return panel(g, model.books.movements ? body : empty('—'),
        model.books.movements ? minimum + ' per row · ' + n(rows.length) + ' movements' : '',
        rows.length ? mark('movements') : '', 'chartcard');
    });
    const grid = (items) => `<div class="two charts">${items.join('')}</div>`;
    if (showAll)
      return (
        header +
        grid(cards.slice(0, 4)) +
        `<div class="second-band"><h2>Large movements · continued</h2><p class="caption">Local workbooks · ${e(country || 'All countries')} · ${range} · Red bars = adverse · Teal = favourable · Line = Gross incurred movement (USD m)</p>` +
        grid(cards.slice(4)) +
        '</div>'
      );
    return (
      header +
      grid(cards) +
      `<p class="caption">Select a month or total to see the underlying movements. Gaps indicate no matching records. Empty months are not treated as zero.</p>`
    );
  }
  function page(id, print = false) {
    const body = [overview, excellence, financial, operational, byLine, () => charts(print)][id]();
    const scopeNote =
      model.books.movements && (id === 2 || id === 4 || id === 5)
        ? info(
            `Movement records use the country filter only from the portfolio controls. ${[s.bulk ? 'Bulk included' : 'Bulk excluded', s.edi, s.lead, s.tpa].filter(Boolean).join(' · ')}. ${id === 2 ? '' : display(policies, s.policy)}`,
          )
        : '';
    return body + scopeNote;
  }
  return { page, refs, movementRows, range, hint };
}
