// Two independent scales. The count bars always start at zero. The signed
// amount line may cross zero, and breaks wherever no records were supplied.
const W = 540,
  H = 245,
  left = 57,
  right = 502,
  top = 31,
  bottom = 207;
const names = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const money = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 21 });
const num = (value) => Number(value.toFixed(2));
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (ch) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[ch],
  );

function niceStep(value) {
  const order = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].find((n) => n * order >= value) * order;
}

function scales(rows) {
  let min = 0,
    max = 0,
    count = 0;
  for (const row of rows) {
    min = Math.min(min, row.amount / 1e6);
    max = Math.max(max, row.amount / 1e6);
    count = Math.max(count, row.adverse, row.favourable);
  }
  const step = niceStep((max - min || 1) / 5);
  const lo = Math.floor(min / step),
    hi = Math.ceil(max / step);
  const intervals = hi - lo || 5;
  const countStep = Math.max(1, Math.ceil(niceStep((count || 1) / intervals)));
  const height = (bottom - top) / intervals;
  const y = (millions) => num(bottom - (millions / step - lo) * height);
  const bar = (n) => num((n / countStep) * height);
  const guides = [];
  for (let i = 0; i <= intervals; i++) {
    const tick = Number(((lo + i) * step).toPrecision(8));
    const pos = num(bottom - i * height);
    guides.push(`<line x1="${left}" x2="${right}" y1="${pos}" y2="${pos}" stroke="${tick === 0 ? '#acbbc8' : '#e4eaf0'}"/>
      <text x="${left - 8}" y="${pos + 4}" text-anchor="end">${tick}</text>
      <text x="${right + 8}" y="${pos + 4}">${i * countStep}</text>`);
  }
  return { y, bar, guides: guides.join('') };
}

function monthNumber(month) {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(4)) - 1;
}

function monthLabel(index) {
  return names[index % 12] + ' ' + Math.floor(index / 12);
}

function hitArea(row, group, x, width) {
  const label = monthLabel(monthNumber(row.month));
  const amount = 'Gross USD ' + money.format(row.amount);
  const counts = row.adverse + ' adverse · ' + row.favourable + ' favourable';
  // Place the readout on the opposite side so the selected bars remain visible.
  return `<g class="mc-month" role="button" tabindex="0" data-group="${group}" data-month="${row.month}"
      aria-label="${group}, ${label}, ${amount}, ${counts}. Show details">
    <rect class="mc-hit" x="${num(x - width / 2)}" y="${top - 5}" width="${num(width)}" height="${bottom - top + 10}" rx="2" fill="#244574" fill-opacity="0"/>
    <g class="mc-readout" transform="translate(${x > W / 2 ? left + 2 : right - 215},${top + 2})" visibility="hidden" pointer-events="none" fill="white">
      <rect width="213" height="69" rx="6" fill="#142f4c"/>
      <text x="12" y="18" font-size="11" fill="#c4d8eb">${label} · ${row.count} ${row.count === 1 ? 'record' : 'records'}</text>
      <text x="12" y="39" font-weight="600" font-size="13">${amount}</text>
      <text x="12" y="57" font-size="12">${counts}</text>
    </g>
  </g>`;
}

export function movementChart(group, data) {
  const title = escape(group);
  if (data.some((row) => typeof row.month !== 'string' || !/^\d{4}(0[1-9]|1[0-2])$/.test(row.month))) {
    throw new RangeError('Expected YYYYMM chart periods');
  }
  const rows = data.filter((row) => row.count > 0);
  if (!rows.length) return '<p class="mc-empty" role="status">No matching movements</p>';
  if (
    rows.some(
      (row) =>
        !Number.isFinite(row.amount) ||
        ![row.count, row.adverse, row.favourable].every((n) => Number.isSafeInteger(n) && n >= 0),
    )
  ) {
    throw new TypeError('Expected numeric movement amounts and counts');
  }
  const { y, bar, guides } = scales(rows);
  const start = monthNumber(data[0].month);
  const span = monthNumber(data.at(-1).month) - start + 1;
  const slot = (right - left) / span;
  const centre = (offset) => num(left + (offset + 0.5) * slot);
  const width = num(Math.min(19, slot * 0.32));
  const gap = Math.min(2, slot * 0.08);
  const columns = [],
    labels = [],
    line = [],
    dots = [],
    targets = [];
  let previous;
  for (const row of rows) {
    const month = monthNumber(row.month);
    const x = centre(month - start),
      py = y(row.amount / 1e6);
    const column = (count, pos, colour) => {
      if (count)
        columns.push(
          `<rect x="${num(pos)}" y="${num(bottom - bar(count))}" width="${width}" height="${bar(count)}" fill="${colour}" rx="1"/>`,
        );
    };
    column(row.adverse, x - width - gap / 2, '#bd5645');
    column(row.favourable, x + gap / 2, '#10867a');
    line.push(`${month === previous + 1 ? 'L' : 'M'}${x} ${py}`);
    previous = month;
    dots.push(`<circle cx="${x}" cy="${py}" r="3" fill="#244574" stroke="#fff" stroke-width="1.3"/>`);
    targets.push(hitArea(row, title, x, slot));
  }
  // Always show both endpoints, including short ranges and year boundaries.
  const minSpacing = Math.ceil(64 / slot);
  const ticks = Math.min(6, 1 + Math.floor((span - 1) / minSpacing));
  for (let i = 0; i < ticks; i++) {
    const offset = Math.round((i * (span - 1)) / (ticks - 1 || 1));
    labels.push(
      `<text x="${centre(offset)}" y="230" text-anchor="middle">${monthLabel(start + offset)}</text>`,
    );
  }
  const path = line.join(' ');
  return `<svg class="mc-chart" role="group" aria-label="${title} monthly movements. Line shows signed Gross incurred movement in USD. Bars show adverse and favourable counts." width="100%" viewBox="0 0 ${W} ${H}"
      style="display:block;height:auto;font:11.5px system-ui,sans-serif;font-variant-numeric:tabular-nums" fill="#536577">
    <style>
      .mc-month {cursor:pointer;outline:none}
      @media screen {
        .mc-month:is(:hover,:focus-visible) .mc-hit {fill-opacity:.09;stroke:#244574;stroke-width:1.3}
        .mc-month:is(:hover,:focus-visible) .mc-readout {visibility:visible}
        .mc-chart:has(.mc-month:hover) .mc-month:not(:hover) .mc-readout {visibility:hidden}
      }
    </style>
    <g aria-hidden="true">
      <text x="${left}" y="13" font-weight="600">Gross incurred movement (USD m)</text>
      <text x="${right}" y="13" text-anchor="end" font-weight="600">Count</text>
      ${guides}${labels.join('')}${columns.join('')}
      <g fill="none" stroke-linejoin="round">
        <path d="${path}" stroke="white" stroke-width="4.5"/>
        <path d="${path}" stroke="#244574" stroke-width="2"/>
      </g>
      ${dots.join('')}
    </g>
    ${targets.join('')}
  </svg>`;
}
