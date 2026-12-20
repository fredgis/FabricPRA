import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function insights(page: Page, query = '') {
  await page.clock.setFixedTime(new Date('2026-03-09T10:00:00Z'));
  await page.goto('/demo' + query);
  await page.getByRole('tab', { name: 'PRA Insights' }).click({ timeout: 3000 });
}

test('shows all plan history, including active requests, independently of the execution filters', async ({
  page,
}) => {
  await insights(page);
  await expect(page.getByRole('heading', { name: 'Backup outcomes' })).toBeVisible();
  await expect(page.getByRole('img', { name: /75%.*6.*8/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'By backup' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'By table' })).toBeVisible();
  await page.getByRole('tab', { name: 'Executions' }).click();
  await page.getByRole('combobox', { name: 'Filter by status' }).selectOption('failed');
  await page.getByRole('tab', { name: 'PRA Insights' }).click();
  await expect(page.getByText('11 backups', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'By table' }).click();
  await expect(page.getByText('4 tables', { exact: true })).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search maps' });
  await search.fill('t_region');
  const row = page.getByRole('list', { name: 'Table maps' });
  await expect(row.getByRole('button')).toHaveCount(1);
  await search.fill('not in this lake');
  await expect(page.getByText('No matching maps')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(row.getByRole('button')).toHaveCount(4);
});

async function download(page: Page, format: 'JSON' | 'Markdown') {
  const event = page.waitForEvent('download');
  await page
    .getByRole('dialog')
    .last()
    .getByRole('button', { name: `Export ${format}` })
    .click();
  const file = await event;
  expect(file.suggestedFilename()).toMatch(format === 'JSON' ? /\.json$/ : /\.md$/);
  return readFile(await file.path(), 'utf8');
}

test('pivots from a backup to one table and back, exporting only the visible subject in both formats', async ({
  page,
}) => {
  await insights(page, '?readonly');
  const row = page
    .getByRole('list', { name: 'Backup maps' })
    .getByRole('button')
    .filter({ hasText: '08:00' })
    .first();
  await row.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Backup map' });
  await expect(dialog).toContainText('RetailLake');
  const backup = JSON.parse(await download(page, 'JSON'));
  expect(backup.demo).toBe(true);
  expect(backup.backups).toHaveLength(1);
  expect(backup.backups[0].objects).toHaveLength(5);
  expect(backup.backups[0].restoreTest.elapsed).toBe(1380000);
  expect(await download(page, 'Markdown')).toContain(backup.backups[0].manifestSha256);
  await dialog.getByRole('button', { name: /dbo.t_region/ }).click();
  const table = page.getByRole('dialog', { name: 'Table map' });
  await expect(table).toContainText('Tables/dbo/t_region');
  const data = JSON.parse(await download(page, 'JSON'));
  expect(data.type).toBe('table');
  expect(data.backups.length).toBeGreaterThan(1);
  expect(data.backups.every((b: { objects: unknown[] }) => b.objects.length === 1)).toBe(true);
  const md = await download(page, 'Markdown');
  expect(md).toContain('Tables/dbo/t_region');
  expect(md).not.toContain('t_supplier');
  await table.getByRole('button', { name: /08:00/ }).click();
  await expect(dialog).toContainText('Tables/dbo/t_supplier');
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('opens the exact backup and table from Executions and keeps the detail drawer underneath', async ({
  page,
}) => {
  await page.goto('/demo');
  await page.getByRole('tab', { name: 'Executions' }).click();
  const partial = page.locator('.jobs .job-partial').first();
  await partial.locator('.backup-link').click();
  const dialog = page.getByRole('dialog', { name: 'Backup map' });
  await expect(dialog).toContainText('Partial');
  await expect(dialog).toContainText('Check failed');
  await page.keyboard.press('Escape');
  await partial.locator('.run-detail').click();
  const detail = page.getByRole('dialog', { name: 'Execution details' });
  await detail.getByRole('button', { name: /Tables\/dbo\/t_region/ }).click();
  await expect(page.getByRole('dialog', { name: 'Table map' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('button', { name: /Tables\/dbo\/t_region/ })).toBeFocused();
});

test('keeps empty, filtered and narrow map states usable', async ({ page }) => {
  await insights(page, '?empty');
  await expect(page.getByRole('heading', { name: 'No backup history yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Open configuration' }).click();
  await expect(page.getByRole('tab', { name: 'Configuration' })).toHaveAttribute('aria-selected', 'true');
  await page.goto('/demo');
  await page.getByRole('tab', { name: 'PRA Insights' }).click();
  await page.locator('.ins-legend').filter({ hasText: 'Partial' }).click();
  await expect(page.getByRole('list', { name: 'Backup maps' }).getByRole('button')).toHaveCount(1);
  await page.getByRole('button', { name: 'By table' }).click();
  await page.getByRole('button', { name: 'Switch theme' }).click();
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 650 });
    await page.getByRole('list', { name: 'Table maps' }).getByRole('button').first().click();
    const dialog = page.getByRole('dialog', { name: 'Table map' });
    await expect(dialog).toBeVisible();
    const issues = await page
      .locator(
        'body,.nav,.insights,.ins-summary,.ins-explorer,.ins-controls,.ins-entry,.sheet,.map-tree,.map-branch'
      )
      .evaluateAll((nodes) => nodes.filter((n) => n.scrollWidth > n.clientWidth + 2).map((n) => n.className));
    expect(issues).toEqual([]);
    await page.keyboard.press('Escape');
  }
});
