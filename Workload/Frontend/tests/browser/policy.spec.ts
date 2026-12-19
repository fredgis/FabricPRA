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
