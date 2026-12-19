import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('keeps the draft local when reviewing other workspaces or cloud providers', async ({ page }) => {
  await page.goto('/demo');
  const folder = page.getByRole('textbox', { name: 'Folder path' });
  await folder.fill('review-only');
  await page.getByRole('button', { name: 'Change cloud' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /AWS/ })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: /GCP/ })).toBeDisabled();
  await dialog.getByRole('button', { name: /Azure Data Lake Storage/ }).click();
  await page.getByRole('button', { name: 'Execution workspace' }).click();
  await dialog.getByRole('combobox').selectOption({ label: 'Recovery lab' });
  await expect(dialog).toContainText('separate plan');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Execution workspace' })).toBeFocused();
  await expect(folder).toHaveValue('review-only');
  await expect(page.locator('.portable-plan')).toContainText('Retail analytics');
});

test('imports a portable selection into an explicitly chosen lakehouse without touching linked notebooks', async ({
  page,
}) => {
  await page.goto('/demo');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export plan' }).click();
  const file = await download;
  const buffer = await readFile(await file.path());
  expect(buffer.toString()).not.toContain('notebookId');
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'plan.json', mimeType: 'application/json', buffer });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await input.setInputFiles({ name: 'plan.json', mimeType: 'application/json', buffer });
  await expect(dialog.getByRole('button', { name: 'Apply to draft' })).toBeDisabled();
  await dialog.getByRole('combobox').selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Apply to draft' }).click();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  await page.getByRole('tab', { name: 'Notebooks' }).click();
  await expect(page.locator('.books>li')).toHaveCount(4);
});

test('acknowledges an incident once and announces recovery when the goal is met', async ({ page }) => {
  await page.goto('/demo');
  await page.getByRole('tab', { name: 'Executions' }).click();
  const open = page.getByRole('button', { name: 'Recovery objectives', exact: true });
  await open.click();
  await page.getByRole('button', { name: 'Assign to me' }).click();
  await page.getByRole('button', { name: 'Save objectives' }).click();
  const ack = page.getByRole('button', { name: 'Acknowledge' });
  await expect(ack).toBeVisible();
  await ack.click();
  await page.getByRole('button', { name: 'Refresh RPO/RTO', exact: true }).click();
  await expect(ack).toHaveCount(0);
  await open.click();
  await page.getByRole('spinbutton', { name: 'RPO (min)' }).fill('240');
  await page.getByRole('button', { name: 'Save objectives' }).click();
  await expect(page.locator('.policy-alert.resolved')).toContainText('Back within target');
});

test('changing the displayed backup never silently redirects alerts or reports to another scope', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-06-17T10:00:00Z'));
  await page.goto('/demo');
  await page.getByRole('tab', { name: 'Executions' }).click();
  const scope = page.getByRole('combobox', { name: 'Recovery scope' });
  const initial = await scope.inputValue();
  await scope.selectOption({ index: 1 });
  const second = await scope.inputValue();
  expect(second).not.toBe(initial);
  await expect(page.locator('.goal-reading strong').nth(1)).toHaveText('Not measured');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export report', exact: true }).click();
  const report = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  expect(report.scope).toEqual(['Files/miniTPCH/orders.parquet']);
  expect(report.restoreMs).toBeNull();
  await page.getByRole('button', { name: 'Manage alerts' }).click();
  const monitor = page.getByRole('combobox', { name: 'Monitor backup' });
  await expect(monitor).toHaveValue('');
  await monitor.selectOption(second);
  await page.getByRole('button', { name: 'Save objectives' }).click();
  await expect(scope.locator('option:checked')).toContainText('Monitored');
  await scope.selectOption(initial);
  await expect(page.locator('.goal-reading strong').nth(1)).toHaveText('23 min');
  await page.getByRole('button', { name: 'Manage alerts' }).click();
  await expect(monitor).toHaveValue(second);
});
