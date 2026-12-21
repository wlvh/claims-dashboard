// Synthetic teaching data. The model below generates consistent sample values only.
// Uploaded workbooks never use these assumptions to fill in absent measures.
const countries = ['France', 'Germany', 'Netherlands', 'Australia', 'United Kingdom'];
const channels = ['EDI', 'ESS Claims', 'Onshore', 'TPA Direct Input'];
const periods = [
  'Current Month',
  'Prior 12 Month Avg',
  'Current QTD',
  'Prior 4 Qtr Avg',
  'Current YTD',
  'Prior YTD',
];

// All measures used for constructing a country total here are additive inputs.
// A current open inventory is a snapshot, not the sum of each month's inventory.
function inputs(country, channel, period) {
  const base = [47500, 35200, 12600, 18200, 32100][country];
  const scale = [0.21, 0.24, 0.4, 0.15][channel];
  const trend = Math.sin(country * 3 + channel + 0.78);
  const prior = [0, 0.6, 0, 0.75, 0, 1][period];
  const volume = [1, 1, 1, 3, 10, 10][period];
  const timeVariation = Math.cos(channel * 2.4 + country + ((period === 2 ? 0 : period) * Math.PI) / 2);
  const open = Math.round(base * scale * (1 + prior * (trend * 0.18 - 0.048)));
  const created = Math.round(open * volume * (0.056 + 0.012 * trend + 0.004 * timeVariation));
  const closed = Math.round(created * (0.98 + 0.1 * timeVariation - 0.044 * trend));
  const reopened = Math.round(closed * (0.081 + 0.014 * timeVariation));
  const indemnity = created * Math.round(17500 + 4800 * trend + 1800 * timeVariation);
  const legal = Math.round(indemnity * (0.04 + 0.019 * trend));
  const nonLegal = Math.round(indemnity * (0.024 + 0.008 * timeVariation));
  const staticClaims = Math.round(open * (0.138 + 0.035 * trend));
  const reserves = open * (18045 + country * 177 + channel * 349);
  const newRed = Math.round(created * (0.002 + 0.0004 * trend));
  const amberRed = Math.round(newRed * 0.38);
  return {
    open,
    created,
    closed,
    reopened,
    indemnity,
    legal,
    nonLegal,
    staticClaims,
    reserves,
    staticReserves: Math.round(reserves * (0.12 + 0.03 * timeVariation)),
    newRed,
    amberRed,
    newAmber: Math.round(created * (0.003 + 0.0008 * timeVariation)),
    openRed: Math.round(open * (0.0011 + 0.00037 * trend)),
    openAmber: Math.round(open * (0.0019 + 0.00032 * trend)),
    reported: Math.round(created * (0.893 + 0.064 * trend + 0.01 * timeVariation)),
    incurred90: Math.round(created * (0.92 + 0.04 * timeVariation)),
    closeDays: closed * (340 + 78 * channel + 46 * timeVariation),
    incurredDays: created * (24 + channel * 7 + 4 * trend + timeVariation),
    paymentDays: created * (128 + channel * 34 + 8 * timeVariation),
    initialReserve: Math.round(indemnity * (0.84 + 0.15 * trend + 0.07 * timeVariation)),
    lateReserve: Math.round(indemnity * (1 + 0.09 * timeVariation)),
    declined: Math.round(created * (0.019 + 0.006 * trend)),
    fraud: Math.round(created * (0.005 + 0.001 * timeVariation)),
    received: Math.round(indemnity * (0.061 - 0.019 * trend)),
    recovery: Math.round(indemnity * (0.087 + 0.019 * timeVariation)),
    zero90: Math.round(open * 0.0024),
    zero180: Math.round(open * 0.0016),
    coded: Math.round(open * 0.0029),
    overdueRed: Math.round(open * 0.00014),
    overdueAmber: Math.round(open * 0.00023),
  };
}

function metrics(v) {
  const expense = v.legal + v.nonLegal;
  const incurred = v.indemnity + expense;
  return {
    'Open Count': v.open,
    'New Count': v.created,
    'Closing Count': v.closed,
    'Reopen Count': v.reopened,
    'Closing Ratio (in %)': v.closed / v.created,
    'Reopen Ratio (in %)': v.reopened / v.closed,
    'Incurred Movements': incurred,
    'Indemnity Movements': v.indemnity,
    'ALAE Movements': expense,
    'ALAE Legal Movements': v.legal,
    'ALAE Non-Legal Movements': v.nonLegal,
    '% Claims First Incurred Net within 90 Days': v.incurred90 / v.created,
    '% FNOL within 8 days': v.reported / v.created,
    'Age to Close': v.closeDays / v.closed,
    'Age to First Ind. Incurred Net': v.incurredDays / v.created,
    'Age to First Ind. Payment': v.paymentDays / v.created,
    '3/4 Coded Claims (>90 days)': v.coded,
    'Amber >90 days last reviewed': v.overdueAmber,
    'Red >90 days last reviewed': v.overdueRed,
    'Open Red': v.openRed,
    'Open Amber': v.openAmber,
    'New Reds': v.newRed,
    'New Ambers': v.newAmber,
    'Avg Closed ALAE': expense / v.closed,
    'Avg Closed ALAE to Indemnity Ratio': expense / v.indemnity,
    'Avg Closed Incurred': incurred / v.closed,
    'Avg Closed Indemnity': v.indemnity / v.closed,
    'Avg Closed Legal': v.legal / v.closed,
    'Avg Closed Non Legal': v.nonLegal / v.closed,
    'Declinatures Count': v.declined,
    'Fraud ($)': v.fraud * 15387,
    'Fraud Identified': v.fraud,
    'Receivables Paid': v.received,
    'Recovery (Incurred)': v.recovery,
    'Reserve to Settlement: 1st Reserve (Indemnity)': v.initialReserve / v.indemnity,
    'Reserve to Settlement: 90 days from close': v.lateReserve / v.indemnity,
    'Static Claims #': v.staticClaims,
    'Static Claims #%': v.staticClaims / v.open,
    'Static OS Reserves $': v.staticReserves,
    'Static OS Reserves $%': v.staticReserves / v.reserves,
    'Zero Reserved Claims (>180 days)': v.zero180,
    'Zero Reserved Claims (>90 days)': v.zero90,
  };
}

function extras(v, parts, country) {
  const incurred = v.indemnity + v.legal + v.nonLegal;
  const large = Math.round(incurred * (0.35 + 0.03 * country));
  const current = Math.round(incurred * (0.73 - 0.04 * country));
  const ceded = Math.round(incurred * (0.17 + 0.012 * country));
  const bulk = Math.round(parts[0].open * 0.32);
  const follow = Math.round(parts[2].open * 0.39);
  return {
    'Amber -> Red': v.amberRed,
    'Green -> Amber': v.newAmber,
    'Green -> Red': v.newRed - v.amberRed,
    'Unchanged G/A/R': Math.max(0, Math.round(v.open * 0.13) - v.newAmber - v.newRed),
    'Movements <$5m': incurred - large,
    'Movements >=$5m': large,
    'Current-year development': current,
    'Prior-year development': incurred - current,
    'Ceded CAP/FAC': ceded,
    'Net and Treaty': incurred - ceded,
    'HM - Bulk/Bdx': bulk,
    'HM - EDI': parts[0].open - bulk,
    'HM - ESS Handled': parts[1].open,
    'HM - Onshore Follow': follow,
    'HM - Onshore Lead': parts[2].open - follow,
    'HM - TPA': parts[3].open,
    'PC - EDI': parts[0].open,
    'PC - ESS': parts[1].open,
    'PC - Onshore': parts[2].open,
    'PC - TPA Direct': parts[3].open,
  };
}

function addMetrics(rows, country, channel, period, data) {
  for (const [metric, amount] of Object.entries(data)) {
    const rate = /%|Ratio|Reserve to Settlement/.test(metric);
    const value = Number(amount.toFixed(rate ? 4 : 2));
    rows.push({ metric, country, channel, period, value, row: rows.length + 2 });
  }
}

function addMovements(rows) {
  // A fixed seed means the browser demo and its downloadable workbooks match.
  let seed = 1739;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const groups = ['Property', 'Casualty', 'IFL', 'Cyber', 'Motor', 'Marine', 'Aerospace', 'Specialty'];
  const units = [
    'Commercial Property',
    'Casualty',
    'Financial Lines',
    'Cyber',
    'Motor',
    'Marine',
    'Aerospace',
    'Specialty',
  ];
  const companies = [
    'Aster',
    'Larch',
    'Fern',
    'Alder',
    'Orchid',
    'Brook',
    'Indigo',
    'Elm',
    'Pine',
    'Cobalt',
    'Cedar',
    'Hazel',
    'Birch',
    'Willow',
    'Heather',
    'Flint',
  ];
  for (let i = 0; i < 22; i++) {
    const month = String(2025 + Math.floor(i / 12)) + String((i % 12) + 1).padStart(2, '0');
    for (const [g, group] of groups.entries()) {
      for (const [c, country] of countries.entries()) {
        const count = 2 + Math.floor(random() * (g < 2 ? 10 : 6));
        for (let j = 0; j < count; j++) {
          const id = (i + 2 * c + j) % companies.length;
          const value = 500000 + Math.pow(random(), 2.4) * (g < 2 ? 9100000 : 5900000);
          const amount = ((random() < 0.29 ? -1 : 1) * Math.round(value * 100)) / 100;
          const lead = random() > 0.55 ? 'Lead' : 'Follow';
          rows.push({
            insured: 'Demo ' + companies[id] + ' ' + (c + 1),
            year: String(2019 + (id % 7)),
            unit: units[g],
            country,
            group,
            month,
            claim: 'EX-' + [c + 1, g + 1, 1000 + id].join('-'),
            amount,
            bulk: random() < 0.09 ? 'Yes' : 'No',
            edi: random() < 0.3 ? 'EDI' : 'Non-EDI',
            lead,
            tpa: random() < 0.16 ? 'Yes' : 'No',
            plob: group + ' - ' + lead,
            row: rows.length + 4,
          });
        }
      }
    }
  }
}

export function demoBooks() {
  const book = (kind) => ({
    kind,
    rows: [],
    month: '202610',
    warnings: [],
    name: 'demo-' + kind + '.xlsx',
    skipped: 0,
  });
  const portfolio = book('portfolio');
  const supplement = book('supplement');
  const movements = book('movements');
  for (const [c, country] of countries.entries()) {
    for (const [p, period] of periods.entries()) {
      const parts = channels.map((_, h) => inputs(c, h, p));
      const total = {};
      for (const [h, v] of parts.entries()) {
        addMetrics(portfolio.rows, country, channels[h], period, metrics(v));
        for (const [key, value] of Object.entries(v)) total[key] = (total[key] || 0) + value;
      }
      addMetrics(supplement.rows, country, null, period, {
        ...metrics(total),
        ...extras(total, parts, c),
      });
    }
  }
  addMovements(movements.rows);
  return { portfolio, supplement, movements };
}
