import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const select = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
const snapshot = new Date('2026-03-09T10:00:00Z');

test('holds both charts through overlapping requests and updates after the last backup', async ({ page }) => {
  await page.clock.install({ time: snapshot });
  await page.goto('/demo');
  await button(page, 'Load saved selection').click();
  await page.clock.pauseAt(new Date('2026-03-09T10:01:30Z'));
  await button(page, 'Execute').click();
  await button(page, 'Run backup').click();
  const gauges = page.locator('.goal-reading strong');
  const previous = ['2 h 00 min', '23 min'];
  await expect(gauges).toHaveText(previous);
  await page.clock.fastForward(1600);
  await tab(page, 'Notebooks').click();
  await page.locator('.books .item-button').nth(1).click();
  await button(page, 'Run').click();
  await button(page, 'Run backup').click();
  await button(page, 'Refresh RPO/RTO').click();
  const rows = page.locator('.jobs tbody tr');
  await expect(rows.first()).toContainText('Queued');
  await expect(gauges).toHaveText(previous, { timeout: 1500 });
  await expect(page.locator('.objective-scope')).toContainText('Previous reading');
  await page.clock.fastForward(3000);
  await expect(rows.nth(1)).toContainText('Verified');
  await expect(rows.first()).toContainText('Running');
  await expect(gauges).toHaveText(previous);
  await expect(page.getByRole('button', { name: 'Verified point 08:00 UTC' })).toBeVisible();
  await page.clock.fastForward(2200);
  await expect(rows.first()).toContainText('Verified');
  await expect(gauges).toHaveText(['<1 min', 'Not measured']);
  await expect(page.locator('.objective-scope')).not.toContainText('Previous reading');
  await expect(page.getByRole('button', { name: 'Verified point 10:01 UTC' })).toBeVisible();
});

test('keeps verified objectives after deploying another selection, including on reopen', async ({ page }) => {
  await open(page);
  await tab(page, 'Configuration').click();
  await button(page, 'Expand Tables').click();
  await button(page, 'Expand dbo').click();
  await page.getByRole('checkbox', { name: 't_customer' }).check();
  await button(page, 'Deploy').click();
  await button(page, 'Skip').click();
  await button(page, 'Refresh').click();
  await tab(page, 'Executions').click();
  const gauges = page.locator('.goal-reading strong');
  await expect(gauges).toHaveText(['2 h 00 min', '23 min'], { timeout: 2000 });
  const scope = select(page, 'Recovery scope');
  const previous = await scope.inputValue();
  await scope.selectOption({ index: 0 });
  await expect(gauges).toHaveText(['Not measured', 'Not measured']);
  await tab(page, 'Schedules').click();
  await tab(page, 'Executions').click();
  await expect(gauges).toHaveText(['Not measured', 'Not measured']);
  await scope.selectOption(previous);
  await button(page, 'Refresh RPO/RTO').click();
  await expect(gauges).toHaveText(['2 h 00 min', '23 min']);
  await button(page, 'Recovery objectives').click();
  await expect(button(page, 'View test')).toBeVisible();
});

test('matches the recovery overview, exports filtered history and compares two separate targets', async ({
  page,
}) => {
  await open(page);
  const cards = page.locator('.metrics > div');
  await expect(cards).toHaveCount(4);
  for (const [i, label] of [
    'Last successful backup',
    'Success rate',
    'Next schedule',
    'Active executions',
  ].entries())
    await expect(cards.nth(i)).toContainText(label);
  await expect(cards.nth(0)).toContainText('08:00 UTC');
  await expect(cards.nth(1)).toContainText('6 of 8 finished runs');
  await expect(cards.nth(1).getByRole('img')).toHaveAccessibleName(/6 verified.*1 partial.*1 failed/i);
  await expect(cards.nth(2).locator('time')).toBeVisible();
  const goals = page.locator('.comparison');
  await expect(goals.nth(0)).toContainText('2 h');
  await expect(goals.nth(1)).toContainText('23 min');
  for (const [i, over] of [true, false].entries()) {
    const metric = goals.nth(i);
    const value = (await metric.locator('.bar-value').boundingBox())!;
    const marker = (await metric.locator('.plot-target').boundingBox())!;
    expect(value.x + value.width > marker.x).toBe(over);
  }
  const line = await cards.evaluateAll((items) => items.map((i) => i.getBoundingClientRect().top));
  expect(new Set(line).size).toBe(1);
  expect((await cards.first().boundingBox())!.y).toBeLessThan((await goals.first().boundingBox())!.y);
  await expect(page.locator('.jobs thead th')).toHaveText([
    'ID',
    'Status',
    'Notebook',
    'Workspace',
    'Started (UTC)',
    'Duration',
    'Job',
    'Details',
  ]);
  await select(page, 'Filter by status').selectOption('partial');
  const exported = page.waitForEvent('download');
  await button(page, 'Export history').click();
  const { readFile } = await import('node:fs/promises');
  const csv = await readFile(await (await exported).path(), 'utf8');
  expect(csv.trim().split(/\r?\n/)).toHaveLength(2);
  expect(csv).toContain('partial');
  const report = page.waitForEvent('download');
  await button(page, 'Export report').click();
  const json = JSON.parse(await readFile(await (await report).path(), 'utf8'));
  expect(json.ageMs).toBe(7200000);
  expect(json.restoreMs).toBe(1380000);
  await button(page, 'Manage alerts').click();
  await expect(page.getByRole('textbox', { name: /Alert owner/ })).toBeFocused();
});

test('report action stays readable in both themes and objectives remain accessible with forced colors', async ({
  page,
}) => {
  await open(page);
  const action = button(page, 'Export report');
  for (const theme of ['light', 'dark']) {
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const contrast = await action.evaluate((el) => {
      const style = getComputedStyle(el);
      const luminance = (color: string) => {
        const [r, g, b] = color
          .match(/[\d.]+/g)!
          .map((v) => Number(v) / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const a = luminance(style.color),
        b = luminance(style.backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(contrast, theme).toBeGreaterThanOrEqual(4.5);
    if (theme === 'light') await button(page, 'Switch theme').click();
  }
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await expect(page.getByRole('img', { name: /RPO:.*over target/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /RTO:.*under target/ })).toBeVisible();
  const bar = page.locator('.bar-value').first();
  await expect(bar).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await button(page, 'Manage alerts').press('Enter');
  await expect(page.getByRole('textbox', { name: /Alert owner/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Manage alerts')).toBeFocused();
});

// A transparent scrim can still sit inside an opaque portal. Check the composited pixels.
async function visibleRange(page: Page, left: number, right: number) {
  const png = await page.screenshot({
    animations: 'disabled',
    clip: { x: Math.ceil(left) + 10, y: 20, width: Math.floor(right - left) - 20, height: 340 },
  });
  return page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let min = 255,
      max = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const light = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
      min = Math.min(min, light);
      max = Math.max(max, light);
    }
    bitmap.close();
    return max - min;
  }, Array.from(png));
}

async function open(page: Page, query = '') {
  await page.clock.setFixedTime(snapshot);
  await page.goto('/demo' + query);
  await tab(page, 'Executions').click();
  await expect(page.locator('.recovery-charts')).toBeVisible();
}

test('plan charts compare actual evidence, independently of history filters and ribbon tabs', async ({
  page,
}) => {
  await open(page);
  const charts = page.locator('.recovery-charts');
  await expect(
    charts.getByRole('img', { name: /RPO:.*2 h 00 min.*Target 1 h 00 min.*1 h 00 min over target/ })
  ).toBeVisible();
  await expect(
    charts.getByRole('img', { name: /RTO:.*23 min.*Target 30 min.*7 min under target/ })
  ).toBeVisible();
  await expect(charts.locator('.plot-target')).toHaveCount(2);
  await expect(charts.getByRole('button', { name: /Incomplete source/ })).toBeVisible();
  await tab(page, 'View').click();
  await button(page, 'Show trends').click();
  await expect(charts.locator('.age-plot circle').last()).toBeVisible();
  await button(page, 'Hide trends').click();
  await tab(page, 'Home').click();
  await expect(page.locator('.metrics')).toContainText('75%');
  await select(page, 'Filter by status').selectOption('partial');
  await expect(page.locator('.jobs tbody tr')).toHaveCount(1);
  await expect(page.getByRole('img', { name: '47/48 files verified' })).toBeVisible();
  await tab(page, 'Help').click();
  await button(page, 'Open documentation').click();
  const help = page.getByRole('dialog', { name: 'Documentation' });
  await expect(help.getByRole('heading', { name: 'Your first backup' })).toBeVisible();
  await help.getByRole('tab', { name: 'Architecture' }).click();
  await expect(help.getByRole('img', { name: /FabricPRA architecture/ })).toBeVisible();
  await help.getByRole('tab', { name: 'Installation' }).click();
  await expect(help).toContainText('Register.ps1');
  await help.getByRole('tab', { name: 'Workload' }).click();
  await expect(help).toContainText('FERemote');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Open documentation')).toBeFocused();
  await expect(select(page, 'Filter by status')).toHaveValue('partial');
  await expect(tab(page, 'Executions')).toHaveAttribute('aria-selected', 'true');
  await tab(page, 'Home').click();
  await button(page, 'Recheck permissions').click();
  await page.clock.setFixedTime(new Date('2026-03-09T10:05:00Z'));
  await button(page, 'Refresh RPO/RTO').click();
  await expect(charts).toContainText('2 h 05 min');
  await expect(charts).toContainText('23 min');
  await expect(select(page, 'Filter by status')).toHaveValue('partial');
  await button(page, 'Recovery objectives').click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('spinbutton', { name: 'RPO (min)' }).fill('125');
  await drawer.getByRole('spinbutton', { name: 'RTO (min)' }).fill('0');
  await button(page, 'Save objectives').click();
  await expect(charts).toContainText('At target');
  await expect(charts).toContainText('Target not set');
  await expect(charts.locator('.plot-target')).toHaveCount(1);
  await expect(drawer).toHaveCount(0);
});

test('nested sheets preserve dirty objectives and scroll; only one level receives focus or Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 540 });
  await open(page);
  await select(page, 'Filter by status').selectOption('partial');
  const trigger = button(page, 'Recovery objectives');
  await trigger.press('Enter');
  const objectives = page.getByRole('dialog', { name: 'Recovery objectives' });
  await expect(objectives).toBeVisible();
  expect(await visibleRange(page, 0, 380), 'Execution graph behind the first drawer').toBeGreaterThan(16);
  const input = objectives.getByRole('spinbutton', { name: 'RPO (min)' });
  await input.fill('85');
  const view = objectives.getByRole('button', { name: 'View copy' });
  await view.focus();
  const scroll = objectives.locator('.fui-DialogContent');
  const before = await scroll.evaluate((element) => element.scrollTop);
  await view.press('Enter');
  const detail = page.getByRole('dialog', { name: 'Execution details' });
  const restore = detail.getByRole('button', { name: 'Test restore' });
  await restore.press('Enter');
  const top = page.getByRole('dialog', { name: 'Test restore' });
  await expect(top).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.locator('.sheet[inert]')).toHaveCount(2);
  await expect(page.locator('.panel-scrim:not(.covered)')).toHaveCSS('backdrop-filter', /blur/);
  await expect(top).toHaveCSS('filter', 'none');
  const positions = await page
    .locator('.sheet')
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().x));
  expect(positions[0]).toBeLessThan(positions[1]);
  expect(positions[1]).toBeLessThan(positions[2]);
  for (const [i, left] of [0, ...positions.slice(0, -1)].entries()) {
    expect(await visibleRange(page, left, positions[i]), `Visible content of layer ${i}`).toBeGreaterThan(16);
  }
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  await expect.poll(() => top.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(restore).toBeFocused();
  await detail.getByRole('button', { name: 'Back to previous window' }).click();
  await expect(view).toBeFocused();
  await expect(input).toHaveValue('85');
  expect(await scroll.evaluate((element) => element.scrollTop)).toBe(before);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(select(page, 'Filter by status')).toHaveValue('partial');
});

test('workspace, data date, source, checks and last exercise intersect before totals', async ({ page }) => {
  await open(page);
  const rows = page.locator('.jobs tbody tr');
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('2026-03-03');
  await expect(page.getByLabel('To', { exact: true })).toHaveValue('2026-03-09');
  await select(page, 'Filter by workspace').selectOption({ label: 'Recovery lab' });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Restore test');
  await expect(page.locator('.metrics')).toContainText('No result');
  await select(page, 'Filter by workspace').selectOption({ label: 'Retail analytics' });
  await button(page, 'More filters').click();
  await select(page, 'Date basis').selectOption('data');
  await select(page, 'Source').selectOption({ label: 'RetailLake/Tables/dbo/t_region' });
  await select(page, 'Last exercise').selectOption('verified');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('08:00');
  await expect(page.locator('.metrics')).toContainText('100%');
  await select(page, 'Integrity').selectOption('partial');
  await expect(page.getByText('No matching executions')).toBeVisible();
  await select(page, 'Last exercise').selectOption('');
  await expect(rows).toContainText('09:00');
  await page.getByLabel('To', { exact: true }).fill('2026-03-08');
  await expect(rows).toHaveCount(0);
  await page.getByLabel('From', { exact: true }).fill('2026-03-09');
  await expect(page.getByText('End must not precede start.')).toBeVisible();
  await button(page, 'Clear').click();
  await expect(rows).toHaveCount(12);
  const first = rows.first();
  const name = await first.locator('.book-name').innerText();
  const id = await first.locator('button[title]').getAttribute('title');
  const search = page.getByRole('searchbox', { name: 'Notebook, source or ID' });
  await search.fill(name.toLowerCase());
  await expect(rows.filter({ hasNotText: name })).toHaveCount(0);
  await search.fill(id!);
  await expect(rows).toHaveCount(1);
  await search.fill(id!.slice(0, 8));
  await expect(page.getByText('No matching executions')).toBeVisible();
});

test('missing and expired evidence cannot show a healthy RTO', async ({ page }) => {
  await open(page, '?empty');
  await expect(page.locator('.comparison.within')).toHaveCount(0);
  await expect(page.locator('.plot-empty')).toHaveCount(2);
  await open(page);
  await page.clock.setFixedTime(new Date('2026-04-12T10:00:00Z'));
  await button(page, 'Refresh RPO/RTO').click();
  await expect(page.locator('.comparison').last()).toContainText('Stale evidence');
  await expect(page.locator('.comparison.within')).toHaveCount(0);
});

test('pager and current row survive detail and tab changes; controls reflow at 200% and 400%', async ({
  page,
}) => {
  await open(page);
  const rows = page.locator('.jobs tbody tr');
  await select(page, 'Rows per page').selectOption('10');
  await button(page, 'Next page').click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByText('12 results')).toBeVisible();
  await expect(page.locator('.metrics')).toContainText('75%');
  const detail = rows.first().getByRole('button', { name: /^Details / });
  await detail.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Execution details' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toBeFocused();
  await tab(page, 'Configuration').click();
  await tab(page, 'Executions').click();
  await expect(rows).toHaveCount(2);
  await button(page, 'Switch theme').click();
  await expect(tab(page, 'Home')).toBeVisible();
  await expect(page.locator('.comparison').first()).toContainText('Recovery point age');
  await button(page, 'More filters').click();
  for (const zoom of [2, 4]) {
    await page.setViewportSize({ width: 1280 / zoom, height: 960 / zoom });
    await button(page, 'Previous page').click();
    await expect(rows).toHaveCount(10);
    await button(page, 'Next page').click();
    await expect(rows).toHaveCount(2);
    const history = page
      .getByRole('region', { name: 'Execution history' })
      .filter({ has: page.locator('table') })
      .last();
    expect(await history.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(2);
    await button(page, 'Recovery objectives').click();
    await button(page, 'View copy').click();
    await expect(page.getByRole('dialog', { name: 'Execution details' })).toBeVisible();
    const wide = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'body,main,.nav,.ribbon,.comparison,.toolbar,.advanced-filters,.metrics,.sheet,.fui-DialogContent,.pager'
        )
      )
        .filter((node) => node.scrollWidth > node.clientWidth + 2)
        .map((node) => node.className)
    );
    expect(wide).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(button(page, 'View copy')).toBeFocused();
    await page.keyboard.press('Escape');
  }
});
