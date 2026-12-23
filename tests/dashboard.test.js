import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const executablePath = [
  process.env.CHROMIUM_PATH,
  chromium.executablePath(),
  '/usr/lib/chromium/chromium',
].find((path) => path && existsSync(path));

test(
  'offline report imports XLSX files, isolates partial inputs, drills through and prints all sections',
  {
    skip: executablePath ? false : 'Install Chromium to run the dashboard integration test',
    timeout: 90_000,
  },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'claims-fixtures-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync(process.execPath, ['scripts/samples.mjs', dir]);
    const fixtures = ['portfolio', 'movements', 'supplement'].map((kind) =>
      join(dir, 'demo-' + kind + '.xlsx'),
    );

    const browser = await chromium.launch({ executablePath });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(15_000);
    const errors = [],
      requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) requests.push(request.url());
    });
    const find = (selector) => page.locator(selector);
    const click = (selector) => find(selector).click();
    const section = (index) => click('nav [data-page="' + index + '"]');
    const openSources = () => click('header [data-act="import"]');
    const apply = () => click('#drawer [data-act="apply"]');
    const close = () => click('#drawer [data-act="close"]');
    const mark = (kind) => '.source-mark[data-source="' + kind + '"]';
    const emptyMetrics = async () => {
      assert.deepEqual(await find('.kpi strong').allInnerTexts(), ['—', '—', '—', '—']);
      assert.equal(await find('main [data-ref], main .mc-month').count(), 0);
    };
    const emptyReport = async () => {
      assert.equal(await find('header .badge').textContent(), 'No data loaded');
      await emptyMetrics();
      assert.doesNotMatch(await find('#workspace').innerText(), /Demo data|France|Oct 2026|NaN/);
    };
    const chooseOne = async (kind, file) => {
      await openSources();
      assert.equal(await find('#drawer [data-act="demo"], #drawer [data-remove]').count(), 0);
      assert.equal(await find('#month').inputValue(), '');
      assert.equal(await find('#drawer [data-act="apply"]').isDisabled(), true);
      await find('#files').setInputFiles(file);
      await find('[data-remove="' + kind + '"]').waitFor();
      assert.equal(await find('[data-remove]').count(), 1);
      // The workbook is staged until the user applies it.
      await emptyReport();
    };

    // Run the single-file artifact that a reviewer opens, without a local web server.
    await page.goto(pathToFileURL(resolve('claims-dashboard.html')).href);
    await emptyReport();
    for (let i = 1; i < 6; i++) {
      await section(i);
      assert.equal(await find('main [data-ref], main .mc-chart, main .delta').count(), 0);
      assert.doesNotMatch(await find('main').innerText(), /Unknown|NaN|undefined|Demo data|2026/);
    }
    await section(0);
    await chooseOne('supplement', fixtures[2]);
    await close();
    await emptyReport();

    // A channel export can populate counts but cannot supply an aggregate rate.
    await chooseOne('portfolio', fixtures[0]);
    assert.equal(await find('#enable').count(), 0);
    await apply();
    assert.equal(await find('header .badge').textContent(), 'Local workbooks');
    assert.match(await find('.ribbon').innerText(), /Partial report/);
    assert.match(await find('.ribbon').innerText(), /In use · Portfolio extract/);
    assert.match(await find('.kpi [data-ref]').first().getAttribute('title'), /demo-portfolio\.xlsx/);
    assert.equal(await find('.kpi strong').first().innerText(), '18,200');
    await section(3);
    assert.equal(await find('main table tbody tr').first().locator('td').first().innerText(), '—');
    await section(5);
    assert.equal(await find('.chartcard').count(), 4);
    assert.equal(await find('.mc-month').count(), 0);

    // A failed replacement must leave the active report intact.
    await openSources();
    await find('#files').setInputFiles({
      name: 'broken.xlsx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('invalid file'),
    });
    await page.getByText(/Import cancelled/).waitFor();
    assert.equal(await find('[data-remove]').count(), 1);
    await close();
    assert.equal(await find('.mc-month').count(), 0);

    // A supplement added after the portfolio defaults on. The user can still opt out.
    await openSources();
    await find('#files').setInputFiles(fixtures[2]);
    await find('[data-remove="supplement"]').waitFor();
    assert.equal(await find('#enable').isChecked(), true);
    await apply();
    await section(3);
    assert.ok(await find('main table').first().locator(mark('supplement')).count());
    await openSources();
    await find('#enable').uncheck();
    await apply();

    // Adding movements keeps the user's choice for the existing supplement.
    await openSources();
    await find('#files').setInputFiles(fixtures[1]);
    await find('[data-remove="movements"]').waitFor();
    assert.equal(await find('#enable').isChecked(), false);
    await apply();
    assert.match(await find('.ribbon').innerText(), /2 of 3 loaded sources enabled/);

    // The next supplement starts enabled, even after the prior file was turned off.
    await openSources();
    await find('#files').setInputFiles({
      name: 'revised-country.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: readFileSync(fixtures[2]),
    });
    await find('#drawer').getByText(/revised-country\.xlsx/).first().waitFor();
    assert.equal(await find('#enable').isChecked(), true);
    await apply();
    assert.match(await find('.kpi [data-ref]').first().getAttribute('title'), /revised-country\.xlsx/);

    // A new session must discard the previously applied report.
    await page.reload();
    await emptyReport();
    await chooseOne('movements', fixtures[1]);
    await apply();
    await section(5);
    assert.ok((await find('.mc-month').count()) > 0);
    await section(0);
    await emptyMetrics();

    // Clear without a page reload and check the next import starts with no sources.
    await openSources();
    page.once('dialog', (dialog) => dialog.accept());
    await click('#drawer [data-act="clear"]');
    await emptyReport();
    await chooseOne('supplement', fixtures[2]);
    assert.equal(await find('#enable').isChecked(), true);
    await apply();
    await find('.kpi [data-ref]').first().click();
    assert.match(await find('#drawer').innerText(), /demo-supplement\.xlsx/);
    await close();
    await section(5);
    assert.equal(await find('.mc-month').count(), 0);

    // Exercise the three-file selection in one operation from a blank report.
    await page.reload();
    await emptyReport();
    await openSources();
    await find('#files').setInputFiles(fixtures);
    await find('[data-remove="movements"]').waitFor();
    assert.equal(await find('[data-remove]').count(), 3);
    assert.equal(await find('#month').inputValue(), '2026-10');
    assert.equal(await find('#enable').isChecked(), true);
    await apply();
    assert.match(await find('.ribbon').innerText(), /3 of 3 loaded sources enabled/);
    const key = (await find('.source-key').allTextContents()).join(' ');
    for (const kind of ['portfolio', 'supplement', 'movements'])
      assert.ok(key.includes('demo-' + kind + '.xlsx'));
    assert.ok(await find('.kpi').first().locator(mark('portfolio')).count());
    await section(2);
    const bridge = find('main table').first();
    assert.ok(await bridge.locator(mark('portfolio')).count());
    assert.ok(await bridge.locator(mark('supplement')).count());
    await bridge.locator(mark('supplement')).first().click();
    assert.match(await find('#drawer').innerText(), /demo-supplement\.xlsx · Export · Column D/);
    assert.match(await find('#drawer tbody tr').first().innerText(), /^D\d+/);
    await close();
    assert.ok(await find('main .panel').locator(mark('movements')).count());

    // Disable manually, then restore the supplement from a missing value's dialog.
    await openSources();
    await find('#enable').uncheck();
    await apply();
    assert.match(await find('.ribbon').innerText(), /2 of 3 loaded sources enabled/);
    await section(2);
    assert.equal(await bridge.locator(mark('supplement')).count(), 0);
    await find('main table .gap').first().click();
    assert.match(await find('#drawer').innerText(), /supplement has matching rows but is off/);
    await click('#drawer [data-act="import"]');
    assert.equal(await find('#enable').isChecked(), false);
    await find('#enable').check();
    await apply();
    await section(0);
    assert.equal(await find('header .badge').textContent(), 'Local workbooks');
    assert.match(await find('.ribbon').innerText(), /supplement enabled/i);
    assert.match(await find('.kpi').last().innerText(), /Incurred movements \(Gross\)/);
    await find('#country').selectOption('France');
    const kpi = find('.kpi strong').first();
    assert.equal(await kpi.innerText(), '47,500');
    await find('.kpi .delta').first().click();
    assert.match(await find('#drawer').innerText(), /47,500.*48,936.*-2\.9%/);
    assert.equal(await find('#drawer table').count(), 2);
    assert.match(await find('#drawer tbody tr').first().innerText(), /^G\d+/);
    await close();
    await kpi.locator('[data-ref]').click();
    assert.equal(await find('#drawer tbody tr').count(), 4);
    assert.match(await find('#drawer').textContent(), /demo-portfolio\.xlsx/);
    await close();
    await find('#channel').selectOption('EDI');
    assert.equal(await kpi.innerText(), '9,975');
    assert.equal(await find('main table').locator(mark('supplement')).count(), 0);
    await find('#channel').selectOption('');
    await find('#frequency').selectOption('month');
    assert.match(await find('main table').first().textContent(), /12M avg/);
    await find('#frequency').selectOption('quarter');
    await find('#commentary textarea').fill('Review <watchlist> & follow up.');

    await section(1);
    assert.match(await find('main').textContent(), /Previous quarter/);
    await section(2);
    assert.match(await find('main table').first().innerText(), /Net and Treaty/);
    assert.match(await find('.ranking').first().innerText(), /Gross USD/);
    assert.match(await find('.ranking').last().innerText(), /−\$/);
    await find('#ranking').selectOption('claim');
    await find('.ranking [data-ref]').first().click();
    await find('#drawer[open]').waitFor();
    assert.match(await find('#drawer').innerText(), /Incurred movement \(Gross\)/);
    assert.match(await find('#drawer').innerText(), /Extract · Column H/);
    assert.match(await find('#drawer tbody tr').first().innerText(), /^H\d+/);
    await close();
    await section(3);
    assert.ok(await find('main table').first().locator(mark('supplement')).count());
    await section(4);
    assert.match(await find('main').innerText(), /no line-of-business field/);
    assert.match(await find('main').innerText(), /Gross Prior YTD · Oct 2025/);
    await section(5);
    assert.equal(await find('.mc-chart').count(), 4);
    const month = find('[data-group="Property"][data-month="202505"]');
    assert.match(await month.getAttribute('aria-label'), /18,665,691\.18, 5 adverse · 0 favourable/);
    await month.locator('.mc-hit').click();
    await find('#drawer[open]').waitFor();
    assert.match(await find('#drawer').innerText(), /EX-1-1-1004/);
    assert.equal(await find('#drawer tbody tr').count(), 5);
    await close();
    assert.equal(await find('#drawer').isVisible(), false);
    await click('[data-band="small"]');
    await find('#policy').selectOption('pivot');
    assert.ok((await find('[data-group="Motor"]').count()) > 0);
    assert.match(await find('main').innerText(), /Excel mode applies no minimum/);

    await section(6);
    assert.equal(await find('.preview article').count(), 6);
    assert.equal(await find('.preview .mc-chart').count(), 8);
    for (const kind of ['portfolio', 'supplement', 'movements'])
      assert.ok(await find('.preview').locator(mark(kind)).count());
    assert.match(await find('.preview .second-band').innerText(), /Gross incurred movement/);
    assert.doesNotMatch(await find('.preview').innerText(), /Gross or net basis/i);
    assert.match(await find('.preview .printed-note').innerText(), /Review <watchlist> & follow up\./);
    await page.emulateMedia({ media: 'print' });
    assert.equal(await find('.preview article:visible').count(), 6);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  },
);
