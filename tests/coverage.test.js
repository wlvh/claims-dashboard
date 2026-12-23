import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { chromium } from 'playwright';

const executablePath = [
  process.env.CHROMIUM_PATH,
  chromium.executablePath(),
  '/usr/lib/chromium/chromium',
].find((path) => path && existsSync(path));

test(
  'offline report explains a missing prior country and preserves comparisons for complete countries',
  { skip: executablePath ? false : 'Install Chromium for the coverage test', timeout: 60_000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'claims-coverage-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync(process.execPath, ['scripts/samples.mjs', dir]);
    const parts = unzipSync(readFileSync(join(dir, 'demo-portfolio.xlsx')));
    const sheet = 'xl/worksheets/sheet1.xml';
    // Drop all four channel records for exactly one metric, country and period.
    let removed = 0;
    parts[sheet] = strToU8(
      strFromU8(parts[sheet]).replace(/<row\b[^>]*>.*?<\/row>/gs, (row) => {
        if (!['Open Count', 'Netherlands', 'Prior YTD'].every((v) => row.includes('<t>' + v + '</t>')))
          return row;
        removed++;
        return '';
      }),
    );
    assert.equal(removed, 4);

    const browser = await chromium.launch({ executablePath });
    t.after(() => browser.close());
    const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(10_000);
    await page.goto(pathToFileURL(resolve('claims-dashboard.html')).href);
    await page.click('header [data-act="import"]');
    await page.setInputFiles('#files', {
      name: 'renamed-export.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(zipSync(parts)),
    });
    await page.waitForSelector('[data-remove="portfolio"]');
    await page.click('#drawer [data-act="apply"]');
    await page.selectOption('#country', '');
    const core = page.locator('main table').first();
    const cells = core.locator('tbody tr').first().locator('td');
    const prior = cells.nth(1);
    const drawer = page.locator('#drawer');
    assert.match(await core.locator('thead').innerText(), /Oct 2025/);
    assert.match(await prior.innerText(), /128,765/);
    assert.match(await prior.innerText(), /Subtotal/i);
    assert.match(await prior.innerText(), /4\s*\/\s*5/);
    assert.equal(await cells.nth(2).innerText(), '—');
    await cells.nth(2).locator('button').click();
    assert.match(await drawer.innerText(), /Change unavailable.*Netherlands/);
    await drawer.locator('[data-act="close"]').click();
    await prior.locator('button').click();
    assert.match(await drawer.innerText(), /Netherlands/);
    assert.match(await drawer.innerText(), /Oct 2025/);
    assert.equal(await drawer.locator('tbody tr').count(), 16);
    await drawer.locator('[data-act="close"]').click();

    await page.selectOption('#country', 'France');
    assert.equal(await prior.innerText(), '48,936');
    assert.equal(await cells.nth(2).innerText(), '-2.9%');
    await prior.locator('button').click();
    assert.match(await drawer.innerText(), /Oct 2025/);
    assert.equal(await drawer.locator('tbody tr').count(), 4);
    await page.reload();
    assert.equal(await page.locator('header .badge').innerText(), 'No data loaded');
    assert.equal(await page.locator('main [data-ref]').count(), 0);
  },
);
